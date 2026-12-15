using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Attendance;

/// <summary>
/// Loads what <see cref="ShiftSchedule"/> needs for a set of employees, set-based: their timeline rows (applied and scheduled)
/// that start on or before a date in one query, the rotation patterns those rows name (with their steps) in one query, and the
/// shifts (passed in by a caller that already holds them, otherwise one query). Never one query per employee or per day.
/// </summary>
internal sealed class ShiftScheduleLoader(
    IRepository<EmployeeShiftAssignment> rows,
    IRepository<RotationPattern> patterns,
    IRepository<Shift> shifts,
    IBusinessWeek week)
{
    public Task<EmployeeSchedules> LoadAsync(int employeeId, DateOnly until, CancellationToken cancellationToken) =>
        LoadAsync([employeeId], until, cancellationToken);

    /// <param name="employeeIds">The employees; none gives an empty timeline (the catalog still holds the shifts).</param>
    /// <param name="until">The last date asked about: rows starting later never decide a day up to it.</param>
    /// <param name="cancellationToken">Cancels the queries.</param>
    /// <param name="knownShifts">Every shift, when the caller already read them.</param>
    public async Task<EmployeeSchedules> LoadAsync(
        IReadOnlyCollection<int> employeeIds,
        DateOnly until,
        CancellationToken cancellationToken,
        IReadOnlyList<Shift>? knownShifts = null)
    {
        var ids = employeeIds.Distinct().ToArray();
        IReadOnlyList<EmployeeShiftAssignment> timeline = ids.Length == 0
            ? []
            : await rows.ListAsync(row => ids.Contains(row.EmployeeId) && row.EffectiveFrom <= until, cancellationToken);
        var allShifts = knownShifts ?? await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken);
        return new EmployeeSchedules(timeline.ToLookup(row => row.EmployeeId), await CatalogAsync(timeline, allShifts, cancellationToken));
    }

    /// <summary>A catalog of every shift and of the patterns <paramref name="timeline"/> names (one query, none when no row is a rotation).</summary>
    public async Task<ShiftCatalog> CatalogAsync(
        IEnumerable<EmployeeShiftAssignment> timeline,
        IReadOnlyList<Shift> allShifts,
        CancellationToken cancellationToken)
    {
        var patternIds = timeline.Where(row => row.RotationPatternId is not null).Select(row => row.RotationPatternId!.Value).Distinct().ToArray();
        IReadOnlyList<RotationPattern> named = patternIds.Length == 0
            ? []
            : await patterns.ListAsync(pattern => patternIds.Contains(pattern.Id), cancellationToken);
        return new ShiftCatalog(allShifts, named, week.WeekendDays);
    }
}

/// <summary>The loaded timelines of some employees and the catalog they need: answers <see cref="ShiftSchedule.DayOn"/> without another query.</summary>
internal sealed class EmployeeSchedules(ILookup<int, EmployeeShiftAssignment> timelines, ShiftCatalog catalog)
{
    public ShiftCatalog Catalog => catalog;

    /// <summary>The employee's scheduled day; the employee must be one of those loaded and the date no later than the loaded one.</summary>
    public ScheduledDay DayOf(Employee employee, DateOnly date) => DayOf(employee.Id, employee.ShiftId, date);

    public ScheduledDay DayOf(int employeeId, int? currentShiftId, DateOnly date) =>
        ShiftSchedule.DayOn(date, currentShiftId, timelines[employeeId], catalog);

    /// <summary>The shift of the day, or null (none, or a rotation's days off).</summary>
    public Shift? ShiftOf(ScheduledDay day) => catalog.ShiftOf(day);
}
