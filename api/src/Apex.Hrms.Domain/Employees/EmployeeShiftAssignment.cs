using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Employees;

/// <summary>The three kinds of shift timeline row. Never tell them apart by <see cref="EmployeeShiftAssignment.ShiftId"/> alone.</summary>
public enum ShiftAssignmentKind
{
    /// <summary>A fixed shift (ShiftId set).</summary>
    Fixed,

    /// <summary>A rotation (RotationPatternId and RotationAnchorDate set, ShiftId null).</summary>
    Rotation,

    /// <summary>No shift from this date on (all three null).</summary>
    Removed,
}

/// <summary>
/// What an employee is moved to: a fixed shift, a rotation from a cycle start date, or no shift. <see cref="EmployeeShiftId"/> is what
/// hr.Employee.ShiftId becomes when the move applies: the shift itself, the pattern's first working shift for a rotation (decision
/// D3: a representative shift, not "today's shift"), or null. Two targets are the same when their kind, shift, pattern and anchor
/// are; the representative shift does not take part.
/// </summary>
public sealed class ScheduleTarget
{
    private ScheduleTarget(int? shiftId, int? rotationPatternId, DateOnly? rotationAnchorDate, int? employeeShiftId)
    {
        ShiftId = shiftId;
        RotationPatternId = rotationPatternId;
        RotationAnchorDate = rotationAnchorDate;
        EmployeeShiftId = employeeShiftId;
    }

    public int? ShiftId { get; }

    public int? RotationPatternId { get; }

    public DateOnly? RotationAnchorDate { get; }

    public int? EmployeeShiftId { get; }

    public ShiftAssignmentKind Kind => KindOf(ShiftId, RotationPatternId);

    /// <summary>A fixed shift, or no shift when <paramref name="shiftId"/> is null.</summary>
    public static ScheduleTarget Shift(int? shiftId) => new(shiftId, null, null, shiftId);

    /// <param name="patternId">The rotation pattern.</param>
    /// <param name="anchor">The day the cycle's first step falls on; on or before the start date.</param>
    /// <param name="firstWorkingShiftId">The pattern's first working shift: hr.Employee.ShiftId while the rotation applies.</param>
    public static ScheduleTarget Rotation(int patternId, DateOnly anchor, int? firstWorkingShiftId) =>
        new(null, patternId, anchor, firstWorkingShiftId);

    /// <summary>The kind of a row with these values: a pattern makes a rotation, else a shift a fixed row, else a removal.</summary>
    public static ShiftAssignmentKind KindOf(int? shiftId, int? rotationPatternId) =>
        rotationPatternId is not null ? ShiftAssignmentKind.Rotation
        : shiftId is not null ? ShiftAssignmentKind.Fixed
        : ShiftAssignmentKind.Removed;

    /// <summary>Same kind, shift, pattern and anchor.</summary>
    public bool SameAs(ScheduleTarget other) =>
        ShiftId == other.ShiftId && RotationPatternId == other.RotationPatternId && RotationAnchorDate == other.RotationAnchorDate;

    /// <summary>The row says exactly this (kind, shift, pattern and anchor).</summary>
    public bool Matches(EmployeeShiftAssignment row) =>
        ShiftId == row.ShiftId && RotationPatternId == row.RotationPatternId && RotationAnchorDate == row.RotationAnchorDate;
}

/// <summary>
/// One step of an employee's shift timeline (att.EmployeeShiftAssignment) from <see cref="EffectiveFrom"/> on: a fixed shift, a
/// rotation or no shift (<see cref="Kind"/>). <see cref="AppliedOn"/> is the business date the row was copied to
/// <see cref="Employee.ShiftId"/>; null means scheduled, not applied yet (the shift-assignment activator applies it when due). An
/// employee has at most one scheduled row. Rows are only created and changed through <see cref="Employee.ChangeSchedule"/> and
/// <see cref="Employee.Create"/>.
/// </summary>
public sealed class EmployeeShiftAssignment : AuditedEntity
{
    private EmployeeShiftAssignment()
    {
    }

    public int EmployeeId { get; private set; }

    /// <summary>The fixed shift. Null for a rotation and for a removal: read <see cref="Kind"/>.</summary>
    public int? ShiftId { get; private set; }

    public DateOnly EffectiveFrom { get; private set; }

    /// <summary>When the row was copied to the employee; null while it is scheduled.</summary>
    public DateOnly? AppliedOn { get; private set; }

    /// <summary>The rotation followed from <see cref="EffectiveFrom"/> on; null for the other kinds.</summary>
    public int? RotationPatternId { get; private set; }

    /// <summary>The day the rotation's first step falls on (on or before <see cref="EffectiveFrom"/>); null for the other kinds.</summary>
    public DateOnly? RotationAnchorDate { get; private set; }

    public bool IsPending => AppliedOn is null;

    public ShiftAssignmentKind Kind => ScheduleTarget.KindOf(ShiftId, RotationPatternId);

    /// <param name="employeeId">0 for a new employee: the database assigns it through the aggregate.</param>
    /// <param name="target">The shift, rotation or removal.</param>
    /// <param name="effectiveFrom">The start date.</param>
    /// <param name="appliedOn">Today when it applies at once; null when it is scheduled.</param>
    internal static EmployeeShiftAssignment Create(int employeeId, ScheduleTarget target, DateOnly effectiveFrom, DateOnly? appliedOn)
    {
        var row = new EmployeeShiftAssignment
        {
            EmployeeId = employeeId,
            EffectiveFrom = effectiveFrom,
            AppliedOn = appliedOn,
        };
        row.Reassign(target);
        return row;
    }

    /// <summary>Another target for the same start date (a second change on the same day).</summary>
    internal void Reassign(ScheduleTarget target)
    {
        ShiftId = target.ShiftId;
        RotationPatternId = target.RotationPatternId;
        RotationAnchorDate = target.RotationAnchorDate;
    }

    /// <summary>Moves a scheduled row to another target and start date; it stays scheduled.</summary>
    internal void Reschedule(ScheduleTarget target, DateOnly effectiveFrom)
    {
        Reassign(target);
        EffectiveFrom = effectiveFrom;
    }

    /// <summary>Marks a scheduled row as applied on <paramref name="today"/> (the row was due today and is applied now).</summary>
    internal void MarkApplied(DateOnly today) => AppliedOn = today;
}
