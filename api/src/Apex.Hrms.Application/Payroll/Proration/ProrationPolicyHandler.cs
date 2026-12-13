using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Proration;

public interface IProrationPolicyHandler
{
    /// <summary>The rule for every company first, then the companies' own.</summary>
    Task<Result<IReadOnlyList<ProrationPolicyDto>>> ListAsync(CancellationToken cancellationToken);

    Task<Result<ProrationPolicyDto>> CreateAsync(ProrationPolicyRequest request, CancellationToken cancellationToken);

    Task<Result<ProrationPolicyDto>> UpdateAsync(int id, ProrationPolicyRequest request, CancellationToken cancellationToken);

    /// <summary>Only a company's own rule: it then follows the one for every company again.</summary>
    Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken);
}

/// <summary>
/// The salary proration rules. They belong to no employee and hold no salary of anyone, so there is no row scope. Payroll reads them
/// when it prorates a part month.
/// </summary>
internal sealed class ProrationPolicyHandler(
    IRepository<ProrationPolicy> policies,
    IRepository<Company> companies,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IProrationPolicyHandler
{
    public const string Label = "Proration rule";

    public async Task<Result<IReadOnlyList<ProrationPolicyDto>>> ListAsync(CancellationToken cancellationToken)
    {
        var all = await policies.ListAsync(Predicates.Always<ProrationPolicy>(), cancellationToken);
        return Result.Success<IReadOnlyList<ProrationPolicyDto>>([.. all.OrderBy(policy => policy.CompanyId ?? 0).Select(ToDto)]);
    }

    public async Task<Result<ProrationPolicyDto>> CreateAsync(ProrationPolicyRequest request, CancellationToken cancellationToken)
    {
        var details = Details(request, request.CompanyId);
        if (details.IsFailure)
        {
            return Result.Failure<ProrationPolicyDto>(details.Error);
        }

        var created = ProrationPolicy.Create(details.Value);
        if (created.IsFailure)
        {
            return Result.Failure<ProrationPolicyDto>(created.Error);
        }

        var companyId = request.CompanyId;
        if (companyId is { } wanted && !await companies.AnyAsync(company => company.Id == wanted, cancellationToken))
        {
            return Result.Failure<ProrationPolicyDto>(AppError.Validation($"Company #{wanted} was not found.", "companyId", "Choose an existing company."));
        }

        if (await policies.AnyAsync(policy => policy.CompanyId == companyId, cancellationToken))
        {
            return Result.Failure<ProrationPolicyDto>(AppError.Validation(
                "A proration rule already exists for this scope.", "companyId", "A rule already exists."));
        }

        policies.Add(created.Value);
        return await SaveAsync(created.Value, ActivityMessages.Created(Label, Subject(created.Value)), cancellationToken);
    }

    public async Task<Result<ProrationPolicyDto>> UpdateAsync(int id, ProrationPolicyRequest request, CancellationToken cancellationToken)
    {
        var loaded = await LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<ProrationPolicyDto>(loaded.Error);
        }

        var policy = loaded.Value;
        var details = Details(request, policy.CompanyId);
        if (details.IsFailure)
        {
            return Result.Failure<ProrationPolicyDto>(details.Error);
        }

        var updated = policy.Update(details.Value);
        if (updated.IsFailure)
        {
            return Result.Failure<ProrationPolicyDto>(updated.Error);
        }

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

    private static string Subject(ProrationPolicy policy) =>
        $"{(policy.CompanyId is { } companyId ? $"company #{companyId}" : "all companies")} ({(policy.IsActive ? "active" : "inactive")})";

    /// <summary>
    /// The request as details. A missing month becomes a value the domain refuses, so its problems are reported together; a missing or
    /// unknown method is refused here (the domain holds only known methods).
    /// </summary>
    private static Result<ProrationPolicyDetails> Details(ProrationPolicyRequest request, int? companyId) =>
        ProrationMethodText.TryParse(request.Method, out var method)
            ? Result.Success(new ProrationPolicyDetails(
                companyId,
                request.IsActive ?? true,
                request.EffectiveFrom ?? default,
                method,
                request.FixedDays))
            : Result.Failure<ProrationPolicyDetails>(AppError.Validation(
                "Choose how a part month is prorated.", "method", "Choose CalendarDays, FixedDays or DaysEmployed."));

    private static ProrationPolicyDto ToDto(ProrationPolicy policy) => new(
        policy.Id,
        policy.CompanyId,
        policy.IsActive,
        policy.EffectiveFrom,
        ProrationMethodText.ToText(policy.Method),
        policy.FixedDays,
        policy.RowVersion);

    private async Task<Result<ProrationPolicy>> LoadForChangeAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<ProrationPolicy>(expected.Error);
        }

        var policy = await policies.FindAsync(id, cancellationToken);
        if (policy is null)
        {
            return Result.Failure<ProrationPolicy>(NotFoundError.For(Label, id));
        }

        if (!policy.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<ProrationPolicy>(RowVersionToken.Stale);
        }

        policies.ExpectRowVersion(policy, expected.Value);
        return Result.Success(policy);
    }

    private async Task<Result<ProrationPolicyDto>> SaveAsync(ProrationPolicy policy, string message, CancellationToken cancellationToken)
    {
        activity.Record(ActivityCategories.Payroll, message);
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<ProrationPolicyDto>(saved.Error) : Result.Success(ToDto(policy));
    }
}
