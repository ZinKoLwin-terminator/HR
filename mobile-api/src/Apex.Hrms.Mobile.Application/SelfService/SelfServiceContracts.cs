using Apex.Hrms.Application.Attendance.Records;

namespace Apex.Hrms.Mobile.Application.SelfService;

// The requests and answers of the employee self-service use cases, in the wire shape of hr_employee_app/docs/api_contracts.md
// §3 to §8. Every use case acts for the signed-in caller's own employee record and nobody else's: there is no employee id in
// any request. Ids are text (the app treats them as opaque strings); instants are UTC; date-only fields are yyyy-MM-dd.

/// <summary>One page of a list (§1.3). <c>PageNumber</c> is 1-based.</summary>
public sealed record MobilePage<T>(
    IReadOnlyList<T> Items,
    int PageNumber,
    int PageSize,
    int TotalCount,
    int TotalPages,
    bool HasNextPage,
    bool HasPreviousPage);

public static class MobilePage
{
    public const int DefaultPageSize = 20;
    public const int MaxPageSize = 100;

    public static MobilePage<T> Of<T>(IReadOnlyList<T> items, int pageNumber, int pageSize, int totalCount)
    {
        var totalPages = totalCount == 0 ? 0 : (int)Math.Ceiling(totalCount / (double)pageSize);
        return new MobilePage<T>(items, pageNumber, pageSize, totalCount, totalPages, pageNumber < totalPages, pageNumber > 1);
    }
}

/// <summary>The page the app asks for: 1-based, clamped to 1..<see cref="MobilePage.MaxPageSize"/> items.</summary>
public sealed record MobilePageRequest(int PageNumber, int PageSize)
{
    public static MobilePageRequest From(int? pageNumber, int? pageSize) => new(
        Math.Max(1, pageNumber ?? 1),
        Math.Clamp(pageSize ?? MobilePage.DefaultPageSize, 1, MobilePage.MaxPageSize));

    public int Skip => (PageNumber - 1) * PageSize;
}

// ---- Attendance (§4) ----

/// <summary>
/// One day of attendance. <c>Status</c> is Present, Absent, OnLeave, Holiday, WeeklyOff or HalfDay (a late day is Present with
/// <c>IsLateArrival</c>). <c>WorkedMinutes</c> is null until the check-out. Punch locations are kept
/// for HR staff only, so the location fields of the contract are never sent.
/// </summary>
public sealed record MobileAttendanceRecordDto(
    string Id,
    DateOnly AttendanceDate,
    string Status,
    DateTime? CheckInAt,
    DateTime? CheckOutAt,
    DateTime? ShiftStartAt,
    DateTime? ShiftEndAt,
    bool IsLateArrival,
    int LateByMinutes,
    bool IsEarlyDeparture,
    int EarlyByMinutes,
    int? WorkedMinutes,
    int OvertimeMinutes,
    string? Remark);

/// <summary>The record of today, or null before the first punch.</summary>
public sealed record TodayAttendance(MobileAttendanceRecordDto? Record);

public sealed record GetTodayAttendanceQuery;

/// <summary>
/// A check-in or check-out. The server stamps the date and the time (never the client's <c>capturedAt</c>). The location is
/// checked where the employee's branch asks for it and dropped elsewhere; the remark is accepted but not stored.
/// </summary>
public sealed record PunchAttendanceCommand(bool IsCheckIn, PunchPosition? Location = null, PunchPlace? Place = null);

/// <summary>The part of the check-in and check-out body that is read.</summary>
public sealed record MobilePunchBody(PunchPosition? Location, PunchPlace? Place = null);

public sealed record GetPunchLocationPolicyQuery;

/// <summary>
/// <c>Policy</c> is the app's location policy: disabled, optional or required. <c>Sites</c> names the places a check-in is
/// accepted at (never their coordinates). <c>Places</c> is what the employee chooses between before a check-in (the own branch,
/// the branches a permission names for today, "Any place"); empty when there is nothing to choose, and then no place is sent.
/// </summary>
public sealed record MobileLocationPolicyDto(string Policy, int MaxAccuracyMeters, IReadOnlyList<PunchSiteDto> Sites, IReadOnlyList<PunchPlaceDto>? Places = null);

public sealed record GetAttendanceHistoryQuery(MobilePageRequest Page, DateOnly? FromDate, DateOnly? ToDate);

public sealed record GetAttendanceRecordQuery(string? Id);

public sealed record GetAttendanceSummaryQuery(int? Year, int? Month);

public sealed record MobileAttendanceSummaryDto(
    int Year,
    int Month,
    int TotalWorkingDays,
    int PresentDays,
    int AbsentDays,
    int LeaveDays,
    int HolidayDays,
    int LateArrivals,
    int EarlyDepartures,
    int TotalWorkedMinutes,
    int TotalOvertimeMinutes);

// ---- Leave (§5) ----

public sealed record GetLeaveTypesQuery;

public sealed record MobileLeaveTypeDto(
    string Id,
    string Name,
    string Code,
    bool RequiresAttachment,
    int? MaxConsecutiveDays,
    string? ColorHex,
    bool IsActive);

public sealed record GetLeaveBalancesQuery(int? Year);

public sealed record MobileLeaveBalanceDto(
    string LeaveTypeId,
    string LeaveTypeName,
    int Year,
    string Code,
    decimal EntitledDays,
    decimal UsedDays,
    decimal PendingDays,
    decimal RemainingDays,
    string? ColorHex);

/// <summary>A file sent with a leave request: only its name and size are used (the HRMS keeps the document name, not the file).</summary>
public sealed record LeaveAttachmentInfo(string FileName, long SizeBytes);

/// <summary>
/// Applies for leave: the application is made and submitted in one step. <c>DayPortion</c> is FullDay, FirstHalf or SecondHalf.
/// <c>ContactDuringLeave</c> is accepted for the contract but not stored (no column).
/// </summary>
public sealed record ApplyLeaveCommand(
    string? LeaveTypeId,
    DateOnly? StartDate,
    DateOnly? EndDate,
    string? DayPortion,
    string? Reason,
    string? ContactDuringLeave,
    IReadOnlyList<LeaveAttachmentInfo> Attachments);

/// <summary><c>Status</c> is Pending, Approved, Rejected or Cancelled (or null for all).</summary>
public sealed record GetLeaveRequestsQuery(MobilePageRequest Page, string? Status);

public sealed record GetLeaveRequestQuery(string? Id);

public sealed record CancelLeaveRequestCommand(string? Id);

public sealed record MobileLeaveAttachmentDto(string Id, string FileName, string? ContentType, long SizeBytes, string? DownloadUrl);

/// <summary>
/// A leave request. <c>Status</c>: Pending (submitted), Approved, Rejected or Cancelled. <c>DayPortion</c> is FullDay or HalfDay
/// (the HRMS does not record which half). <c>ApproverName</c> is whoever decided or cancelled it. <c>UnpaidDays</c> are the days the
/// sandwich rule found, once approved.
/// </summary>
public sealed record MobileLeaveRequestDto(
    string Id,
    string ApplicationNo,
    string LeaveTypeId,
    string LeaveTypeName,
    string? ColorHex,
    DateOnly StartDate,
    DateOnly EndDate,
    string DayPortion,
    decimal TotalDays,
    string Reason,
    string Status,
    DateTime AppliedAt,
    DateTime? DecidedAt,
    string? ApproverName,
    string? DecisionRemark,
    IReadOnlyList<MobileLeaveAttachmentDto> Attachments,
    IReadOnlyList<MobileUnpaidDayDto> UnpaidDays);

/// <summary>
/// A day of approved leave on both sides of a holiday or weekend. <c>Outcome</c> is Unpaid (payroll deducts it), Waived (an approver
/// kept it paid, with the reason) or MonthClosed (paid, because the payroll of its month was finished).
/// </summary>
public sealed record MobileUnpaidDayDto(DateOnly Date, string Outcome, string? Reason);

/// <summary>A request that is not sent yet; the fields of <see cref="ApplyLeaveCommand"/>.</summary>
public sealed record GetUnpaidDaysPreviewQuery(string? LeaveTypeId, DateOnly? StartDate, DateOnly? EndDate, string? DayPortion);

/// <summary>A request that is not sent yet; the fields of <see cref="ApplyLeaveCommand"/>.</summary>
public sealed record GetLeaveDeadlineQuery(string? LeaveTypeId, DateOnly? StartDate, DateOnly? EndDate, string? DayPortion);

/// <summary>
/// Until when the request may be sent: a day and a time (<c>HH:mm</c>) of the workplace, not of the phone. Both are null when the
/// leave type has no cutoff.
/// </summary>
public sealed record MobileLeaveDeadlineDto(DateOnly? Date, string? Time, bool IsTooLate);

// ---- Payslips (§6) ----

public sealed record GetPayslipsQuery(MobilePageRequest Page, int? Year);

public sealed record GetPayslipQuery(string? Id);

public sealed record GetPayslipPdfQuery(string? Id);

public sealed record MobilePayslipSummaryDto(
    string Id,
    int Year,
    int Month,
    string PeriodLabel,
    DateOnly PayDate,
    decimal NetPay,
    string CurrencyCode,
    bool IsPdfAvailable);

/// <summary><c>Basis</c> says how the amount arose ("Monthly", "Prorated, 20 of 31 days", a rate and hours); empty when the payroll gave none.</summary>
public sealed record MobilePayslipLineDto(string Code, string Label, decimal Amount, string Basis = "");

/// <summary>
/// DEMONSTRATION figures, not statutory calculations. <c>LopDays</c> are the unpaid leave days. <c>PaidDays</c> of <c>PeriodDays</c>
/// are the days the basic was paid for, as it was prorated: the days employed of the month, or on a proration rule's fixed month
/// its paid days of the fixed days (employed 5 of 31 days, on 30 days: 4 of 30). Fewer paid days than <c>PeriodDays</c> is a part month.
/// </summary>
public sealed record MobilePayslipDetailDto(
    string Id,
    int Year,
    int Month,
    string PeriodLabel,
    DateOnly PayDate,
    string CurrencyCode,
    int PaidDays,
    decimal LopDays,
    decimal BasicSalary,
    decimal GrossEarnings,
    decimal TotalDeductions,
    decimal NetPay,
    IReadOnlyList<MobilePayslipLineDto> Earnings,
    IReadOnlyList<MobilePayslipLineDto> Deductions,
    bool IsPdfAvailable,
    int PeriodDays = 0,
    int OvertimeMinutes = 0,
    string PaymentMethod = "Bank",
    string? BankName = null,
    string? AccountMasked = null,
    string? PositionTitle = null,
    string? DepartmentName = null,
    string? PayslipNumber = null,
    string? CompanyName = null,
    string? SalaryStructureName = null);

/// <summary>A rendered payslip document.</summary>
public sealed record PayslipDocument(string FileName, byte[] Content);

// ---- Fines (§14) ----

public sealed record GetMyFinesQuery(MobilePageRequest Page);

public sealed record GetMyFineTotalsQuery;

public sealed record MobileFineTotalsDto(decimal Pending, decimal ToDeduct, decimal Deducted, string CurrencyCode);

// ---- Profile (§7) ----

public sealed record GetMyProfileQuery;

/// <summary>The caller's own photo under its storage key (32 lower-case hex characters, from <c>profilePhotoUrl</c>).</summary>
public sealed record GetMyPhotoQuery(string? Key);

public sealed record MobileEmergencyContactDto(
    string Name,
    string? Relationship,
    string MobileNumber,
    string? AlternateNumber,
    string? Address);

/// <summary>
/// The caller's own employee record. <c>UserId</c> is the sec.AppUser id, <c>EmployeeId</c> the employee code. <c>Address</c> is the
/// postal address on one line. <c>BloodGroup</c> is not kept by the HRMS (always null).
/// </summary>
public sealed record MobileProfileDto(
    string UserId,
    string EmployeeId,
    string FullName,
    string Email,
    string? MobileNumber,
    string? ProfilePhotoUrl,
    DateOnly? DateOfBirth,
    string? Gender,
    string? NationalId,
    string? MaritalStatus,
    string? BloodGroup,
    string? Address,
    string? Department,
    string? Designation,
    string? EmploymentType,
    string? ReportingManagerName,
    string? WorkLocation,
    DateOnly? DateOfJoining,
    DateOnly? ConfirmationDate,
    MobileEmergencyContactDto? EmergencyContact);

/// <summary>The self-editable contact details. A null <c>Address</c> keeps the stored one.</summary>
public sealed record UpdateMyContactCommand(string? MobileNumber, string? Address);

/// <summary>
/// The emergency contact. The HRMS keeps its name, relationship and phone; <c>AlternateNumber</c> and <c>Address</c> are accepted
/// for the contract but not stored. An unknown relationship is kept as Other.
/// </summary>
public sealed record UpdateMyEmergencyContactCommand(
    string? Name,
    string? Relationship,
    string? MobileNumber,
    string? AlternateNumber,
    string? Address);

// ---- Notifications (§8) ----

public sealed record GetNotificationsQuery(MobilePageRequest Page, bool OnlyUnread);

public sealed record GetUnreadNotificationCountQuery;

public sealed record MarkNotificationReadCommand(string? Id);

public sealed record MarkAllNotificationsReadCommand;

/// <summary>
/// <c>Type</c> is Announcement (a broadcast), LeaveApproval, LeaveRejection, Attendance, Payslip or General. <c>DeepLink</c> is an
/// <c>hrapp://</c> link when the notification points at something the app can open, otherwise null.
/// </summary>
public sealed record MobileNotificationDto(
    string Id,
    string Title,
    string Body,
    string Type,
    bool IsRead,
    DateTime CreatedAt,
    DateTime? ReadAt,
    string? DeepLink,
    string? ImageUrl);

public sealed record UnreadCountDto(int Count);

// ---- Dashboard (§3) ----

public sealed record GetDashboardSummaryQuery;

public sealed record MobileEmployeeHeadlineDto(
    string EmployeeId,
    string FullName,
    string? Department,
    string? Designation,
    string? ProfilePhotoUrl);

public sealed record MobileDashboardDto(
    MobileEmployeeHeadlineDto Profile,
    MobileAttendanceRecordDto? TodayAttendance,
    IReadOnlyList<MobileLeaveBalanceDto> LeaveBalances,
    IReadOnlyList<MobileNotificationDto> RecentNotifications,
    int UnreadNotificationCount);
