using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Application.Payroll.OvertimePolicies;

/// <summary>
/// One at a time: processing a payroll run, returning it to draft, deciding an overtime request and every change of an overtime
/// policy hold this lock from before their first read until their save is committed, so neither a policy nor an approval can
/// change in the middle of a calculation.
/// </summary>
internal static class OvertimeLock
{
    public static readonly ApplicationLock Exclusive = new(
        "overtime-pay",
        "Payroll, an overtime decision or an overtime policy is being changed right now. Try again.");

    /// <summary>Runs the work inside a transaction that holds the lock; it is committed only when the work succeeds.</summary>
    public static async Task<Result<T>> RunAsync<T>(IUnitOfWork unitOfWork, Func<Task<Result<T>>> work, CancellationToken cancellationToken)
    {
        var begun = await unitOfWork.BeginTransactionAsync(Exclusive, cancellationToken);
        if (begun.IsFailure)
        {
            return Result.Failure<T>(begun.Error);
        }

        await using var transaction = begun.Value;
        var result = await work();
        if (result.IsSuccess)
        {
            await transaction.CommitAsync(cancellationToken);
        }

        return result;
    }

    /// <inheritdoc cref="RunAsync{T}(IUnitOfWork, Func{Task{Result{T}}}, CancellationToken)"/>
    public static async Task<Result> RunAsync(IUnitOfWork unitOfWork, Func<Task<Result>> work, CancellationToken cancellationToken)
    {
        var result = await RunAsync(
            unitOfWork,
            async () =>
            {
                var done = await work();
                return done.IsSuccess ? Result.Success(true) : Result.Failure<bool>(done.Error);
            },
            cancellationToken);
        return result.IsSuccess ? Result.Success() : Result.Failure(result.Error);
    }
}

/// <summary>A command handler whose whole work, its first read included, runs under the overtime lock.</summary>
internal sealed class OvertimeLockedCommandHandler<TCommand, TDto>(ICommandHandler<TCommand, TDto> inner, IUnitOfWork unitOfWork)
    : ICommandHandler<TCommand, TDto>
    where TCommand : IEntityCommand
{
    public Task<Result<TDto>> HandleAsync(TCommand command, CancellationToken cancellationToken) =>
        OvertimeLock.RunAsync(unitOfWork, () => inner.HandleAsync(command, cancellationToken), cancellationToken);
}
