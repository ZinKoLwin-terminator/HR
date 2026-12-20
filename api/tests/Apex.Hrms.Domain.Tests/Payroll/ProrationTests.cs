using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>
/// The salary proration rule and the fixed-month basis. The customer's example: a basic of 330000, employed 5 of the 31 days of July
/// (26 days not employed), is 330000 × 4 / 30 = 44000. All figures are fictional. SAMPLE rules.
/// </summary>
public sealed class ProrationTests
{
    private const int CompanyId = 3;
    private static readonly DateOnly July = new(2026, 7, 1);

    private static readonly ProrationPolicyDetails Valid = new(null, true, July, ProrationMethod.FixedDays, 30);

    private static readonly SalaryComponent Transport = SalaryComponent.Create(
        new SalaryComponentDetails("TRANSPORT", "Transport", ComponentType.Earning, CalculationMethod.Fixed, 3000m, null), RecordStatus.Active).Value;

    private static readonly SalaryComponent Housing = SalaryComponent.Create(
        new SalaryComponentDetails("HOUSING", "Housing", ComponentType.Earning, CalculationMethod.PercentOfBasic, 10m, null), RecordStatus.Active).Value;

    private static PayInput Month(
        decimal basic,
        DateOnly start,
        DateOnly? joined = null,
        DateOnly? exit = null,
        ProrationBasis? basis = null,
        IReadOnlyList<SalaryComponent>? components = null) => new(
        basic,
        components ?? [],
        start,
        start.AddMonths(1).AddDays(-1),
        joined ?? new DateOnly(2020, 1, 1),
        exit,
        WorkingDays: 22,
        UnpaidLeaveDays: 0m,
        [],
        Proration: basis);

    // ---- The rule ----

    [Fact]
    public void A_rule_applies_from_its_month_while_it_is_active()
    {
        var policy = ProrationPolicy.Create(Valid).Value;

        Assert.True(policy.AppliesTo(July));
        Assert.True(policy.AppliesTo(new DateOnly(2026, 8, 1)));
        Assert.False(policy.AppliesTo(new DateOnly(2026, 6, 1)));
        Assert.True(policy.Update(Valid with { IsActive = false }).IsSuccess);
        Assert.False(policy.AppliesTo(July));
    }

    [Fact]
    public void A_company_rule_wins_over_the_rule_for_every_company_even_when_it_is_off()
    {
        var everyone = ProrationPolicy.Create(Valid).Value;
        var own = ProrationPolicy.Create(Valid with { CompanyId = CompanyId, IsActive = false }).Value;

        Assert.Same(own, ProrationPolicy.For([everyone, own], CompanyId));
        Assert.Same(everyone, ProrationPolicy.For([everyone, own], 99));
        Assert.Null(ProrationPolicy.For([own], 99));
        Assert.Null(ProrationPolicy.BasisFor([everyone, own], CompanyId, July));
        Assert.Equal(new ProrationBasis(30), ProrationPolicy.BasisFor([everyone, own], 99, July));
        Assert.Null(ProrationPolicy.BasisFor([everyone], 99, new DateOnly(2026, 6, 1)));
        Assert.Null(ProrationPolicy.BasisFor([], 99, July));
    }

    [Fact]
    public void Calendar_days_have_no_fixed_basis_and_their_days_are_dropped()
    {
        var policy = ProrationPolicy.Create(Valid with { Method = ProrationMethod.CalendarDays, FixedDays = 30 }).Value;

        Assert.Null(policy.FixedDays);
        Assert.Null(policy.Basis);
        Assert.Null(ProrationPolicy.BasisFor([policy], CompanyId, July));
    }

    [Fact]
    public void A_bad_rule_is_refused_with_every_problem()
    {
        var result = ProrationPolicy.Create(Valid with { EffectiveFrom = new DateOnly(2026, 7, 2), FixedDays = 27 });

        Assert.True(result.IsFailure);
        Assert.Equal(["effectiveFrom", "fixedDays"], result.Error.FieldErrors!.Keys.Order(StringComparer.Ordinal));
        Assert.True(ProrationPolicy.Create(Valid with { FixedDays = 32 }).IsFailure);
        Assert.True(ProrationPolicy.Create(Valid with { FixedDays = null }).IsFailure);
        Assert.True(ProrationPolicy.Create(Valid with { EffectiveFrom = default }).IsFailure);
        Assert.True(ProrationPolicy.Create(Valid with { Method = (ProrationMethod)9, FixedDays = null }).IsFailure);
        Assert.True(ProrationPolicy.Create(Valid with { FixedDays = 28 }).IsSuccess);
        Assert.True(ProrationPolicy.Create(Valid with { FixedDays = 31 }).IsSuccess);
    }

    [Fact]
    public void The_method_is_stored_as_its_name()
    {
        Assert.Equal("FixedDays", ProrationMethodText.ToText(ProrationMethod.FixedDays));
        Assert.True(ProrationMethodText.TryParse("CalendarDays", out var parsed));
        Assert.Equal(ProrationMethod.CalendarDays, parsed);
        Assert.False(ProrationMethodText.TryParse("WorkingDays", out _));
    }

    // ---- The basis ----

    [Theory]
    [InlineData(31, 5, 4)] // the customer's July: 26 days not employed
    [InlineData(31, 31, 30)] // a full 31-day month
    [InlineData(28, 28, 30)] // a full February
    [InlineData(28, 27, 29)] // one day of February not employed
    [InlineData(31, 30, 29)]
    [InlineData(30, 15, 15)]
    [InlineData(31, 1, 0)] // 30 days not employed: nothing left
    [InlineData(31, 0, 0)]
    public void The_paid_days_are_the_fixed_days_less_the_days_not_employed_between_none_and_all(int periodDays, int daysEmployed, int paid)
    {
        Assert.Equal(paid, new ProrationBasis(30).PaidDays(periodDays, daysEmployed));
    }

    [Theory]
    [InlineData(31, 30, 30)] // joined on the 2nd of a 31-day month: the full amount, as the payroll sheet pays
    [InlineData(31, 27, 27)] // left on the 27th
    [InlineData(31, 5, 5)]
    [InlineData(31, 31, 30)] // a full month
    [InlineData(28, 27, 27)] // February: only the days employed
    [InlineData(28, 28, 30)] // a full February is still the full amount
    [InlineData(31, 0, 0)]
    public void Days_employed_pays_the_calendar_days_employed_at_most_the_fixed_days(int periodDays, int daysEmployed, int paid)
    {
        Assert.Equal(paid, new ProrationBasis(30, CountsDaysEmployed: true).PaidDays(periodDays, daysEmployed));
    }

    [Fact]
    public void A_days_employed_rule_needs_days_and_gives_its_basis()
    {
        var policy = ProrationPolicy.Create(Valid with { Method = ProrationMethod.DaysEmployed }).Value;

        Assert.Equal(new ProrationBasis(30, CountsDaysEmployed: true), policy.Basis);
        Assert.True(ProrationPolicy.Create(Valid with { Method = ProrationMethod.DaysEmployed, FixedDays = null }).IsFailure);
        Assert.Equal("DaysEmployed", ProrationMethodText.ToText(ProrationMethod.DaysEmployed));
    }

    [Fact]
    public void Days_employed_counts_only_the_first_fixed_days_of_a_31_day_month()
    {
        var october = new DateOnly(2026, 10, 1);
        var basis = new ProrationBasis(30, CountsDaysEmployed: true);
        decimal Basic(decimal salary, DateOnly? joined = null, DateOnly? exit = null) =>
            PayCalculator.Calculate(Month(salary, october, joined: joined, exit: exit, basis: basis))!.Basic;

        // Joined on the 3rd: the 3rd to the 30th = 28 days (the 31st does not count); on the 30th: 1 day.
        Assert.Equal(336_000m, Basic(360_000m, joined: new DateOnly(2026, 10, 3)));
        Assert.Equal(23_333.33m, Basic(700_000m, joined: new DateOnly(2026, 10, 30)));
        // Left on the 27th: 27 days; left on the 31st: a full month.
        Assert.Equal(450_000m, Basic(500_000m, exit: new DateOnly(2026, 10, 27)));
        Assert.Equal(500_000m, Basic(500_000m, exit: new DateOnly(2026, 10, 31)));
        // Joined on the 2nd: 29 days.
        Assert.Equal(348_000m, Basic(360_000m, joined: new DateOnly(2026, 10, 2)));
    }

    [Theory]
    [InlineData(30, 1, 31, 1)]
    [InlineData(30, 3, 31, 1)]
    [InlineData(30, 1, 27, 0)]
    [InlineData(30, 1, 28, 0)]
    [InlineData(31, 1, 31, 0)]
    public void Days_past_the_fixed_days_are_the_employed_days_after_them(int fixedDays, int first, int last, int past)
    {
        Assert.Equal(past, ProrationBasis.DaysPastFixed(fixedDays, first, last));
    }

    [Fact]
    public void The_basis_describes_the_days_not_employed()
    {
        Assert.Equal("26 of 30 days not employed", new ProrationBasis(30).Describe(31, 5));
        Assert.Equal("30 of 30 days not employed", new ProrationBasis(30).Describe(31, 1));
    }

    // ---- The calculation ----

    [Fact]
    public void The_customers_example_prorates_the_basic_on_a_fixed_thirty_day_month()
    {
        var pay = PayCalculator.Calculate(Month(330_000m, July, joined: new DateOnly(2026, 7, 27), basis: new ProrationBasis(30)))!;

        Assert.Equal(44_000m, pay.Basic);
        Assert.Equal((31, 5), (pay.PeriodDays, pay.DaysEmployed));
        // The basic was paid for 4 of 30 days, not the 5 of 31 calendar days employed (what the payslip shows as days paid).
        Assert.Equal((4, 30), (pay.PaidDays, pay.PaidDaysOf));
    }

    [Fact]
    public void Fixed_components_follow_the_basis_and_say_so_while_percentages_follow_the_prorated_basic()
    {
        var pay = PayCalculator.Calculate(Month(
            330_000m, July, joined: new DateOnly(2026, 7, 27), basis: new ProrationBasis(30), components: [Transport, Housing]))!;

        Assert.Equal(
            [
                new PayLineResult("TRANSPORT", "Transport", 400m, "Fixed 3000, 26 of 30 days not employed"),
                new PayLineResult("HOUSING", "Housing", 4_400m, "10% of basic"),
            ],
            pay.Earnings);
        Assert.Equal(48_800m, pay.Gross);
    }

    [Fact]
    public void A_leaver_is_prorated_on_the_fixed_month_too()
    {
        // Left on 10 July: 21 days not employed, 9 of 30 paid.
        var pay = PayCalculator.Calculate(Month(300_000m, July, exit: new DateOnly(2026, 7, 10), basis: new ProrationBasis(30)))!;

        Assert.Equal(90_000m, pay.Basic);
    }

    [Theory]
    [InlineData(2026, 7)]
    [InlineData(2026, 2)]
    [InlineData(2028, 2)]
    [InlineData(2026, 4)]
    public void A_full_month_is_always_the_full_amount(int year, int month)
    {
        var pay = PayCalculator.Calculate(Month(330_000m, new DateOnly(year, month, 1), basis: new ProrationBasis(30), components: [Transport]))!;

        Assert.Equal(330_000m, pay.Basic);
        Assert.Equal(new PayLineResult("TRANSPORT", "Transport", 3000m, "Fixed 3000"), Assert.Single(pay.Earnings));
    }

    [Fact]
    public void Without_a_basis_a_part_month_is_prorated_by_calendar_days_as_before()
    {
        var pay = PayCalculator.Calculate(Month(310_000m, July, joined: new DateOnly(2026, 7, 27), components: [Transport]))!;

        Assert.Equal(50_000m, pay.Basic);
        Assert.Equal(new PayLineResult("TRANSPORT", "Transport", 483.87m, "Fixed 3000"), Assert.Single(pay.Earnings));
    }

    [Fact]
    public void A_payslip_with_nothing_left_on_the_fixed_month_is_still_made()
    {
        var pay = PayCalculator.Calculate(Month(330_000m, July, joined: new DateOnly(2026, 7, 31), basis: new ProrationBasis(30)))!;

        Assert.Equal((0m, 1), (pay.Basic, pay.DaysEmployed));
    }

    [Fact]
    public void Unpaid_leave_and_absences_keep_their_own_daily_rates()
    {
        var pay = PayCalculator.Calculate(Month(330_000m, July, joined: new DateOnly(2026, 7, 27), basis: new ProrationBasis(30)) with
        {
            UnpaidLeaveDays = 1m,
            Absence = new AbsenceDeduction(1m, 30),
        })!;

        Assert.Equal(
            [("UL", 15_000m), ("ABS", 11_000m)],
            pay.Deductions.Select(line => (line.Code, line.Amount)));
    }
}
