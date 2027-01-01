using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Leave.SandwichRules;

public interface ISandwichLeaveRuleHandler
{
    /// <summary>The rule for every company first, then the companies' own.</summary>
    Task<Result<IReadOnlyList<SandwichLeaveRuleDto>>> ListAsync(CancellationToken cancellationToken);

    Task<Result<SandwichLeaveRuleDto>> CreateAsync(SandwichLeaveRuleRequest request, CancellationToken cancellationToken);

    Task<Result<SandwichLeaveRuleDto>> UpdateAsync(int id, SandwichLeaveRuleRequest request, CancellationToken cancellationToken);

    /// <summary>Only a company's own rule: it then follows the one for every company again.</summary>
    Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken);
}

/// <summary>
/// The sandwich leave rules. They belong to no employee, so there is no row scope. A change does not touch leave that is approved
/// already: the unpaid days of a leave are worked out when it, or leave next to it, is approved or cancelled.
/// </summary>
internal sealed class SandwichLeaveRuleHandler(
    IRepository<SandwichLeaveRule> rules,
    IRepository<Company> companies,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : ISandwichLeaveRuleHandler
{
    public const string Label = "Sandwich leave rule";

    public async Task<Result<IReadOnlyList<SandwichLeaveRuleDto>>> ListAsync(CancellationToken cancellationToken)
    {
        var all = await rules.ListAsync(Predicates.Always<SandwichLeaveRule>(), cancellationToken);
        return Result.Success<IReadOnlyList<SandwichLeaveRuleDto>>([.. all.OrderBy(rule => rule.CompanyId ?? 0).Select(ToDto)]);
    }

    public async Task<Result<SandwichLeaveRuleDto>> CreateAsync(SandwichLeaveRuleRequest request, CancellationToken cancellationToken)
    {
        var created = SandwichLeaveRule.Create(Details(request, request.CompanyId));
        if (created.IsFailure)
        {
            return Result.Failure<SandwichLeaveRuleDto>(created.Error);
        }

        var companyId = request.CompanyId;
        if (companyId is { } wanted && !await companies.AnyAsync(company => company.Id == wanted, cancellationToken))
        {
            return Result.Failure<SandwichLeaveRuleDto>(AppError.Validation($"Company #{wanted} was not found.", "companyId", "Choose an existing company."));
        }

        if (await rules.AnyAsync(rule => rule.CompanyId == companyId, cancellationToken))
        {
            return Result.Failure<SandwichLeaveRuleDto>(AppError.Validation(
                "A sandwich leave rule already exists for this scope.", "companyId", "A rule already exists."));
        }

        rules.Add(created.Value);
        return await SaveAsync(created.Value, ActivityMessages.Created(Label, Subject(created.Value)), cancellationToken);
    }

    public async Task<Result<SandwichLeaveRuleDto>> UpdateAsync(int id, SandwichLeaveRuleRequest request, CancellationToken cancellationToken)
    {
        var loaded = await LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<SandwichLeaveRuleDto>(loaded.Error);
        }

        var rule = loaded.Value;
        var updated = rule.Update(Details(request, rule.CompanyId));
        if (updated.IsFailure)
        {
            return Result.Failure<SandwichLeaveRuleDto>(updated.Error);
        }

        rules.MarkModified(rule);
        return await SaveAsync(rule, ActivityMessages.Updated(Label, Subject(rule)), cancellationToken);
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

        rules.Remove(loaded.Value);
        activity.Record(ActivityCategories.Leave, ActivityMessages.Deleted(Label, Subject(loaded.Value)));
        return await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    private static string Subject(SandwichLeaveRule rule) =>
        $"{(rule.CompanyId is { } companyId ? $"company #{companyId}" : "all companies")} (holidays {OnOff(rule.HolidayEnabled)}, weekends {OnOff(rule.WeekendEnabled)})";

    private static string OnOff(bool enabled) => enabled ? "on" : "off";

    /// <summary>A missing date becomes a value the domain refuses, so every problem is reported together.</summary>
    private static SandwichLeaveRuleDetails Details(SandwichLeaveRuleRequest request, int? companyId) => new(
        companyId,
        request.HolidayEnabled ?? false,
        request.WeekendEnabled ?? false,
        request.ExemptFromDays,
        request.EffectiveFrom ?? default);

    private static SandwichLeaveRuleDto ToDto(SandwichLeaveRule rule) => new(
        rule.Id,
        rule.CompanyId,
        rule.HolidayEnabled,
        rule.WeekendEnabled,
        rule.ExemptFromDays,
        rule.EffectiveFrom,
        rule.RowVersion);

    private async Task<Result<SandwichLeaveRule>> LoadForChangeAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<SandwichLeaveRule>(expected.Error);
        }

        var rule = await rules.FindAsync(id, cancellationToken);
        if (rule is null)
        {
            return Result.Failure<SandwichLeaveRule>(NotFoundError.For(Label, id));
        }

        if (!rule.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<SandwichLeaveRule>(RowVersionToken.Stale);
        }

        rules.ExpectRowVersion(rule, expected.Value);
        return Result.Success(rule);
    }

    private async Task<Result<SandwichLeaveRuleDto>> SaveAsync(SandwichLeaveRule rule, string message, CancellationToken cancellationToken)
    {
        activity.Record(ActivityCategories.Leave, message);
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<SandwichLeaveRuleDto>(saved.Error) : Result.Success(ToDto(rule));
    }
}
