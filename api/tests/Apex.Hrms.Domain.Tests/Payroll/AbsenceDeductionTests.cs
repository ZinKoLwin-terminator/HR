using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>
/// The absence deduction rule and its payslip line (ABS). The customer's example: a basic of 450000 over a fixed 30 days costs 15000
/// a day. All figures are fictional. SAMPLE rules.
/// </summary>
public sealed class AbsenceDeductionTests
{
    private const int CompanyId = 3;
    private static readonly DateOnly December = new(2026, 12, 1);

    private static readonly AbsenceDeductionPolicyDetails Valid = new(null, true, December, AbsenceDivisorMethod.FixedDays, 30);

    private static PayInput Month(decimal basic, AbsenceDeduction? absence, DateOnly? joined = null, decimal unpaidLeaveDays = 0m) => new(
        basic,
        [],
        December,
        new DateOnly(2026, 12, 31),
        joined ?? new DateOnly(2020, 1, 1),
        null,
        WorkingDays: 23,
        unpaidLeaveDays,
        [],
        Absence: absence);

    // ---- The rule ----

    [Fact]
    public void A_rule_applies_from_its_month_while_it_is_active()
    {
        var policy = AbsenceDeductionPolicy.Create(Valid).Value;

        Assert.True(policy.AppliesTo(December));
        Assert.True(policy.AppliesTo(new DateOnly(2027, 1, 1)));
        Assert.False(policy.AppliesTo(new DateOnly(2026, 11, 1)));
        Assert.True(policy.Update(Valid with { IsActive = false }).IsSuccess);
        Assert.False(policy.AppliesTo(December));
    }

    [Theory]
    [InlineData(AbsenceDivisorMethod.FixedDays, 30, 30)]
    [InlineData(AbsenceDivisorMethod.WorkingDays, null, 23)]
    [InlineData(AbsenceDivisorMethod.CalendarDays, null, 31)]
    public void The_divisor_is_the_fixed_days_the_working_days_or_the_calendar_days(AbsenceDivisorMethod method, int? days, int expected)
    {
        var policy = AbsenceDeductionPolicy.Create(Valid with { DivisorMethod = method, DivisorDays = days }).Value;

        Assert.Equal(expected, policy.Divisor(workingDays: 23, calendarDays: 31));
        Assert.Equal(450_000m / expected, policy.DailyRate(450_000m, 23, 31));
    }

    [Fact]
    public void Days_given_with_another_method_are_dropped()
    {
        var policy = AbsenceDeductionPolicy.Create(Valid with { DivisorMethod = AbsenceDivisorMethod.WorkingDays, DivisorDays = 30 }).Value;

        Assert.Null(policy.DivisorDays);
        Assert.Equal(0m, policy.DailyRate(1000m, workingDays: 0, calendarDays: 31));
    }

    [Fact]
    public void A_bad_rule_is_refused_with_every_problem()
    {
        var result = AbsenceDeductionPolicy.Create(Valid with { EffectiveFrom = new DateOnly(2026, 12, 2), DivisorDays = 0 });

        Assert.True(result.IsFailure);
        Assert.Equal(["divisorDays", "effectiveFrom"], result.Error.FieldErrors!.Keys.Order(StringComparer.Ordinal));
        Assert.True(AbsenceDeductionPolicy.Create(Valid with { DivisorDays = 32 }).IsFailure);
        Assert.True(AbsenceDeductionPolicy.Create(Valid with { DivisorDays = null }).IsFailure);
        Assert.True(AbsenceDeductionPolicy.Create(Valid with { EffectiveFrom = default }).IsFailure);
        Assert.True(AbsenceDeductionPolicy.Create(Valid with { DivisorMethod = (AbsenceDivisorMethod)9, DivisorDays = null }).IsFailure);
    }

    [Fact]
    public void A_company_rule_wins_over_the_rule_for_every_company()
    {
        var everyone = AbsenceDeductionPolicy.Create(Valid).Value;
        var own = AbsenceDeductionPolicy.Create(Valid with { CompanyId = CompanyId, IsActive = false }).Value;

        Assert.Same(own, AbsenceDeductionPolicy.For([everyone, own], CompanyId));
        Assert.Same(everyone, AbsenceDeductionPolicy.For([everyone, own], 99));
        Assert.Null(AbsenceDeductionPolicy.For([own], 99));
    }

    [Fact]
    public void The_divisor_method_is_stored_as_its_name()
    {
        Assert.Equal("CalendarDays", AbsenceDivisorMethodText.ToText(AbsenceDivisorMethod.CalendarDays));
        Assert.True(AbsenceDivisorMethodText.TryParse("WorkingDays", out var parsed));
        Assert.Equal(AbsenceDivisorMethod.WorkingDays, parsed);
        Assert.False(AbsenceDivisorMethodText.TryParse("Monthly", out _));
    }

    // ---- The payslip line ----

    [Theory]
    [InlineData("450000", "3", "45000", "3 day(s) × 15000")]
    [InlineData("500000", "1", "16666.67", "1 day(s) × 16666.67")]
    [InlineData("500000", "1.5", "25000", "1.5 day(s) × 16666.67")]
    public void Absent_days_cost_the_basic_over_the_divisor_each(string basic, string days, string amount, string basis)
    {
        var pay = PayCalculator.Calculate(Month(Dec(basic), new AbsenceDeduction(Dec(days), 30)))!;

        Assert.Equal(new PayLineResult("ABS", "Absence", Dec(amount), basis), pay.Deductions.Single(line => line.Code == PayrollRules.AbsenceCode));
        Assert.Equal(Dec(amount), pay.TotalDeductions);
        Assert.Equal(pay.Gross - Dec(amount), pay.Net);
    }

    [Fact]
    public void The_absence_line_follows_unpaid_leave_and_precedes_the_pay_item_deductions()
    {
        var item = new PayLineResult("LOAN", "Loan", 100m, "Pay item");
        var pay = PayCalculator.Calculate(Month(450_000m, new AbsenceDeduction(1m, 30), unpaidLeaveDays: 1m) with { ItemDeductions = [item] })!;

        Assert.Equal(["UL", "ABS", "LOAN"], pay.Deductions.Select(line => line.Code));
    }

    [Fact]
    public void No_days_no_divisor_or_no_rule_means_no_line()
    {
        Assert.Empty(PayCalculator.Calculate(Month(450_000m, new AbsenceDeduction(0m, 30)))!.Deductions);
        Assert.Empty(PayCalculator.Calculate(Month(450_000m, new AbsenceDeduction(2m, 0)))!.Deductions);
        Assert.Empty(PayCalculator.Calculate(Month(450_000m, null))!.Deductions);
    }

    [Fact]
    public void The_line_never_exceeds_the_prorated_basic()
    {
        // Joined on 22 December: 10 of 31 days, basic 3100 prorated to 1000; 25 absent days at 3100 / 30 would be 2583.33.
        var pay = PayCalculator.Calculate(Month(3100m, new AbsenceDeduction(25m, 30), joined: new DateOnly(2026, 12, 22)))!;

        Assert.Equal(1000m, pay.Basic);
        Assert.Equal(1000m, pay.Deductions.Single(line => line.Code == "ABS").Amount);
        Assert.Equal(0m, pay.Net);
    }

    private static decimal Dec(string text) => decimal.Parse(text, System.Globalization.CultureInfo.InvariantCulture);
}
