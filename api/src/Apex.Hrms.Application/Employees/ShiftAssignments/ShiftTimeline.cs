using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

/// <summary>
/// Loads the timeline rows <see cref="Employee.ChangeShift"/> needs, tracked: the scheduled row and today's row of each
/// employee and, only for an employee who already has a row for today, the applied rows before today (to tell whether a second
/// change on the same day goes back to the earlier shift). Writes what the domain decided: the rows to delete and the row to
/// add; rows changed in place need nothing more.
/// </summary>
internal sealed class ShiftTimeline(IRepository<EmployeeShiftAssignment> rows)
{
    public Task<IReadOnlyList<EmployeeShiftAssignment>> OpenRowsAsync(int employeeId, DateOnly today, CancellationToken cancellationToken) =>
        OpenRowsAsync([employeeId], today, cancellationToken);

    public async Task<IReadOnlyList<EmployeeShiftAssignment>> OpenRowsAsync(int[] employeeIds, DateOnly today, CancellationToken cancellationToken)
    {
        var open = await rows.ListForChangeAsync(
            row => employeeIds.Contains(row.EmployeeId) && (row.AppliedOn == null || row.EffectiveFrom == today),
            cancellationToken);
        var changedToday = open.Where(row => row.AppliedOn != null && row.EffectiveFrom == today).Select(row => row.EmployeeId).Distinct().ToArray();
        if (changedToday.Length == 0)
        {
            return open;
        }

        var earlier = await rows.ListForChangeAsync(
            row => changedToday.Contains(row.EmployeeId) && row.AppliedOn != null && row.EffectiveFrom < today,
            cancellationToken);
        return [.. open, .. earlier];
    }

    /// <summary>Deletes the scheduled move of an employee who leaves: it must never be applied to a former employee.</summary>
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

        if (change.Add is { } added)
        {
            rows.Add(added);
        }
    }
}
