namespace Apex.Hrms.Application.Attendance.Views;

// Mirror the dashboard and schedule interfaces in attendance.models.ts.

/// <param name="Scheduled">Employees expected to work that day.</param>
/// <param name="AttendanceRate">Percent of the scheduled employees who checked in (present + late + half day), one decimal.</param>
public sealed record AttendanceDaySummaryDto(
    DateOnly Date,
    int Scheduled,
    int Present,
    int Late,
    int HalfDay,
    int Absent,
    int OnLeave,
    decimal AttendanceRate);

public sealed record DepartmentAttendanceDto(
    int DepartmentId,
    string Department,
    int Present,
    int Late,
    int HalfDay,
    int Absent,
    int OnLeave,
    int Total);

/// <param name="Detail">For example "Checked in 09:42 · 27 min late".</param>
/// <param name="CheckIn">"HH:mm", null when there is none (absent).</param>
/// <param name="LateMinutes">0 unless late.</param>
/// <param name="ShiftStart">"HH:mm" start of the employee's shift used for that day, null when unknown.</param>
/// <param name="ShiftEnd">"HH:mm" end of that shift, null when unknown.</param>
public sealed record AttendanceExceptionDto(
    int EmployeeId,
    string EmployeeCode,
    string Name,
    string Department,
    string Detail,
    TimeOnly? CheckIn,
    int LateMinutes,
    TimeOnly? ShiftStart,
    TimeOnly? ShiftEnd);

/// <summary>Someone on approved leave, or who worked a half day, on the overview's date.</summary>
/// <param name="Kind">"Leave" or "HalfDay".</param>
/// <param name="Detail">Leave: the leave type name (e.g. "Annual Leave"). HalfDay: the record's remarks, or "In 09:01 · out 13:21".</param>
public sealed record AttendanceLeaveEntryDto(int EmployeeId, string EmployeeCode, string Name, string Department, string Kind, string Detail);

/// <summary>
/// One calendar day of the trend. <c>Present</c> excludes half days (counted in <c>HalfDay</c>);
/// <c>Scheduled</c> = present + late + half day + absent + on leave, 0 on a day nobody was scheduled.
/// </summary>
public sealed record AttendanceTrendDayDto(DateOnly Date, int Scheduled, int Present, int Late, int HalfDay, int Absent, int OnLeave);

/// <param name="Late">Longest delay first, at most 8.</param>
/// <param name="Absent">By name, at most 8.</param>
/// <param name="OnLeave">On leave first, then half days, by name within each kind; at most 8 in total.</param>
/// <param name="Trend">Exactly the 14 calendar days ending on the date, oldest first (zeros on days off).</param>
public sealed record AttendanceOverviewDto(
    AttendanceDaySummaryDto Summary,
    IReadOnlyList<DepartmentAttendanceDto> ByDepartment,
    IReadOnlyList<AttendanceExceptionDto> Late,
    IReadOnlyList<AttendanceExceptionDto> Absent,
    IReadOnlyList<AttendanceLeaveEntryDto> OnLeave,
    IReadOnlyList<AttendanceTrendDayDto> Trend);

/// <param name="Kind">"Shift", "Off", "Holiday", "Leave" or "NoShift" (no shift in force that day).</param>
/// <param name="Label">Short text, e.g. "09:00–18:00", "Off", the holiday name, the leave type, "No shift".</param>
/// <param name="ShiftId">The shift in force that day (a <see cref="WorkScheduleDto.Shifts"/> id), or null when there is none.</param>
public sealed record ScheduleCellDto(DateOnly Date, string Kind, string Label, int? ShiftId = null);

/// <param name="ShiftIds">The distinct shifts the employee works this week, in day order: more than one means a rotation or a
/// shift change during the week.</param>
public sealed record ScheduleRowDto(
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    int DepartmentId,
    string Department,
    int BranchId,
    string Branch,
    IReadOnlyList<int> ShiftIds,
    IReadOnlyList<ScheduleCellDto> Cells);

/// <summary>A shift the week's cells refer to, for the legend and the cell colours.</summary>
public sealed record ScheduleShiftDto(int Id, string Code, string Name, string StartTime, string EndTime, string Color);

/// <param name="Type">"Public" or "Company".</param>
public sealed record ScheduleHolidayDto(DateOnly Date, string Name, string Type);

public sealed record WorkScheduleDto(
    DateOnly WeekStart,
    IReadOnlyList<DateOnly> Days,
    IReadOnlyList<ScheduleRowDto> Rows,
    IReadOnlyList<ScheduleShiftDto> Shifts,
    IReadOnlyList<ScheduleHolidayDto> Holidays);

/// <summary>The query of <c>GET /api/attendance/schedule</c>: the seven days from <c>WeekStart</c>.</summary>
public sealed record WorkScheduleRequest(DateOnly WeekStart, int? DepartmentId = null, int? BranchId = null, int? CompanyId = null);
