using Apex.Hrms.Application.UseCases;

namespace Apex.Hrms.Application.Payroll.Fines;

/// <summary>Mirrors FinePolicyTier in fine.models.ts.</summary>
public sealed record FinePolicyTierDto(int FromMinutes, string Method, decimal Value);

/// <summary>Mirrors FinePolicy in fine.models.ts.</summary>
public sealed record FinePolicyDto(
    int Id,
    int? CompanyId,
    string Mode,
    DateOnly EffectiveFrom,
    int FreeOccurrences,
    decimal? CapPercent,
    IReadOnlyList<FinePolicyTierDto> Tiers,
    byte[] RowVersion);

/// <summary>POST and PUT body. PUT needs the row version and keeps the company of the rule.</summary>
public sealed record FinePolicyRequest(
    int? CompanyId,
    string? Mode,
    DateOnly? EffectiveFrom,
    int? FreeOccurrences,
    decimal? CapPercent,
    IReadOnlyList<FinePolicyTierDto>? Tiers,
    string? RowVersion = null);

/// <summary>
/// Mirrors Fine in fine.models.ts. <c>state</c> is the status, except that an approved fine is "In payroll" while an unpaid
/// period holds it and "Deducted" when nothing is left of it.
/// </summary>
public sealed record FineDto(
    int Id,
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    int DepartmentId,
    string DepartmentName,
    int FineTypeId,
    string TypeCode,
    string TypeName,
    DateOnly Date,
    decimal Amount,
    string Reason,
    int? LateMinutes,
    string RuleText,
    string State,
    decimal Charged,
    decimal Dropped,
    decimal Remaining,
    string? DecidedBy,
    DateOnly? DecidedOn,
    string? DecisionReason,
    byte[] RowVersion) : IIdentified;

public sealed record FineFilter(
    int? EmployeeId = null,
    int? FineTypeId = null,
    int? CompanyId = null,
    int? DepartmentId = null,
    string? State = null,
    DateOnly? DateFrom = null,
    DateOnly? DateTo = null);

/// <summary>How many fines of a state there are, and their amounts.</summary>
public sealed record FineStateTotalDto(string State, int Count, decimal Amount);

/// <summary>The fines of one employee. Mirrors FineStaffRow in fine.models.ts.</summary>
public sealed record FineStaffRowDto(
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    string DepartmentName,
    int Count,
    int Pending,
    decimal Amount,
    decimal Charged,
    decimal Remaining);

/// <summary>POST and PUT body of a fine HR enters. PUT needs the row version and keeps the employee.</summary>
public sealed record FineRequest(
    int EmployeeId,
    int FineTypeId,
    DateOnly? Date,
    decimal Amount,
    string? Reason,
    string? RowVersion = null);

/// <summary>A fine a bulk approval left out, and why.</summary>
public sealed record FineSkippedDto(int Id, string EmployeeCode, DateOnly Date, string Reason);

public sealed record FineApprovalDto(int Approved, IReadOnlyList<FineSkippedDto> Skipped);

/// <summary>
/// One late day of a month when attendance fines are generated. Action: New, Updated, Unchanged, Removed (the day is no longer late),
/// Differs (already decided with other figures: reopen it first), Free (one of the free days) or Preview (the rule only shows).
/// </summary>
public sealed record FineGenerationRowDto(
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    DateOnly Date,
    int LateMinutes,
    decimal Amount,
    string RuleText,
    string Action,
    bool Disputed);

public sealed record FineGenerationDto(bool Saved, IReadOnlyList<FineGenerationRowDto> Rows, IReadOnlyList<string> Notes);

/// <summary>
/// Why a payroll run with attendance fines cannot be approved. Pending: an adjustment request of the day is undecided. Changed:
/// the attendance changed after the fine was made.
/// </summary>
public sealed record FineIssueDto(int FineId, string EmployeeCode, string EmployeeName, DateOnly Date, string Kind);
