using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>How the basic salary and the Fixed components of a part month (joining or leaving in the month) are prorated.</summary>
public enum ProrationMethod
{
    /// <summary>Days employed / calendar days of the month (what payroll does without a rule).</summary>
    CalendarDays,

    /// <summary>
    /// A fixed month of <see cref="ProrationPolicy.FixedDays"/> days: (fixed days - calendar days not employed) / fixed days, between 0
    /// and 1. A full month is always the full amount.
    /// </summary>
    FixedDays,
}

public static class ProrationMethodText
{
    public static readonly TextMap<ProrationMethod> Map = new(new Dictionary<ProrationMethod, string>
    {
        [ProrationMethod.CalendarDays] = "CalendarDays",
        [ProrationMethod.FixedDays] = "FixedDays",
    });

    public static string ToText(ProrationMethod value) => Map.ToText(value);

    public static bool TryParse(string? text, out ProrationMethod value) => Map.TryParse(text, out value);
}

/// <summary>
/// The editable fields of a proration rule. <see cref="CompanyId"/> null is the rule of every company without its own;
/// <see cref="FixedDays"/> is set only for <see cref="ProrationMethod.FixedDays"/>.
/// </summary>
public sealed record ProrationPolicyDetails(
    int? CompanyId,
    bool IsActive,
    DateOnly EffectiveFrom,
    ProrationMethod Method,
    int? FixedDays);

/// <summary>
/// How a part month is prorated (pay.ProrationPolicy): one rule for every company and one per company that has its own; without an
/// active rule in force payroll prorates by calendar days. Only the basic salary and the Fixed components follow it: unpaid leave,
/// absences and overtime keep their own daily rates. SAMPLE rules, not legal advice.
/// </summary>
public sealed class ProrationPolicy : AuditedEntity
{
    public const int MinFixedDays = 28;

    public const int MaxFixedDays = 31;

    private ProrationPolicy()
    {
    }

    public int? CompanyId { get; private set; }

    /// <summary>An inactive rule changes nothing (and stops a company from following the rule for every company).</summary>
    public bool IsActive { get; private set; }

    /// <summary>The first month the rule prorates (the first day of that month).</summary>
    public DateOnly EffectiveFrom { get; private set; }

    public ProrationMethod Method { get; private set; }

    /// <summary>The days of the fixed month (28 to 31) of <see cref="ProrationMethod.FixedDays"/>; null for calendar days.</summary>
    public int? FixedDays { get; private set; }

    /// <summary>The company's own rule (even when it is inactive), otherwise the one for every company.</summary>
    public static ProrationPolicy? For(IReadOnlyList<ProrationPolicy> policies, int companyId) =>
        policies.FirstOrDefault(policy => policy.CompanyId == companyId)
        ?? policies.FirstOrDefault(policy => policy.CompanyId is null);

    /// <summary>
    /// The basis of the employee's company in the month that starts on <paramref name="monthStart"/>: a fixed month when its rule
    /// applies and is <see cref="ProrationMethod.FixedDays"/>, otherwise null (calendar days).
    /// </summary>
    public static ProrationBasis? BasisFor(IReadOnlyList<ProrationPolicy> policies, int companyId, DateOnly monthStart) =>
        For(policies, companyId) is { } rule && rule.AppliesTo(monthStart) ? rule.Basis : null;

    public static Result<ProrationPolicy> Create(ProrationPolicyDetails details)
    {
        var policy = new ProrationPolicy { CompanyId = details.CompanyId };
        var updated = policy.Update(details);
        return updated.IsFailure ? Result.Failure<ProrationPolicy>(updated.Error) : Result.Success(policy);
    }

    /// <summary>The basis this rule prorates on: a fixed month, or null for calendar days.</summary>
    public ProrationBasis? Basis => Method == ProrationMethod.FixedDays && FixedDays is { } days ? new ProrationBasis(days) : null;

    /// <summary>True when the rule prorates the month that starts on <paramref name="monthStart"/>.</summary>
    public bool AppliesTo(DateOnly monthStart) => IsActive && EffectiveFrom <= monthStart;

    /// <summary>
    /// Applies the details (the company never changes), or changes nothing when any rule is violated. Days given with
    /// <see cref="ProrationMethod.CalendarDays"/> are dropped.
    /// </summary>
    public Result Update(ProrationPolicyDetails details)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        IsActive = details.IsActive;
        EffectiveFrom = details.EffectiveFrom;
        Method = details.Method;
        FixedDays = details.Method == ProrationMethod.FixedDays ? details.FixedDays : null;
        return Result.Success();
    }

    private static Result Validate(ProrationPolicyDetails details) =>
        new Violations()
            .AddIf(details.EffectiveFrom == default, "effectiveFrom", "Choose a month.")
            .AddIf(details.EffectiveFrom != default && details.EffectiveFrom.Day != 1, "effectiveFrom", "Choose the first day of a month.")
            .AddIf(!Enum.IsDefined(details.Method), "method", "Choose CalendarDays or FixedDays.")
            .AddIf(
                details.Method == ProrationMethod.FixedDays && details.FixedDays is not (>= MinFixedDays and <= MaxFixedDays),
                "fixedDays",
                "Enter the days from 28 to 31.")
            .ToResult();
}

/// <summary>
/// A fixed month of <see cref="FixedDays"/> days to prorate a part month on: the amount × (fixed days - calendar days not employed) /
/// fixed days, never below 0 and never above the full amount. A full month is always the full amount (also in a 31-day month and in
/// February). Example: 330000, employed 5 of the 31 days of July, 26 days not employed: 330000 × 4 / 30 = 44000.
/// </summary>
public sealed record ProrationBasis(int FixedDays)
{
    /// <summary>The calendar days of the period the employee was not employed.</summary>
    public static int DaysNotEmployed(int periodDays, int daysEmployed) => Math.Max(0, periodDays - daysEmployed);

    /// <summary>The days paid of the fixed month: fixed days - days not employed, clamped to 0..fixed days (all of them for a full month).</summary>
    public int PaidDays(int periodDays, int daysEmployed) =>
        daysEmployed >= periodDays ? FixedDays : Math.Clamp(FixedDays - DaysNotEmployed(periodDays, daysEmployed), 0, FixedDays);

    /// <summary>The prorated amount, not rounded: amount × paid days / fixed days.</summary>
    public decimal Prorate(decimal amount, int periodDays, int daysEmployed) =>
        FixedDays <= 0 ? amount : amount * PaidDays(periodDays, daysEmployed) / FixedDays;

    /// <summary>"26 of 30 days not employed": how a part month was prorated (shown on the Fixed component lines).</summary>
    public string Describe(int periodDays, int daysEmployed) =>
        $"{FixedDays - PaidDays(periodDays, daysEmployed)} of {FixedDays} days not employed";
}
