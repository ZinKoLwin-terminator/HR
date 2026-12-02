using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>Off: nothing is worked out. Preview: generating shows the fines without keeping them. On: generating makes pending fines.</summary>
public enum LateFineMode
{
    Off,
    Preview,
    On,
}

/// <summary>
/// Fixed: an amount per late day. PerMinute: an amount per late minute. PercentOfDailyRate: a percentage of one day's basic
/// pay. ProRata: basic pay for exactly the minutes missed (it has no value).
/// </summary>
public enum LateFineMethod
{
    Fixed,
    PerMinute,
    PercentOfDailyRate,
    ProRata,
}

public static class LateFineModeText
{
    public static readonly TextMap<LateFineMode> Map = new(new Dictionary<LateFineMode, string>
    {
        [LateFineMode.Off] = "Off",
        [LateFineMode.Preview] = "Preview",
        [LateFineMode.On] = "On",
    });

    public static string ToText(LateFineMode value) => Map.ToText(value);

    public static bool TryParse(string? text, out LateFineMode value) => Map.TryParse(text, out value);
}

public static class LateFineMethodText
{
    public static readonly TextMap<LateFineMethod> Map = new(new Dictionary<LateFineMethod, string>
    {
        [LateFineMethod.Fixed] = "Fixed",
        [LateFineMethod.PerMinute] = "PerMinute",
        [LateFineMethod.PercentOfDailyRate] = "PercentOfDailyRate",
        [LateFineMethod.ProRata] = "ProRata",
    });

    public static string ToText(LateFineMethod value) => Map.ToText(value);

    public static bool TryParse(string? text, out LateFineMethod value) => Map.TryParse(text, out value);
}
