using System.Globalization;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Domain.Attendance;

/// <summary>
/// One employee's day (att.AttendanceRecord). Records are created and changed only by punches and by approved
/// adjustments: there is no way to write the times, minutes or status directly. The minutes and the status are
/// derived by <see cref="AttendanceRules"/> and stored.
/// </summary>
public sealed class AttendanceRecord : AuditedEntity
{
    public const int RemarksMaxLength = 250;

    private AttendanceRecord()
    {
    }

    public int EmployeeId { get; private set; }

    public DateOnly Date { get; private set; }

    public int? ShiftId { get; private set; }

    public TimeOnly? CheckIn { get; private set; }

    public TimeOnly? CheckOut { get; private set; }

    public int WorkedMinutes { get; private set; }

    public int LateMinutes { get; private set; }

    public int EarlyLeaveMinutes { get; private set; }

    public int OvertimeMinutes { get; private set; }

    public AttendanceStatus Status { get; private set; }

    /// <summary>How the check-in was recorded; null while there is no check-in.</summary>
    public AttendanceSource? CheckInSource { get; private set; }

    /// <summary>How the check-out was recorded; null while there is no check-out.</summary>
    public AttendanceSource? CheckOutSource { get; private set; }

    /// <summary>
    /// True once an approved adjustment has changed the record. Its minutes and status are then what the adjustment made
    /// them, and half-day leave approved later does not derive them again (<see cref="Rederive"/>).
    /// </summary>
    public bool IsAdjusted { get; private set; }

    public string? Remarks { get; private set; }

    /// <summary>False when a check-in would be refused whatever the time.</summary>
    public bool CanCheckIn => CheckIn is null && Status != AttendanceStatus.OnLeave;

    /// <summary>
    /// Starts the record of a day before its first punch. <paramref name="initialStatus"/> is Absent on a working day,
    /// Weekend or Holiday on a day off.
    /// </summary>
    public static AttendanceRecord Open(int employeeId, DateOnly date, int? shiftId, AttendanceStatus initialStatus) =>
        new()
        {
            EmployeeId = employeeId,
            Date = date,
            ShiftId = shiftId,
            Status = initialStatus,
        };

    /// <summary>
    /// Records a check-in or a check-out at <paramref name="time"/> (the server's time of day, to the minute), made through
    /// <paramref name="source"/>.
    /// <paramref name="calendarDay"/> is Weekend or Holiday when the calendar says the day is not a working day for
    /// the employee, otherwise null; working on such a day makes the record Present with no late or early minutes.
    /// <paramref name="leaveHalf"/> is the half of the day on approved leave, when there is any.
    /// </summary>
    public Result Punch(
        PunchKind kind,
        TimeOnly time,
        ShiftRules shift,
        AttendanceStatus? calendarDay,
        AttendanceSource source = AttendanceSource.Web,
        HalfDayPeriod? leaveHalf = null)
    {
        if (Status == AttendanceStatus.OnLeave)
        {
            return Result.Failure(AppError.Conflict("You are on approved leave on this day."));
        }

        var minute = AttendanceRules.Truncate(time);
        var dayOff = Status is AttendanceStatus.Weekend or AttendanceStatus.Holiday ? Status : calendarDay;
        if (kind == PunchKind.CheckIn)
        {
            if (CheckIn is { } already)
            {
                return Result.Failure(AppError.Conflict($"Already checked in at {Format(already)}."));
            }

            var derived = AttendanceRules.Derive(shift, minute, null, null, leaveHalf);
            Apply(derived);
            CheckIn = minute;
            CheckInSource = source;
            Remarks = dayOff is { } off
                ? $"Worked on a {AttendanceStatusText.ToText(off).ToLowerInvariant()}"
                : derived.Status == AttendanceStatus.Late ? "Late arrival" : null;
        }
        else
        {
            if (CheckIn is not { } arrival)
            {
                return Result.Failure(AppError.Conflict("Check in before checking out."));
            }

            if (CheckOut is { } left)
            {
                return Result.Failure(AppError.Conflict($"Already checked out at {Format(left)}."));
            }

            if (!shift.IsNightShift && minute <= arrival)
            {
                return Result.Failure(AppError.Validation("The check-out time must be after the check-in time."));
            }

            Apply(AttendanceRules.Derive(shift, arrival, minute, null, leaveHalf));
            CheckOut = minute;
            CheckOutSource = source;
        }

        if (dayOff is not null)
        {
            Status = AttendanceStatus.Present;
            LateMinutes = 0;
            EarlyLeaveMinutes = 0;
        }

        return Result.Success();
    }

    /// <summary>
    /// Applies an approved adjustment: a requested time replaces the stored one, then the minutes and the status are
    /// derived again (a requested status wins over the derived one). A requested time becomes Manual, a time the adjustment
    /// leaves keeps its source, and the record is marked adjusted. As for a punch, a day off
    /// (<paramref name="calendarDay"/>) that was worked is Present, and never late or early.
    /// </summary>
    public Result ApplyAdjustment(
        TimeOnly? requestedCheckIn,
        TimeOnly? requestedCheckOut,
        AttendanceStatus? requestedStatus,
        ShiftRules shift,
        string label,
        AttendanceStatus? calendarDay = null,
        HalfDayPeriod? leaveHalf = null)
    {
        var checkIn = requestedCheckIn ?? CheckIn;
        var checkOut = requestedCheckOut ?? CheckOut;
        var dayOff = Status is AttendanceStatus.Weekend or AttendanceStatus.Holiday ? Status : calendarDay;
        Apply(AttendanceRules.Derive(shift, checkIn, checkOut, requestedStatus, leaveHalf));
        if (dayOff is { } off)
        {
            Status = requestedStatus ?? (checkIn is null ? off : AttendanceStatus.Present);
            LateMinutes = 0;
            EarlyLeaveMinutes = 0;
        }

        CheckIn = checkIn;
        CheckOut = checkOut;
        if (requestedCheckIn is not null)
        {
            CheckInSource = AttendanceSource.Manual;
        }

        if (requestedCheckOut is not null)
        {
            CheckOutSource = AttendanceSource.Manual;
        }

        IsAdjusted = true;
        var remarks = $"Adjusted ({label})";
        Remarks = remarks.Length > RemarksMaxLength ? remarks[..RemarksMaxLength] : remarks;
        return Result.Success();
    }

    /// <summary>
    /// Works the minutes and the status out again because half-day leave on the day was approved after the punches. A record
    /// an adjustment changed (<see cref="IsAdjusted"/>), or one without a check-in, keeps what it has.
    /// </summary>
    public void Rederive(ShiftRules shift, HalfDayPeriod? leaveHalf)
    {
        if (CheckIn is { } arrival && !IsAdjusted)
        {
            Apply(AttendanceRules.Derive(shift, arrival, CheckOut, null, leaveHalf));
        }
    }

    public static string Format(TimeOnly time) => time.ToString("HH':'mm", CultureInfo.InvariantCulture);

    private void Apply(DerivedAttendance derived)
    {
        Status = derived.Status;
        WorkedMinutes = derived.WorkedMinutes;
        LateMinutes = derived.LateMinutes;
        EarlyLeaveMinutes = derived.EarlyLeaveMinutes;
        OvertimeMinutes = derived.OvertimeMinutes;
    }
}
