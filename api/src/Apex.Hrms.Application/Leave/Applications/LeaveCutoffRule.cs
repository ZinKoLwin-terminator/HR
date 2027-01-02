using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Leave.Applications;

/// <summary>
/// The apply cutoff of a leave type, checked when a draft is submitted: too late once the shift of the first working day (plus
/// the type's minutes) has started, and so for every earlier day. The time is the server's. HR staff who submit for someone else
/// are exempt; managers, and HR for their own leave, are not.
/// </summary>
internal sealed class LeaveCutoffRule(
    IRepository<Employee> employees,
    IRepository<LeaveType> types,
    IRepository<Holiday> holidays,
    IBusinessWeek week,
    ShiftScheduleLoader schedules,
    AttendanceLookup attendance,
    SelfService self,
    ICurrentUser user,
    IClock clock)
{
    public async Task<Result> CheckAsync(LeaveApplication application, CancellationToken cancellationToken)
    {
        if (application is not { StartDate: { } start, EndDate: { } end }
            || (self.TierOf("leave") == AccessTier.All && user.EmployeeId != application.EmployeeId)
            || await types.FindAsync(application.LeaveTypeId, cancellationToken) is not { ApplyCutoffMinutes: { } minutes } type
            || await employees.FindAsync(application.EmployeeId, cancellationToken) is not { } employee)
        {
            return Result.Success();
        }

        var day = await FirstWorkingDayAsync(employee, start, end, cancellationToken);
        if (await attendance.ShiftOnAsync(employee, day, cancellationToken) is not { } shift)
        {
            return Result.Success();
        }

        var deadline = LeaveCutoff.Deadline(day, shift.Rules, application.HalfDayPeriod, minutes);
        if (clock.Today.ToDateTime(clock.TimeNow) < deadline)
        {
            return Result.Success();
        }

        var until = deadline.ToString("HH:mm 'on' dd/MM/yyyy", CultureInfo.InvariantCulture);
        return Result.Failure(AppError.Validation(
            $"{type.Name} must be requested before {until}.", "startDate", $"Too late: apply before {until}."));
    }

    /// <summary>
    /// The first day the leave counts (no weekend, no holiday) that the employee's schedule works too; a rotation may have days off
    /// on all of them, then the first counted day.
    /// </summary>
    private async Task<DateOnly> FirstWorkingDayAsync(Employee employee, DateOnly start, DateOnly end, CancellationToken cancellationToken)
    {
        var inRange = await holidays.ListAsync(
            Holiday.AppliesTo(employee.CompanyId).And(holiday => holiday.Date >= start && holiday.Date <= end),
            cancellationToken);
        var off = inRange.Select(holiday => holiday.Date).ToHashSet();
        var schedule = await schedules.LoadAsync(employee.Id, end, cancellationToken);
        DateOnly? counted = null;
        for (var day = start; day <= end; day = day.AddDays(1))
        {
            if (week.WeekendDays.Contains(day.DayOfWeek) || off.Contains(day))
            {
                continue;
            }

            if (schedule.DayOf(employee, day).IsWorkDay)
            {
                return day;
            }

            counted ??= day;
        }

        return counted ?? start;
    }
}
