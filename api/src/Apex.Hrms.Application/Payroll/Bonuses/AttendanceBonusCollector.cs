using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Bonuses;

/// <summary>
/// Reads what the attendance bonus of a month needs, once for everybody (like <c>LateFineCollector</c>). Payroll reads the same month
/// for the absence deduction (<c>PayrollProcessor</c>), so both count absent days alike.
/// </summary>
internal sealed class AttendanceBonusCollector(
    IRepository<AttendanceRecord> records,
    IRepository<AttendanceAdjustment> adjustments,
    IRepository<Shift> shifts,
    IRepository<Holiday> holidays,
    IRepository<LeaveApplication> leaves,
    IRepository<EmployeeShiftAssignment> timelines,
    ShiftScheduleLoader schedules)
{
    public async Task<AttendanceBonusMonth> LoadAsync(DateOnly monthStart, DateOnly lastCountedDay, CancellationToken cancellationToken)
    {
        var monthEnd = monthStart.AddMonths(1).AddDays(-1);
        var monthRecords = await records.ListAsync(record => record.Date >= monthStart && record.Date <= monthEnd, cancellationToken);
        var pending = await adjustments.ListAsync(
            request => request.Status == ApprovalStatus.Pending && request.Date >= monthStart && request.Date <= monthEnd,
            cancellationToken);
        var allShifts = await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken);
        var daysOff = await holidays.ListAsync(holiday => holiday.Date >= monthStart && holiday.Date <= monthEnd, cancellationToken);
        var monthLeaves = await leaves.ListAsync(
            leave => (leave.Status == LeaveStatus.Approved || leave.Status == LeaveStatus.Submitted)
                && leave.StartDate <= monthEnd
                && leave.EndDate >= monthStart,
            cancellationToken);

        // As payroll overtime: applied and scheduled rows that start by the end of the month.
        var rows = await timelines.ListAsync(row => row.EffectiveFrom <= monthEnd, cancellationToken);

        // Every shift, the rotation patterns those rows name and the business weekend, once for the whole month (the loader reads the
        // patterns with their steps in one query, none when no row is a rotation).
        var catalog = await schedules.CatalogAsync(rows, allShifts, cancellationToken);
        return new AttendanceBonusMonth(
            new AttendanceBonusCalendar(monthStart, lastCountedDay, catalog.Shifts, daysOff, catalog.WeekendDays, [.. catalog.Patterns.Values]),
            catalog,
            monthRecords.ToLookup(record => record.EmployeeId),
            monthLeaves.Where(leave => leave.Status == LeaveStatus.Approved).ToLookup(leave => leave.EmployeeId),
            rows.ToLookup(row => row.EmployeeId),
            PendingDates(pending, monthLeaves.Where(leave => leave.Status == LeaveStatus.Submitted)));
    }

    private static HashSet<(int EmployeeId, DateOnly Date)> PendingDates(
        IEnumerable<AttendanceAdjustment> pending,
        IEnumerable<LeaveApplication> submitted)
    {
        var dates = pending.Select(request => (request.EmployeeId, request.Date)).ToHashSet();
        foreach (var leave in submitted)
        {
            if (leave is { StartDate: { } start, EndDate: { } end })
            {
                for (var date = start; date <= end; date = date.AddDays(1))
                {
                    dates.Add((leave.EmployeeId, date));
                }
            }
        }

        return dates;
    }
}

/// <summary>The month the attendance bonus is worked out for, and what every employee's count reads.</summary>
internal sealed class AttendanceBonusMonth(
    AttendanceBonusCalendar calendar,
    ShiftCatalog catalog,
    ILookup<int, AttendanceRecord> records,
    ILookup<int, LeaveApplication> approvedLeaves,
    ILookup<int, EmployeeShiftAssignment> timelines,
    HashSet<(int EmployeeId, DateOnly Date)> pending)
{
    public AttendanceBonusCalendar Calendar => calendar;

    public BonusCount CountOf(Employee employee) => AttendanceBonusDays.Count(
        new AttendanceBonusPerson(
            employee.CompanyId,
            employee.JoiningDate,
            employee.ExitDate,
            employee.ShiftId,
            [.. timelines[employee.Id]],
            [.. records[employee.Id]],
            [.. approvedLeaves[employee.Id]]),
        calendar,
        catalog);

    /// <summary>A pending attendance adjustment or leave request touches a day that counted as absent.</summary>
    public bool IsDisputed(int employeeId, BonusCount count) => DisputedDates(employeeId, count).Count > 0;

    /// <summary>The days counted as absent that a pending attendance adjustment or leave request touches, in order.</summary>
    public IReadOnlyList<DateOnly> DisputedDates(int employeeId, BonusCount count) =>
        [.. count.AbsentDates.Where(date => pending.Contains((employeeId, date))).Order()];
}
