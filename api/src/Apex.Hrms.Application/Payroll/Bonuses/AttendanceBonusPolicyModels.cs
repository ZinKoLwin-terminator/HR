namespace Apex.Hrms.Application.Payroll.Bonuses;

/// <summary>Mirrors AttendanceBonusTier in payroll.models.ts: a count of <c>fromDays</c> or more (up to the next tier) earns <c>amount</c>.</summary>
public sealed record AttendanceBonusTierDto(decimal FromDays, decimal Amount);

/// <summary>
/// Mirrors AttendanceBonusPolicy in payroll.models.ts. <c>companyId</c> null is the rule of every company without its own;
/// <c>effectiveFrom</c> is the first day of the first month it makes a bonus for; the bonus is paid in the earning component
/// <c>salaryComponentId</c>; employees of <c>excludedJobGradeIds</c> get none. SAMPLE rules.
/// </summary>
public sealed record AttendanceBonusPolicyDto(
    int Id,
    int? CompanyId,
    bool IsActive,
    DateOnly EffectiveFrom,
    int SalaryComponentId,
    IReadOnlyList<AttendanceBonusTierDto> Tiers,
    IReadOnlyList<int> ExcludedJobGradeIds,
    byte[] RowVersion);

/// <summary>POST and PUT body. PUT needs the row version and keeps the company of the rule.</summary>
public sealed record AttendanceBonusPolicyRequest(
    int? CompanyId,
    bool? IsActive,
    DateOnly? EffectiveFrom,
    int? SalaryComponentId,
    IReadOnlyList<AttendanceBonusTierDto>? Tiers,
    IReadOnlyList<int>? ExcludedJobGradeIds,
    string? RowVersion = null);

/// <summary>
/// One employee of a month when the attendance bonus is generated (mirrors AttendanceBonusRow). <c>code</c> and <c>name</c> are the
/// employee's. Leave, Absent and NotEmployed are the days counted by reason; Count is their sum and Amount the bonus of the count.
/// Action: New, Updated, Removed (no bonus any more), Unchanged, KeptManual (HR entered or changed the item: left alone), Excluded
/// (the job grade gets no bonus) or Own (the caller's own item: never changed by the caller). Disputed: a pending leave request or
/// attendance adjustment touches a day counted as absent.
/// </summary>
public sealed record AttendanceBonusRowDto(
    int EmployeeId,
    string Code,
    string Name,
    decimal Leave,
    decimal Absent,
    decimal NotEmployed,
    decimal Count,
    decimal Amount,
    string Action,
    bool Disputed);

/// <summary>
/// The result of generating the attendance bonus of a month. <c>saved</c> false is a preview. <c>provisional</c>: the month is not
/// over, so only days up to yesterday count their attendance (later days count only approved leave).
/// </summary>
public sealed record AttendanceBonusGenerationDto(
    bool Saved,
    bool Provisional,
    IReadOnlyList<AttendanceBonusRowDto> Rows,
    IReadOnlyList<string> Notes);

/// <summary>POST /api/pay-items/generate-attendance-bonus body; <c>save</c> false only shows what would happen.</summary>
public sealed record AttendanceBonusGenerateRequest(int Year, int Month, bool Save);
