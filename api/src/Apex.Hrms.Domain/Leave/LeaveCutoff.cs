using Apex.Hrms.Domain.Attendance;

namespace Apex.Hrms.Domain.Leave;

/// <summary>
/// Until when an employee may submit leave (<see cref="LeaveType.ApplyCutoffMinutes"/>), counted from when the shift of the first
/// day starts, or its second half for afternoon leave. The grace minutes are for late arrival only and do not count.
/// </summary>
public static class LeaveCutoff
{
    /// <summary>The moment (business time) from which leave whose first working day is <paramref name="day"/> is too late.</summary>
    public static DateTime Deadline(DateOnly day, ShiftRules shift, HalfDayPeriod? half, int cutoffMinutes)
    {
        // Afternoon leave starts where morning leave ends.
        var start = AttendanceRules.ExpectedStartMinutes(
            shift, half == HalfDayPeriod.Afternoon ? HalfDayPeriod.Morning : null);
        return day.ToDateTime(TimeOnly.MinValue).AddMinutes(start + cutoffMinutes);
    }
}
