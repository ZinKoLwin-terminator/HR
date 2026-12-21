using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>
/// A basic salary that changes in the period: 600000 until 14 December 2026 and 700000 from the 15th. The same figures as
/// salary-timeline.spec.ts in the frontend. DEMONSTRATION rules, fictional figures.
/// </summary>
public sealed class SalaryChangeTests
{
    private static readonly DateOnly Start = new(2026, 12, 1);
    private static readonly DateOnly End = new(2026, 12, 31);
    private static readonly DateOnly LongAgo = new(2020, 1, 1);

    private static readonly SalaryComponent[] Staff =
    [
        Component("HOUSING", ComponentType.Earning, CalculationMethod.PercentOfBasic, 10m),
        Component("TRANSPORT", ComponentType.Earning, CalculationMethod.Fixed, 50_000m),
        Component("MEAL", ComponentType.Earning, CalculationMethod.Fixed, 30_000m),
        Component("TAX", ComponentType.Deduction, CalculationMethod.PercentOfGross, 5m),
        Component("SOCIAL", ComponentType.Deduction, CalculationMethod.PercentOfGross, 2m),
    ];

    private static SalaryComponent Component(string code, ComponentType type, CalculationMethod calculation, decimal value) =>
        SalaryComponent.Create(new SalaryComponentDetails(code, code, type, calculation, value, null), RecordStatus.Active).Value;

    private static DateOnly December(int day) => new(2026, 12, day);

    /// <summary>Assignments newest first, as the callers keep them.</summary>
    private static List<SalaryAssignment> Salaries(params (DateOnly From, decimal Basic)[] rows) =>
        [.. rows.OrderByDescending(row => row.From).Select(row => SalaryAssignment.Create(new SalaryAssignmentDetails(1, 1, row.Basic, row.From, null)).Value)];

    private static List<SalaryAssignment> RaisedOn(int day) => Salaries((LongAgo, 600_000m), (December(day), 700_000m));

    private static PayResult Pay(
        IReadOnlyList<SalaryPart> parts,
        ProrationBasis? proration = null,
        DateOnly? joined = null,
        DateOnly? exit = null,
        int? absenceDivisor = null,
        IReadOnlyList<SalaryComponent>? components = null) =>
        PayCalculator.Calculate(new PayInput(
            700_000m,
            components ?? Staff,
            Start,
            End,
            joined ?? LongAgo,
            exit,
            WorkingDays: 23,
            UnpaidLeaveDays: 0m,
            OvertimeLines: [],
            Absence: absenceDivisor is { } divisor ? new AbsenceDeduction(0m, divisor) : null,
            Proration: proration,
            SalaryParts: parts))!;

    private static PayResult Raised(int day, ProrationBasis? proration = null, DateOnly? joined = null, DateOnly? exit = null) =>
        Pay(SalaryTimeline.PartsOf(RaisedOn(day), Start, End, joined ?? LongAgo, exit), proration, joined, exit);

    // ---- The parts of a period ----

    [Fact]
    public void A_raise_on_the_fifteenth_splits_the_month_in_two()
    {
        Assert.Equal(
            [new SalaryPart(600_000m, Start, December(14)), new SalaryPart(700_000m, December(15), End)],
            SalaryTimeline.PartsOf(RaisedOn(15), Start, End, LongAgo, null));
    }

    [Fact]
    public void One_salary_is_one_part()
    {
        SalaryPart[] whole = [new(700_000m, Start, End)];

        Assert.Equal(whole, SalaryTimeline.PartsOf(RaisedOn(1), Start, End, LongAgo, null));

        // Only the structure changes, or the salary changes to the same amount.
        Assert.Equal(whole, SalaryTimeline.PartsOf(Salaries((LongAgo, 700_000m), (December(15), 700_000m)), Start, End, LongAgo, null));

        // The first salary was given some days after joining: it counts from joining.
        Assert.Equal(whole, SalaryTimeline.PartsOf(Salaries((December(10), 700_000m)), Start, End, December(5), null));
        Assert.Empty(SalaryTimeline.PartsOf([], Start, End, LongAgo, null));
    }

    [Fact]
    public void A_raise_outside_the_employment_or_the_period_splits_nothing()
    {
        SalaryPart[] old = [new(600_000m, Start, End)];

        Assert.Equal(old, SalaryTimeline.PartsOf(RaisedOn(20), Start, End, LongAgo, December(10)));
        Assert.Equal(old, SalaryTimeline.PartsOf(Salaries((LongAgo, 600_000m), (new DateOnly(2027, 1, 5), 700_000m)), Start, End, LongAgo, null));
    }

    [Fact]
    public void The_salary_of_a_day_is_the_one_in_force_on_it()
    {
        var salaries = RaisedOn(15);

        Assert.Equal(600_000m, SalaryTimeline.On(salaries, December(14))!.BasicSalary);
        Assert.Equal(700_000m, SalaryTimeline.On(salaries, December(15))!.BasicSalary);
        Assert.Equal(600_000m, SalaryTimeline.On(salaries, new DateOnly(2019, 1, 1))!.BasicSalary);
        Assert.Null(SalaryTimeline.On([], December(1)));
    }

    // ---- The pay ----

    [Fact]
    public void The_basic_is_split_by_days_and_the_percentages_follow_it()
    {
        var pay = Raised(15);

        Assert.Equal(654_838.71m, pay.Basic); // 600000 × 14/31 + 700000 × 17/31
        Assert.Equal("14/31 days × 600000 + 17/31 days × 700000", pay.BasicNote);
        Assert.Equal([65_483.87m, 50_000m, 30_000m], pay.Earnings.Select(line => line.Amount));
        Assert.Equal(800_322.58m, pay.Gross);
        Assert.Equal([40_016.13m, 16_006.45m], pay.Deductions.Select(line => line.Amount));
        Assert.Equal(744_300m, pay.Net);
        Assert.Equal((31, 31, 31), (pay.DaysEmployed, pay.PaidDays, pay.PaidDaysOf));
    }

    [Fact]
    public void A_raise_from_the_first_pays_the_whole_month_and_has_no_note()
    {
        var pay = Raised(1);

        Assert.Equal((700_000m, null), (pay.Basic, pay.BasicNote));
        Assert.Equal(790_500m, pay.Net);
    }

    [Fact]
    public void Two_raises_in_a_month_make_three_parts()
    {
        var parts = SalaryTimeline.PartsOf(
            Salaries((LongAgo, 600_000m), (December(11), 700_000m), (December(21), 800_000m)), Start, End, LongAgo, null);

        var pay = Pay(parts);

        Assert.Equal(703_225.81m, pay.Basic); // (6000000 + 7000000 + 8800000) / 31
        Assert.Equal("10/31 days × 600000 + 10/31 days × 700000 + 11/31 days × 800000", pay.BasicNote);
    }

    [Theory]
    [InlineData(false, 15, "14/30 days × 600000 + 16/30 days × 700000", 653_333.33)]
    [InlineData(true, 15, "14/30 days × 600000 + 16/30 days × 700000", 653_333.33)]
    [InlineData(true, 31, "30/30 days × 600000 + 0/30 days × 700000", 600_000)]
    public void On_a_fixed_month_the_paid_days_are_shared_and_the_new_salary_has_the_rest(bool daysEmployed, int day, string note, double basic)
    {
        var pay = Raised(day, new ProrationBasis(30, daysEmployed));

        Assert.Equal((note, (decimal)basic), (pay.BasicNote, pay.Basic));
        Assert.Equal((30, 30), (pay.PaidDays, pay.PaidDaysOf));
    }

    [Fact]
    public void A_joiner_and_a_leaver_are_paid_only_their_own_days_of_each_salary()
    {
        var joiner = Raised(15, joined: December(10));
        Assert.Equal("5/31 days × 600000 + 17/31 days × 700000", joiner.BasicNote);
        Assert.Equal(480_645.16m, joiner.Basic);
        Assert.Equal((22, 31), (joiner.PaidDays, joiner.PaidDaysOf));

        var leaver = Raised(15, new ProrationBasis(30), exit: December(20)); // 11 days not employed: 19 of 30
        Assert.Equal("14/30 days × 600000 + 5/30 days × 700000", leaver.BasicNote);
        Assert.Equal(396_666.67m, leaver.Basic);
    }

    [Fact]
    public void Unpaid_leave_and_absences_cost_the_daily_rate_of_their_own_salary()
    {
        var pay = Pay(
            [
                new SalaryPart(600_000m, Start, December(14), UnpaidLeaveDays: 1m, AbsentDays: 0.5m),
                new SalaryPart(700_000m, December(15), End, UnpaidLeaveDays: 2m, AbsentDays: 1m),
            ],
            absenceDivisor: 30,
            components: []);

        Assert.Equal(
            [
                new PayLineResult("UL", "Unpaid leave", 26_086.96m, "1 day(s) × 26086.96"),
                new PayLineResult("UL", "Unpaid leave", 60_869.57m, "2 day(s) × 30434.78"),
                new PayLineResult("ABS", "Absence", 10_000m, "0.5 day(s) × 20000"),
                new PayLineResult("ABS", "Absence", 23_333.33m, "1 day(s) × 23333.33"),
            ],
            pay.Deductions);
    }

    [Fact]
    public void The_absences_of_all_salaries_together_never_pass_the_basic()
    {
        var pay = Pay(
            [
                new SalaryPart(600_000m, Start, December(14), AbsentDays: 30m),
                new SalaryPart(700_000m, December(15), End, AbsentDays: 30m),
            ],
            absenceDivisor: 30,
            components: []);

        Assert.Equal(pay.Basic, pay.Deductions.Sum(line => line.Amount));
        Assert.Equal(0m, pay.Net);
    }

    [Fact]
    public void A_note_longer_than_a_payslip_line_is_shortened()
    {
        var parts = SalaryTimeline.PartsOf(
            Salaries((LongAgo, 600_000.25m), (December(5), 700_000.25m), (December(10), 800_000.25m), (December(15), 900_000.25m), (December(20), 950_000.25m)),
            Start,
            End,
            LongAgo,
            null);

        Assert.Equal("5 salaries in the month, each for its own days", Pay(parts).BasicNote);
    }
}
