using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using static Apex.Hrms.Domain.Tests.Attendance.RotationBuilders;

namespace Apex.Hrms.Domain.Tests.Attendance;

/// <summary>The rules of a rotation pattern: its steps, the cycle length, and the steps of a pattern in use staying fixed.</summary>
public sealed class RotationPatternTests
{
    private static RotationPatternDetails Details(params RotationStepDetails[] steps) =>
        new("ROT1", "Day and night", "#3f6fd8", steps);

    private static string[] StepErrors(Result result)
    {
        Assert.True(result.IsFailure);
        Assert.Equal(ErrorType.Validation, result.Error.Type);
        return result.Error.FieldErrors!["steps"];
    }

    [Fact]
    public void A_pattern_keeps_its_steps_in_order_and_knows_its_cycle_and_first_working_shift()
    {
        var pattern = RotationPattern.Create(
            Details(new RotationStepDetails(null, 2), new RotationStepDetails(B, 3), new RotationStepDetails(A, 4)),
            RecordStatus.Active).Value;

        Assert.Equal([1, 2, 3], pattern.OrderedSteps.Select(step => step.Sequence));
        Assert.Equal([null, B, A], pattern.OrderedSteps.Select(step => step.ShiftId));
        Assert.True(pattern.OrderedSteps[0].IsOff);
        Assert.Equal(9, pattern.CycleDays);
        Assert.Equal(B, pattern.FirstWorkingShiftId);
        Assert.Equal(RecordStatus.Active, pattern.Status);
        Assert.Equal("ROT1", pattern.Code);
    }

    [Fact]
    public void Text_is_trimmed()
    {
        var pattern = RotationPattern.Create(
            new RotationPatternDetails("  ROT1 ", "  Day and night ", " #3f6fd8 ", [new RotationStepDetails(A, 1)]),
            RecordStatus.Inactive).Value;

        Assert.Equal(("ROT1", "Day and night", "#3f6fd8"), (pattern.Code, pattern.Name, pattern.Color));
        Assert.Equal(RecordStatus.Inactive, pattern.Status);
    }

    [Fact]
    public void A_pattern_needs_a_working_step()
    {
        Assert.Equal(["Add at least one working step."], StepErrors(RotationPattern.Validate(Details())));
        Assert.Equal(["Add at least one working step."], StepErrors(RotationPattern.Validate(Details(new RotationStepDetails(null, 3)))));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(91)]
    public void Each_step_lasts_1_to_90_days(int days)
    {
        Assert.Equal(["Each step lasts 1 to 90 days."], StepErrors(RotationPattern.Validate(Details(new RotationStepDetails(A, days)))));
    }

    [Fact]
    public void The_limits_themselves_are_allowed()
    {
        var longest = Enumerable.Repeat(new RotationStepDetails(A, 1), 366).ToArray();
        var widest = Details(new RotationStepDetails(A, 90), new RotationStepDetails(null, 90), new RotationStepDetails(B, 90), new RotationStepDetails(null, 90), new RotationStepDetails(A, 6));

        Assert.True(RotationPattern.Validate(Details(longest)).IsSuccess);
        Assert.True(RotationPattern.Validate(widest).IsSuccess);
        Assert.True(RotationPattern.Validate(Details(new RotationStepDetails(A, 90))).IsSuccess);
    }

    [Fact]
    public void A_cycle_has_at_most_366_steps_and_366_days()
    {
        var tooManySteps = Enumerable.Repeat(new RotationStepDetails(A, 1), 367).ToArray();
        var tooLong = Details(new RotationStepDetails(A, 90), new RotationStepDetails(null, 90), new RotationStepDetails(B, 90), new RotationStepDetails(null, 90), new RotationStepDetails(A, 7));

        Assert.Equal(["A cycle can have at most 366 steps."], StepErrors(RotationPattern.Validate(Details(tooManySteps))));
        Assert.Equal(["A cycle can be at most 366 days."], StepErrors(RotationPattern.Validate(tooLong)));
    }

    [Fact]
    public void A_shift_id_that_is_not_positive_is_refused()
    {
        Assert.Equal(["Choose an active shift."], StepErrors(RotationPattern.Validate(Details(new RotationStepDetails(A, 2), new RotationStepDetails(0, 2)))));
    }

    [Fact]
    public void Code_name_and_colour_are_checked()
    {
        var result = RotationPattern.Validate(new RotationPatternDetails(" ", " ", "blue", [new RotationStepDetails(A, 1)]));

        Assert.True(result.IsFailure);
        Assert.Equal(["code", "color", "name"], result.Error.FieldErrors!.Keys.Order());
        Assert.Equal(["Name is required."], result.Error.FieldErrors["name"]);
    }

    [Fact]
    public void A_pattern_that_is_not_in_use_can_change_its_steps_in_place()
    {
        var pattern = Pattern7A7B();
        var firstStep = pattern.OrderedSteps[0];

        var result = pattern.Update(Details(new RotationStepDetails(B, 5), new RotationStepDetails(null, 2), new RotationStepDetails(A, 5)), inUse: false);

        Assert.True(result.IsSuccess);
        Assert.Same(firstStep, pattern.OrderedSteps[0]);
        Assert.Equal([B, null, A], pattern.OrderedSteps.Select(step => step.ShiftId));
        Assert.Equal([1, 2, 3], pattern.OrderedSteps.Select(step => step.Sequence));
        Assert.Equal(12, pattern.CycleDays);

        Assert.True(pattern.Update(Details(new RotationStepDetails(A, 3)), inUse: false).IsSuccess);
        Assert.Equal(1, Assert.Single(pattern.Steps).Sequence);
    }

    [Fact]
    public void The_cached_order_and_cycle_follow_a_change_that_keeps_the_number_of_steps()
    {
        var pattern = Pattern4A2Off();
        var anchor = new DateOnly(2027, 1, 1);
        Assert.Equal(6, pattern.CycleDays);
        Assert.True(pattern.StepOn(anchor, anchor.AddDays(4)).IsOff);

        Assert.True(pattern.Update(Details(new RotationStepDetails(A, 5), new RotationStepDetails(null, 3)), inUse: false).IsSuccess);

        Assert.Equal(8, pattern.CycleDays);
        Assert.Equal(A, pattern.StepOn(anchor, anchor.AddDays(4)).ShiftId);
        Assert.True(pattern.StepOn(anchor, anchor.AddDays(7)).IsOff);
        Assert.Equal(A, pattern.StepOn(anchor, anchor.AddDays(8)).ShiftId);
    }

    [Fact]
    public void The_steps_of_a_pattern_in_use_cannot_change_but_its_name_and_colour_can()
    {
        var pattern = Pattern7A7B();

        var steps = pattern.Update(Details(new RotationStepDetails(A, 7), new RotationStepDetails(B, 6)), inUse: true);
        var rename = pattern.Update(
            new RotationPatternDetails("7A7B", "Renamed", "#112233", [new RotationStepDetails(A, 7), new RotationStepDetails(B, 7)]),
            inUse: true);

        Assert.True(steps.IsFailure);
        Assert.Equal(ErrorType.Conflict, steps.Error.Type);
        Assert.Equal(RotationPattern.InUseStepsMessage, steps.Error.Message);
        Assert.True(rename.IsSuccess);
        Assert.Equal(("Renamed", "#112233"), (pattern.Name, pattern.Color));
        Assert.Equal([7, 7], pattern.OrderedSteps.Select(step => step.Days));
    }

    [Fact]
    public void A_failed_update_changes_nothing()
    {
        var pattern = Pattern7A7B();

        var result = pattern.Update(new RotationPatternDetails("7A7B", "Renamed", "#112233", [new RotationStepDetails(A, 0)]), inUse: false);

        Assert.True(result.IsFailure);
        Assert.Equal("Pattern 7A7B", pattern.Name);
        Assert.Equal(14, pattern.CycleDays);
    }

    [Fact]
    public void The_step_on_a_date_counts_from_the_anchor_in_both_directions()
    {
        var pattern = Pattern4A2Off();
        var anchor = new DateOnly(2027, 1, 1);

        Assert.Equal(A, pattern.StepOn(anchor, anchor).ShiftId);
        Assert.True(pattern.StepOn(anchor, anchor.AddDays(-1)).IsOff);
        Assert.True(pattern.StepOn(anchor, anchor.AddDays(-2)).IsOff);
        Assert.Equal(A, pattern.StepOn(anchor, anchor.AddDays(-3)).ShiftId);
        Assert.Equal(A, pattern.StepOn(anchor, anchor.AddDays(6 * 1000)).ShiftId);
    }
}
