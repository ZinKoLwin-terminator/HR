using System.Globalization;
using Apex.Hrms.Application.Payroll.Absences;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The absence deduction against the real schema: the rule through EF with its checks and unique key, and the ABS line a processed run
/// stores. The test employee has no attendance in the reserved test year, so every scheduled day of January counts as absent; the
/// rule of the test company divides the basic of 1000 by 30. Fictional figures.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class AbsenceDeductionTests : PayrollTestBase
{
    private Task<Result<AbsenceDeductionPolicyDto>> CreateRuleAsync(int companyId, string method = "FixedDays", int? days = 30) =>
        InScopeAsync(sp => sp.GetRequiredService<IAbsenceDeductionPolicyHandler>().CreateAsync(
            new AbsenceDeductionPolicyRequest(companyId, true, new DateOnly(Year, 1, 1), method, days),
            default));

    [IntegrationFact]
    public async Task A_rule_is_stored_with_its_divisor_and_a_company_has_one_rule()
    {
        var world = await SeedPayrollAsync();

        var rule = Succeeded(await CreateRuleAsync(world.Employee.CompanyId));
        var listed = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IAbsenceDeductionPolicyHandler>().ListAsync(default)));
        var twice = await CreateRuleAsync(world.Employee.CompanyId, "WorkingDays", null);

        var stored = Assert.Single(listed, policy => policy.Id == rule.Id);
        Assert.Equal(("FixedDays", (int?)30, new DateOnly(Year, 1, 1)), (stored.DivisorMethod, stored.DivisorDays, stored.EffectiveFrom));
        Assert.Equal(["companyId"], twice.Error.FieldErrors!.Keys);
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.AbsenceDeductionPolicy SET DivisorDays = NULL WHERE Id = @id", ("@id", rule.Id)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.AbsenceDeductionPolicy SET DivisorMethod = 'CalendarDays' WHERE Id = @id", ("@id", rule.Id)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(
            "UPDATE pay.AbsenceDeductionPolicy SET EffectiveFrom = DATEFROMPARTS(@year, 1, 2) WHERE Id = @id", ("@id", rule.Id), ("@year", Year)));
    }

    [IntegrationFact]
    public async Task Processing_stores_the_absence_line_after_the_other_deductions()
    {
        var world = await SeedPayrollAsync();
        Succeeded(await CreateRuleAsync(world.Employee.CompanyId));

        var run = await ProcessedAsync(await CreateRunAsync());

        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items, p => p.EmployeeId == world.Employee.Id);
        var line = Assert.Single(payslip.Deductions, deduction => deduction.Code == "ABS");
        var days = decimal.Parse(line.Basis.Split(' ')[0], CultureInfo.InvariantCulture);
        Assert.True(days > 0);
        Assert.Equal(("Absence", Math.Round(days * 1000m / 30m, 2, MidpointRounding.AwayFromZero), "day(s) × 33.33"), (line.Name, line.Amount, line.Basis[(line.Basis.IndexOf(' ', StringComparison.Ordinal) + 1)..]));
        Assert.Equal("ABS", payslip.Deductions[^1].Code);
        Assert.Equal(line.Amount, await ScalarAsync<decimal>(
            "SELECT Amount FROM pay.PayslipLine WHERE PayslipId = @id AND Code = 'ABS' AND LineType = 'Deduction'", ("@id", payslip.Id)));
    }
}
