using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll.Overtime;

/// <summary>The kind of day overtime is worked on.</summary>
public enum OvertimeDayType
{
    Normal,
    RestDay,
    PublicHoliday,
    CompanyHoliday,
}

/// <summary>How a rate pays: a multiple of the hourly rate, an amount per hour (pro rata by the minute) or an amount per entry, kind of day and tier.</summary>
public enum OvertimeRateType
{
    Multiplier,
    FixedPerHour,
    FixedPerDay,
}

/// <summary>The pay the hourly rate is worked out from.</summary>
public enum OvertimeBaseType
{
    Basic,
    BasicPlusComponents,
}

/// <summary>How the base becomes an hourly rate.</summary>
public enum OvertimeDivisorMethod
{
    ActualWorkingDays,
    FixedDays,
    FixedMonthlyHours,
    AnnualWeekly,
}

/// <summary>Where the hours of a working day come from.</summary>
public enum OvertimeHoursMethod
{
    Fixed,
    FromShift,
}

/// <summary>Whether the approved minutes count as they are, or only those inside the punches.</summary>
public enum OvertimeMinutesSource
{
    Approved,
    LowerOfApprovedAndActual,
}

/// <summary>Once above the threshold: everything counts, or only what is above it.</summary>
public enum OvertimeThresholdMode
{
    CountAll,
    ExcessOnly,
}

/// <summary>How the minutes of an entry are rounded.</summary>
public enum OvertimeRoundingMode
{
    None,
    Down,
    Nearest,
    Up,
}

/// <summary>What happens to overtime approved after its month was processed.</summary>
public enum OvertimeLateApproval
{
    Exclude,
    NextPeriod,
}

/// <summary>What a row of the overtime details of a payslip is (pay.PayslipOvertime.Kind).</summary>
public enum OvertimeRowKind
{
    Overtime,
    NightPremium,
    None,
}

/// <summary>Where a policy version stands today.</summary>
public enum OvertimePolicyStatus
{
    Upcoming,
    Current,
    Ended,
}

public static class OvertimeDayTypeText
{
    public static readonly TextMap<OvertimeDayType> Map = new(new Dictionary<OvertimeDayType, string>
    {
        [OvertimeDayType.Normal] = "Normal",
        [OvertimeDayType.RestDay] = "RestDay",
        [OvertimeDayType.PublicHoliday] = "PublicHoliday",
        [OvertimeDayType.CompanyHoliday] = "CompanyHoliday",
    });

    public static string ToText(OvertimeDayType value) => Map.ToText(value);

    public static OvertimeDayType Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeDayType value) => Map.TryParse(text, out value);
}

public static class OvertimeRateTypeText
{
    public static readonly TextMap<OvertimeRateType> Map = new(new Dictionary<OvertimeRateType, string>
    {
        [OvertimeRateType.Multiplier] = "Multiplier",
        [OvertimeRateType.FixedPerHour] = "FixedPerHour",
        [OvertimeRateType.FixedPerDay] = "FixedPerDay",
    });

    public static string ToText(OvertimeRateType value) => Map.ToText(value);

    public static OvertimeRateType Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeRateType value) => Map.TryParse(text, out value);
}

public static class OvertimeBaseTypeText
{
    public static readonly TextMap<OvertimeBaseType> Map = new(new Dictionary<OvertimeBaseType, string>
    {
        [OvertimeBaseType.Basic] = "Basic",
        [OvertimeBaseType.BasicPlusComponents] = "BasicPlusComponents",
    });

    public static string ToText(OvertimeBaseType value) => Map.ToText(value);

    public static OvertimeBaseType Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeBaseType value) => Map.TryParse(text, out value);
}

public static class OvertimeDivisorMethodText
{
    public static readonly TextMap<OvertimeDivisorMethod> Map = new(new Dictionary<OvertimeDivisorMethod, string>
    {
        [OvertimeDivisorMethod.ActualWorkingDays] = "ActualWorkingDays",
        [OvertimeDivisorMethod.FixedDays] = "FixedDays",
        [OvertimeDivisorMethod.FixedMonthlyHours] = "FixedMonthlyHours",
        [OvertimeDivisorMethod.AnnualWeekly] = "AnnualWeekly",
    });

    public static string ToText(OvertimeDivisorMethod value) => Map.ToText(value);

    public static OvertimeDivisorMethod Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeDivisorMethod value) => Map.TryParse(text, out value);
}

public static class OvertimeHoursMethodText
{
    public static readonly TextMap<OvertimeHoursMethod> Map = new(new Dictionary<OvertimeHoursMethod, string>
    {
        [OvertimeHoursMethod.Fixed] = "Fixed",
        [OvertimeHoursMethod.FromShift] = "FromShift",
    });

    public static string ToText(OvertimeHoursMethod value) => Map.ToText(value);

    public static OvertimeHoursMethod Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeHoursMethod value) => Map.TryParse(text, out value);
}

public static class OvertimeMinutesSourceText
{
    public static readonly TextMap<OvertimeMinutesSource> Map = new(new Dictionary<OvertimeMinutesSource, string>
    {
        [OvertimeMinutesSource.Approved] = "Approved",
        [OvertimeMinutesSource.LowerOfApprovedAndActual] = "LowerOfApprovedAndActual",
    });

    public static string ToText(OvertimeMinutesSource value) => Map.ToText(value);

    public static OvertimeMinutesSource Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeMinutesSource value) => Map.TryParse(text, out value);
}

public static class OvertimeThresholdModeText
{
    public static readonly TextMap<OvertimeThresholdMode> Map = new(new Dictionary<OvertimeThresholdMode, string>
    {
        [OvertimeThresholdMode.CountAll] = "CountAll",
        [OvertimeThresholdMode.ExcessOnly] = "ExcessOnly",
    });

    public static string ToText(OvertimeThresholdMode value) => Map.ToText(value);

    public static OvertimeThresholdMode Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeThresholdMode value) => Map.TryParse(text, out value);
}

public static class OvertimeRoundingModeText
{
    public static readonly TextMap<OvertimeRoundingMode> Map = new(new Dictionary<OvertimeRoundingMode, string>
    {
        [OvertimeRoundingMode.None] = "None",
        [OvertimeRoundingMode.Down] = "Down",
        [OvertimeRoundingMode.Nearest] = "Nearest",
        [OvertimeRoundingMode.Up] = "Up",
    });

    public static string ToText(OvertimeRoundingMode value) => Map.ToText(value);

    public static OvertimeRoundingMode Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeRoundingMode value) => Map.TryParse(text, out value);
}

public static class OvertimeLateApprovalText
{
    public static readonly TextMap<OvertimeLateApproval> Map = new(new Dictionary<OvertimeLateApproval, string>
    {
        [OvertimeLateApproval.Exclude] = "Exclude",
        [OvertimeLateApproval.NextPeriod] = "NextPeriod",
    });

    public static string ToText(OvertimeLateApproval value) => Map.ToText(value);

    public static OvertimeLateApproval Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeLateApproval value) => Map.TryParse(text, out value);
}

public static class OvertimeRowKindText
{
    public static readonly TextMap<OvertimeRowKind> Map = new(new Dictionary<OvertimeRowKind, string>
    {
        [OvertimeRowKind.Overtime] = "Overtime",
        [OvertimeRowKind.NightPremium] = "NightPremium",
        [OvertimeRowKind.None] = "None",
    });

    public static string ToText(OvertimeRowKind value) => Map.ToText(value);

    public static OvertimeRowKind Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimeRowKind value) => Map.TryParse(text, out value);
}

public static class OvertimePolicyStatusText
{
    public static readonly TextMap<OvertimePolicyStatus> Map = new(new Dictionary<OvertimePolicyStatus, string>
    {
        [OvertimePolicyStatus.Upcoming] = "Upcoming",
        [OvertimePolicyStatus.Current] = "Current",
        [OvertimePolicyStatus.Ended] = "Ended",
    });

    public static string ToText(OvertimePolicyStatus value) => Map.ToText(value);

    public static OvertimePolicyStatus Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out OvertimePolicyStatus value) => Map.TryParse(text, out value);
}
