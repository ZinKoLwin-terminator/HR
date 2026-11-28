namespace Apex.Hrms.Application.Abstractions;

/// <summary>
/// Applies the scheduled shift moves that are due (att.EmployeeShiftAssignment rows with no AppliedOn and a start date on or
/// before today): each row is marked applied and its shift becomes the employee's current shift, all in one transaction. The
/// change is attributed to the user who scheduled the move, so no system identity is needed. Run by the shift-assignment
/// activator of the web host; safe to run again at any time (a row is applied once).
/// </summary>
public interface IDueShiftAssignments
{
    /// <param name="today">The business date (<see cref="IClock.Today"/>).</param>
    /// <param name="now">The instant stamped as the modification time (<see cref="IClock.UtcNow"/>).</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>How many scheduled rows were applied.</returns>
    Task<int> ApplyAsync(DateOnly today, DateTimeOffset now, CancellationToken cancellationToken);
}
