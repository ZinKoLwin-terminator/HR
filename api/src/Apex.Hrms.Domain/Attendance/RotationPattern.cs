using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Attendance;

/// <summary>One step of a rotation as it is entered: a shift (null: days off) for a number of days.</summary>
public sealed record RotationStepDetails(int? ShiftId, int Days);

/// <summary>
/// The editable fields of a rotation pattern. <see cref="Steps"/> are in cycle order; their sequence numbers are their positions,
/// from 1. Status changes through Activate and Deactivate.
/// </summary>
public sealed record RotationPatternDetails(string Code, string Name, string Color, IReadOnlyList<RotationStepDetails> Steps)
{
    /// <summary>Trims text, upper-cases the code and replaces missing steps with none. Idempotent.</summary>
    public RotationPatternDetails Normalized() => this with
    {
        Code = RecordCodeRules.Normalize(Code ?? string.Empty),
        Name = TextNormalization.Clean(Name ?? string.Empty),
        Color = TextNormalization.Clean(Color ?? string.Empty),
        Steps = [.. Steps ?? []],
    };
}

/// <summary>One step of a rotation cycle (att.RotationPatternStep): a shift, or days off when <see cref="ShiftId"/> is null.</summary>
public sealed class RotationPatternStep : Entity
{
    private RotationPatternStep()
    {
    }

    internal RotationPatternStep(int sequence, int? shiftId, int days)
    {
        Sequence = sequence;
        ShiftId = shiftId;
        Days = days;
    }

    public int RotationPatternId { get; private set; }

    /// <summary>The position in the cycle, from 1.</summary>
    public int Sequence { get; private set; }

    /// <summary>Null: days off (attendance treats them like a weekly day off).</summary>
    public int? ShiftId { get; private set; }

    public int Days { get; private set; }

    public bool IsOff => ShiftId is null;

    internal void Change(int? shiftId, int days)
    {
        ShiftId = shiftId;
        Days = days;
    }
}

/// <summary>
/// A shift rotation (att.RotationPattern): a cycle of steps that repeats from an employee's cycle start date (the anchor of the
/// timeline row). Each step is a shift for some days, or days off. On a rotation the steps alone decide working days: the
/// working weekdays of the shifts are ignored. Steps of a pattern that a timeline row references cannot change (copy the pattern
/// instead); name, colour and status can.
/// </summary>
public sealed class RotationPattern : CodedRecord
{
    public const int MaxSteps = 366;
    public const int MaxCycleDays = 366;
    public const int MaxStepDays = 90;

    public const string InUseStepsMessage = "The steps of a rotation pattern in use cannot change. Copy the pattern instead.";

    private readonly List<RotationPatternStep> steps = [];

    // The ordered steps and the cycle length, worked out once: the resolver asks for them per employee per day. Rebuilt when the
    // number of steps differs (EF adds the steps after construction) and cleared when the steps change (ReplaceSteps).
    private System.Collections.ObjectModel.ReadOnlyCollection<RotationPatternStep>? orderedCache;
    private int cycleDaysCache;

    private RotationPattern()
    {
    }

    public string Name { get; private set; } = string.Empty;

    /// <summary>"#rrggbb".</summary>
    public string Color { get; private set; } = string.Empty;

    public IReadOnlyCollection<RotationPatternStep> Steps => steps;

    /// <summary>The steps in cycle order.</summary>
    public IReadOnlyList<RotationPatternStep> OrderedSteps => Ordered();

    /// <summary>The length of the cycle in days: the sum of the step days.</summary>
    public int CycleDays
    {
        get
        {
            Ordered();
            return cycleDaysCache;
        }
    }

    /// <summary>The shift of the first working step: the representative shift of an employee on this rotation (hr.Employee.ShiftId).</summary>
    public int? FirstWorkingShiftId => OrderedSteps.FirstOrDefault(step => step.ShiftId is not null)?.ShiftId;

    public static Result<RotationPattern> Create(RotationPatternDetails details, RecordStatus status)
    {
        var pattern = new RotationPattern();
        var result = pattern.Update(details, inUse: false);
        if (result.IsFailure)
        {
            return Result.Failure<RotationPattern>(result.Error);
        }

        pattern.SetInitialStatus(status);
        return Result.Success(pattern);
    }

    /// <summary>Checks the rules that need no other record, without changing anything. Whether the shifts exist and are active is the caller's check.</summary>
    public static Result Validate(RotationPatternDetails details)
    {
        var normalized = details.Normalized();
        var violations = new Violations();
        CheckCode(violations, normalized.Code);
        violations
            .Require("name", "Name", normalized.Name)
            .AddIf(!Shift.IsValidColor(normalized.Color), "color", Shift.InvalidColorMessage);

        var list = normalized.Steps;
        if (list.Count == 0)
        {
            violations.Add("steps", "Add at least one working step.");
        }
        else if (list.Count > MaxSteps)
        {
            violations.Add("steps", $"A cycle can have at most {MaxSteps} steps.");
        }
        else if (list.Any(step => step is null || step.Days is < 1 or > MaxStepDays))
        {
            violations.Add("steps", $"Each step lasts 1 to {MaxStepDays} days.");
        }
        else if (list.Sum(step => step.Days) > MaxCycleDays)
        {
            violations.Add("steps", $"A cycle can be at most {MaxCycleDays} days.");
        }
        else if (list.All(step => step.ShiftId is null))
        {
            violations.Add("steps", "Add at least one working step.");
        }
        else if (list.Any(step => step.ShiftId is <= 0))
        {
            violations.Add("steps", "Choose an active shift.");
        }

        return violations.ToResult();
    }

    /// <summary>True when <paramref name="details"/> has exactly the current steps, in the same order.</summary>
    public bool HasSameSteps(RotationPatternDetails details)
    {
        var wanted = details.Normalized().Steps;
        var current = OrderedSteps;
        return wanted.Count == current.Count
            && wanted.Zip(current).All(pair => pair.First.ShiftId == pair.Second.ShiftId && pair.First.Days == pair.Second.Days);
    }

    /// <summary>
    /// Applies the details, or changes nothing when any rule is violated. When the pattern is <paramref name="inUse"/> (a timeline
    /// row references it) the steps must stay as they are: a change is a conflict. Status is left untouched. Steps are changed in
    /// place by sequence, so no two rows ever share a sequence while the save runs.
    /// </summary>
    public Result Update(RotationPatternDetails details, bool inUse)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        var normalized = details.Normalized();
        var sameSteps = HasSameSteps(normalized);
        if (inUse && !sameSteps)
        {
            return Result.Failure(AppError.Conflict(InUseStepsMessage));
        }

        AssignCode(normalized.Code);
        Name = normalized.Name;
        Color = normalized.Color;
        if (!sameSteps)
        {
            ReplaceSteps(normalized.Steps);
        }

        return Result.Success();
    }

    /// <summary>
    /// The step that falls on <paramref name="date"/> when the cycle starts on <paramref name="anchor"/>: the day's offset in the
    /// cycle is ((date - anchor) mod length + length) mod length, so dates before the anchor work too. Day numbers only: no time zones.
    /// </summary>
    public RotationPatternStep StepOn(DateOnly anchor, DateOnly date)
    {
        var ordered = Ordered();
        var length = cycleDaysCache;
        if (length <= 0)
        {
            throw new InvalidOperationException($"Rotation pattern #{Id} has no steps.");
        }

        var offset = (((date.DayNumber - anchor.DayNumber) % length) + length) % length;
        foreach (var step in ordered)
        {
            if (offset < step.Days)
            {
                return step;
            }

            offset -= step.Days;
        }

        throw new InvalidOperationException("Unreachable: the offset is always inside the cycle.");
    }

    private System.Collections.ObjectModel.ReadOnlyCollection<RotationPatternStep> Ordered()
    {
        if (orderedCache is null || orderedCache.Count != steps.Count)
        {
            orderedCache = steps.OrderBy(step => step.Sequence).ToList().AsReadOnly();
            cycleDaysCache = orderedCache.Sum(step => step.Days);
        }

        return orderedCache;
    }

    private void ReplaceSteps(IReadOnlyList<RotationStepDetails> wanted)
    {
        var current = OrderedSteps;
        for (var index = 0; index < wanted.Count; index++)
        {
            if (index < current.Count)
            {
                current[index].Change(wanted[index].ShiftId, wanted[index].Days);
            }
            else
            {
                steps.Add(new RotationPatternStep(index + 1, wanted[index].ShiftId, wanted[index].Days));
            }
        }

        foreach (var extra in current.Skip(wanted.Count))
        {
            steps.Remove(extra);
        }

        orderedCache = null;
    }
}
