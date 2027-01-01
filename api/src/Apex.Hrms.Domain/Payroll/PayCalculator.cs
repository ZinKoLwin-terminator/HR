using System.Globalization;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>
/// DEMONSTRATION pay rules, ported from the frontend (payroll-calc.ts). They are NOT real tax, social security or labour
/// law calculations: the percentages come from the salary components an administrator configures, and no jurisdiction
/// has signed them off. All money is <see cref="decimal"/>.
/// </summary>
public static class PayrollRules
{
    /// <summary>The basic salary as a line: the first earning of a payslip document, and the note of a split basic.</summary>
    public const string BasicCode = "BASIC";

    public const string OvertimeCode = "OT";

    public const string UnpaidLeaveCode = "UL";

    /// <summary>The line of absent days deducted by the absence deduction rule (see <see cref="AbsenceDeductionPolicy"/>).</summary>
    public const string AbsenceCode = "ABS";

    /// <summary>Two decimals, halves rounded away from zero (as the frontend's <c>round2</c>).</summary>
    public static decimal Round2(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

    /// <summary>"10% of basic", "2% of gross" or "Fixed 50".</summary>
    public static string Describe(CalculationMethod calculation, decimal value) => calculation switch
    {
        CalculationMethod.PercentOfBasic => $"{Plain(value)}% of basic",
        CalculationMethod.PercentOfGross => $"{Plain(value)}% of gross",
        _ => $"Fixed {Plain(value)}",
    };

    /// <summary>A number without trailing zeros, as JavaScript prints it: 50, 6.25, 0.5.</summary>
    internal static string Plain(decimal value) => value.ToString("0.##", CultureInfo.InvariantCulture);
}

/// <summary>What the calculation of one employee's pay for one period needs.</summary>
/// <param name="BasicSalary">The full-month basic salary.</param>
/// <param name="Components">The components of the employee's structure, in display order. Inactive ones are ignored.</param>
/// <param name="WorkingDays">Working days of the period (weekends and holidays left out).</param>
/// <param name="UnpaidLeaveDays">Approved unpaid leave inside the period, in days.</param>
/// <param name="OvertimeLines">The overtime lines, already worked out by the overtime policies (see <c>OvertimeCalculator</c>).</param>
/// <param name="ItemEarnings">The earning lines of the employee's monthly pay items (see <see cref="PayItemLines"/>): added after overtime,
/// before gross, so they raise gross and the percent-of-gross deductions. Not prorated.</param>
/// <param name="ItemDeductions">The deduction lines of the employee's monthly pay items: appended after the unpaid-leave and absence lines. Not prorated.</param>
/// <param name="Absence">The absent days to deduct and the divisor of the daily rate, or null when no absence deduction rule applies.</param>
/// <param name="Proration">The fixed month a part month is prorated on (see <see cref="ProrationPolicy"/>), or null for calendar days.</param>
/// <param name="SalaryParts">The salaries of the period when the basic salary changes in it (see <see cref="SalaryTimeline.PartsOf"/>), with the unpaid
/// leave and the absent days of each; they replace <paramref name="BasicSalary"/>, <paramref name="UnpaidLeaveDays"/> and the days of
/// <paramref name="Absence"/>. Null when one salary is paid for the whole period.</param>
public sealed record PayInput(
    decimal BasicSalary,
    IReadOnlyList<SalaryComponent> Components,
    DateOnly PeriodStart,
    DateOnly PeriodEnd,
    DateOnly JoiningDate,
    DateOnly? ExitDate,
    int WorkingDays,
    decimal UnpaidLeaveDays,
    IReadOnlyList<PayLineResult> OvertimeLines,
    IReadOnlyList<PayLineResult>? ItemEarnings = null,
    IReadOnlyList<PayLineResult>? ItemDeductions = null,
    AbsenceDeduction? Absence = null,
    ProrationBasis? Proration = null,
    IReadOnlyList<SalaryPart>? SalaryParts = null);

/// <summary>
/// The absent days of the period (in half days, see <see cref="AttendanceBonusDays"/>) and what the full-month basic is divided by to
/// get the cost of one (see <see cref="AbsenceDeductionPolicy.Divisor"/>).
/// </summary>
public sealed record AbsenceDeduction(decimal Days, int Divisor);

/// <summary>One line of a payslip as calculated; <see cref="Basis"/> says how the amount was worked out.</summary>
public sealed record PayLineResult(string Code, string Name, decimal Amount, string Basis);

/// <summary>
/// The calculated pay. <see cref="PaidDays"/> of <see cref="PaidDaysOf"/> is what the basic and the Fixed components were paid
/// for: the calendar days employed of the period's days, or on the proration rule's fixed month its paid days of the fixed days
/// (joined on 27 December, 26 of 30 days not employed: 4 of 30). <see cref="BasicNote"/> says how the basic was split when the salary
/// changed in the period ("14/31 days × 600000 + 17/31 days × 700000"); null with one salary.
/// </summary>
public sealed record PayResult(
    decimal Basic,
    IReadOnlyList<PayLineResult> Earnings,
    IReadOnlyList<PayLineResult> Deductions,
    decimal Gross,
    decimal TotalDeductions,
    decimal Net,
    int PeriodDays,
    int DaysEmployed,
    int PaidDays,
    int PaidDaysOf,
    string? BasicNote = null)
{
    /// <summary>The same pay with more deductions (the fines, which are worked out from the pay without them).</summary>
    public PayResult WithDeductions(IReadOnlyList<PayLineResult> lines)
    {
        var total = PayrollRules.Round2(TotalDeductions + lines.Sum(line => line.Amount));
        return this with { Deductions = [.. Deductions, .. lines], TotalDeductions = total, Net = PayrollRules.Round2(Gross - total) };
    }
}

/// <summary>
/// The demonstration pay calculation for one employee and period:
/// <list type="number">
/// <item>Part-month employment (joiners and leavers) prorates basic and fixed components by calendar days, or on the fixed month of
/// the proration rule (<see cref="PayInput.Proration"/>; the Fixed component lines then say "26 of 30 days not employed").</item>
/// <item>A salary change in the period (<see cref="PayInput.SalaryParts"/>) splits the paid days of the basic: every salary is paid for its own
/// days. Percentages follow the split basic; the Fixed components are not split.</item>
/// <item>Earnings: fixed amounts (prorated) or a percentage of the prorated basic, then the overtime lines, then the earning pay items.</item>
/// <item>Gross = basic + earnings.</item>
/// <item>Deductions: fixed amounts (prorated), a percentage of basic or a percentage of gross, plus unpaid leave at the
/// daily rate (full basic / working days), absent days at the rule's daily rate (full basic / divisor, never more than the
/// prorated basic), then the deduction pay items (not prorated). The daily rates are those of the salary in force on the day: one line
/// per salary.</item>
/// <item>Net = gross - deductions.</item>
/// </list>
/// Every amount is rounded to two decimals.
/// </summary>
public static class PayCalculator
{
    /// <summary>The pay of the employee, or null when the employee was not employed on any day of the period.</summary>
    public static PayResult? Calculate(PayInput input)
    {
        var periodDays = input.PeriodEnd.DayNumber - input.PeriodStart.DayNumber + 1;
        var from = input.JoiningDate > input.PeriodStart ? input.JoiningDate : input.PeriodStart;
        var to = input.ExitDate is { } exit && exit < input.PeriodEnd ? exit : input.PeriodEnd;
        var daysEmployed = Math.Max(0, to.DayNumber - from.DayNumber + 1);
        if (daysEmployed == 0)
        {
            return null;
        }

        var proration = input.Proration;
        var pastFixed = proration is null
            ? 0
            : ProrationBasis.DaysPastFixed(
                proration.FixedDays,
                from.DayNumber - input.PeriodStart.DayNumber + 1,
                to.DayNumber - input.PeriodStart.DayNumber + 1);
        decimal Prorate(decimal amount) => proration is null
            ? amount * daysEmployed / periodDays
            : proration.Prorate(amount, periodDays, daysEmployed, pastFixed);

        // A part month on a fixed month says so on the Fixed lines; calendar days keep the plain description.
        var fixedNote = proration is not null && daysEmployed < periodDays
            ? $", {proration.Describe(periodDays, daysEmployed, pastFixed)}"
            : string.Empty;
        string Basis(SalaryComponent component) =>
            PayrollRules.Describe(component.Calculation, component.Value) + (component.Calculation == CalculationMethod.Fixed ? fixedNote : string.Empty);

        var paidDays = proration is null ? daysEmployed : proration.PaidDays(periodDays, daysEmployed, pastFixed);
        var paidDaysOf = proration is null ? periodDays : proration.FixedDays;
        var parts = input.SalaryParts is { Count: > 0 } given
            ? given
            : [new SalaryPart(input.BasicSalary, input.PeriodStart, input.PeriodEnd, input.UnpaidLeaveDays, input.Absence?.Days ?? 0m)];
        var paidOf = PaidDaysOfParts(parts, from, to, paidDays);
        var basic = PayrollRules.Round2(parts.Count == 1
            ? Prorate(parts[0].BasicSalary)
            : parts.Select((part, index) => part.BasicSalary * paidOf[index]).Sum() / paidDaysOf);

        var earnings = new List<PayLineResult>();
        foreach (var component in input.Components.Where(c => c.Type == ComponentType.Earning && c.IsActive))
        {
            var amount = component.Calculation == CalculationMethod.Fixed
                ? Prorate(component.Value)
                : basic * component.Value / 100;
            earnings.Add(new PayLineResult(
                component.Code,
                component.Name,
                PayrollRules.Round2(amount),
                Basis(component)));
        }

        earnings.AddRange(input.OvertimeLines);
        earnings.AddRange(input.ItemEarnings ?? []);

        var gross = PayrollRules.Round2(basic + earnings.Sum(line => line.Amount));

        var deductions = new List<PayLineResult>();
        foreach (var component in input.Components.Where(c => c.Type == ComponentType.Deduction && c.IsActive))
        {
            var amount = component.Calculation switch
            {
                CalculationMethod.Fixed => Prorate(component.Value),
                CalculationMethod.PercentOfGross => gross * component.Value / 100,
                _ => basic * component.Value / 100,
            };
            deductions.Add(new PayLineResult(
                component.Code,
                component.Name,
                PayrollRules.Round2(amount),
                Basis(component)));
        }

        foreach (var part in parts.Where(part => part.UnpaidLeaveDays > 0 && input.WorkingDays > 0))
        {
            var daily = part.BasicSalary / input.WorkingDays;
            deductions.Add(new PayLineResult(
                PayrollRules.UnpaidLeaveCode,
                "Unpaid leave",
                PayrollRules.Round2(part.UnpaidLeaveDays * part.BasicSalary / input.WorkingDays),
                $"{PayrollRules.Plain(part.UnpaidLeaveDays)} day(s) × {PayrollRules.Plain(PayrollRules.Round2(daily))}"));
        }

        // The lines together never pass the prorated basic.
        var absenceRoom = basic;
        foreach (var part in parts)
        {
            if (input.Absence is { } rule && AbsenceLine(rule with { Days = part.AbsentDays }, part.BasicSalary, absenceRoom) is { } absence)
            {
                deductions.Add(absence);
                absenceRoom -= absence.Amount;
            }
        }

        deductions.AddRange(input.ItemDeductions ?? []);

        var totalDeductions = PayrollRules.Round2(deductions.Sum(line => line.Amount));
        return new PayResult(
            basic,
            earnings,
            deductions,
            gross,
            totalDeductions,
            PayrollRules.Round2(gross - totalDeductions),
            periodDays,
            daysEmployed,
            paidDays,
            paidDaysOf,
            NoteOf(parts, paidOf, paidDaysOf));
    }

    /// <summary>
    /// How the paid days are shared between the salaries of the period: each has its calendar days employed, the last one what is left.
    /// By calendar days that is every salary's own days; on a fixed month of 30 days a raise on the 15th of a 31-day month pays 14 days
    /// at the old salary and 16 at the new one (17 days in the month, but the 31st does not count).
    /// </summary>
    private static int[] PaidDaysOfParts(IReadOnlyList<SalaryPart> parts, DateOnly from, DateOnly to, int paidDays)
    {
        var shares = new int[parts.Count];
        var left = paidDays;
        for (var index = 0; index < parts.Count; index++)
        {
            var first = parts[index].From > from ? parts[index].From : from;
            var last = parts[index].To < to ? parts[index].To : to;
            shares[index] = index == parts.Count - 1 ? left : Math.Clamp(last.DayNumber - first.DayNumber + 1, 0, left);
            left -= shares[index];
        }

        return shares;
    }

    /// <summary>"14/31 days × 600000 + 17/31 days × 700000", or null with one salary. A payslip line holds 100 characters.</summary>
    private static string? NoteOf(IReadOnlyList<SalaryPart> parts, int[] paidOf, int paidDaysOf)
    {
        if (parts.Count == 1)
        {
            return null;
        }

        var note = string.Join(
            " + ",
            parts.Select((part, index) => $"{paidOf[index]}/{paidDaysOf} days × {PayrollRules.Plain(part.BasicSalary)}"));
        return note.Length <= PayslipLine.MaxBasisLength ? note : $"{parts.Count} salaries in the month, each for its own days";
    }

    /// <summary>
    /// The ABS line: days × full-month basic / divisor, "{days} day(s) × {daily}", capped at the prorated basic (a guard against bad
    /// attendance data). Null when there is nothing to deduct.
    /// </summary>
    public static PayLineResult? AbsenceLine(AbsenceDeduction? absence, decimal basicSalary, decimal proratedBasic)
    {
        if (absence is not { Days: > 0, Divisor: > 0 })
        {
            return null;
        }

        var daily = basicSalary / absence.Divisor;
        var amount = Math.Min(PayrollRules.Round2(absence.Days * basicSalary / absence.Divisor), Math.Max(0m, proratedBasic));
        return amount <= 0
            ? null
            : new PayLineResult(
                PayrollRules.AbsenceCode,
                "Absence",
                amount,
                $"{PayrollRules.Plain(absence.Days)} day(s) × {PayrollRules.Plain(PayrollRules.Round2(daily))}");
    }
}

/// <summary>Unpaid-leave days of one employee inside a period. Overtime goes through the overtime policies (<c>OvertimeCalculator</c>).</summary>
public sealed record PayrollAdjustments(decimal UnpaidLeaveDays)
{
    /// <summary>
    /// Only approved leave of an unpaid type counts, clamped to the period: a half day is 0.5, otherwise the working days
    /// between the clamped dates (weekends and holidays left out). Approved leave of a paid type adds the days the sandwich rule made
    /// unpaid (<see cref="LeaveApplication.UnpaidDays"/>); waived days are paid.
    /// </summary>
    public static PayrollAdjustments Collect(
        int employeeId,
        DateOnly periodStart,
        DateOnly periodEnd,
        IEnumerable<LeaveApplication> leaves,
        IReadOnlySet<int> unpaidLeaveTypeIds,
        IReadOnlySet<DateOnly> holidays,
        IReadOnlySet<DayOfWeek> weekendDays)
    {
        var unpaidLeaveDays = 0m;
        foreach (var leave in leaves)
        {
            if (leave.EmployeeId != employeeId
                || leave.Status != LeaveStatus.Approved
                || leave.StartDate is not { } leaveStart
                || leave.EndDate is not { } leaveEnd)
            {
                continue;
            }

            if (!unpaidLeaveTypeIds.Contains(leave.LeaveTypeId))
            {
                unpaidLeaveDays += leave.UnpaidDays.Count(day =>
                    day.Outcome == LeaveUnpaidOutcome.Unpaid && day.Date >= periodStart && day.Date <= periodEnd);
                continue;
            }

            var start = leaveStart > periodStart ? leaveStart : periodStart;
            var end = leaveEnd < periodEnd ? leaveEnd : periodEnd;
            if (start <= end)
            {
                unpaidLeaveDays += leave.HalfDay ? LeaveApplication.HalfDayDays : WorkingDays.Count(start, end, weekendDays, holidays);
            }
        }

        return new PayrollAdjustments(unpaidLeaveDays);
    }
}
