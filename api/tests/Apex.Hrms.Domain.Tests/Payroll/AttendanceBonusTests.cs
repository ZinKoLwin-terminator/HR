using System.Reflection;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>
/// The attendance bonus rule and day count. November 2026 starts on a Sunday and has 21 weekdays (2–6, 9–13, 16–20, 23–27 and 30).
/// The weekday shift (#1) works Monday to Friday, the weekend shift (#2) Saturday and Sunday. All figures and people are fictional.
/// </summary>
public sealed class AttendanceBonusTests
{
    private const int CompanyId = 3;
    private const int Weekdays = 1;
    private const int WeekendShift = 2;
    private static readonly DateOnly November = new(2026, 11, 1);
    private static readonly DateOnly MonthEnd = new(2026, 11, 30);
    private static readonly ShiftRules Rules = new(new(9, 0), new(18, 0), 60, 15, false);
    private static readonly HashSet<DayOfWeek> Weekend = [DayOfWeek.Saturday, DayOfWeek.Sunday];

    private static readonly AttendanceBonusPolicyDetails Valid = new(
        null,
        true,
        November,
        7,
        [new(0m, 100_000m), new(0.5m, 50_000m), new(1.5m, 0m)],
        [4]);

    // ---- The rule ----

    [Theory]
    [InlineData("0", "100000")]
    [InlineData("0.5", "50000")]
    [InlineData("1", "50000")]
    [InlineData("1.5", "0")]
    [InlineData("12", "0")]
    public void The_amount_is_that_of_the_last_tier_the_count_reaches(string count, string amount)
    {
        var policy = AttendanceBonusPolicy.Create(Valid).Value;

        Assert.Equal(decimal.Parse(amount, System.Globalization.CultureInfo.InvariantCulture), policy.AmountFor(decimal.Parse(count, System.Globalization.CultureInfo.InvariantCulture)));
    }

    [Fact]
    public void A_rule_keeps_its_tiers_in_order_and_its_excluded_grades_once()
    {
        var policy = AttendanceBonusPolicy.Create(Valid with { ExcludedJobGradeIds = [5, 4, 5] }).Value;

        Assert.Equal([0m, 0.5m, 1.5m], policy.OrderedTiers.Select(tier => tier.FromDays));
        Assert.Equal([4, 5], policy.ExcludedJobGradeIds);
        Assert.True(policy.Excludes(4));
        Assert.False(policy.Excludes(6));
        Assert.True(policy.AppliesTo(November));
        Assert.False(policy.AppliesTo(new DateOnly(2026, 10, 1)));
    }

    [Fact]
    public void Updating_changes_tiers_in_place_and_drops_the_others()
    {
        var policy = AttendanceBonusPolicy.Create(Valid).Value;

        Assert.True(policy.Update(Valid with { IsActive = false, Tiers = [new(0m, 80_000m), new(2m, 0m)], ExcludedJobGradeIds = [] }).IsSuccess);

        Assert.Equal([(0m, 80_000m), (2m, 0m)], policy.OrderedTiers.Select(tier => (tier.FromDays, tier.Amount)));
        Assert.Empty(policy.ExcludedJobGradeIds);
        Assert.False(policy.AppliesTo(November));
    }

    [Fact]
    public void A_bad_rule_is_refused_with_every_problem()
    {
        var result = AttendanceBonusPolicy.Create(Valid with
        {
            EffectiveFrom = new DateOnly(2026, 11, 2),
            SalaryComponentId = 0,
            Tiers = [new(0.5m, 10m), new(0.5m, -1m), new(1.25m, 0m), new(32m, 0m)],
        });

        Assert.True(result.IsFailure);
        var fields = result.Error.FieldErrors!.Keys;
        Assert.Contains("effectiveFrom", fields);
        Assert.Contains("salaryComponentId", fields);
        Assert.Contains("tiers.0.fromDays", fields);
        Assert.Contains("tiers.1.fromDays", fields);
        Assert.Contains("tiers.1.amount", fields);
        Assert.Contains("tiers.2.fromDays", fields);
        Assert.Contains("tiers.3.fromDays", fields);
        Assert.True(AttendanceBonusPolicy.Create(Valid with { Tiers = [] }).IsFailure);
    }

    [Fact]
    public void A_company_rule_wins_over_the_rule_for_every_company()
    {
        var everyone = AttendanceBonusPolicy.Create(Valid).Value;
        var own = AttendanceBonusPolicy.Create(Valid with { CompanyId = CompanyId, IsActive = false }).Value;

        Assert.Same(own, AttendanceBonusPolicy.For([everyone, own], CompanyId));
        Assert.Same(everyone, AttendanceBonusPolicy.For([everyone, own], 99));
        Assert.Null(AttendanceBonusPolicy.For([own], 99));
    }

    // ---- The count ----

    [Fact]
    public void A_month_with_a_check_in_on_every_weekday_counts_nothing()
    {
        var count = Count(Person(records: WorkedEveryWeekday()));

        Assert.Equal((0m, 0m, 0m, 0m), (count.Leave, count.Absent, count.NotEmployed, count.Total));
    }

    [Fact]
    public void A_weekday_without_a_record_or_without_a_check_in_is_absent_and_weekends_never_count()
    {
        var records = WorkedEveryWeekday(except: [new(2026, 11, 3), new(2026, 11, 4)]);
        records.Add(AttendanceRecord.Open(10, new DateOnly(2026, 11, 4), Weekdays, AttendanceStatus.Absent));

        var count = Count(Person(records: records));

        Assert.Equal((0m, 2m, 2m), (count.Leave, count.Absent, count.Total));
        Assert.Equal([new DateOnly(2026, 11, 3), new DateOnly(2026, 11, 4)], count.AbsentDates);
        Assert.Equal(21m, Count(Person()).Absent);
    }

    [Fact]
    public void A_check_in_without_a_check_out_counts_nothing()
    {
        var records = WorkedEveryWeekday(except: [new(2026, 11, 5)]);
        var open = AttendanceRecord.Open(10, new DateOnly(2026, 11, 5), Weekdays, AttendanceStatus.Absent);
        Assert.True(open.Punch(PunchKind.CheckIn, new TimeOnly(9, 40), Rules, null).IsSuccess);
        records.Add(open);

        Assert.Equal(0m, Count(Person(records: records)).Total);
    }

    [Fact]
    public void A_holiday_of_the_company_is_never_counted_but_one_of_another_company_is()
    {
        var records = WorkedEveryWeekday(except: [new(2026, 11, 9), new(2026, 11, 10)]);
        Holiday[] holidays =
        [
            Holiday.Create(new HolidayDetails(new DateOnly(2026, 11, 9), "Founders day", Holiday.PublicType, null)).Value,
            Holiday.Create(new HolidayDetails(new DateOnly(2026, 11, 10), "Other office", Holiday.CompanyType, 99)).Value,
        ];

        var count = AttendanceBonusDays.Count(Person(records: records), Calendar(holidays: holidays));

        Assert.Equal([new DateOnly(2026, 11, 10)], count.AbsentDates);
    }

    [Fact]
    public void Approved_whole_day_leave_counts_as_leave_and_leave_across_months_counts_only_its_days_in_the_month()
    {
        var records = WorkedEveryWeekday(except: [new(2026, 11, 2), new(2026, 11, 3), new(2026, 11, 10), new(2026, 11, 11)]);
        LeaveApplication[] leaves = [Leave(new(2026, 10, 29), new(2026, 11, 3)), Leave(new(2026, 11, 10), new(2026, 11, 11))];

        var count = Count(Person(records: records, leaves: leaves));

        Assert.Equal((4m, 0m, 4m), (count.Leave, count.Absent, count.Total));
    }

    [Fact]
    public void Approved_half_day_leave_counts_half_with_a_check_in_and_one_without()
    {
        var halfDay = new DateOnly(2026, 11, 12);
        LeaveApplication[] leaves = [Leave(halfDay, halfDay, halfDay: true)];

        var withCheckIn = Count(Person(records: WorkedEveryWeekday(), leaves: leaves));
        var without = Count(Person(records: WorkedEveryWeekday(except: [halfDay]), leaves: leaves));

        Assert.Equal((0.5m, 0m, 0.5m), (withCheckIn.Leave, withCheckIn.Absent, withCheckIn.Total));
        Assert.Equal((0.5m, 0.5m, 1m), (without.Leave, without.Absent, without.Total));
    }

    [Fact]
    public void Leave_that_is_not_approved_does_not_count_as_leave()
    {
        var day = new DateOnly(2026, 11, 12);
        var count = Count(Person(records: WorkedEveryWeekday(except: [day]), leaves: [Leave(day, day, approved: false)]));

        Assert.Equal((0m, 1m), (count.Leave, count.Absent));
    }

    [Fact]
    public void Scheduled_days_before_joining_and_after_exit_count_as_not_employed()
    {
        var joiner = Count(Person(joined: new DateOnly(2026, 11, 16), records: WorkedEveryWeekday(from: new DateOnly(2026, 11, 16))));
        var leaver = Count(Person(exit: new DateOnly(2026, 11, 25), records: WorkedEveryWeekday(to: new DateOnly(2026, 11, 25))));

        Assert.Equal((10m, 0m, 10m), (joiner.NotEmployed, joiner.Absent, joiner.Total));
        Assert.Equal((3m, 0m, 3m), (leaver.NotEmployed, leaver.Absent, leaver.Total));
    }

    [Fact]
    public void Days_after_the_last_counted_day_count_only_approved_leave()
    {
        var yesterday = new DateOnly(2026, 11, 18);
        var count = AttendanceBonusDays.Count(
            Person(records: WorkedEveryWeekday(to: yesterday), leaves: [Leave(new(2026, 11, 24), new(2026, 11, 24))]),
            Calendar(lastCounted: yesterday));

        Assert.Equal((1m, 0m, 1m), (count.Leave, count.Absent, count.Total));
    }

    [Fact]
    public void The_shift_in_force_on_each_day_decides_which_days_are_scheduled()
    {
        // From Monday 16 November the employee works weekends only.
        var person = Person(shiftId: WeekendShift, timeline: [TimelineRow(Weekdays, new DateOnly(2020, 1, 1)), TimelineRow(WeekendShift, new DateOnly(2026, 11, 16))]);

        var count = Count(person);

        // 2–6 and 9–13 November on the weekday shift, then 21, 22, 28 and 29 November on the weekend shift.
        Assert.Equal(14m, count.Absent);
        Assert.Contains(new DateOnly(2026, 11, 21), count.AbsentDates);
        Assert.DoesNotContain(new DateOnly(2026, 11, 17), count.AbsentDates);
    }

    [Fact]
    public void Without_a_shift_the_business_week_decides()
    {
        Assert.Equal(21m, Count(Person(shiftId: null)).Absent);
    }

    // ---- Pay items the generator makes ----

    [Fact]
    public void A_generated_item_carries_its_count_and_becomes_manual_when_hr_changes_it()
    {
        var item = PayItem.Generated(10, 2026, 11, 7, 50_000m, 0.5m).Value;
        Assert.Equal((PayItemSource.AttendanceBonus, 0.5m, "Attendance bonus: 0.5 day(s)", true), (item.Source, item.CountedDays, item.Note, item.IsGenerated));

        Assert.True(item.RefreshGenerated(100_000m, 0m).IsSuccess);
        Assert.Equal((100_000m, 0m, "Attendance bonus: 0 day(s)"), (item.Amount, item.CountedDays, item.Note));

        Assert.True(item.Update(new PayItemDetails(10, 2026, 11, 7, 90_000m, "Agreed with HR")).IsSuccess);
        Assert.Equal((PayItemSource.Manual, null, false), (item.Source, item.CountedDays, item.IsGenerated));
        Assert.True(item.RefreshGenerated(1m, 0m).IsFailure);
    }

    [Fact]
    public void A_generated_item_needs_an_amount_above_zero()
    {
        Assert.True(PayItem.Generated(10, 2026, 11, 7, 0m, 2m).IsFailure);
    }

    // ---- Helpers ----

    private static BonusCount Count(AttendanceBonusPerson person) => AttendanceBonusDays.Count(person, Calendar());

    private static AttendanceBonusCalendar Calendar(DateOnly? lastCounted = null, IReadOnlyList<Holiday>? holidays = null) => new(
        November,
        lastCounted ?? MonthEnd,
        new Dictionary<int, Shift> { [Weekdays] = ShiftOf(Weekdays, [1, 2, 3, 4, 5]), [WeekendShift] = ShiftOf(WeekendShift, [0, 6]) },
        holidays ?? [],
        Weekend);

    private static AttendanceBonusPerson Person(
        DateOnly? joined = null,
        DateOnly? exit = null,
        int? shiftId = Weekdays,
        IReadOnlyList<EmployeeShiftAssignment>? timeline = null,
        IReadOnlyList<AttendanceRecord>? records = null,
        IReadOnlyList<LeaveApplication>? leaves = null) =>
        new(CompanyId, joined ?? new DateOnly(2020, 1, 1), exit, shiftId, timeline ?? [], records ?? [], leaves ?? []);

    /// <summary>A record with a check-in and a check-out on every weekday of November from <paramref name="from"/> to <paramref name="to"/>, except some days.</summary>
    private static List<AttendanceRecord> WorkedEveryWeekday(DateOnly[]? except = null, DateOnly? from = null, DateOnly? to = null)
    {
        var records = new List<AttendanceRecord>();
        for (var date = from ?? November; date <= (to ?? MonthEnd); date = date.AddDays(1))
        {
            if (Weekend.Contains(date.DayOfWeek) || (except ?? []).Contains(date))
            {
                continue;
            }

            var record = AttendanceRecord.Open(10, date, Weekdays, AttendanceStatus.Absent);
            Assert.True(record.Punch(PunchKind.CheckIn, new TimeOnly(9, 0), Rules, null).IsSuccess);
            Assert.True(record.Punch(PunchKind.CheckOut, new TimeOnly(18, 0), Rules, null).IsSuccess);
            records.Add(record);
        }

        return records;
    }

    private static LeaveApplication Leave(DateOnly start, DateOnly end, bool halfDay = false, bool approved = true)
    {
        var details = new LeaveApplicationDetails(10, 1, start, end, halfDay, "Family matter", null, halfDay ? HalfDayPeriod.Morning : null);
        var days = LeaveApplication.DaysFor(details, WorkingDays.Count(start, end, Weekend, new HashSet<DateOnly>()));
        var application = LeaveApplication.Create(details, days, $"LV-TST-{start:MMdd}", start).Value;
        Assert.True(application.Submit(start).IsSuccess);
        if (approved)
        {
            Assert.True(application.Decide(LeaveDecision.Approve, new LeaveActor(99, null, "Approver"), null, start).IsSuccess);
        }

        return application;
    }

    private static Shift ShiftOf(int id, int[] days)
    {
        var shift = Shift.Create(new ShiftDetails($"S{id}", "Test shift", new(9, 0), new(18, 0), 60, 15, days, false, "#3f6fd8"), RecordStatus.Active).Value;
        typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(shift, id);
        return shift;
    }

    /// <summary>A timeline row (built the way the database reads it: the class has no public constructor).</summary>
    private static EmployeeShiftAssignment TimelineRow(int? shiftId, DateOnly from)
    {
        var row = (EmployeeShiftAssignment)Activator.CreateInstance(typeof(EmployeeShiftAssignment), nonPublic: true)!;
        typeof(EmployeeShiftAssignment).GetProperty(nameof(EmployeeShiftAssignment.EmployeeId))!.SetValue(row, 10);
        typeof(EmployeeShiftAssignment).GetProperty(nameof(EmployeeShiftAssignment.ShiftId))!.SetValue(row, shiftId);
        typeof(EmployeeShiftAssignment).GetProperty(nameof(EmployeeShiftAssignment.EffectiveFrom))!.SetValue(row, from);
        typeof(EmployeeShiftAssignment).GetProperty(nameof(EmployeeShiftAssignment.AppliedOn), BindingFlags.Public | BindingFlags.Instance)!.SetValue(row, from);
        return row;
    }
}
