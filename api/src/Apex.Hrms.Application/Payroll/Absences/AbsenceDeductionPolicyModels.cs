namespace Apex.Hrms.Application.Payroll.Absences;

/// <summary>
/// Mirrors AbsenceDeductionPolicy in payroll.models.ts. <c>companyId</c> null is the rule of every company without its own;
/// <c>effectiveFrom</c> is the first day of the first month it deducts absences in. <c>divisorMethod</c> is FixedDays (the basic is
/// divided by <c>divisorDays</c>), WorkingDays (by the working days of the month) or CalendarDays (by the days of the month).
/// SAMPLE rules.
/// </summary>
public sealed record AbsenceDeductionPolicyDto(
    int Id,
    int? CompanyId,
    bool IsActive,
    DateOnly EffectiveFrom,
    string DivisorMethod,
    int? DivisorDays,
    byte[] RowVersion);

/// <summary>POST and PUT body. PUT needs the row version and keeps the company of the rule.</summary>
public sealed record AbsenceDeductionPolicyRequest(
    int? CompanyId,
    bool? IsActive,
    DateOnly? EffectiveFrom,
    string? DivisorMethod,
    int? DivisorDays,
    string? RowVersion = null);
