using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

/// <summary>
/// POST body of <c>/api/employees/shift-assignments</c>: move 1 to 200 employees to an active shift, or to an active rotation
/// pattern, from a date (today up to a year ahead). Exactly one of <see cref="ShiftId"/> and <see cref="RotationPatternId"/>.
/// <see cref="RotationAnchorDate"/> (only with a rotation) is the day the cycle's first step falls on: on or before
/// <see cref="EffectiveFrom"/>, at most 366 days before it, and <see cref="EffectiveFrom"/> when absent. Today applies at once; a
/// later date is scheduled and applied when it is due. All or nothing.
/// </summary>
public sealed record ShiftAssignmentRequest(
    IReadOnlyList<int>? EmployeeIds,
    int? ShiftId,
    DateOnly? EffectiveFrom,
    int? RotationPatternId = null,
    DateOnly? RotationAnchorDate = null);

/// <summary>What the assignment did to one employee: <c>outcome</c> is Assigned, Scheduled or Skipped.</summary>
public sealed record ShiftAssignmentEmployeeDto(int EmployeeId, string Outcome);

/// <summary>
/// The outcome of an assignment: what was assigned (<see cref="ShiftId"/>, or <see cref="RotationPatternId"/> with the cycle start
/// actually used), the counts per outcome and one line per employee, ordered by employee id.
/// </summary>
public sealed record ShiftAssignmentResultDto(
    int? ShiftId,
    int? RotationPatternId,
    DateOnly? RotationAnchorDate,
    DateOnly EffectiveFrom,
    int Assigned,
    int Scheduled,
    int Skipped,
    IReadOnlyList<ShiftAssignmentEmployeeDto> Employees);

public interface IShiftAssignmentHandler
{
    Task<Result<ShiftAssignmentResultDto>> HandleAsync(ShiftAssignmentRequest request, CancellationToken cancellationToken);
}
