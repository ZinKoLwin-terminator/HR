using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Attendance;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Leave.Applications;

/// <summary>The domain operation of one leave command. Unlike <see cref="ICommandAction{TEntity, TCommand}"/> it may read other records.</summary>
internal interface ILeaveCommandAction<in TCommand>
{
    Task<Result> ExecuteAsync(LeaveApplication application, TCommand command, CancellationToken cancellationToken);
}

/// <summary>
/// Command flow for leave: load inside the access scope and against the row version, lock the leave of the employee, run the
/// action, save, and return the application with its new row version.
/// </summary>
internal sealed class LeaveCommandHandler<TCommand>(
    EntityLoader<LeaveApplication> loader,
    ILeaveCommandAction<TCommand> action,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    LeaveApplicationMapping mapper) : ICommandHandler<TCommand, LeaveApplicationDto>
    where TCommand : IEntityCommand
{
    public async Task<Result<LeaveApplicationDto>> HandleAsync(TCommand command, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<LeaveApplicationDto>(loaded.Error);
        }

        var begun = await unitOfWork.BeginTransactionAsync(LeaveLock.For(loaded.Value.EmployeeId), cancellationToken);
        if (begun.IsFailure)
        {
            return Result.Failure<LeaveApplicationDto>(begun.Error);
        }

        await using var transaction = begun.Value;
        var executed = await action.ExecuteAsync(loaded.Value, command, cancellationToken);
        if (executed.IsFailure)
        {
            return Result.Failure<LeaveApplicationDto>(executed.Error);
        }

        activity.Record(mapper.ActivityCategory, LeaveActivity.Describe(loaded.Value.ApplicationNo, command));

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<LeaveApplicationDto>(saved.Error);
        }

        await transaction.CommitAsync(cancellationToken);
        return Result.Success(mapper.ToDto(loaded.Value));
    }
}

/// <summary>The activity wording of each leave command, as the mock leave service writes it.</summary>
internal static class LeaveActivity
{
    public static string Describe(string applicationNo, IEntityCommand command) => command switch
    {
        SubmitLeaveCommand => ActivityMessages.LeaveSubmitted(applicationNo),
        ApproveLeaveCommand => ActivityMessages.LeaveDecided(applicationNo, "Approved"),
        RejectLeaveCommand => ActivityMessages.LeaveDecided(applicationNo, "Rejected"),
        CancelLeaveCommand => ActivityMessages.LeaveCancelled(applicationNo),
        WaiveUnpaidDaysCommand => ActivityMessages.LeaveUnpaidDaysWaived(applicationNo),
        RefreshUnpaidDaysCommand => ActivityMessages.LeaveUnpaidDaysRefreshed(applicationNo),
        _ => ActivityMessages.Updated("Leave application", applicationNo),
    };
}

/// <summary>Draft to Submitted: status, overlap, supporting document, balance and apply cutoff are checked, then the application date becomes today.</summary>
internal sealed class SubmitLeaveAction(LeaveApplicationRules rules, LeaveCutoffRule cutoff, IClock clock) : ILeaveCommandAction<SubmitLeaveCommand>
{
    public async Task<Result> ExecuteAsync(LeaveApplication application, SubmitLeaveCommand command, CancellationToken cancellationToken)
    {
        var allowed = application.EnsureCanSubmit();
        if (allowed.IsFailure)
        {
            return allowed;
        }

        var checkedRules = await rules.CheckSubmitAsync(application, cancellationToken);
        if (checkedRules.IsFailure)
        {
            return checkedRules;
        }

        var inTime = await cutoff.CheckAsync(application, cancellationToken);
        return inTime.IsFailure ? inTime : application.Submit(clock.Today);
    }
}

/// <summary>
/// Submitted to Approved. Nobody approves their own request; the built-in administrator may. Half-day leave approved after the
/// employee punched works the late minutes of that day out again. Leave around days off can make days unpaid (the sandwich rule).
/// </summary>
internal sealed class ApproveLeaveAction(
    ICurrentUser user,
    IClock clock,
    AttendanceLookup attendance,
    IRepository<Employee> employees,
    UnpaidLeaveDayService unpaidDays) : ILeaveCommandAction<ApproveLeaveCommand>
{
    public async Task<Result> ExecuteAsync(LeaveApplication application, ApproveLeaveCommand command, CancellationToken cancellationToken)
    {
        var decided = LeaveActions.Decide(application, LeaveDecision.Approve, command.Remarks, user, clock);
        if (decided.IsSuccess && application is { HalfDay: true, StartDate: { } date })
        {
            await RederiveAsync(application, date, cancellationToken);
        }

        if (decided.IsSuccess)
        {
            await unpaidDays.RefreshAsync(application, cancellationToken);
        }

        return decided;
    }

    private async Task RederiveAsync(LeaveApplication application, DateOnly date, CancellationToken cancellationToken)
    {
        if (await attendance.RecordOfAsync(application.EmployeeId, date, cancellationToken) is not { CheckIn: not null } record
            || await employees.FindAsync(application.EmployeeId, cancellationToken) is not { } employee
            || await attendance.ShiftForAsync(record.ShiftId, cancellationToken) is not { } shift
            || await attendance.CalendarDayAsync(employee, shift, date, cancellationToken) is not null)
        {
            return;
        }

        record.Rederive(shift.Rules, application.HalfDayPeriod);
    }
}

/// <summary>Submitted to Rejected; the remarks are the reason. Nobody rejects their own request.</summary>
internal sealed class RejectLeaveAction(ICurrentUser user, IClock clock) : ILeaveCommandAction<RejectLeaveCommand>
{
    public Task<Result> ExecuteAsync(LeaveApplication application, RejectLeaveCommand command, CancellationToken cancellationToken) =>
        Task.FromResult(LeaveActions.Decide(application, LeaveDecision.Reject, command.Remarks, user, clock));
}

/// <summary>Submitted, or approved leave that has not started, to Cancelled. Days it made unpaid in leave next to it are paid again.</summary>
internal sealed class CancelLeaveAction(ICurrentUser user, IClock clock, UnpaidLeaveDayService unpaidDays) : ILeaveCommandAction<CancelLeaveCommand>
{
    public async Task<Result> ExecuteAsync(LeaveApplication application, CancelLeaveCommand command, CancellationToken cancellationToken)
    {
        var actor = LeaveActions.ActorOf(user);
        if (actor.IsFailure)
        {
            return actor;
        }

        var remarks = LeaveActions.CheckRemarks(command.Remarks);
        if (remarks.IsFailure)
        {
            return remarks;
        }

        var wasApproved = application.Status == LeaveStatus.Approved;
        var cancelled = application.Cancel(actor.Value, command.Remarks, clock.Today);
        if (cancelled.IsSuccess && wasApproved)
        {
            await unpaidDays.RefreshAsync(application, cancellationToken);
        }

        return cancelled;
    }
}

/// <summary>
/// Keeps unpaid days of approved leave paid, with a reason. The days then use the balance again, so it must have them left. Nobody
/// does it for their own leave.
/// </summary>
internal sealed class WaiveUnpaidDaysAction(
    ICurrentUser user,
    IClock clock,
    IRepository<LeaveApplication> applications,
    IRepository<Employee> employees,
    LeaveBalanceService balances,
    UnpaidLeaveDayService unpaidDays) : ILeaveCommandAction<WaiveUnpaidDaysCommand>
{
    public async Task<Result> ExecuteAsync(LeaveApplication application, WaiveUnpaidDaysCommand command, CancellationToken cancellationToken)
    {
        var actor = LeaveActions.ActorOf(user);
        if (actor.IsFailure)
        {
            return actor;
        }

        if (application is not { StartDate: { } start, EndDate: { } end }
            || await employees.FindAsync(application.EmployeeId, cancellationToken) is not { } employee)
        {
            return Result.Failure(AppError.Conflict("Only approved leave has unpaid days to waive."));
        }

        // The balance of the year the leave starts in; it does not count the unpaid days yet.
        var lines = await balances.ForEmployeeAsync(employee, start.Year, cancellationToken);
        var waived = application.WaiveUnpaidDays(
            actor.Value,
            command.Dates,
            command.Reason,
            clock.Today,
            lines.FirstOrDefault(line => line.LeaveTypeId == application.LeaveTypeId)?.Available,
            await unpaidDays.ClosedMonthsAsync(start, end, cancellationToken));
        if (waived.IsSuccess)
        {
            applications.MarkModified(application);
        }

        return waived;
    }
}

internal static class LeaveActions
{
    public static Result<LeaveActor> ActorOf(ICurrentUser user) =>
        user is { IsAuthenticated: true, UserId: not null }
            ? Result.Success(new LeaveActor(user.UserId, user.EmployeeId, user.DisplayName))
            : Result.Failure<LeaveActor>(AppError.Unauthorized("Sign in to act on a leave request."));

    /// <summary>The remarks are kept in a column of 250 characters.</summary>
    public static Result CheckRemarks(string? remarks) =>
        remarks is not null && remarks.Trim().Length > LeaveApplicationLimits.RemarksMaxLength
            ? Result.Failure(AppError.Validation(
                $"Remarks must be at most {LeaveApplicationLimits.RemarksMaxLength} characters.",
                "remarks",
                $"Remarks must be at most {LeaveApplicationLimits.RemarksMaxLength} characters."))
            : Result.Success();

    public static Result Decide(
        LeaveApplication application,
        LeaveDecision decision,
        string? remarks,
        ICurrentUser user,
        IClock clock)
    {
        var actor = ActorOf(user);
        if (actor.IsFailure)
        {
            return actor;
        }

        var checkedRemarks = CheckRemarks(remarks);
        return checkedRemarks.IsFailure
            ? checkedRemarks
            : application.Decide(decision, actor.Value, remarks, clock.Today);
    }
}

/// <summary>
/// Works the unpaid days of approved leave, and of the leave in a row with it, out again with the rule, the holidays and the
/// attendance of now. Waived days stay waived and finished payroll months stay as they are. Nobody does it for their own leave.
/// </summary>
internal sealed class RefreshUnpaidDaysAction(ICurrentUser user, UnpaidLeaveDayService unpaidDays) : ILeaveCommandAction<RefreshUnpaidDaysCommand>
{
    public async Task<Result> ExecuteAsync(LeaveApplication application, RefreshUnpaidDaysCommand command, CancellationToken cancellationToken)
    {
        var actor = LeaveActions.ActorOf(user);
        if (actor.IsFailure)
        {
            return actor;
        }

        if (actor.Value.EmployeeId == application.EmployeeId)
        {
            return Result.Failure(AppError.Conflict("You cannot change the unpaid days of your own leave."));
        }

        if (application.Status != LeaveStatus.Approved)
        {
            return Result.Failure(AppError.Conflict(
                $"Only approved leave has unpaid days (this one is {LeaveStatusText.ToText(application.Status)})."));
        }

        await unpaidDays.RefreshAsync(application, cancellationToken, always: true);
        return Result.Success();
    }
}
