using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Attendance.Overtime;

/// <summary>
/// An overtime request may not overlap a shift the employee works: the shifts in force on the day before, the date and the day
/// after, each only when that day is a normal working day (no holiday and no rest day). The details were validated before: the
/// date is given and not in the future, so the day before and the day after always exist.
/// </summary>
internal sealed class OvertimeShiftOverlap(
    IRepository<Shift> shifts,
    IRepository<EmployeeShiftAssignment> assignments,
    IRepository<Holiday> holidays,
    IBusinessWeek week)
{
    private const int MinutesPerDay = 1440;

    public async Task<Result> CheckAsync(Employee employee, OvertimeDetails details, CancellationToken cancellationToken)
    {
        var employeeId = employee.Id;
        var first = details.Date.AddDays(-1);
        var last = details.Date.AddDays(1);
        var timeline = await assignments.ListAsync(row => row.EmployeeId == employeeId && row.EffectiveFrom <= last, cancellationToken);
        var shiftIds = Enumerable.Range(0, 3)
            .Select(day => OvertimeDayClassifier.ShiftIdOn(employee.ShiftId, timeline, first.AddDays(day)))
            .ToList();
        var ids = shiftIds.OfType<int>().Distinct().ToArray();
        if (ids.Length == 0)
        {
            return Result.Success();
        }

        var shiftById = (await shifts.ListAsync(shift => ids.Contains(shift.Id), cancellationToken)).ToDictionary(shift => shift.Id);
        var nearby = await holidays.ListAsync(holiday => holiday.Date >= first && holiday.Date <= last, cancellationToken);
        var start = AttendanceRules.ToMinutes(details.StartTime);
        var end = start + AttendanceRules.MinutesBetween(details.StartTime, details.EndTime);
        for (var day = 0; day < shiftIds.Count; day++)
        {
            if (shiftIds[day] is not { } id
                || shiftById.GetValueOrDefault(id) is not { } shift
                || OvertimeDayClassifier.Classify(first.AddDays(day), employee.CompanyId, shift, nearby, week.WeekendDays) != OvertimeDayType.Normal)
            {
                continue;
            }

            var shiftStart = AttendanceRules.ToMinutes(shift.StartTime) + ((day - 1) * MinutesPerDay);
            if (start < shiftStart + OvertimeDayClassifier.LengthMinutes(shift) && end > shiftStart)
            {
                var message = $"Overtime cannot overlap the shift ({AttendanceRecord.Format(shift.StartTime)} to {AttendanceRecord.Format(shift.EndTime)}).";
                return Result.Failure(AppError.Validation(message, "startTime", message));
            }
        }

        return Result.Success();
    }
}

/// <summary>What the request form of an employee and date needs to know. No rates and no pay figures.</summary>
/// <param name="IsEligible">Whether the policy pays overtime at all. It says nothing about a salary limit.</param>
public sealed record OvertimeLimitsDto(int MinMinutes, int MaxMinutes, bool IsEligible);

/// <summary>The limits of an overtime request, for whoever may file one for the employee.</summary>
public interface IOvertimeLimitsHandler
{
    Task<Result<OvertimeLimitsDto>> HandleAsync(int employeeId, DateOnly overtimeDate, CancellationToken cancellationToken);
}

internal sealed class OvertimeLimitsHandler(
    SelfService self,
    IRepository<Employee> employees,
    OvertimePolicyLookup policies) : IOvertimeLimitsHandler
{
    public async Task<Result<OvertimeLimitsDto>> HandleAsync(int employeeId, DateOnly overtimeDate, CancellationToken cancellationToken)
    {
        // The same scope as filing a request: who may not file for the employee learns nothing about their policy.
        var allowed = self.EnsureCanActFor("attendance", employeeId);
        if (allowed.IsFailure)
        {
            return Result.Failure<OvertimeLimitsDto>(allowed.Error);
        }

        if (await employees.FindAsync(employeeId, cancellationToken) is not { } employee)
        {
            return Result.Failure<OvertimeLimitsDto>(NotFoundError.For("Employee", employeeId));
        }

        var policy = await policies.FindAsync(employee, overtimeDate, cancellationToken);
        var limits = OvertimePolicyLookup.LimitsOf(policy);
        return Result.Success(new OvertimeLimitsDto(limits.MinMinutes, limits.MaxMinutes, policy?.IsEligible ?? true));
    }
}
