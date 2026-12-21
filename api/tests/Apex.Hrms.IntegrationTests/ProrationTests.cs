using Apex.Hrms.Application.Payroll.Assignments;
using Apex.Hrms.Application.Payroll.Proration;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The salary proration rule against the real schema: the rule through EF with its checks and unique key, and the prorated basic a
/// processed run stores. The test employee joins on 27 January of the reserved test year (5 of 31 days employed, 26 not) on a basic of
/// 3000; the rule of the test company prorates on a fixed 30-day month: 3000 × 4 / 30 = 400. Fictional figures.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class ProrationTests : PayrollTestBase
{
    private Task<Result<ProrationPolicyDto>> CreateRuleAsync(int companyId, string method = "FixedDays", int? days = 30) =>
        InScopeAsync(sp => sp.GetRequiredService<IProrationPolicyHandler>().CreateAsync(
            new ProrationPolicyRequest(companyId, true, new DateOnly(Year, 1, 1), method, days),
            default));

    [IntegrationFact]
    public async Task A_rule_is_stored_with_its_days_and_a_company_has_one_rule()
    {
        var world = await SeedPayrollAsync();

        var rule = Succeeded(await CreateRuleAsync(world.Employee.CompanyId));
        var listed = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IProrationPolicyHandler>().ListAsync(default)));
        var twice = await CreateRuleAsync(world.Employee.CompanyId, "CalendarDays", null);

        var stored = Assert.Single(listed, policy => policy.Id == rule.Id);
        Assert.Equal(("FixedDays", (int?)30, new DateOnly(Year, 1, 1)), (stored.Method, stored.FixedDays, stored.EffectiveFrom));
        Assert.Equal(["companyId"], twice.Error.FieldErrors!.Keys);
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.ProrationPolicy SET FixedDays = NULL WHERE Id = @id", ("@id", rule.Id)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.ProrationPolicy SET FixedDays = 27 WHERE Id = @id", ("@id", rule.Id)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.ProrationPolicy SET Method = 'CalendarDays' WHERE Id = @id", ("@id", rule.Id)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.ProrationPolicy SET Method = 'WorkingDays', FixedDays = NULL WHERE Id = @id", ("@id", rule.Id)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.ProrationPolicy SET EffectiveFrom = DATEFROMPARTS(@year, 1, 2) WHERE Id = @id", ("@id", rule.Id), ("@year", Year)));
    }

    [IntegrationFact]
    public async Task Processing_stores_the_basic_prorated_on_the_fixed_month()
    {
        var world = await SeedPayrollAsync(joined: new DateOnly(Year, 1, 27), basic: 3000m);
        Succeeded(await CreateRuleAsync(world.Employee.CompanyId));

        var run = await ProcessedAsync(await CreateRunAsync());

        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items, p => p.EmployeeId == world.Employee.Id);
        Assert.Equal((400m, 31, 5), (payslip.BasicSalary, payslip.PeriodDays, payslip.DaysEmployed));
        var transport = Assert.Single(payslip.Earnings, line => line.Basis.StartsWith("Fixed 50", StringComparison.Ordinal));
        Assert.Equal((6.67m, "Fixed 50, 26 of 30 days not employed"), (transport.Amount, transport.Basis));
        Assert.Equal(400m, await ScalarAsync<decimal>("SELECT BasicSalary FROM pay.Payslip WHERE Id = @id", ("@id", payslip.Id)));
    }

    [IntegrationFact]
    public async Task Processing_stores_a_raise_in_the_month_by_the_days_of_each_salary_with_its_note()
    {
        var world = await SeedPayrollAsync(basic: 3000m);
        Succeeded(await CreateAsync<SalaryAssignmentCreateRequest, SalaryAssignmentDto>(
            new SalaryAssignmentCreateRequest(world.Employee.Id, world.Structure.Id, 4000m, new DateOnly(Year, 1, 16), null)));

        var run = await ProcessedAsync(await CreateRunAsync());

        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items, p => p.EmployeeId == world.Employee.Id);
        Assert.Equal((3516.13m, "15/31 days × 3000 + 16/31 days × 4000"), (payslip.BasicSalary, payslip.BasicNote));
        Assert.Equal([351.61m, 50m], payslip.Earnings.Select(line => line.Amount));
        Assert.Equal(1, await ScalarAsync<int>(
            "SELECT COUNT(*) FROM pay.PayslipLine WHERE PayslipId = @id AND SortOrder = 0 AND Code = 'BASIC' AND Amount = 0", ("@id", payslip.Id)));
    }
}
