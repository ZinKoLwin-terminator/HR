using Apex.Hrms.Application.Organization.Companies;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Proration;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// The salary proration rule through payroll processing and the rule handler. October 2026 has 31 days; the joiner starts on
/// 27 October (5 days employed, 26 not) on a basic of 3000, so a fixed 30-day month pays 3000 × 4 / 30 = 400 and calendar days pay
/// 3000 × 5 / 31 = 483.87. The seeded employee works the whole month. All figures and people are fictional.
/// </summary>
public sealed class ProrationTests : IDisposable
{
    private static readonly DateOnly October = new(2026, 10, 1);

    private readonly TestHost host = new();
    private PayrollSeed seed = null!;

    public void Dispose() => host.Dispose();

    private IProrationPolicyHandler Policies => host.Get<IProrationPolicyHandler>();

    private static ProrationPolicyRequest Rule(
        int? companyId = null,
        bool active = true,
        DateOnly? from = null,
        string method = "FixedDays",
        int? days = 30,
        string? rowVersion = null) => new(companyId, active, from ?? October, method, days, rowVersion);

    private async Task SeedAsync(ProrationPolicyRequest? rule = null)
    {
        seed = await host.SeedPayrollAsync();
        if (rule is not null)
        {
            ResultAssert.Succeeded(await Policies.CreateAsync(rule, default));
        }
    }

    private async Task<(PayslipDto Joiner, PayslipDto Full)> ProcessOctoberAsync()
    {
        var joiner = await host.CreatePayrollEmployeeAsync(seed.Org, "noor.test@example.test", joined: new DateOnly(2026, 10, 27), accountNumber: "2234567890");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(joiner.Id, seed.Structure.Id, basic: 3000m, from: new DateOnly(2026, 10, 27)));
        var run = await host.ProcessedAsync(await host.CreateRunAsync(month: 10));
        var payslips = ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: run.Id))).Items;
        return (payslips.Single(p => p.EmployeeId == joiner.Id), payslips.Single(p => p.EmployeeId == seed.Employee.Id));
    }

    private static PayLineDto Transport(PayslipDto payslip) => payslip.Earnings.Single(line => line.Code == "TRANSPORT");

    // ---- Processing ----

    [Fact]
    public async Task A_part_month_is_prorated_on_the_fixed_month_and_a_full_month_is_paid_in_full()
    {
        await SeedAsync(Rule());

        var (joiner, full) = await ProcessOctoberAsync();

        Assert.Equal(400m, joiner.BasicSalary);
        Assert.Equal((31, 5), (joiner.PeriodDays, joiner.DaysEmployed));
        Assert.Equal((6.67m, "Fixed 50, 26 of 30 days not employed"), (Transport(joiner).Amount, Transport(joiner).Basis));
        Assert.Equal(1000m, full.BasicSalary);
        Assert.Equal((50m, "Fixed 50"), (Transport(full).Amount, Transport(full).Basis));
    }

    [Fact]
    public async Task The_basic_line_and_the_days_paid_say_the_days_of_the_fixed_month_not_the_calendar_days_employed()
    {
        await SeedAsync(Rule());

        var (joiner, full) = await ProcessOctoberAsync();

        // Regression: the payslip said "Prorated, 5 of 31 days" while the basic was 3000 × 4 / 30.
        Assert.Equal((4, 30), (joiner.PaidDays, joiner.PaidDaysOf));
        Assert.Equal((30, 30), (full.PaidDays, full.PaidDaysOf));
        var document = PayslipDocuments.Model(joiner, "October 2026", new DateOnly(2026, 10, 31), "MMK", "Sample");
        Assert.Equal(new PayslipDocumentLine("Basic salary", "Prorated, 4 of 30 days", 400m), document.Earnings[0]);
        Assert.Equal((4, 30), (document.PaidDays, document.PaidDaysOf));
        Assert.Equal("Monthly", PayslipDocuments.Model(full, "October 2026", new DateOnly(2026, 10, 31), "MMK", "Sample").Earnings[0].Basis);
    }

    [Fact]
    public async Task Without_a_rule_a_part_month_is_prorated_by_calendar_days()
    {
        await SeedAsync();

        var (joiner, _) = await ProcessOctoberAsync();

        Assert.Equal(483.87m, joiner.BasicSalary);
        Assert.Equal((8.06m, "Fixed 50"), (Transport(joiner).Amount, Transport(joiner).Basis));
        Assert.Equal((5, 31), (joiner.PaidDays, joiner.PaidDaysOf));
        Assert.Equal(
            "Prorated, 5 of 31 days",
            PayslipDocuments.Model(joiner, "October 2026", new DateOnly(2026, 10, 31), "MMK", "Sample").Earnings[0].Basis);
    }

    [Fact]
    public async Task A_calendar_days_rule_or_a_month_before_the_rule_starts_prorates_by_calendar_days()
    {
        await SeedAsync(Rule(from: new DateOnly(2026, 11, 1)));
        ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id, method: "CalendarDays", days: null), default));

        Assert.Equal(483.87m, (await ProcessOctoberAsync()).Joiner.BasicSalary);
    }

    [Fact]
    public async Task The_company_rule_wins_over_the_rule_for_every_company_even_when_it_is_off()
    {
        await SeedAsync(Rule());
        ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id, active: false), default));

        Assert.Equal(483.87m, (await ProcessOctoberAsync()).Joiner.BasicSalary);
    }

    [Fact]
    public async Task The_company_rule_applies_when_the_rule_for_every_company_is_calendar_days()
    {
        await SeedAsync(Rule(method: "CalendarDays", days: null));
        ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id), default));

        Assert.Equal(400m, (await ProcessOctoberAsync()).Joiner.BasicSalary);
    }

    // ---- Rules ----

    [Fact]
    public async Task A_rule_is_created_listed_changed_and_only_a_company_rule_can_be_deleted()
    {
        await SeedAsync(Rule());
        var everyone = Assert.Single(ResultAssert.Succeeded(await Policies.ListAsync(default)));
        Assert.Equal((null, true, October, "FixedDays", (int?)30), (everyone.CompanyId, everyone.IsActive, everyone.EffectiveFrom, everyone.Method, everyone.FixedDays));

        var changed = ResultAssert.Succeeded(await Policies.UpdateAsync(everyone.Id, Rule(method: "CalendarDays", days: 30, rowVersion: Requests.Version(everyone.RowVersion)), default));
        Assert.Equal(("CalendarDays", (int?)null), (changed.Method, changed.FixedDays));

        var own = ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id), default));
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id), default), "companyId", "A proration rule already exists for this scope.");

        ResultAssert.Failed(await Policies.DeleteAsync(changed.Id, Requests.Version(changed.RowVersion), default), ErrorType.Conflict);
        Assert.True((await Policies.DeleteAsync(own.Id, Requests.Version(own.RowVersion), default)).IsSuccess);
        Assert.Single(ResultAssert.Succeeded(await Policies.ListAsync(default)));
        Assert.Equal("Proration rule \"company #" + seed.Org.Company.Id + " (active)\" deleted", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_bad_rule_is_refused()
    {
        await SeedAsync();

        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(method: "WorkingDays"), default), "method");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(days: 27), default), "fixedDays");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(days: null), default), "fixedDays");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(from: new DateOnly(2026, 10, 2)), default), "effectiveFrom");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(companyId: 999), default), "companyId", "Company #999 was not found.");
        Assert.Empty(host.Repository<ProrationPolicy>().Items);
    }

    [Fact]
    public async Task A_company_with_a_rule_cannot_be_deleted()
    {
        await SeedAsync();
        var company = await host.CreateCompanyAsync("PRC", "Proration Test Co");
        ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: company.Id), default));

        var deleted = await host.Get<IDeleteHandler<CompanyDto>>().HandleAsync(company.Id, Requests.Version(company.RowVersion), default);

        Assert.True(deleted.IsFailure);
        Assert.Contains("proration rule(s)", deleted.Error.Message, StringComparison.Ordinal);
    }
}
