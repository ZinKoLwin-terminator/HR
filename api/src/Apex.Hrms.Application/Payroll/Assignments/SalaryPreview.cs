using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees.Salary;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;
using FluentValidation;

namespace Apex.Hrms.Application.Payroll.Assignments;

/// <summary>
/// POST /api/salary-assignments/preview body: the values of the assign, revise or edit form, before saving.
/// <c>assignmentId</c> is the row being edited (left out of the neighbours and the date clash); omit it for a new row.
/// </summary>
public sealed record SalaryPreviewRequest(
    int EmployeeId,
    int StructureId,
    decimal BasicSalary,
    DateOnly EffectiveFrom,
    int? AssignmentId = null);

/// <summary>Another assignment of the same employee, next to the previewed one by date.</summary>
public sealed record SalaryPreviewNeighbourDto(int Id, int StructureId, decimal BasicSalary, DateOnly EffectiveFrom);

/// <summary>A rule the form values break; the same field and message a save would return.</summary>
public sealed record SalaryPreviewIssueDto(string Field, string Message);

/// <summary>
/// Mirrors SalaryPreview in payroll.models.ts. DEMONSTRATION figures: a full month at the previewed basic salary in the month
/// of <c>effectiveFrom</c>, worked out with the sample pay rules (no proration, overtime or unpaid leave). Nothing is saved.
/// </summary>
/// <param name="Previous">The assignment in force the day before <c>effectiveFrom</c>; null for a first salary.</param>
/// <param name="PreviousEndsOn">The last day the previous salary applies once this row is saved (the day before <c>effectiveFrom</c>).</param>
/// <param name="ChangePercent">Change against the previous basic, rounded to one decimal; null for a first salary.</param>
/// <param name="NextEffectiveFrom">When a later assignment already exists, the day it takes over from this one.</param>
/// <param name="Issues">The rules a save would reject, all of them (a save stops at the first). Empty when the row can be saved.</param>
public sealed record SalaryPreviewDto(
    int EmployeeId,
    string GradeCode,
    string GradeName,
    decimal BandMin,
    decimal BandMax,
    int BandPosition,
    bool InBand,
    SalaryPreviewNeighbourDto? Previous,
    DateOnly? PreviousEndsOn,
    decimal? ChangePercent,
    DateOnly? NextEffectiveFrom,
    decimal Basic,
    IReadOnlyList<PayLineDto> Earnings,
    IReadOnlyList<PayLineDto> Deductions,
    decimal Gross,
    decimal TotalDeductions,
    decimal Net,
    IReadOnlyList<SalaryPreviewIssueDto> Issues);

public interface ISalaryPreviewHandler
{
    Task<Result<SalaryPreviewDto>> HandleAsync(SalaryPreviewRequest request, CancellationToken cancellationToken);
}

internal sealed class SalaryPreviewRequestValidator : RequestValidator<SalaryPreviewRequest>
{
    public SalaryPreviewRequestValidator()
    {
        RuleFor(x => x.EmployeeId).GreaterThan(0).WithMessage("Choose an employee.");
        RuleFor(x => x.StructureId).GreaterThan(0).WithMessage("Choose a salary structure.");
        // 0 is allowed so the form can preview before a salary is typed.
        RuleFor(x => x.BasicSalary)
            .GreaterThanOrEqualTo(0).WithMessage("Must be 0 or more.")
            .LessThanOrEqualTo(SalaryAssignment.MaxBasicSalary).WithMessage($"Must be at most {SalaryAssignment.MaxBasicSalary:0}.")
            .PrecisionScale(18, 2, ignoreTrailingZeros: true).WithMessage("Use at most 2 decimal places.");
        RuleFor(x => x.EffectiveFrom).NotEqual(default(DateOnly)).WithMessage("Effective date is required.");
    }
}

/// <summary>
/// Reads salaries, so it follows the salary rules of the summary: payroll:View on the route, and only payroll:Approve sees
/// another employee's figures (outside that the employee looks missing). Nothing is logged or recorded.
/// </summary>
internal sealed class SalaryPreviewHandler(
    IValidator<SalaryPreviewRequest> validator,
    EntityLoader<Employee> employees,
    SelfService self,
    IRepository<SalaryAssignment> assignments,
    IRepository<SalaryStructure> structures,
    IRepository<JobGrade> grades,
    SampleMonthlyPay monthlyPay) : ISalaryPreviewHandler
{
    private const string Unknown = "—";

    public async Task<Result<SalaryPreviewDto>> HandleAsync(SalaryPreviewRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<SalaryPreviewDto>(valid.Error);
        }

        var loaded = await employees.LoadAsync(request.EmployeeId, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<SalaryPreviewDto>(loaded.Error);
        }

        if (!self.CanSeeSalaryOf(request.EmployeeId))
        {
            return Result.Failure<SalaryPreviewDto>(NotFoundError.For("Employee", request.EmployeeId));
        }

        var employee = loaded.Value;
        var structure = await structures.FindAsync(request.StructureId, cancellationToken);
        if (structure is null)
        {
            return Result.Failure<SalaryPreviewDto>(AppError.Validation(
                "The selected salary structure does not exist.", "structureId", "Choose a salary structure."));
        }

        var employeeId = request.EmployeeId;
        var excludedId = request.AssignmentId ?? 0;
        var others = await assignments.ListAsync(a => a.EmployeeId == employeeId && a.Id != excludedId, cancellationToken);
        var date = request.EffectiveFrom;
        var previous = others.Where(a => a.EffectiveFrom < date).MaxBy(a => a.EffectiveFrom);
        var next = others.Where(a => a.EffectiveFrom > date).MinBy(a => a.EffectiveFrom);

        var grade = await grades.FindAsync(employee.JobGradeId, cancellationToken);
        var bandError = SalaryAssignmentRules.BandError(grade, request.BasicSalary);
        var issues = new[]
            {
                structure.IsActive ? null : SalaryAssignmentRules.InactiveStructureError,
                bandError,
                SalaryAssignmentRules.JoiningDateError(employee, date),
                others.Any(a => a.EffectiveFrom == date) ? SalaryAssignmentRules.DateTakenError : null,
            }
            .OfType<AppError>()
            .SelectMany(error => error.FieldErrors ?? new Dictionary<string, string[]>())
            .SelectMany(field => field.Value.Select(message => new SalaryPreviewIssueDto(field.Key, message)))
            .ToList();

        var (pay, _) = await monthlyPay.CalculateAsync(request.BasicSalary, structure, employee.CompanyId, date, cancellationToken);
        var min = grade?.MinSalary ?? request.BasicSalary;
        var max = grade?.MaxSalary ?? request.BasicSalary;

        return Result.Success(new SalaryPreviewDto(
            employeeId,
            grade?.Code ?? Unknown,
            grade?.Name ?? Unknown,
            min,
            max,
            EmployeeSalarySummaryHandler.BandPosition(request.BasicSalary, min, max),
            bandError is null,
            previous is null ? null : new SalaryPreviewNeighbourDto(previous.Id, previous.SalaryStructureId, previous.BasicSalary, previous.EffectiveFrom),
            previous is null ? null : date.AddDays(-1),
            ChangePercent(previous?.BasicSalary, request.BasicSalary),
            next?.EffectiveFrom,
            pay.Basic,
            [.. pay.Earnings.Select(Line)],
            [.. pay.Deductions.Select(Line)],
            pay.Gross,
            pay.TotalDeductions,
            pay.Net,
            issues));
    }

    /// <summary>Percentage change against the previous basic, one decimal, halves away from zero; null without a previous basic.</summary>
    internal static decimal? ChangePercent(decimal? previous, decimal basic) =>
        previous is { } before && before > 0
            ? Math.Round((basic - before) / before * 100, 1, MidpointRounding.AwayFromZero)
            : null;

    private static PayLineDto Line(PayLineResult line) => new(line.Code, line.Name, line.Amount, line.Basis);
}
