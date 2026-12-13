using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;
using FluentValidation;

namespace Apex.Hrms.Application.Payroll.Items;

/// <summary>Names a pay item in errors and in the activity feed. The DTO is built by <see cref="PayItemReadHandler"/>, which joins the names.</summary>
internal sealed class PayItemMapping : IEntityDescriptor<PayItem>
{
    public string Label => "Pay item";

    public string ActivityCategory => Domain.Activity.ActivityCategories.Payroll;

    public string Describe(PayItem entity) => $"employee #{entity.EmployeeId} in {Period(entity.Year, entity.Month)}";

    /// <summary>
    /// The activity subject: the employee code, the month and the component code, never the name, the amount or the note
    /// (like <c>SalaryAssignmentMapping.Subject</c>).
    /// </summary>
    public static string Subject(string employeeCode, int year, int month, string componentCode) =>
        $"{employeeCode} {Period(year, month)} {componentCode}";

    /// <summary>"2026-03".</summary>
    public static string Period(int year, int month) =>
        string.Create(CultureInfo.InvariantCulture, $"{year:0000}-{month:00}");

    /// <summary>"March 2026".</summary>
    public static string MonthName(int year, int month) =>
        new DateOnly(year, month, 1).ToString("MMMM yyyy", CultureInfo.InvariantCulture);
}

/// <summary>What the rules found: the employee and the component, so the caller can name the change by their codes.</summary>
internal sealed record PayItemContext(Employee Employee, SalaryComponent Component);

/// <summary>
/// The rules of a pay item that need other records, stopping at the first: the employee exists, the component exists and is
/// active, the employee is employed on some day of the month, no other item of the employee has the component in that month, and
/// the month is open (see <see cref="CheckMonthOpenAsync"/>).
/// </summary>
internal sealed class PayItemRules(
    IRepository<Employee> employees,
    IRepository<SalaryComponent> components,
    IRepository<PayItem> items,
    IRepository<PayrollRun> runs)
{
    /// <summary>The component is missing or inactive.</summary>
    public static readonly AppError InactiveComponentError = AppError.Validation(
        "Choose an active salary component.", "componentId", "Choose an active component.");

    /// <summary>Another item of the employee has the component in the month.</summary>
    public static readonly AppError DuplicateError = AppError.Validation(
        "This employee already has an item of this component in that month.",
        "componentId",
        "Already entered for this month. Change that item instead.");

    /// <param name="keptComponentId">On an update, the item's current component: it may stay even after it was deactivated
    /// (like fines); only a new choice must be active.</param>
    public async Task<Result<PayItemContext>> CheckAsync(
        PayItemDetails details,
        int excludedId,
        CancellationToken cancellationToken,
        int? keptComponentId = null)
    {
        var employee = await employees.FindAsync(details.EmployeeId, cancellationToken);
        if (employee is null)
        {
            return Result.Failure<PayItemContext>(AppError.Validation(
                "The selected employee does not exist.", "employeeId", "Choose an employee."));
        }

        var component = await components.FindAsync(details.SalaryComponentId, cancellationToken);
        if (component is null || (!component.IsActive && component.Id != keptComponentId))
        {
            return Result.Failure<PayItemContext>(InactiveComponentError);
        }

        if (EmploymentError(employee, details.Year, details.Month) is { } outside)
        {
            return Result.Failure<PayItemContext>(outside);
        }

        var employeeId = details.EmployeeId;
        var year = details.Year;
        var month = details.Month;
        var componentId = details.SalaryComponentId;
        if (await items.AnyAsync(
                item => item.Id != excludedId
                    && item.EmployeeId == employeeId
                    && item.Year == year
                    && item.Month == month
                    && item.SalaryComponentId == componentId,
                cancellationToken))
        {
            return Result.Failure<PayItemContext>(DuplicateError);
        }

        var open = await CheckMonthOpenAsync(year, month, cancellationToken);
        return open.IsFailure
            ? Result.Failure<PayItemContext>(open.Error)
            : Result.Success(new PayItemContext(employee, component));
    }

    /// <summary>
    /// Items of a month cannot be added, changed or removed while a payroll run of that month exists that is not a draft (as
    /// <c>PayrollRun.EnsureDraftForChange</c>); the database trigger is the backstop for approved and paid runs.
    /// </summary>
    public async Task<Result> CheckMonthOpenAsync(int year, int month, CancellationToken cancellationToken)
    {
        var found = await runs.ListAsync(run => run.Year == year && run.Month == month, cancellationToken);
        var run = found.Count > 0 ? found[0] : null;
        return run is null || run.Status == PayrollRunStatus.Draft
            ? Result.Success()
            : Result.Failure(LockedError(year, month, run.Status));
    }

    /// <summary>"Pay items of March 2026 are locked (Pending Approval). Return the period to draft first."</summary>
    public static AppError LockedError(int year, int month, PayrollRunStatus status) => AppError.Conflict(
        $"Pay items of {PayItemMapping.MonthName(year, month)} are locked ({PayrollRunStatusText.ToText(status)}). Return the period to draft first.");

    /// <summary>The employee was not employed on any day of the month; null otherwise.</summary>
    public static AppError? EmploymentError(Employee employee, int year, int month)
    {
        var start = new DateOnly(year, month, 1);
        var end = start.AddMonths(1).AddDays(-1);
        return employee.JoiningDate > end || employee.ExitDate is { } exit && exit < start
            ? AppError.Validation(
                "The employee is not employed in that month.",
                "month",
                "The employee is not employed in this month.")
            : null;
    }
}

/// <summary>Shape rules shared by the create and update requests.</summary>
internal abstract class PayItemFieldsValidator<TRequest> : RequestValidator<TRequest>
    where TRequest : IPayItemFields
{
    protected PayItemFieldsValidator()
    {
        RuleFor(x => x.EmployeeId).GreaterThan(0).WithMessage("Choose an employee.");
        RuleFor(x => x.Year)
            .InclusiveBetween(PayItem.MinYear, PayItem.MaxYear)
            .WithMessage($"Enter a year from {PayItem.MinYear} to {PayItem.MaxYear}.");
        RuleFor(x => x.Month).InclusiveBetween(1, 12).WithMessage("Enter a month from 1 to 12.");
        RuleFor(x => x.ComponentId).GreaterThan(0).WithMessage("Choose a salary component.");
        RuleFor(x => x.Amount)
            .GreaterThan(0).WithMessage("Must be greater than 0.")
            .LessThanOrEqualTo(PayItem.MaxAmount).WithMessage(string.Create(CultureInfo.InvariantCulture, $"Must be at most {PayItem.MaxAmount:0}."))
            .PrecisionScale(18, 2, ignoreTrailingZeros: true).WithMessage("Use at most 2 decimal places.");
        RuleForText(x => x.Note, "Note").OptionalText(PayItem.NoteMaxLength);
    }
}

internal sealed class PayItemCreateRequestValidator : PayItemFieldsValidator<PayItemCreateRequest>;

internal sealed class PayItemUpdateRequestValidator : PayItemFieldsValidator<PayItemUpdateRequest>
{
    public PayItemUpdateRequestValidator() => RuleForText(x => x.RowVersion).RequiredRowVersion();
}
