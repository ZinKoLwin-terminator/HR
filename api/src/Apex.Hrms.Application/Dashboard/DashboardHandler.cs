using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Dashboard;

/// <summary>
/// Read port for the dashboard figures that need slim rows or tables with no module of their own yet (recruitment and
/// payroll). Read-only: the dashboard changes nothing.
/// </summary>
public interface IDashboardSource
{
    /// <summary>Every employee in the caller's scope, reduced to the columns the figures use.</summary>
    Task<IReadOnlyList<EmployeeFigureRow>> EmployeesAsync(Expression<Func<Employee, bool>> scope, CancellationToken cancellationToken);

    /// <summary>Open openings and their vacancies, applications by stage, and the interviews still scheduled from <paramref name="today"/> on.</summary>
    Task<RecruitmentRows> RecruitmentAsync(DateOnly today, CancellationToken cancellationToken);

    /// <summary>The newest <paramref name="count"/> runs that have been processed (not drafts), newest period first.</summary>
    Task<IReadOnlyList<PayrollRunRow>> ProcessedPayrollRunsAsync(int count, CancellationToken cancellationToken);
}

public interface IDashboardHandler
{
    Task<Result<DashboardSummaryDto>> HandleAsync(CancellationToken cancellationToken);
}

/// <summary>
/// GET /api/dashboard/summary. Employees and leave applications are read inside the caller's access scope; "today" is the
/// date in the business time zone (<see cref="IClock.Today"/>). The attendance figures come from the attendance overview
/// (the same rules as the attendance screen); when today is a day off the figures are those of the latest working day.
/// Company-wide parts need their own permission: payroll:View (payroll summary, else null), recruitment:View (recruitment
/// figures, else null), activity:View (recent activity, else empty) and employees:ViewSensitive (birthdays, else left out).
/// The "needs attention" counts follow the approver's permissions: attendance:Approve (pending overtime and adjustments in
/// the caller's scope, not their own) and payroll:Approve (employees with no salary in force).
/// </summary>
internal sealed class DashboardHandler(
    IDashboardSource source,
    IAttendanceOverviewHandler attendance,
    IActivityLogStore activity,
    IRepository<Department> departments,
    IRepository<Holiday> holidays,
    IRepository<LeaveApplication> leave,
    IRepository<LeaveType> leaveTypes,
    IRepository<OvertimeRecord> overtime,
    IRepository<AttendanceAdjustment> adjustments,
    IRepository<SalaryAssignment> salaryAssignments,
    IRepository<Fine> fines,
    IAccessScope<Employee> employeeScope,
    IAccessScope<LeaveApplication> leaveScope,
    IAccessScope<OvertimeRecord> overtimeScope,
    IAccessScope<AttendanceAdjustment> adjustmentScope,
    ICurrentUser user,
    ICallerPermissions permissions,
    IClock clock) : IDashboardHandler
{
    public async Task<Result<DashboardSummaryDto>> HandleAsync(CancellationToken cancellationToken)
    {
        var today = clock.Today;
        var until = today.AddDays(DashboardCalculations.UpcomingWindowDays);

        var overview = await attendance.HandleAsync(today, null, DashboardCalculations.AttendanceTrendLookbackDays, cancellationToken);
        if (overview.IsFailure)
        {
            return Result.Failure<DashboardSummaryDto>(overview.Error);
        }

        var summary = overview.Value.Summary;
        var absent = overview.Value.Absent;
        var workingDays = overview.Value.Trend.Where(day => day.Scheduled > 0).ToList();
        if (summary.Scheduled == 0 && workingDays.Count > 0)
        {
            // A day off: show the latest working day, like the mock does.
            var latest = workingDays[^1].Date;
            var fallback = await attendance.HandleAsync(latest, null, cancellationToken);
            if (fallback.IsFailure)
            {
                return Result.Failure<DashboardSummaryDto>(fallback.Error);
            }

            summary = fallback.Value.Summary;
            absent = fallback.Value.Absent;
        }

        var employees = await source.EmployeesAsync(employeeScope.PredicateFor(user), cancellationToken);
        var employeeNames = employees.ToDictionary(e => e.Id, e => e.FullName);
        var departmentRows = await departments.ListAsync(Predicates.Always<Department>(), cancellationToken);
        var departmentNames = departmentRows.ToDictionary(d => d.Id, d => d.Name);
        var leaveTypeNames = (await leaveTypes.ListAsync(Predicates.Always<LeaveType>(), cancellationToken))
            .ToDictionary(t => t.Id, t => t.Name);

        var leaveRows = await leave.ListAsync(
            leaveScope.PredicateFor(user).And(application =>
                application.Status == LeaveStatus.Submitted
                || (application.Status == LeaveStatus.Approved && application.StartDate > today && application.StartDate <= until)),
            cancellationToken);
        var submitted = leaveRows.Where(application => application.Status == LeaveStatus.Submitted).ToList();
        var approved = leaveRows.Where(application => application.Status == LeaveStatus.Approved).ToList();
        var overlapping = await OverlappingLeaveAsync(submitted, cancellationToken);

        var holidayRows = await holidays.ListAsync(holiday => holiday.Date >= today && holiday.Date <= until, cancellationToken);
        // Company-wide figures go only to callers who hold the module's own View permission: the dashboard:View route
        // (every role) must not reveal payroll totals, hiring figures, the activity log or birthdays.
        var recruitment = permissions.Has("recruitment", "View")
            ? DashboardCalculations.Recruitment(await source.RecruitmentAsync(today, cancellationToken))
            : null;
        var payroll = permissions.Has("payroll", "View")
            ? DashboardCalculations.Payroll(await source.ProcessedPayrollRunsAsync(2, cancellationToken))
            : null;
        IReadOnlyList<ActivityEntryDto> recentActivities = permissions.Has("activity", "View")
            ? [.. (await activity.RecentAsync(DashboardCalculations.RecentActivityLimit, cancellationToken)).Select(ActivityEntryDto.From)]
            : [];
        var showBirthdays = permissions.Has("employees", "ViewSensitive");
        var attention = await AttentionAsync(employees, today, cancellationToken);
        var fineSummary = permissions.Has("fines", "View") ? await FinesAsync(today, cancellationToken) : null;

        return Result.Success(new DashboardSummaryDto(
            clock.UtcNow,
            DashboardCalculations.Headcount(employees, summary.OnLeave, today),
            DashboardCalculations.Attendance(summary, [.. absent.Select(person => person.Name)]),
            submitted.Count,
            [.. DashboardCalculations.PendingLeaves(submitted, employeeNames, leaveTypeNames, employees, departmentNames, overlapping)
                .Take(DashboardCalculations.PendingLeaveLimit)],
            payroll,
            recruitment,
            DashboardCalculations.DepartmentDistribution(employees, departmentNames),
            DashboardCalculations.AttendanceTrend(overview.Value.Trend),
            DashboardCalculations.HeadcountGrowth(employees, today),
            recentActivities,
            DashboardCalculations.UpcomingEvents(today, employees, holidayRows, approved, employeeNames, leaveTypeNames, showBirthdays),
            attention,
            departmentRows.Count(d => d.IsActive),
            fineSummary));
    }

    private async Task<FineSummaryDto> FinesAsync(DateOnly today, CancellationToken cancellationToken)
    {
        var monthStart = new DateOnly(today.Year, today.Month, 1);
        var nextMonth = monthStart.AddMonths(1);
        var rows = await fines.ListAsync(
            fine => fine.Status == FineStatus.Pending || (fine.Date >= monthStart && fine.Date < nextMonth),
            cancellationToken);
        return DashboardCalculations.Fines(rows, monthStart, nextMonth);
    }

    /// <summary>Approved and submitted leave in the caller's scope that shares a day with any submitted application.</summary>
    private async Task<IReadOnlyList<LeaveApplication>> OverlappingLeaveAsync(
        IReadOnlyList<LeaveApplication> submitted,
        CancellationToken cancellationToken)
    {
        var dated = submitted.Where(l => l.StartDate is not null && l.EndDate is not null).ToList();
        if (dated.Count == 0)
        {
            return [];
        }

        DateOnly? from = dated.Min(l => l.StartDate);
        DateOnly? to = dated.Max(l => l.EndDate);
        return await leave.ListAsync(
            leaveScope.PredicateFor(user).And(application =>
                (application.Status == LeaveStatus.Approved || application.Status == LeaveStatus.Submitted)
                && application.StartDate <= to
                && application.EndDate >= from),
            cancellationToken);
    }

    private async Task<AttentionSummaryDto> AttentionAsync(
        IReadOnlyList<EmployeeFigureRow> employees,
        DateOnly today,
        CancellationToken cancellationToken)
    {
        int? pendingOvertime = null;
        DateOnly? oldestOvertime = null;
        int? pendingAdjustments = null;
        DateOnly? oldestAdjustment = null;
        int? withoutSalary = null;
        var own = user.EmployeeId ?? -1;

        if (permissions.Has("attendance", "Approve"))
        {
            // An approver cannot decide their own request, so their own requests are not "for them to act on".
            var ot = await overtime.ListAsync(
                overtimeScope.PredicateFor(user).And(o => o.Status == ApprovalStatus.Pending && o.EmployeeId != own),
                cancellationToken);
            pendingOvertime = ot.Count;
            oldestOvertime = ot.Count > 0 ? ot.Min(o => o.RequestedOn) : null;

            var adj = await adjustments.ListAsync(
                adjustmentScope.PredicateFor(user).And(a => a.Status == ApprovalStatus.Pending && a.EmployeeId != own),
                cancellationToken);
            pendingAdjustments = adj.Count;
            oldestAdjustment = adj.Count > 0 ? adj.Min(a => a.Date) : null;
        }

        if (permissions.Has("payroll", "Approve"))
        {
            var inForce = await salaryAssignments.ListAsync(a => a.EffectiveFrom <= today, cancellationToken);
            withoutSalary = DashboardCalculations.EmployeesWithoutSalary(
                employees,
                inForce.Select(a => a.EmployeeId).ToHashSet());
        }

        return new AttentionSummaryDto(
            pendingOvertime,
            oldestOvertime,
            pendingAdjustments,
            oldestAdjustment,
            withoutSalary,
            DashboardCalculations.ProbationReviews(employees, today));
    }
}
