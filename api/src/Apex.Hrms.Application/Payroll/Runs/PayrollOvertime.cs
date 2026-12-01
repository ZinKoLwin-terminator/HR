using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Payroll.Runs;

/// <summary>One approved entry of an employee, the policy of its date and whether its own period was processed before it was approved.</summary>
internal sealed record PayrollOvertimeEntry(OvertimeRecord Record, OvertimePolicy Policy, bool IsLate);

/// <summary>What a run pays and leaves out of one employee's overtime.</summary>
internal sealed record EmployeeOvertime(IReadOnlyList<PayrollOvertimeEntry> Entries, int OutsideEmployment, int NotPaidLate)
{
    public static readonly EmployeeOvertime None = new([], 0, 0);
}

/// <summary>
/// The overtime of a payroll run (docs/modules/overtime-policy.md, section 8), loaded once for everybody: the policies, the approved
/// entries of the period, the late approvals of earlier periods, what other payslips already handled, the shift timelines, the
/// holidays and, only when a policy needs them, the punches.
/// </summary>
internal sealed class PayrollOvertimeLoader(
    IRepository<OvertimePolicy> policies,
    IRepository<OvertimeRecord> overtime,
    IRepository<Employee> employees,
    IRepository<EmployeeShiftAssignment> assignments,
    IRepository<Shift> shifts,
    IRepository<Holiday> holidays,
    IRepository<AttendanceRecord> attendance,
    IReadModel read,
    IBusinessWeek week)
{
    /// <summary>How far back a late approval is still looked for.</summary>
    private const int LateMonths = 12;

    public async Task<Result<PayrollOvertime>> LoadAsync(PayrollRun run, IReadOnlyList<Employee> staff, CancellationToken cancellationToken)
    {
        var start = run.StartDate;
        var end = run.EndDate;
        var allPolicies = await policies.ListAsync(Predicates.Always<OvertimePolicy>(), cancellationToken);
        if (!allPolicies.Any(policy => policy.IsDefault))
        {
            return Result.Failure<PayrollOvertime>(AppError.Conflict(OvertimePolicyRules.NoPolicyForEveryone));
        }

        var inPeriod = await overtime.ListAsync(
            entry => entry.Status == ApprovalStatus.Approved && entry.Date >= start && entry.Date <= end,
            cancellationToken);
        var late = await LateAsync(start, cancellationToken);
        var candidates = inPeriod.Concat(late).ToList();
        var ids = candidates.Select(entry => entry.EmployeeId).Distinct().ToArray();

        var paidElsewhere = candidates.Count == 0 ? [] : await PaidElsewhereAsync(run.Id, candidates, ids, cancellationToken);
        var handled = paidElsewhere.Select(row => row.RecordId).ToHashSet();

        var people = staff.ToDictionary(employee => employee.Id);
        var missing = ids.Where(id => !people.ContainsKey(id)).ToArray();
        IReadOnlyList<Employee> others = missing.Length == 0
            ? []
            : await employees.ListAsync(employee => missing.Contains(employee.Id), cancellationToken);
        foreach (var other in others)
        {
            people[other.Id] = other;
        }

        // A late entry the run does not pay is mentioned by one run only: decided on or after the day the latest earlier run was processed.
        var mentionFrom = await read.FirstOrDefaultAsync(
            from other in read.Query<PayrollRun>()
            where other.StartDate < start && other.ProcessedOn != null
            orderby other.StartDate descending
            select other.ProcessedOn,
            cancellationToken);

        var byEmployee = new Dictionary<int, EmployeeOvertime>();
        foreach (var group in candidates.Where(entry => !handled.Contains(entry.Id)).GroupBy(entry => entry.EmployeeId))
        {
            if (!people.TryGetValue(group.Key, out var employee))
            {
                continue;
            }

            var selected = Select(run, employee, allPolicies, mentionFrom ?? DateOnly.MinValue, [.. group]);
            if (selected.IsFailure)
            {
                return Result.Failure<PayrollOvertime>(selected.Error);
            }

            byEmployee[group.Key] = selected.Value;
        }

        var paying = byEmployee.Where(pair => pair.Value.Entries.Count > 0).ToList();
        var payingIds = paying.Select(pair => pair.Key).ToArray();
        var dayAfter = end.AddDays(1);
        IReadOnlyList<EmployeeShiftAssignment> timelineRows = payingIds.Length == 0
            ? []
            : await assignments.ListAsync(row => row.EffectiveFrom <= dayAfter && payingIds.Contains(row.EmployeeId), cancellationToken);
        IReadOnlyList<Shift> allShifts = payingIds.Length == 0 ? [] : await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken);

        // The holidays of the period, of the months of the late entries and of the day after the last entry (it may run past midnight).
        var first = paying.SelectMany(pair => pair.Value.Entries).Select(entry => entry.Record.Date).Append(start).Min();
        var holidaysFrom = new DateOnly(first.Year, first.Month, 1);
        var allHolidays = await holidays.ListAsync(holiday => holiday.Date >= holidaysFrom && holiday.Date <= dayAfter, cancellationToken);

        return Result.Success(new PayrollOvertime(
            byEmployee,
            [.. others],
            timelineRows.ToLookup(row => row.EmployeeId),
            allShifts.ToDictionary(shift => shift.Id),
            allHolidays,
            await PunchesAsync(paying, cancellationToken),
            paidElsewhere.Where(row => row.Kind == OvertimeRowKind.Overtime).ToLookup(row => row.EmployeeId, row => new OvertimePaid(row.Date, row.Minutes)),
            week.WeekendDays));
    }

    /// <summary>
    /// Approved entries dated before the period (at most 12 months back) whose employee has a payslip in the Approved or Paid run of
    /// that date, approved after that payslip was made and on no payslip yet.
    /// </summary>
    private Task<List<OvertimeRecord>> LateAsync(DateOnly start, CancellationToken cancellationToken)
    {
        var oldest = start.AddMonths(-LateMonths);
        var handled = read.Query<PayslipOvertime>();
        return read.ToListAsync(
            from entry in read.Query<OvertimeRecord>()
            join payslip in read.Query<Payslip>() on entry.EmployeeId equals payslip.EmployeeId
            join run in read.Query<PayrollRun>() on payslip.PayrollRunId equals run.Id
            where entry.Status == ApprovalStatus.Approved
                && entry.Date >= oldest
                && entry.Date < start
                && (run.Status == PayrollRunStatus.Approved || run.Status == PayrollRunStatus.Paid)
                && entry.Date >= run.StartDate
                && entry.Date <= run.EndDate
                && entry.ModifiedAtUtc > payslip.CreatedAtUtc
                && !handled.Any(row => row.OvertimeRecordId == entry.Id)
            select entry,
            cancellationToken);
    }

    /// <summary>The rows other runs' payslips hold for these employees in the weeks and months of the candidates.</summary>
    private Task<List<PaidRow>> PaidElsewhereAsync(int runId, List<OvertimeRecord> candidates, int[] employeeIds, CancellationToken cancellationToken)
    {
        // A week reaches at most six days out of the month of a date.
        var earliest = candidates.Min(entry => entry.Date);
        var latest = candidates.Max(entry => entry.Date);
        var firstDay = new DateOnly(earliest.Year, earliest.Month, 1).AddDays(-6);
        var lastDay = new DateOnly(latest.Year, latest.Month, 1).AddMonths(1).AddDays(5);
        return read.ToListAsync(
            from entry in read.Query<OvertimeRecord>()
            where employeeIds.Contains(entry.EmployeeId) && entry.Date >= firstDay && entry.Date <= lastDay
            join row in read.Query<PayslipOvertime>() on entry.Id equals row.OvertimeRecordId
            join payslip in read.Query<Payslip>() on row.PayslipId equals payslip.Id
            where payslip.PayrollRunId != runId
            select new PaidRow(entry.EmployeeId, entry.Id, row.Date, row.Kind, row.Minutes),
            cancellationToken);
    }

    private static Result<EmployeeOvertime> Select(
        PayrollRun run,
        Employee employee,
        IReadOnlyList<OvertimePolicy> policies,
        DateOnly mentionFrom,
        List<OvertimeRecord> records)
    {
        var entries = new List<PayrollOvertimeEntry>();
        var outside = 0;
        var notPaidLate = 0;
        var leftBefore = employee.ExitDate is { } exit && exit < run.StartDate;
        foreach (var record in records)
        {
            var isLate = record.Date < run.StartDate;

            var isMentioned = !isLate || record.DecidedOn >= mentionFrom;
            if (record.Date < employee.JoiningDate || record.Date > employee.ExitDate)
            {
                outside += isMentioned ? 1 : 0;
                continue;
            }

            if (OvertimePolicyResolver.Resolve(policies, employee, record.Date) is not { } policy)
            {
                return Result.Failure<EmployeeOvertime>(AppError.Conflict(
                    $"No overtime policy for everyone is in force on {OvertimePolicyMapping.Iso(record.Date)}. Add one first."));
            }

            if (isLate && (policy.LateApproval == OvertimeLateApproval.Exclude || leftBefore))
            {
                notPaidLate += isMentioned ? 1 : 0;
                continue;
            }

            entries.Add(new PayrollOvertimeEntry(record, policy, isLate));
        }

        return Result.Success(new EmployeeOvertime(entries, outside, notPaidLate));
    }

    /// <summary>The punches of the employees with an entry whose policy counts them, from the day before their first entry.</summary>
    private async Task<ILookup<int, OvertimePunches>> PunchesAsync(
        List<KeyValuePair<int, EmployeeOvertime>> paying,
        CancellationToken cancellationToken)
    {
        var punched = paying
            .SelectMany(pair => pair.Value.Entries)
            .Where(entry => entry.Policy.MinutesSource == OvertimeMinutesSource.LowerOfApprovedAndActual)
            .Select(entry => entry.Record)
            .ToList();
        if (punched.Count == 0)
        {
            return Array.Empty<OvertimePunches>().ToLookup(_ => 0);
        }

        var ids = punched.Select(record => record.EmployeeId).Distinct().ToArray();
        var from = punched.Min(record => record.Date).AddDays(-1);
        var to = punched.Max(record => record.Date);
        return (await attendance.ListAsync(record => ids.Contains(record.EmployeeId) && record.Date >= from && record.Date <= to, cancellationToken))
            .ToLookup(record => record.EmployeeId, record => new OvertimePunches(record.Date, record.CheckIn, record.CheckOut));
    }
}

/// <summary>An overtime row of another run's payslip.</summary>
internal sealed record PaidRow(int EmployeeId, int RecordId, DateOnly Date, OvertimeRowKind Kind, int Minutes);

/// <summary>The loaded overtime of a run: works out one employee at a time without another query.</summary>
internal sealed class PayrollOvertime(
    IReadOnlyDictionary<int, EmployeeOvertime> byEmployee,
    IReadOnlyList<Employee> others,
    ILookup<int, EmployeeShiftAssignment> timelines,
    IReadOnlyDictionary<int, Shift> shifts,
    IReadOnlyList<Holiday> holidays,
    ILookup<int, OvertimePunches> punches,
    ILookup<int, OvertimePaid> paidElsewhere,
    IReadOnlySet<DayOfWeek> weekendDays)
{
    private readonly ILookup<DateOnly, Holiday> holidaysByDate = holidays.ToLookup(holiday => holiday.Date);

    /// <summary>Holidays from the first month that counts to the day after the period.</summary>
    public IReadOnlyList<Holiday> Holidays => holidays;

    /// <summary>The overtime pay of the employee; <paramref name="monthOf"/> gives the basic, working days and components of a month.</summary>
    public Result<OvertimeResult> Calculate(Employee employee, Func<DateOnly, OvertimeMonth> monthOf)
    {
        var entries = Of(employee.Id).Entries;
        if (entries.Count == 0)
        {
            return Result.Success(OvertimeResult.Empty);
        }

        var months = new Dictionary<DateOnly, OvertimeMonth>();
        var input = new OvertimeInput(
            [.. entries.Select(entry => new OvertimeEntry(entry.Record.Id, entry.Record.Date, entry.Record.StartTime, entry.Record.EndTime, entry.Policy))],
            first =>
            {
                if (!months.TryGetValue(first, out var month))
                {
                    months[first] = month = monthOf(first);
                }

                return month;
            },
            date => DayOf(employee, date),
            [.. punches[employee.Id]],
            [.. paidElsewhere[employee.Id]]);

        // Only a policy with absurd values gets here; the table could not hold the figures.
        try
        {
            var result = OvertimeCalculator.Calculate(input);
            return result.Details.All(detail => detail.Amount <= PayslipOvertime.MaxAmount && detail.HourlyRate is null or <= PayslipOvertime.MaxAmount)
                ? Result.Success(result)
                : TooLarge(employee);
        }
        catch (OverflowException)
        {
            return TooLarge(employee);
        }
    }

    /// <summary>The notes about the overtime of an employee with a payslip, one per reason, without amounts.</summary>
    public IEnumerable<string> WarningsFor(Employee employee, OvertimeResult result)
    {
        var code = employee.EmployeeCode;
        var own = Of(employee.Id);
        var overCap = result.Outcomes.Sum(outcome => outcome.OverCapMinutes);
        var notEligible = result.Outcomes.Where(outcome => outcome.NotEligible).Sum(outcome => outcome.ApprovedMinutes);
        var noPunches = result.Outcomes.Count(outcome => outcome.NoPunches);
        var lateIds = own.Entries.Where(entry => entry.IsLate).Select(entry => entry.Record.Id).ToHashSet();
        var latePaid = result.Outcomes.Count(outcome => outcome.PaidMinutes > 0 && lateIds.Contains(outcome.RecordId));
        if (overCap > 0)
        {
            yield return $"{code}: {overCap} approved overtime minutes over a cap were not paid.";
        }

        if (notEligible > 0)
        {
            yield return $"{code}: {notEligible} approved overtime minutes were not paid (not eligible).";
        }

        if (noPunches > 0)
        {
            yield return $"{code}: {noPunches} overtime entries have no matching punches and were not paid.";
        }

        if (result.Outcomes.Any(outcome => outcome.NoWorkingDays))
        {
            yield return $"{code}: overtime has no hourly rate because the month has no working days.";
        }

        if (latePaid > 0)
        {
            yield return $"{code}: {latePaid} overtime entries of earlier periods are paid in this run.";
        }

        foreach (var warning in LeftOutOf(employee))
        {
            yield return warning;
        }
    }

    /// <summary>The notes about entries of people who are not employed in the period at all.</summary>
    public IEnumerable<string> WarningsForOthers() =>
        others.OrderBy(employee => employee.EmployeeCode, StringComparer.Ordinal).SelectMany(LeftOutOf);

    /// <summary>The notes about entries that are left out, also for someone who gets no payslip in the run.</summary>
    public IEnumerable<string> LeftOutOf(Employee employee)
    {
        var code = employee.EmployeeCode;
        var own = Of(employee.Id);
        if (own.OutsideEmployment > 0)
        {
            yield return $"{code}: {own.OutsideEmployment} overtime entries outside the employment dates were left out.";
        }

        if (own.NotPaidLate > 0)
        {
            yield return $"{code}: {own.NotPaidLate} overtime entries approved after their period was processed were not paid.";
        }
    }

    private static Result<OvertimeResult> TooLarge(Employee employee) =>
        Result.Failure<OvertimeResult>(AppError.Conflict(
            $"{employee.EmployeeCode}: the overtime pay is too large to store. Check the overtime policy."));

    private EmployeeOvertime Of(int employeeId) => byEmployee.GetValueOrDefault(employeeId) ?? EmployeeOvertime.None;

    private OvertimeDay DayOf(Employee employee, DateOnly date)
    {
        var shift = OvertimeDayClassifier.ShiftIdOn(employee.ShiftId, timelines[employee.Id], date) is { } id
            ? shifts.GetValueOrDefault(id)
            : null;
        return new OvertimeDay(
            OvertimeDayClassifier.Classify(date, employee.CompanyId, shift, holidaysByDate[date], weekendDays),
            shift is null ? null : OvertimeDayClassifier.HoursOf(shift));
    }
}
