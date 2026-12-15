using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Attendance;

/// <summary>What decided an employee's scheduled day.</summary>
public enum ScheduleSource
{
    /// <summary>No timeline row starts on or before the day: the employee's current shift by its weekdays.</summary>
    Default,

    /// <summary>A fixed-shift row: its shift by its weekdays.</summary>
    Fixed,

    /// <summary>A row that removed the shift: no shift.</summary>
    Removed,

    /// <summary>A rotation row: the step of the cycle that falls on the day (weekdays ignored).</summary>
    Rotation,
}

/// <summary>
/// An employee's scheduled day: the shift in force (null: none, or a rotation's days off) and whether it is a working day
/// before holidays are considered (holidays always win; the consumers apply them).
/// </summary>
/// <param name="ShiftId">The shift of the day; null when there is none or the rotation has days off.</param>
/// <param name="IsWorkDay">
/// A shift by its weekdays, or a rotation's working step (true whatever the weekday) or days off (false). Without a shift: not on
/// the business weekend.
/// </param>
/// <param name="Source">What decided the day.</param>
/// <param name="RotationPatternId">The rotation pattern when <paramref name="Source"/> is Rotation.</param>
public sealed record ScheduledDay(int? ShiftId, bool IsWorkDay, ScheduleSource Source, int? RotationPatternId = null)
{
    /// <summary>A rotation step of days off: treated exactly like a weekly day off (calendar status Weekend).</summary>
    public bool IsRotationOff => Source == ScheduleSource.Rotation && ShiftId is null;

    /// <summary>
    /// Whether the day is a working day for a record that keeps the shift it was opened with (an attendance record): on a rotation
    /// the step decides; otherwise the weekdays of <paramref name="recordShift"/> decide, as they did before rotations existed.
    /// Null when the day is not on a rotation and the record has no shift.
    /// </summary>
    public bool? WorksWith(Shift? recordShift, DateOnly date) =>
        Source == ScheduleSource.Rotation ? IsWorkDay : recordShift?.WorksOnWeekday(date);
}

/// <summary>What the resolver reads besides an employee's own timeline: every shift and rotation pattern it may meet, and the business weekend.</summary>
public sealed class ShiftCatalog
{
    public ShiftCatalog(IEnumerable<Shift> shifts, IEnumerable<RotationPattern> patterns, IReadOnlySet<DayOfWeek> weekendDays)
    {
        Shifts = shifts.ToDictionary(shift => shift.Id);
        Patterns = patterns.ToDictionary(pattern => pattern.Id);
        WeekendDays = weekendDays;
    }

    public IReadOnlyDictionary<int, Shift> Shifts { get; }

    public IReadOnlyDictionary<int, RotationPattern> Patterns { get; }

    public IReadOnlySet<DayOfWeek> WeekendDays { get; }

    /// <summary>The shift of the day, or null when there is none (or it is not in the catalog).</summary>
    public Shift? ShiftOf(ScheduledDay day) => day.ShiftId is { } id ? Shifts.GetValueOrDefault(id) : null;
}

/// <summary>
/// The one resolver of an employee's shift on a date (decision D1: computed on the fly, no per-day rows). The Angular client has an
/// identical utility; both are pinned by the same golden cases.
/// <list type="number">
/// <item>The row is the timeline row with the latest start on or before the date (applied or still scheduled; ties: the highest id).</item>
/// <item>No row: the employee's current shift, working on its weekdays (without a shift: not on the business weekend).</item>
/// <item>A fixed row: its shift on its weekdays.</item>
/// <item>A removed row: no shift.</item>
/// <item>A rotation row: the cycle step that falls on the date (from the row's anchor); a shift step works whatever the weekday,
/// an off step does not.</item>
/// </list>
/// Holidays are not part of it: the consumers apply them exactly as before (they win over a working step).
/// </summary>
public static class ShiftSchedule
{
    /// <summary>The timeline row in force on <paramref name="date"/>, or null before the first row.</summary>
    public static EmployeeShiftAssignment? RowOn(IEnumerable<EmployeeShiftAssignment>? timeline, DateOnly date)
    {
        EmployeeShiftAssignment? found = null;
        foreach (var row in timeline ?? [])
        {
            if (row.EffectiveFrom <= date
                && (found is null || row.EffectiveFrom > found.EffectiveFrom || (row.EffectiveFrom == found.EffectiveFrom && row.Id > found.Id)))
            {
                found = row;
            }
        }

        return found;
    }

    /// <summary>The employee's scheduled day on <paramref name="date"/>.</summary>
    /// <param name="date">The day.</param>
    /// <param name="currentShiftId">hr.Employee.ShiftId: used before the first timeline row.</param>
    /// <param name="timeline">The employee's timeline rows (applied and scheduled); rows of other employees must not be passed.</param>
    /// <param name="catalog">The shifts and the patterns the rows name.</param>
    /// <exception cref="InvalidOperationException">A rotation row names a pattern the catalog does not hold (the loader must load it).</exception>
    public static ScheduledDay DayOn(DateOnly date, int? currentShiftId, IEnumerable<EmployeeShiftAssignment>? timeline, ShiftCatalog catalog)
    {
        var row = RowOn(timeline, date);
        if (row is null)
        {
            return ByWeekday(date, currentShiftId, ScheduleSource.Default, catalog);
        }

        switch (row.Kind)
        {
            case ShiftAssignmentKind.Fixed:
                return ByWeekday(date, row.ShiftId, ScheduleSource.Fixed, catalog);
            case ShiftAssignmentKind.Removed:
                return new ScheduledDay(null, !catalog.WeekendDays.Contains(date.DayOfWeek), ScheduleSource.Removed);
            default:
                var patternId = row.RotationPatternId!.Value;
                if (!catalog.Patterns.TryGetValue(patternId, out var pattern))
                {
                    throw new InvalidOperationException($"Rotation pattern #{patternId} was not loaded.");
                }

                var step = pattern.StepOn(row.RotationAnchorDate!.Value, date);
                return new ScheduledDay(step.ShiftId, !step.IsOff, ScheduleSource.Rotation, patternId);
        }
    }

    private static ScheduledDay ByWeekday(DateOnly date, int? shiftId, ScheduleSource source, ShiftCatalog catalog) =>
        new(
            shiftId,
            shiftId is { } id && catalog.Shifts.TryGetValue(id, out var shift)
                ? shift.WorksOnWeekday(date)
                : !catalog.WeekendDays.Contains(date.DayOfWeek),
            source);
}
