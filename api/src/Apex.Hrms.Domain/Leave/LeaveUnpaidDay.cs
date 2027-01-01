using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Leave;

/// <summary>What happens to a day of leave the sandwich rule found.</summary>
public enum LeaveUnpaidOutcome
{
    /// <summary>Payroll deducts it.</summary>
    Unpaid,

    /// <summary>An approver kept it paid, with a reason.</summary>
    Waived,

    /// <summary>It stays paid because the payroll of its month was finished when the rule found it.</summary>
    MonthClosed,
}

public static class LeaveUnpaidOutcomeText
{
    public static readonly TextMap<LeaveUnpaidOutcome> Map = new(new Dictionary<LeaveUnpaidOutcome, string>
    {
        [LeaveUnpaidOutcome.Unpaid] = "Unpaid",
        [LeaveUnpaidOutcome.Waived] = "Waived",
        [LeaveUnpaidOutcome.MonthClosed] = "MonthClosed",
    });

    public static string ToText(LeaveUnpaidOutcome value) => Map.ToText(value);
}

/// <summary>A day of approved leave found by <see cref="SandwichLeave"/> (lve.LeaveUnpaidDay), and what became of it.</summary>
public sealed class LeaveUnpaidDay : AuditedEntity
{
    public const int ReasonMaxLength = 250;

    private LeaveUnpaidDay()
    {
    }

    public int LeaveApplicationId { get; private set; }

    public DateOnly Date { get; private set; }

    public LeaveUnpaidOutcome Outcome { get; private set; }

    /// <summary>Why the day was waived; null for the other outcomes.</summary>
    public string? Reason { get; private set; }

    /// <summary>The employee who waived it; null when the built-in administrator did.</summary>
    public int? WaivedByEmployeeId { get; private set; }

    public int? WaivedByUserId { get; private set; }

    /// <summary>The display name of whoever waived it, as it was at that time.</summary>
    public string? WaivedByName { get; private set; }

    public DateOnly? WaivedOn { get; private set; }

    /// <param name="found">The day the rule found, of a saved application.</param>
    /// <param name="monthClosed">The payroll of its month is finished, so the day stays paid.</param>
    public static LeaveUnpaidDay Create(SandwichDay found, bool monthClosed) => new()
    {
        LeaveApplicationId = found.ApplicationId,
        Date = found.Date,
        Outcome = monthClosed ? LeaveUnpaidOutcome.MonthClosed : LeaveUnpaidOutcome.Unpaid,
    };

    /// <summary>MonthClosed to Unpaid: the payroll of the month went back to draft.</summary>
    internal void Reopen() => Outcome = LeaveUnpaidOutcome.Unpaid;

    /// <summary>
    /// Unpaid to Waived: the day is paid after all. It needs a reason, and nobody waives a day of their own leave
    /// (<paramref name="applicantEmployeeId"/>). Whether the payroll of the month is finished is the caller's rule.
    /// </summary>
    public Result Waive(LeaveActor actor, int applicantEmployeeId, string? reason, DateOnly today)
    {
        if (Outcome != LeaveUnpaidOutcome.Unpaid)
        {
            return Result.Failure(AppError.Conflict("Only an unpaid day can be waived; this one is already paid."));
        }

        if (actor.EmployeeId == applicantEmployeeId)
        {
            return Result.Failure(AppError.Conflict("You cannot waive an unpaid day of your own leave."));
        }

        var cleaned = TextNormalization.CleanOptional(reason);
        var valid = new Violations()
            .AddIf(cleaned is null, "reason", "A reason is required.", "Give a reason for keeping the day paid.")
            .AddIf(cleaned?.Length > ReasonMaxLength, "reason", $"Must be at most {ReasonMaxLength} characters.")
            .ToResult();
        if (valid.IsFailure)
        {
            return valid;
        }

        Outcome = LeaveUnpaidOutcome.Waived;
        Reason = cleaned;
        WaivedByEmployeeId = actor.EmployeeId;
        WaivedByUserId = actor.UserId;
        WaivedByName = actor.Name;
        WaivedOn = today;
        return Result.Success();
    }
}
