using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll.Overtime;
using FluentValidation;

namespace Apex.Hrms.Application.Payroll.OvertimePolicies;

// Overtime policies are versions with dates, not records with a status, so they have their own flows. Every change runs under the
// overtime lock; every activity entry names the policy and never an amount or a rate.

internal sealed class OvertimePolicyGetAllHandler(
    IRepository<OvertimePolicy> repository,
    OvertimePolicyUsage usage,
    OvertimePolicyMapping mapper) : IGetAllHandler<OvertimePolicyDto>
{
    public async Task<Result<IReadOnlyList<OvertimePolicyDto>>> HandleAsync(CancellationToken cancellationToken)
    {
        var policies = await repository.ListAsync(Predicates.Always<OvertimePolicy>(), cancellationToken);
        var lastUsed = await usage.LastUsedAsync([.. policies.Select(policy => policy.Id)], cancellationToken);
        return Result.Success<IReadOnlyList<OvertimePolicyDto>>(
            [.. policies.Select(policy => mapper.ToDto(policy, lastUsed.TryGetValue(policy.Id, out var date) ? date : null))]);
    }
}

internal sealed class OvertimePolicyGetHandler(
    EntityLoader<OvertimePolicy> loader,
    OvertimePolicyUsage usage,
    OvertimePolicyMapping mapper) : IGetByIdHandler<OvertimePolicyDto>
{
    public async Task<Result<OvertimePolicyDto>> HandleAsync(int id, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        return loaded.IsFailure
            ? Result.Failure<OvertimePolicyDto>(loaded.Error)
            : Result.Success(mapper.ToDto(loaded.Value, await usage.LastUsedAsync(id, cancellationToken)));
    }
}

internal sealed class OvertimePolicyQueryHandler(
    QueryHandler<OvertimePolicy, OvertimePolicy, OvertimePolicyFilter> inner,
    OvertimePolicyUsage usage,
    OvertimePolicyMapping mapper) : IQueryHandler<OvertimePolicyDto, OvertimePolicyFilter>
{
    public async Task<Result<PagedResult<OvertimePolicyDto>>> HandleAsync(
        PageRequest<OvertimePolicyFilter> request,
        CancellationToken cancellationToken)
    {
        var page = await inner.HandleAsync(request, cancellationToken);
        if (page.IsFailure)
        {
            return Result.Failure<PagedResult<OvertimePolicyDto>>(page.Error);
        }

        var lastUsed = await usage.LastUsedAsync([.. page.Value.Items.Select(policy => policy.Id)], cancellationToken);
        return Result.Success(page.Value.Map(policy =>
            mapper.ToDto(policy, lastUsed.TryGetValue(policy.Id, out var date) ? date : null)));
    }
}

/// <summary>A new version: its group must be free of overlap (and, for everyone, of gaps).</summary>
internal sealed class OvertimePolicyCreateHandler(
    IValidator<OvertimePolicyCreateRequest> validator,
    OvertimePolicyRules rules,
    IRepository<OvertimePolicy> repository,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    OvertimePolicyMapping mapper) : ICreateHandler<OvertimePolicyCreateRequest, OvertimePolicyDto>
{
    public async Task<Result<OvertimePolicyDto>> HandleAsync(OvertimePolicyCreateRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        return valid.IsFailure
            ? Result.Failure<OvertimePolicyDto>(valid.Error)
            : await OvertimeLock.RunAsync(unitOfWork, () => CreateAsync(request.ToDetails(), cancellationToken), cancellationToken);
    }

    private async Task<Result<OvertimePolicyDto>> CreateAsync(OvertimePolicyDetails details, CancellationToken cancellationToken)
    {
        var allowed = OvertimePolicy.Validate(details);
        if (allowed.IsSuccess)
        {
            allowed = await rules.CheckReferencesAsync(details.Group, details.Terms, cancellationToken);
        }

        if (allowed.IsSuccess)
        {
            allowed = await rules.CheckGroupAsync(details, excludedId: 0, cancellationToken);
        }

        if (allowed.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(allowed.Error);
        }

        var created = OvertimePolicy.Create(details);
        if (created.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(created.Error);
        }

        repository.Add(created.Value);
        activity.Record(mapper.ActivityCategory, ActivityMessages.Created(mapper.Label, mapper.Describe(created.Value)));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<OvertimePolicyDto>(saved.Error)
            : Result.Success(mapper.ToDto(created.Value, lastUsedOn: null));
    }
}

/// <summary>Changes a version no payslip used, its group and dates included, while the groups stay free of overlap and gaps.</summary>
internal sealed class OvertimePolicyUpdateHandler(
    IValidator<OvertimePolicyUpdateRequest> validator,
    EntityLoader<OvertimePolicy> loader,
    OvertimePolicyRules rules,
    OvertimePolicyUsage usage,
    IRepository<OvertimePolicy> repository,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    OvertimePolicyMapping mapper) : IUpdateHandler<OvertimePolicyUpdateRequest, OvertimePolicyDto>
{
    public async Task<Result<OvertimePolicyDto>> HandleAsync(int id, OvertimePolicyUpdateRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        return valid.IsFailure
            ? Result.Failure<OvertimePolicyDto>(valid.Error)
            : await OvertimeLock.RunAsync(unitOfWork, () => UpdateAsync(id, request, cancellationToken), cancellationToken);
    }

    private async Task<Result<OvertimePolicyDto>> UpdateAsync(int id, OvertimePolicyUpdateRequest request, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(loaded.Error);
        }

        var policy = loaded.Value;
        var details = request.ToDetails();
        var lastUsedOn = await usage.LastUsedAsync(id, cancellationToken);
        var allowed = OvertimePolicy.EnsureUnused(lastUsedOn);
        if (allowed.IsSuccess)
        {
            allowed = OvertimePolicy.Validate(details);
        }

        if (allowed.IsSuccess)
        {
            allowed = await rules.CheckReferencesAsync(details.Group, details.Terms, cancellationToken);
        }

        if (allowed.IsSuccess)
        {
            allowed = OvertimePolicyRules.CheckStaysForEveryone(policy, details.Group);
        }

        if (allowed.IsSuccess)
        {
            allowed = await rules.CheckGroupAsync(details, id, cancellationToken);
        }

        if (allowed.IsSuccess)
        {
            allowed = policy.Update(details, lastUsedOn);
        }

        if (allowed.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(allowed.Error);
        }

        // A change of the rates or components alone must still move the row version and the audit columns of the policy.
        repository.MarkModified(policy);
        activity.Record(mapper.ActivityCategory, ActivityMessages.Updated(mapper.Label, mapper.Describe(policy)));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<OvertimePolicyDto>(saved.Error)
            : Result.Success(mapper.ToDto(policy, lastUsedOn: null));
    }
}

/// <summary>
/// Deletes a version no payslip used. The version right before it takes over its end; the group for everyone keeps a version for
/// every date it had one. The payroll permission to do this is Edit (the seed has no payroll Delete).
/// </summary>
internal sealed class OvertimePolicyDeleteHandler(
    EntityLoader<OvertimePolicy> loader,
    OvertimePolicyRules rules,
    OvertimePolicyUsage usage,
    IRepository<OvertimePolicy> repository,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    OvertimePolicyMapping mapper) : IDeleteHandler<OvertimePolicyDto>
{
    public const string OnlyVersionMessage = "The only version of the policy for everyone cannot be deleted.";

    public const string FirstVersionMessage = "The first version of the policy for everyone cannot be deleted: the dates it covers would have no policy.";

    public Task<Result> HandleAsync(int id, string? rowVersion, CancellationToken cancellationToken) =>
        OvertimeLock.RunAsync(unitOfWork, () => DeleteAsync(id, rowVersion, cancellationToken), cancellationToken);

    private async Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure(loaded.Error);
        }

        var policy = loaded.Value;
        var unused = OvertimePolicy.EnsureUnused(await usage.LastUsedAsync(id, cancellationToken));
        if (unused.IsFailure)
        {
            return unused;
        }

        var versions = await rules.VersionsOfAsync(policy.Group, cancellationToken);
        var dayBefore = policy.EffectiveFrom.AddDays(-1);
        var previousId = versions.FirstOrDefault(other => other.Id != id && other.EffectiveTo == dayBefore)?.Id;
        if (policy.IsDefault && previousId is null)
        {
            return Result.Failure(AppError.Conflict(versions.Count == 1 ? OnlyVersionMessage : FirstVersionMessage));
        }

        if (previousId is { } before && await repository.FindAsync(before, cancellationToken) is { } previous)
        {
            previous.TakeOverEndOf(policy);
            repository.MarkModified(previous);
        }

        activity.Record(mapper.ActivityCategory, ActivityMessages.Deleted(mapper.Label, mapper.Describe(policy)));
        repository.Remove(policy);
        return await unitOfWork.SaveChangesAsync(cancellationToken);
    }
}

/// <summary>Adds a version from a later date, after every date a payslip used, and returns it. The revised version ends the day before.</summary>
internal sealed class ReviseOvertimePolicyHandler(
    IValidator<OvertimePolicyReviseRequest> validator,
    EntityLoader<OvertimePolicy> loader,
    OvertimePolicyRules rules,
    OvertimePolicyUsage usage,
    IRepository<OvertimePolicy> repository,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    OvertimePolicyMapping mapper) : ICommandHandler<ReviseOvertimePolicyCommand, OvertimePolicyDto>
{
    public async Task<Result<OvertimePolicyDto>> HandleAsync(ReviseOvertimePolicyCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request ?? new OvertimePolicyReviseRequest();
        var valid = await validator.CheckAsync(request, cancellationToken);
        return valid.IsFailure
            ? Result.Failure<OvertimePolicyDto>(valid.Error)
            : await OvertimeLock.RunAsync(unitOfWork, () => ReviseAsync(command.Id, request, cancellationToken), cancellationToken);
    }

    private async Task<Result<OvertimePolicyDto>> ReviseAsync(int id, OvertimePolicyReviseRequest request, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(loaded.Error);
        }

        var policy = loaded.Value;
        var terms = request.ToTerms();
        var lastUsedOn = await usage.LastUsedAsync(id, cancellationToken);
        var allowed = policy.ValidateRevision(request.EffectiveFrom, terms, lastUsedOn);
        if (allowed.IsSuccess)
        {
            allowed = await rules.CheckComponentsAsync(terms, cancellationToken);
        }

        if (allowed.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(allowed.Error);
        }

        var revised = policy.Revise(request.EffectiveFrom, terms, lastUsedOn);
        if (revised.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(revised.Error);
        }

        repository.MarkModified(policy);
        repository.Add(revised.Value);
        activity.Record(
            mapper.ActivityCategory,
            $"{mapper.Label} \"{mapper.Describe(revised.Value)}\" revised from {OvertimePolicyMapping.Iso(request.EffectiveFrom)}");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<OvertimePolicyDto>(saved.Error)
            : Result.Success(mapper.ToDto(revised.Value, lastUsedOn: null));
    }
}

/// <summary>
/// Ends a version of a group other than everyone's, not before the last date a payslip used and never later than it already ends, so
/// it cannot reach into the next version.
/// </summary>
internal sealed class EndOvertimePolicyHandler(
    EntityLoader<OvertimePolicy> loader,
    OvertimePolicyUsage usage,
    IRepository<OvertimePolicy> repository,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    OvertimePolicyMapping mapper) : ICommandHandler<EndOvertimePolicyCommand, OvertimePolicyDto>
{
    public Task<Result<OvertimePolicyDto>> HandleAsync(EndOvertimePolicyCommand command, CancellationToken cancellationToken) =>
        OvertimeLock.RunAsync(unitOfWork, () => EndAsync(command, cancellationToken), cancellationToken);

    private async Task<Result<OvertimePolicyDto>> EndAsync(EndOvertimePolicyCommand command, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(loaded.Error);
        }

        var policy = loaded.Value;
        var lastUsedOn = await usage.LastUsedAsync(command.Id, cancellationToken);
        var ended = policy.End(command.EffectiveTo, lastUsedOn);
        if (ended.IsFailure)
        {
            return Result.Failure<OvertimePolicyDto>(ended.Error);
        }

        repository.MarkModified(policy);
        activity.Record(
            mapper.ActivityCategory,
            $"{mapper.Label} \"{mapper.Describe(policy)}\" ends on {OvertimePolicyMapping.Iso(policy.EffectiveTo!.Value)}");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<OvertimePolicyDto>(saved.Error)
            : Result.Success(mapper.ToDto(policy, lastUsedOn));
    }
}

/// <summary>Works out one entry with a policy as it would be created. Saves nothing.</summary>
public interface IOvertimePreviewHandler
{
    Task<Result<OvertimePreviewDto>> HandleAsync(OvertimePreviewRequest request, CancellationToken cancellationToken);
}

/// <summary>
/// Every selected component counts as if it were in the structure, the punches are not looked at, the caps start empty, and both
/// sides of midnight are the given kind of day. The group, the dates and a blank name do not matter for the figures.
/// </summary>
internal sealed class OvertimePreviewHandler(
    IValidator<OvertimePreviewRequest> validator,
    IValidator<OvertimePolicyCreateRequest> policyValidator,
    OvertimePolicyRules rules,
    IClock clock) : IOvertimePreviewHandler
{
    public async Task<Result<OvertimePreviewDto>> HandleAsync(OvertimePreviewRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<OvertimePreviewDto>(valid.Error);
        }

        var body = request.Policy! with { Name = string.IsNullOrWhiteSpace(request.Policy.Name) ? "Preview" : request.Policy.Name };
        valid = await policyValidator.CheckAsync(body, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<OvertimePreviewDto>(valid.Error);
        }

        var today = clock.Today;
        var details = new OvertimePolicyDetails(
            new OvertimeGroup(null, null, null),
            today,
            EffectiveTo: null,
            body.ToTerms() with { MinutesSource = OvertimeMinutesSource.Approved });
        valid = OvertimePolicy.Validate(details);
        if (valid.IsSuccess)
        {
            valid = await rules.CheckComponentsAsync(details.Terms, cancellationToken);
        }

        if (valid.IsFailure)
        {
            return Result.Failure<OvertimePreviewDto>(valid.Error);
        }

        // A policy for everyone must exist before any other group; the preview of the missing one itself is allowed.
        if (!body.ToDetails().Group.IsEveryone && !await rules.HasPolicyForEveryoneAsync(cancellationToken))
        {
            return Result.Failure<OvertimePreviewDto>(AppError.Conflict(OvertimePolicyRules.NoPolicyForEveryone));
        }

        var policy = OvertimePolicy.Create(details).Value;
        var month = new OvertimeMonth(request.BasicSalary, request.WorkingDays, await rules.ComponentsOfAsync(details.Terms, cancellationToken));
        var day = new OvertimeDay(OvertimeDayTypeText.Parse(request.DayType), request.ShiftHours);
        var result = OvertimeCalculator.Calculate(new OvertimeInput(
            [new OvertimeEntry(1, today, request.StartTime, request.EndTime, policy)],
            _ => month,
            _ => day,
            [],
            []));
        return Result.Success(new OvertimePreviewDto(
            OvertimeCalculator.IsEligible(policy, request.BasicSalary),
            result.Outcomes[0].ApprovedMinutes,
            result.PayableMinutes,
            OvertimeCalculator.HourlyRate(policy, month, day),
            [.. result.Lines.Select(line => new PayLineDto(line.Code, line.Name, line.Amount, line.Basis))],
            result.Lines.Sum(line => line.Amount),
            result.Details[0].Note));
    }
}
