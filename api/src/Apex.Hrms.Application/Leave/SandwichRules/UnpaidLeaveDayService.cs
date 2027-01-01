using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.Runs;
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
    /// employee's leave is locked (see <see cref="Applications.LeaveLock"/>). With <paramref name="always"/> a rule that was switched
    /// off since counts too: its days are paid again.
    /// </summary>
    public async Task RefreshAsync(LeaveApplication application, CancellationToken cancellationToken, bool always = false)
    {
        if (application is not { StartDate: { } start, EndDate: { } end })
        {
            return;
        }

        var rule = await RuleOfAsync(application.EmployeeId, cancellationToken);
        var approved = application.Status == LeaveStatus.Approved;
        if (!always && !IsOn(rule) && (approved || application.UnpaidDays.Count == 0))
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
        if (!IsOn(rule))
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

    /// <summary>
    /// What a payroll run has to say about the sandwich rule, by employee. The stored days are never changed here. In the month of the
    /// run: days it deducts or pays although the rule decides differently now (a holiday, the attendance, the rule or a leave changed).
    /// In the month before, when its payroll is finished: days that could not follow the rule any more, to be settled by hand.
    /// </summary>
    public async Task<ILookup<int, string>> PayrollWarningsAsync(
        IReadOnlyCollection<Employee> staff,
        DateOnly start,
        DateOnly end,
        CancellationToken cancellationToken)
    {
        var checkedFrom = start.AddMonths(-1);
        var from = checkedFrom.AddDays(-ReachDays);
        var to = end.AddDays(ReachDays);
        var allRules = await rules.ListAsync(Predicates.Always<SandwichLeaveRule>(), cancellationToken);
        var covered = allRules.Any(IsOn) ? await CoveredTypeIdsAsync(cancellationToken) : new HashSet<int>();
        var near = await applications.ListAsync(
            leave => leave.Status == LeaveStatus.Approved
                && leave.StartDate <= to
                && leave.EndDate >= from
                && (covered.Contains(leave.LeaveTypeId) || leave.UnpaidDays.Any()),
            cancellationToken);
        if (near.Count == 0)
        {
            return Enumerable.Empty<(int, string)>().ToLookup(entry => entry.Item1, entry => entry.Item2);
        }

        from = near.Min(leave => leave.StartDate!.Value);
        to = near.Max(leave => leave.EndDate!.Value);
        var allHolidays = await holidays.ListAsync(holiday => holiday.Date >= from && holiday.Date <= to, cancellationToken);
        var people = near.Select(leave => leave.EmployeeId).Distinct().ToArray();
        var worked = (await attendance.ListAsync(
                record => people.Contains(record.EmployeeId) && record.CheckIn != null && record.Date >= from && record.Date <= to,
                cancellationToken))
            .ToLookup(record => record.EmployeeId, record => record.Date);
        var isClosed = await ClosedMonthsAsync(checkedFrom, end, cancellationToken);
        var leavesOf = near.ToLookup(leave => leave.EmployeeId);

        var warnings = new List<(int EmployeeId, string Message)>();
        foreach (var employee in staff.Where(employee => leavesOf.Contains(employee.Id)))
        {
            var found = SandwichLeave.UnpaidDays(
                    SandwichLeaveRule.For(allRules, employee.CompanyId),
                    Surroundings.Spans(leavesOf[employee.Id].Where(leave => covered.Contains(leave.LeaveTypeId))),
                    week.WeekendDays,
                    allHolidays.Where(holiday => holiday.AppliesToCompany(employee.CompanyId)).Select(holiday => holiday.Date).ToHashSet(),
                    worked[employee.Id].ToHashSet())
                .Select(day => day.Date)
                .ToHashSet();
            var stored = leavesOf[employee.Id].SelectMany(leave => leave.UnpaidDays).ToDictionary(day => day.Date, day => day.Outcome);

            void Warn(DateOnly first, DateOnly last, Func<DateOnly, bool> wanted, Func<string, string> message)
            {
                var dates = found.Union(stored.Keys).Where(date => date >= first && date <= last && wanted(date)).Order().ToList();
                if (dates.Count > 0)
                {
                    warnings.Add((employee.Id, $"{employee.EmployeeCode}: {message($"leave on {PayrollProcessor.NamedDates(dates)}")}"));
                }
            }

            bool Deducted(DateOnly date) => stored.TryGetValue(date, out var outcome) && outcome == LeaveUnpaidOutcome.Unpaid;
            bool KeptPaid(DateOnly date) => stored.TryGetValue(date, out var outcome) && outcome == LeaveUnpaidOutcome.Waived;

            Warn(
                start,
                end,
                date => Deducted(date) && !found.Contains(date),
                days => $"{days} is deducted as unpaid, but the sandwich rule no longer finds it. Work the unpaid days of the leave out again before approving.");
            Warn(
                start,
                end,
                date => !Deducted(date) && !KeptPaid(date) && found.Contains(date),
                days => $"{days} is paid, but the sandwich rule finds it unpaid now. Work the unpaid days of the leave out again before approving.");
            Warn(
                checkedFrom,
                start.AddDays(-1),
                date => isClosed(date) && Deducted(date) && !found.Contains(date),
                days => $"{days} was deducted in a finished payroll, but the sandwich rule no longer finds it. Pay it back with a pay item if needed.");
            Warn(
                checkedFrom,
                start.AddDays(-1),
                date => isClosed(date) && !Deducted(date) && !KeptPaid(date) && found.Contains(date),
                days => $"{days} stayed paid, because its payroll was finished when the sandwich rule found it. Deduct it with a pay item if needed.");
        }

        return warnings.ToLookup(warning => warning.EmployeeId, warning => warning.Message);
    }

    private static bool IsOn(SandwichLeaveRule? rule) => rule is { HolidayEnabled: true } or { WeekendEnabled: true };

    private async Task<HashSet<int>> CoveredTypeIdsAsync(CancellationToken cancellationToken) =>
        (await types.ListAsync(type => type.SandwichRule, cancellationToken)).Select(type => type.Id).ToHashSet();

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
        var coveredTypeIds = await CoveredTypeIdsAsync(cancellationToken);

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
