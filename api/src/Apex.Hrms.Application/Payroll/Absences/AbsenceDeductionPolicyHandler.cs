using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Absences;

public interface IAbsenceDeductionPolicyHandler
{
    /// <summary>The rule for every company first, then the companies' own.</summary>
    Task<Result<IReadOnlyList<AbsenceDeductionPolicyDto>>> ListAsync(CancellationToken cancellationToken);

    Task<Result<AbsenceDeductionPolicyDto>> CreateAsync(AbsenceDeductionPolicyRequest request, CancellationToken cancellationToken);

    Task<Result<AbsenceDeductionPolicyDto>> UpdateAsync(int id, AbsenceDeductionPolicyRequest request, CancellationToken cancellationToken);

    /// <summary>Only a company's own rule: it then follows the one for every company again.</summary>
    Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken);
}

/// <summary>
/// The absence deduction rules. They belong to no employee and hold no salary of anyone, so there is no row scope. A rule names no
/// salary component: payroll adds its own line (ABS).
/// </summary>
internal sealed class AbsenceDeductionPolicyHandler(
    IRepository<AbsenceDeductionPolicy> policies,
    IRepository<Company> companies,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IAbsenceDeductionPolicyHandler
{
    public const string Label = "Absence deduction rule";

    public async Task<Result<IReadOnlyList<AbsenceDeductionPolicyDto>>> ListAsync(CancellationToken cancellationToken)
    {
        var all = await policies.ListAsync(Predicates.Always<AbsenceDeductionPolicy>(), cancellationToken);
        return Result.Success<IReadOnlyList<AbsenceDeductionPolicyDto>>([.. all.OrderBy(policy => policy.CompanyId ?? 0).Select(ToDto)]);
    }

    public async Task<Result<AbsenceDeductionPolicyDto>> CreateAsync(AbsenceDeductionPolicyRequest request, CancellationToken cancellationToken)
    {
        var details = Details(request, request.CompanyId);
        if (details.IsFailure)
        {
            return Result.Failure<AbsenceDeductionPolicyDto>(details.Error);
        }

        var created = AbsenceDeductionPolicy.Create(details.Value);
        if (created.IsFailure)
        {
            return Result.Failure<AbsenceDeductionPolicyDto>(created.Error);
        }

        var companyId = request.CompanyId;
        if (companyId is { } wanted && !await companies.AnyAsync(company => company.Id == wanted, cancellationToken))
        {
            return Result.Failure<AbsenceDeductionPolicyDto>(AppError.Validation($"Company #{wanted} was not found.", "companyId", "Choose an existing company."));
        }

        if (await policies.AnyAsync(policy => policy.CompanyId == companyId, cancellationToken))
        {
            return Result.Failure<AbsenceDeductionPolicyDto>(AppError.Validation(
                "An absence deduction rule already exists for this scope.", "companyId", "A rule already exists."));
        }

        policies.Add(created.Value);
        return await SaveAsync(created.Value, ActivityMessages.Created(Label, Subject(created.Value)), cancellationToken);
    }

    public async Task<Result<AbsenceDeductionPolicyDto>> UpdateAsync(int id, AbsenceDeductionPolicyRequest request, CancellationToken cancellationToken)
    {
        var loaded = await LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<AbsenceDeductionPolicyDto>(loaded.Error);
        }

        var policy = loaded.Value;
        var details = Details(request, policy.CompanyId);
        if (details.IsFailure)
        {
            return Result.Failure<AbsenceDeductionPolicyDto>(details.Error);
        }

        var updated = policy.Update(details.Value);
        if (updated.IsFailure)
        {
            return Result.Failure<AbsenceDeductionPolicyDto>(updated.Error);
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

    private static string Subject(AbsenceDeductionPolicy policy) =>
        $"{(policy.CompanyId is { } companyId ? $"company #{companyId}" : "all companies")} ({(policy.IsActive ? "active" : "inactive")})";

    /// <summary>
    /// The request as details. A missing month becomes a value the domain refuses, so its problems are reported together; a missing or
    /// unknown divisor method is refused here (the domain holds only known methods).
    /// </summary>
    private static Result<AbsenceDeductionPolicyDetails> Details(AbsenceDeductionPolicyRequest request, int? companyId) =>
        AbsenceDivisorMethodText.TryParse(request.DivisorMethod, out var method)
            ? Result.Success(new AbsenceDeductionPolicyDetails(
                companyId,
                request.IsActive ?? true,
                request.EffectiveFrom ?? default,
                method,
                request.DivisorDays))
            : Result.Failure<AbsenceDeductionPolicyDetails>(AppError.Validation(
                "Choose how the daily rate is worked out.", "divisorMethod", "Choose FixedDays, WorkingDays or CalendarDays."));

    private static AbsenceDeductionPolicyDto ToDto(AbsenceDeductionPolicy policy) => new(
        policy.Id,
        policy.CompanyId,
        policy.IsActive,
        policy.EffectiveFrom,
        AbsenceDivisorMethodText.ToText(policy.DivisorMethod),
        policy.DivisorDays,
        policy.RowVersion);

    private async Task<Result<AbsenceDeductionPolicy>> LoadForChangeAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<AbsenceDeductionPolicy>(expected.Error);
        }

        var policy = await policies.FindAsync(id, cancellationToken);
        if (policy is null)
        {
            return Result.Failure<AbsenceDeductionPolicy>(NotFoundError.For(Label, id));
        }

        if (!policy.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<AbsenceDeductionPolicy>(RowVersionToken.Stale);
        }

        policies.ExpectRowVersion(policy, expected.Value);
        return Result.Success(policy);
    }

    private async Task<Result<AbsenceDeductionPolicyDto>> SaveAsync(AbsenceDeductionPolicy policy, string message, CancellationToken cancellationToken)
    {
        activity.Record(ActivityCategories.Payroll, message);
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<AbsenceDeductionPolicyDto>(saved.Error) : Result.Success(ToDto(policy));
    }
}
