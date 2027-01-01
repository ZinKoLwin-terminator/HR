using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Leave.SandwichRules;

/// <summary>A day a request would make unpaid, and the application it belongs to (0 for a request that is not saved).</summary>
internal sealed record UnpaidDayForecast(int ApplicationId, string? ApplicationNo, DateOnly Date, bool MonthClosed);

/// <summary>
/// Applies the sandwich rule (<see cref="SandwichLeave"/>) to an employee's leave. The days are worked out and stored when leave is
/// approved or cancelled, for that leave and the leave in a row with it, so a second request can make a day of the first one
/// unpaid and cancelling it makes the day paid again. A day in a month whose payroll is finished never changes.
/// </summary>
internal sealed class UnpaidLeaveDayService(
    IRepository<SandwichLeaveRule> rules,
    IRepository<LeaveType> types,
    IRepository<LeaveApplication> applications,
    IRepository<Employee> employees,
    IRepository<Holiday> holidays,
    IRepository<AttendanceRecord> attendance,
    IRepository<PayrollRun> runs,
    IBusinessWeek week)
{
    /// <summary>How far around the leave other leave is read: enough for a row of <see cref="SandwichLeaveRule.MaxExemptFromDays"/> working days.</summary>
    private const int ReachDays = 120;

    /// <summary>
    /// Works the unpaid days out again after <paramref name="application"/> was approved or cancelled. Call it before saving, while the
    /// employee's leave is locked (see <see cref="Applications.LeaveLock"/>).
    /// </summary>
    public async Task RefreshAsync(LeaveApplication application, CancellationToken cancellationToken)
    {
        if (application is not { StartDate: { } start, EndDate: { } end })
        {
            return;
        }

        var rule = await RuleOfAsync(application.EmployeeId, cancellationToken);
        var ruleIsOn = rule is { HolidayEnabled: true } or { WeekendEnabled: true };
        var approved = application.Status == LeaveStatus.Approved;
        if (!ruleIsOn && (approved || application.UnpaidDays.Count == 0))
        {
            return;
        }

        var around = await LoadAsync(application.EmployeeId, start, end, application.Id, includeSubmitted: false, forChange: true, cancellationToken);
        var target = SpanOf(application, start, end);
        var connected = SandwichLeave.ConnectedTo(target, Surroundings.Spans(around.Leaves), week.WeekendDays, around.Holidays);
        var counted = Surroundings.Spans(around.Leaves.Where(around.IsCovered));
        if (approved && around.CoveredTypeIds.Contains(application.LeaveTypeId))
        {
            counted.Add(target);
        }

        var found = SandwichLeave.UnpaidDays(rule, counted, week.WeekendDays, around.Holidays, around.WorkedDays)
            .ToLookup(day => day.ApplicationId, day => day.Date);
        foreach (var leave in around.Leaves.Where(leave => connected.Contains(leave.Id)).Append(application))
        {
            if (leave.SetUnpaidDays([.. found[leave.Id]], around.IsClosed))
            {
                applications.MarkModified(leave);
            }
        }
    }

    /// <summary>
    /// The days that become unpaid because of a request, its own and those of leave next to it; nothing is stored. With
    /// <paramref name="includeSubmitted"/> the employee's undecided requests count as if they were approved.
    /// </summary>
    public async Task<IReadOnlyList<UnpaidDayForecast>> ForecastAsync(
        int employeeId,
        int leaveTypeId,
        SandwichLeaveSpan request,
        bool includeSubmitted,
        CancellationToken cancellationToken)
    {
        var rule = await RuleOfAsync(employeeId, cancellationToken);
        if (rule is not ({ HolidayEnabled: true } or { WeekendEnabled: true }))
        {
            return [];
        }

        var around = await LoadAsync(
            employeeId, request.StartDate, request.EndDate, request.ApplicationId, includeSubmitted, forChange: false, cancellationToken);
        if (!around.CoveredTypeIds.Contains(leaveTypeId))
        {
            return [];
        }

        var others = Surroundings.Spans(around.Leaves.Where(around.IsCovered));
        IReadOnlyList<SandwichDay> Found(IEnumerable<SandwichLeaveSpan> leaves) =>
            SandwichLeave.UnpaidDays(rule, leaves, week.WeekendDays, around.Holidays, around.WorkedDays);

        var numbers = around.Leaves.ToDictionary(leave => leave.Id, leave => leave.ApplicationNo);
        return
        [
            .. Found([.. others, request])
                .Except(Found(others))
                .Select(day => new UnpaidDayForecast(
                    day.ApplicationId, numbers.GetValueOrDefault(day.ApplicationId), day.Date, around.IsClosed(day.Date))),
        ];
    }

    /// <summary>
    /// Whether the payroll of the month of a day is finished: its run has left Draft, so its payslips no longer change.
    /// </summary>
    public async Task<Func<DateOnly, bool>> ClosedMonthsAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        var closed = (await runs.ListAsync(
                run => run.Status != PayrollRunStatus.Draft && run.StartDate <= to && run.EndDate >= from,
                cancellationToken))
            .Select(run => (run.StartDate, run.EndDate))
            .ToList();
        return date => closed.Exists(month => month.StartDate <= date && date <= month.EndDate);
    }

    private static SandwichLeaveSpan SpanOf(LeaveApplication leave, DateOnly start, DateOnly end) => new(leave.Id, start, end, leave.HalfDay);

    private async Task<SandwichLeaveRule?> RuleOfAsync(int employeeId, CancellationToken cancellationToken)
    {
        var all = await rules.ListAsync(Predicates.Always<SandwichLeaveRule>(), cancellationToken);
        return all.Count > 0 && await employees.FindAsync(employeeId, cancellationToken) is { } employee
            ? SandwichLeaveRule.For(all, employee.CompanyId)
            : null;
    }

    private async Task<Surroundings> LoadAsync(
        int employeeId,
        DateOnly start,
        DateOnly end,
        int exceptId,
        bool includeSubmitted,
        bool forChange,
        CancellationToken cancellationToken)
    {
        var from = start.AddDays(-ReachDays);
        var to = end.AddDays(ReachDays);
        System.Linq.Expressions.Expression<Func<LeaveApplication, bool>> near = leave =>
            leave.EmployeeId == employeeId
            && leave.Id != exceptId
            && (leave.Status == LeaveStatus.Approved || (includeSubmitted && leave.Status == LeaveStatus.Submitted))
            && leave.StartDate <= to
            && leave.EndDate >= from;
        var leaves = forChange
            ? await applications.ListForChangeAsync(near, cancellationToken)
            : await applications.ListAsync(near, cancellationToken);
        var coveredTypeIds = (await types.ListAsync(type => type.SandwichRule, cancellationToken)).Select(type => type.Id).ToHashSet();

        // Leave that reaches past the window is worked out over its whole length.
        from = leaves.Select(leave => leave.StartDate ?? from).Append(from).Min();
        to = leaves.Select(leave => leave.EndDate ?? to).Append(to).Max();
        var companyId = (await employees.FindAsync(employeeId, cancellationToken))?.CompanyId ?? 0;
        var daysOff = await holidays.ListAsync(
            Holiday.AppliesTo(companyId).And(holiday => holiday.Date >= from && holiday.Date <= to), cancellationToken);
        var worked = await attendance.ListAsync(
            record => record.EmployeeId == employeeId && record.CheckIn != null && record.Date >= from && record.Date <= to, cancellationToken);
        return new Surroundings(
            leaves,
            coveredTypeIds,
            daysOff.Select(holiday => holiday.Date).ToHashSet(),
            worked.Select(record => record.Date).ToHashSet(),
            await ClosedMonthsAsync(from, to, cancellationToken));
    }

    /// <summary>What the rule needs to know around a leave.</summary>
    private sealed record Surroundings(
        IReadOnlyList<LeaveApplication> Leaves,
        IReadOnlySet<int> CoveredTypeIds,
        IReadOnlySet<DateOnly> Holidays,
        IReadOnlySet<DateOnly> WorkedDays,
        Func<DateOnly, bool> IsClosed)
    {
        public bool IsCovered(LeaveApplication leave) => CoveredTypeIds.Contains(leave.LeaveTypeId);

        public static List<SandwichLeaveSpan> Spans(IEnumerable<LeaveApplication> leaves) =>
            [.. leaves.Select(leave => SpanOf(leave, leave.StartDate!.Value, leave.EndDate!.Value))];
    }
}
