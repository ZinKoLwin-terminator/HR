using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

/// <summary>
/// Loads the timeline rows <see cref="Employee.ChangeSchedule"/> needs, tracked: the scheduled rows, today's row and the applied
/// rows before today of each employee (the latest applied row tells whether the employee is on a rotation now, and the one before
/// today whether a second change on the same day goes back to the earlier target). Writes what the domain decided: the rows to
/// delete and the rows to add (the move and, for an employee without an applied row yet, the baseline row from the joining date);
/// rows changed in place need nothing more.
/// </summary>
internal sealed class ShiftTimeline(IRepository<EmployeeShiftAssignment> rows)
{
    public Task<IReadOnlyList<EmployeeShiftAssignment>> OpenRowsAsync(int employeeId, DateOnly today, CancellationToken cancellationToken) =>
        OpenRowsAsync([employeeId], today, cancellationToken);

    /// <summary>
    /// Every row of the employees that starts on or before today, and their scheduled rows. An employee has few rows (one per
    /// change of shift), so they are read in one query rather than looking for the latest one per employee.
    /// </summary>
    public Task<IReadOnlyList<EmployeeShiftAssignment>> OpenRowsAsync(int[] employeeIds, DateOnly today, CancellationToken cancellationToken) =>
        rows.ListForChangeAsync(
            row => employeeIds.Contains(row.EmployeeId) && (row.AppliedOn == null || row.EffectiveFrom <= today),
            cancellationToken);

    /// <summary>Deletes the scheduled moves of an employee who leaves: they must never be applied to a former employee.</summary>
    public async Task CancelPendingAsync(int employeeId, CancellationToken cancellationToken)
    {
        foreach (var pending in await rows.ListForChangeAsync(row => row.EmployeeId == employeeId && row.AppliedOn == null, cancellationToken))
        {
            rows.Remove(pending);
        }
    }

    public void Apply(ShiftChange change)
    {
        foreach (var row in change.Remove)
        {
            rows.Remove(row);
        }

        if (change.Baseline is { } baseline)
        {
            rows.Add(baseline);
        }

        if (change.Add is { } added)
        {
            rows.Add(added);
        }
    }
}
