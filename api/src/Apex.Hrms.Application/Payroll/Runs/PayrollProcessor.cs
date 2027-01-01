using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.Payroll.Bonuses;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Payroll.Runs;

/// <summary>What processing a run produced: the payslips and the notes. Nothing is saved yet.</summary>
internal sealed record ProcessedPayroll(IReadOnlyList<Payslip> Payslips, IReadOnlyList<string> Warnings, PayrollTotals Totals);

/// <summary>
/// Works out the payslips of a payroll period (the frontend's <c>PayrollRunMockService.process</c>), with the DEMONSTRATION
/// calculation of <see cref="PayCalculator"/>. For everyone employed on any day of the period:
/// the salary assignment in force at the end of the period and its structure give the components; a basic salary that changes in the
/// period is paid for its own days, and overtime, unpaid leave and absences use the salary of their day (see
/// <see cref="SalaryTimeline"/>); approved unpaid leave
/// inside the period is collected and overtime is worked out by the overtime policies (see <see cref="PayrollOvertimeLoader"/>);
/// the pay is calculated and a payslip made, with the department,
/// position, company and bank name copied and the bank account number masked. Approved fines that are still due are deducted
/// (see <see cref="DueFines"/>). The pay items of the month are added as they are (see <see cref="DuePayItems"/>): earnings before
/// gross, deductions after unpaid leave. When an absence deduction rule applies to the employee's company in the month (see
/// <see cref="AbsenceDeductionPolicy"/>), the absent days of the attendance bonus count (<see cref="AttendanceBonusDays"/>) are
/// deducted after unpaid leave; an absent day a pending request touches is still deducted, with a warning. A part month is
/// prorated on the fixed month of the proration rule of the employee's company when one applies (see <see cref="ProrationPolicy"/>),
/// otherwise by calendar days. A payslip whose
/// deductions pass half of gross, or whose net is negative, gets a warning (never a refusal), and so does an employee with a check-in
/// but no check-out on a past day of the period (the day is paid as worked). The days of paid leave the sandwich rule made unpaid are
/// deducted with the unpaid leave; where the rule would decide differently now, the run only warns (see <see cref="UnpaidLeaveDayService"/>). An employee without an assignment, or
/// without a bank account to show on the payslip (the table requires one), is skipped with a note.
/// The full bank account number is read only to mask it: it is not kept, logged or returned.
/// </summary>
internal sealed class PayrollProcessor(
    IRepository<PayrollRun> runs,
    IRepository<Employee> employees,
    IRepository<SalaryAssignment> assignments,
    IRepository<SalaryStructure> structures,
    IRepository<SalaryComponent> components,
    IRepository<Department> departments,
    IRepository<Position> positions,
    IRepository<Company> companies,
    IRepository<LeaveType> leaveTypes,
    IRepository<LeaveApplication> leaves,
    IRepository<AbsenceDeductionPolicy> absencePolicies,
    IRepository<ProrationPolicy> prorationPolicies,
    IRepository<AttendanceRecord> attendanceRecords,
    PayrollOvertimeLoader overtimeLoader,
    AttendanceBonusCollector attendanceCollector,
    DueFines dueFines,
    DuePayItems duePayItems,
    UnpaidLeaveDayService unpaidLeaveDays,
    IBusinessWeek week,
    IClock clock)
{
    private const string Unknown = "—";

    /// <summary>The most dates a missing check-out warning names (a warning holds at most 400 characters); the rest are counted.</summary>
    internal const int MaxNamedDates = 10;

    /// <summary>Earlier periods must be finished first: a Draft or Pending Approval period that starts before this one blocks it.</summary>
    public async Task<Result> EnsureEarlierPeriodsFinishedAsync(PayrollRun run, CancellationToken cancellationToken)
    {
        var start = run.StartDate;
        var earlier = (await runs.ListAsync(
                other => other.StartDate < start
                    && (other.Status == PayrollRunStatus.Draft || other.Status == PayrollRunStatus.PendingApproval),
                cancellationToken))
            .OrderBy(other => other.StartDate)
            .FirstOrDefault();
        return earlier is null
            ? Result.Success()
            : Result.Failure(AppError.Conflict(
                $"Finish {earlier.PeriodName} ({PayrollRunStatusText.ToText(earlier.Status)}) before processing {run.PeriodName}."));
    }

    public async Task<Result<ProcessedPayroll>> ProcessAsync(PayrollRun run, int? actorUserId, CancellationToken cancellationToken)
    {
        var start = run.StartDate;
        var end = run.EndDate;

        // Before overtime is read: an entry approved after this moment is later than the payslips.
        var today = clock.Today;
        var nowUtc = clock.UtcNow.UtcDateTime;

        var unpaidTypeIds = (await leaveTypes.ListAsync(type => !type.IsPaid, cancellationToken))
            .Select(type => type.Id)
            .ToHashSet();
        var unpaidLeave = await leaves.ListAsync(
            leave => leave.Status == LeaveStatus.Approved
                && leave.StartDate <= end
                && leave.EndDate >= start
                && (unpaidTypeIds.Contains(leave.LeaveTypeId) || leave.UnpaidDays.Any(day => day.Outcome == LeaveUnpaidOutcome.Unpaid)),
            cancellationToken);

        var staff = await employees.ListAsync(
            employee => employee.JoiningDate <= end && (employee.ExitDate == null || employee.ExitDate >= start),
            cancellationToken);
        var loaded = await overtimeLoader.LoadAsync(run, staff, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<ProcessedPayroll>(loaded.Error);
        }

        // Holidays are loaded once; each employee's working days leave out only those that apply to their company.
        var overtime = loaded.Value;
        var holidayDatesByCompany = new Dictionary<int, HashSet<DateOnly>>();
        var workingDaysByMonth = new Dictionary<(int CompanyId, DateOnly Month), int>();
        HashSet<DateOnly> HolidayDatesOf(int companyId)
        {
            if (!holidayDatesByCompany.TryGetValue(companyId, out var dates))
            {
                dates = overtime.Holidays.Where(holiday => holiday.AppliesToCompany(companyId)).Select(holiday => holiday.Date).ToHashSet();
                holidayDatesByCompany[companyId] = dates;
            }

            return dates;
        }

        // A period is a calendar month; late overtime needs the working days of its own month too.
        int WorkingDaysOf(int companyId, DateOnly month)
        {
            if (!workingDaysByMonth.TryGetValue((companyId, month), out var days))
            {
                days = WorkingDays.Count(month, month.AddMonths(1).AddDays(-1), week.WeekendDays, HolidayDatesOf(companyId));
                workingDaysByMonth[(companyId, month)] = days;
            }

            return days;
        }

        // Newest first.
        var assignmentsByEmployee = (await assignments.ListAsync(assignment => assignment.EffectiveFrom <= end, cancellationToken))
            .GroupBy(assignment => assignment.EmployeeId)
            .ToDictionary(group => group.Key, group => group.OrderByDescending(assignment => assignment.EffectiveFrom).ToList());
        var structureById = (await structures.ListAsync(Predicates.Always<SalaryStructure>(), cancellationToken))
            .ToDictionary(structure => structure.Id);
        var componentById = (await components.ListAsync(Predicates.Always<SalaryComponent>(), cancellationToken))
            .ToDictionary(component => component.Id);
        var departmentNames = (await departments.ListAsync(Predicates.Always<Department>(), cancellationToken))
            .ToDictionary(department => department.Id, department => department.Name);
        var positionTitles = (await positions.ListAsync(Predicates.Always<Position>(), cancellationToken))
            .ToDictionary(position => position.Id, position => position.Title);
        var companyById = (await companies.ListAsync(Predicates.Always<Company>(), cancellationToken))
            .ToDictionary(company => company.Id);

        var fines = await dueFines.LoadAsync(start, end, cancellationToken);
        var items = await duePayItems.LoadAsync(run.Year, run.Month, cancellationToken);
        var paidEmployeeIds = new HashSet<int>();

        var payslips = new List<Payslip>();
        var warnings = new List<string>(fines.Warnings);
        var absences = await LoadAbsencesAsync(start, end, today, warnings, cancellationToken);
        var missingCheckOuts = await LoadMissingCheckOutsAsync(start, end, today, cancellationToken);
        var sandwichWarnings = await unpaidLeaveDays.PayrollWarningsAsync(staff, start, end, cancellationToken);
        var prorationRules = await prorationPolicies.ListAsync(Predicates.Always<ProrationPolicy>(), cancellationToken);

        List<SalaryComponent> ComponentsOf(SalaryStructure structure) =>
            [.. structure.ComponentIds.Select(id => componentById.GetValueOrDefault(id)).OfType<SalaryComponent>()];

        foreach (var employee in staff)
        {
            var label = employee.EmployeeCode;
            if (!assignmentsByEmployee.TryGetValue(employee.Id, out var ownAssignments)
                || !structureById.TryGetValue(ownAssignments[0].SalaryStructureId, out var structure))
            {
                warnings.Add($"{label} has no salary assignment and was skipped.");
                warnings.AddRange(overtime.LeftOutOf(employee));
                continue;
            }

            var assignment = ownAssignments[0];
            var workingDays = WorkingDaysOf(employee.CompanyId, start);
            var adjustments = PayrollAdjustments.Collect(
                employee.Id, start, end, unpaidLeave, unpaidTypeIds, HolidayDatesOf(employee.CompanyId), week.WeekendDays);
            var calculated = overtime.Calculate(employee, date =>
            {
                // The salary in force on the day of the entry, and the structure it names.
                var inForce = SalaryTimeline.On(ownAssignments, date) ?? assignment;
                return new OvertimeMonth(
                    inForce.BasicSalary,
                    WorkingDaysOf(employee.CompanyId, PayrollRun.StartOf(date.Year, date.Month)),
                    structureById.TryGetValue(inForce.SalaryStructureId, out var monthStructure) ? ComponentsOf(monthStructure) : []);
            });
            if (calculated.IsFailure)
            {
                return Result.Failure<ProcessedPayroll>(calculated.Error);
            }

            var overtimeResult = calculated.Value;
            var (itemEarnings, itemDeductions) = PayItemLines.Split(items[employee.Id], componentById);
            var absence = absences?.For(employee, workingDays);
            var parts = SalaryTimeline.PartsOf(ownAssignments, start, end, employee.JoiningDate, employee.ExitDate);
            var salaryParts = parts
                .Select(part => part with
                {
                    UnpaidLeaveDays = parts.Count == 1
                        ? adjustments.UnpaidLeaveDays
                        : PayrollAdjustments.Collect(
                            employee.Id, part.From, part.To, unpaidLeave, unpaidTypeIds, HolidayDatesOf(employee.CompanyId), week.WeekendDays).UnpaidLeaveDays,
                    AbsentDays = absence?.Count.AbsentBetween(part.From, part.To) ?? 0m,
                })
                .ToList();
            var pay = PayCalculator.Calculate(new PayInput(
                assignment.BasicSalary,
                ComponentsOf(structure),
                start,
                end,
                employee.JoiningDate,
                employee.ExitDate,
                workingDays,
                adjustments.UnpaidLeaveDays,
                overtimeResult.Lines,
                itemEarnings,
                itemDeductions,
                absence?.Deduction,
                ProrationPolicy.BasisFor(prorationRules, employee.CompanyId, start),
                salaryParts));
            if (pay is null)
            {
                continue;
            }

            // Cash employees are paid in cash. Bank employees are paid by bank, or in cash with a warning when the account is
            // missing or its number cannot be masked.
            var payment = PayslipPayment.Of(label, employee.PaymentMethod, employee.BankAccount?.BankName, employee.BankAccount?.AccountNumber);
            if (payment.Warning is { } unusable)
            {
                warnings.Add(unusable);
            }

            var snapshot = new PayslipSnapshot(
                employee.Id,
                employee.EmployeeCode,
                $"{employee.FirstName} {employee.LastName}",
                employee.DepartmentId,
                departmentNames.GetValueOrDefault(employee.DepartmentId, Unknown),
                positionTitles.GetValueOrDefault(employee.PositionId, Unknown),
                companyById.GetValueOrDefault(employee.CompanyId)?.Name ?? Unknown,
                payment.BankName,
                payment.AccountMasked,
                AddressOf(companyById.GetValueOrDefault(employee.CompanyId)),
                structure.Name);
            var settled = fines.Settle(employee, pay);
            var final = pay.WithDeductions(settled.Lines);
            payslips.Add(Payslip.Create(run, snapshot, final, workingDays, adjustments, overtimeResult, today, nowUtc, actorUserId, settled.Charges));
            paidEmployeeIds.Add(employee.Id);
            warnings.AddRange(overtime.WarningsFor(employee, overtimeResult));
            if (absence?.Disputed is { } disputed)
            {
                warnings.Add(disputed);
            }

            if (MissingCheckOutWarning(label, missingCheckOuts[employee.Id]) is { } noCheckOut)
            {
                warnings.Add(noCheckOut);
            }

            warnings.AddRange(sandwichWarnings[employee.Id]);
            if (DeductionWarning(label, final) is { } heavy)
            {
                warnings.Add(heavy);
            }
        }

        if (CashNote(payslips) is { } cash)
        {
            warnings.Add(cash);
        }

        warnings.AddRange(overtime.WarningsForOthers());
        warnings.AddRange(await UnpaidItemWarningsAsync(items, paidEmployeeIds, cancellationToken));

        if (payslips.Count == 0)
        {
            return Result.Failure<ProcessedPayroll>(AppError.Conflict("There are no employees to pay in this period."));
        }

        var totals = new PayrollTotals(
            payslips.Count,
            payslips.Sum(payslip => payslip.BasicSalary),
            payslips.Sum(payslip => payslip.GrossSalary),
            payslips.Sum(payslip => payslip.TotalDeductions),
            payslips.Sum(payslip => payslip.NetSalary));
        return Result.Success(new ProcessedPayroll(payslips, warnings, totals));
    }

    /// <summary>
    /// The absence deduction rules and, when one applies to the month, the attendance of the month (read once, as the attendance bonus
    /// reads it). Null when no rule applies: nobody's absences are deducted. A month that is not over counts attendance up to yesterday.
    /// </summary>
    private async Task<PayrollAbsences?> LoadAbsencesAsync(DateOnly start, DateOnly end, DateOnly today, List<string> warnings, CancellationToken cancellationToken)
    {
        var rules = await absencePolicies.ListAsync(Predicates.Always<AbsenceDeductionPolicy>(), cancellationToken);
        if (!rules.Any(rule => rule.AppliesTo(start)))
        {
            return null;
        }

        var lastCounted = end < today ? end : today.AddDays(-1);
        if (end >= today)
        {
            warnings.Add(string.Create(
                CultureInfo.InvariantCulture,
                $"{PayrollRun.NameOf(start)} is not over: absences are counted up to {lastCounted:yyyy-MM-dd} only."));
        }

        return new PayrollAbsences(rules, await attendanceCollector.LoadAsync(start, lastCounted, cancellationToken));
    }

    /// <summary>
    /// The days of the period before today with a check-in but no check-out, by employee. Today is left out (people are still at
    /// work), and so are days on leave.
    /// </summary>
    private async Task<ILookup<int, DateOnly>> LoadMissingCheckOutsAsync(DateOnly start, DateOnly end, DateOnly today, CancellationToken cancellationToken)
    {
        var open = await attendanceRecords.ListAsync(
            record => record.Date >= start
                && record.Date <= end
                && record.Date < today
                && record.CheckIn != null
                && record.CheckOut == null
                && record.Status != AttendanceStatus.OnLeave,
            cancellationToken);
        return open.ToLookup(record => record.EmployeeId, record => record.Date);
    }

    /// <summary>
    /// Says on which days an employee checked in but never out: they are paid as worked, whatever the time the employee left. Null
    /// when there are none.
    /// </summary>
    internal static string? MissingCheckOutWarning(string label, IEnumerable<DateOnly> dates)
    {
        var ordered = dates.Order().ToList();
        if (ordered.Count == 0)
        {
            return null;
        }

        return $"{label}: no check-out on {NamedDates(ordered)}. Paid as worked; check the attendance before approving.";
    }

    /// <summary>At most <see cref="MaxNamedDates"/> dates by name and how many more there are, so a warning fits its column.</summary>
    internal static string NamedDates(IReadOnlyList<DateOnly> ordered)
    {
        var named = string.Join(", ", ordered.Take(MaxNamedDates).Select(date => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)));
        var more = ordered.Count > MaxNamedDates
            ? $" and {(ordered.Count - MaxNamedDates).ToString(CultureInfo.InvariantCulture)} more day(s)"
            : string.Empty;
        return named + more;
    }

    /// <summary>
    /// How many payslips are paid in cash (Cash employees, and Bank employees without a usable bank account), for information; null
    /// when none is.
    /// </summary>
    internal static string? CashNote(IReadOnlyCollection<Payslip> payslips)
    {
        var cash = payslips.Count(payslip => payslip.PaymentMethod == PaymentMethod.Cash);
        return cash == 0
            ? null
            : cash == 1
                ? "1 payslip is paid in cash (payment method Cash, or no usable bank account)."
                : $"{cash} payslips are paid in cash (payment method Cash, or no usable bank account).";
    }

    /// <summary>
    /// A payslip whose net is negative, or whose deductions pass <see cref="LateFineRules.WarningDeductionPercent"/> of gross (pay
    /// items are not capped), is reported so the approver checks it. No amounts: the warnings are shown to every payroll user.
    /// </summary>
    internal static string? DeductionWarning(string label, PayResult pay) =>
        pay.Net < 0
            ? $"{label} has a negative net pay: the deductions are more than the gross pay. Check the pay items before approving."
            : pay.TotalDeductions > pay.Gross * LateFineRules.WarningDeductionPercent / 100m
                ? $"{label} has deductions of more than half of the gross pay. Check the pay items before approving."
                : null;

    /// <summary>The pay items of employees who got no payslip (skipped, or not employed in the period) are not paid: say so.</summary>
    private async Task<IReadOnlyList<string>> UnpaidItemWarningsAsync(ILookup<int, PayItem> items, HashSet<int> paidEmployeeIds, CancellationToken cancellationToken)
    {
        var unpaid = items.Where(group => !paidEmployeeIds.Contains(group.Key)).ToList();
        if (unpaid.Count == 0)
        {
            return [];
        }

        var ids = unpaid.Select(group => group.Key).ToList();
        var codes = (await employees.ListAsync(employee => ids.Contains(employee.Id), cancellationToken))
            .ToDictionary(employee => employee.Id, employee => employee.EmployeeCode);
        return
        [
            .. unpaid
                .Select(group => (Code: codes.GetValueOrDefault(group.Key, $"Employee #{group.Key.ToString(CultureInfo.InvariantCulture)}"), Count: group.Count()))
                .OrderBy(entry => entry.Code, StringComparer.Ordinal)
                .Select(entry => $"{entry.Code} has {entry.Count.ToString(CultureInfo.InvariantCulture)} pay item(s) this month but no payslip: the items were not paid."),
        ];
    }

    /// <summary>"No. 12, Pyay Road, Yangon, Myanmar": the company's address, city and country, or null when the company is unknown.</summary>
    private static string? AddressOf(Company? company) =>
        company is null
            ? null
            : string.Join(", ", new[] { company.Address, company.City, company.Country }.Where(part => !string.IsNullOrWhiteSpace(part)).Select(part => part!.Trim())) is { Length: > 0 } text
                ? text
                : null;
}

/// <summary>What one employee's absences cost: the deduction for the calculation and a warning when a pending request touches one.</summary>
internal sealed record EmployeeAbsence(AbsenceDeduction Deduction, BonusCount Count, string? Disputed);

/// <summary>The absence deduction rules of a run and the attendance of its month.</summary>
internal sealed class PayrollAbsences(IReadOnlyList<AbsenceDeductionPolicy> rules, AttendanceBonusMonth month)
{
    /// <summary>
    /// The absent days of the employee and the divisor of the rule of their company, or null when no rule applies in the month or the
    /// employee was never absent.
    /// </summary>
    public EmployeeAbsence? For(Employee employee, int workingDays)
    {
        var monthStart = month.Calendar.MonthStart;
        var rule = AbsenceDeductionPolicy.For(rules, employee.CompanyId);
        if (rule is null || !rule.AppliesTo(monthStart))
        {
            return null;
        }

        var count = month.CountOf(employee);
        if (count.Absent <= 0)
        {
            return null;
        }

        var divisor = rule.Divisor(workingDays, DateTime.DaysInMonth(monthStart.Year, monthStart.Month));
        var disputed = month.DisputedDates(employee.Id, count);
        return new EmployeeAbsence(
            new AbsenceDeduction(count.Absent, divisor),
            count,
            disputed.Count == 0
                ? null
                : $"{employee.EmployeeCode}: absence on {string.Join(", ", disputed.Select(date => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)))} has a pending request.");
    }
}
