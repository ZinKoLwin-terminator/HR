using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Employees;

/// <summary>
/// One step of an employee's shift timeline (att.EmployeeShiftAssignment): the shift from <see cref="EffectiveFrom"/> on.
/// <see cref="AppliedOn"/> is the business date the row was copied to <see cref="Employee.ShiftId"/>; null means scheduled,
/// not applied yet (the shift-assignment activator applies it when due). An employee has at most one scheduled row. Rows are
/// only created and changed through <see cref="Employee.ChangeShift"/> and <see cref="Employee.Create"/>.
/// </summary>
public sealed class EmployeeShiftAssignment : AuditedEntity
{
    private EmployeeShiftAssignment()
    {
    }

    public int EmployeeId { get; private set; }

    /// <summary>Null: the shift was removed from this date on.</summary>
    public int? ShiftId { get; private set; }

    public DateOnly EffectiveFrom { get; private set; }

    /// <summary>When the row was copied to the employee; null while it is scheduled.</summary>
    public DateOnly? AppliedOn { get; private set; }

    public bool IsPending => AppliedOn is null;

    /// <param name="employeeId">0 for a new employee: the database assigns it through the aggregate.</param>
    internal static EmployeeShiftAssignment Create(int employeeId, int? shiftId, DateOnly effectiveFrom, DateOnly? appliedOn) =>
        new()
        {
            EmployeeId = employeeId,
            ShiftId = shiftId,
            EffectiveFrom = effectiveFrom,
            AppliedOn = appliedOn,
        };

    /// <summary>Another shift for the same start date (a second change on the same day).</summary>
    internal void Reassign(int? shiftId) => ShiftId = shiftId;

    /// <summary>Moves a scheduled row to another shift and start date; it stays scheduled.</summary>
    internal void Reschedule(int? shiftId, DateOnly effectiveFrom)
    {
        ShiftId = shiftId;
        EffectiveFrom = effectiveFrom;
    }

    /// <summary>Marks a scheduled row as applied on <paramref name="today"/> (the row was due today and is applied now).</summary>
    internal void MarkApplied(DateOnly today) => AppliedOn = today;
}
