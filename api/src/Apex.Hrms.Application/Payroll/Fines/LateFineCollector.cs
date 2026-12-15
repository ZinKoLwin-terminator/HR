using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Fines;

/// <summary>Reads what the fines of a period need, once for everybody.</summary>
internal sealed class LateFineCollector(
    IRepository<AttendanceRecord> records,
    IRepository<AttendanceAdjustment> adjustments,
    IRepository<Shift> shifts,
    IRepository<Holiday> holidays,
    IRepository<LeaveApplication> leaves,
    ShiftScheduleLoader schedules)
{
    public async Task<LateFineDays> LoadAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        var late = await records.ListAsync(
            record => record.Date >= from
                && record.Date <= to
                && record.LateMinutes > 0
                && (record.Status == AttendanceStatus.Late || record.Status == AttendanceStatus.HalfDay),
            cancellationToken);
        var pending = await adjustments.ListAsync(
            request => request.Status == ApprovalStatus.Pending && request.Date >= from && request.Date <= to,
            cancellationToken);
        var allShifts = await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken);
        var daysOff = await holidays.ListAsync(holiday => holiday.Date >= from && holiday.Date <= to, cancellationToken);
        var approved = await leaves.ListAsync(
            leave => leave.Status == LeaveStatus.Approved && leave.StartDate <= to && leave.EndDate >= from,
            cancellationToken);
        // The schedules of the late employees: on a rotation the cycle step, not the weekday, says whether the day was worked.
        var schedule = await schedules.LoadAsync(late.Select(record => record.EmployeeId).ToList(), to, cancellationToken, allShifts);
        return new LateFineDays(late, pending, allShifts, daysOff, approved, schedule);
    }
}

/// <summary>Which days of an employee are late for fines and which of them are disputed.</summary>
internal sealed class LateFineDays(
    IReadOnlyList<AttendanceRecord> late,
    IReadOnlyList<AttendanceAdjustment> pending,
    IReadOnlyList<Shift> shifts,
    IReadOnlyList<Holiday> holidays,
    IReadOnlyList<LeaveApplication> leaves,
    EmployeeSchedules schedule)
{
    private readonly ILookup<int, AttendanceRecord> lateByEmployee = late.ToLookup(record => record.EmployeeId);
    private readonly ILookup<int, LeaveApplication> leavesByEmployee = leaves.ToLookup(leave => leave.EmployeeId);
    private readonly HashSet<(int EmployeeId, DateOnly Date)> disputed = [.. pending.Select(request => (request.EmployeeId, request.Date))];
    /// <summary>
    /// The late days from <paramref name="from"/> to <paramref name="to"/>. Left out: days whose status is not a late one (approved
    /// as Present, for example), days off (a weekday the record's shift does not work; on a rotation, the cycle's days off, while
    /// its working days are fined whatever the weekday), and days of approved leave; after morning leave, late counts from the second half of
    /// the shift. Half-day leave without its half is left out too, with a note.
    /// </summary>
    public (IReadOnlyList<LateDay> Days, IReadOnlyList<string> Notes) Of(Employee employee, DateOnly from, DateOnly to)
    {
        var employeeId = employee.Id;
        var companyId = employee.CompanyId;
        var days = new List<LateDay>();
        var notes = new List<string>();
        foreach (var record in lateByEmployee[employeeId].Where(record => record.Date >= from && record.Date <= to).OrderBy(record => record.Date))
        {
            var shift = shifts.FirstOrDefault(candidate => candidate.Id == record.ShiftId);
            if (holidays.Any(holiday => holiday.Date == record.Date && holiday.AppliesToCompany(companyId))
                || schedule.DayOf(employee, record.Date).WorksWith(shift, record.Date) == false)
            {
                continue;
            }

            var minutes = record.LateMinutes;
            var leave = leavesByEmployee[employeeId].FirstOrDefault(item => item.StartDate <= record.Date && item.EndDate >= record.Date);
            if (leave is { HalfDay: false })
            {
                continue;
            }

            if (leave is { HalfDayPeriod: null })
            {
                notes.Add($"{record.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}: half-day leave {leave.ApplicationNo} does not say which half, so the day is not fined.");
                continue;
            }

            if (leave is not null && shift is not null && record.CheckIn is { } arrival)
            {
                minutes = AttendanceRules.LateMinutesFor(shift.Rules, arrival, leave.HalfDayPeriod);
            }

            if (minutes > 0)
            {
                days.Add(new LateDay(record.Date, minutes));
            }
        }

        return (days, notes);
    }

    public bool IsDisputed(int employeeId, DateOnly date) => disputed.Contains((employeeId, date));
}
