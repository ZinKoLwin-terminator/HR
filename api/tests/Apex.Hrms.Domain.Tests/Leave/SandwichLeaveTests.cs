using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Domain.Tests.Leave;

/// <summary>Friday 1 and Monday 4 January 2027 are holidays in these tests; the weekend is Saturday and Sunday.</summary>
public sealed class SandwichLeaveTests
{
    private static readonly HashSet<DayOfWeek> Weekend = [DayOfWeek.Saturday, DayOfWeek.Sunday];
    private static readonly HashSet<DateOnly> Holidays = [Jan(1), Jan(4)];

    private static DateOnly Jan(int day) => new(2027, 1, day);

    private static SandwichLeaveRuleDetails Details(
        bool holiday = true,
        bool weekend = true,
        int? exemptFrom = 5,
        DateOnly? from = null) => new(null, holiday, weekend, exemptFrom, from ?? new DateOnly(2026, 12, 1));

    private static SandwichLeaveRule Rule(bool holiday = true, bool weekend = true, int? exemptFrom = 5, DateOnly? from = null) =>
        SandwichLeaveRule.Create(Details(holiday, weekend, exemptFrom, from)).Value;

    private static SandwichLeaveSpan Leave(int id, DateOnly start, DateOnly? end = null, bool halfDay = false) =>
        new(id, start, end ?? start, halfDay);

    private static IReadOnlyList<SandwichDay> Unpaid(SandwichLeaveRule? rule, params SandwichLeaveSpan[] leaves) =>
        SandwichLeave.UnpaidDays(rule, leaves, Weekend, Holidays, new HashSet<DateOnly>());

    [Fact]
    public void Leave_on_both_sides_of_a_weekend_is_unpaid_on_each_request()
    {
        Assert.Equal([new SandwichDay(1, Jan(8)), new SandwichDay(2, Jan(11))], Unpaid(Rule(), Leave(2, Jan(11)), Leave(1, Jan(8))));
    }

    [Fact]
    public void One_request_over_the_weekend_gives_the_same_days()
    {
        Assert.Equal([new SandwichDay(1, Jan(8)), new SandwichDay(1, Jan(11))], Unpaid(Rule(), Leave(1, Jan(8), Jan(11))));
    }

    [Fact]
    public void Holidays_and_the_weekend_between_them_are_one_block()
    {
        var eve = new DateOnly(2026, 12, 31);

        Assert.Equal([new SandwichDay(1, eve), new SandwichDay(2, Jan(5))], Unpaid(Rule(weekend: false), Leave(1, eve), Leave(2, Jan(5))));
    }

    [Fact]
    public void Only_the_days_next_to_the_block_are_unpaid()
    {
        Assert.Equal([Jan(8), Jan(11)], Unpaid(Rule(), Leave(1, Jan(7), Jan(12))).Select(day => day.Date));
    }

    [Fact]
    public void One_side_is_not_enough()
    {
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(7), Jan(8))));
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(11), Jan(12))));
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(7)), Leave(2, Jan(11))));
    }

    [Fact]
    public void Leave_next_to_each_other_without_days_off_stays_paid()
    {
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(12)), Leave(2, Jan(13))));
    }

    [Fact]
    public void Each_switch_covers_its_own_days_off()
    {
        SandwichLeaveSpan[] aroundWeekend = [Leave(1, Jan(8), Jan(11))];
        SandwichLeaveSpan[] aroundHoliday = [Leave(1, new DateOnly(2026, 12, 31), Jan(5))];

        Assert.Empty(Unpaid(Rule(weekend: false), aroundWeekend));
        Assert.Empty(Unpaid(Rule(holiday: false), aroundHoliday));
        Assert.Empty(Unpaid(Rule(holiday: false, weekend: false), [.. aroundWeekend, .. aroundHoliday]));
        Assert.Empty(Unpaid(null, aroundWeekend));
    }

    [Fact]
    public void Long_leave_is_exempt_from_the_limit_on()
    {
        // Thursday to Tuesday is 4 working days, to Wednesday 5.
        Assert.Equal(2, Unpaid(Rule(), Leave(1, Jan(7), Jan(12))).Count);
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(7), Jan(13))));
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(11), Jan(22))));
    }

    [Fact]
    public void Requests_in_a_row_count_together_for_the_exemption()
    {
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(7), Jan(8)), Leave(2, Jan(11), Jan(13))));
    }

    [Fact]
    public void Without_an_exemption_long_leave_loses_the_days_around_each_weekend()
    {
        Assert.Equal([Jan(15), Jan(18)], Unpaid(Rule(exemptFrom: null), Leave(1, Jan(11), Jan(22))).Select(day => day.Date));
    }

    [Fact]
    public void A_day_between_two_blocks_is_unpaid_once()
    {
        // Friday 8, the weekend, Monday 11, a holiday on Tuesday 12, Wednesday 13.
        var days = SandwichLeave.UnpaidDays(
            Rule(), [Leave(1, Jan(8), Jan(13))], Weekend, new HashSet<DateOnly> { Jan(12) }, new HashSet<DateOnly>());

        Assert.Equal([Jan(8), Jan(11), Jan(13)], days.Select(day => day.Date));
    }

    [Fact]
    public void A_half_day_is_no_side()
    {
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(8), halfDay: true), Leave(2, Jan(11))));
    }

    [Fact]
    public void Work_on_the_days_off_keeps_the_leave_paid()
    {
        SandwichLeaveSpan[] leaves = [Leave(1, Jan(8), Jan(11))];

        Assert.Empty(SandwichLeave.UnpaidDays(Rule(), leaves, Weekend, Holidays, new HashSet<DateOnly> { Jan(10) }));
        Assert.Equal(2, SandwichLeave.UnpaidDays(Rule(), leaves, Weekend, Holidays, new HashSet<DateOnly> { Jan(16) }).Count);
    }

    [Fact]
    public void Days_off_that_start_before_the_rule_do_not_count()
    {
        Assert.Empty(Unpaid(Rule(from: Jan(10)), Leave(1, Jan(8), Jan(11))));
        Assert.Equal(2, Unpaid(Rule(from: Jan(9)), Leave(1, Jan(8), Jan(11))).Count);
    }

    [Fact]
    public void Leave_on_days_off_only_is_ignored()
    {
        Assert.Empty(Unpaid(Rule(), Leave(1, Jan(9), Jan(10))));
    }

    [Fact]
    public void The_rule_of_the_company_wins_even_when_it_is_off()
    {
        var shared = Rule();
        var own = SandwichLeaveRule.Create(Details(holiday: false, weekend: false) with { CompanyId = 3 }).Value;

        Assert.Same(own, SandwichLeaveRule.For([shared, own], 3));
        Assert.Same(shared, SandwichLeaveRule.For([shared, own], 4));
        Assert.Null(SandwichLeaveRule.For([own], 4));
    }

    [Theory]
    [InlineData(2, false)]
    [InlineData(3, true)]
    [InlineData(60, true)]
    [InlineData(61, false)]
    [InlineData(null, true)]
    public void The_exemption_is_3_to_60_days_or_none(int? days, bool valid)
    {
        Assert.Equal(valid, SandwichLeaveRule.Create(Details(exemptFrom: days)).IsSuccess);
    }

    [Fact]
    public void A_refused_change_leaves_the_rule_as_it_was()
    {
        var rule = Rule();

        var result = rule.Update(new SandwichLeaveRuleDetails(null, false, false, 5, default));

        Assert.Equal(["effectiveFrom"], result.Error.FieldErrors!.Keys);
        Assert.True(rule.HolidayEnabled);
    }

    [Fact]
    public void Only_a_paid_leave_type_can_follow_the_rule()
    {
        var details = LeaveBuilders.TypeDetails() with { SandwichRule = true };

        Assert.True(LeaveType.Create(details, RecordStatus.Active).Value.SandwichRule);
        Assert.Equal(
            ["sandwichRule"],
            LeaveType.Create(details with { IsPaid = false }, RecordStatus.Active).Error.FieldErrors!.Keys);
        Assert.False(LeaveBuilders.Type().SandwichRule);
    }

    [Fact]
    public void An_approver_waives_an_unpaid_day_with_a_reason()
    {
        var day = LeaveUnpaidDay.Create(new SandwichDay(5, Jan(8)), monthClosed: false);

        Assert.True(day.Waive(new LeaveActor(9, 20, "Approver"), 7, "  Funeral ", Jan(6)).IsSuccess);

        Assert.Equal(LeaveUnpaidOutcome.Waived, day.Outcome);
        Assert.Equal(("Funeral", 20, 9, "Approver", Jan(6)), (day.Reason, day.WaivedByEmployeeId, day.WaivedByUserId, day.WaivedByName, day.WaivedOn));
    }

    [Fact]
    public void Waiving_needs_a_reason_another_person_and_an_unpaid_day()
    {
        var day = LeaveUnpaidDay.Create(new SandwichDay(5, Jan(8)), monthClosed: false);
        var closed = LeaveUnpaidDay.Create(new SandwichDay(5, Jan(8)), monthClosed: true);
        var approver = new LeaveActor(9, 20, "Approver");

        Assert.Equal(ErrorType.Validation, day.Waive(approver, 7, "  ", Jan(6)).Error.Type);
        Assert.Equal(ErrorType.Validation, day.Waive(approver, 7, new string('x', 251), Jan(6)).Error.Type);
        Assert.Equal(ErrorType.Conflict, day.Waive(approver, 20, "Funeral", Jan(6)).Error.Type);
        Assert.Equal(LeaveUnpaidOutcome.Unpaid, day.Outcome);
        Assert.Equal(LeaveUnpaidOutcome.MonthClosed, closed.Outcome);
        Assert.Equal(ErrorType.Conflict, closed.Waive(approver, 7, "Funeral", Jan(6)).Error.Type);

        // The built-in administrator is linked to no employee.
        Assert.True(day.Waive(new LeaveActor(1, null, "Administrator"), 7, "Funeral", Jan(6)).IsSuccess);
    }
}
