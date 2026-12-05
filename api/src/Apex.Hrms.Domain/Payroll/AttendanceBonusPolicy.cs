using System.Globalization;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>A tier as edited: a count of <see cref="FromDays"/> or more, up to the next tier (the last has no end), earns <see cref="Amount"/>.</summary>
public sealed record AttendanceBonusTierDetails(decimal FromDays, decimal Amount);

/// <summary>The editable fields of an attendance bonus rule. <see cref="CompanyId"/> null is the rule of every company without its own.</summary>
public sealed record AttendanceBonusPolicyDetails(
    int? CompanyId,
    bool IsActive,
    DateOnly EffectiveFrom,
    int SalaryComponentId,
    IReadOnlyList<AttendanceBonusTierDetails> Tiers,
    IReadOnlyList<int> ExcludedJobGradeIds)
{
    /// <summary>Rounds the amounts to two decimals and lists each excluded grade once, in order. Idempotent.</summary>
    public AttendanceBonusPolicyDetails Normalized() => this with
    {
        Tiers = [.. (Tiers ?? []).Select(tier => tier with { Amount = PayrollRules.Round2(tier.Amount) })],
        ExcludedJobGradeIds = [.. (ExcludedJobGradeIds ?? []).Distinct().Order()],
    };
}

/// <summary>One tier of a rule (pay.AttendanceBonusPolicyTier), identified by the count it starts at.</summary>
public sealed class AttendanceBonusPolicyTier
{
    private AttendanceBonusPolicyTier()
    {
    }

    internal AttendanceBonusPolicyTier(AttendanceBonusTierDetails details)
    {
        FromDays = details.FromDays;
        Amount = details.Amount;
    }

    public int AttendanceBonusPolicyId { get; private set; }

    public decimal FromDays { get; private set; }

    public decimal Amount { get; private set; }

    public AttendanceBonusTierDetails Details => new(FromDays, Amount);

    internal void Apply(AttendanceBonusTierDetails details) => Amount = details.Amount;
}

/// <summary>A job grade whose employees get no bonus under a rule (pay.AttendanceBonusPolicyExcludedGrade).</summary>
public sealed class AttendanceBonusPolicyExcludedGrade
{
    private AttendanceBonusPolicyExcludedGrade()
    {
    }

    internal AttendanceBonusPolicyExcludedGrade(int jobGradeId) => JobGradeId = jobGradeId;

    public int AttendanceBonusPolicyId { get; private set; }

    public int JobGradeId { get; private set; }
}

/// <summary>
/// How the monthly attendance bonus is worked out (pay.AttendanceBonusPolicy): one rule for every company and one per company that
/// has its own. The count of a month (approved leave, absence and scheduled days outside employment, see
/// <see cref="AttendanceBonusDays"/>) picks a tier, and the tier's amount is paid as a pay item of <see cref="SalaryComponentId"/>.
/// The component's rules (it exists, is active and is an earning) and the grades' existence are checked in the Application layer.
/// SAMPLE rules, not legal advice.
/// </summary>
public sealed class AttendanceBonusPolicy : AuditedEntity
{
    public const decimal MaxDays = 31m;
    public const decimal MaxAmount = PayItem.MaxAmount;

    private readonly List<AttendanceBonusPolicyTier> tiers = [];
    private readonly List<AttendanceBonusPolicyExcludedGrade> excludedGrades = [];

    private AttendanceBonusPolicy()
    {
    }

    public int? CompanyId { get; private set; }

    /// <summary>An inactive rule makes no bonus (and stops a company from following the rule for every company).</summary>
    public bool IsActive { get; private set; }

    /// <summary>The first month the rule makes a bonus for (the first day of that month).</summary>
    public DateOnly EffectiveFrom { get; private set; }

    /// <summary>The earning component the bonus is paid in.</summary>
    public int SalaryComponentId { get; private set; }

    public IReadOnlyCollection<AttendanceBonusPolicyTier> Tiers => tiers;

    public IReadOnlyCollection<AttendanceBonusPolicyExcludedGrade> ExcludedGrades => excludedGrades;

    /// <summary>The tiers by the count they start at.</summary>
    public IReadOnlyList<AttendanceBonusTierDetails> OrderedTiers => [.. tiers.Select(tier => tier.Details).OrderBy(tier => tier.FromDays)];

    /// <summary>The excluded job grades, in order.</summary>
    public IReadOnlyList<int> ExcludedJobGradeIds => [.. excludedGrades.Select(grade => grade.JobGradeId).Order()];

    /// <summary>The company's own rule (even when it is inactive), otherwise the one for every company.</summary>
    public static AttendanceBonusPolicy? For(IReadOnlyList<AttendanceBonusPolicy> policies, int companyId) =>
        policies.FirstOrDefault(policy => policy.CompanyId == companyId)
        ?? policies.FirstOrDefault(policy => policy.CompanyId is null);

    public static Result<AttendanceBonusPolicy> Create(AttendanceBonusPolicyDetails details)
    {
        var policy = new AttendanceBonusPolicy { CompanyId = details.CompanyId };
        var updated = policy.Update(details);
        return updated.IsFailure ? Result.Failure<AttendanceBonusPolicy>(updated.Error) : Result.Success(policy);
    }

    /// <summary>True when the rule makes a bonus for the month that starts on <paramref name="monthStart"/>.</summary>
    public bool AppliesTo(DateOnly monthStart) => IsActive && EffectiveFrom <= monthStart;

    /// <summary>True when employees of the job grade get no bonus.</summary>
    public bool Excludes(int jobGradeId) => excludedGrades.Exists(grade => grade.JobGradeId == jobGradeId);

    /// <summary>The amount of the last tier that starts at or below <paramref name="count"/>; 0 when none does.</summary>
    public decimal AmountFor(decimal count) =>
        OrderedTiers.LastOrDefault(tier => tier.FromDays <= count)?.Amount ?? 0m;

    /// <summary>Applies the details (the company never changes), or changes nothing when any rule is violated.</summary>
    public Result Update(AttendanceBonusPolicyDetails details)
    {
        var normalized = details.Normalized();
        var valid = Validate(normalized);
        if (valid.IsFailure)
        {
            return valid;
        }

        IsActive = normalized.IsActive;
        EffectiveFrom = normalized.EffectiveFrom;
        SalaryComponentId = normalized.SalaryComponentId;

        // A tier that starts at the same count is changed in place: its key is (rule, count).
        tiers.RemoveAll(tier => normalized.Tiers.All(wanted => wanted.FromDays != tier.FromDays));
        foreach (var wanted in normalized.Tiers)
        {
            var existing = tiers.Find(tier => tier.FromDays == wanted.FromDays);
            if (existing is null)
            {
                tiers.Add(new AttendanceBonusPolicyTier(wanted));
            }
            else
            {
                existing.Apply(wanted);
            }
        }

        excludedGrades.RemoveAll(grade => !normalized.ExcludedJobGradeIds.Contains(grade.JobGradeId));
        foreach (var gradeId in normalized.ExcludedJobGradeIds.Where(id => !excludedGrades.Exists(grade => grade.JobGradeId == id)))
        {
            excludedGrades.Add(new AttendanceBonusPolicyExcludedGrade(gradeId));
        }

        return Result.Success();
    }

    private static Result Validate(AttendanceBonusPolicyDetails details)
    {
        var violations = new Violations()
            .AddIf(details.EffectiveFrom == default, "effectiveFrom", "Choose a month.")
            .AddIf(details.EffectiveFrom != default && details.EffectiveFrom.Day != 1, "effectiveFrom", "Choose the first day of a month.")
            .AddIf(details.SalaryComponentId <= 0, "salaryComponentId", "Choose a salary component.")
            .AddIf(details.Tiers.Count == 0, "tiers", "Add at least one tier.")
            .AddIf(details.ExcludedJobGradeIds.Any(id => id <= 0), "excludedJobGradeIds", "Choose existing job grades.");

        for (var index = 0; index < details.Tiers.Count; index++)
        {
            var tier = details.Tiers[index];
            var field = $"tiers.{index.ToString(CultureInfo.InvariantCulture)}";
            if (tier.FromDays is < 0 or > MaxDays || tier.FromDays * 2 != decimal.Truncate(tier.FromDays * 2))
            {
                violations.Add($"{field}.fromDays", "Enter days from 0 to 31 in steps of 0.5.");
            }
            else if (index == 0 && tier.FromDays != 0)
            {
                violations.Add($"{field}.fromDays", "The first tier starts at 0 days.");
            }
            else if (index > 0 && tier.FromDays <= details.Tiers[index - 1].FromDays)
            {
                violations.Add($"{field}.fromDays", "Must be more than the tier above.");
            }

            if (tier.Amount is < 0 or > MaxAmount)
            {
                violations.Add($"{field}.amount", "Enter 0 or more, up to 1000000000.");
            }
        }

        return violations.ToResult();
    }
}
