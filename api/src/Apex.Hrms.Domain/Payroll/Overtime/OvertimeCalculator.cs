using System.Globalization;
using Apex.Hrms.Domain.Attendance;

namespace Apex.Hrms.Domain.Payroll.Overtime;

/// <summary>One approved entry and the policy of its date.</summary>
public sealed record OvertimeEntry(int RecordId, DateOnly Date, TimeOnly StartTime, TimeOnly EndTime, OvertimePolicy Policy);

/// <summary>What the hourly rate of a day comes from: the full-month basic and the components of the structure in force on it, and the working days of its month.</summary>
public sealed record OvertimeMonth(decimal BasicSalary, int WorkingDays, IReadOnlyList<SalaryComponent> Components);

/// <summary>A date for the employee: the kind of day, and the hours of the shift in force without its break (null without a shift).</summary>
public sealed record OvertimeDay(OvertimeDayType DayType, decimal? ShiftHours);

/// <summary>The punches of an attendance record.</summary>
public sealed record OvertimePunches(DateOnly Date, TimeOnly? CheckIn, TimeOnly? CheckOut);

/// <summary>Overtime minutes paid on another payslip (night premium rows repeat minutes and never count).</summary>
public sealed record OvertimePaid(DateOnly Date, int Minutes);

/// <param name="Entries">In any order; they are taken by date, then id.</param>
/// <param name="MonthOf">The salary of an entry, given its date, with the working days of the month of that date.</param>
/// <param name="DayOf">A date: that of an entry, or the next one when the policy splits at midnight.</param>
public sealed record OvertimeInput(
    IReadOnlyList<OvertimeEntry> Entries,
    Func<DateOnly, OvertimeMonth> MonthOf,
    Func<DateOnly, OvertimeDay> DayOf,
    IReadOnlyList<OvertimePunches> Punches,
    IReadOnlyList<OvertimePaid> PriorPaid);

/// <summary>One row of the overtime details. <see cref="EntryRow"/> is 1 to n within the entry; the amount has 4 decimals.</summary>
public sealed record OvertimeDetail(
    int RecordId,
    int PolicyId,
    short EntryRow,
    DateOnly Date,
    OvertimeRowKind Kind,
    OvertimeDayType DayType,
    int ApprovedMinutes,
    int Minutes,
    OvertimeRateType? RateType,
    decimal? RateValue,
    decimal? HourlyRate,
    decimal Amount,
    string? Note);

/// <summary>What became of one entry, for the warnings of the run.</summary>
/// <param name="NotEligible">
/// The policy itself pays no overtime. Never set for a basic salary above the limit of the policy: a warning about it would reveal
/// a salary to people who may not see salaries (the note on the payslip says it).
/// </param>
public sealed record OvertimeOutcome(
    int RecordId,
    DateOnly Date,
    int ApprovedMinutes,
    int PaidMinutes,
    bool NotEligible,
    bool NoPunches,
    bool NoWorkingDays,
    int OverCapMinutes);

public sealed record OvertimeResult(
    IReadOnlyList<PayLineResult> Lines,
    IReadOnlyList<OvertimeDetail> Details,
    IReadOnlyList<OvertimeOutcome> Outcomes)
{
    public static readonly OvertimeResult Empty = new([], [], []);

    /// <summary>Paid minutes of all Overtime rows.</summary>
    public int PayableMinutes => Details.Where(detail => detail.Kind == OvertimeRowKind.Overtime).Sum(detail => detail.Minutes);
}

/// <summary>
/// Works out the overtime pay of one employee (docs/modules/overtime-policy.md, sections 4 to 7). Pure: no clock, no database.
/// Multiplications come before the one division and the one rounding of a payslip line, so no rounded hourly rate is in the
/// arithmetic. SAMPLE rules, not statutory calculations.
/// </summary>
public static class OvertimeCalculator
{
    public const string LineName = "Overtime pay";

    public const string NightLineName = "Overtime night premium";

    private const int MinutesPerDay = 1440;

    private const int NightRank = 5;

    public static OvertimeResult Calculate(OvertimeInput input)
    {
        var details = new List<OvertimeDetail>();
        var outcomes = new List<OvertimeOutcome>();
        var rows = new List<Row>();
        var paid = new List<OvertimePaid>(input.PriorPaid);
        foreach (var entry in input.Entries.OrderBy(entry => entry.Date).ThenBy(entry => entry.RecordId))
        {
            var month = input.MonthOf(entry.Date);
            var day = input.DayOf(entry.Date);
            var measured = Measure(entry, month, input.Punches, paid);
            var noWorkingDays = false;
            if (measured.Minutes == 0)
            {
                details.Add(new OvertimeDetail(
                    entry.RecordId,
                    entry.Policy.Id,
                    1,
                    entry.Date,
                    OvertimeRowKind.None,
                    day.DayType,
                    measured.Approved,
                    0,
                    null,
                    null,
                    null,
                    0m,
                    measured.Note));
            }
            else
            {
                var entryRows = RowsOf(entry, measured, month, day, input.DayOf);
                noWorkingDays = entryRows.Any(row => row.HasNoHourly);
                measured.NoteIf(noWorkingDays, "The month has no working days.");
                for (var index = 0; index < entryRows.Count; index++)
                {
                    var row = entryRows[index];
                    details.Add(new OvertimeDetail(
                        entry.RecordId,
                        entry.Policy.Id,
                        (short)(index + 1),
                        entry.Date,
                        row.Kind,
                        row.DayType,
                        measured.Approved,
                        row.Minutes,
                        row.RateType,
                        row.Value,
                        row.Hourly is { } hourly ? Round4(hourly.Amount / hourly.Divisor) : null,
                        Round4(AmountOf(row.RateType, row.Value, row.Hourly, row.Minutes, row.Days)),
                        index == 0 ? measured.Note : null));
                }

                rows.AddRange(entryRows);
                paid.Add(new OvertimePaid(entry.Date, measured.Minutes));
            }

            outcomes.Add(new OvertimeOutcome(
                entry.RecordId,
                entry.Date,
                measured.Approved,
                measured.Minutes,
                measured.NotEligible,
                measured.NoPunches,
                noWorkingDays,
                measured.OverCap));
        }

        return new OvertimeResult(LinesOf(rows), details, outcomes);
    }

    /// <summary>The hourly rate of a policy to 4 decimals, or null when it has none (fixed amounts only, or no working days).</summary>
    public static decimal? HourlyRate(OvertimePolicy policy, OvertimeMonth month, OvertimeDay day) =>
        HourlyOf(policy, month, day) is { } hourly ? Round4(hourly.Amount / hourly.Divisor) : null;

    /// <summary>Whether a basic salary may earn overtime pay under the policy.</summary>
    public static bool IsEligible(OvertimePolicy policy, decimal basicSalary) =>
        policy.IsEligible && !(basicSalary > policy.MaxBasicSalary);

    // ---- Minutes (section 4) ----

    private static Measured Measure(OvertimeEntry entry, OvertimeMonth month, IReadOnlyList<OvertimePunches> punches, List<OvertimePaid> paid)
    {
        // Minutes from 00:00 of the entry's date; an end before the start is the next day.
        var policy = entry.Policy;
        var start = AttendanceRules.ToMinutes(entry.StartTime);
        var end = start + AttendanceRules.MinutesBetween(entry.StartTime, entry.EndTime);
        var measured = new Measured { Approved = end - start };

        // 1. Eligibility.
        if (!IsEligible(policy, month.BasicSalary))
        {
            measured.NotEligible = !policy.IsEligible;
            return measured.Nothing(policy.IsEligible ? "Basic salary is above the policy limit." : "Not eligible for overtime pay.");
        }

        // 2. Source.
        if (policy.MinutesSource == OvertimeMinutesSource.LowerOfApprovedAndActual)
        {
            (start, end) = PunchedPart(entry.Date, start, end, punches);
            if (end <= start)
            {
                measured.NoPunches = true;
                return measured.Nothing("No matching punches.");
            }

            measured.NoteIf(end - start < measured.Approved, "Reduced to the punched time.");
        }

        // 3. Minimum.
        var minutes = end - start;
        if (minutes < policy.MinMinutes)
        {
            return measured.Nothing($"Below the minimum of {policy.MinMinutes} minutes.");
        }

        // 4. Threshold.
        var threshold = policy.ThresholdMinutes;
        if (threshold > 0)
        {
            if (minutes <= threshold)
            {
                return measured.Nothing($"Within the threshold of {threshold} minutes.");
            }

            if (policy.ThresholdMode == OvertimeThresholdMode.ExcessOnly)
            {
                start += threshold;
                minutes -= threshold;
                measured.NoteIf(true, $"The first {threshold} minutes are not paid.");
            }
        }

        // 5. Rounding: the start stays, the end moves.
        var rounded = Rounded(minutes, policy.RoundingMode, policy.RoundingMinutes);
        measured.NoteIf(rounded != minutes, $"Rounded from {minutes} minutes.");
        minutes = rounded;

        // 6. Caps: what earlier entries and other payslips paid in the week and the month counts.
        var monday = MondayOf(entry.Date);
        var paidInWeek = paid.Where(other => MondayOf(other.Date) == monday).Sum(other => other.Minutes);
        var paidInMonth = paid.Where(other => other.Date.Year == entry.Date.Year && other.Date.Month == entry.Date.Month).Sum(other => other.Minutes);
        minutes = measured.Cut(minutes, policy.DailyCapMinutes, "daily");
        minutes = measured.Cut(minutes, policy.WeeklyCapMinutes - paidInWeek, "weekly");
        minutes = measured.Cut(minutes, policy.MonthlyCapMinutes - paidInMonth, "monthly");
        measured.Start = start;
        measured.Minutes = minutes;
        return measured;
    }

    /// <summary>
    /// The part of the interval inside the punches: those of the date or of the day before (a night shift), whichever overlaps
    /// longer. A check-out at or before the check-in is the next day; a record without both punches is ignored.
    /// </summary>
    private static (int Start, int End) PunchedPart(DateOnly date, int start, int end, IReadOnlyList<OvertimePunches> punches)
    {
        var best = (Start: start, End: start);
        foreach (var offset in new[] { 0, -1 })
        {
            var day = date.AddDays(offset);
            foreach (var punch in punches.Where(punch => punch.Date == day))
            {
                if (punch is not { CheckIn: { } checkIn, CheckOut: { } checkOut })
                {
                    continue;
                }

                var inAt = AttendanceRules.ToMinutes(checkIn);
                var outAt = AttendanceRules.ToMinutes(checkOut);
                if (outAt <= inAt)
                {
                    outAt += MinutesPerDay;
                }

                var from = Math.Max(start, inAt + (offset * MinutesPerDay));
                var to = Math.Min(end, outAt + (offset * MinutesPerDay));
                if (to - from > best.End - best.Start)
                {
                    best = (from, to);
                }
            }
        }

        return best;
    }

    private static int Rounded(int minutes, OvertimeRoundingMode mode, int unit) => mode switch
    {
        OvertimeRoundingMode.Down => minutes / unit * unit,
        OvertimeRoundingMode.Nearest => ((2 * minutes) + unit) / (2 * unit) * unit,
        OvertimeRoundingMode.Up => (minutes + unit - 1) / unit * unit,
        _ => minutes,
    };

    private static DateOnly MondayOf(DateOnly date) => date.AddDays(-(((int)date.DayOfWeek + 6) % 7));

    // ---- Parts, tiers and night (section 5) ----

    private static List<Row> RowsOf(OvertimeEntry entry, Measured measured, OvertimeMonth month, OvertimeDay day, Func<DateOnly, OvertimeDay> dayOf)
    {
        var policy = entry.Policy;
        var start = measured.Start;
        var end = start + measured.Minutes;
        var parts = new List<(OvertimeDayType DayType, int Minutes)>();
        if (policy.SplitAtMidnight && end > MinutesPerDay)
        {
            if (start < MinutesPerDay)
            {
                parts.Add((day.DayType, MinutesPerDay - start));
            }

            parts.Add((dayOf(entry.Date.AddDays(1)).DayType, end - Math.Max(start, MinutesPerDay)));
        }
        else
        {
            parts.Add((day.DayType, measured.Minutes));
        }

        var hourly = HourlyOf(policy, month, day);
        var byDay = !SameForEveryDay(policy);
        var rows = new List<Row>();
        var position = new Dictionary<OvertimeDayType, int>();
        foreach (var (dayType, minutes) in parts)
        {
            var from = position.GetValueOrDefault(dayType);
            var to = from + minutes;
            foreach (var tier in policy.RatesOf(dayType))
            {
                var inTier = Math.Min(to, tier.ToMinutes ?? int.MaxValue) - Math.Max(from, tier.FromMinutes);
                if (inTier <= 0)
                {
                    continue;
                }

                // An amount per day is paid once per entry, kind of day and tier, even when midnight splits the tier in two rows.
                var reachedBefore = rows.Any(row => row.DayType == dayType && row.TierFrom == tier.FromMinutes);
                rows.Add(new Row(
                    OvertimeRowKind.Overtime,
                    byDay ? (int)dayType + 1 : 0,
                    dayType,
                    tier.FromMinutes,
                    tier.RateType,
                    tier.Value,
                    tier.RateType == OvertimeRateType.Multiplier ? hourly : null,
                    inTier,
                    reachedBefore ? 0 : 1,
                    entry.Date,
                    entry.RecordId));
            }

            position[dayType] = to;
        }

        if (policy is { NightStart: { } nightStart, NightEnd: { } nightEnd, NightRateType: { } nightType, NightRateValue: { } nightValue })
        {
            var night = NightMinutes(start, end, nightStart, nightEnd);
            if (night > 0)
            {
                rows.Add(new Row(
                    OvertimeRowKind.NightPremium,
                    NightRank,
                    parts[0].DayType,
                    TierFrom: -1,
                    nightType,
                    nightValue,
                    nightType == OvertimeRateType.Multiplier ? hourly : null,
                    night,
                    1,
                    entry.Date,
                    entry.RecordId));
            }
        }

        return rows;
    }

    /// <summary>Minutes of [start, end) inside the window by the clock; a window whose end is not after its start crosses midnight.</summary>
    private static int NightMinutes(int start, int end, TimeOnly nightStart, TimeOnly nightEnd)
    {
        var from = AttendanceRules.ToMinutes(nightStart);
        var to = AttendanceRules.ToMinutes(nightEnd);
        if (to <= from)
        {
            to += MinutesPerDay;
        }

        var total = 0;
        for (var shift = -MinutesPerDay; shift < end; shift += MinutesPerDay)
        {
            total += Math.Max(0, Math.Min(end, to + shift) - Math.Max(start, from + shift));
        }

        return total;
    }

    private static bool SameForEveryDay(OvertimePolicy policy)
    {
        var normal = Tiers(OvertimeDayType.Normal);
        return Enum.GetValues<OvertimeDayType>().All(dayType => Tiers(dayType).SequenceEqual(normal));

        List<OvertimeRateDetails> Tiers(OvertimeDayType dayType) =>
            [.. policy.RatesOf(dayType).Select(rate => rate.Details with { DayType = OvertimeDayType.Normal })];
    }

    // ---- Hourly rate (section 6) ----

    private static Hourly? HourlyOf(OvertimePolicy policy, OvertimeMonth month, OvertimeDay day)
    {
        var amount = month.BasicSalary;
        if (policy.BaseType == OvertimeBaseType.BasicPlusComponents)
        {
            var selected = policy.ComponentIds;
            amount += month.Components
                .Where(component => selected.Contains(component.Id) && component.IsActive && component.Type == ComponentType.Earning)
                .Sum(component => component.Calculation == CalculationMethod.Fixed ? component.Value : month.BasicSalary * component.Value / 100m);
        }

        var hours = policy.HoursMethod == OvertimeHoursMethod.FromShift && day.ShiftHours is { } shiftHours && shiftHours > 0
            ? shiftHours
            : policy.HoursPerDay;
        return policy.DivisorMethod switch
        {
            OvertimeDivisorMethod.ActualWorkingDays => month.WorkingDays > 0 ? new Hourly(amount, month.WorkingDays * hours) : null,
            OvertimeDivisorMethod.FixedDays => new Hourly(amount, policy.DivisorValue!.Value * hours),
            OvertimeDivisorMethod.FixedMonthlyHours => new Hourly(amount, policy.DivisorValue!.Value),
            OvertimeDivisorMethod.AnnualWeekly => new Hourly(amount * 12m, 52m * policy.DivisorValue!.Value),
            _ => null,
        };
    }

    private static decimal AmountOf(OvertimeRateType type, decimal value, Hourly? hourly, int minutes, int days) => type switch
    {
        OvertimeRateType.Multiplier => hourly is { } rate ? rate.Amount * minutes * value / (rate.Divisor * 60m) : 0m,
        OvertimeRateType.FixedPerHour => value * minutes / 60m,
        _ => value * days,
    };

    // ---- Payslip lines (section 7) ----

    private static List<PayLineResult> LinesOf(List<Row> rows)
    {
        // Rows with the same name, rate and exact hourly rate are one line, rounded once.
        var groups = new List<List<Row>>();
        foreach (var row in rows)
        {
            var group = groups.Find(other => other[0].Rank == row.Rank
                && other[0].RateType == row.RateType
                && other[0].Value == row.Value
                && SameHourly(other[0].Hourly, row.Hourly));
            if (group is null)
            {
                groups.Add([row]);
            }
            else
            {
                group.Add(row);
            }
        }

        return [.. groups
            .OrderBy(group => group[0].Rank)
            .ThenBy(group => group[0].RateType)
            .ThenBy(group => group[0].Value)
            .ThenBy(group => group[0].Date)
            .ThenBy(group => group[0].RecordId)
            .ThenBy(group => group[0].Hourly is { } hourly ? hourly.Amount / hourly.Divisor : -1m)
            .Select(LineOf)
            .Where(line => line.Amount != 0)];
    }

    private static PayLineResult LineOf(List<Row> group)
    {
        var first = group[0];
        var minutes = group.Sum(row => row.Minutes);
        var days = group.Sum(row => row.Days);
        var amount = AmountOf(first.RateType, first.Value, first.Hourly, minutes, days);
        var value = first.Value.ToString("0.####", CultureInfo.InvariantCulture);
        var hours = PayrollRules.Plain(PayrollRules.Round2(minutes / 60m));
        var basis = first.RateType switch
        {
            OvertimeRateType.Multiplier =>
                $"{hours} h × {PayrollRules.Plain(PayrollRules.Round2(first.Hourly is { } hourly ? hourly.Amount / hourly.Divisor : 0m))} × {value}",
            OvertimeRateType.FixedPerHour => $"{hours} h × {value}",
            _ => $"{days.ToString(CultureInfo.InvariantCulture)} day(s) × {value}",
        };
        return new PayLineResult(PayrollRules.OvertimeCode, NameOf(first.Rank), PayrollRules.Round2(amount), basis);
    }

    private static string NameOf(int rank) => rank switch
    {
        0 => LineName,
        (int)OvertimeDayType.Normal + 1 => "Overtime – Normal day",
        (int)OvertimeDayType.RestDay + 1 => "Overtime – Rest day",
        (int)OvertimeDayType.PublicHoliday + 1 => "Overtime – Public holiday",
        (int)OvertimeDayType.CompanyHoliday + 1 => "Overtime – Company holiday",
        _ => NightLineName,
    };

    private static bool SameHourly(Hourly? left, Hourly? right) =>
        left is { } a && right is { } b ? a.Amount * b.Divisor == b.Amount * a.Divisor : left is null && right is null;

    private static decimal Round4(decimal value) => Math.Round(value, 4, MidpointRounding.AwayFromZero);

    /// <summary>An exact hourly rate: <paramref name="Amount"/> / <paramref name="Divisor"/>, never rounded.</summary>
    private readonly record struct Hourly(decimal Amount, decimal Divisor);

    /// <param name="Rank">The order of the line name: 0 for the common name, then the kinds of day, then the night premium.</param>
    /// <param name="Days">1 when the row counts as a day of an amount per day.</param>
    private sealed record Row(
        OvertimeRowKind Kind,
        int Rank,
        OvertimeDayType DayType,
        int TierFrom,
        OvertimeRateType RateType,
        decimal Value,
        Hourly? Hourly,
        int Minutes,
        int Days,
        DateOnly Date,
        int RecordId)
    {
        public bool HasNoHourly => RateType == OvertimeRateType.Multiplier && Hourly is null;
    }

    /// <summary>The paid interval of an entry and why it differs from the approved one.</summary>
    private sealed class Measured
    {
        private readonly List<string> notes = [];

        public int Approved { get; init; }

        public int Start { get; set; }

        public int Minutes { get; set; }

        public bool NotEligible { get; set; }

        public bool NoPunches { get; set; }

        public int OverCap { get; private set; }

        public string? Note => notes.Count == 0 ? null : string.Join(' ', notes);

        public void NoteIf(bool condition, string note)
        {
            if (condition)
            {
                notes.Add(note);
            }
        }

        public Measured Nothing(string note)
        {
            notes.Add(note);
            Minutes = 0;
            return this;
        }

        /// <summary>Cuts the end of the interval to what the cap leaves; null is no cap.</summary>
        public int Cut(int minutes, int? left, string cap)
        {
            var kept = Math.Min(minutes, Math.Max(0, left ?? int.MaxValue));
            NoteIf(kept < minutes, $"Over the {cap} cap.");
            OverCap += minutes - kept;
            return kept;
        }
    }
}
