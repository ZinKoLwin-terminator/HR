using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Leave.SandwichRules;

/// <summary>A request that may not be saved yet. <c>applicationId</c> is the draft being edited, which is then not counted twice.</summary>
public sealed record UnpaidLeavePreviewRequest(
    int EmployeeId,
    int LeaveTypeId,
    DateOnly? StartDate,
    DateOnly? EndDate,
    bool? HalfDay = null,
    int? ApplicationId = null);

/// <summary>
/// A day that becomes unpaid because of the request. <c>applicationNo</c> is set when it belongs to other leave of the employee.
/// With <c>monthClosed</c> it stays paid, because the payroll of its month is finished.
/// </summary>
public sealed record UnpaidLeavePreviewDto(DateOnly Date, string? ApplicationNo, bool MonthClosed);

public interface IUnpaidLeavePreviewHandler
{
    /// <summary>For the request form: undecided requests of the employee count too, so the days are possible ones.</summary>
    Task<Result<IReadOnlyList<UnpaidLeavePreviewDto>>> ForRequestAsync(UnpaidLeavePreviewRequest request, CancellationToken cancellationToken);

    /// <summary>For the approver: the days that become unpaid when this submitted application is approved now.</summary>
    Task<Result<IReadOnlyList<UnpaidLeavePreviewDto>>> ForApplicationAsync(int id, CancellationToken cancellationToken);
}

internal sealed class UnpaidLeavePreviewHandler(
    SelfService self,
    EntityLoader<LeaveApplication> loader,
    UnpaidLeaveDayService unpaidDays) : IUnpaidLeavePreviewHandler
{
    /// <summary>The longest range worked out; no leave type allows nearly as much.</summary>
    private const int MaxRangeDays = 366;

    public async Task<Result<IReadOnlyList<UnpaidLeavePreviewDto>>> ForRequestAsync(UnpaidLeavePreviewRequest request, CancellationToken cancellationToken)
    {
        var own = self.EnsureCanActFor("leave", request.EmployeeId);
        if (own.IsFailure)
        {
            return Result.Failure<IReadOnlyList<UnpaidLeavePreviewDto>>(own.Error);
        }

        var valid = new Violations()
            .AddIf(request.StartDate is null, "startDate", "Choose the first day.")
            .AddIf(request.EndDate is null, "endDate", "Choose the last day.")
            .AddIf(request.EndDate < request.StartDate, "endDate", "Must be on or after the start date.")
            .AddIf(
                request is { StartDate: { } first, EndDate: { } last } && last.DayNumber - first.DayNumber >= MaxRangeDays,
                "endDate",
                $"At most {MaxRangeDays} days at a time.")
            .ToResult();
        if (valid.IsFailure)
        {
            return Result.Failure<IReadOnlyList<UnpaidLeavePreviewDto>>(valid.Error);
        }

        var span = new SandwichLeaveSpan(request.ApplicationId ?? 0, request.StartDate!.Value, request.EndDate!.Value, request.HalfDay ?? false);
        var days = await unpaidDays.ForecastAsync(request.EmployeeId, request.LeaveTypeId, span, includeSubmitted: true, cancellationToken);
        return Result.Success(ToDtos(days));
    }

    public async Task<Result<IReadOnlyList<UnpaidLeavePreviewDto>>> ForApplicationAsync(int id, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<IReadOnlyList<UnpaidLeavePreviewDto>>(loaded.Error);
        }

        var application = loaded.Value;
        if (application is not { Status: LeaveStatus.Submitted, StartDate: { } start, EndDate: { } end })
        {
            return Result.Success<IReadOnlyList<UnpaidLeavePreviewDto>>([]);
        }

        var span = new SandwichLeaveSpan(application.Id, start, end, application.HalfDay);
        return Result.Success(ToDtos(
            await unpaidDays.ForecastAsync(application.EmployeeId, application.LeaveTypeId, span, includeSubmitted: false, cancellationToken)));
    }

    private static IReadOnlyList<UnpaidLeavePreviewDto> ToDtos(IReadOnlyList<UnpaidDayForecast> days) =>
        [.. days.Select(day => new UnpaidLeavePreviewDto(day.Date, day.ApplicationNo, day.MonthClosed))];
}
