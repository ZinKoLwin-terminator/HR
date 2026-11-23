using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Attendance.Views;

public interface IWorkScheduleHandler
{
    Task<Result<WorkScheduleDto>> HandleAsync(WorkScheduleRequest request, CancellationToken cancellationToken);
}

/// <summary>
/// The weekly roster: for each current employee (company, department and branch filters optional) and each of the seven days from
/// the week start, a holiday, approved leave, a shift (its start and end), a day off or no shift, in that order of precedence.
/// A holiday marks only the cells of employees it applies to (<see cref="Holiday.AppliesToCompany"/>): a company holiday
/// for another company leaves the day as a normal working day. The week's holiday list holds the holidays for every company
/// plus those for the filtered company or, without a company filter, for a company of an employee in view, so it can hold
/// several holidays on one date (company holidays of different companies).
/// </summary>
/// <remarks>
/// The shift is looked up day by day, so a week can hold more than one: the latest <see cref="EmployeeShiftAssignment"/>
/// starting on or before the day decides it (applied or still scheduled), and before the employee's first row it is their
/// current shift. A day with no shift in force is "NoShift"; there is no fallback to another shift.
/// </remarks>
internal sealed class WorkScheduleHandler(
    IRepository<Employee> employees,
    Apex.Hrms.Application.Security.SelfService self,
    IAccessScope<Employee> scope,
    ICurrentUser user,
    IRepository<Department> departments,
    IRepository<Branch> branches,
    IRepository<Shift> shifts,
    IRepository<EmployeeShiftAssignment> assignments,
    IRepository<Holiday> holidays,
    IRepository<LeaveApplication> leave,
    IRepository<LeaveType> leaveTypes) : IWorkScheduleHandler
{
    private const int WeekDays = 7;

    public async Task<Result<WorkScheduleDto>> HandleAsync(WorkScheduleRequest request, CancellationToken cancellationToken)
    {
        var weekStart = request.WeekStart;
        var weekEnd = weekStart.AddDays(WeekDays - 1);
        var days = Enumerable.Range(0, WeekDays).Select(weekStart.AddDays).ToList();

        var predicate = scope.PredicateFor(user)
            .And(self.Rows<Employee>("attendance", ids => employee => ids.Contains(employee.Id)))
            .And(employee => employee.Status != EmploymentStatus.Resigned && employee.Status != EmploymentStatus.Terminated);
        if (request.CompanyId is { } companyId)
        {
            predicate = predicate.And(employee => employee.CompanyId == companyId);
        }

        if (request.DepartmentId is { } departmentId)
        {
            predicate = predicate.And(employee => employee.DepartmentId == departmentId);
        }

        if (request.BranchId is { } branchId)
        {
            predicate = predicate.And(employee => employee.BranchId == branchId);
        }

        var people = await employees.ListAsync(predicate, cancellationToken);
        var shiftById = (await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken)).ToDictionary(shift => shift.Id);
        var departmentNames = (await departments.ListAsync(Predicates.Always<Department>(), cancellationToken))
            .ToDictionary(department => department.Id, department => department.Name);
        var branchNames = (await branches.ListAsync(Predicates.Always<Branch>(), cancellationToken))
            .ToDictionary(branch => branch.Id, branch => branch.Name);
        var weekHolidays = await holidays.ListAsync(h => h.Date >= weekStart && h.Date <= weekEnd, cancellationToken);
        var holidaysByDate = weekHolidays.ToLookup(holiday => holiday.Date);
        var ids = people.Select(employee => employee.Id).ToList();
        var leaves = ids.Count == 0
            ? []
            : await leave.ListAsync(
                a => a.Status == LeaveStatus.Approved && a.StartDate <= weekEnd && a.EndDate >= weekStart && ids.Contains(a.EmployeeId),
                cancellationToken);
        var leaveTypeNames = leaves.Count == 0
            ? []
            : (await leaveTypes.ListAsync(Predicates.Always<LeaveType>(), cancellationToken))
                .ToDictionary(type => type.Id, type => type.Name);
        var timelines = ids.Count == 0
            ? []
            : (await assignments.ListAsync(a => a.EffectiveFrom <= weekEnd && ids.Contains(a.EmployeeId), cancellationToken))
                .GroupBy(a => a.EmployeeId)
                .ToDictionary(group => group.Key, group => group.OrderBy(a => a.EffectiveFrom).ThenBy(a => a.Id).ToList());

        var usedShifts = new HashSet<int>();
        var rows = new List<ScheduleRowDto>();
        foreach (var employee in people)
        {
            var timeline = timelines.GetValueOrDefault(employee.Id);
            var cells = days
                .Select(date =>
                {
                    var shift = ShiftOn(employee, timeline, date) is { } id ? shiftById.GetValueOrDefault(id) : null;
                    return CellFor(employee, shift, date, holidaysByDate, leaves, leaveTypeNames);
                })
                .ToList();
            var worked = cells
                .Where(cell => cell.Kind == "Shift" && cell.ShiftId is not null)
                .Select(cell => cell.ShiftId!.Value)
                .Distinct()
                .ToList();
            usedShifts.UnionWith(cells.Where(cell => cell.ShiftId is not null).Select(cell => cell.ShiftId!.Value));
            rows.Add(new ScheduleRowDto(
                employee.Id,
                employee.EmployeeCode,
                AttendanceActors.FullName(employee),
                employee.DepartmentId,
                departmentNames.GetValueOrDefault(employee.DepartmentId) ?? "-",
                employee.BranchId,
                branchNames.GetValueOrDefault(employee.BranchId) ?? "-",
                worked,
                cells));
        }

        rows.Sort((a, b) =>
        {
            var byDepartment = string.Compare(a.Department, b.Department, StringComparison.OrdinalIgnoreCase);
            return byDepartment != 0
                ? byDepartment
                : string.Compare(a.EmployeeName, b.EmployeeName, StringComparison.OrdinalIgnoreCase);
        });
        var legend = usedShifts
            .Select(id => shiftById[id])
            .OrderBy(shift => shift.StartTime)
            .ThenBy(shift => shift.Name, StringComparer.OrdinalIgnoreCase)
            .Select(shift => new ScheduleShiftDto(
                shift.Id,
                shift.Code,
                shift.Name,
                AttendanceRecord.Format(shift.StartTime),
                AttendanceRecord.Format(shift.EndTime),
                shift.Color))
            .ToList();
        HashSet<int> companiesInView = request.CompanyId is { } filteredCompany
            ? [filteredCompany]
            : people.Select(employee => employee.CompanyId).ToHashSet();
        var holidayList = weekHolidays
            .Where(holiday => holiday.CompanyId is null || companiesInView.Contains(holiday.CompanyId.Value))
            .OrderBy(holiday => holiday.Date)
            .ThenBy(holiday => holiday.Name, StringComparer.OrdinalIgnoreCase)
            .ThenBy(holiday => holiday.Id)
            .Select(holiday => new ScheduleHolidayDto(holiday.Date, holiday.Name, holiday.Type))
            .ToList();
        return Result.Success(new WorkScheduleDto(weekStart, days, rows, legend, holidayList));
    }

    /// <summary>The shift in force on <paramref name="date"/>: the latest timeline row from that day or earlier, else the current one.</summary>
    private static int? ShiftOn(Employee employee, List<EmployeeShiftAssignment>? timeline, DateOnly date) =>
        timeline?.LastOrDefault(row => row.EffectiveFrom <= date) is { } row ? row.ShiftId : employee.ShiftId;

    private static ScheduleCellDto CellFor(
        Employee employee,
        Shift? shift,
        DateOnly date,
        ILookup<DateOnly, Holiday> holidaysByDate,
        IReadOnlyList<LeaveApplication> leaves,
        Dictionary<int, string> leaveTypeNames)
    {
        // Under the save rules at most one holiday on a date applies to an employee's company.
        if (holidaysByDate[date].FirstOrDefault(h => h.AppliesToCompany(employee.CompanyId)) is { } holiday)
        {
            return new ScheduleCellDto(date, "Holiday", holiday.Name, shift?.Id);
        }

        if (leaves.FirstOrDefault(a => a.EmployeeId == employee.Id && date >= a.StartDate && date <= a.EndDate) is { } onLeave)
        {
            return new ScheduleCellDto(date, "Leave", leaveTypeNames.GetValueOrDefault(onLeave.LeaveTypeId) ?? "On leave", shift?.Id);
        }

        if (shift is null)
        {
            return new ScheduleCellDto(date, "NoShift", "No shift");
        }

        return shift.WorksOn(date)
            ? new ScheduleCellDto(
                date,
                "Shift",
                string.Create(CultureInfo.InvariantCulture, $"{AttendanceRecord.Format(shift.StartTime)}–{AttendanceRecord.Format(shift.EndTime)}"),
                shift.Id)
            : new ScheduleCellDto(date, "Off", "Off", shift.Id);
    }
}
