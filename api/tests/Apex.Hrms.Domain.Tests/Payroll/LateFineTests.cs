using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Tests.Leave;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>The late-fine arithmetic and rules, with the same figures as late-fine.spec.ts in the frontend.</summary>
public sealed class LateFineTests
{
    private static readonly FinePolicyDetails Valid = new(
        null,
        LateFineMode.On,
        new DateOnly(2026, 11, 1),
        0,
        10m,
        [
            new(1, LateFineMethod.Fixed, 1000m),
            new(16, LateFineMethod.PerMinute, 100m),
            new(31, LateFineMethod.ProRata, 0m),
            new(61, LateFineMethod.PercentOfDailyRate, 50m),
        ]);

    private static readonly FineRate Rate = new(440_000m, 22);

    private static PayResult Pay(decimal basic, decimal gross, decimal deductions) =>
        new(basic, [], [], gross, deductions, gross - deductions, 30, 30, 30, 30);

    private static IReadOnlyDictionary<string, string[]> Errors(FinePolicyDetails details) =>
        FinePolicy.Create(details).Error.FieldErrors!;

    [Theory]
    [InlineData(1, 1000)]
    [InlineData(15, 1000)]
    [InlineData(16, 1600)]
    [InlineData(30, 3000)]
    [InlineData(60, 2500)]
    [InlineData(61, 10000)]
    public void A_day_is_fined_by_the_tier_its_minutes_fall_in(int minutes, decimal expected) =>
        Assert.Equal(expected, LateFineRules.ForDay(Valid.Tiers, minutes, Rate).Amount);

    [Fact]
    public void Daily_pay_is_zero_without_working_days() =>
        Assert.Equal(0m, LateFineRules.ForDay(Valid.Tiers, 61, Rate with { WorkingDays = 0 }).Amount);

    [Theory]
    [InlineData(100, 200, 10, 10)]
    [InlineData(100, 200, 195, 5)]
    [InlineData(100, 100, 120, 0)]
    public void The_limit_is_the_cap_and_what_is_left_of_gross(decimal basic, decimal gross, decimal deductions, decimal expected) =>
        Assert.Equal(expected, LateFineRules.Limit(Pay(basic, gross, deductions), 10m));

    [Fact]
    public void Room_is_gross_less_the_other_deductions()
    {
        Assert.Equal(190m, LateFineRules.Room(Pay(100m, 200m, 10m)));
        Assert.Equal(60m, LateFineRules.Room(Pay(100m, 200m, 140m)));
        Assert.Equal(0m, LateFineRules.Room(Pay(100m, 100m, 120m)));
    }

    [Fact]
    public void A_limit_above_half_of_basic_is_accepted() =>
        Assert.True(FinePolicy.Create(Valid with { CapPercent = 100m }).IsSuccess);

    [Fact]
    public void Without_a_limit_staff_fines_stop_only_at_the_room() =>
        Assert.Equal(190m, LateFineRules.Limit(Pay(100m, 200m, 10m), null));

    [Fact]
    public void Late_fines_do_not_count_toward_the_staff_fine_cap()
    {
        var day = new DateOnly(2026, 11, 2);
        var late = FineType.Create(new FineTypeDetails("LATE", "Late fine", null, false, "LD-1", day, null), RecordStatus.Active, FineKind.Attendance).Value.WithId(1);
        var general = FineType.Create(new FineTypeDetails("GENERAL", "General fine", null, false, "LD-2", day, null), RecordStatus.Active).Value.WithId(2);
        var types = new Dictionary<int, FineType> { [1] = late, [2] = general };
        var lateFine = Fine.FromAttendance(7, 1, new LateDay(day, 40), 30m, "31–60 min").WithId(1);
        var staffFine = Fine.Create(new FineDetails(7, 2, day.AddDays(1), 25m, "Uniform"), day.AddDays(5)).Value.WithId(2);

        // Cap 10 for staff fines, room 100 for all: the late fine is taken in full, the staff fine up to the cap (rest dropped).
        var settled = FineSettlement.Of([staffFine, lateFine], types, room: 100m, staffLimit: 10m);

        Assert.Equal([30m, 10m], settled.Charges.Select(charge => charge.Amount));
        Assert.Equal(15m, settled.Charges[1].DroppedAmount);
        Assert.Equal(["FINE-LATE", "FINE-GENERAL"], settled.Lines.Select(line => line.Code));
    }

    [Fact]
    public void Late_fines_still_stop_at_the_room_of_the_payslip()
    {
        var day = new DateOnly(2026, 11, 2);
        var late = FineType.Create(new FineTypeDetails("LATE", "Late fine", null, false, "LD-1", day, null), RecordStatus.Active, FineKind.Attendance).Value.WithId(1);
        var lateFine = Fine.FromAttendance(7, 1, new LateDay(day, 40), 30m, "31–60 min").WithId(1);

        var settled = FineSettlement.Of([lateFine], new Dictionary<int, FineType> { [1] = late }, room: 20m, staffLimit: 0m);

        Assert.Equal(20m, settled.Charges.Single().Amount);
    }

    [Fact]
    public void A_complete_rule_is_accepted_and_a_changed_tier_keeps_its_place()
    {
        var policy = FinePolicy.Create(Valid).Value;

        Assert.True(policy.Update(Valid with { Tiers = [new(1, LateFineMethod.Fixed, 5m), new(40, LateFineMethod.ProRata, 9m)] }).IsSuccess);

        Assert.Equal([new FinePolicyTierDetails(1, LateFineMethod.Fixed, 5m), new FinePolicyTierDetails(40, LateFineMethod.ProRata, 0m)], policy.OrderedTiers);
    }

    [Fact]
    public void Only_making_fines_needs_a_limit()
    {
        Assert.Equal(["capPercent"], Errors(Valid with { CapPercent = null }).Keys);
        Assert.True(FinePolicy.Create(Valid with { CapPercent = null, Mode = LateFineMode.Preview }).IsSuccess);
    }

    [Fact]
    public void Bad_values_are_refused_on_their_fields()
    {
        Assert.Contains("capPercent", Errors(Valid with { CapPercent = 101m }).Keys);
        Assert.Contains("freeOccurrences", Errors(Valid with { FreeOccurrences = -1 }).Keys);
        Assert.Contains("effectiveFrom", Errors(Valid with { EffectiveFrom = default }).Keys);
        Assert.Contains("tiers", Errors(Valid with { Tiers = [] }).Keys);
        Assert.Contains("tiers.0.fromMinutes", Errors(Valid with { Tiers = [new(5, LateFineMethod.Fixed, 1m)] }).Keys);
        Assert.Contains("tiers.1.fromMinutes", Errors(Valid with { Tiers = [new(1, LateFineMethod.Fixed, 1m), new(1, LateFineMethod.Fixed, 1m)] }).Keys);
        Assert.Contains("tiers.0.value", Errors(Valid with { Tiers = [new(1, LateFineMethod.PercentOfDailyRate, 101m)] }).Keys);
    }

    [Fact]
    public void A_company_rule_wins_even_when_it_is_off()
    {
        var all = FinePolicy.Create(Valid).Value;
        var own = FinePolicy.Create(Valid with { CompanyId = 7, Mode = LateFineMode.Off }).Value;

        Assert.Same(own, FinePolicy.For([all, own], 7));
        Assert.Same(all, FinePolicy.For([all, own], 8));
        Assert.Null(FinePolicy.For([], 8));
    }

    // ---- Late minutes ----

    private static readonly ShiftRules Day = new(new(9, 0), new(18, 0), 60, 15, false);
    private static readonly ShiftRules Night = new(new(22, 0), new(6, 0), 45, 10, true);

    [Fact]
    public void A_check_in_after_midnight_is_late_for_the_night_before()
    {
        Assert.Equal(150, AttendanceRules.LateMinutesFor(Night, new(0, 30)));
        Assert.Equal(0, AttendanceRules.LateMinutesFor(Night, new(21, 45)));
        Assert.Equal(0, AttendanceRules.LateMinutesFor(Night, new(22, 10)));
        var derived = AttendanceRules.Derive(Night, new(0, 30), new(6, 0));
        Assert.Equal((AttendanceStatus.Late, 150, 285, 0), (derived.Status, derived.LateMinutes, derived.WorkedMinutes, derived.EarlyLeaveMinutes));
    }

    [Fact]
    public void After_morning_leave_late_counts_from_the_second_half()
    {
        Assert.Equal((13 * 60) + 30, AttendanceRules.ExpectedStartMinutes(Day, HalfDayPeriod.Morning));
        var shift = Day with { SecondHalfStart = new TimeOnly(13, 0) };
        Assert.Equal(0, AttendanceRules.LateMinutesFor(shift, new(13, 15), HalfDayPeriod.Morning));
        Assert.Equal(40, AttendanceRules.LateMinutesFor(shift, new(13, 40), HalfDayPeriod.Morning));
        Assert.Equal(40, AttendanceRules.LateMinutesFor(shift, new(9, 40), HalfDayPeriod.Afternoon));
        Assert.Equal(26 * 60, AttendanceRules.ExpectedStartMinutes(Night with { SecondHalfStart = new TimeOnly(2, 0) }, HalfDayPeriod.Morning));
    }

    [Fact]
    public void A_status_set_to_present_clears_late_and_early_minutes()
    {
        var present = AttendanceRules.Derive(Day, new(9, 40), new(17, 0), AttendanceStatus.Present);
        Assert.Equal((0, 0), (present.LateMinutes, present.EarlyLeaveMinutes));
        Assert.Equal(40, AttendanceRules.Derive(Day, new(9, 40), new(18, 0), AttendanceStatus.Late).LateMinutes);
    }
}
