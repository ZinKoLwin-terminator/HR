using System.Globalization;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Attendance;

/// <summary>
/// What an employee asks for: new times or a status for a day, which may or may not have an attendance record yet.
/// </summary>
public sealed record AttendanceAdjustmentDetails(
    int EmployeeId,
    DateOnly Date,
    TimeOnly? RequestedCheckIn,
    TimeOnly? RequestedCheckOut,
    AttendanceStatus? RequestedStatus,
    string Reason)
{
    /// <summary>Trims the reason and drops the seconds of the times. Idempotent.</summary>
    public AttendanceAdjustmentDetails Normalized() => this with
    {
        Reason = TextNormalization.Clean(Reason),
        RequestedCheckIn = RequestedCheckIn is { } checkIn ? AttendanceRules.Truncate(checkIn) : null,
        RequestedCheckOut = RequestedCheckOut is { } checkOut ? AttendanceRules.Truncate(checkOut) : null,
    };
}

/// <summary>
/// A request to correct an employee's attendance on a day (att.AttendanceAdjustment). Approving it applies the request to the
/// record of that day (see <see cref="AttendanceRecord.ApplyAdjustment"/>), opening one first when the day has none (a day
/// without any punch); the times the record had when the request was made are kept as a snapshot (none for such a day). At
/// most one request per employee and date is pending (the database has a filtered unique index too).
/// </summary>
public sealed class AttendanceAdjustment : ApprovalRequest
{
    public const int ReasonMaxLength = 250;

    /// <summary>The overall message when a past day without a record lacks a requested time.</summary>
    public const string MissingDayTimesMessage = "A day without an attendance record needs both a check-in and a check-out time.";

    /// <summary>The overall message when today has no record and the request has no check-in.</summary>
    public const string MissingCheckInTodayMessage = "Today has no attendance record yet: enter the check-in time.";

    private AttendanceAdjustment()
    {
    }

    public TimeOnly? CurrentCheckIn { get; private set; }

    public TimeOnly? CurrentCheckOut { get; private set; }

    public TimeOnly? RequestedCheckIn { get; private set; }

    public TimeOnly? RequestedCheckOut { get; private set; }

    public AttendanceStatus? RequestedStatus { get; private set; }

    public override string Label => $"ADJ-{Id.ToString("0000", CultureInfo.InvariantCulture)}";

    /// <summary>
    /// Checks the rules that need only the request and the record it corrects: not in the future, something requested,
    /// and a check-out after the check-in (unless the shift is a night shift). A day without a record
    /// (<paramref name="hasRecord"/> false) has nothing to keep, so it needs both a check-in and a check-out, except today: the
    /// day is still going on, so the check-out may stay empty and the check-out punch completes the record once the request
    /// is approved.
    /// </summary>
    public static Result Validate(
        AttendanceAdjustmentDetails details,
        TimeOnly? currentCheckIn,
        TimeOnly? currentCheckOut,
        bool isNightShift,
        DateOnly today,
        bool hasRecord = true)
    {
        var normalized = details.Normalized();
        var violations = CheckCommon(new Violations(), normalized.Date, today, normalized.Reason);
        var openDay = normalized.Date == today;
        var missingMessage = openDay ? MissingCheckInTodayMessage : MissingDayTimesMessage;
        var missingTime = !hasRecord
            && (normalized.RequestedCheckIn is null || (!openDay && normalized.RequestedCheckOut is null));
        if (hasRecord)
        {
            violations.AddIf(
                normalized.RequestedCheckIn is null && normalized.RequestedCheckOut is null && normalized.RequestedStatus is null,
                "requestedCheckIn",
                "Enter a time or choose a status.",
                "Request at least one change: a time or a status.");
        }
        else
        {
            violations
                .AddIf(
                    normalized.RequestedCheckIn is null,
                    "requestedCheckIn",
                    "Enter the check-in time: this date has no attendance record.",
                    missingMessage)
                .AddIf(
                    normalized.RequestedCheckOut is null && !openDay,
                    "requestedCheckOut",
                    "Enter the check-out time: this date has no attendance record.",
                    missingMessage);
        }

        var checkIn = normalized.RequestedCheckIn ?? currentCheckIn;
        var checkOut = normalized.RequestedCheckOut ?? currentCheckOut;
        violations.AddIf(
            checkIn is { } start && checkOut is { } end && !isNightShift && end <= start,
            "requestedCheckOut",
            "Must be after the check-in time.",
            "The check-out time must be after the check-in time.");
        if (!violations.Any)
        {
            return Result.Success();
        }

        // A missing time on such a day is the main problem: say so even when the reason or the date is wrong too.
        var error = violations.ToError();
        return Result.Failure(missingTime ? AppError.Validation(missingMessage, error.FieldErrors) : error);
    }

    /// <summary>
    /// Starts a pending request for a day whose record shows <paramref name="record"/>'s times, or for a day without a record
    /// (<paramref name="record"/> null: both times are then required, the check-out only before today, and the snapshot is empty).
    /// </summary>
    public static Result<AttendanceAdjustment> Create(
        AttendanceAdjustmentDetails details,
        AttendanceRecord? record,
        bool isNightShift,
        DateOnly today)
    {
        var valid = Validate(details, record?.CheckIn, record?.CheckOut, isNightShift, today, record is not null);
        if (valid.IsFailure)
        {
            return Result.Failure<AttendanceAdjustment>(valid.Error);
        }

        var normalized = details.Normalized();
        var adjustment = new AttendanceAdjustment
        {
            CurrentCheckIn = record?.CheckIn,
            CurrentCheckOut = record?.CheckOut,
            RequestedCheckIn = normalized.RequestedCheckIn,
            RequestedCheckOut = normalized.RequestedCheckOut,
            RequestedStatus = normalized.RequestedStatus,
        };
        adjustment.StartPending(normalized.EmployeeId, normalized.Date, normalized.Reason, today);
        return Result.Success(adjustment);
    }
}
