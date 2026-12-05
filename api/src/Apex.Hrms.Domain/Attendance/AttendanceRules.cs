using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Domain.Attendance;

/// <summary>The parts of a shift the attendance calculation needs.</summary>
/// <param name="OvertimeThresholdMinutes">Minutes after the scheduled end before overtime starts counting: the punch threshold of the overtime policy of the date.</param>
/// <param name="SecondHalfStart">When the second half starts (late counts from it after morning leave); null is the middle of the shift.</param>
public sealed record ShiftRules(
    TimeOnly StartTime,
    TimeOnly EndTime,
    int BreakMinutes,
    int GraceMinutes,
    bool IsNightShift,
    TimeOnly? SecondHalfStart = null,
    int OvertimeThresholdMinutes = AttendanceRules.OvertimeThresholdMinutes)
{
    /// <summary>True when the shift ends on the day after it starts.</summary>
    public bool EndsNextDay => IsNightShift && EndTime <= StartTime;
}

/// <summary>What the rules make of one day's times.</summary>
public sealed record DerivedAttendance(
    AttendanceStatus Status,
    int WorkedMinutes,
    int LateMinutes,
    int EarlyLeaveMinutes,
    int OvertimeMinutes);

/// <summary>
/// Sample attendance rules (a port of attendance-calc.ts), shared by punches and approved adjustments. They are
/// demonstrations, not a statutory or contractual calculation:
/// <list type="bullet">
/// <item>Late: checked in after start + grace; the late minutes are counted from the shift start.</item>
/// <item>Worked = (check-out - check-in) - break; a day is a half day when that is under 240 minutes (4 hours).</item>
/// <item>Early leave: minutes before the scheduled end. Overtime: the minutes after the end, only when they exceed the threshold (30 unless the overtime policy says otherwise).</item>
/// <item>Night shifts roll the end (and a check-out earlier than the check-in) into the next day; a check-in after midnight
/// and before the end is late for the night before.</item>
/// <item>A requested status that is not a late one (Present, for example) clears the late and early minutes.</item>
/// <item>After approved morning leave, late counts from the second half of the shift.</item>
/// </list>
/// Times count whole minutes; seconds are ignored.
/// </summary>
public static class AttendanceRules
{
    /// <summary>Minutes after the scheduled end before overtime starts counting, when no overtime policy says otherwise.</summary>
    public const int OvertimeThresholdMinutes = 30;

    /// <summary>Worked time below this (with a check-out) is treated as a half day.</summary>
    public const int HalfDayMaxMinutes = 240;

    public const int OvertimeMinMinutes = 15;

    public const int OvertimeMaxMinutes = 12 * 60;

    private const int MinutesPerDay = 1440;

    public static int ToMinutes(TimeOnly time) => (time.Hour * 60) + time.Minute;

    /// <summary>Drops the seconds.</summary>
    public static TimeOnly Truncate(TimeOnly time) => new(time.Hour, time.Minute);

    /// <summary>Minutes between two times; rolls over midnight when the end is before the start.</summary>
    public static int MinutesBetween(TimeOnly start, TimeOnly end)
    {
        var difference = ToMinutes(end) - ToMinutes(start);
        return difference >= 0 ? difference : difference + MinutesPerDay;
    }

    /// <summary>When the employee is due, in minutes from midnight of the day the shift starts (above 1440 after midnight).</summary>
    public static int ExpectedStartMinutes(ShiftRules shift, HalfDayPeriod? leaveHalf = null)
    {
        var start = ToMinutes(shift.StartTime);
        if (leaveHalf != HalfDayPeriod.Morning)
        {
            return start;
        }

        if (shift.SecondHalfStart is { } secondHalf)
        {
            var second = ToMinutes(secondHalf);
            return second < start && shift.EndsNextDay ? second + MinutesPerDay : second;
        }

        var end = ToMinutes(shift.EndTime) + (shift.EndsNextDay ? MinutesPerDay : 0);
        return start + ((end - start) / 2);
    }

    /// <summary>Minutes late for a check-in: 0 within the grace period, otherwise counted from when due.</summary>
    public static int LateMinutesFor(ShiftRules shift, TimeOnly checkIn, HalfDayPeriod? leaveHalf = null)
    {
        var late = ArrivalMinutes(shift, checkIn) - ExpectedStartMinutes(shift, leaveHalf);
        return late > shift.GraceMinutes ? late : 0;
    }

    /// <param name="leaveHalf">The half of the day on approved leave, when there is any.</param>
    public static DerivedAttendance Derive(
        ShiftRules shift,
        TimeOnly? checkIn,
        TimeOnly? checkOut,
        AttendanceStatus? forcedStatus = null,
        HalfDayPeriod? leaveHalf = null)
    {
        if (checkIn is not { } arrival)
        {
            return new DerivedAttendance(forcedStatus ?? AttendanceStatus.Absent, 0, 0, 0, 0);
        }

        var start = ToMinutes(shift.StartTime);
        var end = ToMinutes(shift.EndTime);
        if (shift.IsNightShift && end <= start)
        {
            end += MinutesPerDay;
        }

        var inAt = ArrivalMinutes(shift, arrival);
        var excused = forcedStatus is not (null or AttendanceStatus.Late or AttendanceStatus.HalfDay);
        var late = excused ? 0 : LateMinutesFor(shift, arrival, leaveHalf);

        if (checkOut is not { } departure)
        {
            return new DerivedAttendance(
                forcedStatus ?? (late > 0 ? AttendanceStatus.Late : AttendanceStatus.Present),
                0,
                late,
                0,
                0);
        }

        var outAt = ToMinutes(departure);
        if (outAt < inAt)
        {
            outAt += MinutesPerDay; // crossed midnight
        }

        var gross = outAt - inAt;
        var halfDay = forcedStatus == AttendanceStatus.HalfDay
            || (forcedStatus is null && gross - shift.BreakMinutes < HalfDayMaxMinutes);
        var worked = Math.Max(0, gross - (halfDay ? 0 : shift.BreakMinutes));
        var after = outAt - end;
        var status = forcedStatus
            ?? (halfDay ? AttendanceStatus.HalfDay : late > 0 ? AttendanceStatus.Late : AttendanceStatus.Present);
        return new DerivedAttendance(
            status,
            worked,
            late,
            halfDay || excused ? 0 : Math.Max(0, end - outAt),
            after > shift.OvertimeThresholdMinutes ? after : 0);
    }

    /// <summary>The check-in on the same axis as the expected start: after midnight on an overnight shift belongs to the night before.</summary>
    private static int ArrivalMinutes(ShiftRules shift, TimeOnly checkIn)
    {
        var at = ToMinutes(checkIn);
        return shift.EndsNextDay && at < ToMinutes(shift.EndTime) ? at + MinutesPerDay : at;
    }
}
