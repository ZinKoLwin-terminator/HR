using System.Globalization;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>A tier as edited: applies from <see cref="FromMinutes"/> late up to the next tier (the last has no end).</summary>
public sealed record FinePolicyTierDetails(int FromMinutes, LateFineMethod Method, decimal Value);

/// <summary>The editable fields of a late-fine rule. <see cref="CompanyId"/> null is the rule of every company without its own.</summary>
public sealed record FinePolicyDetails(
    int? CompanyId,
    LateFineMode Mode,
    DateOnly EffectiveFrom,
    int FreeOccurrences,
    decimal? CapPercent,
    IReadOnlyList<FinePolicyTierDetails> Tiers)
{
    /// <summary>Rounds numbers to two decimals and clears the value of pro-rata tiers. Idempotent.</summary>
    public FinePolicyDetails Normalized() => this with
    {
        CapPercent = CapPercent is { } cap ? PayrollRules.Round2(cap) : null,
        Tiers =
        [
            .. (Tiers ?? []).Select(tier => tier with
            {
                Value = tier.Method == LateFineMethod.ProRata ? 0m : PayrollRules.Round2(tier.Value),
            }),
        ],
    };
}

/// <summary>One tier of a rule (pay.FinePolicyTier), identified by the minute it starts at.</summary>
public sealed class FinePolicyTier
{
    private FinePolicyTier()
    {
    }

    internal FinePolicyTier(FinePolicyTierDetails details)
    {
        FromMinutes = (short)details.FromMinutes;
        Apply(details);
    }

    public int FinePolicyId { get; private set; }

    public short FromMinutes { get; private set; }

    public LateFineMethod Method { get; private set; }

    public decimal Value { get; private set; }

    public FinePolicyTierDetails Details => new(FromMinutes, Method, Value);

    internal void Apply(FinePolicyTierDetails details)
    {
        Method = details.Method;
        Value = details.Value;
    }
}

/// <summary>
/// How late arrivals are fined (pay.FinePolicy): one rule for every company and one per company that has its own. SAMPLE
/// rules, not legal advice: making fines (<see cref="LateFineMode.On"/>) needs a monthly limit.
/// </summary>
public sealed class FinePolicy : AuditedEntity
{
    public const int MaxFreeOccurrences = 31;
    public const decimal MaxCapPercent = 100m;
    public const decimal MaxTierValue = 999_999_999m;
    public const int MaxMinutes = 1440;

    private readonly List<FinePolicyTier> tiers = [];

    private FinePolicy()
    {
    }

    public int? CompanyId { get; private set; }

    public LateFineMode Mode { get; private set; }

    /// <summary>Days before it are never fined.</summary>
    public DateOnly EffectiveFrom { get; private set; }

    /// <summary>Late days a month that are not fined.</summary>
    public int FreeOccurrences { get; private set; }

    /// <summary>The most that is deducted in a month for fines of every type together, as a percentage of the basic pay of the period.</summary>
    public decimal? CapPercent { get; private set; }

    public IReadOnlyCollection<FinePolicyTier> Tiers => tiers;

    /// <summary>The tiers by starting minute.</summary>
    public IReadOnlyList<FinePolicyTierDetails> OrderedTiers => [.. tiers.Select(tier => tier.Details).OrderBy(tier => tier.FromMinutes)];

    /// <summary>The company's own rule (even when it is off), otherwise the one for every company.</summary>
    public static FinePolicy? For(IReadOnlyList<FinePolicy> policies, int companyId) =>
        policies.FirstOrDefault(policy => policy.CompanyId == companyId)
        ?? policies.FirstOrDefault(policy => policy.CompanyId is null);

    public static Result<FinePolicy> Create(FinePolicyDetails details)
    {
        var policy = new FinePolicy { CompanyId = details.CompanyId };
        var updated = policy.Update(details);
        return updated.IsFailure ? Result.Failure<FinePolicy>(updated.Error) : Result.Success(policy);
    }

    /// <summary>Applies the details (the company never changes), or changes nothing when any rule is violated.</summary>
    public Result Update(FinePolicyDetails details)
    {
        var normalized = details.Normalized();
        var valid = Validate(normalized);
        if (valid.IsFailure)
        {
            return valid;
        }

        Mode = normalized.Mode;
        EffectiveFrom = normalized.EffectiveFrom;
        FreeOccurrences = normalized.FreeOccurrences;
        CapPercent = normalized.CapPercent;

        // A tier that starts at the same minute is changed in place: its key is (rule, minute).
        tiers.RemoveAll(tier => normalized.Tiers.All(wanted => wanted.FromMinutes != tier.FromMinutes));
        foreach (var wanted in normalized.Tiers)
        {
            var existing = tiers.Find(tier => tier.FromMinutes == wanted.FromMinutes);
            if (existing is null)
            {
                tiers.Add(new FinePolicyTier(wanted));
            }
            else
            {
                existing.Apply(wanted);
            }
        }

        return Result.Success();
    }

    private static Result Validate(FinePolicyDetails details)
    {
        var violations = new Violations()
            .AddIf(details.EffectiveFrom == default, "effectiveFrom", "Choose a date.")
            .AddIf(
                details.FreeOccurrences is < 0 or > MaxFreeOccurrences,
                "freeOccurrences",
                "Enter a whole number from 0 to 31.")
            .AddIf(
                details.CapPercent is <= 0 or > MaxCapPercent,
                "capPercent",
                "Enter a percentage above 0, up to 100.")
            .AddIf(details.Tiers.Count == 0, "tiers", "Add at least one tier.");
        violations.AddIf(details.Mode == LateFineMode.On && details.CapPercent is null, "capPercent", "Required before fines can be made.");

        for (var index = 0; index < details.Tiers.Count; index++)
        {
            var tier = details.Tiers[index];
            var field = $"tiers.{index.ToString(CultureInfo.InvariantCulture)}";
            if (tier.FromMinutes is < 1 or > MaxMinutes)
            {
                violations.Add($"{field}.fromMinutes", "Enter whole minutes from 1 to 1440.");
            }
            else if (index == 0 && tier.FromMinutes != 1)
            {
                violations.Add($"{field}.fromMinutes", "The first tier starts at 1 minute.");
            }
            else if (index > 0 && tier.FromMinutes <= details.Tiers[index - 1].FromMinutes)
            {
                violations.Add($"{field}.fromMinutes", "Must be later than the tier above.");
            }

            if (tier.Value is < 0 or > MaxTierValue)
            {
                violations.Add($"{field}.value", "Enter 0 or more.");
            }
            else if (tier.Method == LateFineMethod.PercentOfDailyRate && tier.Value > 100m)
            {
                violations.Add($"{field}.value", "A percentage cannot exceed 100.");
            }
        }

        return violations.ToResult();
    }
}
