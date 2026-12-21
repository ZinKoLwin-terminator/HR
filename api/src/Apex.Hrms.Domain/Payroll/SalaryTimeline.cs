namespace Apex.Hrms.Domain.Payroll;

/// <summary>
/// The days of a period one basic salary is in force, with the unpaid leave and the absent days (in half days) that fall on them.
/// </summary>
public sealed record SalaryPart(
    decimal BasicSalary,
    DateOnly From,
    DateOnly To,
    decimal UnpaidLeaveDays = 0m,
    decimal AbsentDays = 0m);

/// <summary>Which salary assignment of an employee is in force on a day, and how a salary change splits a period.</summary>
public static class SalaryTimeline
{
    /// <summary>
    /// The assignment in force on <paramref name="date"/>. Days before the first assignment count as that one (an employee who got
    /// the first salary some days after joining is paid it from joining); null without any assignment.
    /// </summary>
    /// <param name="newestFirst">The assignments of one employee, newest first.</param>
    /// <param name="date">The day.</param>
    public static SalaryAssignment? On(IReadOnlyList<SalaryAssignment> newestFirst, DateOnly date) =>
        newestFirst.FirstOrDefault(assignment => assignment.EffectiveFrom <= date)
        ?? (newestFirst.Count == 0 ? null : newestFirst[^1]);

    /// <summary>
    /// The salaries of the period, in order: one part when the basic salary does not change on a day the employee is employed,
    /// otherwise one part per salary (raised on the 15th: the 1st to the 14th, and the 15th to the last day). The parts cover the
    /// whole period; an assignment with the same basic salary (only the structure changes) starts no part. Empty without an assignment.
    /// </summary>
    /// <param name="newestFirst">The assignments of one employee, newest first.</param>
    /// <param name="periodStart">The first day of the period.</param>
    /// <param name="periodEnd">The last day of the period.</param>
    /// <param name="joiningDate">The first day employed.</param>
    /// <param name="exitDate">The last day employed, or null.</param>
    public static IReadOnlyList<SalaryPart> PartsOf(
        IReadOnlyList<SalaryAssignment> newestFirst,
        DateOnly periodStart,
        DateOnly periodEnd,
        DateOnly joiningDate,
        DateOnly? exitDate)
    {
        var from = joiningDate > periodStart ? joiningDate : periodStart;
        var to = exitDate is { } exit && exit < periodEnd ? exit : periodEnd;
        if (On(newestFirst, from) is not { } first)
        {
            return [];
        }

        var parts = new List<SalaryPart> { new(first.BasicSalary, periodStart, periodEnd) };
        foreach (var change in newestFirst
            .Where(assignment => assignment.EffectiveFrom > from && assignment.EffectiveFrom <= to)
            .OrderBy(assignment => assignment.EffectiveFrom))
        {
            if (change.BasicSalary != parts[^1].BasicSalary)
            {
                parts[^1] = parts[^1] with { To = change.EffectiveFrom.AddDays(-1) };
                parts.Add(new SalaryPart(change.BasicSalary, change.EffectiveFrom, periodEnd));
            }
        }

        return parts;
    }
}
