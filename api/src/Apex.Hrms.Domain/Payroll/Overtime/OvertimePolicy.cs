using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Payroll.Overtime;

/// <summary>One rate of a policy: the kind of day, the tier (<c>From</c> included, <c>To</c> not; null: open) and what it pays.</summary>
public sealed record OvertimeRateDetails(
    OvertimeDayType DayType,
    int FromMinutes,
    int? ToMinutes,
    OvertimeRateType RateType,
    decimal Value);

/// <summary>
/// The rules of an overtime policy without the group and the dates: what a revision replaces. SAMPLE rules only, not
/// statutory calculations.
/// </summary>
public sealed record OvertimePolicyTerms(
    string Name,
    bool IsEligible,
    decimal? MaxBasicSalary,
    OvertimeBaseType BaseType,
    IReadOnlyList<int> ComponentIds,
    OvertimeDivisorMethod? DivisorMethod,
    decimal? DivisorValue,
    OvertimeHoursMethod HoursMethod,
    decimal HoursPerDay,
    OvertimeMinutesSource MinutesSource,
    int MinMinutes,
    int MaxMinutes,
    int ThresholdMinutes,
    OvertimeThresholdMode ThresholdMode,
    OvertimeRoundingMode RoundingMode,
    int RoundingMinutes,
    int? DailyCapMinutes,
    int? WeeklyCapMinutes,
    int? MonthlyCapMinutes,
    bool SplitAtMidnight,
    TimeOnly? NightStart,
    TimeOnly? NightEnd,
    OvertimeRateType? NightRateType,
    decimal? NightRateValue,
    OvertimeLateApproval LateApproval,
    int PunchThresholdMinutes,
    bool PromptAfterCheckOut,
    bool ShowMissingRequest,
    int PromptMinMinutes,
    IReadOnlyList<OvertimeRateDetails> Rates)
{
    /// <summary>
    /// Trims the name, drops the seconds of the night window, orders the rates and leaves out components that the base
    /// does not use. Idempotent.
    /// </summary>
    public OvertimePolicyTerms Normalized() => this with
    {
        Name = TextNormalization.Clean(Name),
        NightStart = NightStart is { } start ? AttendanceRules.Truncate(start) : null,
        NightEnd = NightEnd is { } end ? AttendanceRules.Truncate(end) : null,
        ComponentIds = BaseType == OvertimeBaseType.BasicPlusComponents ? [.. ComponentIds ?? []] : [],
        Rates = [.. (Rates ?? []).OrderBy(rate => rate.DayType).ThenBy(rate => rate.FromMinutes)],
    };
}

/// <summary>The employees a policy is for. Null means "applies to all"; all three null is the group for everyone.</summary>
public sealed record OvertimeGroup(int? CompanyId, int? JobGradeId, EmploymentType? EmploymentType)
{
    public bool IsEveryone => CompanyId is null && JobGradeId is null && EmploymentType is null;
}

/// <summary>The editable fields of a policy version.</summary>
public sealed record OvertimePolicyDetails(OvertimeGroup Group, DateOnly EffectiveFrom, DateOnly? EffectiveTo, OvertimePolicyTerms Terms)
{
    public OvertimePolicyDetails Normalized() => this with { Terms = Terms.Normalized() };
}

/// <summary>What an hour of overtime is worth under a policy, for a kind of day and a tier (pay.OvertimePolicyRate).</summary>
public sealed class OvertimePolicyRate : Entity
{
    private OvertimePolicyRate()
    {
    }

    internal OvertimePolicyRate(OvertimeRateDetails details)
    {
        DayType = details.DayType;
        FromMinutes = details.FromMinutes;
        Apply(details);
    }

    public int OvertimePolicyId { get; private set; }

    public OvertimeDayType DayType { get; private set; }

    public int FromMinutes { get; private set; }

    /// <summary>End of the tier (not included); null: no end.</summary>
    public int? ToMinutes { get; private set; }

    public OvertimeRateType RateType { get; private set; }

    public decimal Value { get; private set; }

    public OvertimeRateDetails Details => new(DayType, FromMinutes, ToMinutes, RateType, Value);

    internal void Apply(OvertimeRateDetails details)
    {
        ToMinutes = details.ToMinutes;
        RateType = details.RateType;
        Value = details.Value;
    }
}

/// <summary>An earning that counts in the base of a policy (pay.OvertimePolicyComponent).</summary>
public sealed class OvertimePolicyComponent
{
    private OvertimePolicyComponent()
    {
    }

    internal OvertimePolicyComponent(int salaryComponentId) => SalaryComponentId = salaryComponentId;

    public int OvertimePolicyId { get; private set; }

    public int SalaryComponentId { get; private set; }
}

/// <summary>
/// One version of the overtime rules of a group (pay.OvertimePolicy), from <see cref="EffectiveFrom"/> to
/// <see cref="EffectiveTo"/>. A version used by a payslip is never edited or deleted, only revised or ended. The rules that
/// need other records (existing company, grade and components, versions of a group that do not overlap) are in the
/// Application layer; every CHECK of the table is mirrored here. SAMPLE rules only, not statutory calculations.
/// </summary>
public sealed class OvertimePolicy : AuditedEntity
{
    public const int NameMaxLength = 100;

    /// <summary>The largest multiple of the hourly rate the API accepts.</summary>
    public const decimal MaxMultiplier = 100m;

    /// <summary>The largest amount per hour or per day the API accepts.</summary>
    public const decimal MaxAmount = 1_000_000_000m;

    /// <summary>The last minute a tier may start or end at (a day; an entry is at most 12 hours).</summary>
    public const int MaxTierMinutes = 1440;

    public const int MaxComponents = 50;

    public const string UsedMessage = "This policy is used by a payslip. Revise it from a later date instead.";

    public const string EveryoneCannotEndMessage = "The policy for everyone cannot end. Revise it from a later date instead.";

    private readonly List<OvertimePolicyRate> rates = [];

    private readonly List<OvertimePolicyComponent> components = [];

    private OvertimePolicy()
    {
    }

    public string Name { get; private set; } = string.Empty;

    public int? CompanyId { get; private set; }

    public int? JobGradeId { get; private set; }

    public EmploymentType? EmploymentType { get; private set; }

    public DateOnly EffectiveFrom { get; private set; }

    /// <summary>Last day in force; null: open ended.</summary>
    public DateOnly? EffectiveTo { get; private set; }

    public bool IsEligible { get; private set; }

    /// <summary>A basic salary above this earns no overtime pay; null: no limit.</summary>
    public decimal? MaxBasicSalary { get; private set; }

    public OvertimeBaseType BaseType { get; private set; }

    /// <summary>Null only when no rate (night included) is a multiplier.</summary>
    public OvertimeDivisorMethod? DivisorMethod { get; private set; }

    /// <summary>Days, hours a month or hours a week; null for the actual working days.</summary>
    public decimal? DivisorValue { get; private set; }

    public OvertimeHoursMethod HoursMethod { get; private set; }

    public decimal HoursPerDay { get; private set; }

    public OvertimeMinutesSource MinutesSource { get; private set; }

    public int MinMinutes { get; private set; }

    public int MaxMinutes { get; private set; }

    public int ThresholdMinutes { get; private set; }

    public OvertimeThresholdMode ThresholdMode { get; private set; }

    public OvertimeRoundingMode RoundingMode { get; private set; }

    public int RoundingMinutes { get; private set; }

    public int? DailyCapMinutes { get; private set; }

    public int? WeeklyCapMinutes { get; private set; }

    public int? MonthlyCapMinutes { get; private set; }

    public bool SplitAtMidnight { get; private set; }

    public TimeOnly? NightStart { get; private set; }

    public TimeOnly? NightEnd { get; private set; }

    public OvertimeRateType? NightRateType { get; private set; }

    public decimal? NightRateValue { get; private set; }

    public OvertimeLateApproval LateApproval { get; private set; }

    /// <summary>Minutes after the shift end before a punch shows overtime on the attendance record (never paid by itself).</summary>
    public int PunchThresholdMinutes { get; private set; }

    /// <summary>Whether the overtime request opens right after a check-out past the shift end.</summary>
    public bool PromptAfterCheckOut { get; private set; }

    /// <summary>Whether a day with overtime nobody requested keeps a "Request overtime" action.</summary>
    public bool ShowMissingRequest { get; private set; }

    /// <summary>Overtime on the punches below this is not offered as a request.</summary>
    public int PromptMinMinutes { get; private set; }

    public IReadOnlyCollection<OvertimePolicyRate> Rates => rates;

    public IReadOnlyCollection<OvertimePolicyComponent> Components => components;

    public IReadOnlyList<int> ComponentIds => [.. components.Select(component => component.SalaryComponentId).Order()];

    public OvertimeGroup Group => new(CompanyId, JobGradeId, EmploymentType);

    /// <summary>The group for everyone.</summary>
    public bool IsDefault => Group.IsEveryone;

    /// <summary>The rates of a kind of day, in tier order.</summary>
    public IReadOnlyList<OvertimePolicyRate> RatesOf(OvertimeDayType dayType) =>
        [.. rates.Where(rate => rate.DayType == dayType).OrderBy(rate => rate.FromMinutes)];

    public bool IsInForce(DateOnly date) => EffectiveFrom <= date && (EffectiveTo is null || date <= EffectiveTo);

    public OvertimePolicyStatus StatusOn(DateOnly today) =>
        today < EffectiveFrom ? OvertimePolicyStatus.Upcoming
        : EffectiveTo is { } to && to < today ? OvertimePolicyStatus.Ended
        : OvertimePolicyStatus.Current;

    public static Result<OvertimePolicy> Create(OvertimePolicyDetails details)
    {
        var policy = new OvertimePolicy();
        var result = policy.Update(details, lastUsedOn: null);
        return result.IsFailure ? Result.Failure<OvertimePolicy>(result.Error) : Result.Success(policy);
    }

    /// <summary>Applies the details, or changes nothing when a rule is violated or a payslip used the policy.</summary>
    public Result Update(OvertimePolicyDetails details, DateOnly? lastUsedOn)
    {
        var allowed = EnsureUnused(lastUsedOn);
        if (allowed.IsSuccess)
        {
            allowed = Validate(details);
        }

        if (allowed.IsFailure)
        {
            return allowed;
        }

        var normalized = details.Normalized();
        CompanyId = normalized.Group.CompanyId;
        JobGradeId = normalized.Group.JobGradeId;
        EmploymentType = normalized.Group.EmploymentType;
        EffectiveFrom = normalized.EffectiveFrom;
        EffectiveTo = normalized.EffectiveTo;
        Apply(normalized.Terms);
        return Result.Success();
    }

    /// <summary>A version used by a payslip is neither edited nor deleted.</summary>
    public static Result EnsureUnused(DateOnly? lastUsedOn) =>
        lastUsedOn is null ? Result.Success() : Result.Failure(AppError.Conflict(UsedMessage));

    /// <summary>
    /// Checks the rules of a revision without changing anything: the new version starts after this one, inside its validity
    /// and after <paramref name="lastUsedOn"/> (the last overtime date on any payslip).
    /// </summary>
    public Result ValidateRevision(DateOnly effectiveFrom, OvertimePolicyTerms terms, DateOnly? lastUsedOn)
    {
        var violations = new Violations();
        if (effectiveFrom == default)
        {
            violations.Add("effectiveFrom", "Start date is required.");
        }
        else if (effectiveFrom <= EffectiveFrom)
        {
            violations.Add("effectiveFrom", $"Must be after {Iso(EffectiveFrom)}.", $"A revision must start after {Iso(EffectiveFrom)}, the start of the version it revises.");
        }
        else if (EffectiveTo is { } to && effectiveFrom > to)
        {
            violations.Add("effectiveFrom", $"Must be on or before {Iso(to)}.", $"A revision must start on or before {Iso(to)}, the last day of the version it revises.");
        }
        else if (lastUsedOn is { } used && effectiveFrom <= used)
        {
            violations.Add("effectiveFrom", $"Must be after {Iso(used)}.", $"A payslip uses this policy up to {Iso(used)}. Choose a later date, or return that payroll period to draft first.");
        }

        CheckTerms(violations, terms.Normalized());
        return violations.ToResult();
    }

    /// <summary>
    /// Adds a version from <paramref name="effectiveFrom"/> with the same group: this one ends the day before and the new one
    /// takes over its end.
    /// </summary>
    public Result<OvertimePolicy> Revise(DateOnly effectiveFrom, OvertimePolicyTerms terms, DateOnly? lastUsedOn)
    {
        var valid = ValidateRevision(effectiveFrom, terms, lastUsedOn);
        if (valid.IsFailure)
        {
            return Result.Failure<OvertimePolicy>(valid.Error);
        }

        var created = Create(new OvertimePolicyDetails(Group, effectiveFrom, EffectiveTo, terms));
        if (created.IsSuccess)
        {
            EffectiveTo = effectiveFrom.AddDays(-1);
        }

        return created;
    }

    /// <summary>Checks the rules of ending the version on <paramref name="effectiveTo"/> without changing anything.</summary>
    public Result ValidateEnd(DateOnly? effectiveTo, DateOnly? lastUsedOn)
    {
        if (IsDefault)
        {
            return Result.Failure(AppError.Conflict(EveryoneCannotEndMessage));
        }

        var violations = new Violations();
        if (effectiveTo is not { } to)
        {
            violations.Add("effectiveTo", "End date is required.");
        }
        else if (to < EffectiveFrom)
        {
            violations.Add("effectiveTo", $"Must be on or after {Iso(EffectiveFrom)}.", "The end date cannot be before the start date.");
        }
        else if (EffectiveTo is { } current && to > current)
        {
            violations.Add("effectiveTo", $"Must be on or before {Iso(current)}.", $"The policy already ends on {Iso(current)}; its end cannot move later.");
        }
        else if (lastUsedOn is { } used && to < used)
        {
            violations.Add("effectiveTo", $"Must be on or after {Iso(used)}.", $"A payslip uses this policy up to {Iso(used)}.");
        }

        return violations.ToResult();
    }

    public Result End(DateOnly? effectiveTo, DateOnly? lastUsedOn)
    {
        var valid = ValidateEnd(effectiveTo, lastUsedOn);
        if (valid.IsSuccess)
        {
            EffectiveTo = effectiveTo;
        }

        return valid;
    }

    /// <summary>The version right after this one is deleted: this one takes over its end.</summary>
    public void TakeOverEndOf(OvertimePolicy deleted) => EffectiveTo = deleted.EffectiveTo;

    /// <summary>Checks the rules that need no other record, without changing anything. Every CHECK of the tables is mirrored.</summary>
    public static Result Validate(OvertimePolicyDetails details)
    {
        var normalized = details.Normalized();
        var violations = new Violations()
            .AddIf(normalized.EffectiveFrom == default, "effectiveFrom", "Start date is required.")
            .AddIf(
                normalized.EffectiveTo is { } to && to < normalized.EffectiveFrom,
                "effectiveTo",
                "Must be on or after the start date.",
                "The end date cannot be before the start date.");
        CheckTerms(violations, normalized.Terms);
        return violations.ToResult();
    }

    private void Apply(OvertimePolicyTerms terms)
    {
        Name = terms.Name;
        IsEligible = terms.IsEligible;
        MaxBasicSalary = terms.MaxBasicSalary;
        BaseType = terms.BaseType;
        DivisorMethod = terms.DivisorMethod;
        DivisorValue = terms.DivisorValue;
        HoursMethod = terms.HoursMethod;
        HoursPerDay = terms.HoursPerDay;
        MinutesSource = terms.MinutesSource;
        MinMinutes = terms.MinMinutes;
        MaxMinutes = terms.MaxMinutes;
        ThresholdMinutes = terms.ThresholdMinutes;
        ThresholdMode = terms.ThresholdMode;
        RoundingMode = terms.RoundingMode;
        RoundingMinutes = terms.RoundingMinutes;
        DailyCapMinutes = terms.DailyCapMinutes;
        WeeklyCapMinutes = terms.WeeklyCapMinutes;
        MonthlyCapMinutes = terms.MonthlyCapMinutes;
        SplitAtMidnight = terms.SplitAtMidnight;
        NightStart = terms.NightStart;
        NightEnd = terms.NightEnd;
        NightRateType = terms.NightRateType;
        NightRateValue = terms.NightRateValue;
        LateApproval = terms.LateApproval;
        PunchThresholdMinutes = terms.PunchThresholdMinutes;
        PromptAfterCheckOut = terms.PromptAfterCheckOut;
        ShowMissingRequest = terms.ShowMissingRequest;
        PromptMinMinutes = terms.PromptMinMinutes;

        components.RemoveAll(component => !terms.ComponentIds.Contains(component.SalaryComponentId));
        foreach (var id in terms.ComponentIds.Where(id => components.All(component => component.SalaryComponentId != id)))
        {
            components.Add(new OvertimePolicyComponent(id));
        }

        // Tiers that keep their key are changed in place, so a save never has two rows with the same unique key.
        rates.RemoveAll(rate => !terms.Rates.Any(kept => kept.DayType == rate.DayType && kept.FromMinutes == rate.FromMinutes));
        foreach (var rate in terms.Rates)
        {
            var existing = rates.Find(other => other.DayType == rate.DayType && other.FromMinutes == rate.FromMinutes);
            if (existing is null)
            {
                rates.Add(new OvertimePolicyRate(rate));
            }
            else
            {
                existing.Apply(rate);
            }
        }
    }

    private static void CheckTerms(Violations violations, OvertimePolicyTerms terms)
    {
        const int min = AttendanceRules.OvertimeMinMinutes;
        const int max = AttendanceRules.OvertimeMaxMinutes;
        violations
            .Require("name", "Policy name", terms.Name)
            .AddIf(terms.Name.Length > NameMaxLength, "name", $"Policy name must be at most {NameMaxLength} characters.")
            .AddIf(
                terms.MaxBasicSalary is { } limit && (limit <= 0 || limit > SalaryAssignment.MaxBasicSalary || !HasScale(limit, 2)),
                "maxBasicSalary",
                $"Enter an amount above 0, at most {SalaryAssignment.MaxBasicSalary:0}, with up to 2 decimal places.")
            .AddIf(
                terms.HoursPerDay <= 0 || terms.HoursPerDay > 24 || !HasScale(terms.HoursPerDay, 2),
                "hoursPerDay",
                "Enter hours above 0, at most 24, with up to 2 decimal places.")
            .AddIf(terms.MinMinutes is < min or > max, "minMinutes", $"Enter {min} to {max} minutes.")
            .AddIf(terms.MaxMinutes is < min or > max, "maxMinutes", $"Enter {min} to {max} minutes.")
            .AddIf(terms.MinMinutes > terms.MaxMinutes, "maxMinutes", "Must be at least the minimum minutes.")
            .AddIf(terms.ThresholdMinutes is < 0 or > max, "thresholdMinutes", $"Enter 0 to {max} minutes.")
            .AddIf(terms.RoundingMinutes is < 1 or > 60, "roundingMinutes", "Enter 1 to 60 minutes.")
            .AddIf(terms.DailyCapMinutes <= 0, "dailyCapMinutes", "Must be greater than 0.")
            .AddIf(terms.WeeklyCapMinutes <= 0, "weeklyCapMinutes", "Must be greater than 0.")
            .AddIf(terms.MonthlyCapMinutes <= 0, "monthlyCapMinutes", "Must be greater than 0.")
            .AddIf(terms.PunchThresholdMinutes is < 0 or > max, "punchThresholdMinutes", $"Enter 0 to {max} minutes.")
            .AddIf(terms.PromptMinMinutes is < min or > max, "promptMinMinutes", $"Enter {min} to {max} minutes.");
        CheckComponents(violations, terms);
        CheckDivisor(violations, terms);
        CheckNight(violations, terms);
        CheckRates(violations, terms.Rates);
    }

    private static void CheckComponents(Violations violations, OvertimePolicyTerms terms)
    {
        if (terms.BaseType != OvertimeBaseType.BasicPlusComponents)
        {
            return;
        }

        violations
            .AddIf(terms.ComponentIds.Count == 0, "componentIds", "Choose at least one component.")
            .AddIf(terms.ComponentIds.Count > MaxComponents, "componentIds", $"Choose at most {MaxComponents} components.")
            .AddIf(terms.ComponentIds.Distinct().Count() != terms.ComponentIds.Count, "componentIds", "Choose each component once.");
    }

    private static void CheckDivisor(Violations violations, OvertimePolicyTerms terms)
    {
        if (terms.DivisorMethod is not { } method)
        {
            violations
                .AddIf(
                    terms.NightRateType == OvertimeRateType.Multiplier || terms.Rates.Any(rate => rate.RateType == OvertimeRateType.Multiplier),
                    "divisorMethod",
                    "Choose how the hourly rate is worked out: a rate is a multiple of it.")
                .AddIf(terms.DivisorValue is not null, "divisorValue", "Leave this empty without a method.");
            return;
        }

        if (method == OvertimeDivisorMethod.ActualWorkingDays)
        {
            violations.AddIf(terms.DivisorValue is not null, "divisorValue", "Leave this empty for the actual working days.");
            return;
        }

        var (max, unit) = method switch
        {
            OvertimeDivisorMethod.FixedDays => (31, "days"),
            OvertimeDivisorMethod.FixedMonthlyHours => (744, "hours a month"),
            _ => (168, "hours a week"),
        };
        violations.AddIf(
            terms.DivisorValue is not { } value || value < 1 || value > max || !HasScale(value, 4),
            "divisorValue",
            $"Enter 1 to {max} {unit}, with up to 4 decimal places.");
    }

    private static void CheckNight(Violations violations, OvertimePolicyTerms terms)
    {
        if (terms.NightStart is null && terms.NightEnd is null && terms.NightRateType is null && terms.NightRateValue is null)
        {
            return;
        }

        violations
            .AddIf(terms.NightStart is null, "nightStart", "Night start is required with a night premium.")
            .AddIf(terms.NightEnd is null, "nightEnd", "Night end is required with a night premium.")
            .AddIf(terms.NightStart is { } start && terms.NightEnd == start, "nightEnd", "Must differ from the night start.")
            .AddIf(terms.NightRateType is null, "nightRateType", "Night rate type is required with a night premium.")
            .AddIf(terms.NightRateType == OvertimeRateType.FixedPerDay, "nightRateType", "A night premium is a multiple or an amount per hour.")
            .AddIf(
                terms.NightRateValue is not { } value || value <= 0 || !HasScale(value, 4) || value > MaxValueOf(terms.NightRateType),
                "nightRateValue",
                $"Enter a value above 0, at most {MaxValueOf(terms.NightRateType):0}, with up to 4 decimal places.");
    }

    /// <summary>Every kind of day has tiers that start at 0, follow each other without a gap or overlap and end open.</summary>
    private static void CheckRates(Violations violations, IReadOnlyList<OvertimeRateDetails> rates)
    {
        violations.AddIf(
            rates.Any(rate => rate.Value < 0 || !HasScale(rate.Value, 4) || rate.Value > MaxValueOf(rate.RateType)),
            "rates",
            $"A rate must be 0 or more, with up to 4 decimal places (a multiple at most {MaxMultiplier:0}, an amount at most {MaxAmount:0}).");

        foreach (var dayType in Enum.GetValues<OvertimeDayType>())
        {
            var tiers = rates.Where(rate => rate.DayType == dayType).OrderBy(rate => rate.FromMinutes).ToList();
            if (tiers.Count == 0)
            {
                violations.Add("rates", $"Add a rate for {OvertimeDayTypeText.ToText(dayType)}.");
                continue;
            }

            var broken = tiers[0].FromMinutes != 0
                || tiers[^1].ToMinutes is not null
                || tiers.Any(tier => tier.FromMinutes > MaxTierMinutes || tier.ToMinutes > MaxTierMinutes || tier.ToMinutes <= tier.FromMinutes)
                || Enumerable.Range(1, tiers.Count - 1).Any(index => tiers[index - 1].ToMinutes != tiers[index].FromMinutes);
            violations.AddIf(
                broken,
                "rates",
                $"The tiers of {OvertimeDayTypeText.ToText(dayType)} must start at 0 minutes, follow each other without a gap (up to {MaxTierMinutes} minutes) and end open.");
        }
    }

    private static decimal MaxValueOf(OvertimeRateType? type) => type is OvertimeRateType.Multiplier or null ? MaxMultiplier : MaxAmount;

    private static bool HasScale(decimal value, int decimals) => decimal.Round(value, decimals) == value;

    private static string Iso(DateOnly date) => date.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
}
