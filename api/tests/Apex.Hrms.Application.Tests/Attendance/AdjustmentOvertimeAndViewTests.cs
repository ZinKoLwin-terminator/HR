using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using static Apex.Hrms.Application.Tests.Fakes.AttendanceFixtures;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>Adjustment requests, overtime requests and the overview and schedule views. Today is Monday 2026-11-09.</summary>
public sealed class AdjustmentOvertimeAndViewTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<(OrgSeed Org, EmployeeDto Employee, ShiftDto Shift)> SeedWorkerAsync()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", shift.Id);
        return (org, employee, shift);
    }

    // ---- Adjustments ----

    [Fact]
    public async Task An_adjustment_for_a_day_without_an_attendance_record_needs_both_times()
    {
        // Days without a record used to be refused outright; they may now be requested with both times
        // (see AdjustmentMissingDayAndBulkTests).
        var (_, employee, _) = await SeedWorkerAsync();

        var result = await host.CreateAdjustment(employee.Id, Monday.AddDays(-3), At(9, 0));

        ResultAssert.FailedOnField(result, "requestedCheckOut", "A day without an attendance record needs both a check-in and a check-out time.");
    }

    [Fact]
    public async Task An_adjustment_cannot_be_for_a_future_date()
    {
        var (_, employee, _) = await SeedWorkerAsync();

        var result = await host.CreateAdjustment(employee.Id, Monday.AddDays(1), At(9, 0));

        ResultAssert.FailedOnField(result, "date", "The date cannot be in the future.");
    }

    [Fact]
    public async Task An_adjustment_must_ask_for_something()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);

        var result = await host.CreateAdjustment(employee.Id);

        ResultAssert.FailedOnField(result, "requestedCheckIn", "Request at least one change: a time or a status.");
    }

    [Fact]
    public async Task An_adjustment_with_an_unknown_status_is_refused()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);

        ResultAssert.FailedOnField(await host.CreateAdjustment(employee.Id, status: "Sick"), "requestedStatus");
    }

    [Fact]
    public async Task An_adjusted_check_out_must_follow_the_check_in()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 0);

        var result = await host.CreateAdjustment(employee.Id, checkOut: At(8, 0));

        ResultAssert.FailedOnField(result, "requestedCheckOut");
    }

    [Fact]
    public async Task A_new_adjustment_is_pending_and_snapshots_the_current_times()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);

        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));

        Assert.Equal("Pending", adjustment.Status);
        Assert.Equal(At(9, 40), adjustment.CurrentCheckIn);
        Assert.Equal(At(9, 0), adjustment.RequestedCheckIn);
        Assert.Equal(Monday, adjustment.RequestedOn);
        Assert.Null(adjustment.DecidedBy);
        Assert.Equal(string.Empty, adjustment.Remarks);
    }

    [Fact]
    public async Task A_second_pending_adjustment_for_the_same_employee_and_date_is_refused()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);
        await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));

        var duplicate = await host.CreateAdjustment(employee.Id, Monday, At(9, 5));

        var error = ResultAssert.FailedOnField(duplicate, "date");
        Assert.Equal("A pending request already exists for this employee and date.", error.Message);
    }

    [Fact]
    public async Task A_new_request_is_allowed_once_the_pending_one_has_been_decided()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);
        var first = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));
        ResultAssert.Succeeded(await host.RejectAdjustment(first));

        ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Monday, At(9, 5)));
    }

    [Fact]
    public async Task Approving_an_adjustment_applies_it_to_the_record_and_derives_again()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var record = await host.PunchAsync(employee.Id, "CheckIn", 10, 0);
        await host.PunchAsync(employee.Id, "CheckOut", 18, 0);
        host.User.DisplayName = "Hana Approver";
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));

        var approved = ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment, "Verified with the gate log"));

        Assert.Equal("Approved", approved.Status);
        Assert.Equal("Hana Approver", approved.DecidedBy);
        Assert.Equal(Monday, approved.DecidedOn);
        Assert.Equal("Verified with the gate log", approved.Remarks);
        var changed = ResultAssert.Succeeded(await host.Get<IGetByIdHandler<AttendanceListItemDto>>().HandleAsync(record.Id, default));
        Assert.Equal(At(9, 0), changed.CheckIn);
        Assert.Equal(At(18, 0), changed.CheckOut);
        Assert.Equal("Present", changed.Status);
        Assert.Equal(0, changed.LateMinutes);
        Assert.Equal(480, changed.WorkedMinutes);
        Assert.Equal(("Manual", "Web", true), (changed.CheckInSource, changed.CheckOutSource, changed.IsAdjusted));
        Assert.Equal($"Adjusted (ADJ-{adjustment.Id:0000})", changed.Remarks);
    }

    [Fact]
    public async Task An_approved_status_wins_over_the_derived_one()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var record = await host.PunchAsync(employee.Id, "CheckIn", 9, 0);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, status: "Half Day");

        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        var changed = ResultAssert.Succeeded(await host.Get<IGetByIdHandler<AttendanceListItemDto>>().HandleAsync(record.Id, default));
        Assert.Equal("Half Day", changed.Status);
    }

    [Fact]
    public async Task Rejecting_an_adjustment_needs_remarks_and_leaves_the_record_alone()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var record = await host.PunchAsync(employee.Id, "CheckIn", 9, 40);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));

        ResultAssert.FailedOnField(await host.RejectAdjustment(adjustment, " "), "remarks");
        var rejected = ResultAssert.Succeeded(await host.RejectAdjustment(adjustment, "No evidence"));

        Assert.Equal("Rejected", rejected.Status);
        Assert.Equal("No evidence", rejected.Remarks);
        var unchanged = ResultAssert.Succeeded(await host.Get<IGetByIdHandler<AttendanceListItemDto>>().HandleAsync(record.Id, default));
        Assert.Equal(At(9, 40), unchanged.CheckIn);
        Assert.Equal(("Web", (string?)null, false), (unchanged.CheckInSource, unchanged.CheckOutSource, unchanged.IsAdjusted));
    }

    [Fact]
    public async Task A_decided_adjustment_cannot_be_decided_again()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));
        var approved = ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        var again = await host.ApproveAdjustment(approved);

        ResultAssert.Failed(again, ErrorType.Conflict, "This request was already approved.");
    }

    [Fact]
    public async Task Nobody_approves_their_own_adjustment()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));
        host.User.EmployeeId = employee.Id;

        var result = await host.ApproveAdjustment(adjustment);

        ResultAssert.Failed(result, ErrorType.Conflict);
    }

    [Fact]
    public async Task An_approval_that_no_longer_fits_the_record_is_refused()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 0);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(18, 0)); // fits: there is no check-out yet
        await host.PunchAsync(employee.Id, "CheckOut", 17, 0);

        var result = await host.ApproveAdjustment(adjustment);

        ResultAssert.Failed(result, ErrorType.Conflict);
        Assert.Equal("Pending", ResultAssert.Succeeded(await host.Get<IGetByIdHandler<AdjustmentDto>>().HandleAsync(adjustment.Id, default)).Status);
    }

    [Fact]
    public async Task Only_a_pending_adjustment_can_be_deleted()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.PunchAsync(employee.Id, "CheckIn", 9, 40);
        var pending = await host.CreateAdjustmentAsync(employee.Id, checkIn: At(9, 0));
        var delete = host.Get<IDeleteHandler<AdjustmentDto>>();
        var approved = ResultAssert.Succeeded(await host.ApproveAdjustment(pending));

        ResultAssert.Failed(await delete.HandleAsync(approved.Id, Requests.Version(approved.RowVersion), default), ErrorType.Conflict);

        var another = ResultAssert.Succeeded(await host.CreateAdjustment(employee.Id, Monday, At(9, 5)));
        Assert.True((await delete.HandleAsync(another.Id, Requests.Version(another.RowVersion), default)).IsSuccess);
    }

    // ---- Overtime ----

    [Fact]
    public async Task Overtime_derives_the_minutes_and_starts_pending()
    {
        var (_, employee, _) = await SeedWorkerAsync();

        var overtime = await host.CreateOvertimeAsync(employee.Id, At(18, 0), At(20, 30));

        Assert.Equal(150, overtime.Minutes);
        Assert.Equal("Pending", overtime.Status);
        Assert.Equal(Monday, overtime.RequestedOn);
    }

    [Theory]
    [InlineData(14, false)]
    [InlineData(15, true)]
    [InlineData(720, true)]
    [InlineData(721, false)]
    public async Task Overtime_lasts_between_fifteen_minutes_and_twelve_hours(int minutes, bool allowed)
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var start = At(6, 0);
        var end = start.AddMinutes(minutes);

        // A Sunday: on a working day twelve hours would overlap the shift.
        var result = await host.CreateOvertime(employee.Id, start, end, Monday.AddDays(-1));

        Assert.Equal(allowed, result.IsSuccess);
        if (!allowed)
        {
            ResultAssert.FailedOnField(result, "endTime");
        }
    }

    [Fact]
    public async Task Overtime_is_recorded_once_per_employee_and_date()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        await host.CreateOvertimeAsync(employee.Id, At(18, 0), At(19, 0));

        var duplicate = await host.CreateOvertime(employee.Id, At(20, 0), At(21, 0));

        var error = ResultAssert.FailedOnField(duplicate, "date");
        Assert.Equal("Overtime is already recorded for this employee on that date.", error.Message);
    }

    [Fact]
    public async Task Overtime_cannot_be_for_a_future_date()
    {
        var (_, employee, _) = await SeedWorkerAsync();

        ResultAssert.FailedOnField(await host.CreateOvertime(employee.Id, At(18, 0), At(19, 0), Monday.AddDays(1)), "date");
    }

    [Fact]
    public async Task Overtime_is_approved_with_the_name_of_the_approver()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var overtime = await host.CreateOvertimeAsync(employee.Id, At(18, 0), At(19, 0));
        host.User.DisplayName = "Hana Approver";

        var approved = ResultAssert.Succeeded(await host.ApproveOvertime(overtime));

        Assert.Equal("Approved", approved.Status);
        Assert.Equal("Hana Approver", approved.DecidedBy);
        Assert.Equal(Monday, approved.DecidedOn);
        Assert.Equal("Approved.", approved.Remarks);
    }

    [Fact]
    public async Task Rejecting_overtime_needs_remarks_and_a_decided_entry_cannot_be_changed_or_deleted()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var overtime = await host.CreateOvertimeAsync(employee.Id, At(18, 0), At(19, 0));

        ResultAssert.FailedOnField(await host.RejectOvertime(overtime, null), "remarks");
        var rejected = ResultAssert.Succeeded(await host.RejectOvertime(overtime, "Not authorised"));

        Assert.Equal("Rejected", rejected.Status);
        ResultAssert.Failed(await host.ApproveOvertime(rejected), ErrorType.Conflict, "This request was already rejected.");
        ResultAssert.Failed(
            await host.Get<IDeleteHandler<OvertimeDto>>().HandleAsync(rejected.Id, Requests.Version(rejected.RowVersion), default),
            ErrorType.Conflict);
    }

    [Fact]
    public async Task Nobody_approves_their_own_overtime()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var overtime = await host.CreateOvertimeAsync(employee.Id, At(18, 0), At(19, 0));
        host.User.EmployeeId = employee.Id;

        ResultAssert.Failed(await host.ApproveOvertime(overtime), ErrorType.Conflict);
    }

    // ---- Overview ----

    private Task<Result<AttendanceOverviewDto>> Overview(DateOnly date, int? branchId = null) =>
        host.Get<IAttendanceOverviewHandler>().HandleAsync(date, branchId, default);

    [Fact]
    public async Task The_overview_counts_present_late_and_absent_employees_of_the_day()
    {
        var (org, mia, shift) = await SeedWorkerAsync();
        var ben = await host.CreateWorkerAsync(org, "ben@example.test", shift.Id);
        await host.CreateWorkerAsync(org, "cho@example.test", shift.Id);
        await host.PunchAsync(mia.Id, "CheckIn", 9, 0);
        await host.PunchAsync(ben.Id, "CheckIn", 9, 40);

        var overview = ResultAssert.Succeeded(await Overview(Monday));

        Assert.Equal(Monday, overview.Summary.Date);
        Assert.Equal(3, overview.Summary.Scheduled);
        Assert.Equal(1, overview.Summary.Present);
        Assert.Equal(1, overview.Summary.Late);
        Assert.Equal(1, overview.Summary.Absent);
        Assert.Equal(0, overview.Summary.OnLeave);
        Assert.Equal(66.7m, overview.Summary.AttendanceRate);
        var department = Assert.Single(overview.ByDepartment);
        Assert.Equal(org.Department.Id, department.DepartmentId);
        Assert.Equal(3, department.Total);
        var late = Assert.Single(overview.Late);
        Assert.Equal(ben.Id, late.EmployeeId);
        Assert.Equal("Checked in 09:40 · 40 min late", late.Detail);
        Assert.Equal(At(9, 40), late.CheckIn);
        Assert.Equal(40, late.LateMinutes);
        Assert.Equal(At(9, 0), late.ShiftStart);
        Assert.Equal(At(18, 0), late.ShiftEnd);
        var absent = Assert.Single(overview.Absent);
        Assert.Equal("No check-in recorded", absent.Detail);
        Assert.Null(absent.CheckIn);
        Assert.Empty(overview.OnLeave);
        // The fourteen calendar days up to the date; the working days before today have nobody recorded, so all three were
        // absent, and the weekends have nobody scheduled.
        Assert.Equal(14, overview.Trend.Count);
        var trendDay = overview.Trend[^1];
        Assert.Equal(Monday, trendDay.Date);
        Assert.Equal(3, trendDay.Scheduled);
        Assert.Equal(1, trendDay.Present);
        Assert.Equal(1, trendDay.Late);
        Assert.Equal(1, trendDay.Absent);
        Assert.Equal(Monday.AddDays(-13), overview.Trend[0].Date);
        Assert.Equal(3, overview.Trend[0].Absent);
        Assert.All(
            overview.Trend.Where(day => day.Date.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday),
            day => Assert.Equal(0, day.Scheduled));
    }

    [Fact]
    public async Task A_weekend_and_a_holiday_have_nobody_scheduled()
    {
        var (_, _, _) = await SeedWorkerAsync();
        await host.CreateHolidayAsync(Monday.AddDays(1));

        var weekend = ResultAssert.Succeeded(await Overview(Saturday));
        var holiday = ResultAssert.Succeeded(await Overview(Monday.AddDays(1)));

        Assert.Equal(0, weekend.Summary.Scheduled);
        Assert.Equal(0, holiday.Summary.Scheduled);
        Assert.Equal(0m, weekend.Summary.AttendanceRate);
    }

    [Fact]
    public async Task A_future_day_has_no_absences()
    {
        await SeedWorkerAsync();

        var overview = ResultAssert.Succeeded(await Overview(Monday.AddDays(1)));

        Assert.Equal(0, overview.Summary.Absent);
    }

    [Fact]
    public async Task The_overview_can_be_limited_to_a_branch()
    {
        var (org, _, _) = await SeedWorkerAsync();

        Assert.Equal(1, ResultAssert.Succeeded(await Overview(Monday, org.Branch.Id)).Summary.Scheduled);
        Assert.Equal(0, ResultAssert.Succeeded(await Overview(Monday, org.Branch.Id + 100)).Summary.Scheduled);
    }

    [Fact]
    public async Task An_employee_on_approved_leave_counts_as_on_leave()
    {
        var (_, employee, _) = await SeedWorkerAsync();
        var type = await host.CreateTypeAsync();
        var leave = await host.SubmittedAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Monday));
        ResultAssert.Succeeded(await host.Approve(leave));

        var overview = ResultAssert.Succeeded(await Overview(Monday));

        Assert.Equal(1, overview.Summary.OnLeave);
        Assert.Equal(0, overview.Summary.Absent);
        var entry = Assert.Single(overview.OnLeave);
        Assert.Equal(employee.Id, entry.EmployeeId);
        Assert.Equal("Leave", entry.Kind);
        Assert.Equal(type.Name, entry.Detail);
    }

    // ---- Schedule ----

    [Fact]
    public async Task The_schedule_has_a_row_per_employee_and_a_cell_per_day()
    {
        var (org, employee, shift) = await SeedWorkerAsync();
        await host.CreateHolidayAsync(Monday.AddDays(2), "Water Festival");
        var type = await host.CreateTypeAsync();
        var leave = await host.SubmittedAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Monday.AddDays(3)));
        ResultAssert.Succeeded(await host.Approve(leave));

        var week = ResultAssert.Succeeded(await host.Get<IWorkScheduleHandler>().HandleAsync(new WorkScheduleRequest(Monday), default));

        Assert.Equal(Monday, week.WeekStart);
        Assert.Equal(7, week.Days.Count);
        var row = Assert.Single(week.Rows);
        Assert.Equal(employee.Id, row.EmployeeId);
        Assert.Equal(org.Department.Id, row.DepartmentId);
        Assert.Equal(org.Department.Name, row.Department);
        Assert.Equal(org.Branch.Id, row.BranchId);
        Assert.Equal(org.Branch.Name, row.Branch);
        Assert.Equal([shift.Id], row.ShiftIds);
        Assert.Equal(7, row.Cells.Count);
        Assert.Equal(new ScheduleCellDto(Monday, "Shift", "09:00–18:00", shift.Id), row.Cells[0]);
        Assert.Equal(new ScheduleCellDto(Monday.AddDays(2), "Holiday", "Water Festival", shift.Id), row.Cells[2]);
        Assert.Equal(new ScheduleCellDto(Monday.AddDays(3), "Leave", type.Name, shift.Id), row.Cells[3]);
        Assert.Equal(new ScheduleCellDto(Monday.AddDays(5), "Off", "Off", shift.Id), row.Cells[5]);
        var legend = Assert.Single(week.Shifts);
        Assert.Equal(new ScheduleShiftDto(shift.Id, shift.Code, shift.Name, "09:00", "18:00", shift.Color), legend);
        Assert.Equal([new ScheduleHolidayDto(Monday.AddDays(2), "Water Festival", "Public")], week.Holidays);
    }

    [Fact]
    public async Task The_schedule_follows_a_shift_change_during_the_week()
    {
        var (_, employee, day) = await SeedWorkerAsync();
        var evening = await host.CreateShiftAsync(NewShift("EVE", "Evening Shift", At(14, 0), At(22, 0), workDays: [1, 2, 3, 4, 5, 6]));
        ResultAssert.Succeeded(await host.Get<IShiftAssignmentHandler>().HandleAsync(
            new ShiftAssignmentRequest([employee.Id], evening.Id, Monday.AddDays(2)), default));

        var week = ResultAssert.Succeeded(await host.Get<IWorkScheduleHandler>().HandleAsync(new WorkScheduleRequest(Monday), default));

        var row = Assert.Single(week.Rows);
        Assert.Equal([day.Id, evening.Id], row.ShiftIds);
        Assert.Equal(["09:00–18:00", "09:00–18:00", "14:00–22:00", "14:00–22:00", "14:00–22:00", "14:00–22:00", "Off"], row.Cells.Select(cell => cell.Label));
        Assert.Equal(day.Id, row.Cells[1].ShiftId);
        Assert.Equal(evening.Id, row.Cells[5].ShiftId);
        Assert.Equal([day.Id, evening.Id], week.Shifts.Select(shift => shift.Id));
    }

    [Fact]
    public async Task A_first_change_today_keeps_the_earlier_days_of_the_week_on_the_old_shift()
    {
        // Regression: an employee with a shift but no timeline row (loaded by the seed SQL; here hired through the host, whose
        // in-memory timeline never sees the row the aggregate keeps) was moved on Thursday with effect from today, and Monday to
        // Wednesday then showed the new shift too: before the first row the schedule falls back to the current shift.
        var (_, employee, day) = await SeedWorkerAsync();
        var evening = await host.CreateShiftAsync(NewShift("EVE", "Evening Shift", At(14, 0), At(22, 30), workDays: [1, 2, 3, 4, 5, 6]));
        host.Clock.Today = Monday.AddDays(3);
        ResultAssert.Succeeded(await host.Get<IShiftAssignmentHandler>().HandleAsync(
            new ShiftAssignmentRequest([employee.Id], evening.Id, host.Clock.Today), default));

        var week = ResultAssert.Succeeded(await host.Get<IWorkScheduleHandler>().HandleAsync(new WorkScheduleRequest(Monday), default));

        var row = Assert.Single(week.Rows);
        Assert.Equal(["09:00–18:00", "09:00–18:00", "09:00–18:00", "14:00–22:30", "14:00–22:30", "14:00–22:30", "Off"], row.Cells.Select(cell => cell.Label));
        Assert.All(row.Cells.Take(3), cell => Assert.Equal(day.Id, cell.ShiftId));
        Assert.All(row.Cells.Skip(3), cell => Assert.Equal(evening.Id, cell.ShiftId));
    }

    [Fact]
    public async Task An_employee_without_a_shift_has_no_shift_days_but_keeps_holidays()
    {
        var org = await host.SeedOrgAsync();
        await host.CreateShiftAsync();
        var employee = await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, email: "noshift@example.test") with { ShiftId = null });
        await host.CreateHolidayAsync(Monday.AddDays(1));

        var week = ResultAssert.Succeeded(await host.Get<IWorkScheduleHandler>().HandleAsync(new WorkScheduleRequest(Monday), default));

        var row = Assert.Single(week.Rows, r => r.EmployeeId == employee.Id);
        Assert.Empty(row.ShiftIds);
        Assert.Equal(new ScheduleCellDto(Monday, "NoShift", "No shift"), row.Cells[0]);
        Assert.Equal("Holiday", row.Cells[1].Kind);
        Assert.Equal(6, row.Cells.Count(cell => cell.Kind == "NoShift"));
        Assert.Empty(week.Shifts);
    }

    [Fact]
    public async Task The_schedule_can_be_filtered_by_department_and_branch()
    {
        var (org, _, _) = await SeedWorkerAsync();
        var handler = host.Get<IWorkScheduleHandler>();

        Assert.Single(ResultAssert.Succeeded(await handler.HandleAsync(new WorkScheduleRequest(Monday, org.Department.Id, org.Branch.Id), default)).Rows);
        Assert.Empty(ResultAssert.Succeeded(await handler.HandleAsync(new WorkScheduleRequest(Monday, org.Department.Id + 100), default)).Rows);
        Assert.Empty(ResultAssert.Succeeded(await handler.HandleAsync(new WorkScheduleRequest(Monday, null, org.Branch.Id + 100), default)).Rows);
        Assert.Single(ResultAssert.Succeeded(await handler.HandleAsync(new WorkScheduleRequest(Monday, CompanyId: org.Company.Id), default)).Rows);
        Assert.Empty(ResultAssert.Succeeded(await handler.HandleAsync(new WorkScheduleRequest(Monday, CompanyId: org.Company.Id + 100), default)).Rows);
    }
}
