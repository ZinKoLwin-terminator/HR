using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Payroll.OvertimePolicies;

/// <summary>One rate of an overtime policy, in requests and responses.</summary>
public sealed record OvertimeRateDto(string DayType, int FromMinutes, int? ToMinutes, string RateType, decimal Value);

/// <summary>
/// One version of the overtime rules of a group (see docs/modules/overtime-policy.md). SAMPLE rules, not statutory ones.
/// </summary>
/// <param name="IsDefault">The group for everyone: no company, job grade or employment type.</param>
/// <param name="IsUsed">A payslip used it: it can be revised or ended, not edited or deleted.</param>
/// <param name="LastUsedOn">The last overtime date on any payslip; null when unused.</param>
/// <param name="Status">Upcoming, Current or Ended, by today.</param>
public sealed record OvertimePolicyDto(
    int Id,
    string Name,
    int? CompanyId,
    int? JobGradeId,
    string? EmploymentType,
    DateOnly EffectiveFrom,
    DateOnly? EffectiveTo,
    bool IsEligible,
    decimal? MaxBasicSalary,
    string BaseType,
    IReadOnlyList<int> ComponentIds,
    string? DivisorMethod,
    decimal? DivisorValue,
    string HoursMethod,
    decimal HoursPerDay,
    string MinutesSource,
    int MinMinutes,
    int MaxMinutes,
    int ThresholdMinutes,
    string ThresholdMode,
    string RoundingMode,
    int RoundingMinutes,
    int? DailyCapMinutes,
    int? WeeklyCapMinutes,
    int? MonthlyCapMinutes,
    bool SplitAtMidnight,
    TimeOnly? NightStart,
    TimeOnly? NightEnd,
    string? NightRateType,
    decimal? NightRateValue,
    string LateApproval,
    int PunchThresholdMinutes,
    bool PromptAfterCheckOut,
    bool ShowMissingRequest,
    int PromptMinMinutes,
    IReadOnlyList<OvertimeRateDto> Rates,
    bool IsDefault,
    bool IsUsed,
    DateOnly? LastUsedOn,
    string Status,
    byte[] RowVersion) : IIdentified;

/// <summary>The rules a create, update and revise body carries. A property left out keeps the default of the table.</summary>
public abstract record OvertimePolicyTermsRequest
{
    public string? Name { get; init; }

    public bool IsEligible { get; init; } = true;

    public decimal? MaxBasicSalary { get; init; }

    public string? BaseType { get; init; } = "Basic";

    public IReadOnlyList<int>? ComponentIds { get; init; } = [];

    public string? DivisorMethod { get; init; }

    public decimal? DivisorValue { get; init; }

    public string? HoursMethod { get; init; } = "Fixed";

    public decimal HoursPerDay { get; init; } = 8;

    public string? MinutesSource { get; init; } = "Approved";

    public int MinMinutes { get; init; } = AttendanceRules.OvertimeMinMinutes;

    public int MaxMinutes { get; init; } = AttendanceRules.OvertimeMaxMinutes;

    public int ThresholdMinutes { get; init; }

    public string? ThresholdMode { get; init; } = "CountAll";

    public string? RoundingMode { get; init; } = "None";

    public int RoundingMinutes { get; init; } = 1;

    public int? DailyCapMinutes { get; init; }

    public int? WeeklyCapMinutes { get; init; }

    public int? MonthlyCapMinutes { get; init; }

    public bool SplitAtMidnight { get; init; }

    public TimeOnly? NightStart { get; init; }

    public TimeOnly? NightEnd { get; init; }

    public string? NightRateType { get; init; }

    public decimal? NightRateValue { get; init; }

    public string? LateApproval { get; init; } = "Exclude";

    public int PunchThresholdMinutes { get; init; } = AttendanceRules.OvertimeThresholdMinutes;

    public bool PromptAfterCheckOut { get; init; } = true;

    public bool ShowMissingRequest { get; init; } = true;

    public int PromptMinMinutes { get; init; } = AttendanceRules.OvertimeMinMinutes;

    public IReadOnlyList<OvertimeRateDto>? Rates { get; init; } = [];

    /// <summary>The normalized rules. Call only after the request validator passed.</summary>
    internal OvertimePolicyTerms ToTerms() => new OvertimePolicyTerms(
        Name ?? string.Empty,
        IsEligible,
        MaxBasicSalary,
        OvertimeBaseTypeText.Parse(BaseType),
        ComponentIds ?? [],
        string.IsNullOrEmpty(DivisorMethod) ? null : OvertimeDivisorMethodText.Parse(DivisorMethod),
        DivisorValue,
        OvertimeHoursMethodText.Parse(HoursMethod),
        HoursPerDay,
        OvertimeMinutesSourceText.Parse(MinutesSource),
        MinMinutes,
        MaxMinutes,
        ThresholdMinutes,
        OvertimeThresholdModeText.Parse(ThresholdMode),
        OvertimeRoundingModeText.Parse(RoundingMode),
        RoundingMinutes,
        DailyCapMinutes,
        WeeklyCapMinutes,
        MonthlyCapMinutes,
        SplitAtMidnight,
        NightStart,
        NightEnd,
        string.IsNullOrEmpty(NightRateType) ? null : OvertimeRateTypeText.Parse(NightRateType),
        NightRateValue,
        OvertimeLateApprovalText.Parse(LateApproval),
        PunchThresholdMinutes,
        PromptAfterCheckOut,
        ShowMissingRequest,
        PromptMinMinutes,
        [.. (Rates ?? []).Select(rate => new OvertimeRateDetails(
            OvertimeDayTypeText.Parse(rate.DayType),
            rate.FromMinutes,
            rate.ToMinutes,
            OvertimeRateTypeText.Parse(rate.RateType),
            rate.Value))]).Normalized();
}

/// <summary>The rules plus the group and the dates: what a create and an update body carry.</summary>
public abstract record OvertimePolicyFieldsRequest : OvertimePolicyTermsRequest
{
    public int? CompanyId { get; init; }

    public int? JobGradeId { get; init; }

    /// <summary>Full-time, Part-time, Contract or Intern; null or blank for every employment type.</summary>
    public string? EmploymentType { get; init; }

    public DateOnly EffectiveFrom { get; init; }

    public DateOnly? EffectiveTo { get; init; }

    /// <summary>The normalized details. Call only after the request validator passed.</summary>
    internal OvertimePolicyDetails ToDetails() => new(
        new OvertimeGroup(
            CompanyId,
            JobGradeId,
            string.IsNullOrWhiteSpace(EmploymentType) ? null : EmploymentTypeText.Parse(EmploymentType.Trim())),
        EffectiveFrom,
        EffectiveTo,
        ToTerms());
}

/// <summary>POST body.</summary>
public sealed record OvertimePolicyCreateRequest : OvertimePolicyFieldsRequest;

/// <summary>PUT body: only a version no payslip used can be changed. Requires the row version.</summary>
public sealed record OvertimePolicyUpdateRequest : OvertimePolicyFieldsRequest, IVersionedRequest
{
    public string? RowVersion { get; init; }
}

/// <summary>Body of revise: every rule and the start of the new version; the group and the end come from the revised one.</summary>
public sealed record OvertimePolicyReviseRequest : OvertimePolicyTermsRequest
{
    public DateOnly EffectiveFrom { get; init; }

    public string? RowVersion { get; init; }
}

/// <summary>Adds a version of the group from a later date; the revised version ends the day before.</summary>
public sealed record ReviseOvertimePolicyCommand(int Id, OvertimePolicyReviseRequest? Request) : IEntityCommand
{
    public string? RowVersion => Request?.RowVersion;
}

/// <summary>Ends a version of a group that is not the group for everyone.</summary>
public sealed record EndOvertimePolicyCommand(int Id, string? RowVersion, DateOnly? EffectiveTo) : IEntityCommand;

/// <summary>Filters of the list. <c>Status</c> is Upcoming, Current or Ended.</summary>
public sealed record OvertimePolicyFilter(
    string? Status = null,
    int? CompanyId = null,
    int? JobGradeId = null,
    string? EmploymentType = null);

/// <summary>POST preview body: the policy as it would be created and one entry to work out. Nothing is saved.</summary>
public sealed record OvertimePreviewRequest
{
    public OvertimePolicyCreateRequest? Policy { get; init; }

    public decimal BasicSalary { get; init; }

    public int WorkingDays { get; init; }

    public string? DayType { get; init; }

    public TimeOnly StartTime { get; init; }

    public TimeOnly EndTime { get; init; }

    public decimal? ShiftHours { get; init; }
}

/// <summary>What the previewed entry would pay. <c>HourlyRate</c> is rounded to 4 decimals; null when the policy has none.</summary>
public sealed record OvertimePreviewDto(
    bool IsEligible,
    int ApprovedMinutes,
    int PayableMinutes,
    decimal? HourlyRate,
    IReadOnlyList<Payslips.PayLineDto> Lines,
    decimal Total,
    string? Note);
