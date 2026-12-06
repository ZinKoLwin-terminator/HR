using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>What the basic salary is divided by to get the daily rate of an absent day.</summary>
public enum AbsenceDivisorMethod
{
    /// <summary>A fixed number of days (<see cref="AbsenceDeductionPolicy.DivisorDays"/>, for example 30).</summary>
    FixedDays,

    /// <summary>The working days of the month for the employee's company (the same number the unpaid-leave line uses).</summary>
    WorkingDays,

    /// <summary>The calendar days of the month.</summary>
    CalendarDays,
}

public static class AbsenceDivisorMethodText
{
    public static readonly TextMap<AbsenceDivisorMethod> Map = new(new Dictionary<AbsenceDivisorMethod, string>
    {
        [AbsenceDivisorMethod.FixedDays] = "FixedDays",
        [AbsenceDivisorMethod.WorkingDays] = "WorkingDays",
        [AbsenceDivisorMethod.CalendarDays] = "CalendarDays",
    });

    public static string ToText(AbsenceDivisorMethod value) => Map.ToText(value);

    public static bool TryParse(string? text, out AbsenceDivisorMethod value) => Map.TryParse(text, out value);
}

/// <summary>
/// The editable fields of an absence deduction rule. <see cref="CompanyId"/> null is the rule of every company without its own;
/// <see cref="DivisorDays"/> is set only for <see cref="AbsenceDivisorMethod.FixedDays"/>.
/// </summary>
public sealed record AbsenceDeductionPolicyDetails(
    int? CompanyId,
    bool IsActive,
    DateOnly EffectiveFrom,
    AbsenceDivisorMethod DivisorMethod,
    int? DivisorDays);

/// <summary>
/// How absent days are deducted from pay (pay.AbsenceDeductionPolicy): one rule for every company and one per company that has its
/// own; without an active rule nothing is deducted. The absent days of a month are those of <see cref="AttendanceBonusDays"/> (the
/// same count as the attendance bonus); each costs the basic salary divided by the <see cref="Divisor"/>. SAMPLE rules, not legal
/// advice.
/// </summary>
public sealed class AbsenceDeductionPolicy : AuditedEntity
{
    public const int MaxDivisorDays = 31;

    private AbsenceDeductionPolicy()
    {
    }

    public int? CompanyId { get; private set; }

    /// <summary>An inactive rule deducts nothing (and stops a company from following the rule for every company).</summary>
    public bool IsActive { get; private set; }

    /// <summary>The first month the rule deducts absences in (the first day of that month).</summary>
    public DateOnly EffectiveFrom { get; private set; }

    public AbsenceDivisorMethod DivisorMethod { get; private set; }

    /// <summary>The fixed divisor (1 to 31) of <see cref="AbsenceDivisorMethod.FixedDays"/>; null for the other methods.</summary>
    public int? DivisorDays { get; private set; }

    /// <summary>The company's own rule (even when it is inactive), otherwise the one for every company.</summary>
    public static AbsenceDeductionPolicy? For(IReadOnlyList<AbsenceDeductionPolicy> policies, int companyId) =>
        policies.FirstOrDefault(policy => policy.CompanyId == companyId)
        ?? policies.FirstOrDefault(policy => policy.CompanyId is null);

    public static Result<AbsenceDeductionPolicy> Create(AbsenceDeductionPolicyDetails details)
    {
        var policy = new AbsenceDeductionPolicy { CompanyId = details.CompanyId };
        var updated = policy.Update(details);
        return updated.IsFailure ? Result.Failure<AbsenceDeductionPolicy>(updated.Error) : Result.Success(policy);
    }

    /// <summary>True when the rule deducts absences in the month that starts on <paramref name="monthStart"/>.</summary>
    public bool AppliesTo(DateOnly monthStart) => IsActive && EffectiveFrom <= monthStart;

    /// <summary>What the basic salary is divided by: the fixed days, the month's working days or its calendar days.</summary>
    public int Divisor(int workingDays, int calendarDays) => DivisorMethod switch
    {
        AbsenceDivisorMethod.FixedDays => DivisorDays ?? 0,
        AbsenceDivisorMethod.WorkingDays => workingDays,
        _ => calendarDays,
    };

    /// <summary>The cost of one absent day: <paramref name="basic"/> / <see cref="Divisor"/> (0 when the divisor is 0), not rounded.</summary>
    public decimal DailyRate(decimal basic, int workingDays, int calendarDays) =>
        Divisor(workingDays, calendarDays) is var divisor and > 0 ? basic / divisor : 0m;

    /// <summary>
    /// Applies the details (the company never changes), or changes nothing when any rule is violated. Days given with a method other
    /// than <see cref="AbsenceDivisorMethod.FixedDays"/> are dropped.
    /// </summary>
    public Result Update(AbsenceDeductionPolicyDetails details)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        IsActive = details.IsActive;
        EffectiveFrom = details.EffectiveFrom;
        DivisorMethod = details.DivisorMethod;
        DivisorDays = details.DivisorMethod == AbsenceDivisorMethod.FixedDays ? details.DivisorDays : null;
        return Result.Success();
    }

    private static Result Validate(AbsenceDeductionPolicyDetails details) =>
        new Violations()
            .AddIf(details.EffectiveFrom == default, "effectiveFrom", "Choose a month.")
            .AddIf(details.EffectiveFrom != default && details.EffectiveFrom.Day != 1, "effectiveFrom", "Choose the first day of a month.")
            .AddIf(!Enum.IsDefined(details.DivisorMethod), "divisorMethod", "Choose FixedDays, WorkingDays or CalendarDays.")
            .AddIf(
                details.DivisorMethod == AbsenceDivisorMethod.FixedDays && details.DivisorDays is not (>= 1 and <= MaxDivisorDays),
                "divisorDays",
                "Enter the days from 1 to 31.")
            .ToResult();
}
