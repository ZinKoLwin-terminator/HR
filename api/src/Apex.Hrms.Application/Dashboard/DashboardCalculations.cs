using System.Globalization;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Dashboard;

/// <summary>
/// The dashboard figures, worked out from plain rows so each one can be checked from known fixed data. Ported from the
/// frontend's dashboard mock service: the rules, the windows and the wording are the same. Everything takes the
/// business-time-zone "today" as a parameter.
/// </summary>
public static class DashboardCalculations
{
    public const int PendingLeaveLimit = 5;
    public const int UpcomingWindowDays = 30;
    public const int UpcomingEventLimit = 10;
    public const int GrowthMonths = 12;
    public const int RecentActivityLimit = 6;
    public const int TopOpeningLimit = 3;
    public const int InterviewLimit = 5;

    /// <summary>The attendance trend shows the last 14 days anyone was scheduled, looked for in the last 28 calendar days.</summary>
    public const int AttendanceTrendDays = 14;
    public const int AttendanceTrendLookbackDays = 28;

    private static readonly string[] FunnelStages = ["Applied", "Screening", "Interview", "Selected"];

    /// <summary>
    /// Headcount counts current employees (Active, Probation, On Leave, Suspended). "New this month" is the joiners of the
    /// last 30 days (as the mock does), exits are this calendar month so far.
    /// </summary>
    public static HeadcountSummaryDto Headcount(IReadOnlyList<EmployeeFigureRow> employees, int onLeaveToday, DateOnly today)
    {
        var current = employees.Where(e => e.IsCurrent).ToList();
        var monthStart = StartOfMonth(today);
        var recentJoinFrom = today.AddDays(-30);
        return new HeadcountSummaryDto(
            current.Count,
            current.Count(e => e.Status == EmploymentStatus.Active),
            current.Count(e => e.Status == EmploymentStatus.Probation),
            employees.Count(e => e.JoiningDate >= recentJoinFrom && e.JoiningDate <= today),
            onLeaveToday,
            employees.Count(e => e.ExitDate is { } exit && exit >= monthStart && exit <= today));
    }

    /// <summary>Current employees per department, largest first (ties keep the department order of first appearance).</summary>
    public static IReadOnlyList<CountByLabelDto> DepartmentDistribution(
        IReadOnlyList<EmployeeFigureRow> employees,
        IReadOnlyDictionary<int, string> departmentNames) =>
        [.. employees
            .Where(e => e.IsCurrent)
            .GroupBy(e => e.DepartmentId)
            .Select(group => new CountByLabelDto(
                departmentNames.GetValueOrDefault(group.Key) ?? $"Department #{group.Key}",
                group.Count()))
            .OrderByDescending(item => item.Count)];

    /// <summary>The last 12 months up to this one: headcount at month end, joiners and exits in the month.</summary>
    public static IReadOnlyList<HeadcountGrowthPointDto> HeadcountGrowth(IReadOnlyList<EmployeeFigureRow> employees, DateOnly today)
    {
        var points = new List<HeadcountGrowthPointDto>();
        for (var offset = -(GrowthMonths - 1); offset <= 0; offset++)
        {
            var from = StartOfMonth(today).AddMonths(offset);
            var to = from.AddMonths(1).AddDays(-1);
            points.Add(new HeadcountGrowthPointDto(
                from.ToString("yyyy-MM", CultureInfo.InvariantCulture),
                employees.Count(e => e.JoiningDate <= to && (e.ExitDate is null || e.ExitDate > to)),
                employees.Count(e => e.JoiningDate >= from && e.JoiningDate <= to),
                employees.Count(e => e.ExitDate is { } exit && exit >= from && exit <= to)));
        }

        return points;
    }

    /// <summary>
    /// The submitted applications, earliest start first; the dashboard shows the first five and counts them all. Submitted
    /// leave always has its dates (only a draft may lack them). With <paramref name="employees"/> each item names the
    /// department and counts the other people of that department whose approved or submitted leave in
    /// <paramref name="otherLeave"/> shares at least one day with it.
    /// </summary>
    public static IReadOnlyList<PendingLeaveItemDto> PendingLeaves(
        IReadOnlyList<LeaveApplication> submitted,
        IReadOnlyDictionary<int, string> employeeNames,
        IReadOnlyDictionary<int, string> leaveTypeNames,
        IReadOnlyList<EmployeeFigureRow>? employees = null,
        IReadOnlyDictionary<int, string>? departmentNames = null,
        IReadOnlyList<LeaveApplication>? otherLeave = null)
    {
        var departmentOf = (employees ?? []).ToDictionary(e => e.Id, e => e.DepartmentId);
        var others = (otherLeave ?? [])
            .Where(l => l.StartDate is not null && l.EndDate is not null
                && l.Status is LeaveStatus.Approved or LeaveStatus.Submitted)
            .ToList();

        int OthersOff(LeaveApplication pending)
        {
            if (!departmentOf.TryGetValue(pending.EmployeeId, out var department))
            {
                return 0;
            }

            return others
                .Where(l => l.EmployeeId != pending.EmployeeId
                    && departmentOf.GetValueOrDefault(l.EmployeeId, -1) == department
                    && l.StartDate <= pending.EndDate
                    && l.EndDate >= pending.StartDate)
                .Select(l => l.EmployeeId)
                .Distinct()
                .Count();
        }

        string? DepartmentName(int employeeId) =>
            departmentOf.TryGetValue(employeeId, out var department)
                ? departmentNames?.GetValueOrDefault(department)
                : null;

        return [.. submitted
            .OrderBy(l => l.StartDate)
            .Select(l => new PendingLeaveItemDto(
                l.Id,
                employeeNames.GetValueOrDefault(l.EmployeeId) ?? $"Employee #{l.EmployeeId}",
                leaveTypeNames.GetValueOrDefault(l.LeaveTypeId) ?? "Leave",
                l.StartDate.GetValueOrDefault(),
                l.EndDate.GetValueOrDefault(),
                l.Days,
                l.AppliedOn,
                DepartmentName(l.EmployeeId),
                OthersOff(l)))];
    }

    /// <summary>
    /// Employees on probation whose probation ends by <paramref name="today"/> + 30 days (an overdue review is still due),
    /// earliest first.
    /// </summary>
    public static IReadOnlyList<PersonOnDateDto> ProbationReviews(IReadOnlyList<EmployeeFigureRow> employees, DateOnly today)
    {
        var until = today.AddDays(UpcomingWindowDays);
        return [.. employees
            .Where(e => e.Status == EmploymentStatus.Probation && e.ProbationEndDate is { } end && end <= until)
            .OrderBy(e => e.ProbationEndDate)
            .ThenBy(e => e.FullName, StringComparer.Ordinal)
            .Select(e => new PersonOnDateDto(e.Id, e.FullName, e.ProbationEndDate.GetValueOrDefault()))];
    }

    /// <summary>Current employees with no salary assignment in force on <paramref name="today"/>.</summary>
    public static int EmployeesWithoutSalary(IReadOnlyList<EmployeeFigureRow> employees, IReadOnlySet<int> employeesWithSalary) =>
        employees.Count(e => e.IsCurrent && !employeesWithSalary.Contains(e.Id));

    /// <summary>Fine counts: pending of any date; of the month [<paramref name="from"/>, <paramref name="until"/>) all but rejected, and the approved ones with their total.</summary>
    public static FineSummaryDto Fines(IEnumerable<Fine> fines, DateOnly from, DateOnly until)
    {
        var rows = fines.ToList();
        var month = rows.Where(f => f.Date >= from && f.Date < until && f.Status != FineStatus.Rejected).ToList();
        var approved = month.Where(f => f.Status == FineStatus.Approved).ToList();
        return new FineSummaryDto(
            rows.Count(f => f.Status == FineStatus.Pending),
            month.Count,
            approved.Count,
            approved.Sum(f => f.Amount));
    }

    public static RecruitmentSummaryDto Recruitment(RecruitmentRows rows)
    {
        int Stage(string name) => rows.StageCounts.GetValueOrDefault(name);
        return new RecruitmentSummaryDto(
            rows.OpenJobs,
            rows.OpenPositions,
            rows.StageCounts.Where(pair => pair.Key is not ("Rejected" or "Selected")).Sum(pair => pair.Value),
            rows.UpcomingInterviews,
            [.. FunnelStages.Select(stage => new CountByLabelDto(stage, Stage(stage)))],
            [.. (rows.TopOpenings ?? []).OrderByDescending(o => o.Applicants).Take(TopOpeningLimit)],
            [.. (rows.InterviewsThisWeek ?? []).OrderBy(i => i.Date).ThenBy(i => i.StartTime).Take(InterviewLimit)]);
    }

    /// <summary>
    /// The latest processed run (a draft has no figures yet) with the change of the net total against the one before it.
    /// <paramref name="runsNewestFirst"/> holds the non-draft runs, newest period first. Null when there is none.
    /// </summary>
    public static PayrollSummaryDto? Payroll(IReadOnlyList<PayrollRunRow> runsNewestFirst)
    {
        if (runsNewestFirst.Count == 0)
        {
            return null;
        }

        var latest = runsNewestFirst[0];
        var previous = runsNewestFirst.Count > 1 ? runsNewestFirst[1] : null;
        var change = previous is { TotalNet: not 0m }
            ? (latest.TotalNet - previous.TotalNet) / previous.TotalNet * 100m
            : 0m;
        return new PayrollSummaryDto(
            latest.PeriodName,
            latest.Status,
            latest.PayDate,
            latest.EmployeeCount,
            latest.TotalGross,
            latest.TotalDeductions,
            latest.TotalNet,
            Math.Round(change, 1, MidpointRounding.AwayFromZero),
            latest.ProcessedOn,
            latest.ProcessedBy);
    }

    /// <param name="absentNames">Who was absent that day (the overview's list), or null to leave the names out.</param>
    public static TodayAttendanceSummaryDto Attendance(AttendanceDaySummaryDto summary, IReadOnlyList<string>? absentNames = null) => new(
        summary.Date,
        summary.Scheduled,
        summary.Present,
        summary.Late,
        summary.Absent,
        summary.OnLeave,
        summary.HalfDay,
        summary.AttendanceRate,
        absentNames);

    /// <summary>
    /// The last <see cref="AttendanceTrendDays"/> days of the overview's calendar-day trend on which anyone was scheduled.
    /// Present counts half days too (the dashboard has no half-day series).
    /// </summary>
    public static IReadOnlyList<AttendanceTrendPointDto> AttendanceTrend(IReadOnlyList<AttendanceTrendDayDto> trend) =>
        [.. trend
            .Where(day => day.Scheduled > 0)
            .TakeLast(AttendanceTrendDays)
            .Select(day => new AttendanceTrendPointDto(day.Date, day.Present + day.HalfDay, day.Late, day.Absent, day.OnLeave))];

    /// <summary>
    /// The next 30 days: holidays, birthdays, work anniversaries (a year or more), probation reviews of employees on
    /// probation, and approved leave that starts after today. Birthdays (personal data) only with <paramref name="includeBirthdays"/>. Earliest first, ten at most.
    /// </summary>
    public static IReadOnlyList<UpcomingEventDto> UpcomingEvents(
        DateOnly today,
        IReadOnlyList<EmployeeFigureRow> employees,
        IReadOnlyList<Holiday> holidays,
        IReadOnlyList<LeaveApplication> approvedLeave,
        IReadOnlyDictionary<int, string> employeeNames,
        IReadOnlyDictionary<int, string> leaveTypeNames,
        bool includeBirthdays)
    {
        var until = today.AddDays(UpcomingWindowDays);
        bool InWindow(DateOnly date) => date >= today && date <= until;
        var events = new List<UpcomingEventDto>();

        foreach (var holiday in holidays)
        {
            if (InWindow(holiday.Date))
            {
                events.Add(new UpcomingEventDto(holiday.Date, holiday.Name, $"{holiday.Type} holiday", "Holiday"));
            }
        }

        foreach (var employee in employees.Where(e => e.IsCurrent))
        {
            var birthday = NextOccurrence(employee.DateOfBirth, today);
            if (includeBirthdays && InWindow(birthday))
            {
                events.Add(new UpcomingEventDto(birthday, employee.FullName, "Birthday", "Birthday"));
            }

            var anniversary = NextOccurrence(employee.JoiningDate, today);
            var years = anniversary.Year - employee.JoiningDate.Year;
            if (years >= 1 && InWindow(anniversary))
            {
                events.Add(new UpcomingEventDto(
                    anniversary,
                    employee.FullName,
                    $"{years.ToString(CultureInfo.InvariantCulture)} year{(years > 1 ? "s" : string.Empty)} with the company",
                    "Work Anniversary"));
            }

            if (employee.Status == EmploymentStatus.Probation && employee.ProbationEndDate is { } probationEnd && InWindow(probationEnd))
            {
                events.Add(new UpcomingEventDto(probationEnd, employee.FullName, "Probation review due", "Probation"));
            }
        }

        foreach (var leave in approvedLeave)
        {
            if (leave.Status == LeaveStatus.Approved && leave.StartDate is { } start && start > today && InWindow(start))
            {
                var name = employeeNames.GetValueOrDefault(leave.EmployeeId) ?? $"Employee #{leave.EmployeeId}";
                var type = leaveTypeNames.GetValueOrDefault(leave.LeaveTypeId) ?? "Leave";
                events.Add(new UpcomingEventDto(
                    start,
                    name,
                    $"{type} · {leave.Days.ToString("0.#", CultureInfo.InvariantCulture)} day(s)",
                    "Leave"));
            }
        }

        // OrderBy is stable, so events of one day keep the order they were added in (holidays first).
        return [.. events.OrderBy(e => e.Date).Take(UpcomingEventLimit)];
    }

    /// <summary>The next time a recurring month and day falls on or after today (this year or next). 29 February becomes 28 February in a common year.</summary>
    public static DateOnly NextOccurrence(DateOnly date, DateOnly today)
    {
        var thisYear = InYear(date, today.Year);
        return thisYear >= today ? thisYear : InYear(date, today.Year + 1);
    }

    public static DateOnly StartOfMonth(DateOnly date) => new(date.Year, date.Month, 1);

    private static DateOnly InYear(DateOnly date, int year) =>
        new(year, date.Month, Math.Min(date.Day, DateTime.DaysInMonth(year, date.Month)));
}
