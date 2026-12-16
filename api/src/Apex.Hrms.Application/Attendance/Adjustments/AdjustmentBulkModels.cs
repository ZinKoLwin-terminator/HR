using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using FluentValidation;

namespace Apex.Hrms.Application.Attendance.Adjustments;

/// <summary>
/// POST body of <c>/api/attendance-adjustments/bulk</c>: file one adjustment request for each of 1 to 200 employees for one
/// date (today or earlier), with a check-in and a check-out time (different from each other; the check-out may be left out
/// for today only, while the day is still going on), an optional status and a reason. Each request fills only what the employee's day is missing (see <see cref="AdjustmentBulkHandler"/>).
/// </summary>
public sealed record AdjustmentBulkRequest(
    IReadOnlyList<int>? EmployeeIds,
    DateOnly? Date,
    TimeOnly? RequestedCheckIn,
    TimeOnly? RequestedCheckOut,
    string? RequestedStatus,
    string? Reason);

/// <summary>
/// What the bulk request did for one employee: <c>outcome</c> is Created (with the id of the new pending request) or Skipped
/// (with the reason in <c>message</c>).
/// </summary>
public sealed record AdjustmentBulkEmployeeDto(int EmployeeId, string Outcome, int? AdjustmentId, string? Message);

/// <summary>The outcome of a bulk request: the counts and one line per employee, ordered by employee id.</summary>
public sealed record AdjustmentBulkResultDto(
    DateOnly Date,
    int Created,
    int Skipped,
    IReadOnlyList<AdjustmentBulkEmployeeDto> Employees);

public interface IAdjustmentBulkHandler
{
    Task<Result<AdjustmentBulkResultDto>> HandleAsync(AdjustmentBulkRequest request, CancellationToken cancellationToken);
}

/// <summary>The outcome texts of <see cref="AdjustmentBulkEmployeeDto.Outcome"/>.</summary>
public static class AdjustmentBulkOutcomes
{
    public const string Created = "Created";

    public const string Skipped = "Skipped";
}

/// <summary>
/// Shape of a bulk request: 1 to 200 positive employee ids, a date, a check-in, a check-out when given (not equal to the
/// check-in), a known status when one is given and a reason. Whether the employees exist in the caller's scope, the date is not
/// in the future, and a missing check-out is for today is checked by the handler.
/// </summary>
internal sealed class AdjustmentBulkRequestValidator : RequestValidator<AdjustmentBulkRequest>
{
    /// <summary>The largest page of the employee list, so a whole selected page can be handled in one call.</summary>
    public const int MaxEmployees = Paging.MaxPageSize;

    public AdjustmentBulkRequestValidator()
    {
        RuleFor(x => x.EmployeeIds)
            .NotNull().WithMessage("Choose at least one employee.")
            .Must(ids => ids!.Count > 0).WithMessage("Choose at least one employee.")
            .Must(ids => ids!.Count <= MaxEmployees).WithMessage($"Choose at most {MaxEmployees} employees at a time.")
            .Must(ids => ids!.All(id => id > 0)).WithMessage("Every employee id must be a positive number.");
        RuleFor(x => x.Date)
            .NotNull().WithMessage("Date is required.")
            .Must(date => date != default(DateOnly)).WithMessage("Date is required.");
        RuleFor(x => x.RequestedCheckIn).NotNull().WithMessage("Enter the check-in time.");
        RuleFor(x => x.RequestedCheckOut)
            .Must((request, checkOut) => request.RequestedCheckIn is not { } checkIn
                || checkOut is not { } value
                || AttendanceRules.Truncate(value) != AttendanceRules.Truncate(checkIn))
            .WithMessage("Must be different from the check-in time.");
        RuleForText(x => x.RequestedStatus, "Requested status")
            .Must(status => string.IsNullOrWhiteSpace(status) || AttendanceStatusText.TryParse(status.Trim(), out _))
            .WithMessage($"Requested status must be {AttendanceStatusText.Map.OneOf}.");
        RuleForText(x => x.Reason, "Reason").RequiredText(AttendanceAdjustment.ReasonMaxLength);
    }
}
