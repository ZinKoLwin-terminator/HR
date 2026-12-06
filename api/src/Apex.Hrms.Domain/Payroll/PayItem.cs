using System.Globalization;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>Who made a pay item: HR (by hand or Excel) or the attendance bonus generator.</summary>
public enum PayItemSource
{
    Manual,
    AttendanceBonus,
}

public static class PayItemSourceText
{
    public static readonly TextMap<PayItemSource> Map = new(new Dictionary<PayItemSource, string>
    {
        [PayItemSource.Manual] = "Manual",
        [PayItemSource.AttendanceBonus] = "AttendanceBonus",
    });

    public static string ToText(PayItemSource value) => Map.ToText(value);

    public static bool TryParse(string? text, out PayItemSource value) => Map.TryParse(text, out value);
}

/// <summary>
/// The editable fields of a monthly pay item. <see cref="Amount"/> is always positive: the type of the salary component
/// (Earning or Deduction) gives the sign. It is personal data: it never goes into logs or activity text.
/// </summary>
public sealed record PayItemDetails(
    int EmployeeId,
    int Year,
    int Month,
    int SalaryComponentId,
    decimal Amount,
    string? Note)
{
    /// <summary>Trims the note and turns a blank one into null. Idempotent.</summary>
    public PayItemDetails Normalized() => this with { Note = TextNormalization.CleanOptional(Note) };
}

/// <summary>
/// A one-off amount of one employee for one month in a salary component (pay.PayItem): a bonus, a difference, a recovery.
/// Payroll adds an earning item after overtime and before gross, and a deduction item after the unpaid-leave line; neither is
/// prorated or capped, and the component's own fixed or percent value is not used. One item per employee, month and component.
/// The rules that need other records (the component, the employment dates, the payroll run of the month) are in the Application
/// layer. An item the attendance bonus generator made has <see cref="Source"/> AttendanceBonus and the count it came from; any
/// change by HR makes it Manual, and the generator never touches a Manual item again.
/// </summary>
public sealed class PayItem : AuditedEntity
{
    public const int NoteMaxLength = 200;

    /// <summary>The largest amount the screens accept.</summary>
    public const decimal MaxAmount = 1_000_000_000m;

    /// <summary>The first year a payroll run accepts, so every period can carry items.</summary>
    public const int MinYear = PayrollRun.MinYear;

    public const int MaxYear = 2100;

    private PayItem()
    {
    }

    public int EmployeeId { get; private set; }

    public int Year { get; private set; }

    public int Month { get; private set; }

    public int SalaryComponentId { get; private set; }

    public decimal Amount { get; private set; }

    public string? Note { get; private set; }

    /// <summary>Who made the item. Every item HR enters or changes is Manual.</summary>
    public PayItemSource Source { get; private set; } = PayItemSource.Manual;

    /// <summary>The attendance bonus count (leave, absent and not-employed days) of a generated item; null for a Manual one.</summary>
    public decimal? CountedDays { get; private set; }

    /// <summary>True for an item the attendance bonus generator made and nobody changed since.</summary>
    public bool IsGenerated => Source != PayItemSource.Manual;

    /// <summary>The first day of the item's month.</summary>
    public DateOnly MonthStart => new(Year, Month, 1);

    public static Result<PayItem> Create(PayItemDetails details)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return Result.Failure<PayItem>(valid.Error);
        }

        var item = new PayItem { EmployeeId = details.EmployeeId };
        item.Apply(details.Normalized());
        return Result.Success(item);
    }

    /// <summary>
    /// An attendance bonus item of <paramref name="amount"/> (more than 0) worked out from <paramref name="countedDays"/>. The
    /// generator checks the employee, the component and the month first.
    /// </summary>
    public static Result<PayItem> Generated(int employeeId, int year, int month, int salaryComponentId, decimal amount, decimal countedDays)
    {
        var details = new PayItemDetails(employeeId, year, month, salaryComponentId, amount, GeneratedNote(countedDays));
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return Result.Failure<PayItem>(valid.Error);
        }

        var item = new PayItem { EmployeeId = employeeId, Source = PayItemSource.AttendanceBonus, CountedDays = countedDays };
        item.Apply(details.Normalized());
        return Result.Success(item);
    }

    /// <summary>"Attendance bonus: 0.5 day(s)", the note of a generated item.</summary>
    public static string GeneratedNote(decimal countedDays) =>
        string.Create(CultureInfo.InvariantCulture, $"Attendance bonus: {countedDays:0.#} day(s)");

    /// <summary>Brings a generated item up to date with a new amount (more than 0) and count. A Manual item is never changed.</summary>
    public Result RefreshGenerated(decimal amount, decimal countedDays)
    {
        if (!IsGenerated)
        {
            return Result.Failure(AppError.Conflict("HR changed this pay item, so it is no longer generated."));
        }

        var details = new PayItemDetails(EmployeeId, Year, Month, SalaryComponentId, amount, GeneratedNote(countedDays));
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        Apply(details.Normalized());
        CountedDays = countedDays;
        return Result.Success();
    }

    /// <summary>Checks the rules that need no other record, without changing anything.</summary>
    public static Result Validate(PayItemDetails details)
    {
        var normalized = details.Normalized();
        return new Violations()
            .AddIf(normalized.EmployeeId <= 0, "employeeId", "Choose an employee.")
            .AddIf(normalized.Year is < MinYear or > MaxYear, "year", $"Enter a year from {MinYear} to {MaxYear}.")
            .AddIf(normalized.Month is < 1 or > 12, "month", "Enter a month from 1 to 12.")
            .AddIf(normalized.SalaryComponentId <= 0, "componentId", "Choose a salary component.")
            .AddIf(!(normalized.Amount > 0), "amount", "Must be greater than 0.")
            .AddIf(normalized.Amount > MaxAmount, "amount", $"Must be at most {MaxAmount:0}.")
            .AddIf(normalized.Amount != PayrollRules.Round2(normalized.Amount), "amount", "Use at most 2 decimal places.")
            .AddIf(normalized.Note is { Length: > NoteMaxLength }, "note", $"Note must be at most {NoteMaxLength} characters.")
            .ToResult();
    }

    /// <summary>
    /// The employee of an item never changes: delete it and add one for the other employee instead. A generated item becomes
    /// Manual: the generator leaves it alone from then on.
    /// </summary>
    public Result Update(PayItemDetails details)
    {
        var same = EnsureSameEmployee(details.EmployeeId);
        if (same.IsFailure)
        {
            return same;
        }

        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        Apply(details.Normalized());
        Source = PayItemSource.Manual;
        CountedDays = null;
        return Result.Success();
    }

    public Result EnsureSameEmployee(int employeeId) =>
        employeeId != EmployeeId
            ? Result.Failure(AppError.Validation(
                "The employee of a pay item cannot be changed.",
                "employeeId",
                "The employee cannot be changed."))
            : Result.Success();

    private void Apply(PayItemDetails details)
    {
        Year = details.Year;
        Month = details.Month;
        SalaryComponentId = details.SalaryComponentId;
        Amount = details.Amount;
        Note = details.Note;
    }
}

/// <summary>The payslip lines of an employee's pay items.</summary>
public static class PayItemLines
{
    /// <summary>The basis of every item line. The note of an item is never printed on the payslip.</summary>
    public const string Basis = "Monthly item";

    /// <summary>
    /// One line per item, in component order (then id), with the code and name of the component. Items whose component is
    /// unknown are left out.
    /// </summary>
    public static IReadOnlyList<PayLineResult> Of(IEnumerable<PayItem> items, IReadOnlyDictionary<int, SalaryComponent> componentById) =>
    [
        .. items
            .Where(item => componentById.ContainsKey(item.SalaryComponentId))
            .Select(item => (Item: item, Component: componentById[item.SalaryComponentId]))
            .OrderBy(entry => entry.Component.Code, StringComparer.Ordinal)
            .ThenBy(entry => entry.Item.Id)
            .Select(entry => new PayLineResult(entry.Component.Code, entry.Component.Name, PayrollRules.Round2(entry.Item.Amount), Basis)),
    ];

    /// <summary>Splits the items by the type of their component: earnings and deductions.</summary>
    public static (IReadOnlyList<PayLineResult> Earnings, IReadOnlyList<PayLineResult> Deductions) Split(
        IEnumerable<PayItem> items,
        IReadOnlyDictionary<int, SalaryComponent> componentById)
    {
        var known = items.Where(item => componentById.ContainsKey(item.SalaryComponentId)).ToList();
        return (
            Of(known.Where(item => componentById[item.SalaryComponentId].Type == ComponentType.Earning), componentById),
            Of(known.Where(item => componentById[item.SalaryComponentId].Type == ComponentType.Deduction), componentById));
    }
}
