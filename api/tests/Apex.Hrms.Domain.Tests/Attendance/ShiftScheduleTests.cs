using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Payroll.Overtime;
using static Apex.Hrms.Domain.Tests.Attendance.RotationBuilders;

namespace Apex.Hrms.Domain.Tests.Attendance;

/// <summary>
/// The resolver of an employee's shift on a date (<see cref="ShiftSchedule"/>): the golden cases of the rotation contract (the
/// Angular utility has exactly the same table), the timeline cases, and how the overtime classifier reads the resolved day.
/// </summary>
public sealed class ShiftScheduleTests
{
    private static DateOnly D(string value) => DateOnly.Parse(value, System.Globalization.CultureInfo.InvariantCulture);

    // Expected: "A", "B" or "Off". The weekday column of the contract is asserted too, so a wrong date cannot slip in.
    [Theory]
    [InlineData("7A7B", "2027-01-04", "2027-01-04", DayOfWeek.Monday, "A")]
    [InlineData("7A7B", "2027-01-04", "2027-01-10", DayOfWeek.Sunday, "A")]
    [InlineData("7A7B", "2027-01-04", "2027-01-11", DayOfWeek.Monday, "B")]
    [InlineData("7A7B", "2027-01-04", "2027-01-17", DayOfWeek.Sunday, "B")]
    [InlineData("7A7B", "2027-01-04", "2027-01-18", DayOfWeek.Monday, "A")]
    [InlineData("7A7B", "2027-01-04", "2028-02-29", DayOfWeek.Tuesday, "A")]
    [InlineData("7A7B", "2027-01-04", "2028-12-31", DayOfWeek.Sunday, "B")]
    [InlineData("7A7B", "2026-12-28", "2027-01-11", DayOfWeek.Monday, "A")]
    [InlineData("7A7B", "2026-12-28", "2027-01-18", DayOfWeek.Monday, "B")]
    [InlineData("4A2OFF", "2027-01-01", "2027-01-01", DayOfWeek.Friday, "A")]
    [InlineData("4A2OFF", "2027-01-01", "2027-01-03", DayOfWeek.Sunday, "A")]
    [InlineData("4A2OFF", "2027-01-01", "2027-01-04", DayOfWeek.Monday, "A")]
    [InlineData("4A2OFF", "2027-01-01", "2027-01-05", DayOfWeek.Tuesday, "Off")]
    [InlineData("4A2OFF", "2027-01-01", "2027-01-06", DayOfWeek.Wednesday, "Off")]
    [InlineData("4A2OFF", "2027-01-01", "2027-01-07", DayOfWeek.Thursday, "A")]
    [InlineData("4A2OFF", "2027-01-01", "2028-02-29", DayOfWeek.Tuesday, "Off")]
    [InlineData("4A2OFF", "2027-01-01", "2028-12-31", DayOfWeek.Sunday, "Off")]
    public void The_golden_cases_resolve_the_step_of_the_cycle_whatever_the_weekday(string pattern, string anchor, string date, DayOfWeek weekday, string expected)
    {
        var patternId = pattern == "7A7B" ? SevenASevenB : FourATwoOff;
        var day = D(date);
        Assert.Equal(weekday, day.DayOfWeek);

        // The row starts on the anchor; its start does not move the cycle, only the anchor does.
        var resolved = ShiftSchedule.DayOn(day, A, [Row(1, D(anchor), patternId: patternId, anchor: D(anchor))], Catalog());

        Assert.Equal(ScheduleSource.Rotation, resolved.Source);
        Assert.Equal(patternId, resolved.RotationPatternId);
        switch (expected)
        {
            case "Off":
                Assert.Null(resolved.ShiftId);
                Assert.False(resolved.IsWorkDay);
                Assert.True(resolved.IsRotationOff);
                break;
            default:
                Assert.Equal(expected == "A" ? A : B, resolved.ShiftId);
                Assert.True(resolved.IsWorkDay);
                Assert.False(resolved.IsRotationOff);
                break;
        }
    }

    [Fact]
    public void The_anchor_decides_the_cycle_even_when_the_row_starts_later()
    {
        // Team B phase: the cycle started two weeks before the row (D5: the anchor is on or before the start date).
        var row = Row(1, D("2027-01-11"), patternId: SevenASevenB, anchor: D("2026-12-28"));

        Assert.Equal(A, ShiftSchedule.DayOn(D("2027-01-11"), A, [row], Catalog()).ShiftId);
        Assert.Equal(B, ShiftSchedule.DayOn(D("2027-01-18"), A, [row], Catalog()).ShiftId);
    }

    [Fact]
    public void A_fixed_row_after_a_rotation_ends_the_rotation_the_day_before_and_works_by_weekdays_from_its_start()
    {
        IReadOnlyList<Domain.Employees.EmployeeShiftAssignment> timeline =
        [
            Row(1, D("2027-01-04"), patternId: SevenASevenB),
            Row(2, D("2027-01-20"), shiftId: B, applied: false),
        ];
        var catalog = Catalog();

        var lastRotationDay = ShiftSchedule.DayOn(D("2027-01-19"), A, timeline, catalog);
        var firstFixedDay = ShiftSchedule.DayOn(D("2027-01-20"), A, timeline, catalog);
        var fixedSaturday = ShiftSchedule.DayOn(D("2027-01-23"), A, timeline, catalog);
        var rotationSunday = ShiftSchedule.DayOn(D("2027-01-17"), A, timeline, catalog);

        // 2027-01-19 is day 15 of the cycle (offset 1): A.
        Assert.Equal((A, true, ScheduleSource.Rotation), (lastRotationDay.ShiftId, lastRotationDay.IsWorkDay, lastRotationDay.Source));
        Assert.Equal((B, true, ScheduleSource.Fixed), (firstFixedDay.ShiftId, firstFixedDay.IsWorkDay, firstFixedDay.Source));
        Assert.Equal((B, false, ScheduleSource.Fixed), (fixedSaturday.ShiftId, fixedSaturday.IsWorkDay, fixedSaturday.Source));
        Assert.Equal((B, true), (rotationSunday.ShiftId, rotationSunday.IsWorkDay));
    }

    [Fact]
    public void Before_the_first_row_the_current_shift_works_by_its_weekdays()
    {
        IReadOnlyList<Domain.Employees.EmployeeShiftAssignment> timeline = [Row(1, D("2027-01-04"), patternId: FourATwoOff)];

        var friday = ShiftSchedule.DayOn(D("2027-01-01"), B, timeline, Catalog());
        var saturday = ShiftSchedule.DayOn(D("2027-01-02"), B, timeline, Catalog());

        Assert.Equal((B, true, ScheduleSource.Default), (friday.ShiftId, friday.IsWorkDay, friday.Source));
        Assert.Equal((B, false, ScheduleSource.Default), (saturday.ShiftId, saturday.IsWorkDay, saturday.Source));
    }

    [Fact]
    public void Without_a_row_or_a_shift_the_business_weekend_decides()
    {
        var monday = ShiftSchedule.DayOn(D("2027-01-04"), null, [], Catalog());
        var sunday = ShiftSchedule.DayOn(D("2027-01-03"), null, null, Catalog());

        Assert.Equal((null, true, ScheduleSource.Default), (monday.ShiftId, monday.IsWorkDay, monday.Source));
        Assert.Equal((null, false, ScheduleSource.Default), (sunday.ShiftId, sunday.IsWorkDay, sunday.Source));
    }

    [Fact]
    public void A_removed_row_has_no_shift()
    {
        IReadOnlyList<Domain.Employees.EmployeeShiftAssignment> timeline =
        [
            Row(1, D("2027-01-04"), shiftId: A),
            Row(2, D("2027-01-11")),
        ];

        var day = ShiftSchedule.DayOn(D("2027-01-12"), A, timeline, Catalog());

        Assert.Equal((null, true, ScheduleSource.Removed), (day.ShiftId, day.IsWorkDay, day.Source));
        Assert.False(day.IsRotationOff);
        Assert.Null(day.WorksWith(null, D("2027-01-12")));
    }

    [Fact]
    public void A_shift_that_is_not_in_the_catalog_falls_back_to_the_business_weekend()
    {
        // Parity edge case with the Angular resolver: a fixed row (or the current shift) naming a shift the catalog does not hold
        // keeps that shift id, and the business weekend decides whether the day is worked.
        const int Unknown = 99;
        IReadOnlyList<Domain.Employees.EmployeeShiftAssignment> timeline = [Row(1, D("2027-01-04"), shiftId: Unknown)];

        var fixedSunday = ShiftSchedule.DayOn(D("2027-01-10"), A, timeline, Catalog());
        var fixedMonday = ShiftSchedule.DayOn(D("2027-01-11"), A, timeline, Catalog());
        var defaultSaturday = ShiftSchedule.DayOn(D("2027-01-02"), Unknown, [], Catalog());
        var defaultFriday = ShiftSchedule.DayOn(D("2027-01-01"), Unknown, [], Catalog());

        Assert.Equal((Unknown, false, ScheduleSource.Fixed), (fixedSunday.ShiftId, fixedSunday.IsWorkDay, fixedSunday.Source));
        Assert.Equal((Unknown, true, ScheduleSource.Fixed), (fixedMonday.ShiftId, fixedMonday.IsWorkDay, fixedMonday.Source));
        Assert.Equal((Unknown, false, ScheduleSource.Default), (defaultSaturday.ShiftId, defaultSaturday.IsWorkDay, defaultSaturday.Source));
        Assert.Equal((Unknown, true, ScheduleSource.Default), (defaultFriday.ShiftId, defaultFriday.IsWorkDay, defaultFriday.Source));
        Assert.Null(Catalog().ShiftOf(fixedMonday));
    }

    [Fact]
    public void Rows_on_the_same_date_resolve_to_the_highest_id()
    {
        IReadOnlyList<Domain.Employees.EmployeeShiftAssignment> timeline =
        [
            Row(7, D("2027-01-04"), shiftId: B),
            Row(3, D("2027-01-04"), shiftId: A),
        ];

        Assert.Equal(B, ShiftSchedule.DayOn(D("2027-01-05"), null, timeline, Catalog()).ShiftId);
        Assert.Equal(7, ShiftSchedule.RowOn(timeline, D("2027-01-05"))!.Id);
        Assert.Null(ShiftSchedule.RowOn(timeline, D("2027-01-03")));
    }

    [Fact]
    public void A_rotation_whose_pattern_was_not_loaded_is_a_programming_error()
    {
        var catalog = new ShiftCatalog([ShiftA()], [], Weekend);

        Assert.Throws<InvalidOperationException>(() =>
            ShiftSchedule.DayOn(D("2027-01-04"), A, [Row(1, D("2027-01-04"), patternId: SevenASevenB)], catalog));
    }

    [Fact]
    public void A_record_keeps_its_own_shift_off_a_rotation_and_follows_the_step_on_one()
    {
        var saturday = D("2027-01-09");
        var fixedDay = new ScheduledDay(A, false, ScheduleSource.Fixed);
        var rotationWork = new ScheduledDay(A, true, ScheduleSource.Rotation, SevenASevenB);
        var rotationOff = new ScheduledDay(null, false, ScheduleSource.Rotation, FourATwoOff);

        // Off a rotation the record's shift decides, as before rotations existed (a weekend shift works on Saturday).
        var weekendShift = Shift.Create(
            new ShiftDetails("WKD", "Weekend", new TimeOnly(9, 0), new TimeOnly(18, 0), 60, 15, [0, 6], false, "#3f6fd8"),
            Domain.Common.RecordStatus.Active).Value;
        Assert.True(fixedDay.WorksWith(weekendShift, saturday));
        Assert.False(fixedDay.WorksWith(ShiftA(), saturday));
        Assert.True(rotationWork.WorksWith(ShiftA(), saturday));
        Assert.False(rotationOff.WorksWith(ShiftA(), saturday));
    }

    [Fact]
    public void Overtime_on_a_working_sunday_of_a_rotation_is_normal_and_on_a_rotation_day_off_is_a_rest_day()
    {
        var catalog = Catalog();
        var sunday = D("2027-01-03");
        var offTuesday = D("2027-01-05");
        IReadOnlyList<Domain.Employees.EmployeeShiftAssignment> timeline = [Row(1, D("2027-01-01"), patternId: FourATwoOff)];
        var holiday = Holiday.Create(new HolidayDetails(sunday, "Test Holiday", Holiday.PublicType, null)).Value;

        var working = ShiftSchedule.DayOn(sunday, A, timeline, catalog);
        var off = ShiftSchedule.DayOn(offTuesday, A, timeline, catalog);

        Assert.Equal(OvertimeDayType.Normal, OvertimeDayClassifier.Classify(sunday, 1, working, []));
        Assert.Equal(OvertimeDayType.RestDay, OvertimeDayClassifier.Classify(offTuesday, 1, off, []));

        // A holiday still wins over a working step.
        Assert.Equal(OvertimeDayType.PublicHoliday, OvertimeDayClassifier.Classify(sunday, 1, working, [holiday]));
    }
}
