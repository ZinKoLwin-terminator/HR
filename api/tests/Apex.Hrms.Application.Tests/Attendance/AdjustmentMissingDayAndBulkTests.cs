using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using static Apex.Hrms.Application.Tests.Fakes.AttendanceFixtures;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>
/// Adjustment requests for a day without an attendance record (no punch at all), the employment period rule, and
/// <c>POST /api/attendance-adjustments/bulk</c>. Today is Monday 2026-11-09; Friday is 2026-11-06 and Saturday 2026-11-07.
/// </summary>
public sealed class AdjustmentMissingDayAndBulkTests : IDisposable
{
    private static readonly DateOnly Friday = Monday.AddDays(-3);

    private static readonly DateOnly LastSaturday = Monday.AddDays(-2);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private InMemoryRepository<AttendanceRecord> Records => host.Repository<AttendanceRecord>();

    private InMemoryRepository<AttendanceAdjustment> Adjustments => host.Repository<AttendanceAdjustment>();

    private async Task<(OrgSeed Org, EmployeeDto Employee, ShiftDto Shift)> SeedWorkerAsync()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", shift.Id);
        return (org, employee, shift);
    }

    private Task<EmployeeDto> HireAsync(OrgSeed org, string email, int shiftId, DateOnly? joined = null) =>
        host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, email: email) with
        {
            ShiftId = shiftId,
            JoiningDate = joined ?? new DateOnly(2024, 3, 1),
        });

    private async Task ExitAsync(int employeeId, DateOnly exitDate)
    {
        var current = ResultAssert.Succeeded(await host.GetEmployee(employeeId));
        ResultAssert.Succeeded(await host.Command<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(employeeId, Requests.Version(current.RowVersion), exitDate, "Resigned")));
    }

    private async Task ApproveLeaveAsync(int employeeId, DateOnly date)
    {
        var type = await host.CreateTypeAsync();
        var leave = await host.SubmittedAsync(LeaveFixtures.NewApplication(employeeId, type.Id, date));
        ResultAssert.Succeeded(await host.Approve(leave));
    }

    private AttendanceRecord RecordOf(int employeeId, DateOnly date) =>
        Records.Items.Single(record => record.EmployeeId == employeeId && record.Date == date);

    // ---- A single request for a day without a record ----

    [Fact]
    public async Task A_day_without_a_record_can_be_requested_with_both_times()
    {
        var (_, employee, _) = await SeedWorkerAsync();

        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Friday, At(9, 0), At(18, 0)));

        Assert.Equal("Pending", adjustment.Status);
        Assert.Null(adjustment.CurrentCheckIn);
        Assert.Null(adjustment.CurrentCheckOut);
        Assert.Equal(At(9, 0), adjustment.RequestedCheckIn);
        Assert.Equal(At(18, 0), adjustment.RequestedCheckOut);
        Assert.Empty(Records.Items);
    }

    [Fact]
    public async Task Today_without_a_record_may_leave_the_check_out_to_the_punch()
    {
        var (_, employee, _) = await SeedWorkerAsync();

        var noCheckIn = await host.CreateAdjustment(employee.Id, Monday, checkOut: At(18, 0));
        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Monday, At(9, 0)));

        ResultAssert.FailedOnField(noCheckIn, "requestedCheckIn", "Today has no attendance record yet: enter the check-in time.");
        Assert.Equal(At(9, 0), adjustment.RequestedCheckIn);
        Assert.Null(adjustment.RequestedCheckOut);

        // Approved during the day: the record opens with the check-in, and the check-out punch completes it.
        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));
        var record = RecordOf(employee.Id, Monday);
        Assert.Equal(At(9, 0), record.CheckIn);
        Assert.Null(record.CheckOut);
        Assert.Equal(AttendanceStatus.Present, record.Status);

        await host.PunchAsync(employee.Id, "CheckOut", 18, 0);
        Assert.Equal(At(18, 0), RecordOf(employee.Id, Monday).CheckOut);
        Assert.True(RecordOf(employee.Id, Monday).WorkedMinutes > 0);
    }

    [Fact]
    public async Task A_past_day_without_a_record_needs_both_times()
    {
        var (_, employee, _) = await SeedWorkerAsync();

        var onlyCheckIn = await host.CreateAdjustment(employee.Id, Friday, At(9, 0));
        var onlyStatus = await host.CreateAdjustment(employee.Id, Friday, status: "Present");

        var error = ResultAssert.FailedOnField(onlyCheckIn, "requestedCheckOut", "A day without an attendance record needs both a check-in and a check-out time.");
        Assert.Equal(["Enter the check-out time: this date has no attendance record."], error.FieldErrors!["requestedCheckOut"]);
        var both = ResultAssert.FailedOnField(onlyStatus, "requestedCheckIn", "A day without an attendance record needs both a check-in and a check-out time.");
        Assert.Equal(["Enter the check-in time: this date has no attendance record."], both.FieldErrors!["requestedCheckIn"]);
        Assert.Equal(["Enter the check-out time: this date has no attendance record."], both.FieldErrors["requestedCheckOut"]);
        Assert.Empty(Adjustments.Items);
    }

    [Fact]
    public async Task A_day_of_approved_leave_without_a_record_cannot_be_requested()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await ApproveLeaveAsync(employee.Id, Monday);

        var result = await host.CreateAdjustment(employee.Id, Monday, At(9, 0), At(18, 0));

        var error = ResultAssert.FailedOnField(result, "date", "The employee is on approved leave on this date.");
        Assert.Equal(["This date is approved leave."], error.FieldErrors!["date"]);
    }

    [Fact]
    public async Task A_date_before_joining_or_after_the_exit_is_refused_with_or_without_a_record()
    {
        var (org, employee, shift) = await SeedWorkerAsync();
        var newcomer = await HireAsync(org, "ben@example.test", shift.Id, joined: Monday);
        await host.PunchAsync(employee.Id, "CheckIn", 9, 0);
        await ExitAsync(employee.Id, Friday);

        var beforeJoining = await host.CreateAdjustment(newcomer.Id, Friday, At(9, 0), At(18, 0));
        var afterExitWithRecord = await host.CreateAdjustment(employee.Id, Monday, status: "Present");

        foreach (var result in new[] { beforeJoining, afterExitWithRecord })
        {
            var error = ResultAssert.FailedOnField(result, "date", "The employee was not employed on this date.");
            Assert.Equal(["Choose a date within the employment period."], error.FieldErrors!["date"]);
        }

        ResultAssert.Succeeded(await host.CreateAdjustment(newcomer.Id, Monday, At(9, 0), At(18, 0)));
        ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Friday, At(9, 0), At(18, 0)));
    }

    [Fact]
    public async Task A_future_date_is_still_refused_before_the_employment_period()
    {
        var (org, _, shift) = await SeedWorkerAsync();
        var newcomer = await HireAsync(org, "ben@example.test", shift.Id, joined: Monday.AddDays(7));

        ResultAssert.FailedOnField(await host.CreateAdjustment(newcomer.Id, Monday.AddDays(1), At(9, 0), At(18, 0)), "date", "The date cannot be in the future.");
    }

    [Fact]
    public async Task A_day_without_a_record_keeps_the_check_out_after_the_check_in_by_the_shift_in_force_on_that_date()
    {
        var org = await host.SeedOrgAsync();
        var day = await host.CreateShiftAsync(NewShift("DAY", "Day"));
        var night = await host.CreateShiftAsync(NewShift("NGT", "Night", At(22, 0), At(6, 0), night: true));
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", day.Id);
        // Night shift from Monday 2 November, back to the day shift from today: Thursday 5 November was a night shift.
        host.Clock.Today = Monday.AddDays(-7);
        ResultAssert.Succeeded(await host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([employee.Id], night.Id, Monday.AddDays(-7)), default));
        host.Clock.Today = Monday;
        ResultAssert.Succeeded(await host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([employee.Id], day.Id, Monday), default));

        var thursday = await host.CreateAdjustment(employee.Id, Monday.AddDays(-4), At(22, 0), At(6, 0));
        var today = await host.CreateAdjustment(employee.Id, Monday, At(22, 0), At(6, 0));

        ResultAssert.Succeeded(thursday);
        ResultAssert.FailedOnField(today, "requestedCheckOut", "The check-out time must be after the check-in time.");
    }

    // ---- Approving a request for a day without a record ----

    [Fact]
    public async Task Approving_a_request_for_a_day_without_a_record_opens_the_record_and_derives_it()
    {
        var (_, employee, shift) = await SeedWorkerAsync();
        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Friday, At(9, 40), At(18, 0)));

        var approved = ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        Assert.Equal("Approved", approved.Status);
        var record = RecordOf(employee.Id, Friday);
        Assert.Equal(shift.Id, record.ShiftId);
        Assert.Equal(At(9, 40), record.CheckIn);
        Assert.Equal(At(18, 0), record.CheckOut);
        Assert.Equal(AttendanceStatus.Late, record.Status);
        Assert.Equal(40, record.LateMinutes);
        Assert.Equal((AttendanceSource.Manual, AttendanceSource.Manual), (record.CheckInSource!.Value, record.CheckOutSource!.Value));
        Assert.True(record.IsAdjusted);
        Assert.Equal($"Adjusted (ADJ-{adjustment.Id:0000})", record.Remarks);
    }

    [Fact]
    public async Task Approving_a_request_for_a_weekend_without_a_record_makes_it_a_worked_day_off()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, LastSaturday, At(10, 0), At(14, 0)));

        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        var record = RecordOf(employee.Id, LastSaturday);
        Assert.Equal(AttendanceStatus.Present, record.Status);
        Assert.Equal(0, record.LateMinutes);
        Assert.Equal(0, record.EarlyLeaveMinutes);
        Assert.Equal((AttendanceSource.Manual, AttendanceSource.Manual), (record.CheckInSource!.Value, record.CheckOutSource!.Value));
    }

    [Fact]
    public async Task A_requested_status_wins_on_a_record_opened_by_approval()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Friday, At(9, 0), At(13, 0), "Half Day"));

        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        Assert.Equal(AttendanceStatus.HalfDay, RecordOf(employee.Id, Friday).Status);
    }

    [Fact]
    public async Task Approval_is_refused_when_the_day_became_approved_leave()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Monday, At(9, 0), At(18, 0)));
        await ApproveLeaveAsync(employee.Id, Monday);

        var result = await host.ApproveAdjustment(adjustment);

        ResultAssert.Failed(result, ErrorType.Conflict, "The employee is on approved leave on this date.");
        Assert.Empty(Records.Items);
        Assert.Equal(ApprovalStatus.Pending, Adjustments.Items.Single().Status);
    }

    [Fact]
    public async Task Approval_is_refused_when_the_record_of_a_status_only_request_is_gone()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var punched = await host.PunchAsync(employee.Id, "CheckIn", 9, 0);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, status: "Half Day");
        Records.Remove(Records.Items.Single(record => record.Id == punched.Id));
        await host.UnitOfWork.SaveChangesAsync(default);

        var result = await host.ApproveAdjustment(adjustment);

        ResultAssert.Failed(result, ErrorType.Conflict, "The attendance record of this request no longer exists.");
        Assert.Empty(Records.Items);
    }

    [Fact]
    public async Task A_check_in_punched_after_a_request_for_a_day_without_a_record_wins_over_the_requested_one()
    {
        // Filed at 10:00 for a day nobody had punched yet; the employee then punched in at 09:40.
        var (_, employee, _) = await SeedWorkerAsync();
        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Monday, At(9, 0), At(18, 0)));
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);

        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        var record = Assert.Single(Records.Items);
        Assert.Equal(At(9, 40), record.CheckIn);
        Assert.Equal(At(18, 0), record.CheckOut);
        Assert.Equal(AttendanceStatus.Late, record.Status);
        Assert.Equal(40, record.LateMinutes);
        // The punched check-in stays as it was; the requested check-out is the adjustment's.
        Assert.Equal((AttendanceSource.Web, AttendanceSource.Manual), (record.CheckInSource!.Value, record.CheckOutSource!.Value));
    }

    [Fact]
    public async Task A_check_out_punched_after_a_request_for_the_missing_check_out_wins_and_the_request_is_still_approved()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 0);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkOut: At(18, 0));
        Assert.Null(adjustment.CurrentCheckOut);
        await host.PunchAsync(employee.Id, "CheckOut", 17, 30);

        var approved = ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        Assert.Equal("Approved", approved.Status);
        var record = Assert.Single(Records.Items);
        Assert.Equal(At(9, 0), record.CheckIn);
        Assert.Equal(At(17, 30), record.CheckOut);
        // Nothing was left to apply, so the record keeps what the punches made.
        Assert.Equal((AttendanceSource.Web, AttendanceSource.Web), (record.CheckInSource!.Value, record.CheckOutSource!.Value));
    }

    [Fact]
    public async Task A_correction_of_a_time_the_record_already_had_still_applies_after_a_later_punch()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0), checkOut: At(18, 0));
        Assert.Equal(At(9, 40), adjustment.CurrentCheckIn);
        await host.PunchAsync(employee.Id, "CheckOut", 17, 0);

        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        var record = Assert.Single(Records.Items);
        Assert.Equal(At(9, 0), record.CheckIn);
        Assert.Equal(At(17, 0), record.CheckOut);
        // The corrected check-in is the adjustment's; the check-out punched after the request stays as punched.
        Assert.Equal((AttendanceSource.Manual, AttendanceSource.Web), (record.CheckInSource!.Value, record.CheckOutSource!.Value));
    }

    [Fact]
    public async Task Approval_of_a_day_without_a_record_is_refused_when_the_employee_was_no_longer_employed_then()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var adjustment = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Friday, At(9, 0), At(18, 0)));
        await ExitAsync(employee.Id, Friday.AddDays(-1));

        var result = await host.ApproveAdjustment(adjustment);

        ResultAssert.Failed(result, ErrorType.Conflict, "The employee was not employed on this date.");
        Assert.Empty(Records.Items);
        Assert.Equal(ApprovalStatus.Pending, Adjustments.Items.Single().Status);
    }

    // ---- Bulk: the whole request ----

    private Task<Result<AdjustmentBulkResultDto>> Bulk(
        IReadOnlyList<int>? ids,
        DateOnly? date = null,
        TimeOnly? checkIn = null,
        TimeOnly? checkOut = null,
        string? status = null,
        string? reason = "Gate reader was down") =>
        host.Get<IAdjustmentBulkHandler>().HandleAsync(
            new AdjustmentBulkRequest(ids, date ?? Monday, checkIn ?? At(9, 0), checkOut ?? At(18, 0), status, reason),
            default);

    private async Task<AdjustmentBulkResultDto> BulkAsync(IReadOnlyList<int> ids, DateOnly? date = null, TimeOnly? checkIn = null, TimeOnly? checkOut = null, string? status = null) =>
        ResultAssert.Succeeded(await Bulk(ids, date, checkIn, checkOut, status));

    [Fact]
    public async Task A_bulk_request_needs_one_to_two_hundred_employees()
    {
        await SeedWorkerAsync();

        var missing = ResultAssert.FailedOnField(await Bulk(null), "employeeIds");
        var empty = ResultAssert.FailedOnField(await Bulk([]), "employeeIds");
        var tooMany = ResultAssert.FailedOnField(await Bulk([.. Enumerable.Range(1, 201)]), "employeeIds");

        Assert.Equal(["Choose at least one employee."], missing.FieldErrors!["employeeIds"]);
        Assert.Equal(["Choose at least one employee."], empty.FieldErrors!["employeeIds"]);
        Assert.Equal(["Choose at most 200 employees at a time."], tooMany.FieldErrors!["employeeIds"]);
    }

    [Fact]
    public async Task A_bulk_request_needs_a_check_in_different_times_a_known_status_and_a_reason()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var handler = host.Get<IAdjustmentBulkHandler>();

        var noTimes = await handler.HandleAsync(new AdjustmentBulkRequest([employee.Id], Monday, null, null, null, "Reader down"), default);
        var same = await Bulk([employee.Id], checkIn: At(9, 0), checkOut: At(9, 0));
        var unknownStatus = await Bulk([employee.Id], status: "Sick");
        var noReason = await Bulk([employee.Id], reason: " ");
        var noDate = await handler.HandleAsync(new AdjustmentBulkRequest([employee.Id], null, At(9, 0), At(18, 0), null, "Reader down"), default);

        var times = ResultAssert.FailedOnField(noTimes, "requestedCheckIn");
        Assert.Equal(["Enter the check-in time."], times.FieldErrors!["requestedCheckIn"]);
        Assert.False(times.FieldErrors.ContainsKey("requestedCheckOut"));
        Assert.Equal(["Must be different from the check-in time."], ResultAssert.FailedOnField(same, "requestedCheckOut").FieldErrors!["requestedCheckOut"]);
        ResultAssert.FailedOnField(unknownStatus, "requestedStatus");
        ResultAssert.FailedOnField(noReason, "reason");
        ResultAssert.FailedOnField(noDate, "date");
        Assert.Empty(Adjustments.Items);
    }

    [Fact]
    public async Task A_bulk_request_may_leave_the_check_out_out_only_for_today()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var handler = host.Get<IAdjustmentBulkHandler>();

        var past = await handler.HandleAsync(new AdjustmentBulkRequest([employee.Id], Friday, At(9, 0), null, null, "Reader down"), default);

        var error = ResultAssert.FailedOnField(past, "requestedCheckOut", "The check-out time can be left empty only for today.");
        Assert.Equal(["Enter the check-out time."], error.FieldErrors!["requestedCheckOut"]);
        Assert.Empty(Adjustments.Items);
    }

    [Fact]
    public async Task A_bulk_request_for_today_without_a_check_out_fills_only_missing_check_ins()
    {
        var (org, noPunch, shift) = await SeedWorkerAsync();
        var checkedIn = await HireAsync(org, "kim@example.test", shift.Id);
        await host.PunchAsync(checkedIn.Id, "CheckIn", 9, 40);
        var handler = host.Get<IAdjustmentBulkHandler>();

        var result = ResultAssert.Succeeded(await handler.HandleAsync(
            new AdjustmentBulkRequest([noPunch.Id, checkedIn.Id], Monday, At(9, 0), null, null, "Reader down"), default));

        Assert.Equal((1, 1), (result.Created, result.Skipped));
        Assert.Equal(
            [("Created", (string?)null), ("Skipped", "Already has a check-in on this date.")],
            result.Employees.Select(line => (line.Outcome, line.Message)));
        var filed = Adjustments.Items.Single();
        Assert.Equal(noPunch.Id, filed.EmployeeId);
        Assert.Equal(At(9, 0), filed.RequestedCheckIn);
        Assert.Null(filed.RequestedCheckOut);
    }

    [Fact]
    public async Task A_future_date_refuses_the_whole_bulk_request_and_saves_nothing()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var saves = host.UnitOfWork.SaveCount;
        var activity = host.ActivityLog.Entries.Count;

        var result = await Bulk([employee.Id], Monday.AddDays(1));

        var error = ResultAssert.FailedOnField(result, "date", "The date cannot be in the future.");
        Assert.Equal(["Choose today or an earlier date."], error.FieldErrors!["date"]);
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
        Assert.Equal(activity, host.ActivityLog.Entries.Count);
        Assert.Empty(Adjustments.Items);
    }

    [Fact]
    public async Task Unknown_ids_refuse_the_whole_bulk_request()
    {
        var (_, employee, _) = await SeedWorkerAsync();

        var one = ResultAssert.FailedOnField(await Bulk([employee.Id, 9001]), "employeeIds");
        var two = ResultAssert.FailedOnField(await Bulk([employee.Id, 9001, 9002, 9002]), "employeeIds");

        Assert.Equal(["1 of the selected employees was not found."], one.FieldErrors!["employeeIds"]);
        Assert.Equal(["2 of the selected employees were not found."], two.FieldErrors!["employeeIds"]);
        Assert.Empty(Adjustments.Items);
    }

    [Fact]
    public async Task A_manager_reaches_only_their_direct_reports_in_bulk()
    {
        var (org, manager, shift) = await SeedWorkerAsync();
        var report = await HireAsync(org, "ben@example.test", shift.Id);
        var stranger = await HireAsync(org, "kim@example.test", shift.Id);
        host.Permissions.Only("attendance:View", "attendance:Create", "attendance:Approve", "employees:View");
        host.User.EmployeeId = manager.Id;
        host.Team.Set([report.Id]);

        var outside = await Bulk([report.Id, stranger.Id]);
        var inside = await BulkAsync([report.Id]);

        Assert.Equal(["1 of the selected employees was not found."], ResultAssert.FailedOnField(outside, "employeeIds").FieldErrors!["employeeIds"]);
        Assert.Equal(1, inside.Created);
        Assert.Equal(report.Id, Adjustments.Items.Single().EmployeeId);
    }

    // ---- Bulk: each employee ----

    [Fact]
    public async Task Each_employee_is_created_or_skipped_with_a_reason_in_id_order()
    {
        var (org, complete, shift) = await SeedWorkerAsync();
        var noPunch = await HireAsync(org, "ben@example.test", shift.Id);
        var checkedIn = await HireAsync(org, "kim@example.test", shift.Id);
        var pending = await HireAsync(org, "ada@example.test", shift.Id);
        var onLeave = await HireAsync(org, "eli@example.test", shift.Id);
        var newcomer = await HireAsync(org, "joy@example.test", shift.Id, joined: Monday.AddDays(-30));
        await host.PunchAsync(complete.Id, "CheckIn", 9, 0);
        await host.PunchAsync(complete.Id, "CheckOut", 18, 0);
        await host.PunchAsync(checkedIn.Id, "CheckIn", 9, 40);
        await host.PunchAsync(pending.Id, "CheckIn", 9, 20);
        ResultAssert.Succeeded(await host.CreateAdjustment(pending.Id, Monday, At(9, 0)));
        await ApproveLeaveAsync(onLeave.Id, Monday);
        await ExitAsync(newcomer.Id, Friday);
        var activity = host.ActivityLog.Entries.Count;

        var result = await BulkAsync([newcomer.Id, onLeave.Id, pending.Id, checkedIn.Id, noPunch.Id, complete.Id, noPunch.Id], status: "Present");

        Assert.Equal(Monday, result.Date);
        Assert.Equal(2, result.Created);
        Assert.Equal(4, result.Skipped);
        Assert.Equal(
            [complete.Id, noPunch.Id, checkedIn.Id, pending.Id, onLeave.Id, newcomer.Id],
            result.Employees.Select(line => line.EmployeeId));
        Assert.Equal(
            [
                ("Skipped", "Already has a check-in and a check-out on this date."),
                ("Created", null),
                ("Created", null),
                ("Skipped", "A pending request already exists for this date."),
                ("Skipped", "On approved leave on this date."),
                ("Skipped", "Not employed on this date."),
            ],
            result.Employees.Select(line => (line.Outcome, line.Message)));
        Assert.All(result.Employees.Where(line => line.Outcome == "Skipped"), line => Assert.Null(line.AdjustmentId));

        // Fill missing only: the day without a record gets both times, the checked-in day only the check-out.
        var whole = Adjustments.Items.Single(adjustment => adjustment.Id == result.Employees[1].AdjustmentId);
        Assert.Equal(noPunch.Id, whole.EmployeeId);
        Assert.Equal((At(9, 0), At(18, 0)), (whole.RequestedCheckIn!.Value, whole.RequestedCheckOut!.Value));
        Assert.Null(whole.CurrentCheckIn);
        Assert.Equal(AttendanceStatus.Present, whole.RequestedStatus);
        Assert.Equal(ApprovalStatus.Pending, whole.Status);
        Assert.Equal("Gate reader was down", whole.Reason);
        var finish = Adjustments.Items.Single(adjustment => adjustment.Id == result.Employees[2].AdjustmentId);
        Assert.Equal(checkedIn.Id, finish.EmployeeId);
        Assert.Null(finish.RequestedCheckIn);
        Assert.Equal(At(18, 0), finish.RequestedCheckOut);
        Assert.Equal(At(9, 40), finish.CurrentCheckIn);
        Assert.Null(finish.CurrentCheckOut);

        Assert.Equal(activity + 1, host.ActivityLog.Entries.Count);
        Assert.Equal(ActivityCategories.Attendance, host.ActivityLog.Entries[^1].Category);
        Assert.Equal("2 adjustment requests filed for 2026-11-09", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_bulk_request_keeps_the_check_out_after_the_check_in_unless_the_shift_is_a_night_shift()
    {
        var org = await host.SeedOrgAsync();
        var day = await host.CreateShiftAsync(NewShift("DAY", "Day"));
        var night = await host.CreateShiftAsync(NewShift("NGT", "Night", At(22, 0), At(6, 0), night: true));
        var dayWorker = await HireAsync(org, "mia@example.test", day.Id);
        var nightWorker = await HireAsync(org, "ben@example.test", night.Id);
        var lateArrival = await HireAsync(org, "kim@example.test", day.Id);
        await host.PunchAsync(lateArrival.Id, "CheckIn", 19, 0);

        var overnight = await BulkAsync([dayWorker.Id, nightWorker.Id], Friday, At(22, 0), At(6, 0));
        var afterTheCheckIn = await BulkAsync([lateArrival.Id], Monday, At(9, 0), At(18, 0));

        Assert.Equal(
            [("Skipped", "Check-out must be after check-in for this employee's shift."), ("Created", null)],
            overnight.Employees.Select(line => (line.Outcome, line.Message)));
        Assert.Equal(nightWorker.Id, overnight.Employees[1].EmployeeId);
        Assert.Equal("Check-out must be after check-in for this employee's shift.", Assert.Single(afterTheCheckIn.Employees).Message);
    }

    [Fact]
    public async Task One_request_in_bulk_is_counted_in_the_singular_and_one_with_nothing_created_saves_nothing()
    {
        var (org, employee, shift) = await SeedWorkerAsync();
        var complete = await HireAsync(org, "ben@example.test", shift.Id);
        await host.PunchAsync(complete.Id, "CheckIn", 9, 0);
        await host.PunchAsync(complete.Id, "CheckOut", 18, 0);

        await BulkAsync([employee.Id], Friday);
        Assert.Equal("1 adjustment request filed for 2026-11-06", host.ActivityLog.LastMessage);
        var saves = host.UnitOfWork.SaveCount;
        var activity = host.ActivityLog.Entries.Count;

        var nothing = await BulkAsync([complete.Id]);

        Assert.Equal((0, 1), (nothing.Created, nothing.Skipped));
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
        Assert.Equal(activity, host.ActivityLog.Entries.Count);
    }

    [Fact]
    public async Task A_request_filed_in_bulk_is_approved_like_a_single_one()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var result = await BulkAsync([employee.Id], Friday);
        var dto = ResultAssert.Succeeded(await host.Get<Apex.Hrms.Application.UseCases.IGetByIdHandler<AdjustmentDto>>()
            .HandleAsync(result.Employees[0].AdjustmentId!.Value, default));

        ResultAssert.Succeeded(await host.ApproveAdjustment(dto));

        var record = RecordOf(employee.Id, Friday);
        Assert.Equal((At(9, 0), At(18, 0)), (record.CheckIn!.Value, record.CheckOut!.Value));
        Assert.Equal(AttendanceStatus.Present, record.Status);
    }
}
