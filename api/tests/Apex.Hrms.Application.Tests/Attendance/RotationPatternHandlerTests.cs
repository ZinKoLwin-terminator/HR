using Apex.Hrms.Application.Attendance.Rotations;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using static Apex.Hrms.Application.Tests.Fakes.AttendanceFixtures;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>
/// Rotation patterns (<c>/api/rotation-patterns</c>) and employees on a rotation, through the real handlers: the pattern rules,
/// the in-use rules, assigning a rotation, and how punches and the schedule read the cycle. Today is Monday 2026-11-09. The
/// four-on-two-off pattern anchored on Monday works Monday to Thursday, is off on Friday and Saturday, and works again on Sunday.
/// </summary>
public sealed class RotationPatternHandlerTests : IDisposable
{
    private static readonly DateOnly Friday = Monday.AddDays(4);
    private static readonly DateOnly Sunday = Monday.AddDays(6);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private static RotationPatternStepRequest Step(int? shiftId, int days) => new(shiftId, days);

    private static RotationPatternCreateRequest NewPattern(string code, params RotationPatternStepRequest?[] steps) =>
        new(code, $"Pattern {code}", "#3f6fd8", "Active", steps);

    private Task<Result<RotationPatternDto>> Create(RotationPatternCreateRequest request) =>
        host.Get<ICreateHandler<RotationPatternCreateRequest, RotationPatternDto>>().HandleAsync(request, default);

    private async Task<RotationPatternDto> CreateAsync(RotationPatternCreateRequest request) => ResultAssert.Succeeded(await Create(request));

    private async Task<RotationPatternDto> FourOnTwoOffAsync(int shiftId) =>
        await CreateAsync(NewPattern("4ON2OFF", Step(shiftId, 4), Step(null, 2)));

    private Task<Result<RotationPatternDto>> Update(RotationPatternDto current, string? name = null, params RotationPatternStepRequest?[] steps) =>
        host.Get<IUpdateHandler<RotationPatternUpdateRequest, RotationPatternDto>>().HandleAsync(
            current.Id,
            new RotationPatternUpdateRequest(
                current.Code,
                name ?? current.Name,
                current.Color,
                steps.Length == 0 ? [.. current.Steps.Select(step => new RotationPatternStepRequest(step.ShiftId, step.Days))] : steps,
                Requests.Version(current.RowVersion)),
            default);

    private async Task<RotationPatternDto> GetAsync(int id) =>
        ResultAssert.Succeeded(await host.Get<IGetByIdHandler<RotationPatternDto>>().HandleAsync(id, default));

    private Task<Result<ShiftAssignmentResultDto>> AssignRotation(int employeeId, int patternId, DateOnly from, DateOnly? anchor = null) =>
        host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([employeeId], null, from, patternId, anchor), default);

    private async Task<(OrgSeed Org, ShiftDto Shift, EmployeeDto Employee, RotationPatternDto Pattern)> SeedRotationAsync()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", shift.Id);
        var pattern = await FourOnTwoOffAsync(shift.Id);
        ResultAssert.Succeeded(await AssignRotation(employee.Id, pattern.Id, Monday));
        return (org, shift, employee, pattern);
    }

    // ---- Patterns ----

    [Fact]
    public async Task A_pattern_is_created_with_its_steps_in_order_and_its_cycle_length()
    {
        var shift = await host.CreateShiftAsync();

        var pattern = await FourOnTwoOffAsync(shift.Id);

        Assert.Equal(("4ON2OFF", "Pattern 4ON2OFF", "#3f6fd8", "Active"), (pattern.Code, pattern.Name, pattern.Color, pattern.Status));
        Assert.Equal([new RotationPatternStepDto(1, shift.Id, 4), new RotationPatternStepDto(2, null, 2)], pattern.Steps);
        Assert.Equal(6, pattern.CycleDays);
        Assert.False(pattern.InUse);
        Assert.Equal("Rotation pattern \"Pattern 4ON2OFF\" created", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_pattern_code_must_be_unique()
    {
        var shift = await host.CreateShiftAsync();
        await FourOnTwoOffAsync(shift.Id);

        var duplicate = await Create(NewPattern("4ON2OFF", Step(shift.Id, 1)));

        Assert.Equal(["This code is already used."], ResultAssert.FailedOnField(duplicate, "code").FieldErrors!["code"]);
    }

    [Fact]
    public async Task Every_step_shift_must_exist_and_be_active()
    {
        var shift = await host.CreateShiftAsync();
        var off = ResultAssert.Succeeded(await host.Command<DeactivateCommand, ShiftDto>(new DeactivateCommand(shift.Id, Requests.Version(shift.RowVersion))));

        var inactive = await Create(NewPattern("ROT1", Step(off.Id, 3)));
        var unknown = await Create(NewPattern("ROT2", Step(9999, 3)));

        Assert.Equal(["Choose an active shift."], ResultAssert.FailedOnField(inactive, "steps").FieldErrors!["steps"]);
        Assert.Equal(["Choose an active shift."], ResultAssert.FailedOnField(unknown, "steps").FieldErrors!["steps"]);
    }

    [Fact]
    public async Task The_step_rules_are_validation_errors_on_steps()
    {
        var shift = await host.CreateShiftAsync();

        ResultAssert.FailedOnField(await Create(NewPattern("ROT1")), "steps");
        ResultAssert.FailedOnField(await Create(NewPattern("ROT1", Step(null, 3))), "steps");
        ResultAssert.FailedOnField(await Create(NewPattern("ROT1", Step(shift.Id, 91))), "steps");
        ResultAssert.FailedOnField(await Create(NewPattern("ROT1", [null])), "steps");
        ResultAssert.FailedOnField(await Create(new RotationPatternCreateRequest("ROT1", "Name", "#3f6fd8", "Active", null)), "steps");
    }

    [Fact]
    public async Task A_pattern_that_is_not_in_use_can_change_its_steps()
    {
        var shift = await host.CreateShiftAsync();
        var pattern = await FourOnTwoOffAsync(shift.Id);

        var updated = ResultAssert.Succeeded(await Update(pattern, null, Step(shift.Id, 5), Step(null, 2)));

        Assert.Equal(7, updated.CycleDays);
        Assert.Equal("Rotation pattern \"Pattern 4ON2OFF\" updated", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_pattern_in_use_keeps_its_steps_but_can_be_renamed_and_cannot_be_deleted()
    {
        var (_, shift, _, pattern) = await SeedRotationAsync();
        var current = await GetAsync(pattern.Id);
        Assert.True(current.InUse);

        var steps = await Update(current, null, Step(shift.Id, 5), Step(null, 2));
        var renamed = ResultAssert.Succeeded(await Update(current, "Four on, two off"));
        var deleted = await host.Get<IDeleteHandler<RotationPatternDto>>().HandleAsync(pattern.Id, Requests.Version(renamed.RowVersion), default);

        ResultAssert.Failed(steps, ErrorType.Conflict, RotationPattern.InUseStepsMessage);
        Assert.Equal(("Four on, two off", true), (renamed.Name, renamed.InUse));
        ResultAssert.Failed(deleted, ErrorType.Conflict, "This rotation pattern is in use and cannot be deleted. Deactivate it instead.");
    }

    [Fact]
    public async Task An_unused_pattern_can_be_deleted_and_the_list_says_which_are_in_use()
    {
        var (_, shift, _, used) = await SeedRotationAsync();
        var unused = await CreateAsync(NewPattern("SPARE", Step(shift.Id, 1)));

        var all = ResultAssert.Succeeded(await host.Get<IGetAllHandler<RotationPatternDto>>().HandleAsync(default));
        var page = ResultAssert.Succeeded(await host.Get<IQueryHandler<RotationPatternDto, RotationPatternFilter>>().HandleAsync(
            new PageRequest<RotationPatternFilter>(0, 50, null, null, new RotationPatternFilter()), default));

        Assert.Equal([(used.Id, true), (unused.Id, false)], all.OrderBy(item => item.Id).Select(item => (item.Id, item.InUse)));
        Assert.Equal([(used.Id, true), (unused.Id, false)], page.Items.OrderBy(item => item.Id).Select(item => (item.Id, item.InUse)));
        Assert.True((await host.Get<IDeleteHandler<RotationPatternDto>>().HandleAsync(unused.Id, Requests.Version(unused.RowVersion), default)).IsSuccess);
        Assert.Equal("Rotation pattern \"Pattern SPARE\" deleted", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_delete_that_loses_the_race_to_an_assignment_answers_with_the_delete_message()
    {
        var shift = await host.CreateShiftAsync();
        var pattern = await FourOnTwoOffAsync(shift.Id);
        var other = await CreateAsync(NewPattern("SPARE", Step(shift.Id, 1)));

        // The step trigger (51201) refused the save: a timeline row naming the pattern was added after the in-use check.
        host.UnitOfWork.FailNextSaveWith = AppError.Conflict(RotationPattern.InUseStepsMessage);
        var raced = await host.Get<IDeleteHandler<RotationPatternDto>>().HandleAsync(pattern.Id, Requests.Version(pattern.RowVersion), default);

        // Any other conflict (a stale row version, for example) is passed through.
        host.UnitOfWork.FailNextSaveWith = AppError.Conflict("The record changed.");
        var stale = await host.Get<IDeleteHandler<RotationPatternDto>>().HandleAsync(other.Id, Requests.Version(other.RowVersion), default);

        ResultAssert.Failed(raced, ErrorType.Conflict, "This rotation pattern is in use and cannot be deleted. Deactivate it instead.");
        ResultAssert.Failed(stale, ErrorType.Conflict, "The record changed.");
    }

    [Fact]
    public async Task A_pattern_is_deactivated_and_activated_with_an_activity_entry()
    {
        var shift = await host.CreateShiftAsync();
        var pattern = await FourOnTwoOffAsync(shift.Id);

        var off = ResultAssert.Succeeded(await host.Command<DeactivateCommand, RotationPatternDto>(new DeactivateCommand(pattern.Id, Requests.Version(pattern.RowVersion))));
        Assert.Equal("Rotation pattern \"Pattern 4ON2OFF\" deactivated", host.ActivityLog.LastMessage);
        var on = ResultAssert.Succeeded(await host.Command<ActivateCommand, RotationPatternDto>(new ActivateCommand(pattern.Id, Requests.Version(off.RowVersion))));

        Assert.Equal(("Inactive", "Active"), (off.Status, on.Status));
        Assert.Equal("Rotation pattern \"Pattern 4ON2OFF\" activated", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_shift_that_a_pattern_step_uses_cannot_be_deleted()
    {
        var shift = await host.CreateShiftAsync();
        await FourOnTwoOffAsync(shift.Id);

        var result = await host.Get<IDeleteHandler<ShiftDto>>().HandleAsync(shift.Id, Requests.Version(shift.RowVersion), default);

        var error = ResultAssert.Failed(result, ErrorType.Conflict);
        Assert.Contains("1 rotation pattern(s)", error.Message, StringComparison.Ordinal);
    }

    // ---- Assigning a rotation ----

    [Fact]
    public async Task Assigning_a_rotation_today_stores_it_and_sets_the_first_working_shift()
    {
        var org = await host.SeedOrgAsync();
        var morning = await host.CreateShiftAsync();
        var evening = await host.CreateShiftAsync(NewShift("EVE", "Evening Shift", At(14, 0), At(22, 0)));
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", morning.Id);
        var pattern = await CreateAsync(NewPattern("EVE2OFF1", Step(null, 1), Step(evening.Id, 2)));

        var result = ResultAssert.Succeeded(await AssignRotation(employee.Id, pattern.Id, Monday, Monday.AddDays(-1)));

        Assert.Equal((null, pattern.Id, Monday.AddDays(-1), Monday, 1, 0, 0), (result.ShiftId, result.RotationPatternId, result.RotationAnchorDate, result.EffectiveFrom, result.Assigned, result.Scheduled, result.Skipped));
        Assert.Equal(evening.Id, host.Repository<Employee>().Items.Single(item => item.Id == employee.Id).ShiftId);
        var row = host.Repository<EmployeeShiftAssignment>().Items.Single(item => item.EmployeeId == employee.Id && item.RotationPatternId != null);
        Assert.Equal((null, Monday.AddDays(-1), Monday, Monday), (row.ShiftId, row.RotationAnchorDate, row.EffectiveFrom, row.AppliedOn));
        Assert.Equal($"Rotation \"Pattern EVE2OFF1\" assigned to {employee.EmployeeCode} from today", host.ActivityLog.LastMessage);

        // The same rotation and cycle start again changes nothing.
        Assert.Equal(1, ResultAssert.Succeeded(await AssignRotation(employee.Id, pattern.Id, Monday, Monday.AddDays(-1))).Skipped);
    }

    [Fact]
    public async Task The_cycle_start_defaults_to_the_start_date_and_a_later_rotation_is_scheduled()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", shift.Id);
        var pattern = await FourOnTwoOffAsync(shift.Id);
        var from = Monday.AddDays(7);

        var result = ResultAssert.Succeeded(await AssignRotation(employee.Id, pattern.Id, from));

        Assert.Equal((from, 1), (result.RotationAnchorDate, result.Scheduled));
        Assert.Equal($"Rotation \"Pattern 4ON2OFF\" assigned to {employee.EmployeeCode} from {from:yyyy-MM-dd}", host.ActivityLog.LastMessage);
        var item = Assert.Single(ResultAssert.Succeeded(await host.Get<IQueryHandler<EmployeeListItemDto, EmployeeFilter>>()
            .HandleAsync(new PageRequest<EmployeeFilter>(0, 50, null, null, new EmployeeFilter()), default)).Items, entry => entry.Id == employee.Id);
        Assert.Equal((null, null, pattern.Id, from), (item.RotationPatternId, item.RotationAnchorDate, item.NextRotationPatternId, item.NextRotationAnchorDate));
        Assert.Equal((null, from), (item.NextShiftId, item.NextShiftFrom));
    }

    [Fact]
    public async Task The_employee_list_shows_the_rotation_in_force()
    {
        var (_, shift, employee, pattern) = await SeedRotationAsync();

        var item = Assert.Single(ResultAssert.Succeeded(await host.Get<IQueryHandler<EmployeeListItemDto, EmployeeFilter>>()
            .HandleAsync(new PageRequest<EmployeeFilter>(0, 50, null, null, new EmployeeFilter()), default)).Items, entry => entry.Id == employee.Id);

        Assert.Equal((shift.Id, pattern.Id, Monday, Monday), (item.ShiftId, item.RotationPatternId, item.RotationAnchorDate, item.ShiftSince));
        Assert.Null(item.NextRotationPatternId);
    }

    [Fact]
    public async Task An_inactive_or_unknown_pattern_and_a_shift_with_a_rotation_are_refused()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", shift.Id);
        var pattern = await FourOnTwoOffAsync(shift.Id);
        ResultAssert.Succeeded(await host.Command<DeactivateCommand, RotationPatternDto>(new DeactivateCommand(pattern.Id, Requests.Version(pattern.RowVersion))));

        var inactive = await AssignRotation(employee.Id, pattern.Id, Monday);
        var unknown = await AssignRotation(employee.Id, 9999, Monday);
        var both = await host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([employee.Id], shift.Id, Monday, pattern.Id, null), default);
        var anchorOnly = await host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([employee.Id], shift.Id, Monday, null, Monday), default);
        var lateAnchor = await AssignRotation(employee.Id, pattern.Id, Monday, Monday.AddDays(1));
        var oldAnchor = await AssignRotation(employee.Id, pattern.Id, Monday, Monday.AddDays(-367));

        Assert.Equal(["Choose an active rotation."], ResultAssert.FailedOnField(inactive, "rotationPatternId").FieldErrors!["rotationPatternId"]);
        Assert.Equal(["Choose an active rotation."], ResultAssert.FailedOnField(unknown, "rotationPatternId").FieldErrors!["rotationPatternId"]);
        Assert.Equal(["Choose a shift or a rotation."], ResultAssert.FailedOnField(both, "shiftId").FieldErrors!["shiftId"]);
        Assert.Equal(["Only a rotation has a cycle start."], ResultAssert.FailedOnField(anchorOnly, "rotationAnchorDate").FieldErrors!["rotationAnchorDate"]);
        Assert.Equal(["The cycle start cannot be after the start date."], ResultAssert.FailedOnField(lateAnchor, "rotationAnchorDate").FieldErrors!["rotationAnchorDate"]);
        Assert.Equal(["The cycle start can be at most 366 days before the start date."], ResultAssert.FailedOnField(oldAnchor, "rotationAnchorDate").FieldErrors!["rotationAnchorDate"]);
        Assert.DoesNotContain(host.Repository<EmployeeShiftAssignment>().Items, row => row.EmployeeId == employee.Id);
    }

    // ---- Punches and the schedule on a rotation ----

    [Fact]
    public async Task A_punch_on_a_day_off_of_the_cycle_is_present_like_a_weekend()
    {
        var (_, _, employee, _) = await SeedRotationAsync();
        host.Clock.Today = Friday;

        var record = await host.PunchAsync(employee.Id, "CheckIn", 9, 40);

        Assert.Equal(("Present", 0, "Worked on a weekend"), (record.Status, record.LateMinutes, record.Remarks));
    }

    [Fact]
    public async Task A_working_sunday_of_the_cycle_counts_late_arrival()
    {
        var (_, shift, employee, _) = await SeedRotationAsync();
        host.Clock.Today = Sunday;

        var record = await host.PunchAsync(employee.Id, "CheckIn", 9, 40);

        Assert.Equal((Sunday, shift.Id, "Late", 40), (record.Date, record.ShiftId, record.Status, record.LateMinutes));
    }

    [Fact]
    public async Task A_check_in_after_midnight_on_a_day_off_belongs_to_the_night_step_before()
    {
        var org = await host.SeedOrgAsync();
        var night = await host.CreateShiftAsync(NewShift("NIGHT", "Night Shift", At(22, 0), At(6, 0), night: true));
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", night.Id);
        var pattern = await CreateAsync(NewPattern("N1OFF1", Step(night.Id, 1), Step(null, 1)));
        ResultAssert.Succeeded(await AssignRotation(employee.Id, pattern.Id, Monday));
        host.Clock.Today = Monday.AddDays(1); // Tuesday: a day off of the cycle

        var record = await host.PunchAsync(employee.Id, "CheckIn", 0, 30);

        Assert.Equal((Monday, night.Id, "Late", 150), (record.Date, record.ShiftId, record.Status, record.LateMinutes));
        Assert.Equal(record.Id, (await host.PunchAsync(employee.Id, "CheckOut", 6, 0)).Id);
    }

    [Fact]
    public async Task A_check_in_after_midnight_after_a_day_off_belongs_to_today()
    {
        var org = await host.SeedOrgAsync();
        var night = await host.CreateShiftAsync(NewShift("NIGHT", "Night Shift", At(22, 0), At(6, 0), night: true));
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", night.Id);
        var pattern = await CreateAsync(NewPattern("N1OFF1", Step(night.Id, 1), Step(null, 1)));
        ResultAssert.Succeeded(await AssignRotation(employee.Id, pattern.Id, Monday));
        host.Clock.Today = Monday.AddDays(2); // Wednesday: yesterday was a day off

        var record = await host.PunchAsync(employee.Id, "CheckIn", 0, 30);

        Assert.Equal(Monday.AddDays(2), record.Date);
    }

    [Fact]
    public async Task The_schedule_shows_the_cycle_with_days_off_that_name_no_shift()
    {
        var (_, shift, employee, _) = await SeedRotationAsync();

        var week = ResultAssert.Succeeded(await host.Get<IWorkScheduleHandler>().HandleAsync(new WorkScheduleRequest(Monday), default));

        var row = Assert.Single(week.Rows, item => item.EmployeeId == employee.Id);
        Assert.Equal(["Shift", "Shift", "Shift", "Shift", "Off", "Off", "Shift"], row.Cells.Select(cell => cell.Kind));
        Assert.Equal(new ScheduleCellDto(Friday, "Off", "Off"), row.Cells[4]);
        Assert.Equal(new ScheduleCellDto(Sunday, "Shift", "09:00–18:00", shift.Id), row.Cells[6]);
        Assert.Equal([shift.Id], row.ShiftIds);
    }
}
