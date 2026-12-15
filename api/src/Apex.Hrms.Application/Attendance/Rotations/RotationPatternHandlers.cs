using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using FluentValidation;

namespace Apex.Hrms.Application.Attendance.Rotations;

/// <summary>
/// PUT /api/rotation-patterns/{id}: the generic update flow, except that the domain is told whether the pattern is in use, so a
/// change of the steps of a pattern a timeline row names is a conflict (decision D6: copy the pattern instead). Name, colour and
/// code may change; unchanged steps are not written at all. The database trigger TR_RotationPatternStep_InUseIsFixed guards the
/// same rule against a race (a row that names the pattern added in between): its THROW 51201 becomes the same 409.
/// </summary>
internal sealed class RotationPatternUpdateHandler(
    IValidator<RotationPatternUpdateRequest> validator,
    ISaveRules<RotationPattern, RotationPatternDetails> rules,
    EntityLoader<RotationPattern> loader,
    RotationPatternUsage usage,
    RotationPatternMapping mapping,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IUpdateHandler<RotationPatternUpdateRequest, RotationPatternDto>
{
    public async Task<Result<RotationPatternDto>> HandleAsync(int id, RotationPatternUpdateRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<RotationPatternDto>(valid.Error);
        }

        var loaded = await loader.LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<RotationPatternDto>(loaded.Error);
        }

        var pattern = loaded.Value;
        var details = request.ToDetails();
        var consistent = RotationPattern.Validate(details);
        if (consistent.IsFailure)
        {
            return Result.Failure<RotationPatternDto>(consistent.Error);
        }

        var inUse = await usage.InUseAsync(pattern.Id, cancellationToken);
        if (inUse && !pattern.HasSameSteps(details))
        {
            return Result.Failure<RotationPatternDto>(AppError.Conflict(RotationPattern.InUseStepsMessage));
        }

        var allowed = await rules.CheckUpdateAsync(pattern, details, cancellationToken);
        if (allowed.IsFailure)
        {
            return Result.Failure<RotationPatternDto>(allowed.Error);
        }

        var updated = pattern.Update(details, inUse);
        if (updated.IsFailure)
        {
            return Result.Failure<RotationPatternDto>(updated.Error);
        }

        activity.Record(mapping.ActivityCategory, ActivityMessages.Updated(mapping.Label, mapping.Describe(pattern)));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<RotationPatternDto>(saved.Error)
            : Result.Success(RotationPatternMapping.ToDto(pattern, inUse));
    }
}

/// <summary>
/// DELETE /api/rotation-patterns/{id}: refused (409) while a timeline row names the pattern (the foreign key has no cascade);
/// deactivate it instead. Its steps go with it (ON DELETE CASCADE).
/// </summary>
internal sealed class RotationPatternDeleteHandler(
    EntityLoader<RotationPattern> loader,
    RotationPatternUsage usage,
    IRepository<RotationPattern> patterns,
    RotationPatternMapping mapping,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IDeleteHandler<RotationPatternDto>
{
    public const string InUseMessage = "This rotation pattern is in use and cannot be deleted. Deactivate it instead.";

    public async Task<Result> HandleAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure(loaded.Error);
        }

        if (await usage.InUseAsync(id, cancellationToken))
        {
            return Result.Failure(AppError.Conflict(InUseMessage));
        }

        activity.Record(mapping.ActivityCategory, ActivityMessages.Deleted(mapping.Label, mapping.Describe(loaded.Value)));
        patterns.Remove(loaded.Value);
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);

        // A row that names the pattern was added after the check: the save deletes the (loaded) steps first, and the step trigger
        // refuses with 51201, which the persistence layer reports with the steps message. Answer as the check above would.
        return saved.IsFailure && saved.Error.Type == ErrorType.Conflict && saved.Error.Message == RotationPattern.InUseStepsMessage
            ? Result.Failure(AppError.Conflict(InUseMessage))
            : saved;
    }
}

/// <summary>The generic "get all" with <c>inUse</c> filled in for every pattern, in one query.</summary>
internal sealed class RotationPatternGetAllHandler(
    GetAllHandler<RotationPattern, RotationPatternDto> inner,
    RotationPatternUsage usage) : IGetAllHandler<RotationPatternDto>
{
    public async Task<Result<IReadOnlyList<RotationPatternDto>>> HandleAsync(CancellationToken cancellationToken)
    {
        var all = await inner.HandleAsync(cancellationToken);
        if (all.IsFailure)
        {
            return all;
        }

        var used = await usage.InUseAsync([.. all.Value.Select(dto => dto.Id)], cancellationToken);
        return Result.Success<IReadOnlyList<RotationPatternDto>>([.. all.Value.Select(dto => dto with { InUse = used.Contains(dto.Id) })]);
    }
}

/// <summary>The generic page query with <c>inUse</c> filled in for the patterns of the page, in one query.</summary>
internal sealed class RotationPatternQueryHandler(
    QueryHandler<RotationPattern, RotationPatternDto, RotationPatternFilter> inner,
    RotationPatternUsage usage) : IQueryHandler<RotationPatternDto, RotationPatternFilter>
{
    public async Task<Result<PagedResult<RotationPatternDto>>> HandleAsync(
        PageRequest<RotationPatternFilter> request,
        CancellationToken cancellationToken)
    {
        var page = await inner.HandleAsync(request, cancellationToken);
        if (page.IsFailure || page.Value.Items.Count == 0)
        {
            return page;
        }

        var used = await usage.InUseAsync([.. page.Value.Items.Select(dto => dto.Id)], cancellationToken);
        return Result.Success(page.Value.Map(dto => dto with { InUse = used.Contains(dto.Id) }));
    }
}

/// <summary>The generic "get by id" with <c>inUse</c> filled in.</summary>
internal sealed class RotationPatternGetByIdHandler(
    GetByIdHandler<RotationPattern, RotationPatternDto> inner,
    RotationPatternUsage usage) : IGetByIdHandler<RotationPatternDto>
{
    public async Task<Result<RotationPatternDto>> HandleAsync(int id, CancellationToken cancellationToken)
    {
        var found = await inner.HandleAsync(id, cancellationToken);
        return found.IsFailure
            ? found
            : Result.Success(found.Value with { InUse = await usage.InUseAsync(id, cancellationToken) });
    }
}

/// <summary>Activate or deactivate (the generic command flow) with <c>inUse</c> filled in on the answer.</summary>
internal sealed class RotationPatternStatusHandler<TCommand>(
    CommandHandler<RotationPattern, TCommand, RotationPatternDto> inner,
    RotationPatternUsage usage) : ICommandHandler<TCommand, RotationPatternDto>
    where TCommand : IEntityCommand
{
    public async Task<Result<RotationPatternDto>> HandleAsync(TCommand command, CancellationToken cancellationToken)
    {
        var done = await inner.HandleAsync(command, cancellationToken);
        return done.IsFailure
            ? done
            : Result.Success(done.Value with { InUse = await usage.InUseAsync(done.Value.Id, cancellationToken) });
    }
}

/// <summary>The activity wording of activate and deactivate: <c>Rotation pattern "Two-week day/night" activated</c>.</summary>
internal sealed class RotationPatternStatusActivity(RotationPatternMapping mapping) :
    ICommandActivity<RotationPattern, ActivateCommand>,
    ICommandActivity<RotationPattern, DeactivateCommand>
{
    public string Describe(RotationPattern entity, ActivateCommand command) => ActivityMessages.Activated(mapping.Label, mapping.Describe(entity));

    public string Describe(RotationPattern entity, DeactivateCommand command) => ActivityMessages.Deactivated(mapping.Label, mapping.Describe(entity));
}
