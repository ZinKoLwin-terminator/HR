using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;

namespace Apex.Hrms.Application.Attendance.Records;

/// <summary>Mirrors the AttendanceRecord interface in attendance.models.ts. Times are "HH:mm" or null. Returned by a punch.</summary>
public sealed record AttendanceRecordDto(
    int Id,
    int EmployeeId,
    DateOnly Date,
    int? ShiftId,
    TimeOnly? CheckIn,
    TimeOnly? CheckOut,
    int WorkedMinutes,
    int LateMinutes,
    int EarlyLeaveMinutes,
    int OvertimeMinutes,
    string Status,
    string? CheckInSource,
    string? CheckOutSource,
    bool IsAdjusted,
    string Remarks,
    byte[] RowVersion) : IIdentified;

/// <summary>
/// Mirrors AttendanceListItem in attendance.models.ts: the record with employee, organization and shift names.
/// <c>ShiftStart</c> and <c>ShiftEnd</c> ("HH:mm") and <c>GraceMinutes</c> are those of the record's shift (null, null and 0
/// when the record has no shift): late means a check-in after the start plus the grace minutes.
/// </summary>
public sealed record AttendanceListItemDto(
    int Id,
    int EmployeeId,
    DateOnly Date,
    int? ShiftId,
    TimeOnly? CheckIn,
    TimeOnly? CheckOut,
    int WorkedMinutes,
    int LateMinutes,
    int EarlyLeaveMinutes,
    int OvertimeMinutes,
    string Status,
    string? CheckInSource,
    string? CheckOutSource,
    bool IsAdjusted,
    string Remarks,
    byte[] RowVersion,
    string EmployeeCode,
    string EmployeeName,
    int DepartmentId,
    string DepartmentName,
    int BranchId,
    string BranchName,
    string ShiftName,
    TimeOnly? ShiftStart,
    TimeOnly? ShiftEnd,
    int GraceMinutes) : IIdentified;

/// <summary>
/// Filters of the list: equality fields, an inclusive date range, "only records with late minutes / early-leave minutes /
/// overtime" (<c>lateOnly</c>, <c>earlyOnly</c>, <c>overtimeOnly</c>), "at least this many minutes late / early"
/// (<c>minLateMinutes</c>, <c>minEarlyMinutes</c>; 0 or null means no minimum, a negative value is refused) and
/// <c>workingDaysOnly</c> (leave out Weekend and Holiday records). <c>source</c> keeps the records whose check-in or check-out
/// was made through it (e.g. "Mobile"). <c>search</c> matches the employee name or code.
/// </summary>
public sealed record AttendanceFilter(
    int? EmployeeId = null,
    int? DepartmentId = null,
    int? BranchId = null,
    string? Status = null,
    DateOnly? DateFrom = null,
    DateOnly? DateTo = null,
    bool? LateOnly = null,
    bool? EarlyOnly = null,
    bool? OvertimeOnly = null,
    int? MinLateMinutes = null,
    int? MinEarlyMinutes = null,
    bool? WorkingDaysOnly = null,
    int? CompanyId = null,
    string? Source = null);

/// <summary>One status chip of the attendance list: the status text (e.g. "Half Day") and how many records have it.</summary>
public sealed record AttendanceStatusCountDto(string Status, int Count);

/// <summary>
/// Mirrors AttendanceRecordSummary in attendance.models.ts (<c>GET /api/attendance-records/summary</c>): the counts of the
/// list's cards and status chips. Uses the search and the employee, company, department, branch, date-range and
/// <c>workingDaysOnly</c> filters and ignores the others (status, late / early / overtime only, the minimum minutes), so
/// each chip shows its own total whichever one is selected.
/// </summary>
/// <param name="Total">Records matching the filters.</param>
/// <param name="StatusCounts">One entry per status with at least one record, in the order of the status enum (Present,
/// Absent, Late, Half Day, On Leave, Holiday, Weekend).</param>
/// <param name="Late">Records with late minutes.</param>
/// <param name="LatePeople">Distinct employees among the late records.</param>
/// <param name="Early">Records with early-leave minutes.</param>
/// <param name="EarlyPeople">Distinct employees among the early records.</param>
public sealed record AttendanceRecordSummaryDto(
    int Total,
    IReadOnlyList<AttendanceStatusCountDto> StatusCounts,
    int Late,
    int LatePeople,
    int Early,
    int EarlyPeople);

/// <summary>
/// POST /api/attendance/punches body. There is no date and no time: the server stamps the punch with today's date and
/// the time of day now in the business time zone. <c>kind</c> is <c>CheckIn</c> or <c>CheckOut</c>.
/// </summary>
public sealed record PunchRequest(int EmployeeId, string? Kind, PunchPosition? Location = null, PunchPlace? Place = null);

/// <summary>
/// The place an employee says a check-in is made at (the mobile app asks before a check-in when the employee may choose):
/// <c>BranchId</c> is a branch (the own one, or one a check-in permission names for today), <c>AnyPlace</c> is "anywhere" (needs a
/// permission for any place, or <c>AllowAnyLocation</c>). Left out, the usual rule applies. A check-out never names one.
/// </summary>
public sealed record PunchPlace(int? BranchId = null, bool AnyPlace = false);

/// <summary>
/// The position the device measured, used only where the employee's branch checks it. <c>AccuracyMeters</c> is the radius of
/// confidence. <c>IsMocked</c> is the platform's "simulated position" flag (the mobile app; a browser cannot tell).
/// </summary>
public sealed record PunchPosition(double? Latitude, double? Longitude, double? AccuracyMeters = null, bool IsMocked = false);

internal sealed class AttendanceRecordMapping :
    IEntityDescriptor<AttendanceRecord>,
    IDtoMapper<AttendanceRecord, AttendanceRecordDto>
{
    public string Label => "Attendance record";

    public string ActivityCategory => Domain.Activity.ActivityCategories.Attendance;

    public string Describe(AttendanceRecord entity) => $"{entity.EmployeeId} {entity.Date:yyyy-MM-dd}";

    public AttendanceRecordDto ToDto(AttendanceRecord entity) => new(
        entity.Id,
        entity.EmployeeId,
        entity.Date,
        entity.ShiftId,
        entity.CheckIn,
        entity.CheckOut,
        entity.WorkedMinutes,
        entity.LateMinutes,
        entity.EarlyLeaveMinutes,
        entity.OvertimeMinutes,
        AttendanceStatusText.ToText(entity.Status),
        AttendanceSourceText.ToText(entity.CheckInSource),
        AttendanceSourceText.ToText(entity.CheckOutSource),
        entity.IsAdjusted,
        entity.Remarks ?? string.Empty,
        entity.RowVersion);
}
