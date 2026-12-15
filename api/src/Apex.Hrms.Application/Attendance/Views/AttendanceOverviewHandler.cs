using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Attendance.Views;

public interface IAttendanceOverviewHandler
{
    /// <summary>The overview of <c>GET /api/attendance/overview</c>, with a trend of <see cref="AttendanceOverviewHandler.TrendDays"/> days.</summary>
    Task<Result<AttendanceOverviewDto>> HandleAsync(DateOnly overviewDay, int? branchId, CancellationToken cancellationToken);

    /// <summary>
    /// The same overview with a trend of <paramref name="trendDays"/> calendar days ending on the date (1 to
    /// <see cref="AttendanceOverviewHandler.MaxTrendDays"/>). The main dashboard looks further back than the attendance screen.
    /// </summary>
    Task<Result<AttendanceOverviewDto>> HandleAsync(DateOnly overviewDay, int? branchId, int trendDays, CancellationToken cancellationToken);
}

/// <summary>
/// The day-level attendance dashboard. Records exist only for days someone punched, so the day is built from the
/// employees expected to work, not from the records alone:
/// <list type="bullet">
/// <item>Expected: employed on the date (joined, not yet exited), in the branch when one is given, on a working day of their
/// schedule (<see cref="ShiftSchedule"/>: a working weekday of the shift in force, or a working step of their rotation), and the
/// date is not a holiday that applies to them (one for every company or for their company).</item>
/// <item>The status of an employee with a record is the record's status (a Weekend or Holiday record that nobody worked is not counted).</item>
/// <item>Without a record: On Leave when approved whole-day leave covers the date, otherwise Absent. A future date has no absences:
/// nothing is counted for it. For today, "absent" means "has not checked in yet".</item>
/// <item>The late and absent lists carry the check-in, the late minutes and the start and end of the shift used for the day
/// (the record's shift, else the scheduled one). The on-leave list holds those on leave (the leave type of the approved leave
/// covering the date, or "On leave" when only the record says so), then those on a half day (the record's remarks, or its
/// times).</item>
/// <item>The trend is exactly the <see cref="TrendDays"/> calendar days ending on the date, oldest first, including days nobody
/// was scheduled (all zeros). Its Present excludes half days, which are counted apart.</item>
/// </list>
/// </summary>
internal sealed class AttendanceOverviewHandler(
    IRepository<Employee> employees,
    Apex.Hrms.Application.Security.SelfService self,
    IAccessScope<Employee> scope,
    ICurrentUser user,
    IRepository<Department> departments,
    IRepository<Shift> shifts,
    ShiftScheduleLoader schedules,
    IRepository<AttendanceRecord> records,
    IRepository<Holiday> holidays,
    IRepository<LeaveApplication> leave,
    IRepository<LeaveType> leaveTypes,
    IClock clock) : IAttendanceOverviewHandler
{
    public const int TrendDays = 14;
    public const int MaxTrendDays = 62;
    public const int ExceptionLimit = 8;

    public const string LeaveKind = "Leave";
    public const string HalfDayKind = "HalfDay";

    private enum Outcome
    {
        None,
        Present,
        Late,
        HalfDay,
        Absent,
        OnLeave,
    }

    public Task<Result<AttendanceOverviewDto>> HandleAsync(DateOnly overviewDay, int? branchId, CancellationToken cancellationToken) =>
        HandleAsync(overviewDay, branchId, TrendDays, cancellationToken);

    public async Task<Result<AttendanceOverviewDto>> HandleAsync(
        DateOnly overviewDay,
        int? branchId,
        int trendDays,
        CancellationToken cancellationToken)
    {
        var date = overviewDay;
        var from = date.AddDays(-(Math.Clamp(trendDays, 1, MaxTrendDays) - 1));
        var predicate = scope.PredicateFor(user)
            .And(self.Rows<Employee>("attendance", ids => employee => ids.Contains(employee.Id)))
            .And(employee => employee.JoiningDate <= date && (employee.ExitDate == null || employee.ExitDate >= date));
        if (branchId is { } branch)
        {
            predicate = predicate.And(employee => employee.BranchId == branch);
        }

        var people = await employees.ListAsync(predicate, cancellationToken);
        var shiftList = await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken);
        var fallback = shiftList.Count == 0 ? null : shiftList[0];
        var shiftById = shiftList.ToDictionary(shift => shift.Id);
        var departmentNames = (await departments.ListAsync(Predicates.Always<Department>(), cancellationToken))
            .ToDictionary(department => department.Id, department => department.Name);

        var ids = people.Select(employee => employee.Id).ToList();
        var recordList = ids.Count == 0
            ? []
            : await records.ListAsync(r => r.Date >= from && r.Date <= date && ids.Contains(r.EmployeeId), cancellationToken);
        var recordByDay = recordList.ToDictionary(record => (record.EmployeeId, record.Date));
        var holidaysByDate = (await holidays.ListAsync(h => h.Date >= from && h.Date <= date, cancellationToken))
            .ToLookup(holiday => holiday.Date);
        var leaves = ids.Count == 0
            ? []
            : await leave.ListAsync(
                a => a.Status == LeaveStatus.Approved && !a.HalfDay && a.StartDate <= date && a.EndDate >= from && ids.Contains(a.EmployeeId),
                cancellationToken);
        var schedule = await schedules.LoadAsync(ids, date, cancellationToken, shiftList);

        // The shift of an employee's day and whether it is worked (holidays aside): the shift of the schedule (a rotation step
        // decides by itself, whatever the weekday); without one (a rotation's days off, no shift) the employee's current shift, else
        // the first one. Null only when no shift exists at all.
        (Shift Shift, bool Works)? PlanOf(Employee employee, DateOnly day)
        {
            var planned = schedule.DayOf(employee, day);
            var scheduledShift = schedule.ShiftOf(planned);
            var shift = scheduledShift ?? shiftById.GetValueOrDefault(employee.ShiftId ?? -1) ?? fallback;
            if (shift is null)
            {
                return null;
            }

            return (shift, scheduledShift is not null || planned.Source == ScheduleSource.Rotation ? planned.IsWorkDay : shift.WorksOnWeekday(day));
        }

        LeaveApplication? LeaveOn(int employeeId, DateOnly day) =>
            leaves.FirstOrDefault(a => a.EmployeeId == employeeId && a.StartDate <= day && a.EndDate >= day);

        var today = clock.Today;
        Outcome OutcomeOn(Employee employee, bool works, DateOnly day)
        {
            if (recordByDay.TryGetValue((employee.Id, day), out var record))
            {
                return record.Status switch
                {
                    AttendanceStatus.Present => Outcome.Present,
                    AttendanceStatus.Late => Outcome.Late,
                    AttendanceStatus.HalfDay => Outcome.HalfDay,
                    AttendanceStatus.Absent => Outcome.Absent,
                    AttendanceStatus.OnLeave => Outcome.OnLeave,
                    _ => Outcome.None,
                };
            }

            if (employee.JoiningDate > day || (employee.ExitDate is { } exit && exit < day)
                || holidaysByDate[day].Any(holiday => holiday.AppliesToCompany(employee.CompanyId)) || !works)
            {
                return Outcome.None;
            }

            if (LeaveOn(employee.Id, day) is not null)
            {
                return Outcome.OnLeave;
            }

            return day <= today ? Outcome.Absent : Outcome.None;
        }

        var day = people
            .Select(employee => (Employee: employee, Plan: PlanOf(employee, date)))
            .Where(entry => entry.Plan is not null)
            .Select(entry => (entry.Employee, entry.Plan!.Value.Shift, Outcome: OutcomeOn(entry.Employee, entry.Plan!.Value.Works, date)))
            .Where(entry => entry.Outcome != Outcome.None)
            .ToList();
        int Count(Outcome outcome) => day.Count(entry => entry.Outcome == outcome);
        var present = Count(Outcome.Present);
        var late = Count(Outcome.Late);
        var halfDay = Count(Outcome.HalfDay);

        var summary = new AttendanceDaySummaryDto(
            date,
            day.Count,
            present,
            late,
            halfDay,
            Count(Outcome.Absent),
            Count(Outcome.OnLeave),
            day.Count == 0
                ? 0m
                : Math.Round((present + late + halfDay) / (decimal)day.Count * 1000m, MidpointRounding.AwayFromZero) / 10m);

        string DepartmentName(int id) => departmentNames.GetValueOrDefault(id) ?? $"Department #{id}";

        var byDepartment = day
            .GroupBy(entry => entry.Employee.DepartmentId)
            .Select(group => new DepartmentAttendanceDto(
                group.Key,
                DepartmentName(group.Key),
                group.Count(e => e.Outcome == Outcome.Present),
                group.Count(e => e.Outcome == Outcome.Late),
                group.Count(e => e.Outcome == Outcome.HalfDay),
                group.Count(e => e.Outcome == Outcome.Absent),
                group.Count(e => e.Outcome == Outcome.OnLeave),
                group.Count()))
            .OrderByDescending(row => row.Total)
            .ThenBy(row => row.Department, StringComparer.OrdinalIgnoreCase)
            .ToList();

        string EmployeeDepartment(Employee employee) => departmentNames.GetValueOrDefault(employee.DepartmentId) ?? "-";

        // The shift the day was measured against: the record's own shift when it has one, else the employee's.
        Shift ShiftOfDay(Shift scheduledShift, AttendanceRecord? record) =>
            record?.ShiftId is { } shiftId && shiftById.TryGetValue(shiftId, out var used) ? used : scheduledShift;

        AttendanceExceptionDto Exception(Employee employee, Shift shift, AttendanceRecord? record, string detail) => new(
            employee.Id,
            employee.EmployeeCode,
            AttendanceActors.FullName(employee),
            EmployeeDepartment(employee),
            detail,
            record?.CheckIn,
            record?.LateMinutes ?? 0,
            shift.StartTime,
            shift.EndTime);

        var lateList = day
            .Where(entry => entry.Outcome == Outcome.Late)
            .Select(entry => (entry.Employee, entry.Shift, Record: recordByDay[(entry.Employee.Id, date)]))
            .OrderByDescending(entry => entry.Record.LateMinutes)
            .ThenBy(entry => AttendanceActors.FullName(entry.Employee), StringComparer.OrdinalIgnoreCase)
            .Take(ExceptionLimit)
            .Select(entry => Exception(
                entry.Employee,
                ShiftOfDay(entry.Shift, entry.Record),
                entry.Record,
                $"Checked in {(entry.Record.CheckIn is { } checkIn ? AttendanceRecord.Format(checkIn) : "-")} · {entry.Record.LateMinutes.ToString(CultureInfo.InvariantCulture)} min late"))
            .ToList();
        var absentList = day
            .Where(entry => entry.Outcome == Outcome.Absent)
            .OrderBy(entry => AttendanceActors.FullName(entry.Employee), StringComparer.OrdinalIgnoreCase)
            .Take(ExceptionLimit)
            .Select(entry => Exception(
                entry.Employee,
                ShiftOfDay(entry.Shift, recordByDay.GetValueOrDefault((entry.Employee.Id, date))),
                null,
                "No check-in recorded"))
            .ToList();

        var onLeaveList = await OnLeaveListAsync(
            day.Where(entry => entry.Outcome == Outcome.OnLeave).Select(entry => entry.Employee).ToList(),
            day.Where(entry => entry.Outcome == Outcome.HalfDay).Select(entry => (entry.Employee, recordByDay[(entry.Employee.Id, date)])).ToList(),
            employee => LeaveOn(employee.Id, date),
            EmployeeDepartment,
            cancellationToken);

        var trend = new List<AttendanceTrendDayDto>();
        for (var d = from; d <= date; d = d.AddDays(1))
        {
            var trendDay = d;
            var outcomes = people
                .Select(employee => PlanOf(employee, trendDay) is { } plan ? OutcomeOn(employee, plan.Works, trendDay) : Outcome.None)
                .Where(o => o != Outcome.None)
                .ToList();
            trend.Add(new AttendanceTrendDayDto(
                d,
                outcomes.Count,
                outcomes.Count(o => o == Outcome.Present),
                outcomes.Count(o => o == Outcome.Late),
                outcomes.Count(o => o == Outcome.HalfDay),
                outcomes.Count(o => o == Outcome.Absent),
                outcomes.Count(o => o == Outcome.OnLeave)));
        }

        return Result.Success(new AttendanceOverviewDto(
            summary,
            byDepartment,
            lateList,
            absentList,
            onLeaveList,
            trend));
    }

    /// <summary>Those on leave (leave type name), then those on a half day (remarks or times); by name within each kind, at most <see cref="ExceptionLimit"/>.</summary>
    private async Task<IReadOnlyList<AttendanceLeaveEntryDto>> OnLeaveListAsync(
        List<Employee> onLeave,
        List<(Employee Employee, AttendanceRecord Record)> halfDay,
        Func<Employee, LeaveApplication?> leaveOf,
        Func<Employee, string> departmentOf,
        CancellationToken cancellationToken)
    {
        if (onLeave.Count == 0 && halfDay.Count == 0)
        {
            return [];
        }

        var typeNames = onLeave.Count == 0
            ? new Dictionary<int, string>()
            : (await leaveTypes.ListAsync(Predicates.Always<LeaveType>(), cancellationToken)).ToDictionary(type => type.Id, type => type.Name);

        AttendanceLeaveEntryDto Entry(Employee employee, string kind, string detail) => new(
            employee.Id,
            employee.EmployeeCode,
            AttendanceActors.FullName(employee),
            departmentOf(employee),
            kind,
            detail);

        var leaveEntries = onLeave
            .Select(employee => Entry(
                employee,
                LeaveKind,
                leaveOf(employee) is { } application && typeNames.TryGetValue(application.LeaveTypeId, out var typeName) ? typeName : "On leave"))
            .OrderBy(entry => entry.Name, StringComparer.OrdinalIgnoreCase);
        var halfDayEntries = halfDay
            .Select(entry => Entry(entry.Employee, HalfDayKind, HalfDayDetail(entry.Record)))
            .OrderBy(entry => entry.Name, StringComparer.OrdinalIgnoreCase);
        return [.. leaveEntries.Concat(halfDayEntries).Take(ExceptionLimit)];
    }

    /// <summary>The record's remarks, else its times: "In 09:01 · out 13:21", "In 09:01", "Out 13:21" or "Half day".</summary>
    private static string HalfDayDetail(AttendanceRecord record)
    {
        if (!string.IsNullOrWhiteSpace(record.Remarks))
        {
            return record.Remarks.Trim();
        }

        return (record.CheckIn, record.CheckOut) switch
        {
            ({ } checkIn, { } checkOut) => $"In {AttendanceRecord.Format(checkIn)} · out {AttendanceRecord.Format(checkOut)}",
            ({ } checkIn, null) => $"In {AttendanceRecord.Format(checkIn)}",
            (null, { } checkOut) => $"Out {AttendanceRecord.Format(checkOut)}",
            _ => "Half day",
        };
    }
}
