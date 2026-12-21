using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Payslips;

/// <summary>One earning or deduction of a payslip. Mirrors PayLine in payroll.models.ts; <c>basis</c> says how the amount was worked out, e.g. "10% of basic".</summary>
public sealed record PayLineDto(string Code, string Name, decimal Amount, string Basis);

/// <summary>
/// Mirrors the Payslip interface in payroll.models.ts. DEMONSTRATION figures, not statutory calculations. A payslip is salary
/// data (personal data): only callers with payroll access receive it. <c>payslipNumber</c> is "PS-" and the id; the company
/// address and salary structure are copied at processing and null on payslips made before they were. <c>accountMasked</c> is the only account detail it
/// holds: four bullets, a space and the last four digits. The full number never leaves the employee's bank record. <c>paymentMethod</c>
/// is "Bank" or "Cash"; a Cash payslip has no bank name and no account (both null). <c>paidDays</c> of <c>paidDaysOf</c> is what
/// the basic and the Fixed components were paid for: the days employed of the period's days, or on a proration rule's fixed month
/// its paid days of the fixed days (26 of 30 days not employed: 4 of 30). Payslips made before they were copied give the days
/// employed of the period's days. <c>basicNote</c> says how the basic was split when the salary changed in the period
/// ("14/31 days × 600000 + 17/31 days × 700000"); null with one salary.
/// </summary>
public sealed record PayslipDto(
    int Id,
    int RunId,
    string PeriodName,
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    int DepartmentId,
    string DepartmentName,
    string PositionTitle,
    string CompanyName,
    string? BankName,
    string? AccountMasked,
    decimal BasicSalary,
    IReadOnlyList<PayLineDto> Earnings,
    IReadOnlyList<PayLineDto> Deductions,
    decimal GrossSalary,
    decimal TotalDeductions,
    decimal NetSalary,
    int PeriodDays,
    int DaysEmployed,
    int WorkingDays,
    decimal UnpaidLeaveDays,
    int OvertimeMinutes,
    DateOnly GeneratedOn,
    string PayslipNumber,
    string? CompanyAddress,
    string? SalaryStructureName,
    string PaymentMethod,
    int PaidDays,
    int PaidDaysOf,
    string? BasicNote = null) : IIdentified;

/// <summary>Filters of the payslip list: a run's payslips and an employee's payslips are this list filtered by <c>runId</c> or <c>employeeId</c>.</summary>
public sealed record PayslipFilter(int? RunId = null, int? EmployeeId = null, int? DepartmentId = null);

internal sealed class PayslipMapping : IDtoMapper<Payslip, PayslipDto>
{
    public PayslipDto ToDto(Payslip entity) => new(
        entity.Id,
        entity.PayrollRunId,
        entity.PeriodName,
        entity.EmployeeId,
        entity.EmployeeCode,
        entity.EmployeeName,
        entity.DepartmentId,
        entity.DepartmentName,
        entity.PositionTitle,
        entity.CompanyName,
        entity.BankName,
        entity.AccountMasked,
        entity.BasicSalary,
        [.. entity.Earnings.Select(Line)],
        [.. entity.Deductions.Select(Line)],
        entity.GrossSalary,
        entity.TotalDeductions,
        entity.NetSalary,
        entity.PeriodDays,
        entity.DaysEmployed,
        entity.WorkingDays,
        entity.UnpaidLeaveDays,
        entity.OvertimeMinutes,
        entity.GeneratedOn,
        Payslip.NumberOf(entity.Id),
        entity.CompanyAddress,
        entity.SalaryStructureName,
        PaymentMethodText.ToText(entity.PaymentMethod),
        entity.PaidDays ?? entity.DaysEmployed,
        entity.PaidDaysOf ?? entity.PeriodDays,
        entity.BasicNote);

    private static PayLineDto Line(PayslipLine line) => new(line.Code, line.Name, line.Amount, line.Basis);
}

internal sealed class PayslipQuerySpecification : IQuerySpecification<Payslip, PayslipFilter>
{
    public IReadOnlyDictionary<string, Expression<Func<Payslip, object>>> SortKeys { get; } =
        new Dictionary<string, Expression<Func<Payslip, object>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["id"] = p => p.Id,
            ["runId"] = p => p.PayrollRunId,
            ["employeeCode"] = p => p.EmployeeCode,
            ["employeeName"] = p => p.EmployeeName,
            ["departmentName"] = p => p.DepartmentName,
            ["grossSalary"] = p => p.GrossSalary,
            ["netSalary"] = p => p.NetSalary,
            ["generatedOn"] = p => p.GeneratedOn,
        };

    public Expression<Func<Payslip, bool>> Search(string term) =>
        Predicates.ContainsAny<Payslip>(term, p => p.EmployeeName, p => p.EmployeeCode);

    public Expression<Func<Payslip, bool>> Filter(PayslipFilter filter) => Predicates.Always<Payslip>()
        .And(filter.RunId is { } runId ? p => p.PayrollRunId == runId : Predicates.Always<Payslip>())
        .And(filter.EmployeeId is { } employeeId ? p => p.EmployeeId == employeeId : Predicates.Always<Payslip>())
        .And(filter.DepartmentId is { } departmentId ? p => p.DepartmentId == departmentId : Predicates.Always<Payslip>());
}

/// <summary>Reads one payslip with its lines, inside the access scope of the caller (outside it the payslip does not exist). A payslip has no row version: it is never changed.</summary>
internal sealed class PayslipGetHandler(
    IRepository<Payslip> repository,
    IAccessScope<Payslip> scope,
    ICurrentUser user,
    PayslipMapping mapper) : IGetByIdHandler<PayslipDto>
{
    public async Task<Result<PayslipDto>> HandleAsync(int id, CancellationToken cancellationToken)
    {
        var payslip = await repository.FindAsync(id, scope.PredicateFor(user), cancellationToken);
        return payslip is null
            ? Result.Failure<PayslipDto>(NotFoundError.For("Payslip", id))
            : Result.Success(mapper.ToDto(payslip));
    }
}
