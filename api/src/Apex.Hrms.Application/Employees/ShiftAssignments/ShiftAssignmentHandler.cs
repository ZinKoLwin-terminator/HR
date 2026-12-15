using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using FluentValidation;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

/// <summary>
/// POST /api/employees/shift-assignments: moves the chosen employees to an active shift or an active rotation pattern from a date,
/// all or nothing. An id that matches no employee in the caller's scope is reported as not found (out of scope looks the same as
/// missing); an employee who has left cannot be moved. Each employee goes through <see cref="Employee.ChangeSchedule"/>, which
/// decides whether the move applies today, is scheduled or changes nothing; everything is saved at once with one activity entry.
/// </summary>
internal sealed class ShiftAssignmentHandler(
    IValidator<ShiftAssignmentRequest> validator,
    IRepository<Employee> employees,
    IRepository<Shift> shifts,
    IRepository<RotationPattern> patterns,
    IAccessScope<Employee> scope,
    ICurrentUser user,
    ShiftTimeline timeline,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IShiftAssignmentHandler
{
    /// <summary>How far ahead a move can be scheduled: catches a mistyped year.</summary>
    public const int MaxDaysAhead = 365;

    public async Task<Result<ShiftAssignmentResultDto>> HandleAsync(ShiftAssignmentRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<ShiftAssignmentResultDto>(valid.Error);
        }

        var today = clock.Today;
        var effectiveFrom = request.EffectiveFrom!.Value;
        var ids = request.EmployeeIds!.Distinct().ToArray();

        var shift = request.ShiftId is { } shiftId ? await shifts.FindAsync(shiftId, cancellationToken) : null;
        var pattern = request.RotationPatternId is { } patternId
            ? await patterns.FindAsync(patternId, Predicates.Always<RotationPattern>(), cancellationToken)
            : null;
        var found = await employees.ListForChangeAsync(
            scope.PredicateFor(user).And(employee => ids.Contains(employee.Id)),
            cancellationToken);
        var violations = Check(request, shift, pattern, found, ids.Length, effectiveFrom, today);
        if (violations.Any)
        {
            return Result.Failure<ShiftAssignmentResultDto>(violations.ToError());
        }

        var anchor = pattern is null ? (DateOnly?)null : request.RotationAnchorDate ?? effectiveFrom;
        var target = pattern is null
            ? ScheduleTarget.Shift(shift!.Id)
            : ScheduleTarget.Rotation(pattern.Id, anchor!.Value, pattern.FirstWorkingShiftId);

        var openRows = await timeline.OpenRowsAsync(ids, today, cancellationToken);
        var outcomes = new List<(Employee Employee, ShiftAssignmentOutcome Outcome)>();
        foreach (var employee in found.OrderBy(employee => employee.Id))
        {
            var change = employee.ChangeSchedule(target, effectiveFrom, openRows, today);
            if (change.IsFailure)
            {
                return Result.Failure<ShiftAssignmentResultDto>(change.Error);
            }

            timeline.Apply(change.Value);
            outcomes.Add((employee, change.Value.Outcome));
        }

        var moved = outcomes.Where(entry => entry.Outcome != ShiftAssignmentOutcome.Skipped).Select(entry => entry.Employee.EmployeeCode).ToList();
        if (moved.Count > 0)
        {
            activity.Record(
                ActivityCategories.Attendance,
                pattern is null
                    ? ActivityMessages.ShiftAssigned(shift!.Name, moved, effectiveFrom, today)
                    : ActivityMessages.RotationAssigned(pattern.Name, moved, effectiveFrom, today));
            var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<ShiftAssignmentResultDto>(saved.Error);
            }
        }

        return Result.Success(new ShiftAssignmentResultDto(
            shift?.Id,
            pattern?.Id,
            anchor,
            effectiveFrom,
            outcomes.Count(entry => entry.Outcome == ShiftAssignmentOutcome.Assigned),
            outcomes.Count(entry => entry.Outcome == ShiftAssignmentOutcome.Scheduled),
            outcomes.Count(entry => entry.Outcome == ShiftAssignmentOutcome.Skipped),
            [.. outcomes.Select(entry => new ShiftAssignmentEmployeeDto(entry.Employee.Id, ShiftAssignmentOutcomeText.ToText(entry.Outcome)))]));
    }

    private static Violations Check(
        ShiftAssignmentRequest request,
        Shift? shift,
        RotationPattern? pattern,
        IReadOnlyList<Employee> found,
        int requested,
        DateOnly effectiveFrom,
        DateOnly today)
    {
        var violations = new Violations();
        var missing = requested - found.Count;
        if (missing > 0)
        {
            violations.Add(
                "employeeIds",
                missing == 1
                    ? "1 of the selected employees was not found."
                    : $"{missing.ToString(CultureInfo.InvariantCulture)} of the selected employees were not found.");
        }

        var left = found.Where(employee => employee.HasLeft)
            .Select(employee => employee.EmployeeCode)
            .Order(StringComparer.Ordinal)
            .ToList();
        if (left.Count > 0)
        {
            violations.Add("employeeIds", $"{string.Join(", ", left)} {(left.Count == 1 ? "has" : "have")} left.");
        }

        return violations
            .AddIf(request.ShiftId is not null && shift is not { IsActive: true }, "shiftId", "Choose an active shift.")
            .AddIf(request.RotationPatternId is not null && pattern is not { IsActive: true }, "rotationPatternId", "Choose an active rotation.")
            .AddIf(effectiveFrom < today, "effectiveFrom", "The start date cannot be before today.")
            .AddIf(effectiveFrom > today.AddDays(MaxDaysAhead), "effectiveFrom", "The start date cannot be more than a year ahead.");
    }
}
