namespace Apex.Hrms.Application.Payroll.Proration;

/// <summary>
/// Mirrors ProrationPolicy in payroll.models.ts. <c>companyId</c> null is the rule of every company without its own;
/// <c>effectiveFrom</c> is the first day of the first month it prorates. <c>method</c> is CalendarDays (days employed / days of the
/// month), FixedDays (a fixed month of <c>fixedDays</c> days, 28 to 31: (fixed days - days not employed) / fixed days) or DaysEmployed
/// (min(days employed, fixed days) / fixed days). SAMPLE rules.
/// </summary>
public sealed record ProrationPolicyDto(
    int Id,
    int? CompanyId,
    bool IsActive,
    DateOnly EffectiveFrom,
    string Method,
    int? FixedDays,
    byte[] RowVersion);

/// <summary>POST and PUT body. PUT needs the row version and keeps the company of the rule.</summary>
public sealed record ProrationPolicyRequest(
    int? CompanyId,
    bool? IsActive,
    DateOnly? EffectiveFrom,
    string? Method,
    int? FixedDays,
    string? RowVersion = null);
