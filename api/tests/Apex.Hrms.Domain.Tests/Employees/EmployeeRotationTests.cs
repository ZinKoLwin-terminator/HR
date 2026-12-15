using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Tests.Employees;

/// <summary>
/// <see cref="Employee.ChangeSchedule"/> with rotation targets: the representative shift (decision D3), the cycle start check, and
/// "nothing to do" comparing the whole target (kind, shift, pattern and cycle start), never the shift alone.
/// </summary>
public sealed class EmployeeRotationTests
{
    private const int Morning = 1;
    private const int Night = 3;
    private const int Pattern = 10;
    private const int OtherPattern = 11;

    private static readonly DateOnly Today = new(2026, 11, 9);
    private static readonly ChangeContext Context = new(Today, "Test User");

    private static Employee NewEmployee(int? shiftId = Morning)
    {
        var details = new EmployeeDetails(
            "EMP012",
            "Mia",
            "Hartley",
            Gender.Female,
            "mia.hartley@example.test",
            PhotoUrl: null,
            CompanyId: 1,
            BranchId: 1,
            DepartmentId: 1,
            SectionId: null,
            PositionId: 1,
            JobGradeId: 1,
            ManagerId: null,
            ShiftId: shiftId,
            EmploymentType.FullTime,
            new DateOnly(2024, 3, 1),
            ProbationEndDate: null);
        var personal = new PersonalDetails(
            new DateOnly(1994, 5, 17),
            MaritalStatus.Unmarried,
            "Myanmar",
            "NRC-TEST-000012",
            PersonalEmail: null,
            "+95 9 555 0101",
            AlternatePhone: null,
            new PostalAddress("12 Test Street", null, "Yangon", null, null, "Myanmar"),
            new EmergencyContact("Test Contact", EmergencyRelationship.Sibling, "+95 9 555 0102"));

        var employee = Employee.Create("EMP012", details, personal, EmploymentStatus.Active, Context, "Developer").Value;
        typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(employee, 12);
        foreach (var row in employee.ShiftAssignments)
        {
            typeof(EmployeeShiftAssignment).GetProperty(nameof(EmployeeShiftAssignment.EmployeeId))!.SetValue(row, 12);
        }

        return employee;
    }

    private static ShiftChange Changed(Result<ShiftChange> result)
    {
        Assert.True(result.IsSuccess, result.IsFailure ? result.Error.Message : null);
        return result.Value;
    }

    private static ScheduleTarget Rotation(DateOnly anchor, int pattern = Pattern, int firstShift = Morning) =>
        ScheduleTarget.Rotation(pattern, anchor, firstShift);

    /// <summary>Moves the employee onto a rotation today and returns the applied row (the open rows of the next call).</summary>
    private static EmployeeShiftAssignment OnRotation(Employee employee, DateOnly anchor, int firstShift = Morning)
    {
        var change = Changed(employee.ChangeSchedule(Rotation(anchor, firstShift: firstShift), Today, [], Today));
        return Assert.IsType<EmployeeShiftAssignment>(change.Add);
    }

    [Fact]
    public void A_rotation_today_stores_the_pattern_and_anchor_and_sets_the_first_working_shift_on_the_employee()
    {
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeSchedule(Rotation(Today.AddDays(-3), firstShift: Night), Today, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        var row = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.Equal(ShiftAssignmentKind.Rotation, row.Kind);
        Assert.Null(row.ShiftId);
        Assert.Equal(Pattern, row.RotationPatternId);
        Assert.Equal(Today.AddDays(-3), row.RotationAnchorDate);
        Assert.Equal((Today, Today), (row.EffectiveFrom, row.AppliedOn));
        Assert.Equal(12, row.EmployeeId);
        Assert.Equal(Night, employee.ShiftId);
    }

    [Fact]
    public void A_later_rotation_is_scheduled_and_the_current_shift_stays()
    {
        var employee = NewEmployee(Morning);
        var from = Today.AddDays(7);

        var change = Changed(employee.ChangeSchedule(Rotation(from, firstShift: Night), from, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        var row = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.True(row.IsPending);
        Assert.Equal((Pattern, from, from), (row.RotationPatternId, row.RotationAnchorDate, row.EffectiveFrom));
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void A_cycle_start_after_the_start_date_is_refused_on_rotationAnchorDate()
    {
        var employee = NewEmployee(Morning);

        var result = employee.ChangeSchedule(Rotation(Today.AddDays(8)), Today.AddDays(7), [], Today);

        Assert.True(result.IsFailure);
        Assert.Equal(["The cycle start cannot be after the start date."], result.Error.FieldErrors!["rotationAnchorDate"]);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void The_same_rotation_and_cycle_start_with_nothing_scheduled_is_skipped()
    {
        var employee = NewEmployee(Morning);
        var row = OnRotation(employee, Today.AddDays(-2));

        var tomorrow = Today.AddDays(1);

        var again = Changed(employee.ChangeSchedule(Rotation(Today.AddDays(-2)), tomorrow, [row], tomorrow));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, again.Outcome);
    }

    [Fact]
    public void The_same_pattern_with_another_cycle_start_is_a_change()
    {
        var employee = NewEmployee(Morning);
        var row = OnRotation(employee, Today);
        var tomorrow = Today.AddDays(1);

        var change = Changed(employee.ChangeSchedule(Rotation(Today.AddDays(-7)), tomorrow, [row], tomorrow));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Equal(Today.AddDays(-7), Assert.IsType<EmployeeShiftAssignment>(change.Add).RotationAnchorDate);
    }

    [Fact]
    public void A_rotation_whose_first_shift_is_the_current_fixed_shift_is_still_a_change()
    {
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeSchedule(Rotation(Today, firstShift: Morning), Today, [.. employee.ShiftAssignments], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Equal(ShiftAssignmentKind.Rotation, Assert.IsType<EmployeeShiftAssignment>(change.Add).Kind);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void The_fixed_representative_shift_of_a_rotation_is_still_a_change()
    {
        var employee = NewEmployee(Morning);
        var row = OnRotation(employee, Today, firstShift: Morning);
        var tomorrow = Today.AddDays(1);

        var change = Changed(employee.ChangeShift(Morning, tomorrow, [row], tomorrow));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        var added = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.Equal((ShiftAssignmentKind.Fixed, Morning), (added.Kind, added.ShiftId));
    }

    [Fact]
    public void Another_pattern_is_a_change()
    {
        var employee = NewEmployee(Morning);
        var row = OnRotation(employee, Today);
        var tomorrow = Today.AddDays(1);

        var change = Changed(employee.ChangeSchedule(Rotation(Today, pattern: OtherPattern), tomorrow, [row], tomorrow));

        Assert.Equal(OtherPattern, Assert.IsType<EmployeeShiftAssignment>(change.Add).RotationPatternId);
    }

    [Fact]
    public void Going_back_to_the_fixed_shift_on_the_same_day_undoes_todays_rotation()
    {
        var employee = NewEmployee(Morning);
        var joinRow = Assert.Single(employee.ShiftAssignments);
        var rotation = OnRotation(employee, Today, firstShift: Night);

        var undo = Changed(employee.ChangeShift(Morning, Today, [joinRow, rotation], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, undo.Outcome);
        Assert.Same(rotation, Assert.Single(undo.Remove));
        Assert.Null(undo.Add);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void A_second_rotation_on_the_same_day_replaces_todays_row()
    {
        var employee = NewEmployee(Morning);
        var joinRow = Assert.Single(employee.ShiftAssignments);
        var rotation = OnRotation(employee, Today, firstShift: Night);

        var change = Changed(employee.ChangeSchedule(Rotation(Today, pattern: OtherPattern, firstShift: Morning), Today, [joinRow, rotation], Today));

        Assert.Empty(change.Remove);
        Assert.Null(change.Add);
        Assert.Equal(OtherPattern, rotation.RotationPatternId);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void A_scheduled_rotation_with_the_same_date_and_target_is_skipped_and_another_anchor_reschedules_it()
    {
        var employee = NewEmployee(Morning);
        var from = Today.AddDays(7);
        var pending = Assert.IsType<EmployeeShiftAssignment>(Changed(employee.ChangeSchedule(Rotation(from), from, [], Today)).Add);

        var same = Changed(employee.ChangeSchedule(Rotation(from), from, [pending], Today));
        var moved = Changed(employee.ChangeSchedule(Rotation(from.AddDays(-1)), from, [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, same.Outcome);
        Assert.Equal(ShiftAssignmentOutcome.Scheduled, moved.Outcome);
        Assert.Equal(from.AddDays(-1), pending.RotationAnchorDate);
    }

    [Fact]
    public void Kinds_follow_the_values_of_a_row()
    {
        Assert.Equal(ShiftAssignmentKind.Rotation, ScheduleTarget.KindOf(null, Pattern));
        Assert.Equal(ShiftAssignmentKind.Fixed, ScheduleTarget.KindOf(Morning, null));
        Assert.Equal(ShiftAssignmentKind.Removed, ScheduleTarget.KindOf(null, null));
        Assert.Null(ScheduleTarget.Rotation(Pattern, Today, Morning).ShiftId);
        Assert.Equal(Morning, ScheduleTarget.Rotation(Pattern, Today, Morning).EmployeeShiftId);
    }
}
