using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>Attendance: worked out from late arrivals (a single type). Manual: entered by HR.</summary>
public enum FineKind
{
    Attendance,
    Manual,
}

/// <summary>The life of a fine. Payroll deducts approved ones only.</summary>
public enum FineStatus
{
    Pending,
    Approved,
    Rejected,
    Waived,
}

public static class FineKindText
{
    public static readonly TextMap<FineKind> Map = new(new Dictionary<FineKind, string>
    {
        [FineKind.Attendance] = "Attendance",
        [FineKind.Manual] = "Manual",
    });

    public static string ToText(FineKind value) => Map.ToText(value);
}

public static class FineStatusText
{
    public static readonly TextMap<FineStatus> Map = new(new Dictionary<FineStatus, string>
    {
        [FineStatus.Pending] = "Pending",
        [FineStatus.Approved] = "Approved",
        [FineStatus.Rejected] = "Rejected",
        [FineStatus.Waived] = "Waived",
    });

    public static string ToText(FineStatus value) => Map.ToText(value);
}

/// <summary>The editable fields of a fine type. The kind never changes.</summary>
public sealed record FineTypeDetails(
    string Code,
    string Name,
    decimal? DefaultAmount,
    bool CarryOver,
    string? ApprovalReference,
    DateOnly? ApprovalDate,
    string? Description)
{
    /// <summary>Trims text, upper-cases the code, turns blanks into null and rounds the amount. Idempotent.</summary>
    public FineTypeDetails Normalized() => this with
    {
        Code = RecordCodeRules.Normalize(Code),
        Name = TextNormalization.Clean(Name),
        DefaultAmount = DefaultAmount is { } amount ? PayrollRules.Round2(amount) : null,
        ApprovalReference = TextNormalization.CleanOptional(ApprovalReference),
        Description = TextNormalization.CleanOptional(Description),
    };
}

/// <summary>
/// A kind of fine (pay.FineType). SAMPLE rules, not legal advice: payroll deducts a type only once it carries the labour
/// department's approval. The attendance type comes with the database; people add manual ones.
/// </summary>
public sealed class FineType : CodedRecord
{
    public const int CodeMaxLength = 14;
    public const int NameMaxLength = 60;
    public const int ApprovalReferenceMaxLength = 60;
    public const int DescriptionMaxLength = 250;

    private FineType()
    {
    }

    public string Name { get; private set; } = string.Empty;

    public FineKind Kind { get; private set; }

    /// <summary>What a new fine of the type starts with.</summary>
    public decimal? DefaultAmount { get; private set; }

    /// <summary>True: what the monthly limit leaves over is deducted in later months. False: it is dropped.</summary>
    public bool CarryOver { get; private set; }

    public string? ApprovalReference { get; private set; }

    public DateOnly? ApprovalDate { get; private set; }

    public string? Description { get; private set; }

    /// <summary>The line of the payslip the fines of the type are deducted with.</summary>
    public string LineCode => $"FINE-{Code}";

    public static Result<FineType> Create(FineTypeDetails details, RecordStatus status, FineKind kind = FineKind.Manual)
    {
        var type = new FineType { Kind = kind };
        var result = type.Update(details);
        if (result.IsFailure)
        {
            return Result.Failure<FineType>(result.Error);
        }

        type.SetInitialStatus(status);
        return Result.Success(type);
    }

    public static Result Validate(FineTypeDetails details)
    {
        var normalized = details.Normalized();
        var violations = new Violations();
        CheckCode(violations, normalized.Code);
        violations
            .Require("name", "Fine name", normalized.Name)
            .AddIf(normalized.DefaultAmount is <= 0 or > Fine.MaxAmount, "defaultAmount", "Must be greater than 0.")
            .AddIf(
                normalized.ApprovalReference is null && normalized.ApprovalDate is not null,
                "approvalReference",
                "Enter the approval number as well.")
            .AddIf(
                normalized.ApprovalReference is not null && normalized.ApprovalDate is null,
                "approvalDate",
                "Enter the approval date as well.");
        return violations.ToResult();
    }

    public Result Update(FineTypeDetails details)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        var normalized = details.Normalized();
        AssignCode(normalized.Code);
        Name = normalized.Name;
        DefaultAmount = normalized.DefaultAmount;
        CarryOver = normalized.CarryOver;
        ApprovalReference = normalized.ApprovalReference;
        ApprovalDate = normalized.ApprovalDate;
        Description = normalized.Description;
        return Result.Success();
    }
}
