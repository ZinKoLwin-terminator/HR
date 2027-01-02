using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Application.Leave.SandwichRules;

/// <summary>The dates of a request that is still being filled in, checked before anything is worked out for them.</summary>
internal static class LeavePreviewRange
{
    /// <summary>The longest range worked out; no leave type allows nearly as much.</summary>
    private const int MaxDays = 366;

    public static Result Check(DateOnly? start, DateOnly? end) => new Violations()
        .AddIf(start is null, "startDate", "Choose the first day.")
        .AddIf(end is null, "endDate", "Choose the last day.")
        .AddIf(end < start, "endDate", "Must be on or after the start date.")
        .AddIf(
            start is { } first && end is { } last && last.DayNumber - first.DayNumber >= MaxDays,
            "endDate",
            $"At most {MaxDays} days at a time.")
        .ToResult();
}
