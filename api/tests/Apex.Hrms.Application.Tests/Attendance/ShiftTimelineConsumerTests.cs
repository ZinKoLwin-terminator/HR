using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.Tests.Fakes;
using static Apex.Hrms.Application.Tests.Fakes.AttendanceFixtures;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>
/// Behaviour changes for employees on FIXED shifts that came with the shift resolver (accepted as fixes): punches and the attendance
/// overview read each day's shift from the timeline, not only the employee's current shift. Today is Monday 2026-11-09; the
/// timelines are built through the assignment handler with an earlier "today" where a row must start in the past.
/// </summary>
public sealed class ShiftTimelineConsumerTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task AssignAsync(int employeeId, int shiftId, DateOnly from, DateOnly today)
    {
        var previous = host.Clock.Today;
        host.Clock.Today = today;
        ResultAssert.Succeeded(await host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([employeeId], shiftId, from), default));
        host.Clock.Today = previous;
    }

    [Fact]
    public async Task The_overview_trend_uses_the_shift_of_each_day_across_a_fixed_shift_change()
    {
        var org = await host.SeedOrgAsync();
        var weekdays = await host.CreateShiftAsync(); // Monday to Friday
        var weekends = await host.CreateShiftAsync(NewShift("WKD", "Weekend Shift", workDays: [0, 6]));
        var mia = await host.CreateWorkerAsync(org, "mia@example.test", weekdays.Id);
        var saturday = Monday.AddDays(-2);

        // Scheduled a week ago from Saturday; the activator has not run, so her current shift is still the weekday one.
        await AssignAsync(mia.Id, weekends.Id, saturday, Monday.AddDays(-7));

        var trend = ResultAssert.Succeeded(await host.Get<IAttendanceOverviewHandler>().HandleAsync(Monday, null, default)).Trend;

        int ScheduledOn(DateOnly day) => Assert.Single(trend, entry => entry.Date == day).Scheduled;
        Assert.Equal(0, ScheduledOn(Monday.AddDays(-9))); // Saturday before the move: the weekday shift is off
        Assert.Equal(0, ScheduledOn(Monday.AddDays(-8))); // Sunday before the move
        Assert.Equal(1, ScheduledOn(Monday.AddDays(-3))); // Friday before the move: the weekday shift works
        Assert.Equal(1, ScheduledOn(saturday)); // the weekend shift from its start date
        Assert.Equal(1, ScheduledOn(Monday.AddDays(-1)));
        Assert.Equal(0, ScheduledOn(Monday)); // the weekend shift does not work on Monday
        Assert.Equal(1, Assert.Single(trend, entry => entry.Date == saturday).Absent);
    }

    [Fact]
    public async Task A_punch_uses_the_shift_of_a_move_due_today_before_the_activator_has_applied_it()
    {
        var org = await host.SeedOrgAsync();
        var day = await host.CreateShiftAsync(); // 09:00-18:00
        var evening = await host.CreateShiftAsync(NewShift("EVE", "Evening Shift", At(14, 0), At(22, 0)));
        var mia = await host.CreateWorkerAsync(org, "mia@example.test", day.Id);
        await AssignAsync(mia.Id, evening.Id, Monday, Monday.AddDays(-1));
        Assert.Equal(day.Id, host.Repository<Domain.Employees.Employee>().Items.Single(item => item.Id == mia.Id).ShiftId);

        var record = await host.PunchAsync(mia.Id, "CheckIn", 14, 20);

        Assert.Equal((evening.Id, "Late", 20), (record.ShiftId, record.Status, record.LateMinutes));
    }

    [Fact]
    public async Task A_check_in_after_midnight_without_a_record_yesterday_uses_yesterdays_scheduled_shift()
    {
        var org = await host.SeedOrgAsync();
        var day = await host.CreateShiftAsync();
        var night = await host.CreateShiftAsync(NewShift("NIGHT", "Night Shift", At(22, 0), At(6, 0), workDays: [0, 1, 2, 3, 4, 5, 6], night: true));
        var mia = await host.CreateWorkerAsync(org, "mia@example.test", day.Id);

        // On nights for a week, then moved to days from today (applied today, so her current shift is the day shift).
        await AssignAsync(mia.Id, night.Id, Monday.AddDays(-7), Monday.AddDays(-7));
        await AssignAsync(mia.Id, day.Id, Monday, Monday);
        Assert.Equal(day.Id, host.Repository<Domain.Employees.Employee>().Items.Single(item => item.Id == mia.Id).ShiftId);

        // Sunday night's shift, worked from 00:30 on Monday: it belongs to Sunday, judged by the night shift.
        var record = await host.PunchAsync(mia.Id, "CheckIn", 0, 30);

        Assert.Equal((Monday.AddDays(-1), night.Id, "Late", 150), (record.Date, record.ShiftId, record.Status, record.LateMinutes));
    }

    [Fact]
    public async Task A_check_in_after_midnight_on_the_first_night_of_a_move_to_nights_is_for_today()
    {
        var org = await host.SeedOrgAsync();
        var day = await host.CreateShiftAsync();
        var night = await host.CreateShiftAsync(NewShift("NIGHT", "Night Shift", At(22, 0), At(6, 0), workDays: [0, 1, 2, 3, 4, 5, 6], night: true));
        var mia = await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, email: "mia@example.test") with { ShiftId = null });
        await AssignAsync(mia.Id, day.Id, Monday.AddDays(-7), Monday.AddDays(-7));
        await AssignAsync(mia.Id, night.Id, Monday, Monday);

        // Yesterday was a day shift: 00:30 is not the end of a night that started yesterday.
        var record = await host.PunchAsync(mia.Id, "CheckIn", 0, 30);

        Assert.Equal((Monday, night.Id), (record.Date, record.ShiftId));
    }
}
