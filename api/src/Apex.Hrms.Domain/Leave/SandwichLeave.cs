namespace Apex.Hrms.Domain.Leave;

/// <summary>Leave of one employee as the sandwich rule sees it. A request that is not saved yet has the application id 0.</summary>
public sealed record SandwichLeaveSpan(int ApplicationId, DateOnly StartDate, DateOnly EndDate, bool HalfDay);

/// <summary>A day of leave the rule makes unpaid.</summary>
public sealed record SandwichDay(int ApplicationId, DateOnly Date);

/// <summary>
/// Works out which days of leave a <see cref="SandwichLeaveRule"/> makes unpaid. Weekend days and holidays in a row are one block
/// of days off. When the last working day before a block and the first one after it are both whole days of leave, those two days
/// are unpaid; the days off themselves and the other days of the leave are not. Separate requests count together.
/// </summary>
public static class SandwichLeave
{
    /// <param name="rule">The rule of the employee's company; null changes nothing.</param>
    /// <param name="leaves">
    /// The employee's leave of the types the rule covers (<see cref="LeaveType.SandwichRule"/>). It must include the requests next
    /// to each other, or a side, or the exemption for long leave, is missed.
    /// </param>
    /// <param name="weekendDays">The weekend days of the configuration.</param>
    /// <param name="holidays">The holidays of the employee's company, over the whole range of the leave.</param>
    /// <param name="workedDays">The dates the employee checked in. Days off with work on any of them do not count.</param>
    /// <returns>The unpaid days by date, each once.</returns>
    public static IReadOnlyList<SandwichDay> UnpaidDays(
        SandwichLeaveRule? rule,
        IEnumerable<SandwichLeaveSpan> leaves,
        IReadOnlySet<DayOfWeek> weekendDays,
        IReadOnlySet<DateOnly> holidays,
        IReadOnlySet<DateOnly> workedDays)
    {
        if (rule is null)
        {
            return [];
        }

        bool IsOff(DateOnly day) => weekendDays.Contains(day.DayOfWeek) || holidays.Contains(day);

        var applicationByDay = ApplicationByDay(leaves, IsOff);
        var unpaid = new SortedSet<DateOnly>();
        foreach (var run in RunsOf([.. applicationByDay.Keys], IsOff))
        {
            if (run.Count >= rule.ExemptFromDays)
            {
                continue;
            }

            foreach (var (before, after) in run.Zip(run.Skip(1)))
            {
                var firstOff = before.AddDays(1);
                if (firstOff == after)
                {
                    continue;
                }

                var daysOff = Enumerable.Range(0, after.DayNumber - firstOff.DayNumber).Select(firstOff.AddDays).ToList();
                if (rule.Covers(firstOff, daysOff.Any(holidays.Contains)) && !daysOff.Any(workedDays.Contains))
                {
                    unpaid.Add(before);
                    unpaid.Add(after);
                }
            }
        }

        return [.. unpaid.Select(day => new SandwichDay(applicationByDay[day], day))];
    }

    /// <summary>
    /// The applications in a row with <paramref name="target"/>: only days off lie between them, directly or through other leave.
    /// Approving or cancelling the target can change the unpaid days of these and of no others.
    /// </summary>
    public static IReadOnlySet<int> ConnectedTo(
        SandwichLeaveSpan target,
        IEnumerable<SandwichLeaveSpan> others,
        IReadOnlySet<DayOfWeek> weekendDays,
        IReadOnlySet<DateOnly> holidays)
    {
        bool IsOff(DateOnly day) => weekendDays.Contains(day.DayOfWeek) || holidays.Contains(day);

        var applicationByDay = ApplicationByDay([.. others, target], IsOff);
        return RunsOf([.. applicationByDay.Keys], IsOff)
            .Select(run => run.Select(day => applicationByDay[day]).ToHashSet())
            .Where(ids => ids.Contains(target.ApplicationId))
            .SelectMany(ids => ids)
            .Where(id => id != target.ApplicationId)
            .ToHashSet();
    }

    /// <summary>The working days of whole-day leave. A half day is no side: the employee worked next to the days off.</summary>
    private static SortedDictionary<DateOnly, int> ApplicationByDay(IEnumerable<SandwichLeaveSpan> leaves, Func<DateOnly, bool> isOff)
    {
        var applicationByDay = new SortedDictionary<DateOnly, int>();
        foreach (var leave in leaves.Where(leave => !leave.HalfDay))
        {
            for (var day = leave.StartDate; day <= leave.EndDate; day = day.AddDays(1))
            {
                if (!isOff(day))
                {
                    applicationByDay[day] = leave.ApplicationId;
                }
            }
        }

        return applicationByDay;
    }

    /// <summary>Splits days of leave into runs with only days off between them.</summary>
    private static List<List<DateOnly>> RunsOf(IReadOnlyList<DateOnly> days, Func<DateOnly, bool> isOff)
    {
        var runs = new List<List<DateOnly>>();
        foreach (var day in days)
        {
            if (runs.Count > 0 && OnlyDaysOffBetween(runs[^1][^1], day, isOff))
            {
                runs[^1].Add(day);
            }
            else
            {
                runs.Add([day]);
            }
        }

        return runs;
    }

    private static bool OnlyDaysOffBetween(DateOnly from, DateOnly to, Func<DateOnly, bool> isOff)
    {
        for (var day = from.AddDays(1); day < to; day = day.AddDays(1))
        {
            if (!isOff(day))
            {
                return false;
            }
        }

        return true;
    }
}
