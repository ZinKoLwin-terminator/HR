using Apex.Hrms.Application.Activity;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Dashboard;

// Mirror dashboard.models.ts field for field. Dates are yyyy-MM-dd, money is decimal.

public sealed record HeadcountSummaryDto(int Total, int Active, int Probation, int NewThisMonth, int OnLeaveToday, int ExitsThisMonth);

/// <param name="Date">The day the figures are for: today, or the latest working day when today is a day off.</param>
/// <param name="AttendanceRate">Percent of the scheduled employees who checked in (present + late + half day), one decimal.</param>
/// <param name="AbsentNames">Who was absent without leave that day, by name, at most 8 (the attendance overview's list).</param>
public sealed record TodayAttendanceSummaryDto(
    DateOnly Date,
    int Scheduled,
    int Present,
    int Late,
    int Absent,
    int OnLeave,
    int HalfDay,
    decimal AttendanceRate,
    IReadOnlyList<string>? AbsentNames = null);

/// <param name="NetChangePercent">Percent change of the net payroll against the previous processed period, one decimal.</param>
/// <param name="ProcessedOn">When the run was processed (null only for old rows).</param>
/// <param name="ProcessedBy">Who processed it; that person cannot approve it.</param>
public sealed record PayrollSummaryDto(
    string PeriodName,
    string Status,
    DateOnly PayDate,
    int EmployeeCount,
    decimal TotalGross,
    decimal TotalDeductions,
    decimal TotalNet,
    decimal NetChangePercent,
    DateOnly? ProcessedOn = null,
    string? ProcessedBy = null);

public sealed record CountByLabelDto(string Label, int Count);

public sealed record AttendanceTrendPointDto(DateOnly Date, int Present, int Late, int Absent, int OnLeave);

/// <param name="Month">yyyy-MM.</param>
public sealed record HeadcountGrowthPointDto(string Month, int Headcount, int Joiners, int Exits);

/// <param name="Type">Holiday, Birthday (only for callers with employees:ViewSensitive), Work Anniversary, Leave or Probation.</param>
public sealed record UpcomingEventDto(DateOnly Date, string Title, string Subtitle, string Type);

/// <param name="Department">The employee's department, null when unknown.</param>
/// <param name="OthersOffInDepartment">Other people of the same department on approved or submitted leave on any of these days.</param>
public sealed record PendingLeaveItemDto(
    int Id,
    string EmployeeName,
    string LeaveTypeName,
    DateOnly StartDate,
    DateOnly EndDate,
    decimal Days,
    DateOnly AppliedOn,
    string? Department = null,
    int OthersOffInDepartment = 0);

/// <param name="Applicants">Applications still in progress (not rejected, not selected).</param>
public sealed record OpenPositionDto(int Id, string Title, string Department, int Applicants);

/// <param name="StartTime">"HH:mm".</param>
public sealed record InterviewSlotDto(int Id, string CandidateName, string JobTitle, DateOnly Date, TimeOnly StartTime);

/// <param name="Funnel">Applications per pipeline stage: Applied, Screening, Interview, Selected.</param>
/// <param name="TopOpenings">Open openings with the most applicants in progress, at most 3.</param>
/// <param name="InterviewsThisWeek">Scheduled interviews from today to Sunday of this week, earliest first, at most 5.</param>
public sealed record RecruitmentSummaryDto(
    int OpenJobs,
    int OpenPositions,
    int ActiveCandidates,
    int UpcomingInterviews,
    IReadOnlyList<CountByLabelDto> Funnel,
    IReadOnlyList<OpenPositionDto>? TopOpenings = null,
    IReadOnlyList<InterviewSlotDto>? InterviewsThisWeek = null);

public sealed record PersonOnDateDto(int EmployeeId, string Name, DateOnly Date);

/// <summary>
/// The work waiting for the caller, for the dashboard's "Needs your attention" list. A count is null when the caller
/// may not act on it (attendance:Approve for overtime and adjustments, payroll:Approve for missing salaries).
/// </summary>
/// <param name="OldestOvertimeRequestedOn">When the longest-waiting overtime request was made.</param>
/// <param name="OldestAdjustmentDate">The attendance day of the longest-waiting adjustment request.</param>
/// <param name="EmployeesWithoutSalary">Current employees with no salary assignment in force today (left out of payroll).</param>
/// <param name="ProbationReviews">Employees on probation whose probation ends within 30 days (or has already ended), earliest first.</param>
public sealed record AttentionSummaryDto(
    int? PendingOvertime,
    DateOnly? OldestOvertimeRequestedOn,
    int? PendingAdjustments,
    DateOnly? OldestAdjustmentDate,
    int? EmployeesWithoutSalary,
    IReadOnlyList<PersonOnDateDto> ProbationReviews);

/// <summary>Fines for the Fines overview (fines:View). "This month" is the calendar month of today, by the fine's date.</summary>
/// <param name="Pending">Fines waiting for a decision, of any date.</param>
/// <param name="ThisMonth">Fines dated this month, rejected ones left out.</param>
/// <param name="ApprovedThisMonth">Fines dated this month that are approved.</param>
/// <param name="ApprovedAmountThisMonth">The total of those approved fines.</param>
public sealed record FineSummaryDto(int Pending, int ThisMonth, int ApprovedThisMonth, decimal ApprovedAmountThisMonth);

/// <param name="Departments">Active departments of every company (not only those with employees).</param>
/// <param name="Fines">Null when the caller lacks fines:View.</param>
public sealed record DashboardSummaryDto(
    DateTimeOffset GeneratedAt,
    HeadcountSummaryDto Headcount,
    TodayAttendanceSummaryDto AttendanceToday,
    int PendingLeaveApprovals,
    IReadOnlyList<PendingLeaveItemDto> PendingLeaves,
    PayrollSummaryDto? Payroll,
    RecruitmentSummaryDto? Recruitment,
    IReadOnlyList<CountByLabelDto> DepartmentDistribution,
    IReadOnlyList<AttendanceTrendPointDto> AttendanceTrend,
    IReadOnlyList<HeadcountGrowthPointDto> HeadcountGrowth,
    IReadOnlyList<ActivityEntryDto> RecentActivities,
    IReadOnlyList<UpcomingEventDto> UpcomingEvents,
    AttentionSummaryDto? Attention = null,
    int Departments = 0,
    FineSummaryDto? Fines = null);

// ---- What the source hands to the calculations: slim rows, never whole entities. ----

/// <summary>The few employee columns the dashboard needs. The birth date only decides the date of a birthday event.</summary>
public sealed record EmployeeFigureRow(
    int Id,
    int DepartmentId,
    EmploymentStatus Status,
    DateOnly JoiningDate,
    DateOnly? ExitDate,
    DateOnly DateOfBirth,
    DateOnly? ProbationEndDate,
    string FirstName,
    string LastName)
{
    /// <summary>Resigned and Terminated employees have left; everyone else is current.</summary>
    public bool IsCurrent => !Status.HasLeft();

    public string FullName => $"{FirstName} {LastName}".Trim();
}

/// <summary>Counts read from the recruitment tables (rec.JobOpening, rec.Application, rec.Interview).</summary>
/// <param name="StageCounts">Applications by stage name (Applied, Screening, Interview, Selected, Rejected).</param>
/// <param name="TopOpenings">Open openings with the most applicants in progress, most first.</param>
/// <param name="InterviewsThisWeek">Scheduled interviews of the rest of this week, earliest first.</param>
public sealed record RecruitmentRows(
    int OpenJobs,
    int OpenPositions,
    IReadOnlyDictionary<string, int> StageCounts,
    int UpcomingInterviews,
    IReadOnlyList<OpenPositionDto>? TopOpenings = null,
    IReadOnlyList<InterviewSlotDto>? InterviewsThisWeek = null);

/// <summary>A processed payroll run (pay.PayrollRun) as the dashboard reads it. The totals are demonstration figures.</summary>
public sealed record PayrollRunRow(
    string PeriodName,
    string Status,
    DateOnly PayDate,
    int EmployeeCount,
    decimal TotalGross,
    decimal TotalDeductions,
    decimal TotalNet,
    DateOnly? ProcessedOn = null,
    string? ProcessedBy = null);
