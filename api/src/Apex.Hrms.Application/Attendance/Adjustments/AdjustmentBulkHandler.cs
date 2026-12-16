using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using FluentValidation;

namespace Apex.Hrms.Application.Attendance.Adjustments;

/// <summary>
/// POST /api/attendance-adjustments/bulk: files a Pending adjustment request (needing a decision, as a single request) for each
/// chosen employee for one date. The whole request is refused (nothing saved) when its shape is wrong, the date is in the
/// future, or an id matches no employee the caller may act for in attendance (out of scope looks the same as missing). Then
/// each employee, in id order, is either Created or Skipped with a reason, and the others go ahead:
/// <list type="bullet">
/// <item>not employed on the date (joining to exit date), on approved whole-day leave, or already with a pending request for
/// the date: skipped;</item>
/// <item>a record with both a check-in and a check-out: skipped (nothing is missing);</item>
/// <item>without a check-out time (allowed for today only), a record that already has a check-in: skipped (nothing to fill);</item>
/// <item>otherwise the request fills only what is missing: the check-in when the day has none, the check-out likewise (a day
/// without a record gets both, or only the check-in when no check-out was given); the status is the requested one. The resulting check-out must follow the check-in unless the
/// day's shift (the record's, else the one in force on the date) is a night shift.</item>
/// </list>
/// Everything is saved at once, with one activity entry when at least one request was created.
/// </summary>
internal sealed class AdjustmentBulkHandler(
    IValidator<AdjustmentBulkRequest> validator,
    IRepository<Employee> employees,
    IRepository<AttendanceAdjustment> adjustments,
    IAccessScope<Employee> scope,
    SelfService self,
    ICurrentUser user,
    AttendanceLookup lookup,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IAdjustmentBulkHandler
{
    public async Task<Result<AdjustmentBulkResultDto>> HandleAsync(AdjustmentBulkRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<AdjustmentBulkResultDto>(valid.Error);
        }

        var today = clock.Today;
        var date = request.Date!.Value;
        var ids = request.EmployeeIds!.Distinct().ToArray();
        var found = await employees.ListAsync(
            scope.PredicateFor(user)
                .And(self.Rows<Employee>("attendance", inScope => employee => inScope.Contains(employee.Id)))
                .And(employee => ids.Contains(employee.Id)),
            cancellationToken);
        var violations = Check(found.Count, ids.Length, date, today, request.RequestedCheckOut is not null);
        if (violations.Any)
        {
            return Result.Failure<AdjustmentBulkResultDto>(violations.ToError());
        }

        var foundIds = found.Select(employee => employee.Id).ToArray();
        var dayRecords = await lookup.RecordsOnAsync(foundIds, date, cancellationToken);
        var onLeave = await lookup.OnFullDayLeaveAsync(foundIds, date, cancellationToken);
        var pending = (await adjustments.ListAsync(
                adjustment => adjustment.Date == date && adjustment.Status == ApprovalStatus.Pending && foundIds.Contains(adjustment.EmployeeId),
                cancellationToken))
            .Select(adjustment => adjustment.EmployeeId)
            .ToHashSet();
        var shifts = await lookup.ShiftsForDayAsync(found, date, dayRecords, cancellationToken);
        var status = string.IsNullOrWhiteSpace(request.RequestedStatus) ? (AttendanceStatus?)null : AttendanceStatusText.Parse(request.RequestedStatus.Trim());
        var checkIn = AttendanceRules.Truncate(request.RequestedCheckIn!.Value);
        TimeOnly? checkOut = request.RequestedCheckOut is { } givenOut ? AttendanceRules.Truncate(givenOut) : null;

        var outcomes = new List<Outcome>();
        foreach (var employee in found.OrderBy(employee => employee.Id))
        {
            var record = dayRecords.GetValueOrDefault(employee.Id);
            var skip = SkipReason(employee, date, onLeave, pending, record, checkOut is not null);
            if (skip is not null)
            {
                outcomes.Add(new Outcome(employee.Id, null, skip));
                continue;
            }

            // Fill only what is missing: a punched time stays as it is.
            var details = new AttendanceAdjustmentDetails(
                employee.Id,
                date,
                record?.CheckIn is null ? checkIn : null,
                record?.CheckOut is null ? checkOut : null,
                status,
                request.Reason!);
            var isNightShift = shifts.GetValueOrDefault(employee.Id)?.IsNightShift ?? false;
            var start = details.RequestedCheckIn ?? record?.CheckIn;
            var end = details.RequestedCheckOut ?? record?.CheckOut;
            if (start is { } from && end is { } to && to <= from && !isNightShift)
            {
                outcomes.Add(new Outcome(employee.Id, null, AdjustmentMessages.BulkCheckOutBeforeCheckIn));
                continue;
            }

            var created = AttendanceAdjustment.Create(details, record, isNightShift, today);
            outcomes.Add(created.IsSuccess
                ? new Outcome(employee.Id, created.Value, null)
                : new Outcome(employee.Id, null, created.Error.Message));
        }

        var filed = outcomes.Where(outcome => outcome.Adjustment is not null).Select(outcome => outcome.Adjustment!).ToList();
        if (filed.Count > 0)
        {
            foreach (var adjustment in filed)
            {
                adjustments.Add(adjustment);
            }

            activity.Record(ActivityCategories.Attendance, ActivityMessages.AdjustmentsFiled(filed.Count, date));
            var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<AdjustmentBulkResultDto>(saved.Error);
            }
        }

        // The ids are known once the rows are inserted.
        return Result.Success(new AdjustmentBulkResultDto(
            date,
            filed.Count,
            outcomes.Count - filed.Count,
            [.. outcomes.Select(outcome => outcome.Adjustment is { } adjustment
                ? new AdjustmentBulkEmployeeDto(outcome.EmployeeId, AdjustmentBulkOutcomes.Created, adjustment.Id, null)
                : new AdjustmentBulkEmployeeDto(outcome.EmployeeId, AdjustmentBulkOutcomes.Skipped, null, outcome.Message))]));
    }

    private static Violations Check(int foundCount, int requested, DateOnly date, DateOnly today, bool hasCheckOut)
    {
        var violations = new Violations();
        var missing = requested - foundCount;
        if (missing > 0)
        {
            violations.Add(
                "employeeIds",
                missing == 1
                    ? "1 of the selected employees was not found."
                    : $"{missing.ToString(CultureInfo.InvariantCulture)} of the selected employees were not found.");
        }

        return violations
            .AddIf(date > today, "date", "Choose today or an earlier date.", "The date cannot be in the future.")
            .AddIf(
                !hasCheckOut && date < today,
                "requestedCheckOut",
                "Enter the check-out time.",
                AdjustmentMessages.BulkCheckOutOnlyToday);
    }

    private static string? SkipReason(
        Employee employee,
        DateOnly date,
        IReadOnlySet<int> onLeave,
        HashSet<int> pending,
        AttendanceRecord? record,
        bool hasCheckOut)
    {
        if (!employee.WasEmployedOn(date))
        {
            return AdjustmentMessages.BulkNotEmployed;
        }

        if (onLeave.Contains(employee.Id))
        {
            return AdjustmentMessages.BulkOnLeave;
        }

        if (pending.Contains(employee.Id))
        {
            return AdjustmentMessages.BulkPendingExists;
        }

        if (record is { CheckIn: not null, CheckOut: not null })
        {
            return AdjustmentMessages.BulkComplete;
        }

        // Without a check-out time only a missing check-in can be filled.
        return !hasCheckOut && record is { CheckIn: not null } ? AdjustmentMessages.BulkHasCheckIn : null;
    }

    private sealed record Outcome(int EmployeeId, AttendanceAdjustment? Adjustment, string? Message);
}
