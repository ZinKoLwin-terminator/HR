using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Fines;

public interface IFinePolicyHandler
{
    /// <summary>The rule for every company first, then the companies' own.</summary>
    Task<Result<IReadOnlyList<FinePolicyDto>>> ListAsync(CancellationToken cancellationToken);

    Task<Result<FinePolicyDto>> CreateAsync(FinePolicyRequest request, CancellationToken cancellationToken);

    Task<Result<FinePolicyDto>> UpdateAsync(int id, FinePolicyRequest request, CancellationToken cancellationToken);

    /// <summary>Only a company's own rule: it then follows the one for every company again.</summary>
    Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken);
}

/// <summary>The late-fine rules. They belong to no employee, so there is no row scope.</summary>
internal sealed class FinePolicyHandler(
    IRepository<FinePolicy> policies,
    IRepository<Company> companies,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IFinePolicyHandler
{
    private const string Label = "Attendance fine rule";

    public async Task<Result<IReadOnlyList<FinePolicyDto>>> ListAsync(CancellationToken cancellationToken)
    {
        var all = await policies.ListAsync(Predicates.Always<FinePolicy>(), cancellationToken);
        return Result.Success<IReadOnlyList<FinePolicyDto>>([.. all.OrderBy(policy => policy.CompanyId ?? 0).Select(ToDto)]);
    }

    public async Task<Result<FinePolicyDto>> CreateAsync(FinePolicyRequest request, CancellationToken cancellationToken)
    {
        var details = Details(request, request.CompanyId);
        if (details.IsFailure)
        {
            return Result.Failure<FinePolicyDto>(details.Error);
        }

        var companyId = request.CompanyId;
        if (companyId is { } wanted && !await companies.AnyAsync(company => company.Id == wanted, cancellationToken))
        {
            return Result.Failure<FinePolicyDto>(AppError.Validation($"Company #{wanted} was not found.", "companyId", "Choose an existing company."));
        }

        if (await policies.AnyAsync(policy => policy.CompanyId == companyId, cancellationToken))
        {
            return Result.Failure<FinePolicyDto>(AppError.Validation(
                "An attendance fine rule already exists for this scope.", "companyId", "A rule already exists."));
        }

        var created = FinePolicy.Create(details.Value);
        if (created.IsFailure)
        {
            return Result.Failure<FinePolicyDto>(created.Error);
        }

        policies.Add(created.Value);
        return await SaveAsync(created.Value, ActivityMessages.Created(Label, Subject(created.Value)), cancellationToken);
    }

    public async Task<Result<FinePolicyDto>> UpdateAsync(int id, FinePolicyRequest request, CancellationToken cancellationToken)
    {
        var loaded = await LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<FinePolicyDto>(loaded.Error);
        }

        var policy = loaded.Value;
        var details = Details(request, policy.CompanyId);
        var updated = details.IsFailure ? Result.Failure(details.Error) : policy.Update(details.Value);
        if (updated.IsFailure)
        {
            return Result.Failure<FinePolicyDto>(updated.Error);
        }

        // Also when only tiers changed: the row version of the rule guards them.
        policies.MarkModified(policy);
        return await SaveAsync(policy, ActivityMessages.Updated(Label, Subject(policy)), cancellationToken);
    }

    public async Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await LoadForChangeAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure(loaded.Error);
        }

        if (loaded.Value.CompanyId is null)
        {
            return Result.Failure(AppError.Conflict("The rule for every company cannot be deleted. Turn it off instead."));
        }

        policies.Remove(loaded.Value);
        activity.Record(ActivityCategories.Payroll, ActivityMessages.Deleted(Label, Subject(loaded.Value)));
        return await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    private static string Subject(FinePolicy policy) =>
        $"{(policy.CompanyId is { } companyId ? $"company #{companyId}" : "all companies")} ({LateFineModeText.ToText(policy.Mode)})";

    /// <summary>The request as details. Missing numbers become values the domain refuses, so every problem is reported together.</summary>
    private static Result<FinePolicyDetails> Details(FinePolicyRequest request, int? companyId)
    {
        if (!LateFineModeText.TryParse(request.Mode, out var mode))
        {
            return Result.Failure<FinePolicyDetails>(AppError.Validation(
                $"Mode must be {LateFineModeText.Map.OneOf}.", "mode", $"Mode must be {LateFineModeText.Map.OneOf}."));
        }

        var tiers = new List<FinePolicyTierDetails>();
        foreach (var tier in request.Tiers ?? [])
        {
            if (tier is null || !LateFineMethodText.TryParse(tier.Method, out var method))
            {
                return Result.Failure<FinePolicyDetails>(AppError.Validation(
                    $"A fine must be {LateFineMethodText.Map.OneOf}.", "tiers", $"A fine must be {LateFineMethodText.Map.OneOf}."));
            }

            tiers.Add(new FinePolicyTierDetails(tier.FromMinutes, method, tier.Value));
        }

        return Result.Success(new FinePolicyDetails(
            companyId,
            mode,
            request.EffectiveFrom ?? default,
            request.FreeOccurrences ?? -1,
            request.CapPercent,
            tiers));
    }

    private static FinePolicyDto ToDto(FinePolicy policy) => new(
        policy.Id,
        policy.CompanyId,
        LateFineModeText.ToText(policy.Mode),
        policy.EffectiveFrom,
        policy.FreeOccurrences,
        policy.CapPercent,
        [.. policy.OrderedTiers.Select(tier => new FinePolicyTierDto(tier.FromMinutes, LateFineMethodText.ToText(tier.Method), tier.Value))],
        policy.RowVersion);

    private async Task<Result<FinePolicy>> LoadForChangeAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<FinePolicy>(expected.Error);
        }

        // With the scope overload, so the tiers are loaded too (Find does not apply automatic includes).
        var policy = await policies.FindAsync(id, Predicates.Always<FinePolicy>(), cancellationToken);
        if (policy is null)
        {
            return Result.Failure<FinePolicy>(NotFoundError.For(Label, id));
        }

        if (!policy.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<FinePolicy>(RowVersionToken.Stale);
        }

        policies.ExpectRowVersion(policy, expected.Value);
        return Result.Success(policy);
    }

    private async Task<Result<FinePolicyDto>> SaveAsync(FinePolicy policy, string message, CancellationToken cancellationToken)
    {
        activity.Record(ActivityCategories.Payroll, message);
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<FinePolicyDto>(saved.Error) : Result.Success(ToDto(policy));
    }
}
