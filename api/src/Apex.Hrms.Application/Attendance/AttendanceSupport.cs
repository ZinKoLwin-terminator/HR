using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Attendance;

/// <summary>Finds the shift an employee works, the record of an employee's day, and what the calendar and leave say about it.</summary>
internal sealed class AttendanceLookup(
    IRepository<Shift> shifts,
    IRepository<AttendanceRecord> records,
    IRepository<Holiday> holidays,
    IRepository<LeaveApplication> leave,
    ShiftScheduleLoader schedules)
{
    /// <summary>True when the employee has approved whole-day leave on the date (half-day leave does not count).</summary>
    public Task<bool> IsOnFullDayLeaveAsync(int employeeId, DateOnly date, CancellationToken cancellationToken) =>
        leave.AnyAsync(FullDayLeaveOn(date).And(application => application.EmployeeId == employeeId), cancellationToken);

    /// <summary>The employees among <paramref name="employeeIds"/> with approved whole-day leave on the date, in one query.</summary>
    public async Task<IReadOnlySet<int>> OnFullDayLeaveAsync(IReadOnlyCollection<int> employeeIds, DateOnly date, CancellationToken cancellationToken)
    {
        if (employeeIds.Count == 0)
        {
            return new HashSet<int>();
        }

        var ids = employeeIds.ToArray();
        var found = await leave.ListAsync(FullDayLeaveOn(date).And(application => ids.Contains(application.EmployeeId)), cancellationToken);
        return found.Select(application => application.EmployeeId).ToHashSet();
    }

    /// <summary>
    /// The shift a day without a record is judged by, as a punch on that day would open it: the shift the employee's schedule
    /// gives the date (a fixed shift or a rotation step, <see cref="ShiftScheduleLoader"/>), else (a rotation's days off, no
    /// shift) the employee's current one, resolved like <see cref="ShiftForAsync"/> (the first shift when none applies). Null only
    /// when no shift exists at all.
    /// </summary>
    public async Task<Shift?> ShiftOnAsync(Employee employee, DateOnly date, CancellationToken cancellationToken)
    {
        var day = (await schedules.LoadAsync(employee.Id, date, cancellationToken)).DayOf(employee, date);
        return await ShiftForAsync(day.ShiftId ?? employee.ShiftId, cancellationToken);
    }

    /// <summary>
    /// The shift each employee's day is judged by, set-based: the shift of the day's record when <paramref name="dayRecords"/>
    /// holds one for the employee (as a single request does), otherwise the shift a punch would open the day with
    /// (<see cref="ShiftOnAsync"/>). The value is null only when no shift exists at all.
    /// </summary>
    public async Task<IReadOnlyDictionary<int, Shift?>> ShiftsForDayAsync(
        IReadOnlyCollection<Employee> people,
        DateOnly date,
        IReadOnlyDictionary<int, AttendanceRecord> dayRecords,
        CancellationToken cancellationToken)
    {
        var all = await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken);
        var loaded = await schedules.LoadAsync(people.Select(employee => employee.Id).ToArray(), date, cancellationToken, all);
        var byId = all.ToDictionary(shift => shift.Id);
        var fallback = all.Count == 0 ? null : all[0];
        return people.ToDictionary(
            employee => employee.Id,
            employee =>
            {
                var shiftId = dayRecords.TryGetValue(employee.Id, out var record)
                    ? record.ShiftId
                    : loaded.DayOf(employee, date).ShiftId ?? employee.ShiftId;
                return shiftId is { } id && byId.TryGetValue(id, out var shift) ? shift : fallback;
            });
    }

    /// <summary>
    /// Holiday when att.Holiday has a holiday on the date that applies to the employee's company (one for every company or
    /// for that company), Weekend when the day is not a working day of the employee's schedule (<paramref name="isWorkDay"/>: a
    /// weekday the shift does not work, or a rotation's days off), otherwise null.
    /// </summary>
    public async Task<AttendanceStatus?> CalendarDayAsync(int companyId, bool isWorkDay, DateOnly date, CancellationToken cancellationToken)
    {
        if (await holidays.AnyAsync(Holiday.AppliesTo(companyId).And(holiday => holiday.Date == date), cancellationToken))
        {
            return AttendanceStatus.Holiday;
        }

        return isWorkDay ? null : AttendanceStatus.Weekend;
    }

    /// <summary>
    /// The calendar day of an existing record that keeps the shift it was opened with (<paramref name="recordShift"/>): on a
    /// rotation the cycle step of the date decides whether it is a working day; otherwise the weekdays of the record's shift do,
    /// as before rotations existed (<see cref="ScheduledDay.WorksWith"/>).
    /// </summary>
    public async Task<AttendanceStatus?> CalendarDayAsync(Employee employee, Shift recordShift, DateOnly date, CancellationToken cancellationToken)
    {
        var day = (await schedules.LoadAsync(employee.Id, date, cancellationToken)).DayOf(employee, date);
        return await CalendarDayAsync(employee.CompanyId, day.WorksWith(recordShift, date) ?? day.IsWorkDay, date, cancellationToken);
    }

    /// <summary>The half of the day the employee has approved half-day leave on; null when none (or recorded without its half).</summary>
    public async Task<HalfDayPeriod?> LeaveHalfAsync(int employeeId, DateOnly date, CancellationToken cancellationToken)
    {
        var halves = await leave.ListAsync(
            application => application.EmployeeId == employeeId
                && application.Status == LeaveStatus.Approved
                && application.HalfDay
                && application.StartDate <= date
                && application.EndDate >= date,
            cancellationToken);
        return halves.Count == 0 ? null : halves[0].HalfDayPeriod;
    }

    /// <summary>
    /// The employee's own shift, or the first shift (lowest id) when the employee has none or it no longer exists, as the
    /// frontend's mock does. Null only when no shift exists at all.
    /// </summary>
    public async Task<Shift?> ShiftForAsync(int? shiftId, CancellationToken cancellationToken)
    {
        if (shiftId is { } id
            && await shifts.FindAsync(id, Predicates.Always<Shift>(), cancellationToken) is { } own)
        {
            return own;
        }

        var all = await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken);
        return all.Count == 0 ? null : all[0];
    }

    /// <summary>The record of the day, tracked so that it can be changed; null when the employee has none that day.</summary>
    public async Task<AttendanceRecord?> RecordOfAsync(int employeeId, DateOnly date, CancellationToken cancellationToken)
    {
        var found = await records.ListAsync(record => record.EmployeeId == employeeId && record.Date == date, cancellationToken);
        return found.Count == 0 ? null : await records.FindAsync(found[0].Id, cancellationToken);
    }

    /// <summary>The records of the employees on the date (read only), by employee: at most one each.</summary>
    public async Task<IReadOnlyDictionary<int, AttendanceRecord>> RecordsOnAsync(
        IReadOnlyCollection<int> employeeIds,
        DateOnly date,
        CancellationToken cancellationToken)
    {
        if (employeeIds.Count == 0)
        {
            return new Dictionary<int, AttendanceRecord>();
        }

        var ids = employeeIds.ToArray();
        var found = await records.ListAsync(record => record.Date == date && ids.Contains(record.EmployeeId), cancellationToken);
        return found.GroupBy(record => record.EmployeeId).ToDictionary(group => group.Key, group => group.First());
    }

    private static Expression<Func<LeaveApplication, bool>> FullDayLeaveOn(DateOnly date) =>
        application => application.Status == LeaveStatus.Approved
            && !application.HalfDay
            && application.StartDate <= date
            && application.EndDate >= date;
}

/// <summary>Who is acting, taken from the signed-in user.</summary>
internal static class AttendanceActors
{
    public static Result<ApprovalActor> ActorOf(ICurrentUser user) =>
        user is { IsAuthenticated: true, UserId: not null }
            ? Result.Success(new ApprovalActor(user.UserId, user.EmployeeId, user.DisplayName))
            : Result.Failure<ApprovalActor>(AppError.Unauthorized("Sign in to act on an attendance request."));

    public static string FullName(Employee employee) => $"{employee.FirstName} {employee.LastName}";
}
