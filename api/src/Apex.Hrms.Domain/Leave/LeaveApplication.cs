using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Leave;

/// <summary>
/// The fields of a leave application the requester controls. The number of days is not one of them: it is worked out
/// from the dates (see <see cref="LeaveApplication.DaysFor"/>). A draft may leave out the dates (both together) and the
/// reason; submitting needs them (see <see cref="LeaveApplication.EnsureComplete"/>).
/// </summary>
public sealed record LeaveApplicationDetails(
    int EmployeeId,
    int LeaveTypeId,
    DateOnly? StartDate,
    DateOnly? EndDate,
    bool HalfDay,
    string? Reason,
    string? DocumentName,
    HalfDayPeriod? HalfDayPeriod = null)
{
    /// <summary>Both dates are given.</summary>
    public bool HasDates => StartDate is not null && EndDate is not null;

    /// <summary>
    /// Trims text, turns a blank reason or document name into null and drops the half-day period of a full day.
    /// Idempotent.
    /// </summary>
    public LeaveApplicationDetails Normalized() => this with
    {
        Reason = TextNormalization.CleanOptional(Reason),
        DocumentName = TextNormalization.CleanOptional(DocumentName),
        HalfDayPeriod = HalfDay ? HalfDayPeriod : null,
    };
}

/// <summary>Who acts on an application: the signed-in account, the employee linked to it (null for the built-in administrator) and the name to keep.</summary>
public sealed record LeaveActor(int? UserId, int? EmployeeId, string Name);

public enum LeaveDecision
{
    Approve,
    Reject,
}

/// <summary>
/// A request for leave (lve.LeaveApplication). It moves through Draft, Submitted and then Approved, Rejected or
/// Cancelled; every move is a method here that refuses what the transition table does not allow:
/// <list type="bullet">
/// <item>Draft to Submitted (<see cref="Submit"/>)</item>
/// <item>Submitted to Approved or Rejected (<see cref="Decide"/>); nobody decides their own request</item>
/// <item>Submitted, or Approved leave that has not started, to Cancelled (<see cref="Cancel"/>)</item>
/// </list>
/// Rules that need other records (overlap, balance, eligibility) live in the Application layer.
/// </summary>
public sealed class LeaveApplication : AuditedEntity
{
    public const decimal HalfDayDays = 0.5m;

    private readonly List<LeaveUnpaidDay> unpaidDays = [];

    private LeaveApplication()
    {
    }

    public string ApplicationNo { get; private set; } = string.Empty;

    public int EmployeeId { get; private set; }

    public int LeaveTypeId { get; private set; }

    /// <summary>The first day of leave. Only a draft may have none (then <see cref="EndDate"/> is none too).</summary>
    public DateOnly? StartDate { get; private set; }

    /// <summary>The last day of leave. Set exactly when <see cref="StartDate"/> is.</summary>
    public DateOnly? EndDate { get; private set; }

    /// <summary>Working days requested; 0.5 for a half day; 0 for a draft without dates.</summary>
    public decimal Days { get; private set; }

    public bool HalfDay { get; private set; }

    /// <summary>Which half of the day a half day is; null for a full day or a half day recorded without one.</summary>
    public HalfDayPeriod? HalfDayPeriod { get; private set; }

    /// <summary>Why the leave is needed. Only a draft may have none.</summary>
    public string? Reason { get; private set; }

    /// <summary>The name of the supporting document. Only the name is kept; no file is stored yet.</summary>
    public string? DocumentName { get; private set; }

    public LeaveStatus Status { get; private set; }

    /// <summary>The day the application was created, and again the day it was submitted.</summary>
    public DateOnly AppliedOn { get; private set; }

    /// <summary>The employee who approved or rejected; null when the built-in administrator decided.</summary>
    public int? ApproverEmployeeId { get; private set; }

    public int? ActionedByUserId { get; private set; }

    /// <summary>The display name of whoever approved, rejected or cancelled, as it was at that time.</summary>
    public string? ActionedByName { get; private set; }

    public DateOnly? ActionedOn { get; private set; }

    public string? ApproverRemarks { get; private set; }

    /// <summary>The days the sandwich rule found (see <see cref="SandwichLeave"/>), the waived ones included.</summary>
    public IReadOnlyList<LeaveUnpaidDay> UnpaidDays => unpaidDays;

    /// <summary>The days that use the balance: an unpaid day costs pay, so it does not cost a day of leave too.</summary>
    public decimal BalanceDays => Days - unpaidDays.Count(day => day.Outcome == LeaveUnpaidOutcome.Unpaid);

    /// <summary>Open leave that still blocks other requests and counts against the balance: Submitted or Approved.</summary>
    public bool IsCommitted => Status is LeaveStatus.Submitted or LeaveStatus.Approved;

    /// <summary>
    /// The days a request is for: none without dates, 0.5 for a half day, otherwise the working days between the dates.
    /// </summary>
    public static decimal DaysFor(LeaveApplicationDetails details, int workingDays) =>
        !details.HasDates ? 0 : details.HalfDay ? HalfDayDays : workingDays;

    /// <summary>
    /// Checks the rules of a draft that need no other record, without changing anything. The dates come together; the
    /// reason may wait until the application is submitted.
    /// </summary>
    public static Result Validate(LeaveApplicationDetails details)
    {
        var normalized = details.Normalized();
        return new Violations()
            .AddIf(
                normalized.StartDate is null && normalized.EndDate is not null,
                "startDate",
                "Choose the first day too.",
                "Choose both the first and the last day, or neither.")
            .AddIf(
                normalized.StartDate is not null && normalized.EndDate is null,
                "endDate",
                "Choose the last day too.",
                "Choose both the first and the last day, or neither.")
            .AddIf(
                normalized.EndDate < normalized.StartDate,
                "endDate",
                "Must be on or after the start date.",
                "End date must be on or after the start date.")
            .AddIf(
                normalized.HalfDay && (!normalized.HasDates || normalized.StartDate != normalized.EndDate),
                "endDate",
                "A half day covers a single date.",
                "A half day must start and end on the same date.")
            .ToResult();
    }

    /// <summary>
    /// What a draft needs before it can be submitted: its dates, a working day among them and a reason. The status rule is
    /// <see cref="EnsureCanSubmit"/>; the balance, overlap and document rules are the caller's.
    /// </summary>
    public Result EnsureComplete()
    {
        if (StartDate is null || EndDate is null)
        {
            return Result.Failure(AppError.Validation(
                "Choose the dates before submitting.", "startDate", "Choose the first and last day."));
        }

        if (Days <= 0)
        {
            return Result.Failure(AppError.Validation(
                "The selected dates contain no working days.", "endDate", "Choose dates that include a working day."));
        }

        return new Violations()
            .Require("reason", "Reason", Reason)
            .ToResult();
    }

    /// <summary>Starts a new application as a Draft. <paramref name="days"/> comes from <see cref="DaysFor"/>.</summary>
    public static Result<LeaveApplication> Create(
        LeaveApplicationDetails details,
        decimal days,
        string applicationNo,
        DateOnly today)
    {
        var application = new LeaveApplication();
        var applied = application.Apply(details, days);
        if (applied.IsFailure)
        {
            return Result.Failure<LeaveApplication>(applied.Error);
        }

        application.ApplicationNo = applicationNo;
        application.Status = LeaveStatus.Draft;
        application.AppliedOn = today;
        return Result.Success(application);
    }

    /// <summary>Changes a draft. Anything that has been submitted is changed by cancelling it, not by editing it.</summary>
    public Result Update(LeaveApplicationDetails details, decimal days)
    {
        var allowed = EnsureCanUpdate();
        return allowed.IsFailure ? allowed : Apply(details, days);
    }

    /// <summary>The status rule of changing: only a draft.</summary>
    public Result EnsureCanUpdate() =>
        Status != LeaveStatus.Draft
            ? Result.Failure(AppError.Conflict("Only draft applications can be changed. Cancel a submitted one instead."))
            : Result.Success();

    /// <summary>Only a draft application can be deleted.</summary>
    public Result EnsureCanDelete() =>
        Status != LeaveStatus.Draft
            ? Result.Failure(AppError.Conflict("Only draft applications can be deleted. Cancel a submitted one instead."))
            : Result.Success();

    /// <summary>The status rule of submitting. The balance, overlap and document rules are the caller's (they need other records).</summary>
    public Result EnsureCanSubmit() =>
        Status != LeaveStatus.Draft
            ? Result.Failure(AppError.Conflict($"Only a draft can be submitted (this one is {LeaveStatusText.ToText(Status)})."))
            : Result.Success();

    /// <summary>Draft to Submitted. The application date becomes the day it was submitted.</summary>
    public Result Submit(DateOnly today)
    {
        var allowed = EnsureCanSubmit();
        if (allowed.IsFailure)
        {
            return allowed;
        }

        var complete = EnsureComplete();
        if (complete.IsFailure)
        {
            return complete;
        }

        Status = LeaveStatus.Submitted;
        AppliedOn = today;
        return Result.Success();
    }

    /// <summary>
    /// Submitted to Approved or Rejected. A person never decides their own request; the built-in administrator is linked
    /// to no employee, so the rule cannot apply to it (the database also refuses an approver equal to the employee).
    /// Rejecting needs a reason; approving does not, and an approval without remarks keeps none (no "Approved." filler).
    /// </summary>
    public Result Decide(LeaveDecision decision, LeaveActor actor, string? remarks, DateOnly today)
    {
        if (Status != LeaveStatus.Submitted)
        {
            return Result.Failure(AppError.Conflict(
                $"Only submitted applications can be decided (this one is {LeaveStatusText.ToText(Status)})."));
        }

        if (actor.EmployeeId is { } employeeId && employeeId == EmployeeId)
        {
            return Result.Failure(AppError.Conflict("You cannot decide your own leave request."));
        }

        var cleaned = TextNormalization.CleanOptional(remarks);
        if (decision == LeaveDecision.Reject && cleaned is null)
        {
            return Result.Failure(AppError.Validation(
                "Give a reason for rejecting the request.",
                "remarks",
                "A reason is required."));
        }

        Status = decision == LeaveDecision.Approve ? LeaveStatus.Approved : LeaveStatus.Rejected;
        ApproverEmployeeId = actor.EmployeeId;
        RecordAction(actor, today, cleaned);
        return Result.Success();
    }

    /// <summary>Submitted leave, or approved leave that has not started, to Cancelled. Remarks are optional and kept as given.</summary>
    public Result Cancel(LeaveActor actor, string? remarks, DateOnly today)
    {
        if (Status is not (LeaveStatus.Submitted or LeaveStatus.Approved))
        {
            return Result.Failure(AppError.Conflict(
                $"Only submitted or approved leave can be cancelled (this one is {LeaveStatusText.ToText(Status)})."));
        }

        if (Status == LeaveStatus.Approved && StartDate is { } start && start <= today)
        {
            return Result.Failure(AppError.Conflict("Leave that has already started cannot be cancelled."));
        }

        Status = LeaveStatus.Cancelled;
        RecordAction(actor, today, TextNormalization.CleanOptional(remarks));
        return Result.Success();
    }

    /// <summary>
    /// Replaces the unpaid days with the ones the sandwich rule finds now. A waived day that is still found stays waived. Days of a
    /// month whose payroll is finished (<paramref name="isClosed"/>) keep what they are, and a new one there stays paid.
    /// </summary>
    /// <returns>Whether anything changed.</returns>
    public bool SetUnpaidDays(IReadOnlyCollection<DateOnly> found, Func<DateOnly, bool> isClosed)
    {
        var changed = unpaidDays.RemoveAll(day => !found.Contains(day.Date) && !isClosed(day.Date)) > 0;
        foreach (var day in unpaidDays.Where(day => day.Outcome == LeaveUnpaidOutcome.MonthClosed && !isClosed(day.Date)))
        {
            day.Reopen();
            changed = true;
        }

        foreach (var date in found.Where(date => unpaidDays.TrueForAll(day => day.Date != date)))
        {
            unpaidDays.Add(LeaveUnpaidDay.Create(new SandwichDay(Id, date), isClosed(date)));
            changed = true;
        }

        return changed;
    }

    /// <summary>
    /// Keeps unpaid days paid after all: the given <paramref name="dates"/>, or every unpaid day without any. All of them or none.
    /// Nobody does it for their own leave, and not for a month whose payroll is finished (<paramref name="isClosed"/>). The days use
    /// the balance again, so <paramref name="available"/> must hold them (null: the type has no balance to check).
    /// </summary>
    public Result WaiveUnpaidDays(
        LeaveActor actor,
        IReadOnlyCollection<DateOnly>? dates,
        string? reason,
        DateOnly today,
        decimal? available,
        Func<DateOnly, bool> isClosed)
    {
        if (Status != LeaveStatus.Approved)
        {
            return Result.Failure(AppError.Conflict(
                $"Only approved leave has unpaid days to waive (this one is {LeaveStatusText.ToText(Status)})."));
        }

        var unpaid = unpaidDays.Where(day => day.Outcome == LeaveUnpaidOutcome.Unpaid).ToList();
        var chosen = dates is null ? unpaid : unpaid.Where(day => dates.Contains(day.Date)).ToList();
        if (chosen.Count == 0 || (dates is not null && chosen.Count != dates.Distinct().Count()))
        {
            return Result.Failure(AppError.Validation(
                "Choose unpaid days of this leave.", "dates", "Choose unpaid days of this leave."));
        }

        if (chosen.Exists(day => isClosed(day.Date)))
        {
            return Result.Failure(AppError.Conflict("The payroll of that month is finished, so its unpaid days can no longer be waived."));
        }

        if (chosen.Count > available)
        {
            return Result.Failure(AppError.Conflict(string.Create(
                System.Globalization.CultureInfo.InvariantCulture,
                $"Insufficient balance to keep the leave paid: {chosen.Count} day(s) needed, {available:0.#} available.")));
        }

        // The reason and the actor are the same for every day, so the first refusal comes before anything changed.
        foreach (var day in chosen)
        {
            var waived = day.Waive(actor, EmployeeId, reason, today);
            if (waived.IsFailure)
            {
                return waived;
            }
        }

        return Result.Success();
    }

    /// <summary>True when the leave dates share at least one day with the range. Without dates nothing overlaps.</summary>
    public bool Overlaps(DateOnly startDate, DateOnly endDate) =>
        StartDate is { } start && EndDate is { } end && start <= endDate && end >= startDate;

    private Result Apply(LeaveApplicationDetails details, decimal days)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        if (details.HasDates && days <= 0)
        {
            return Result.Failure(AppError.Validation(
                "The selected dates contain no working days.",
                "endDate",
                "Choose dates that include a working day."));
        }

        var normalized = details.Normalized();
        EmployeeId = normalized.EmployeeId;
        LeaveTypeId = normalized.LeaveTypeId;
        StartDate = normalized.StartDate;
        EndDate = normalized.EndDate;
        HalfDay = normalized.HalfDay;
        HalfDayPeriod = normalized.HalfDayPeriod;
        Days = normalized.HasDates ? days : 0;
        Reason = normalized.Reason;
        DocumentName = normalized.DocumentName;
        return Result.Success();
    }

    private void RecordAction(LeaveActor actor, DateOnly today, string? remarks)
    {
        ActionedByUserId = actor.UserId;
        ActionedByName = actor.Name;
        ActionedOn = today;
        ApproverRemarks = remarks;
    }
}
