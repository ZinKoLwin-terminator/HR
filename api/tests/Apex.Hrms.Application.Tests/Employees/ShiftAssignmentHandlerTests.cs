using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Tests.Employees;

/// <summary>
/// Effective-dated shift assignment through the real handlers and validators: <c>POST /api/employees/shift-assignments</c>
/// (validation, scope, all or nothing, outcomes, the activity entry), the employee PUT that goes through the same timeline,
/// the employee list decorator (<c>shiftSince</c>, <c>nextShiftId</c>, <c>nextShiftFrom</c>), the <c>withoutShift</c> filter and
/// the shift delete guard. The fake clock says today is Monday 2026-11-09. Employees created with a shift keep their first
/// timeline row inside the aggregate (EF saves it through the navigation); the in-memory timeline repository only sees rows the
/// handlers add, so the tests build timelines through the handlers. An employee hired with a shift therefore has no applied row
/// in that repository, exactly like an employee loaded by the seed SQL: the first change also writes the baseline row that keeps
/// the shift from the joining date (<see cref="Baselines"/>; <see cref="Moves"/> are the other rows).
/// </summary>
public sealed class ShiftAssignmentHandlerTests : IDisposable
{
    private static readonly DateOnly Today = new(2026, 11, 9);

    /// <summary>The joining date of <see cref="EmployeeFixtures.NewEmployee"/>.</summary>
    private static readonly DateOnly Joined = new(2024, 3, 1);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private IShiftAssignmentHandler Handler => host.Get<IShiftAssignmentHandler>();

    private InMemoryRepository<EmployeeShiftAssignment> Timeline => host.Repository<EmployeeShiftAssignment>();

    /// <summary>The baseline rows: applied, from the joining date.</summary>
    private List<EmployeeShiftAssignment> Baselines => [.. Timeline.Items.Where(row => row.EffectiveFrom == Joined)];

    /// <summary>Every row but the baselines.</summary>
    private List<EmployeeShiftAssignment> Moves => [.. Timeline.Items.Where(row => row.EffectiveFrom != Joined)];

    private Task<Result<ShiftAssignmentResultDto>> Assign(IReadOnlyList<int>? ids, int? shiftId, DateOnly? from) =>
        Handler.HandleAsync(new ShiftAssignmentRequest(ids, shiftId, from), default);

    private async Task<ShiftAssignmentResultDto> AssignAsync(IReadOnlyList<int> ids, int shiftId, DateOnly from) =>
        ResultAssert.Succeeded(await Assign(ids, shiftId, from));

    private async Task<(OrgSeed Org, ShiftDto Morning, ShiftDto Evening)> SeedAsync()
    {
        var org = await host.SeedOrgAsync();
        var morning = await host.CreateShiftAsync(AttendanceFixtures.NewShift("MOR", "Morning"));
        var evening = await host.CreateShiftAsync(AttendanceFixtures.NewShift("EVE", "Evening", AttendanceFixtures.At(14, 0), AttendanceFixtures.At(22, 0)));
        return (org, morning, evening);
    }

    private Task<EmployeeDto> HireAsync(OrgSeed org, string code, int? shiftId = null) =>
        host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, code, $"{code.ToLowerInvariant()}@example.test") with { ShiftId = shiftId });

    private Employee Stored(int id) => host.Repository<Employee>().Items.Single(employee => employee.Id == id);

    private async Task ExitAsync(int id)
    {
        var current = ResultAssert.Succeeded(await host.GetEmployee(id));
        ResultAssert.Succeeded(await host.Command<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(id, Requests.Version(current.RowVersion), Today, "Resigned")));
    }

    private static string[] MessagesOn(AppError error, string field) => error.FieldErrors![field];

    // ---- Request shape (the validator) ----

    [Fact]
    public async Task A_missing_or_empty_selection_is_refused_on_employeeIds()
    {
        var (_, morning, _) = await SeedAsync();

        var missing = ResultAssert.FailedOnField(await Assign(null, morning.Id, Today), "employeeIds");
        var empty = ResultAssert.FailedOnField(await Assign([], morning.Id, Today), "employeeIds");

        Assert.Equal(["Choose at least one employee."], MessagesOn(missing, "employeeIds"));
        Assert.Equal(["Choose at least one employee."], MessagesOn(empty, "employeeIds"));
    }

    [Fact]
    public async Task At_most_200_employees_are_assigned_in_one_call()
    {
        var (_, morning, _) = await SeedAsync();

        var tooMany = ResultAssert.FailedOnField(await Assign([.. Enumerable.Range(1, 201)], morning.Id, Today), "employeeIds");
        var limit = await Assign([.. Enumerable.Range(1, 200)], morning.Id, Today);

        Assert.Equal(["Choose at most 200 employees at a time."], MessagesOn(tooMany, "employeeIds"));

        // 200 ids pass the shape check; they are then simply not found (none exist).
        Assert.Equal(["200 of the selected employees were not found."], MessagesOn(ResultAssert.FailedOnField(limit, "employeeIds"), "employeeIds"));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-3)]
    public async Task Every_employee_id_must_be_positive(int bad)
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var error = ResultAssert.FailedOnField(await Assign([mia.Id, bad], morning.Id, Today), "employeeIds");

        Assert.Equal(["Every employee id must be a positive number."], MessagesOn(error, "employeeIds"));
    }

    [Fact]
    public async Task A_missing_shift_and_a_missing_date_are_refused_on_their_fields()
    {
        var (org, _, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var error = ResultAssert.FailedOnField(await Assign([mia.Id], null, null), "shiftId");

        Assert.Equal(["Choose a shift or a rotation."], MessagesOn(error, "shiftId"));
        Assert.Equal(["Enter the date the shift starts."], MessagesOn(error, "effectiveFrom"));
        Assert.DoesNotContain("employeeIds", error.FieldErrors!.Keys);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task A_shift_id_that_is_not_positive_is_refused(int shiftId)
    {
        var (org, _, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var error = ResultAssert.FailedOnField(await Assign([mia.Id], shiftId, Today), "shiftId");

        Assert.Equal(["Choose an active shift."], MessagesOn(error, "shiftId"));
    }

    // ---- Rules the handler checks against the data ----

    [Fact]
    public async Task A_start_date_before_today_is_refused()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var error = ResultAssert.FailedOnField(await Assign([mia.Id], morning.Id, Today.AddDays(-1)), "effectiveFrom");

        Assert.Equal(["The start date cannot be before today."], MessagesOn(error, "effectiveFrom"));
        Assert.Null(Stored(mia.Id).ShiftId);
    }

    [Fact]
    public async Task The_start_date_may_be_up_to_365_days_ahead_and_not_one_day_more()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var tooFar = ResultAssert.FailedOnField(await Assign([mia.Id], morning.Id, Today.AddDays(366)), "effectiveFrom");
        var lastDay = await AssignAsync([mia.Id], morning.Id, Today.AddDays(365));

        Assert.Equal(["The start date cannot be more than a year ahead."], MessagesOn(tooFar, "effectiveFrom"));
        Assert.Equal(1, lastDay.Scheduled);
    }

    [Fact]
    public async Task An_inactive_or_unknown_shift_is_refused_on_shiftId()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        ResultAssert.Succeeded(await host.Command<DeactivateCommand, ShiftDto>(new DeactivateCommand(morning.Id, Requests.Version(morning.RowVersion))));

        var inactive = ResultAssert.FailedOnField(await Assign([mia.Id], morning.Id, Today), "shiftId");
        var unknown = ResultAssert.FailedOnField(await Assign([mia.Id], 9999, Today), "shiftId");

        Assert.Equal(["Choose an active shift."], MessagesOn(inactive, "shiftId"));
        Assert.Equal(["Choose an active shift."], MessagesOn(unknown, "shiftId"));
        Assert.Null(Stored(mia.Id).ShiftId);
    }

    [Fact]
    public async Task Unknown_ids_are_counted_as_not_found()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var one = ResultAssert.FailedOnField(await Assign([mia.Id, 9001], morning.Id, Today), "employeeIds");
        var two = ResultAssert.FailedOnField(await Assign([mia.Id, 9001, 9002], morning.Id, Today), "employeeIds");

        Assert.Equal(["1 of the selected employees was not found."], MessagesOn(one, "employeeIds"));
        Assert.Equal(["2 of the selected employees were not found."], MessagesOn(two, "employeeIds"));
    }

    [Fact]
    public async Task An_employee_outside_the_callers_scope_is_reported_as_not_found_not_as_forbidden()
    {
        var (org, morning, _) = await SeedAsync();
        var manager = await HireAsync(org, "EMP010");
        var report = await HireAsync(org, "EMP011");
        var stranger = await HireAsync(org, "EMP012");

        // A caller without employees:Edit sees only themselves and their direct reports.
        host.Permissions.Only("employees:View");
        host.User.EmployeeId = manager.Id;
        host.Team.Set([report.Id]);
        var saves = host.UnitOfWork.SaveCount;

        var result = await Assign([manager.Id, report.Id, stranger.Id], morning.Id, Today);

        var error = ResultAssert.FailedOnField(result, "employeeIds");
        Assert.Equal(["1 of the selected employees was not found."], MessagesOn(error, "employeeIds"));
        Assert.DoesNotContain("EMP012", string.Join(" ", error.FieldErrors!.Values.SelectMany(messages => messages)), StringComparison.Ordinal);
        Assert.All(host.Repository<Employee>().Items, employee => Assert.Null(employee.ShiftId));
        Assert.Empty(Timeline.Items);
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
    }

    [Fact]
    public async Task Employees_who_have_left_are_named_by_code()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        var ben = await HireAsync(org, "EMP013");
        var kim = await HireAsync(org, "EMP014");
        await ExitAsync(ben.Id);

        var one = ResultAssert.FailedOnField(await Assign([mia.Id, ben.Id], morning.Id, Today), "employeeIds");
        await ExitAsync(mia.Id);
        var two = ResultAssert.FailedOnField(await Assign([ben.Id, kim.Id, mia.Id], morning.Id, Today), "employeeIds");

        Assert.Equal(["EMP013 has left."], MessagesOn(one, "employeeIds"));
        Assert.Equal(["EMP012, EMP013 have left."], MessagesOn(two, "employeeIds"));
    }

    [Fact]
    public async Task Every_problem_is_reported_at_once()
    {
        var (org, _, _) = await SeedAsync();
        var ben = await HireAsync(org, "EMP013");
        await ExitAsync(ben.Id);

        var error = ResultAssert.FailedOnField(await Assign([ben.Id, 9001], 9999, Today.AddDays(-2)), "employeeIds");

        Assert.Equal(["1 of the selected employees was not found.", "EMP013 has left."], MessagesOn(error, "employeeIds"));
        Assert.Equal(["Choose an active shift."], MessagesOn(error, "shiftId"));
        Assert.Equal(["The start date cannot be before today."], MessagesOn(error, "effectiveFrom"));
    }

    [Fact]
    public async Task A_refused_assignment_changes_nothing_for_anyone()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", evening.Id);
        var kim = await HireAsync(org, "EMP014");
        var ben = await HireAsync(org, "EMP013");
        await ExitAsync(ben.Id);
        var saves = host.UnitOfWork.SaveCount;
        var activity = host.ActivityLog.Entries.Count;

        var today = await Assign([mia.Id, kim.Id, ben.Id], morning.Id, Today);
        var later = await Assign([mia.Id, kim.Id, ben.Id], morning.Id, Today.AddDays(7));

        ResultAssert.FailedOnField(today, "employeeIds");
        ResultAssert.FailedOnField(later, "employeeIds");
        Assert.Equal(evening.Id, Stored(mia.Id).ShiftId);
        Assert.Null(Stored(kim.Id).ShiftId);
        Assert.Empty(Timeline.Items);
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
        Assert.Equal(activity, host.ActivityLog.Entries.Count);
    }

    // ---- Outcomes ----

    [Fact]
    public async Task Today_assigns_at_once_skips_those_already_on_the_shift_and_saves_once()
    {
        var (org, morning, evening) = await SeedAsync();
        var none = await HireAsync(org, "EMP012");
        var onEvening = await HireAsync(org, "EMP013", evening.Id);
        var onMorning = await HireAsync(org, "EMP014", morning.Id);
        var saves = host.UnitOfWork.SaveCount;

        var result = await AssignAsync([onMorning.Id, none.Id, onEvening.Id], morning.Id, Today);

        Assert.Equal(morning.Id, result.ShiftId);
        Assert.Equal(Today, result.EffectiveFrom);
        Assert.Equal((2, 0, 1), (result.Assigned, result.Scheduled, result.Skipped));
        Assert.Equal(
            [(none.Id, "Assigned"), (onEvening.Id, "Assigned"), (onMorning.Id, "Skipped")],
            result.Employees.Select(line => (line.EmployeeId, line.Outcome)));
        Assert.All(new[] { none.Id, onEvening.Id, onMorning.Id }, id => Assert.Equal(morning.Id, Stored(id).ShiftId));
        Assert.Equal(saves + 1, host.UnitOfWork.SaveCount);
        Assert.Equal(2, Moves.Count);
        Assert.All(Moves, row =>
        {
            Assert.Equal(morning.Id, row.ShiftId);
            Assert.Equal(Today, row.EffectiveFrom);
            Assert.Equal(Today, row.AppliedOn);
        });

        // Only the employee who had a shift keeps it before today; the one without a shift gets no baseline.
        var baseline = Assert.Single(Baselines);
        Assert.Equal((onEvening.Id, (int?)evening.Id, (DateOnly?)Today), (baseline.EmployeeId, baseline.ShiftId, baseline.AppliedOn));
    }

    [Fact]
    public async Task A_later_date_schedules_keeps_the_current_shift_and_skips_the_same_move_scheduled_again()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", evening.Id);
        var ben = await HireAsync(org, "EMP013", evening.Id);
        var from = new DateOnly(2026, 12, 1);
        await AssignAsync([ben.Id], morning.Id, from);

        var result = await AssignAsync([mia.Id, ben.Id], morning.Id, from);

        Assert.Equal((0, 1, 1), (result.Assigned, result.Scheduled, result.Skipped));
        Assert.Equal([(mia.Id, "Scheduled"), (ben.Id, "Skipped")], result.Employees.Select(line => (line.EmployeeId, line.Outcome)));
        Assert.Equal(evening.Id, Stored(mia.Id).ShiftId);
        Assert.Equal(evening.Id, Stored(ben.Id).ShiftId);
        Assert.Equal(2, Moves.Count);
        Assert.All(Moves, row =>
        {
            Assert.True(row.IsPending);
            Assert.Equal(from, row.EffectiveFrom);
        });

        // Each keeps the evening shift before the move once it applies; the skipped repeat added no second baseline.
        Assert.Equal([mia.Id, ben.Id], Baselines.Select(row => row.EmployeeId).Order());
        Assert.All(Baselines, row => Assert.Equal((evening.Id, false), (row.ShiftId!.Value, row.IsPending)));
    }

    [Fact]
    public async Task Assignments_for_different_dates_all_stay_on_the_timeline()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        await AssignAsync([mia.Id], morning.Id, Today.AddDays(10));

        var moved = await AssignAsync([mia.Id], evening.Id, Today.AddDays(20));

        Assert.Equal(1, moved.Scheduled);
        Assert.Equal(
            [(morning.Id, Today.AddDays(10)), (evening.Id, Today.AddDays(20))],
            Timeline.Items.OrderBy(row => row.EffectiveFrom).Select(row => (row.ShiftId!.Value, row.EffectiveFrom)));
        Assert.All(Timeline.Items, row => Assert.True(row.IsPending));

        var now = await AssignAsync([mia.Id], morning.Id, Today);

        Assert.Equal(1, now.Assigned);
        Assert.Equal(3, Timeline.Items.Count);
        var applied = Assert.Single(Timeline.Items, row => !row.IsPending);
        Assert.Equal((morning.Id, Today), (applied.ShiftId!.Value, applied.EffectiveFrom));
        Assert.Equal(2, Timeline.Items.Count(row => row.IsPending));
        Assert.Equal(morning.Id, Stored(mia.Id).ShiftId);
    }

    [Fact]
    public async Task Assigning_another_shift_for_the_same_date_replaces_that_scheduled_move()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        await AssignAsync([mia.Id], morning.Id, Today.AddDays(10));

        await AssignAsync([mia.Id], evening.Id, Today.AddDays(10));

        var pending = Assert.Single(Timeline.Items);
        Assert.Equal((evening.Id, Today.AddDays(10)), (pending.ShiftId!.Value, pending.EffectiveFrom));
    }

    [Fact]
    public async Task Assigning_the_shift_already_in_force_on_a_scheduled_date_cancels_that_move_and_counts_as_assigned()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        await AssignAsync([mia.Id], evening.Id, Today.AddDays(10));

        var result = await AssignAsync([mia.Id], morning.Id, Today.AddDays(10));

        Assert.Equal((1, 0, 0), (result.Assigned, result.Scheduled, result.Skipped));
        Assert.Empty(Moves);
        Assert.Equal(morning.Id, Assert.Single(Baselines).ShiftId); // written with the scheduled move; still true once it is cancelled
        Assert.Equal(morning.Id, Stored(mia.Id).ShiftId);
    }

    [Fact]
    public async Task A_repeated_id_is_assigned_once()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var result = await AssignAsync([mia.Id, mia.Id], morning.Id, Today);

        Assert.Equal(1, result.Assigned);
        Assert.Single(result.Employees);
        Assert.Single(Timeline.Items);
    }

    [Fact]
    public async Task When_everyone_is_skipped_nothing_is_saved_and_no_activity_is_written()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        var ben = await HireAsync(org, "EMP013", morning.Id);
        var saves = host.UnitOfWork.SaveCount;
        var activity = host.ActivityLog.Entries.Count;

        var result = await AssignAsync([mia.Id, ben.Id], morning.Id, Today);

        Assert.Equal((0, 0, 2), (result.Assigned, result.Scheduled, result.Skipped));
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
        Assert.Equal(activity, host.ActivityLog.Entries.Count);
        Assert.Empty(Timeline.Items);
    }

    [Fact]
    public async Task A_failed_save_is_returned_and_writes_no_activity()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        var activity = host.ActivityLog.Entries.Count;
        host.UnitOfWork.FailNextSaveWith = AppError.Conflict("Somebody else changed it.");

        var result = await Assign([mia.Id], morning.Id, Today);

        ResultAssert.Failed(result, ErrorType.Conflict, "Somebody else changed it.");
        Assert.Equal(activity, host.ActivityLog.Entries.Count);
    }

    // ---- Activity ----

    [Fact]
    public async Task The_activity_entry_names_the_shift_and_the_moved_employees_by_code_never_by_name()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        var ben = await HireAsync(org, "EMP013");
        var skipped = await HireAsync(org, "EMP014", morning.Id);
        var general = await host.CreateShiftAsync();

        await AssignAsync([mia.Id, ben.Id, skipped.Id], morning.Id, Today);
        var today = host.ActivityLog.Entries[^1];
        await AssignAsync([mia.Id], general.Id, new DateOnly(2026, 12, 1));
        var later = host.ActivityLog.Entries[^1];

        Assert.Equal(ActivityCategories.Attendance, today.Category);
        Assert.Equal("Shift \"Morning\" assigned to EMP012, EMP013 from today", today.Message);
        Assert.Equal("Shift \"General Shift\" assigned to EMP012 from 2026-12-01", later.Message);
        Assert.All(host.ActivityLog.Messages, message =>
        {
            Assert.DoesNotContain("Mia", message, StringComparison.Ordinal);
            Assert.DoesNotContain("Hartley", message, StringComparison.Ordinal);
        });
    }

    [Fact]
    public async Task The_activity_entry_lists_ten_codes_and_counts_the_rest()
    {
        var (org, morning, _) = await SeedAsync();
        var ids = new List<int>();
        for (var number = 1; number <= 12; number++)
        {
            ids.Add((await HireAsync(org, $"EMP{number:000}")).Id);
        }

        await AssignAsync(ids, morning.Id, Today);

        Assert.Equal(
            "Shift \"Morning\" assigned to EMP001, EMP002, EMP003, EMP004, EMP005, EMP006, EMP007, EMP008, EMP009, EMP010 and 2 more from today",
            host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task Going_back_to_yesterdays_shift_on_the_same_day_keeps_the_original_since_date()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        var since = Today.AddDays(-20);
        host.Clock.Today = since;
        await AssignAsync([mia.Id], morning.Id, since);
        host.Clock.Today = Today;
        await AssignAsync([mia.Id], evening.Id, Today);

        var back = await AssignAsync([mia.Id], morning.Id, Today);

        Assert.Equal(1, back.Assigned);
        var row = Assert.Single(Timeline.Items);
        Assert.Equal((morning.Id, since), (row.ShiftId!.Value, row.EffectiveFrom));
        Assert.Equal(morning.Id, Stored(mia.Id).ShiftId);
        Assert.Equal(since, (await ListItemAsync(mia.Id)).ShiftSince);
    }

    [Fact]
    public async Task Recording_an_exit_cancels_the_scheduled_move()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        var ben = await HireAsync(org, "EMP013", morning.Id);
        await AssignAsync([mia.Id, ben.Id], evening.Id, Today.AddDays(10));

        await ExitAsync(mia.Id);

        var left = Assert.Single(Moves);
        Assert.Equal(ben.Id, left.EmployeeId);
        Assert.Equal(morning.Id, Stored(mia.Id).ShiftId);
    }

    // ---- The employee PUT goes through the same timeline ----

    [Fact]
    public async Task Changing_the_shift_in_the_employee_form_applies_today_and_keeps_a_scheduled_move()
    {
        var (org, morning, evening) = await SeedAsync();
        var night = await host.CreateShiftAsync(AttendanceFixtures.NewShift("NGT", "Night", AttendanceFixtures.At(22, 0), AttendanceFixtures.At(6, 0), night: true));
        var mia = await HireAsync(org, "EMP012", morning.Id);
        await AssignAsync([mia.Id], evening.Id, Today.AddDays(10));
        var current = ResultAssert.Succeeded(await host.GetEmployee(mia.Id));

        var updated = ResultAssert.Succeeded(await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(current) with { ShiftId = night.Id }));

        Assert.Equal(night.Id, updated.ShiftId);
        var row = Assert.Single(Moves, move => !move.IsPending);
        Assert.Equal(night.Id, row.ShiftId);
        Assert.Equal(Today, row.EffectiveFrom);
        Assert.Equal(Today, row.AppliedOn);
        var pending = Assert.Single(Moves, move => move.IsPending);
        Assert.Equal((evening.Id, Today.AddDays(10)), (pending.ShiftId!.Value, pending.EffectiveFrom));
        Assert.Equal(morning.Id, Assert.Single(Baselines).ShiftId);
    }

    [Fact]
    public async Task Saving_the_employee_form_without_a_shift_change_leaves_a_scheduled_move_alone()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        await AssignAsync([mia.Id], evening.Id, Today.AddDays(10));
        var current = ResultAssert.Succeeded(await host.GetEmployee(mia.Id));

        ResultAssert.Succeeded(await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(current) with { FirstName = "Mya" }));

        var pending = Assert.Single(Moves);
        Assert.True(pending.IsPending);
        Assert.Equal(evening.Id, pending.ShiftId);
        Assert.Equal(morning.Id, Stored(mia.Id).ShiftId);
    }

    [Fact]
    public async Task Clearing_the_shift_in_the_employee_form_writes_a_row_without_a_shift_for_today()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        var current = ResultAssert.Succeeded(await host.GetEmployee(mia.Id));

        var updated = ResultAssert.Succeeded(await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(current) with { ShiftId = null }));

        Assert.Null(updated.ShiftId);
        var row = Assert.Single(Moves);
        Assert.Null(row.ShiftId);
        Assert.Equal(Today, row.EffectiveFrom);
        Assert.Equal(morning.Id, Assert.Single(Baselines).ShiftId); // the days before today keep the shift
    }

    [Fact]
    public async Task A_second_change_in_the_employee_form_on_the_same_day_changes_todays_row()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        var first = ResultAssert.Succeeded(await host.UpdateEmployee(
            mia.Id, EmployeeFixtures.UpdateOf(ResultAssert.Succeeded(await host.GetEmployee(mia.Id))) with { ShiftId = morning.Id }));

        ResultAssert.Succeeded(await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(first) with { ShiftId = evening.Id }));

        var row = Assert.Single(Timeline.Items);
        Assert.Equal(evening.Id, row.ShiftId);
        Assert.Equal(Today, row.EffectiveFrom);
    }

    [Fact]
    public async Task The_employee_form_of_a_leaver_still_saves_but_cannot_change_the_shift()
    {
        // Behaviour introduced with the timeline (ChangeShift refuses leavers): before it, PUT changed a leaver's shift silently.
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        await ExitAsync(mia.Id);
        var current = ResultAssert.Succeeded(await host.GetEmployee(mia.Id));

        var shiftChange = await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(current) with { ShiftId = morning.Id });
        var otherChange = await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(current) with { FirstName = "Mya" });

        var refused = ResultAssert.FailedOnField(shiftChange, "shiftId");
        Assert.Equal("EMP012 has left.", refused.Message);
        Assert.Equal(["The shift of an employee who has left cannot be changed."], MessagesOn(refused, "shiftId"));
        Assert.True(otherChange.IsSuccess, otherChange.IsFailure ? otherChange.Error.Message : null);
        Assert.Null(Stored(mia.Id).ShiftId);
        Assert.Empty(Timeline.Items);
    }

    [Fact]
    public async Task A_refused_employee_form_change_writes_no_timeline_row()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        var current = ResultAssert.Succeeded(await host.GetEmployee(mia.Id));

        var result = await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(current) with { ShiftId = morning.Id, FirstName = " " });

        ResultAssert.FailedOnField(result, "firstName");
        Assert.Empty(Timeline.Items);
    }

    // ---- The list decorator: shiftSince, nextShiftId, nextShiftFrom ----

    private async Task<EmployeeListItemDto> ListItemAsync(int id)
    {
        var page = ResultAssert.Succeeded(await host.Get<IQueryHandler<EmployeeListItemDto, EmployeeFilter>>()
            .HandleAsync(new PageRequest<EmployeeFilter>(0, 50, null, null, new EmployeeFilter()), default));
        return page.Items.Single(item => item.Id == id);
    }

    [Fact]
    public async Task The_list_shows_no_since_and_no_next_move_without_a_timeline()
    {
        var (org, _, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");

        var item = await ListItemAsync(mia.Id);

        Assert.Null(item.ShiftSince);
        Assert.Null(item.NextShiftId);
        Assert.Null(item.NextShiftFrom);
        Assert.Empty(item.ScheduledShifts);
    }

    [Fact]
    public async Task The_list_shows_every_scheduled_move_earliest_first()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        await AssignAsync([mia.Id], morning.Id, Today.AddDays(20)); // already on it then: nothing to schedule
        await AssignAsync([mia.Id], evening.Id, Today.AddDays(10));
        await AssignAsync([mia.Id], morning.Id, Today.AddDays(20));

        var item = await ListItemAsync(mia.Id);

        Assert.Equal((evening.Id, Today.AddDays(10)), (item.NextShiftId!.Value, item.NextShiftFrom!.Value));
        Assert.Equal(
            [new ScheduledShiftDto(Today.AddDays(10), evening.Id, null, null), new ScheduledShiftDto(Today.AddDays(20), morning.Id, null, null)],
            item.ScheduledShifts);
    }

    // ---- Cancelling one scheduled move ----

    private Task<Result> Cancel(int employeeId, DateOnly from) =>
        host.Get<ICancelScheduledShiftHandler>().HandleAsync(employeeId, from, default);

    [Fact]
    public async Task Cancelling_a_scheduled_move_deletes_that_one_only_and_names_the_employee_by_code()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        var ben = await HireAsync(org, "EMP013", morning.Id);
        await AssignAsync([mia.Id, ben.Id], evening.Id, Today.AddDays(10));
        await AssignAsync([mia.Id], morning.Id, Today.AddDays(20));

        var result = await Cancel(mia.Id, Today.AddDays(10));

        Assert.True(result.IsSuccess);
        Assert.Equal(
            [(mia.Id, Today.AddDays(20)), (ben.Id, Today.AddDays(10))],
            Moves.OrderBy(row => row.EmployeeId).Select(row => (row.EmployeeId, row.EffectiveFrom)));
        Assert.Equal(morning.Id, Stored(mia.Id).ShiftId);
        Assert.Equal("Shift move of EMP012 from 2026-11-19 cancelled", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task Cancelling_a_move_that_is_not_scheduled_is_not_found_and_saves_nothing()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        await AssignAsync([mia.Id], evening.Id, Today); // applied today: history, not a scheduled move
        var saves = host.UnitOfWork.SaveCount;

        var applied = await Cancel(mia.Id, Today);
        var unknown = await Cancel(9999, Today.AddDays(10));

        ResultAssert.Failed(applied, ErrorType.NotFound, "No shift move is scheduled for 2026-11-09. Reload and try again.");
        ResultAssert.Failed(unknown, ErrorType.NotFound);
        Assert.Equal(evening.Id, Stored(mia.Id).ShiftId);
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
    }

    [Fact]
    public async Task Since_is_the_start_of_the_latest_applied_row_and_next_is_the_scheduled_row()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        var ben = await HireAsync(org, "EMP013");
        var night = await host.CreateShiftAsync(AttendanceFixtures.NewShift("NGT", "Night", AttendanceFixtures.At(22, 0), AttendanceFixtures.At(6, 0), night: true));

        host.Clock.Today = new DateOnly(2026, 10, 1);
        await AssignAsync([mia.Id, ben.Id], morning.Id, host.Clock.Today);
        host.Clock.Today = new DateOnly(2026, 10, 15);
        await AssignAsync([mia.Id], evening.Id, host.Clock.Today);
        host.Clock.Today = Today;
        await AssignAsync([mia.Id], night.Id, new DateOnly(2026, 12, 1));

        var miaItem = await ListItemAsync(mia.Id);
        var benItem = await ListItemAsync(ben.Id);

        Assert.Equal(evening.Id, miaItem.ShiftId);
        Assert.Equal(new DateOnly(2026, 10, 15), miaItem.ShiftSince);
        Assert.Equal(night.Id, miaItem.NextShiftId);
        Assert.Equal(new DateOnly(2026, 12, 1), miaItem.NextShiftFrom);
        Assert.Equal(new DateOnly(2026, 10, 1), benItem.ShiftSince);
        Assert.Null(benItem.NextShiftId);
        Assert.Null(benItem.NextShiftFrom);
    }

    [Fact]
    public async Task A_scheduled_row_is_never_since_even_once_its_date_has_passed_before_the_activator_ran()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        await AssignAsync([mia.Id], morning.Id, Today);
        await AssignAsync([mia.Id], evening.Id, Today.AddDays(1));

        host.Clock.Today = Today.AddDays(3); // the move is due, but nothing has applied it yet
        var item = await ListItemAsync(mia.Id);

        Assert.Equal(morning.Id, item.ShiftId);
        Assert.Equal(Today, item.ShiftSince);
        Assert.Equal(evening.Id, item.NextShiftId);
        Assert.Equal(Today.AddDays(1), item.NextShiftFrom);
    }

    [Fact]
    public async Task A_scheduled_removal_of_the_shift_shows_a_next_date_without_a_next_shift()
    {
        var (org, morning, _) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        await AssignAsync([mia.Id], morning.Id, Today);
        var current = ResultAssert.Succeeded(await host.GetEmployee(mia.Id));
        ResultAssert.Succeeded(await host.UpdateEmployee(mia.Id, EmployeeFixtures.UpdateOf(current) with { ShiftId = null }));

        var item = await ListItemAsync(mia.Id);

        Assert.Null(item.ShiftId);
        Assert.Equal(Today, item.ShiftSince);
        Assert.Null(item.NextShiftFrom);
    }

    // ---- withoutShift ----

    [Fact]
    public async Task WithoutShift_true_lists_only_employees_without_a_shift_and_false_or_null_filters_nothing()
    {
        var (org, morning, _) = await SeedAsync();
        var none = await HireAsync(org, "EMP012");
        await HireAsync(org, "EMP013", morning.Id);
        var query = host.Get<IQueryHandler<EmployeeListItemDto, EmployeeFilter>>();

        var without = ResultAssert.Succeeded(await query.HandleAsync(new PageRequest<EmployeeFilter>(0, 10, null, null, new EmployeeFilter(WithoutShift: true)), default));
        var notSet = ResultAssert.Succeeded(await query.HandleAsync(new PageRequest<EmployeeFilter>(0, 10, null, null, new EmployeeFilter(WithoutShift: false)), default));
        var nothing = ResultAssert.Succeeded(await query.HandleAsync(new PageRequest<EmployeeFilter>(0, 10, null, null, new EmployeeFilter()), default));
        var contradiction = ResultAssert.Succeeded(await query.HandleAsync(new PageRequest<EmployeeFilter>(0, 10, null, null, new EmployeeFilter(ShiftId: morning.Id, WithoutShift: true)), default));

        Assert.Equal(1, without.Total);
        Assert.Equal(none.Id, Assert.Single(without.Items).Id);
        Assert.Equal(2, notSet.Total);
        Assert.Equal(2, nothing.Total);
        Assert.Equal(0, contradiction.Total);
    }

    // ---- Deleting ----

    [Fact]
    public async Task A_shift_that_only_a_scheduled_move_uses_cannot_be_deleted()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012", morning.Id);
        await AssignAsync([mia.Id], evening.Id, Today.AddDays(5));

        var result = await host.Get<IDeleteHandler<ShiftDto>>().HandleAsync(evening.Id, Requests.Version(evening.RowVersion), default);

        var error = ResultAssert.Failed(result, ErrorType.Conflict);
        Assert.Equal("\"Evening\" cannot be deleted because it is used by 1 shift assignment(s). Deactivate it instead.", error.Message);
    }

    [Fact]
    public async Task A_shift_kept_only_in_the_timeline_history_cannot_be_deleted()
    {
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        host.Clock.Today = Today.AddDays(-7);
        await AssignAsync([mia.Id], morning.Id, host.Clock.Today);
        host.Clock.Today = Today;
        await AssignAsync([mia.Id], evening.Id, Today);
        Assert.Equal(0, host.Repository<Employee>().Items.Count(employee => employee.ShiftId == morning.Id));

        var result = await host.Get<IDeleteHandler<ShiftDto>>().HandleAsync(morning.Id, Requests.Version(morning.RowVersion), default);

        Assert.Contains("1 shift assignment(s)", ResultAssert.Failed(result, ErrorType.Conflict).Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_employee_with_a_shift_timeline_can_still_be_deleted()
    {
        // The timeline rows belong to the employee (the database cascades them); they never block the delete.
        var (org, morning, evening) = await SeedAsync();
        var mia = await HireAsync(org, "EMP012");
        await AssignAsync([mia.Id], morning.Id, Today);
        await AssignAsync([mia.Id], evening.Id, Today.AddDays(5));
        var current = ResultAssert.Succeeded(await host.GetEmployee(mia.Id));

        var result = await host.Get<IDeleteHandler<EmployeeDto>>().HandleAsync(mia.Id, Requests.Version(current.RowVersion), default);

        Assert.True(result.IsSuccess, result.IsFailure ? result.Error.Message : null);
    }
}
