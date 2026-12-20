using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Tests.Attendance;

namespace Apex.Hrms.Domain.Tests.Employees;

/// <summary>
/// The shift timeline of an employee: <see cref="Employee.Create"/> writes the first row and <see cref="Employee.ChangeShift"/>
/// decides, for every case of the rules table, whether a move applies today, is scheduled, cancels a scheduled move or changes
/// nothing. Timeline rows can only be made by the domain, so the tests build them through earlier calls (a call with an earlier
/// "today" makes a scheduled row that is due now).
/// </summary>
public sealed class EmployeeShiftTests
{
    private const int Morning = 1;
    private const int Evening = 2;
    private const int Night = 3;

    private static readonly DateOnly Today = new(2026, 11, 9);
    private static readonly DateOnly Joined = new(2024, 3, 1);
    private static readonly ChangeContext Context = new(Today, "Test User");

    private static EmployeeDetails Details(int? shiftId, DateOnly? joined = null) => new(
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
        joined ?? Joined,
        ProbationEndDate: null);

    private static PersonalDetails Personal() => new(
        new DateOnly(1994, 5, 17),
        MaritalStatus.Unmarried,
        "Myanmar",
        "NRC-TEST-000012",
        PersonalEmail: null,
        "+95 9 555 0101",
        AlternatePhone: null,
        new PostalAddress("12 Test Street", null, "Yangon", null, null, "Myanmar"),
        new EmergencyContact("Test Contact", EmergencyRelationship.Sibling, "+95 9 555 0102"));

    /// <summary>An employee with database id 12 (set the way the database would), on <paramref name="shiftId"/>.</summary>
    private static Employee NewEmployee(int? shiftId = Morning, DateOnly? joined = null)
    {
        var employee = Employee.Create("EMP012", Details(shiftId, joined), Personal(), EmploymentStatus.Active, Context, "Developer").Value;
        typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(employee, 12);

        // The database gives the first timeline row the employee's id when it saves the aggregate.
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

    /// <summary>Schedules a move with an earlier "today", so the returned (scheduled) row starts on <paramref name="from"/>.</summary>
    private static EmployeeShiftAssignment Scheduled(Employee employee, int? shiftId, DateOnly from)
    {
        var change = Changed(employee.ChangeShift(shiftId, from, [], from.AddDays(-1)));
        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        var row = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.True(row.IsPending);
        return row;
    }

    // ---- Create ----

    [Fact]
    public void Create_with_a_shift_starts_the_timeline_on_the_joining_date_applied_today()
    {
        var employee = NewEmployee(Morning);

        var row = Assert.Single(employee.ShiftAssignments);
        Assert.Equal(Morning, row.ShiftId);
        Assert.Equal(Joined, row.EffectiveFrom);
        Assert.Equal(Today, row.AppliedOn);
        Assert.False(row.IsPending);
    }

    [Fact]
    public void Create_for_a_future_joiner_starts_the_timeline_today_so_a_row_is_never_applied_before_it_starts()
    {
        var employee = NewEmployee(Morning, joined: Today.AddDays(20));

        var row = Assert.Single(employee.ShiftAssignments);
        Assert.Equal(Today, row.EffectiveFrom);
        Assert.Equal(Today, row.AppliedOn);
    }

    [Fact]
    public void Create_joining_today_starts_the_timeline_today()
    {
        var employee = NewEmployee(Morning, joined: Today);

        Assert.Equal(Today, Assert.Single(employee.ShiftAssignments).EffectiveFrom);
    }

    [Fact]
    public void Create_without_a_shift_has_no_timeline()
    {
        var employee = NewEmployee(shiftId: null);

        Assert.Empty(employee.ShiftAssignments);
    }

    // ---- Refused ----

    [Fact]
    public void An_employee_who_has_left_cannot_be_moved_and_nothing_changes()
    {
        var employee = NewEmployee(Morning);
        Assert.True(employee.Exit(Today, EmploymentStatus.Resigned, Context).IsSuccess);

        var result = employee.ChangeShift(Evening, Today, [], Today);

        Assert.True(result.IsFailure);
        Assert.Equal(ErrorType.Validation, result.Error.Type);
        Assert.Equal(["shiftId"], result.Error.FieldErrors!.Keys);
        Assert.Equal("EMP012 has left.", result.Error.Message);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void A_start_date_before_today_is_refused_on_effectiveFrom_and_nothing_changes()
    {
        var employee = NewEmployee(Morning);

        var result = employee.ChangeShift(Evening, Today.AddDays(-1), [], Today);

        Assert.True(result.IsFailure);
        Assert.Equal(["effectiveFrom"], result.Error.FieldErrors!.Keys);
        Assert.Equal("The start date cannot be before today.", result.Error.FieldErrors["effectiveFrom"].Single());
        Assert.Equal(Morning, employee.ShiftId);
    }

    // ---- Already on the shift ----

    [Theory]
    [InlineData(0)]
    [InlineData(30)]
    public void Already_on_the_shift_with_nothing_scheduled_is_skipped(int daysAhead)
    {
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeShift(Morning, Today.AddDays(daysAhead), [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.Null(change.Add);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void No_shift_and_asked_for_no_shift_is_skipped()
    {
        var employee = NewEmployee(shiftId: null);

        var change = Changed(employee.ChangeShift(null, Today, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, change.Outcome);
        Assert.Null(change.Add);
    }

    [Fact]
    public void Already_on_the_shift_today_with_a_move_scheduled_later_changes_nothing_and_keeps_the_move()
    {
        var employee = NewEmployee(Morning);
        var pending = Scheduled(employee, Evening, Today.AddDays(10));

        var change = Changed(employee.ChangeShift(Morning, Today, [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.Null(change.Add);
        Assert.True(pending.IsPending);
    }

    [Fact]
    public void Going_back_to_the_first_shift_after_a_scheduled_move_is_a_new_scheduled_row()
    {
        var employee = NewEmployee(Morning);
        var pending = Scheduled(employee, Evening, Today.AddDays(10));

        var change = Changed(employee.ChangeShift(Morning, Today.AddDays(30), [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.Equal(((int?)Morning, Today.AddDays(30)), (change.Add!.ShiftId, change.Add.EffectiveFrom));
        Assert.Equal(((int?)Evening, Today.AddDays(10)), (pending.ShiftId, pending.EffectiveFrom));
    }

    [Fact]
    public void The_shift_already_in_force_on_a_scheduled_date_drops_the_move_starting_that_day()
    {
        var employee = NewEmployee(Morning);
        var pending = Scheduled(employee, Evening, Today.AddDays(10));

        var change = Changed(employee.ChangeShift(Morning, Today.AddDays(10), [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Same(pending, Assert.Single(change.Remove));
        Assert.Null(change.Add);
    }

    // ---- Today ----

    [Fact]
    public void Today_with_nothing_open_applies_at_once_and_adds_an_applied_row_for_today()
    {
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeShift(Evening, Today, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Equal(Evening, employee.ShiftId);
        Assert.Empty(change.Remove);
        var row = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.Equal(12, row.EmployeeId);
        Assert.Equal(Evening, row.ShiftId);
        Assert.Equal(Today, row.EffectiveFrom);
        Assert.Equal(Today, row.AppliedOn);
    }

    [Fact]
    public void Today_with_a_later_move_scheduled_applies_at_once_and_keeps_the_scheduled_row()
    {
        var employee = NewEmployee(Morning);
        var pending = Scheduled(employee, Night, Today.AddDays(10));

        var change = Changed(employee.ChangeShift(Evening, Today, [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Equal(Evening, employee.ShiftId);
        Assert.Empty(change.Remove);
        Assert.True(pending.IsPending);
        var row = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.Equal(((int?)Evening, Today, (DateOnly?)Today), (row.ShiftId, row.EffectiveFrom, row.AppliedOn));
    }

    [Fact]
    public void Today_when_a_scheduled_row_is_due_today_but_not_applied_yet_turns_that_row_into_todays_row()
    {
        var employee = NewEmployee(Morning);
        var due = Scheduled(employee, Night, Today); // scheduled yesterday for today; the activator has not run yet

        var change = Changed(employee.ChangeShift(Evening, Today, [due], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Equal(Evening, employee.ShiftId);
        Assert.Empty(change.Remove);
        Assert.Null(change.Add);
        Assert.Equal(Evening, due.ShiftId);
        Assert.Equal(Today, due.EffectiveFrom);
        Assert.Equal(Today, due.AppliedOn);
        Assert.False(due.IsPending);
    }

    [Fact]
    public void A_second_change_on_the_same_day_changes_todays_row_in_place()
    {
        var employee = NewEmployee(Morning);
        var todays = Assert.IsType<EmployeeShiftAssignment>(Changed(employee.ChangeShift(Evening, Today, [], Today)).Add);

        var change = Changed(employee.ChangeShift(Night, Today, [todays], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Equal(Night, employee.ShiftId);
        Assert.Empty(change.Remove);
        Assert.Null(change.Add);
        Assert.Equal(Night, todays.ShiftId);
        Assert.Equal(Today, todays.AppliedOn);
    }

    [Fact]
    public void A_second_change_on_the_same_day_with_a_move_scheduled_changes_todays_row_and_keeps_the_move()
    {
        var employee = NewEmployee(Morning);
        var todays = Assert.IsType<EmployeeShiftAssignment>(Changed(employee.ChangeShift(Evening, Today, [], Today)).Add);
        var pending = Changed(employee.ChangeShift(Morning, Today.AddDays(5), [todays], Today)).Add!;

        var change = Changed(employee.ChangeShift(Night, Today, [todays, pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.True(pending.IsPending);
        Assert.Null(change.Add);
        Assert.Equal(Night, todays.ShiftId);
        Assert.Equal(Night, employee.ShiftId);
    }

    [Fact]
    public void Going_back_to_the_earlier_shift_on_the_same_day_removes_todays_row()
    {
        var employee = NewEmployee(Morning);
        var joinedRow = Assert.Single(employee.ShiftAssignments);
        var todays = Changed(employee.ChangeShift(Evening, Today, [], Today)).Add!;

        var change = Changed(employee.ChangeShift(Morning, Today, [joinedRow, todays], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Same(todays, Assert.Single(change.Remove));
        Assert.Null(change.Add);
        Assert.Equal(Morning, employee.ShiftId);
        Assert.Equal(Morning, joinedRow.ShiftId);
        Assert.Equal(Joined, joinedRow.EffectiveFrom);
    }

    [Fact]
    public void Going_back_on_the_same_day_with_a_move_scheduled_removes_todays_row_and_keeps_the_move()
    {
        var employee = NewEmployee(Morning);
        var joinedRow = Assert.Single(employee.ShiftAssignments);
        var todays = Changed(employee.ChangeShift(Evening, Today, [], Today)).Add!;
        var pending = Changed(employee.ChangeShift(Night, Today.AddDays(4), [joinedRow, todays], Today)).Add!;

        var change = Changed(employee.ChangeShift(Morning, Today, [joinedRow, todays, pending], Today));

        Assert.Equal([todays], change.Remove);
        Assert.True(pending.IsPending);
        Assert.Null(change.Add);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void A_same_day_change_to_a_third_shift_keeps_todays_row_even_with_the_earlier_row_loaded()
    {
        var employee = NewEmployee(Morning);
        var joinedRow = Assert.Single(employee.ShiftAssignments);
        var todays = Changed(employee.ChangeShift(Evening, Today, [], Today)).Add!;

        var change = Changed(employee.ChangeShift(Night, Today, [joinedRow, todays], Today));

        Assert.Empty(change.Remove);
        Assert.Equal(Night, todays.ShiftId);
        Assert.Equal(Morning, joinedRow.ShiftId);
    }

    [Fact]
    public void Clearing_the_shift_today_writes_a_row_without_a_shift()
    {
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeShift(null, Today, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Null(employee.ShiftId);
        var row = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.Null(row.ShiftId);
        Assert.Equal(Today, row.EffectiveFrom);
        Assert.Equal(Today, row.AppliedOn);
    }

    [Fact]
    public void A_first_shift_for_an_employee_without_one_applies_today()
    {
        var employee = NewEmployee(shiftId: null);

        var change = Changed(employee.ChangeShift(Morning, Today, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, change.Outcome);
        Assert.Equal(Morning, employee.ShiftId);
        Assert.Equal(Morning, change.Add!.ShiftId);
    }

    // ---- Later date ----

    [Fact]
    public void A_later_date_with_nothing_scheduled_stores_one_scheduled_row_and_keeps_the_current_shift()
    {
        var employee = NewEmployee(Morning);
        var from = Today.AddDays(22);

        var change = Changed(employee.ChangeShift(Evening, from, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        Assert.Equal(Morning, employee.ShiftId);
        Assert.Empty(change.Remove);
        var row = Assert.IsType<EmployeeShiftAssignment>(change.Add);
        Assert.Equal(12, row.EmployeeId);
        Assert.Equal(Evening, row.ShiftId);
        Assert.Equal(from, row.EffectiveFrom);
        Assert.Null(row.AppliedOn);
        Assert.True(row.IsPending);
    }

    [Fact]
    public void A_later_date_with_todays_row_open_still_only_schedules()
    {
        var employee = NewEmployee(Morning);
        var todays = Changed(employee.ChangeShift(Evening, Today, [], Today)).Add!;

        var change = Changed(employee.ChangeShift(Night, Today.AddDays(3), [todays], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        Assert.Equal(Evening, employee.ShiftId);
        Assert.Equal(Evening, todays.ShiftId);
        Assert.True(change.Add!.IsPending);
    }

    [Fact]
    public void The_same_move_scheduled_again_for_the_same_date_is_skipped()
    {
        var employee = NewEmployee(Morning);
        var from = Today.AddDays(22);
        var pending = Scheduled(employee, Evening, from);

        var change = Changed(employee.ChangeShift(Evening, from, [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.Null(change.Add);
        Assert.Equal(((int?)Evening, from), (pending.ShiftId, pending.EffectiveFrom));
    }

    [Fact]
    public void Another_shift_for_the_same_date_replaces_the_scheduled_row_in_place()
    {
        var employee = NewEmployee(Morning);
        var from = Today.AddDays(22);
        var pending = Scheduled(employee, Evening, from);

        var change = Changed(employee.ChangeShift(Night, from, [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.Null(change.Add);
        Assert.Equal(((int?)Night, from), (pending.ShiftId, pending.EffectiveFrom));
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Theory]
    [InlineData(Night, 40)] // a later date, another shift
    [InlineData(Evening, 40)] // a later date, the shift already in force then
    [InlineData(Night, 1)] // an earlier date
    public void A_move_for_another_date_keeps_the_scheduled_row_and_adds_one(int shiftId, int daysAhead)
    {
        var employee = NewEmployee(Morning);
        var pending = Scheduled(employee, Evening, Today.AddDays(22));
        var from = Today.AddDays(daysAhead);

        var change = Changed(employee.ChangeShift(shiftId, from, [pending], Today));

        if (shiftId == Evening && daysAhead > 22)
        {
            Assert.Equal(ShiftAssignmentOutcome.Skipped, change.Outcome); // already Evening by then
            return;
        }

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.Equal((shiftId, from), (change.Add!.ShiftId!.Value, change.Add.EffectiveFrom));
        Assert.Equal(((int?)Evening, Today.AddDays(22)), (pending.ShiftId, pending.EffectiveFrom));
    }

    [Fact]
    public void Day_then_night_then_day_on_consecutive_dates_keeps_all_three()
    {
        var employee = NewEmployee(Morning);
        var first = Changed(employee.ChangeShift(Evening, Today.AddDays(1), [], Today)).Add!;
        var second = Changed(employee.ChangeShift(Night, Today.AddDays(2), [first], Today)).Add!;

        var third = Changed(employee.ChangeShift(Evening, Today.AddDays(3), [first, second], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, third.Outcome);
        Assert.Empty(third.Remove);
        Assert.Equal(((int?)Evening, Today.AddDays(3)), (third.Add!.ShiftId, third.Add.EffectiveFrom));
        Assert.Equal(((int?)Evening, Today.AddDays(1)), (first.ShiftId, first.EffectiveFrom));
        Assert.Equal(((int?)Night, Today.AddDays(2)), (second.ShiftId, second.EffectiveFrom));
    }

    [Fact]
    public void Removing_the_shift_from_a_later_date_is_scheduled_as_a_row_without_a_shift()
    {
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeShift(null, Today.AddDays(7), [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        Assert.Null(change.Add!.ShiftId);
        Assert.Equal(Morning, employee.ShiftId);
    }

    [Fact]
    public void The_last_day_of_the_scheduling_window_is_accepted_by_the_domain()
    {
        // The year-ahead limit is the handler's rule; the domain only refuses the past.
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeShift(Evening, Today.AddDays(365), [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
    }

    // ---- An employee with a shift but no timeline row (the seed SQL writes none) ----
    // Regression: the first change left the days before it without a row, so they fell back to hr.Employee.ShiftId, the NEW shift.

    private static Shift DayShift(int id) =>
        Shift.Create(new ShiftDetails($"S{id}", $"Shift {id}", new TimeOnly(9, 0), new TimeOnly(18, 0), 60, 15, [1, 2, 3, 4, 5], false, "#3f6fd8"), RecordStatus.Active)
            .Value.WithId(id);

    private static ShiftCatalog Catalog() =>
        new([DayShift(Morning), DayShift(Evening), DayShift(Night)], [], new HashSet<DayOfWeek> { DayOfWeek.Saturday, DayOfWeek.Sunday });

    private static int? ShiftOn(Employee employee, DateOnly date, params EmployeeShiftAssignment?[] rows) =>
        ShiftSchedule.DayOn(date, employee.ShiftId, rows.OfType<EmployeeShiftAssignment>(), Catalog()).ShiftId;

    [Fact]
    public void A_first_change_today_without_a_timeline_adds_a_baseline_so_the_earlier_days_keep_the_old_shift()
    {
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeShift(Evening, Today, [], Today));

        var baseline = Assert.IsType<EmployeeShiftAssignment>(change.Baseline);
        Assert.Equal((12, (int?)Morning, Joined, (DateOnly?)Today), (baseline.EmployeeId, baseline.ShiftId, baseline.EffectiveFrom, baseline.AppliedOn));
        Assert.Equal(ShiftAssignmentKind.Fixed, baseline.Kind);
        Assert.Equal(Evening, employee.ShiftId);
        Assert.Equal(Morning, ShiftOn(employee, Today.AddDays(-3), baseline, change.Add));
        Assert.Equal(Morning, ShiftOn(employee, Today.AddDays(-1), baseline, change.Add));
        Assert.Equal(Evening, ShiftOn(employee, Today, baseline, change.Add));
        Assert.Equal(Evening, ShiftOn(employee, Today.AddDays(5), baseline, change.Add));

        // Without the baseline (the bug) the day before today resolves to the new shift.
        Assert.Equal(Evening, ShiftOn(employee, Today.AddDays(-1), change.Add));
    }

    [Fact]
    public void A_first_scheduled_change_without_a_timeline_adds_a_baseline_that_keeps_the_days_before_it_once_applied()
    {
        var employee = NewEmployee(Morning);
        var from = Today.AddDays(10);

        var change = Changed(employee.ChangeShift(Evening, from, [], Today));

        Assert.Equal(ShiftAssignmentOutcome.Scheduled, change.Outcome);
        var baseline = Assert.IsType<EmployeeShiftAssignment>(change.Baseline);
        Assert.Equal(((int?)Morning, Joined, (DateOnly?)Today), (baseline.ShiftId, baseline.EffectiveFrom, baseline.AppliedOn));
        Assert.True(change.Add!.IsPending);

        // Applied when due: the activator (SQL) copies the shift to the employee. The days before still resolve to the old shift.
        typeof(Employee).GetProperty(nameof(Employee.ShiftId))!.SetValue(employee, Evening);
        Assert.Equal(Morning, ShiftOn(employee, Today.AddDays(-1), baseline, change.Add));
        Assert.Equal(Morning, ShiftOn(employee, from.AddDays(-1), baseline, change.Add));
        Assert.Equal(Evening, ShiftOn(employee, from, baseline, change.Add));
    }

    [Fact]
    public void Joining_on_the_start_date_adds_no_baseline_there_are_no_earlier_days_to_keep()
    {
        var employee = NewEmployee(Morning, joined: Today);

        var change = Changed(employee.ChangeShift(Evening, Today, [], Today));

        Assert.Null(change.Baseline);
        Assert.Equal(Today, change.Add!.EffectiveFrom);
    }

    [Fact]
    public void A_future_joiner_moved_later_gets_a_baseline_from_today_like_the_first_row_of_create()
    {
        var employee = NewEmployee(Morning, joined: Today.AddDays(5));

        var later = Changed(employee.ChangeShift(Evening, Today.AddDays(10), [], Today));
        var onJoining = Changed(NewEmployee(Morning, joined: Today.AddDays(5)).ChangeShift(Evening, Today.AddDays(5), [], Today));

        Assert.Equal((Today, (DateOnly?)Today), (later.Baseline!.EffectiveFrom, later.Baseline.AppliedOn));
        Assert.Equal(Today, onJoining.Baseline!.EffectiveFrom);
    }

    [Fact]
    public void No_baseline_without_a_shift_as_create_writes_no_row_without_one()
    {
        var employee = NewEmployee(shiftId: null);

        var change = Changed(employee.ChangeShift(Morning, Today, [], Today));

        Assert.Null(change.Baseline);
        Assert.Equal(Morning, change.Add!.ShiftId);
    }

    [Fact]
    public void An_employee_with_an_applied_row_gets_no_baseline()
    {
        var employee = NewEmployee(Morning);
        var joinedRow = Assert.Single(employee.ShiftAssignments);

        var today = Changed(employee.ChangeShift(Evening, Today, [joinedRow], Today));
        var scheduled = Changed(NewEmployee(Morning).ChangeShift(Night, Today.AddDays(3), [joinedRow], Today));

        Assert.Null(today.Baseline);
        Assert.Null(scheduled.Baseline);
    }

    [Fact]
    public void A_skipped_change_or_a_cancelled_move_adds_no_baseline()
    {
        var employee = NewEmployee(Morning);
        var pending = Scheduled(employee, Evening, Today.AddDays(10));

        var same = Changed(employee.ChangeShift(Evening, Today.AddDays(10), [pending], Today));
        var cancel = Changed(employee.ChangeShift(Morning, Today.AddDays(10), [pending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, same.Outcome);
        Assert.Null(same.Baseline);
        Assert.Same(pending, Assert.Single(cancel.Remove));
        Assert.Null(cancel.Baseline);
    }

    [Fact]
    public void A_scheduled_row_due_today_turned_into_todays_row_still_gets_a_baseline_before_it()
    {
        var employee = NewEmployee(Morning);
        var due = Scheduled(employee, Night, Today); // scheduled before the fix, without a baseline; the activator has not run

        var change = Changed(employee.ChangeShift(Evening, Today, [due], Today));

        Assert.Null(change.Add);
        Assert.Equal((Evening, (DateOnly?)Today), (due.ShiftId!.Value, due.AppliedOn));
        Assert.Equal((Morning, Joined), (change.Baseline!.ShiftId!.Value, change.Baseline.EffectiveFrom));
    }

    [Fact]
    public void Going_back_on_the_same_day_after_a_first_change_removes_todays_row_and_keeps_the_baseline()
    {
        var employee = NewEmployee(Morning);
        var first = Changed(employee.ChangeShift(Evening, Today, [], Today));
        var baseline = first.Baseline!;
        var todays = first.Add!;

        var back = Changed(employee.ChangeShift(Morning, Today, [baseline, todays], Today));

        Assert.Equal(ShiftAssignmentOutcome.Assigned, back.Outcome);
        Assert.Same(todays, Assert.Single(back.Remove));
        Assert.Null(back.Add);
        Assert.Null(back.Baseline);
        Assert.Equal(Morning, employee.ShiftId);
        Assert.Equal(Morning, ShiftOn(employee, Today.AddDays(-1), baseline));
        Assert.Equal(Morning, ShiftOn(employee, Today, baseline));
    }

    // ---- Open rows of other employees ----

    [Fact]
    public void Rows_of_another_employee_are_ignored()
    {
        var other = NewEmployee(Morning);
        typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(other, 99);
        var othersPending = Scheduled(other, Evening, Today.AddDays(10));
        var employee = NewEmployee(Morning);

        var change = Changed(employee.ChangeShift(Morning, Today, [othersPending], Today));

        Assert.Equal(ShiftAssignmentOutcome.Skipped, change.Outcome);
        Assert.Empty(change.Remove);
        Assert.Equal(Evening, othersPending.ShiftId);
    }

    [Fact]
    public void Outcome_texts_are_the_contract_values()
    {
        Assert.Equal("Assigned", ShiftAssignmentOutcomeText.ToText(ShiftAssignmentOutcome.Assigned));
        Assert.Equal("Scheduled", ShiftAssignmentOutcomeText.ToText(ShiftAssignmentOutcome.Scheduled));
        Assert.Equal("Skipped", ShiftAssignmentOutcomeText.ToText(ShiftAssignmentOutcome.Skipped));
    }
}
