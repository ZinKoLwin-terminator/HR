using System.Globalization;
using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using FluentValidation;

namespace Apex.Hrms.Application.Payroll.OvertimePolicies;

internal sealed class OvertimePolicyMapping(IClock clock) : IEntityDescriptor<OvertimePolicy>, IDtoMapper<OvertimePolicy, OvertimePolicy>
{
    public string Label => "Overtime policy";

    public string ActivityCategory => Domain.Activity.ActivityCategories.Payroll;

    public string Describe(OvertimePolicy entity) => entity.Name;

    /// <summary>The entity itself: the list page is loaded first and its usage is looked up for the whole page.</summary>
    public OvertimePolicy ToDto(OvertimePolicy entity) => entity;

    public OvertimePolicyDto ToDto(OvertimePolicy entity, DateOnly? lastUsedOn) => new(
        entity.Id,
        entity.Name,
        entity.CompanyId,
        entity.JobGradeId,
        entity.EmploymentType is { } employmentType ? EmploymentTypeText.ToText(employmentType) : null,
        entity.EffectiveFrom,
        entity.EffectiveTo,
        entity.IsEligible,
        entity.MaxBasicSalary,
        OvertimeBaseTypeText.ToText(entity.BaseType),
        entity.ComponentIds,
        entity.DivisorMethod is { } divisor ? OvertimeDivisorMethodText.ToText(divisor) : null,
        entity.DivisorValue,
        OvertimeHoursMethodText.ToText(entity.HoursMethod),
        entity.HoursPerDay,
        OvertimeMinutesSourceText.ToText(entity.MinutesSource),
        entity.MinMinutes,
        entity.MaxMinutes,
        entity.ThresholdMinutes,
        OvertimeThresholdModeText.ToText(entity.ThresholdMode),
        OvertimeRoundingModeText.ToText(entity.RoundingMode),
        entity.RoundingMinutes,
        entity.DailyCapMinutes,
        entity.WeeklyCapMinutes,
        entity.MonthlyCapMinutes,
        entity.SplitAtMidnight,
        entity.NightStart,
        entity.NightEnd,
        entity.NightRateType is { } nightRate ? OvertimeRateTypeText.ToText(nightRate) : null,
        entity.NightRateValue,
        OvertimeLateApprovalText.ToText(entity.LateApproval),
        entity.PunchThresholdMinutes,
        entity.PromptAfterCheckOut,
        entity.ShowMissingRequest,
        entity.PromptMinMinutes,
        [.. entity.Rates
            .OrderBy(rate => rate.DayType)
            .ThenBy(rate => rate.FromMinutes)
            .Select(rate => new OvertimeRateDto(
                OvertimeDayTypeText.ToText(rate.DayType),
                rate.FromMinutes,
                rate.ToMinutes,
                OvertimeRateTypeText.ToText(rate.RateType),
                rate.Value))],
        entity.IsDefault,
        lastUsedOn is not null,
        lastUsedOn,
        OvertimePolicyStatusText.ToText(entity.StatusOn(clock.Today)),
        entity.RowVersion);

    internal static string Iso(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}

/// <summary>The last overtime date of each policy on any payslip, Pending Approval included.</summary>
internal sealed class OvertimePolicyUsage(IReadModel read)
{
    public async Task<IReadOnlyDictionary<int, DateOnly>> LastUsedAsync(IReadOnlyCollection<int> policyIds, CancellationToken cancellationToken)
    {
        var ids = policyIds.ToArray();
        var rows = await read.ToListAsync(
            read.Query<PayslipOvertime>()
                .Where(row => ids.Contains(row.OvertimePolicyId))
                .GroupBy(row => row.OvertimePolicyId)
                .Select(group => new { PolicyId = group.Key, LastUsedOn = group.Max(row => row.Date) }),
            cancellationToken);
        return rows.ToDictionary(row => row.PolicyId, row => row.LastUsedOn);
    }

    public async Task<DateOnly?> LastUsedAsync(int policyId, CancellationToken cancellationToken) =>
        (await LastUsedAsync([policyId], cancellationToken)).TryGetValue(policyId, out var date) ? date : null;
}

/// <summary>
/// The rules of a policy that need other records: the company, job grade and components exist (and every component is an earning),
/// versions of a group do not overlap, and the group for everyone is always in force (no gap, no end).
/// </summary>
internal sealed class OvertimePolicyRules(
    IRepository<OvertimePolicy> policies,
    IRepository<Company> companies,
    IRepository<JobGrade> grades,
    IRepository<SalaryComponent> components)
{
    public const string NoPolicyForEveryone = "There is no overtime policy for everyone. Add one first.";

    /// <summary>The group for everyone has at least one version.</summary>
    public Task<bool> HasPolicyForEveryoneAsync(CancellationToken cancellationToken) =>
        policies.AnyAsync(
            policy => policy.CompanyId == null && policy.JobGradeId == null && policy.EmploymentType == null,
            cancellationToken);

    /// <summary>The records the policy points at exist.</summary>
    public async Task<Result> CheckReferencesAsync(OvertimeGroup group, OvertimePolicyTerms terms, CancellationToken cancellationToken)
    {
        var violations = new Violations();
        if (group.CompanyId is { } companyId && await companies.FindAsync(companyId, cancellationToken) is null)
        {
            violations.Add("companyId", "Choose an existing company.", $"Company #{companyId} was not found.");
        }

        if (group.JobGradeId is { } gradeId && await grades.FindAsync(gradeId, cancellationToken) is null)
        {
            violations.Add("jobGradeId", "Choose an existing job grade.", $"Job grade #{gradeId} was not found.");
        }

        return violations.Any ? violations.ToResult() : await CheckComponentsAsync(terms, cancellationToken);
    }

    /// <summary>Every chosen component exists and is an earning.</summary>
    public async Task<Result> CheckComponentsAsync(OvertimePolicyTerms terms, CancellationToken cancellationToken)
    {
        var chosen = await ComponentsOfAsync(terms, cancellationToken);
        if (chosen.Count != terms.ComponentIds.Count)
        {
            return Result.Failure(AppError.Validation(
                "Some chosen components no longer exist.", "componentIds", "Choose existing components."));
        }

        return chosen.All(component => component.Type == ComponentType.Earning)
            ? Result.Success()
            : Result.Failure(AppError.Validation(
                "Every chosen component must be an earning.", "componentIds", "Choose earnings only."));
    }

    public async Task<IReadOnlyList<SalaryComponent>> ComponentsOfAsync(OvertimePolicyTerms terms, CancellationToken cancellationToken)
    {
        var ids = terms.ComponentIds;
        return ids.Count == 0 ? [] : await components.ListAsync(component => ids.Contains(component.Id), cancellationToken);
    }

    /// <summary>All versions of a group, oldest first.</summary>
    public async Task<IReadOnlyList<OvertimePolicy>> VersionsOfAsync(OvertimeGroup group, CancellationToken cancellationToken)
    {
        var companyId = group.CompanyId;
        var gradeId = group.JobGradeId;
        var employmentType = group.EmploymentType;
        var versions = await policies.ListAsync(
            policy => policy.CompanyId == companyId && policy.JobGradeId == gradeId && policy.EmploymentType == employmentType,
            cancellationToken);
        return [.. versions.OrderBy(policy => policy.EffectiveFrom)];
    }

    /// <summary>
    /// The versions of the group with this one in it (<paramref name="excludedId"/> is the version being changed, 0 for a new one)
    /// do not overlap and, for everyone, leave no date without a policy.
    /// </summary>
    public async Task<Result> CheckGroupAsync(OvertimePolicyDetails details, int excludedId, CancellationToken cancellationToken)
    {
        var before = await VersionsOfAsync(details.Group, cancellationToken);
        var others = before.Where(policy => policy.Id != excludedId).ToList();
        var from = details.EffectiveFrom;
        var to = details.EffectiveTo;
        if (others.Exists(other => (to is null || other.EffectiveFrom <= to) && (other.EffectiveTo is null || other.EffectiveTo >= from)))
        {
            return Result.Failure(AppError.Validation(
                "Another version of this group is in force in that period. Revise it instead.",
                "effectiveFrom",
                "Another version of this group is in force in that period."));
        }

        return details.Group.IsEveryone
            ? CheckAlwaysInForce(before, [.. others.Select(other => (other.EffectiveFrom, other.EffectiveTo)), (from, to)])
            : Result.Success();
    }

    /// <summary>A version for everyone never moves to another group: the dates it covers would have no policy.</summary>
    public static Result CheckStaysForEveryone(OvertimePolicy existing, OvertimeGroup newGroup) =>
        existing.IsDefault && !newGroup.IsEveryone
            ? Result.Failure(AppError.Validation(
                "The policy for everyone must stay for everyone.", "companyId", "The policy for everyone must stay for everyone."))
            : Result.Success();

    private static Result CheckAlwaysInForce(IReadOnlyList<OvertimePolicy> before, List<(DateOnly From, DateOnly? To)> after)
    {
        const string message = "The policy for everyone must always be in force.";
        after.Sort((a, b) => a.From.CompareTo(b.From));
        if (after.Count == 0 || (before.Count > 0 && after[0].From > before[0].EffectiveFrom))
        {
            return Result.Failure(AppError.Validation(
                message,
                "effectiveFrom",
                before.Count == 0 ? message : $"{message} It must start on or before {OvertimePolicyMapping.Iso(before[0].EffectiveFrom)}."));
        }

        if (after[^1].To is not null)
        {
            return Result.Failure(AppError.Validation(message, "effectiveTo", $"{message} Leave the end date empty."));
        }

        return Enumerable.Range(1, after.Count - 1).All(index => after[index - 1].To?.AddDays(1) == after[index].From)
            ? Result.Success()
            : Result.Failure(AppError.Validation(message, "effectiveFrom", $"{message} Its versions must follow each other without a gap."));
    }
}

internal sealed class OvertimePolicyQuerySpecification(IClock clock) : IQuerySpecification<OvertimePolicy, OvertimePolicyFilter>
{
    public IReadOnlyDictionary<string, Expression<Func<OvertimePolicy, object>>> SortKeys { get; } =
        new Dictionary<string, Expression<Func<OvertimePolicy, object>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["id"] = p => p.Id,
            ["name"] = p => p.Name,
            ["companyId"] = p => p.CompanyId!,
            ["jobGradeId"] = p => p.JobGradeId!,
            ["employmentType"] = p => p.EmploymentType!,
            ["effectiveFrom"] = p => p.EffectiveFrom,
            ["effectiveTo"] = p => p.EffectiveTo!,
        };

    public Expression<Func<OvertimePolicy, bool>> Search(string term) =>
        Predicates.ContainsAny<OvertimePolicy>(term, p => p.Name);

    public Expression<Func<OvertimePolicy, bool>> Filter(OvertimePolicyFilter filter) => Predicates.Always<OvertimePolicy>()
        .And(StatusFilter(filter.Status))
        .And(filter.CompanyId is { } companyId ? p => p.CompanyId == companyId : Predicates.Always<OvertimePolicy>())
        .And(filter.JobGradeId is { } gradeId ? p => p.JobGradeId == gradeId : Predicates.Always<OvertimePolicy>())
        .And(EmploymentTypeFilter(filter.EmploymentType));

    private Expression<Func<OvertimePolicy, bool>> StatusFilter(string? text)
    {
        if (!FilterPredicates.IsSet(text))
        {
            return Predicates.Always<OvertimePolicy>();
        }

        if (!OvertimePolicyStatusText.TryParse(text, out var status))
        {
            return Predicates.Never<OvertimePolicy>();
        }

        var today = clock.Today;
        return status switch
        {
            OvertimePolicyStatus.Upcoming => p => p.EffectiveFrom > today,
            OvertimePolicyStatus.Ended => p => p.EffectiveFrom <= today && p.EffectiveTo != null && p.EffectiveTo < today,
            _ => p => p.EffectiveFrom <= today && (p.EffectiveTo == null || p.EffectiveTo >= today),
        };
    }

    private static Expression<Func<OvertimePolicy, bool>> EmploymentTypeFilter(string? text)
    {
        if (!FilterPredicates.IsSet(text))
        {
            return Predicates.Always<OvertimePolicy>();
        }

        return EmploymentTypeText.TryParse(text, out var type)
            ? p => p.EmploymentType == type
            : Predicates.Never<OvertimePolicy>();
    }
}

/// <summary>Shape rules shared by the create, update and revise requests: texts and lists. The domain owns the rules of the values.</summary>
internal abstract class OvertimePolicyTermsValidator<TRequest> : RequestValidator<TRequest>
    where TRequest : OvertimePolicyTermsRequest
{
    private const int MaxRates = 100;

    protected OvertimePolicyTermsValidator()
    {
        RuleForText(x => x.Name, "Policy name").RequiredText(OvertimePolicy.NameMaxLength);
        OneOf(x => x.BaseType, "Base type", OvertimeBaseTypeText.Map);
        OneOf(x => x.DivisorMethod, "Divisor method", OvertimeDivisorMethodText.Map, optional: true);
        OneOf(x => x.HoursMethod, "Hours method", OvertimeHoursMethodText.Map);
        OneOf(x => x.MinutesSource, "Minutes source", OvertimeMinutesSourceText.Map);
        OneOf(x => x.ThresholdMode, "Threshold mode", OvertimeThresholdModeText.Map);
        OneOf(x => x.RoundingMode, "Rounding mode", OvertimeRoundingModeText.Map);
        OneOf(x => x.NightRateType, "Night rate type", OvertimeRateTypeText.Map, optional: true);
        OneOf(x => x.LateApproval, "Late approval", OvertimeLateApprovalText.Map);
        RuleFor(x => x.Rates)
            .NotEmpty().WithMessage("Add the rates.")
            .Must(rates => rates!.Count <= MaxRates).WithMessage($"Add at most {MaxRates} rates.")
            .Must(rates => rates!.All(rate => rate is not null && OvertimeDayTypeText.TryParse(rate.DayType, out _)))
            .WithMessage($"Day type must be {OvertimeDayTypeText.Map.OneOf}.")
            .Must(rates => rates!.All(rate => OvertimeRateTypeText.TryParse(rate.RateType, out _)))
            .WithMessage($"Rate type must be {OvertimeRateTypeText.Map.OneOf}.");
    }

    protected void OneOf<TEnum>(Expression<Func<TRequest, string?>> property, string label, TextMap<TEnum> map, bool optional = false)
        where TEnum : struct, Enum =>
        RuleForText(property, label)
            .Must(text => (optional && string.IsNullOrEmpty(text)) || map.TryParse(text, out _))
            .WithMessage($"{label} must be {map.OneOf}{(optional ? ", or empty" : string.Empty)}.");
}

internal abstract class OvertimePolicyFieldsValidator<TRequest> : OvertimePolicyTermsValidator<TRequest>
    where TRequest : OvertimePolicyFieldsRequest
{
    protected OvertimePolicyFieldsValidator() =>
        RuleForText(x => x.EmploymentType, "Employment type")
            .Must(type => string.IsNullOrWhiteSpace(type) || EmploymentTypeText.TryParse(type.Trim(), out _))
            .WithMessage($"Employment type must be {EmploymentTypeText.Map.OneOf}, or empty for everyone.");
}

internal sealed class OvertimePolicyCreateRequestValidator : OvertimePolicyFieldsValidator<OvertimePolicyCreateRequest>;

internal sealed class OvertimePolicyUpdateRequestValidator : OvertimePolicyFieldsValidator<OvertimePolicyUpdateRequest>
{
    public OvertimePolicyUpdateRequestValidator() => RuleForText(x => x.RowVersion).RequiredRowVersion();
}

internal sealed class OvertimePolicyReviseRequestValidator : OvertimePolicyTermsValidator<OvertimePolicyReviseRequest>
{
    public OvertimePolicyReviseRequestValidator() => RuleForText(x => x.RowVersion).RequiredRowVersion();
}

internal sealed class OvertimePreviewRequestValidator : RequestValidator<OvertimePreviewRequest>
{
    public OvertimePreviewRequestValidator()
    {
        RuleFor(x => x.Policy).NotNull().WithMessage("Policy is required.");
        RuleFor(x => x.BasicSalary)
            .GreaterThanOrEqualTo(0).WithMessage("Must be 0 or more.")
            .LessThanOrEqualTo(SalaryAssignment.MaxBasicSalary).WithMessage($"Must be at most {SalaryAssignment.MaxBasicSalary:0}.")
            .PrecisionScale(18, 2, ignoreTrailingZeros: true).WithMessage("Use at most 2 decimal places.");
        RuleFor(x => x.WorkingDays).InclusiveBetween(0, 31).WithMessage("Enter 0 to 31 days.");
        RuleForText(x => x.DayType, "Day type")
            .Must(text => OvertimeDayTypeText.TryParse(text, out _)).WithMessage($"Day type must be {OvertimeDayTypeText.Map.OneOf}.");
        RuleFor(x => x.EndTime)
            .Must((request, end) => Domain.Attendance.AttendanceRules.MinutesBetween(request.StartTime, end)
                is > 0 and <= Domain.Attendance.AttendanceRules.OvertimeMaxMinutes)
            .WithMessage("Duration must be between 1 minute and 12 hours.");
        RuleFor(x => x.ShiftHours).InclusiveBetween(0, 24).WithMessage("Enter 0 to 24 hours.");
    }
}
