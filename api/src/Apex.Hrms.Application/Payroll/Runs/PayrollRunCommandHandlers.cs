using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Payroll.Runs;

// The workflow moves of a payroll run. Each one loads the run inside the access scope and against the row version, runs the
// domain move, writes its activity entry (the wording of the frontend's mock; never an amount, a name or a bank number) in the
// same save, and returns the run with its new row version. The user must be signed in: the run keeps who processed and who
// approved it, and nobody approves what they processed.

/// <summary>The signed-in account that acts on a run.</summary>
internal static class PayrollActors
{
    public static Result<PayrollActor> ActorOf(ICurrentUser user) =>
        user is { IsAuthenticated: true, UserId: { } userId }
            ? Result.Success(new PayrollActor(userId, user.DisplayName))
            : Result.Failure<PayrollActor>(AppError.Unauthorized("Sign in to act on a payroll period."));
}

/// <summary>
/// Draft to Pending Approval: earlier periods are finished, the payslips are calculated and kept together with the run. Runs under
/// the overtime lock, so no policy or approval changes in the middle of the calculation.
/// </summary>
internal sealed class ProcessPayrollRunHandler(
    EntityLoader<PayrollRun> loader,
    PayrollProcessor processor,
    IRepository<Payslip> payslips,
    ICurrentUser user,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    PayrollRunMapping mapper) : ICommandHandler<ProcessPayrollRunCommand, PayrollRunDto>
{
    public async Task<Result<PayrollRunDto>> HandleAsync(ProcessPayrollRunCommand command, CancellationToken cancellationToken)
    {
        var actor = PayrollActors.ActorOf(user);
        if (actor.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(actor.Error);
        }

        return await OvertimeLock.RunAsync(unitOfWork, () => ProcessAsync(command, actor.Value, cancellationToken), cancellationToken);
    }

    private async Task<Result<PayrollRunDto>> ProcessAsync(ProcessPayrollRunCommand command, PayrollActor actor, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(loaded.Error);
        }

        var run = loaded.Value;
        var allowed = run.EnsureCanProcess();
        if (allowed.IsSuccess)
        {
            allowed = await processor.EnsureEarlierPeriodsFinishedAsync(run, cancellationToken);
        }

        if (allowed.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(allowed.Error);
        }

        var processed = await processor.ProcessAsync(run, actor.UserId, cancellationToken);
        if (processed.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(processed.Error);
        }

        var result = run.Process(actor, processed.Value.Totals, processed.Value.Warnings, clock.Today, clock.UtcNow.UtcDateTime);
        if (result.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(result.Error);
        }

        foreach (var payslip in processed.Value.Payslips)
        {
            payslips.Add(payslip);
        }

        activity.Record(
            mapper.ActivityCategory,
            $"Payroll for {run.PeriodName} processed ({processed.Value.Payslips.Count.ToString(CultureInfo.InvariantCulture)} payslips)");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<PayrollRunDto>(saved.Error) : Result.Success(mapper.ToDto(run));
    }
}

/// <summary>
/// Pending Approval to Approved, by a user other than the one who processed the run and other than whoever created or last changed
/// an overtime policy that a payslip of the run used (an entry that pays nothing under it included).
/// </summary>
internal sealed class ApprovePayrollRunHandler(
    EntityLoader<PayrollRun> loader,
    IReadModel read,
    FineIssueFinder fineIssues,
    ICurrentUser user,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    PayrollRunMapping mapper) : ICommandHandler<ApprovePayrollRunCommand, PayrollRunDto>
{
    public const string PolicyAuthorMessage = "You set an overtime policy this payroll uses, so someone else must approve it.";

    public async Task<Result<PayrollRunDto>> HandleAsync(ApprovePayrollRunCommand command, CancellationToken cancellationToken)
    {
        var actor = PayrollActors.ActorOf(user);
        if (actor.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(actor.Error);
        }

        var loaded = await loader.LoadForChangeAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(loaded.Error);
        }

        var run = loaded.Value;
        var allowed = run.EnsureCanApprove(actor.Value);
        if (allowed.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(allowed.Error);
        }

        if (await SetAUsedPolicyAsync(run.Id, actor.Value.UserId, cancellationToken))
        {
            return Result.Failure<PayrollRunDto>(AppError.Conflict(PolicyAuthorMessage));
        }

        // Nobody is charged a late fine that is being disputed, or that the attendance no longer supports.
        var issues = await fineIssues.OfAsync(run, cancellationToken);
        if (issues.Count > 0)
        {
            return Result.Failure<PayrollRunDto>(FineIssueFinder.Refusal(issues));
        }

        var approved = run.Approve(actor.Value, clock.Today);
        if (approved.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(approved.Error);
        }

        activity.Record(mapper.ActivityCategory, $"Payroll for {run.PeriodName} approved");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<PayrollRunDto>(saved.Error) : Result.Success(mapper.ToDto(run));
    }

    /// <summary>Whether the user created or last changed a policy that a payslip of the run used. The seeded policy has no author.</summary>
    private async Task<bool> SetAUsedPolicyAsync(int runId, int userId, CancellationToken cancellationToken) =>
        await read.CountAsync(
            from row in read.Query<PayslipOvertime>()
            join payslip in read.Query<Payslip>() on row.PayslipId equals payslip.Id
            join policy in read.Query<OvertimePolicy>() on row.OvertimePolicyId equals policy.Id
            where payslip.PayrollRunId == runId && (policy.CreatedByUserId == userId || policy.ModifiedByUserId == userId)
            select row.Id,
            cancellationToken) > 0;
}

/// <summary>Approved to Paid. Sample only: nothing is paid and no bank is contacted.</summary>
internal sealed class MarkPayrollRunPaidHandler(
    EntityLoader<PayrollRun> loader,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    PayrollRunMapping mapper) : ICommandHandler<MarkPayrollRunPaidCommand, PayrollRunDto>
{
    public async Task<Result<PayrollRunDto>> HandleAsync(MarkPayrollRunPaidCommand command, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(loaded.Error);
        }

        var run = loaded.Value;
        var paid = run.MarkPaid(clock.Today);
        if (paid.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(paid.Error);
        }

        activity.Record(mapper.ActivityCategory, $"Payroll for {run.PeriodName} marked as paid (sample)");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<PayrollRunDto>(saved.Error) : Result.Success(mapper.ToDto(run));
    }
}

/// <summary>
/// Pending Approval or Approved back to Draft. The run is saved as Draft first and its payslips and warnings are deleted
/// afterwards, in one transaction (see <see cref="IPayrollRunOutput"/>) under the overtime lock. Refused while another run's
/// payslips hold overtime of this period (a late approval): returning this run would leave that entry on neither.
/// </summary>
internal sealed class ReturnPayrollRunToDraftHandler(
    EntityLoader<PayrollRun> loader,
    IPayrollRunOutput output,
    IReadModel read,
    IUnitOfWork unitOfWork,
    IActivityRecorder activity,
    PayrollRunMapping mapper) : ICommandHandler<ReturnPayrollRunToDraftCommand, PayrollRunDto>
{
    public const int ReasonMaxLength = 200;

    public async Task<Result<PayrollRunDto>> HandleAsync(ReturnPayrollRunToDraftCommand command, CancellationToken cancellationToken)
    {
        var reason = command.Reason?.Trim() ?? string.Empty;
        if (reason.Length > ReasonMaxLength)
        {
            return Result.Failure<PayrollRunDto>(AppError.Validation(
                $"The reason must be at most {ReasonMaxLength} characters.",
                "reason",
                $"The reason must be at most {ReasonMaxLength} characters."));
        }

        return await OvertimeLock.RunAsync(unitOfWork, () => ReturnAsync(command, reason, cancellationToken), cancellationToken);
    }

    private async Task<Result<PayrollRunDto>> ReturnAsync(ReturnPayrollRunToDraftCommand command, string reason, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(loaded.Error);
        }

        var run = loaded.Value;
        if (run.Status is PayrollRunStatus.PendingApproval or PayrollRunStatus.Approved
            && await OtherRunPayingOvertimeAsync(run, cancellationToken) is { } other)
        {
            return Result.Failure<PayrollRunDto>(AppError.Conflict(other.Status == PayrollRunStatus.Paid
                ? $"{other.PeriodName} is paid and holds overtime of {run.PeriodName}, so {run.PeriodName} cannot return to draft any more."
                : $"{other.PeriodName} holds overtime of {run.PeriodName}. Return {other.PeriodName} to draft first."));
        }

        var returned = run.ReturnToDraft();
        if (returned.IsFailure)
        {
            return Result.Failure<PayrollRunDto>(returned.Error);
        }

        activity.Record(
            mapper.ActivityCategory,
            $"Payroll for {run.PeriodName} returned to draft{(reason.Length > 0 ? $": {reason}" : string.Empty)}");
        var saved = await output.SaveAndClearAsync(run.Id, cancellationToken);
        return saved.IsFailure ? Result.Failure<PayrollRunDto>(saved.Error) : Result.Success(mapper.ToDto(run));
    }

    /// <summary>The latest other run whose payslips hold overtime dated inside the period of <paramref name="run"/>.</summary>
    private Task<OtherRun?> OtherRunPayingOvertimeAsync(PayrollRun run, CancellationToken cancellationToken)
    {
        var id = run.Id;
        var start = run.StartDate;
        var end = run.EndDate;
        return read.FirstOrDefaultAsync(
            from row in read.Query<PayslipOvertime>()
            where row.Date >= start && row.Date <= end
            join payslip in read.Query<Payslip>() on row.PayslipId equals payslip.Id
            join other in read.Query<PayrollRun>() on payslip.PayrollRunId equals other.Id
            where other.Id != id
            orderby other.StartDate descending
            select new OtherRun(other.PeriodName, other.Status),
            cancellationToken);
    }

    private sealed record OtherRun(string PeriodName, PayrollRunStatus Status);
}
