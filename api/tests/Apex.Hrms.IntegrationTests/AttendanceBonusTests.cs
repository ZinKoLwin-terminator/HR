using Apex.Hrms.Application.Payroll.Bonuses;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The attendance bonus against the real schema: the rule with its tiers and excluded grades through EF, the unique rule per company,
/// the generated pay items (Source and CountedDays) and their checks. The test employee has no attendance in the reserved test year,
/// so every scheduled day of January counts; the rule's only tier pays at any count. Fictional figures.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class AttendanceBonusTests : PayrollTestBase
{
    private Task<Result<AttendanceBonusPolicyDto>> CreateRuleAsync(int companyId, int componentId, int[] excluded) =>
        InScopeAsync(sp => sp.GetRequiredService<IAttendanceBonusPolicyHandler>().CreateAsync(
            new AttendanceBonusPolicyRequest(companyId, true, new DateOnly(Year, 1, 1), componentId, [new(0m, 300m)], excluded),
            default));

    private Task<Result<AttendanceBonusGenerationDto>> GenerateAsync(bool save) =>
        InScopeAsync(sp => sp.GetRequiredService<IAttendanceBonusGenerator>().GenerateAsync(Year, 1, save, default));

    [IntegrationFact]
    public async Task A_rule_is_stored_with_its_tiers_and_grades_and_a_company_has_one_rule()
    {
        var world = await SeedPayrollAsync();
        var bonus = await CreateComponentAsync("ATB", "Attendance bonus", "Earning", "Fixed", 1m);

        var rule = Succeeded(await CreateRuleAsync(world.Employee.CompanyId, bonus.Id, [world.Employee.JobGradeId]));
        var listed = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IAttendanceBonusPolicyHandler>().ListAsync(default)));
        var twice = await CreateRuleAsync(world.Employee.CompanyId, bonus.Id, []);

        var stored = Assert.Single(listed, policy => policy.Id == rule.Id);
        Assert.Equal(([0m], [world.Employee.JobGradeId]), (stored.Tiers.Select(tier => tier.FromDays).ToArray(), stored.ExcludedJobGradeIds.ToArray()));
        Assert.Equal(["companyId"], twice.Error.FieldErrors!.Keys);
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "INSERT INTO pay.AttendanceBonusPolicyTier (AttendanceBonusPolicyId, FromDays, Amount) VALUES (@id, 0.3, 1)",
            ("@id", rule.Id)));
    }

    [IntegrationFact]
    public async Task Generating_stores_a_generated_item_once_and_an_hr_change_makes_it_manual()
    {
        var world = await SeedPayrollAsync();
        var bonus = await CreateComponentAsync("ATB", "Attendance bonus", "Earning", "Fixed", 1m);
        Succeeded(await CreateRuleAsync(world.Employee.CompanyId, bonus.Id, []));

        var preview = Assert.Single(Succeeded(await GenerateAsync(save: false)).Rows, row => row.EmployeeId == world.Employee.Id);
        var saved = Assert.Single(Succeeded(await GenerateAsync(save: true)).Rows, row => row.EmployeeId == world.Employee.Id);
        var again = Assert.Single(Succeeded(await GenerateAsync(save: true)).Rows, row => row.EmployeeId == world.Employee.Id);

        Assert.Equal(("New", "New", "Unchanged", 300m), (preview.Action, saved.Action, again.Action, saved.Amount));
        var id = await ScalarAsync<int>(
            "SELECT Id FROM pay.PayItem WHERE EmployeeId = @employee AND [Year] = @year AND [Month] = 1 AND Source = 'AttendanceBonus' AND CountedDays = @count",
            ("@employee", world.Employee.Id),
            ("@year", Year),
            ("@count", saved.Count));

        var item = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IGetByIdHandler<PayItemDto>>().HandleAsync(id, default)));
        var changed = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IUpdateHandler<PayItemUpdateRequest, PayItemDto>>().HandleAsync(
            id,
            new PayItemUpdateRequest(item.EmployeeId, Year, 1, item.ComponentId, 250m, "Agreed", Requests.Version(item.RowVersion)),
            default)));

        Assert.Equal(("Manual", (decimal?)null), (changed.Source, changed.CountedDays));
        Assert.Equal("KeptManual", Assert.Single(Succeeded(await GenerateAsync(save: true)).Rows, row => row.EmployeeId == world.Employee.Id).Action);
        Assert.Equal(547, await Sql.ErrorNumberOfAsync("UPDATE pay.PayItem SET CountedDays = 1 WHERE Id = @id", ("@id", id)));
    }
}
