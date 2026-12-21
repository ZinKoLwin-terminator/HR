using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

public interface ICancelScheduledShiftHandler
{
    Task<Result> HandleAsync(int employeeId, DateOnly effectiveFrom, CancellationToken cancellationToken);
}

/// <summary>
/// DELETE /api/employees/{id}/scheduled-shifts/{effectiveFrom}: cancels the one scheduled move of the employee that starts on that
/// date. The current shift and the moves scheduled for other dates stay, so the shift before the cancelled move simply lasts until
/// the next one starts. An employee outside the caller's scope looks the same as a missing one; a date without a scheduled move
/// (already cancelled, or applied in the meantime) is not found.
/// </summary>
internal sealed class CancelScheduledShiftHandler(
    EntityLoader<Employee> loader,
    IRepository<EmployeeShiftAssignment> rows,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : ICancelScheduledShiftHandler
{
    public async Task<Result> HandleAsync(int employeeId, DateOnly effectiveFrom, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(employeeId, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure(loaded.Error);
        }

        var scheduled = await rows.ListForChangeAsync(
            row => row.EmployeeId == employeeId && row.AppliedOn == null && row.EffectiveFrom == effectiveFrom,
            cancellationToken);
        if (scheduled.Count == 0)
        {
            return Result.Failure(AppError.NotFound(
                $"No shift move is scheduled for {effectiveFrom.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}. Reload and try again."));
        }

        foreach (var row in scheduled)
        {
            rows.Remove(row);
        }

        activity.Record(ActivityCategories.Attendance, ActivityMessages.ScheduledShiftCancelled(loaded.Value.EmployeeCode, effectiveFrom));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure(saved.Error) : Result.Success();
    }
}
