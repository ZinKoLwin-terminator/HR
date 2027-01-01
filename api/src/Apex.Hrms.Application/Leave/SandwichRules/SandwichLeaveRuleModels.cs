namespace Apex.Hrms.Application.Leave.SandwichRules;

/// <summary>
/// When leave on both sides of days off becomes unpaid. <c>companyId</c> null is the rule of every company without its own.
/// <c>holidayEnabled</c> is for days off with a holiday, <c>weekendEnabled</c> for a weekend without one; with both off the rule does
/// nothing. Leave of <c>exemptFromDays</c> working days in a row, or more, stays paid (null: none). SAMPLE rule, not legal advice.
/// </summary>
public sealed record SandwichLeaveRuleDto(
    int Id,
    int? CompanyId,
    bool HolidayEnabled,
    bool WeekendEnabled,
    int? ExemptFromDays,
    DateOnly EffectiveFrom,
    byte[] RowVersion);

/// <summary>POST and PUT body. PUT needs the row version and keeps the company of the rule. A missing switch is off.</summary>
public sealed record SandwichLeaveRuleRequest(
    int? CompanyId,
    bool? HolidayEnabled,
    bool? WeekendEnabled,
    int? ExemptFromDays,
    DateOnly? EffectiveFrom,
    string? RowVersion = null);
