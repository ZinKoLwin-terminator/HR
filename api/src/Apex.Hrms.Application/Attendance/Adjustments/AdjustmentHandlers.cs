using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Attendance.Approvals;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using FluentValidation;

namespace Apex.Hrms.Application.Attendance.Adjustments;

/// <summary>
/// Files an adjustment request. Rules, in order: the employee exists, the date is set and not in the future, and the employee
/// was employed on it (joining date to exit date). A day with an attendance record may ask for a time or a status; a day
/// without one (no punch at all) needs both a check-in and a check-out and may not be a day of approved whole-day leave. The
/// check-out must follow the check-in unless the shift is a night shift: the record's shift, or for a day without a record the
/// shift in force on that date. Finally the request must be the only pending one for that employee and date.
/// </summary>
internal sealed class AdjustmentCreateHandler(
    IValidator<AdjustmentCreateRequest> validator,
    SelfService self,
    IRepository<Employee> employees,
    IRepository<AttendanceAdjustment> adjustments,
    AttendanceLookup lookup,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    AdjustmentMapping mapper) : ICreateHandler<AdjustmentCreateRequest, AdjustmentDto>
{
    public async Task<Result<AdjustmentDto>> HandleAsync(AdjustmentCreateRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<AdjustmentDto>(valid.Error);
        }

        var details = request.ToDetails();
        var own = self.EnsureCanActFor("attendance", details.EmployeeId);
        if (own.IsFailure)
        {
            return Result.Failure<AdjustmentDto>(own.Error);
        }

        var employee = await employees.FindAsync(details.EmployeeId, cancellationToken);
        if (employee is null)
        {
            return Result.Failure<AdjustmentDto>(AppError.Validation(
                "The selected employee does not exist.", "employeeId", "Choose an employee."));
        }

        // No date and a future day have no record, so say what is wrong with the date before anything about the record.
        if (details.Date == default)
        {
            return Result.Failure<AdjustmentDto>(AppError.Validation("Date is required.", "date", "Date is required."));
        }

        if (details.Date > clock.Today)
        {
            return Result.Failure<AdjustmentDto>(AppError.Validation(
                "The date cannot be in the future.", "date", "Choose today or an earlier date."));
        }

        if (!employee.WasEmployedOn(details.Date))
        {
            return Result.Failure<AdjustmentDto>(AdjustmentMessages.NotEmployed());
        }

        var record = await lookup.RecordOfAsync(details.EmployeeId, details.Date, cancellationToken);
        Shift? shift;
        if (record is null)
        {
            if (await lookup.IsOnFullDayLeaveAsync(details.EmployeeId, details.Date, cancellationToken))
            {
                return Result.Failure<AdjustmentDto>(AppError.Validation(
                    AdjustmentMessages.OnLeave, "date", "This date is approved leave."));
            }

            shift = await lookup.ShiftOnAsync(employee, details.Date, cancellationToken);
        }
        else
        {
            shift = await lookup.ShiftForAsync(record.ShiftId, cancellationToken);
        }

        var created = AttendanceAdjustment.Create(details, record, shift?.IsNightShift ?? false, clock.Today);
        if (created.IsFailure)
        {
            return Result.Failure<AdjustmentDto>(created.Error);
        }

        var date = details.Date;
        var employeeId = details.EmployeeId;
        if (await adjustments.AnyAsync(
            a => a.EmployeeId == employeeId && a.Date == date && a.Status == ApprovalStatus.Pending,
            cancellationToken))
        {
            return Result.Failure<AdjustmentDto>(AppError.Validation(
                "A pending request already exists for this employee and date.",
                "date",
                "A pending request already exists for this date."));
        }

        adjustments.Add(created.Value);
        // The label holds the id the database assigns, so the text is worked out once the row is inserted.
        var adjustment = created.Value;
        activity.Record(mapper.ActivityCategory, () => ActivityMessages.Created(mapper.Label, mapper.Describe(adjustment)));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<AdjustmentDto>(saved.Error)
            : Result.Success(mapper.ToDto(created.Value));
    }
}

/// <summary>
/// Approves an adjustment and applies it to the attendance record in the same save: the requested times replace the
/// stored ones, then minutes and status are derived again. The remarks of the record say which request changed it. A request
/// for a day without a record (it asked for a check-in, and for a check-out unless it was filed on that same day) opens the
/// record of that day first, with the shift in force on the
/// date and the day's calendar status, unless the employee was not employed on that date (an exit date moved back since) or is
/// now on approved whole-day leave that day. Should a punch create the record in the meantime, the unique key of
/// att.AttendanceRecord refuses the save and the request stays pending.
/// <para>
/// A punch wins over a time that was missing when the request was filed: a requested check-in is ignored when the request's
/// snapshot had no check-in (<see cref="AttendanceAdjustment.CurrentCheckIn"/> null) and the record now has one (a punch made
/// after filing), and the same goes for the check-out. A requested time that corrects a time the record already had at filing
/// (snapshot not null) still applies. When nothing is left to apply (no time and no status), the request is still approved
/// and the record is left as it is.
/// </para>
/// </summary>
internal sealed class ApproveAdjustmentHandler(
    EntityLoader<AttendanceAdjustment> loader,
    IRepository<Employee> employees,
    IRepository<AttendanceRecord> records,
    AttendanceLookup lookup,
    OvertimePolicyLookup policies,
    ICurrentUser user,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    AdjustmentMapping mapper) : ICommandHandler<ApproveAdjustmentCommand, AdjustmentDto>
{
    private const string RecordGone = "The attendance record of this request no longer exists.";

    public async Task<Result<AdjustmentDto>> HandleAsync(ApproveAdjustmentCommand command, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<AdjustmentDto>(loaded.Error);
        }

        var adjustment = loaded.Value;
        var actor = AttendanceActors.ActorOf(user);
        if (actor.IsFailure)
        {
            return Result.Failure<AdjustmentDto>(actor.Error);
        }

        var employee = await employees.FindAsync(adjustment.EmployeeId, cancellationToken);
        var record = await lookup.RecordOfAsync(adjustment.EmployeeId, adjustment.Date, cancellationToken);
        Shift? shift;
        if (record is null)
        {
            // Only a request made for a day without a record is sure to carry a check-in; one made for a record that has
            // since gone cannot rebuild the day.
            if (adjustment.RequestedCheckIn is null || employee is null)
            {
                return Result.Failure<AdjustmentDto>(AppError.Conflict(RecordGone));
            }

            if (!employee.WasEmployedOn(adjustment.Date))
            {
                return Result.Failure<AdjustmentDto>(AppError.Conflict(AdjustmentMessages.NotEmployedMessage));
            }

            if (await lookup.IsOnFullDayLeaveAsync(adjustment.EmployeeId, adjustment.Date, cancellationToken))
            {
                return Result.Failure<AdjustmentDto>(AppError.Conflict(AdjustmentMessages.OnLeave));
            }

            shift = await lookup.ShiftOnAsync(employee, adjustment.Date, cancellationToken);
        }
        else
        {
            shift = await lookup.ShiftForAsync(record.ShiftId, cancellationToken);
        }

        if (shift is null)
        {
            return Result.Failure<AdjustmentDto>(AppError.Conflict("No shift exists to work out the attendance with."));
        }

        // A punch made after filing fills a time the request only asked for because it was missing: the punch wins.
        var requestedCheckIn = adjustment.CurrentCheckIn is null && record?.CheckIn is not null ? null : adjustment.RequestedCheckIn;
        var requestedCheckOut = adjustment.CurrentCheckOut is null && record?.CheckOut is not null ? null : adjustment.RequestedCheckOut;

        // The record may have changed since the request was made (a later punch): check the result still makes sense.
        var checkIn = requestedCheckIn ?? record?.CheckIn;
        var checkOut = requestedCheckOut ?? record?.CheckOut;
        if (checkIn is { } start && checkOut is { } end && !shift.IsNightShift && end <= start)
        {
            return Result.Failure<AdjustmentDto>(AppError.Conflict(
                "The requested times no longer fit the record: the check-out must be after the check-in."));
        }

        var decided = adjustment.Decide(ApprovalDecision.Approve, actor.Value, command.Remarks, clock.Today);
        if (decided.IsFailure)
        {
            return Result.Failure<AdjustmentDto>(decided.Error);
        }

        var rules = employee is null ? shift.Rules : await policies.RulesAsync(shift, employee, adjustment.Date, cancellationToken);
        var calendarDay = employee is null
            ? null
            : await lookup.CalendarDayAsync(employee, shift, adjustment.Date, cancellationToken);
        if (record is null)
        {
            // As the first punch of a day does: Absent on a working day, Weekend or Holiday on a day off.
            record = AttendanceRecord.Open(adjustment.EmployeeId, adjustment.Date, shift.Id, calendarDay ?? AttendanceStatus.Absent);
            records.Add(record);
        }

        // Nothing left to apply (the punches filled every requested time and no status was asked for): decided, record untouched.
        if (requestedCheckIn is not null || requestedCheckOut is not null || adjustment.RequestedStatus is not null)
        {
            var leaveHalf = await lookup.LeaveHalfAsync(record.EmployeeId, record.Date, cancellationToken);
            var applied = record.ApplyAdjustment(
                requestedCheckIn,
                requestedCheckOut,
                adjustment.RequestedStatus,
                rules,
                adjustment.Label,
                calendarDay,
                leaveHalf);
            if (applied.IsFailure)
            {
                return Result.Failure<AdjustmentDto>(applied.Error);
            }
        }

        activity.Record(
            mapper.ActivityCategory,
            ActivityMessages.AdjustmentDecided(adjustment.Label, "Approved", adjustment.Date));

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<AdjustmentDto>(saved.Error)
            : Result.Success(mapper.ToDto(adjustment));
    }
}

/// <summary>Messages the adjustment handlers share with the frontend's mock (the same strings).</summary>
internal static class AdjustmentMessages
{
    public const string OnLeave = "The employee is on approved leave on this date.";

    // Why a bulk request skipped an employee (AdjustmentBulkEmployeeDto.Message).
    public const string BulkNotEmployed = "Not employed on this date.";

    public const string BulkOnLeave = "On approved leave on this date.";

    public const string BulkPendingExists = "A pending request already exists for this date.";

    public const string BulkComplete = "Already has a check-in and a check-out on this date.";

    public const string BulkCheckOutBeforeCheckIn = "Check-out must be after check-in for this employee's shift.";

    public const string BulkHasCheckIn = "Already has a check-in on this date.";

    /// <summary>A bulk request without a check-out time for a day before today.</summary>
    public const string BulkCheckOutOnlyToday = "The check-out time can be left empty only for today.";

    public const string NotEmployedMessage = "The employee was not employed on this date.";

    public static AppError NotEmployed() => AppError.Validation(
        NotEmployedMessage, "date", "Choose a date within the employment period.");
}
