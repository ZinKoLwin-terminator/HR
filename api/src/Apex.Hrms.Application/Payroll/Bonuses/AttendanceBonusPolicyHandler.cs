using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Bonuses;

public interface IAttendanceBonusPolicyHandler
{
    /// <summary>The rule for every company first, then the companies' own.</summary>
    Task<Result<IReadOnlyList<AttendanceBonusPolicyDto>>> ListAsync(CancellationToken cancellationToken);

    Task<Result<AttendanceBonusPolicyDto>> CreateAsync(AttendanceBonusPolicyRequest request, CancellationToken cancellationToken);

    Task<Result<AttendanceBonusPolicyDto>> UpdateAsync(int id, AttendanceBonusPolicyRequest request, CancellationToken cancellationToken);

    /// <summary>Only a company's own rule: it then follows the one for every company again.</summary>
    Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken);
}

/// <summary>
/// The attendance bonus rules. They belong to no employee and hold no salary of anyone, so there is no row scope. The component must
/// exist, be active and be an earning (a rule may keep its component after it was deactivated, like pay items); the excluded job
/// grades must exist.
/// </summary>
internal sealed class AttendanceBonusPolicyHandler(
    IRepository<AttendanceBonusPolicy> policies,
    IRepository<Company> companies,
    IRepository<SalaryComponent> components,
    IRepository<JobGrade> grades,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IAttendanceBonusPolicyHandler
{
    public const string Label = "Attendance bonus rule";

    public async Task<Result<IReadOnlyList<AttendanceBonusPolicyDto>>> ListAsync(CancellationToken cancellationToken)
    {
        var all = await policies.ListAsync(Predicates.Always<AttendanceBonusPolicy>(), cancellationToken);
        return Result.Success<IReadOnlyList<AttendanceBonusPolicyDto>>([.. all.OrderBy(policy => policy.CompanyId ?? 0).Select(ToDto)]);
    }

    public async Task<Result<AttendanceBonusPolicyDto>> CreateAsync(AttendanceBonusPolicyRequest request, CancellationToken cancellationToken)
    {
        var details = Details(request, request.CompanyId);
        var created = AttendanceBonusPolicy.Create(details);
        if (created.IsFailure)
        {
            return Result.Failure<AttendanceBonusPolicyDto>(created.Error);
        }

        var companyId = request.CompanyId;
        if (companyId is { } wanted && !await companies.AnyAsync(company => company.Id == wanted, cancellationToken))
        {
            return Result.Failure<AttendanceBonusPolicyDto>(AppError.Validation($"Company #{wanted} was not found.", "companyId", "Choose an existing company."));
        }

        if (await policies.AnyAsync(policy => policy.CompanyId == companyId, cancellationToken))
        {
            return Result.Failure<AttendanceBonusPolicyDto>(AppError.Validation(
                "An attendance bonus rule already exists for this scope.", "companyId", "A rule already exists."));
        }

        var references = await CheckReferencesAsync(created.Value, keptComponentId: null, cancellationToken);
        if (references.IsFailure)
        {
            return Result.Failure<AttendanceBonusPolicyDto>(references.Error);
        }

        policies.Add(created.Value);
        return await SaveAsync(created.Value, ActivityMessages.Created(Label, Subject(created.Value)), cancellationToken);
    }

    public async Task<Result<AttendanceBonusPolicyDto>> UpdateAsync(int id, AttendanceBonusPolicyRequest request, CancellationToken cancellationToken)
    {
        var loaded = await LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<AttendanceBonusPolicyDto>(loaded.Error);
        }

        var policy = loaded.Value;
        var keptComponentId = policy.SalaryComponentId;
        var updated = policy.Update(Details(request, policy.CompanyId));
        if (updated.IsFailure)
        {
            return Result.Failure<AttendanceBonusPolicyDto>(updated.Error);
        }

        var references = await CheckReferencesAsync(policy, keptComponentId, cancellationToken);
        if (references.IsFailure)
        {
            return Result.Failure<AttendanceBonusPolicyDto>(references.Error);
        }

        // Also when only tiers or grades changed: the row version of the rule guards them.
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

    private static string Subject(AttendanceBonusPolicy policy) =>
        $"{(policy.CompanyId is { } companyId ? $"company #{companyId}" : "all companies")} ({(policy.IsActive ? "active" : "inactive")})";

    /// <summary>The request as details. Missing values become values the domain refuses, so every problem is reported together.</summary>
    private static AttendanceBonusPolicyDetails Details(AttendanceBonusPolicyRequest request, int? companyId) => new(
        companyId,
        request.IsActive ?? true,
        request.EffectiveFrom ?? default,
        request.SalaryComponentId ?? 0,
        [.. (request.Tiers ?? []).Select(tier => tier is null ? new AttendanceBonusTierDetails(-1m, 0m) : new AttendanceBonusTierDetails(tier.FromDays, tier.Amount))],
        [.. request.ExcludedJobGradeIds ?? []]);

    /// <param name="keptComponentId">On an update, the rule's current component: it may stay after it was deactivated.</param>
    private async Task<Result> CheckReferencesAsync(AttendanceBonusPolicy policy, int? keptComponentId, CancellationToken cancellationToken)
    {
        var component = await components.FindAsync(policy.SalaryComponentId, cancellationToken);
        if (component is null || (!component.IsActive && component.Id != keptComponentId))
        {
            return Result.Failure(AppError.Validation("Choose an active salary component.", "salaryComponentId", "Choose an active component."));
        }

        if (component.Type != ComponentType.Earning)
        {
            return Result.Failure(AppError.Validation(
                "The bonus is paid in an earning component.", "salaryComponentId", "Choose an earning component."));
        }

        var wanted = policy.ExcludedJobGradeIds.ToArray();
        if (wanted.Length > 0)
        {
            var found = await grades.ListAsync(grade => wanted.Contains(grade.Id), cancellationToken);
            var missing = wanted.FirstOrDefault(id => found.All(grade => grade.Id != id));
            if (missing > 0)
            {
                return Result.Failure(AppError.Validation($"Job grade #{missing} was not found.", "excludedJobGradeIds", "Choose existing job grades."));
            }
        }

        return Result.Success();
    }

    private static AttendanceBonusPolicyDto ToDto(AttendanceBonusPolicy policy) => new(
        policy.Id,
        policy.CompanyId,
        policy.IsActive,
        policy.EffectiveFrom,
        policy.SalaryComponentId,
        [.. policy.OrderedTiers.Select(tier => new AttendanceBonusTierDto(tier.FromDays, tier.Amount))],
        policy.ExcludedJobGradeIds,
        policy.RowVersion);

    private async Task<Result<AttendanceBonusPolicy>> LoadForChangeAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<AttendanceBonusPolicy>(expected.Error);
        }

        // With the scope overload, so the tiers and grades are loaded too (Find does not apply automatic includes).
        var policy = await policies.FindAsync(id, Predicates.Always<AttendanceBonusPolicy>(), cancellationToken);
        if (policy is null)
        {
            return Result.Failure<AttendanceBonusPolicy>(NotFoundError.For(Label, id));
        }

        if (!policy.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<AttendanceBonusPolicy>(RowVersionToken.Stale);
        }

        policies.ExpectRowVersion(policy, expected.Value);
        return Result.Success(policy);
    }

    private async Task<Result<AttendanceBonusPolicyDto>> SaveAsync(AttendanceBonusPolicy policy, string message, CancellationToken cancellationToken)
    {
        activity.Record(ActivityCategories.Payroll, message);
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<AttendanceBonusPolicyDto>(saved.Error) : Result.Success(ToDto(policy));
    }
}
