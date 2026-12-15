using Apex.Hrms.Application;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// Fines against the real schema: rules and tiers, generating, deciding, the charges payroll makes and the trigger that locks them.
/// The rule belongs to the test's own company and the manual type to the test. The attendance type of the seed carries no approval, so
/// the payroll tests use the manual type.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class FineTests : PayrollTestBase
{
    /// <summary>Tuesday in the reserved test year.</summary>
    private static readonly DateOnly Day = new(1999, 1, 12);

    private static FinePolicyRequest Rule(int companyId, string? rowVersion = null, params FinePolicyTierDto[] tiers) => new(
        companyId,
        "On",
        new DateOnly(1999, 1, 1),
        0,
        50m,
        tiers.Length > 0 ? tiers : [new FinePolicyTierDto(1, "Fixed", 10m), new FinePolicyTierDto(31, "PercentOfDailyRate", 50m)],
        rowVersion);

    private Task<T> With<TService, T>(Func<TService, Task<T>> call)
        where TService : notnull =>
        InScopeAsync(sp => call(sp.GetRequiredService<TService>()));

    private Task<Result<FineDto>> Fine(int id) => With<IFineReadHandler, Result<FineDto>>(reader => reader.GetAsync(id, default));

    private async Task<FineTypeDto> TypeAsync(bool carryOver) => Succeeded(await CreateAsync<FineTypeCreateRequest, FineTypeDto>(
        new FineTypeCreateRequest(Code("UN")[..Math.Min(14, Code("UN").Length)], Name("Uniform"), null, carryOver, "LD-TEST", Day, null, "Active")));

    private async Task<FineDto> ApprovedFineAsync(int employeeId, int typeId, decimal amount)
    {
        var fine = Succeeded(await With<IFineHandler, Result<FineDto>>(handler => handler.CreateAsync(new FineRequest(employeeId, typeId, Day, amount, "No uniform"), default)));
        Assert.Equal(1, Succeeded(await With<IFineHandler, Result<FineApprovalDto>>(handler => handler.ApproveAsync([fine.Id], default))).Approved);
        return Succeeded(await Fine(fine.Id));
    }

    [IntegrationFact]
    public async Task The_seed_has_the_attendance_type_and_a_rule_that_is_off()
    {
        var rules = Succeeded(await With<IFinePolicyHandler, Result<IReadOnlyList<FinePolicyDto>>>(handler => handler.ListAsync(default)));
        Assert.Equal("Off", Assert.Single(rules, rule => rule.CompanyId is null).Mode);
        Assert.Equal(1, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.FineType WHERE Kind = 'Attendance' AND ApprovalReference IS NULL"));
        Assert.Equal(4, await ScalarAsync<int>("SELECT COUNT(*) FROM sec.PermissionModuleAction WHERE ModuleKey = 'fines'"));
    }

    [IntegrationFact]
    public async Task A_rule_is_stored_with_its_tiers_changed_in_place_and_deleted()
    {
        var world = await SeedPayrollAsync();
        var created = Succeeded(await With<IFinePolicyHandler, Result<FinePolicyDto>>(handler => handler.CreateAsync(Rule(world.Employee.CompanyId), default)));
        var updated = Succeeded(await With<IFinePolicyHandler, Result<FinePolicyDto>>(handler => handler.UpdateAsync(
            created.Id,
            Rule(world.Employee.CompanyId, Requests.Version(created.RowVersion), new FinePolicyTierDto(1, "PerMinute", 2.5m), new FinePolicyTierDto(45, "ProRata", 0m)),
            default)));

        Assert.Equal([(1, "PerMinute", 2.5m), (45, "ProRata", 0m)], updated.Tiers.Select(tier => (tier.FromMinutes, tier.Method, tier.Value)));
        Assert.NotEqual(created.RowVersion, updated.RowVersion);
        Assert.True((await With<IFinePolicyHandler, Result>(handler => handler.DeleteAsync(created.Id, Requests.Version(created.RowVersion), default))).IsFailure);
        Assert.True((await With<IFinePolicyHandler, Result>(handler => handler.DeleteAsync(created.Id, Requests.Version(updated.RowVersion), default))).IsSuccess);
    }

    [IntegrationFact]
    public async Task Generating_makes_updates_and_removes_attendance_fines()
    {
        var world = await SeedPayrollAsync();
        await Sql.ExecuteAsync(
            """
            INSERT INTO att.AttendanceRecord (EmployeeId, [Date], CheckIn, CheckOut, WorkedMinutes, LateMinutes, Status, CheckInSource, CheckOutSource)
            VALUES (@employee, @date, '09:20', '18:00', 460, 20, 'Late', 'Fingerprint', 'Fingerprint');
            """,
            ("@employee", world.Employee.Id),
            ("@date", Day));
        Succeeded(await With<IFinePolicyHandler, Result<FinePolicyDto>>(handler => handler.CreateAsync(Rule(world.Employee.CompanyId), default)));

        async Task<string> Generate() => Succeeded(await With<IFineGenerator, Result<FineGenerationDto>>(generator => generator.GenerateAsync(1999, 1, true, default)))
            .Rows.Single(row => row.EmployeeId == world.Employee.Id).Action;

        Assert.Equal("New", await Generate());
        Assert.Equal("Unchanged", await Generate());
        await Sql.ExecuteAsync("UPDATE att.AttendanceRecord SET LateMinutes = 25 WHERE EmployeeId = @id", ("@id", world.Employee.Id));
        Assert.Equal("Updated", await Generate());
        Assert.Equal(25, await ScalarAsync<short>("SELECT LateMinutes FROM pay.Fine WHERE EmployeeId = @id", ("@id", world.Employee.Id)));
        await Sql.ExecuteAsync("UPDATE att.AttendanceRecord SET LateMinutes = 0, Status = 'Present' WHERE EmployeeId = @id", ("@id", world.Employee.Id));
        Assert.Equal("Removed", await Generate());
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.Fine WHERE EmployeeId = @id", ("@id", world.Employee.Id)));
    }

    [IntegrationFact]
    public async Task A_carried_fine_is_charged_over_two_periods_given_back_with_a_draft_and_locked_when_approved()
    {
        var world = await SeedPayrollAsync();
        var type = await TypeAsync(carryOver: true);
        var fine = await ApprovedFineAsync(world.Employee.Id, type.Id, 1200m);
        var run = await ProcessedAsync(await CreateRunAsync(1));

        // No rule limit here, so the fine takes what is left of the gross of 1150 after the other deductions of 80.50 (net 0).
        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items);
        Assert.Equal((1069.5m, 1150m), (payslip.Deductions[^1].Amount, payslip.TotalDeductions));
        Assert.Equal(("In payroll", 130.5m), (Succeeded(await Fine(fine.Id)).State, Succeeded(await Fine(fine.Id)).Remaining));

        var draft = Succeeded(await ReturnToDraftAsync(run));
        Assert.Equal(("Approved", 1200m), (Succeeded(await Fine(fine.Id)).State, Succeeded(await Fine(fine.Id)).Remaining));

        run = await ProcessedAsync(draft);
        await ActAsSecondUserAsync();
        var paid = Succeeded(await MarkPaidAsync(Succeeded(await ApproveAsync(run))));
        Assert.Equal("Paid", paid.Status);
        Assert.Equal("Approved", Succeeded(await Fine(fine.Id)).State); // paid, but something is left
        var locked = await Assert.ThrowsAsync<SqlException>(() => Sql.ExecuteAsync("UPDATE pay.FineCharge SET Amount = 1 WHERE FineId = @id", ("@id", fine.Id)));
        Assert.Equal(51006, locked.Number);

        var february = await ProcessedAsync(await CreateRunAsync(2));
        Assert.Equal(130.5m, Assert.Single(Succeeded(await PayslipsOfAsync(february.Id)).Items).Deductions[^1].Amount);
        Assert.Equal(0m, Succeeded(await Fine(fine.Id)).Remaining);
    }

    [IntegrationFact]
    public async Task Every_state_can_be_listed_summed_and_grouped_by_employee()
    {
        var world = await SeedPayrollAsync();
        var type = await TypeAsync(carryOver: false);
        await ApprovedFineAsync(world.Employee.Id, type.Id, 20m);
        var filter = new FineFilter(EmployeeId: world.Employee.Id);
        foreach (var state in new[] { "Pending", "Approved", "In payroll", "Deducted", "Waived", "Rejected" })
        {
            var page = Succeeded(await With<IFineReadHandler, Result<PagedResult<FineDto>>>(reader => reader.QueryAsync(
                new PageRequest<FineFilter>(0, 10, new SortState("employeeName", "asc"), null, filter with { State = state }), default)));
            Assert.Equal(state == "Approved" ? 1 : 0, page.Total);
        }

        var run = await ProcessedAsync(await CreateRunAsync());
        await ActAsSecondUserAsync();
        Succeeded(await MarkPaidAsync(Succeeded(await ApproveAsync(run))));
        var totals = Succeeded(await With<IFineReadHandler, Result<IReadOnlyList<FineStateTotalDto>>>(reader => reader.SummaryAsync(filter, null, default)));
        Assert.Equal("Deducted", Assert.Single(totals, total => total.Count > 0).State);
        var staff = Succeeded(await With<IFineReadHandler, Result<IReadOnlyList<FineStaffRowDto>>>(reader => reader.StaffAsync(filter, null, default)));
        Assert.Equal((20m, 0m), (Assert.Single(staff).Charged, staff[0].Remaining));

        // The employee's own view of the same fine.
        CurrentEmployeeId = world.Employee.Id;
        var mine = Succeeded(await With<IMyFinesHandler, Result<PagedResult<MyFineDto>>>(handler => handler.QueryAsync(0, 10, default)));
        Assert.Equal(("Deducted", 20m, 0m), (Assert.Single(mine.Items).State, mine.Items[0].Deducted, mine.Items[0].Remaining));
        Assert.Equal(new MyFineTotalsDto(0m, 0m, 20m), Succeeded(await With<IMyFinesHandler, Result<MyFineTotalsDto>>(handler => handler.TotalsAsync(default))));
        CurrentEmployeeId = null;
        Assert.True((await With<IDeleteHandler<FineTypeDto>, Result>(handler => handler.HandleAsync(type.Id, Requests.Version(type.RowVersion), default))).IsFailure);
    }
}
