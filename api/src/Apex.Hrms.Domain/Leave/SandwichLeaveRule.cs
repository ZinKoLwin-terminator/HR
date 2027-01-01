using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Leave;

/// <summary>
/// The editable fields of a sandwich leave rule. <see cref="CompanyId"/> null is the rule of every company without its own;
/// <see cref="ExemptFromDays"/> null exempts no leave.
/// </summary>
public sealed record SandwichLeaveRuleDetails(
    int? CompanyId,
    bool HolidayEnabled,
    bool WeekendEnabled,
    int? ExemptFromDays,
    DateOnly EffectiveFrom);

/// <summary>
/// When leave on both sides of days off becomes unpaid (lve.SandwichLeaveRule): one rule for every company and one per company
/// that has its own. Without a rule, or with both switches off, nothing changes. Which days it makes unpaid is worked out by
/// <see cref="SandwichLeave"/>. SAMPLE rule, not legal advice: statutory paid leave may not allow it.
/// </summary>
public sealed class SandwichLeaveRule : AuditedEntity
{
    /// <summary>Leave on both sides is at least 2 days, so an exemption from 2 would switch the rule off.</summary>
    public const int MinExemptFromDays = 3;

    public const int MaxExemptFromDays = 60;

    private SandwichLeaveRule()
    {
    }

    public int? CompanyId { get; private set; }

    /// <summary>Days off with at least one holiday count; a weekend that touches the holiday belongs to them.</summary>
    public bool HolidayEnabled { get; private set; }

    /// <summary>A weekend without a holiday counts.</summary>
    public bool WeekendEnabled { get; private set; }

    /// <summary>Leave of this many working days in a row, or more, stays paid; null exempts none.</summary>
    public int? ExemptFromDays { get; private set; }

    /// <summary>Days off that start before this date do not count.</summary>
    public DateOnly EffectiveFrom { get; private set; }

    /// <summary>The company's own rule (even when it is switched off), otherwise the one for every company.</summary>
    public static SandwichLeaveRule? For(IReadOnlyList<SandwichLeaveRule> rules, int companyId) =>
        rules.FirstOrDefault(rule => rule.CompanyId == companyId)
        ?? rules.FirstOrDefault(rule => rule.CompanyId is null);

    public static Result<SandwichLeaveRule> Create(SandwichLeaveRuleDetails details)
    {
        var rule = new SandwichLeaveRule { CompanyId = details.CompanyId };
        var updated = rule.Update(details);
        return updated.IsFailure ? Result.Failure<SandwichLeaveRule>(updated.Error) : Result.Success(rule);
    }

    /// <summary>Whether a block of days off that starts on <paramref name="firstDay"/> can make leave around it unpaid.</summary>
    public bool Covers(DateOnly firstDay, bool hasHoliday) =>
        firstDay >= EffectiveFrom && (hasHoliday ? HolidayEnabled : WeekendEnabled);

    /// <summary>Applies the details (the company never changes), or changes nothing when any rule is violated.</summary>
    public Result Update(SandwichLeaveRuleDetails details)
    {
        var valid = new Violations()
            .AddIf(details.EffectiveFrom == default, "effectiveFrom", "Choose a date.")
            .AddIf(
                details.ExemptFromDays is < MinExemptFromDays or > MaxExemptFromDays,
                "exemptFromDays",
                $"Enter the days from {MinExemptFromDays} to {MaxExemptFromDays}, or leave it empty.")
            .ToResult();
        if (valid.IsFailure)
        {
            return valid;
        }

        HolidayEnabled = details.HolidayEnabled;
        WeekendEnabled = details.WeekendEnabled;
        ExemptFromDays = details.ExemptFromDays;
        EffectiveFrom = details.EffectiveFrom;
        return Result.Success();
    }
}
