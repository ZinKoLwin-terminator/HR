using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Leave.Applications;

/// <summary>Leave that may not be saved yet. <c>HalfDayPeriod</c> is null for whole days.</summary>
public sealed record LeaveDeadlinePreviewRequest(
    int EmployeeId,
    int LeaveTypeId,
    DateOnly? StartDate,
    DateOnly? EndDate,
    HalfDayPeriod? HalfDayPeriod = null);

/// <summary>Until when the employee may submit, in business time. <c>ApplyBefore</c> is null when there is no cutoff.</summary>
public sealed record LeaveDeadlinePreviewDto(DateTime? ApplyBefore, bool IsTooLate);

public interface ILeaveDeadlinePreviewHandler
{
    /// <summary>For the request form: the deadline that the submit checks, as it holds for the employee.</summary>
    Task<Result<LeaveDeadlinePreviewDto>> HandleAsync(LeaveDeadlinePreviewRequest request, CancellationToken cancellationToken);
}

internal sealed class LeaveDeadlinePreviewHandler(SelfService self, LeaveCutoffRule cutoff) : ILeaveDeadlinePreviewHandler
{
    public async Task<Result<LeaveDeadlinePreviewDto>> HandleAsync(LeaveDeadlinePreviewRequest request, CancellationToken cancellationToken)
    {
        var own = self.EnsureCanActFor("leave", request.EmployeeId);
        if (own.IsFailure)
        {
            return Result.Failure<LeaveDeadlinePreviewDto>(own.Error);
        }

        var valid = LeavePreviewRange.Check(request.StartDate, request.EndDate);
        if (valid.IsFailure)
        {
            return Result.Failure<LeaveDeadlinePreviewDto>(valid.Error);
        }

        var found = await cutoff.FindAsync(
            request.EmployeeId, request.LeaveTypeId, request.StartDate!.Value, request.EndDate!.Value, request.HalfDayPeriod, cancellationToken);
        return Result.Success(new LeaveDeadlinePreviewDto(found?.Deadline, found?.IsPast ?? false));
    }
}
