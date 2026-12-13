using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Items;

/// <summary>
/// Mirrors the PayItem interface in payroll.models.ts: a one-off amount of one employee for one month in a salary component.
/// <c>componentType</c> ("Earning" or "Deduction") gives the sign; <c>amount</c> is always positive. <c>locked</c> is true while
/// the payroll run of the month is not a draft. The amount is a DEMONSTRATION figure and personal data: it is only returned to
/// callers with payroll access and never written to logs or the activity feed. The note is never printed on the payslip.
/// <c>source</c> is "Manual" (HR, Excel) or "AttendanceBonus" (made by the attendance bonus generator; any change by HR makes it
/// Manual); <c>countedDays</c> is the count a generated item was worked out from, null for a Manual one.
/// </summary>
public sealed record PayItemDto(
    int Id,
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    int DepartmentId,
    int Year,
    int Month,
    int ComponentId,
    string ComponentCode,
    string ComponentName,
    string ComponentType,
    decimal Amount,
    string Note,
    bool Locked,
    string Source,
    decimal? CountedDays,
    byte[] RowVersion) : IIdentified;

internal interface IPayItemFields
{
    int EmployeeId { get; }

    int Year { get; }

    int Month { get; }

    int ComponentId { get; }

    decimal Amount { get; }

    string? Note { get; }
}

/// <summary>
/// POST body. The component must be active, the employee employed on some day of the month, the month open (no payroll run of
/// it past draft), and the employee cannot have two items of the same component in a month.
/// </summary>
public sealed record PayItemCreateRequest(
    int EmployeeId,
    int Year,
    int Month,
    int ComponentId,
    decimal Amount,
    string? Note) : IPayItemFields
{
    public PayItemDetails ToDetails() => PayItemDetailsFactory.From(this);
}

/// <summary>PUT body. The employee cannot change (send the same <c>employeeId</c>). Requires the row version.</summary>
public sealed record PayItemUpdateRequest(
    int EmployeeId,
    int Year,
    int Month,
    int ComponentId,
    decimal Amount,
    string? Note,
    string? RowVersion) : IPayItemFields, IVersionedRequest
{
    public PayItemDetails ToDetails() => PayItemDetailsFactory.From(this);
}

internal static class PayItemDetailsFactory
{
    public static PayItemDetails From(IPayItemFields fields) => new PayItemDetails(
        fields.EmployeeId,
        fields.Year,
        fields.Month,
        fields.ComponentId,
        fields.Amount,
        fields.Note).Normalized();
}

/// <summary>Filters of the list. The search matches the employee code and name, the component code and name, and the note.</summary>
public sealed record PayItemFilter(
    int? Year = null,
    int? Month = null,
    int? EmployeeId = null,
    int? ComponentId = null,
    int? DepartmentId = null);

/// <summary>The items of one component in a month: how many and their sum.</summary>
public sealed record PayItemComponentTotalDto(
    int ComponentId,
    string ComponentCode,
    string ComponentName,
    string ComponentType,
    int Count,
    decimal Amount);

/// <summary>
/// The header of the pay items screen for one month: the totals per component and per type, and the payroll run of the month
/// (<c>runStatus</c> is null when there is none). <c>locked</c> is true while that run is not a draft.
/// </summary>
public sealed record PayItemSummaryDto(
    int Year,
    int Month,
    int? RunId,
    string? RunStatus,
    bool Locked,
    int Count,
    decimal TotalEarnings,
    decimal TotalDeductions,
    IReadOnlyList<PayItemComponentTotalDto> Components);
