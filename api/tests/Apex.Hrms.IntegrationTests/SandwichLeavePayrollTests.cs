using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The unpaid days of the sandwich rule in a processed run against the real schema: the queries of the run and the UL line it stores.
/// The leave is on a Friday and the Monday after it in the reserved test year. Fictional figures.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class SandwichLeavePayrollTests : PayrollTestBase
{
    private static readonly DateOnly Friday = new(Year, 1, 15);

    private async Task<LeaveApplicationDto> RefreshAsync(int id)
    {
        var current = Succeeded(await Get<LeaveApplicationDto>(id));
        return Succeeded(await RunCommand<RefreshUnpaidDaysCommand, LeaveApplicationDto>(
            new RefreshUnpaidDaysCommand(id, Requests.Version(current.RowVersion))));
    }

    [IntegrationFact]
    public async Task A_run_deducts_the_unpaid_days_and_warns_when_the_rule_was_switched_off_since()
    {
        var world = await SeedPayrollAsync();
        var type = Succeeded(await Create(Requests.LeaveType() with { SandwichRule = true }));
        var rule = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<ISandwichLeaveRuleHandler>().CreateAsync(
            new SandwichLeaveRuleRequest(world.Employee.CompanyId, true, true, 5, new DateOnly(Year, 1, 1)), default)));
        // Balances start in 2000, so leave of the test year cannot be submitted: the row is approved by hand.
        var draft = await SeedLeaveApplicationAsync(world.Employee.Id, type.Id, Friday, Friday.AddDays(3));
        await Sql.ExecuteAsync(
            "UPDATE lve.LeaveApplication SET Status = 'Approved', ActionedByName = N'Test Approver', ActionedByUserId = @user, ActionedOn = StartDate WHERE Id = @id",
            ("@id", draft.Id),
            ("@user", TestAdministrator.AccountId));
        var leave = await RefreshAsync(draft.Id);
        Assert.Equal(2, leave.UnpaidDays.Count);

        var run = await ProcessedAsync(await CreateRunAsync());

        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items, p => p.EmployeeId == world.Employee.Id);
        Assert.Equal(2m, payslip.UnpaidLeaveDays);
        Assert.StartsWith("2 day(s)", Assert.Single(payslip.Deductions, line => line.Code == "UL").Basis, StringComparison.Ordinal);
        Assert.DoesNotContain(run.Warnings, warning => warning.Contains("sandwich", StringComparison.Ordinal));

        await Sql.ExecuteAsync("UPDATE lve.SandwichLeaveRule SET HolidayEnabled = 0, WeekendEnabled = 0 WHERE Id = @id", ("@id", rule.Id));
        var returned = Succeeded(await ReturnToDraftAsync(run, "Check the leave"));
        var warned = await ProcessedAsync(returned);
        Assert.Single(warned.Warnings, warning =>
            warning.StartsWith(world.Employee.EmployeeCode, StringComparison.Ordinal) && warning.Contains("no longer finds it", StringComparison.Ordinal));

        returned = Succeeded(await ReturnToDraftAsync(warned, "Work the leave out again"));
        Assert.Empty((await RefreshAsync(leave.Id)).UnpaidDays);
        run = await ProcessedAsync(returned);
        payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items, p => p.EmployeeId == world.Employee.Id);
        Assert.Equal(0m, payslip.UnpaidLeaveDays);
        Assert.DoesNotContain(run.Warnings, warning => warning.Contains("sandwich", StringComparison.Ordinal));
    }
}
