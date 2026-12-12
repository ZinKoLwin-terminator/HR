using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>The fields of a fine HR enters. A manual fine never has late minutes.</summary>
public sealed record FineDetails(int EmployeeId, int FineTypeId, DateOnly Date, decimal Amount, string? Reason);

/// <summary>What a payslip took of a fine (pay.FineCharge). Dropped: above the limit of the month and not carried over.</summary>
public sealed class FineCharge : Entity
{
    private FineCharge()
    {
    }

    internal FineCharge(Fine fine, decimal amount, decimal droppedAmount)
    {
        FineId = fine.Id;
        Amount = amount;
        DroppedAmount = droppedAmount;
    }

    public int PayslipId { get; private set; }

    public int FineId { get; private set; }

    public decimal Amount { get; private set; }

    public decimal DroppedAmount { get; private set; }
}

/// <summary>
/// A fine of one employee (pay.Fine). Fines worked out from attendance carry the late minutes and the rule; the others carry HR's
/// reason. Pending to Approved or Rejected; Pending or Approved to Waived. Payroll deducts approved fines, and while any payslip
/// holds a charge the fine cannot change: the run returns to draft first.
/// </summary>
public sealed class Fine : AuditedEntity
{
    public const int ReasonMaxLength = 200;
    public const int RuleMaxLength = 120;
    public const decimal MaxAmount = 1_000_000_000m;

    private readonly List<FineCharge> charges = [];

    private Fine()
    {
    }

    public int EmployeeId { get; private set; }

    public int FineTypeId { get; private set; }

    public DateOnly Date { get; private set; }

    public decimal Amount { get; private set; }

    public string? Reason { get; private set; }

    /// <summary>How late; null for a fine HR entered.</summary>
    public int? LateMinutes { get; private set; }

    /// <summary>How the amount was worked out, for example "16–30 min: 2,000".</summary>
    public string? RuleText { get; private set; }

    public FineStatus Status { get; private set; }

    public int? DecidedByUserId { get; private set; }

    public string? DecidedByName { get; private set; }

    public DateOnly? DecidedOn { get; private set; }

    public string? DecisionReason { get; private set; }

    public IReadOnlyCollection<FineCharge> Charges => charges;

    public bool IsFromAttendance => LateMinutes is not null;

    /// <summary>What is still to be deducted.</summary>
    public decimal Remaining => Amount - charges.Sum(charge => charge.Amount + charge.DroppedAmount);

    public static Result<Fine> Create(FineDetails details, DateOnly today)
    {
        var fine = new Fine { EmployeeId = details.EmployeeId };
        var updated = fine.Update(details, today);
        return updated.IsFailure ? Result.Failure<Fine>(updated.Error) : Result.Success(fine);
    }

    public static Fine FromAttendance(int employeeId, int fineTypeId, LateDay day, decimal amount, string rule) => new()
    {
        EmployeeId = employeeId,
        FineTypeId = fineTypeId,
        Date = day.Date,
        Amount = amount,
        LateMinutes = day.LateMinutes,
        RuleText = rule,
    };

    /// <summary>Changes a pending fine HR entered. The employee never changes.</summary>
    public Result Update(FineDetails details, DateOnly today)
    {
        var editable = EnsureManual().IsFailure ? EnsureManual() : EnsurePending("changed");
        if (editable.IsFailure)
        {
            return editable;
        }

        var reason = TextNormalization.CleanOptional(details.Reason);
        var amount = PayrollRules.Round2(details.Amount);
        var valid = new Violations()
            .AddIf(details.FineTypeId <= 0, "fineTypeId", "Choose a fine type.")
            .AddIf(details.Date == default, "date", "Choose a date.")
            .AddIf(details.Date > today, "date", "The date cannot be in the future.")
            .AddIf(amount <= 0, "amount", "Must be greater than 0.")
            .AddIf(amount > MaxAmount, "amount", "This amount is too large.")
            .AddIf(reason is null or { Length: > ReasonMaxLength }, "reason", $"Give a reason of at most {ReasonMaxLength} characters.")
            .ToResult();
        if (valid.IsFailure)
        {
            return valid;
        }

        FineTypeId = details.FineTypeId;
        Date = details.Date;
        Amount = amount;
        Reason = reason;
        return Result.Success();
    }

    /// <summary>Brings a pending attendance fine up to date with the attendance and the rule.</summary>
    public Result Refresh(int lateMinutes, decimal amount, string rule)
    {
        var pending = EnsurePending("changed");
        if (pending.IsSuccess)
        {
            LateMinutes = lateMinutes;
            Amount = amount;
            RuleText = rule;
        }

        return pending;
    }

    public Result EnsureCanDelete() => EnsureManual().IsFailure ? EnsureManual() : EnsurePending("deleted");

    public Result Approve(PayrollActor actor, DateOnly today)
    {
        var pending = EnsurePending("approved");
        if (pending.IsSuccess)
        {
            Decide(FineStatus.Approved, actor, null, today);
        }

        return pending;
    }

    public Result Reject(string? reason, PayrollActor actor, DateOnly today)
    {
        var pending = EnsurePending("rejected");
        return pending.IsFailure ? pending : DecideWithReason(FineStatus.Rejected, reason, actor, today);
    }

    public Result Waive(string? reason, PayrollActor actor, DateOnly today)
    {
        if (Status is not (FineStatus.Pending or FineStatus.Approved))
        {
            return Result.Failure(AppError.Conflict($"Only a pending or approved fine can be waived (this one is {FineStatusText.ToText(Status)})."));
        }

        var free = EnsureNotCharged();
        return free.IsFailure ? free : DecideWithReason(FineStatus.Waived, reason, actor, today);
    }

    /// <summary>Takes a decision back: the fine is pending again.</summary>
    public Result Reopen()
    {
        if (Status == FineStatus.Pending)
        {
            return Result.Failure(AppError.Conflict("This fine is already pending."));
        }

        var free = EnsureNotCharged();
        if (free.IsSuccess)
        {
            Status = FineStatus.Pending;
            DecidedByUserId = null;
            DecidedByName = null;
            DecidedOn = null;
            DecisionReason = null;
        }

        return free;
    }

    /// <summary>
    /// Takes what fits in <paramref name="room"/>. The rest stays due when it is carried over, otherwise it is dropped. Null when
    /// nothing happens now (no room, and the fine is carried over).
    /// </summary>
    public FineCharge? Charge(decimal room, bool carryOver)
    {
        var remaining = Remaining;
        var amount = Math.Min(remaining, Math.Max(0m, room));
        var dropped = carryOver ? 0m : remaining - amount;
        if (amount + dropped <= 0)
        {
            return null;
        }

        var charge = new FineCharge(this, amount, dropped);
        charges.Add(charge);
        return charge;
    }

    /// <summary>The run of the payslip returned to draft (the database removes the rows with the payslip).</summary>
    public void RemoveCharges(Func<FineCharge, bool> match) => charges.RemoveAll(charge => match(charge));

    private Result EnsureManual() => LateMinutes is null
        ? Result.Success()
        : Result.Failure(AppError.Conflict("A fine worked out from attendance is changed by generating again."));

    private Result EnsurePending(string action) => Status == FineStatus.Pending
        ? Result.Success()
        : Result.Failure(AppError.Conflict($"Only a pending fine can be {action} (this one is {FineStatusText.ToText(Status)})."));

    private Result EnsureNotCharged() => charges.Count == 0
        ? Result.Success()
        : Result.Failure(AppError.Conflict("This fine is in a payroll period. Return the period to draft first."));

    private Result DecideWithReason(FineStatus status, string? reason, PayrollActor actor, DateOnly today)
    {
        var text = reason?.Trim() ?? string.Empty;
        if (text.Length is 0 or > ReasonMaxLength)
        {
            var message = $"Give a reason of at most {ReasonMaxLength} characters.";
            return Result.Failure(AppError.Validation(message, "reason", message));
        }

        Decide(status, actor, text, today);
        return Result.Success();
    }

    private void Decide(FineStatus status, PayrollActor actor, string? reason, DateOnly today)
    {
        Status = status;
        DecidedByUserId = actor.UserId;
        DecidedByName = actor.Name.Length <= PayrollRun.UserNameMaxLength ? actor.Name : actor.Name[..PayrollRun.UserNameMaxLength];
        DecidedOn = today;
        DecisionReason = reason;
    }
}

/// <summary>The deduction lines of a payslip's fines and the charges behind them.</summary>
public sealed record FineSettlement(IReadOnlyList<PayLineResult> Lines, IReadOnlyList<FineCharge> Charges)
{
    /// <summary>
    /// Takes the due fines in date order and makes one payslip line per type. Every fine takes from <paramref name="room"/> (what
    /// fines of every kind together may take); staff (manual) fines also take from <paramref name="staffLimit"/>, the monthly cap,
    /// which attendance (late) fines do not count toward.
    /// </summary>
    public static FineSettlement Of(IEnumerable<Fine> fines, IReadOnlyDictionary<int, FineType> types, decimal room, decimal staffLimit)
    {
        var left = room;
        var staffLeft = staffLimit;
        var taken = new List<(FineType Type, FineCharge Charge)>();
        foreach (var fine in fines.OrderBy(fine => fine.Date).ThenBy(fine => fine.Id))
        {
            var type = types[fine.FineTypeId];
            var manual = type.Kind == FineKind.Manual;
            if (fine.Charge(manual ? Math.Min(left, staffLeft) : left, type.CarryOver) is { } charge)
            {
                left -= charge.Amount;
                if (manual)
                {
                    staffLeft -= charge.Amount;
                }

                taken.Add((type, charge));
            }
        }

        var lines = taken
            .GroupBy(entry => entry.Type)
            .Select(group => new PayLineResult(
                group.Key.LineCode,
                group.Key.Name,
                group.Sum(entry => entry.Charge.Amount),
                $"{group.Count(entry => entry.Charge.Amount > 0)} fine(s)"))
            .Where(line => line.Amount > 0)
            .ToList();
        return new FineSettlement(lines, [.. taken.Select(entry => entry.Charge)]);
    }
}
