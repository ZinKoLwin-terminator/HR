using System.Globalization;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Tests.Leave;

/// <summary>
/// The apply cutoff of a leave type: until when an employee may submit, counted from the start of the shift. Today is Monday
/// 2026-11-09 and the shift is 09:00 to 18:00 (second half 13:30) unless a test says otherwise.
/// </summary>
public sealed class LeaveCutoffTests : IDisposable
{
    private static readonly DateOnly Today = new(2026, 11, 9);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<(EmployeeDto Employee, LeaveTypeDto Type)> SeedAsync(short? cutoff, TimeOnly? start = null, TimeOnly? end = null, bool night = false)
    {
        var org = await host.SeedOrgAsync();
        await host.CreateShiftAsync(AttendanceFixtures.NewShift(start: start, end: end, night: night));
        var employee = await host.CreateLeaveEmployeeAsync(org, "mia@example.test");
        var type = await host.CreateTypeAsync(LeaveFixtures.NewType() with { ApplyCutoffMinutes = cutoff });
        return (employee, type);
    }

    /// <summary>Saves the draft, then signs in as the employee (no HR rights) and submits it at the given time today.</summary>
    private async Task<Result<LeaveApplicationDto>> SubmitAtAsync(LeaveApplicationCreateRequest request, int hour, int minute)
    {
        var draft = await host.CreateApplicationAsync(request);
        host.User.EmployeeId = request.EmployeeId;
        host.Permissions.Only("leave:View", "leave:Create");
        host.Clock.TimeNow = new TimeOnly(hour, minute);
        return await host.Submit(draft);
    }

    [Theory]
    [InlineData(0, 8, 59, true)]
    [InlineData(0, 9, 0, false)]
    [InlineData(-60, 7, 59, true)]
    [InlineData(-60, 8, 0, false)]
    [InlineData(120, 10, 59, true)]
    [InlineData(120, 11, 0, false)]
    public async Task Leave_for_today_is_accepted_until_the_cutoff(int cutoff, int hour, int minute, bool accepted)
    {
        var (employee, type) = await SeedAsync((short)cutoff);

        var result = await SubmitAtAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today), hour, minute);

        Assert.Equal(accepted, result.IsSuccess);
    }

    [Fact]
    public async Task The_refusal_names_the_deadline_on_the_start_date()
    {
        var (employee, type) = await SeedAsync(0);

        var result = await SubmitAtAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today), 9, 0);

        ResultAssert.FailedOnField(result, "startDate", "Annual Leave must be requested before 09:00 on 09/11/2026.");
    }

    [Fact]
    public async Task Earlier_days_are_too_late_and_later_days_are_not()
    {
        var (employee, type) = await SeedAsync(0);
        var past = await host.CreateApplicationAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today.AddDays(-3)));

        Assert.True((await SubmitAtAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today.AddDays(1)), 17, 0)).IsSuccess);
        ResultAssert.FailedOnField(await host.Submit(past), "startDate", "Annual Leave must be requested before 09:00 on 06/11/2026.");
    }

    [Fact]
    public async Task Without_a_cutoff_past_leave_is_accepted_as_before()
    {
        var (employee, type) = await SeedAsync(null);

        ResultAssert.Succeeded(await SubmitAtAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today.AddDays(-3)), 17, 0));
    }

    [Theory]
    [InlineData("Morning", 9, 0, false)]
    [InlineData("Afternoon", 13, 29, true)]
    [InlineData("Afternoon", 13, 30, false)]
    public async Task Afternoon_leave_counts_from_the_second_half(string period, int hour, int minute, bool accepted)
    {
        var (employee, type) = await SeedAsync(0);

        var result = await SubmitAtAsync(
            LeaveFixtures.NewApplication(employee.Id, type.Id, Today, halfDay: true) with { HalfDayPeriod = period }, hour, minute);

        Assert.Equal(accepted, result.IsSuccess);
    }

    [Theory]
    [InlineData(21, 59, true)]
    [InlineData(22, 0, false)]
    public async Task A_night_shift_counts_from_its_own_start(int hour, int minute, bool accepted)
    {
        var (employee, type) = await SeedAsync(0, new TimeOnly(22, 0), new TimeOnly(6, 0), night: true);

        var result = await SubmitAtAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today), hour, minute);

        Assert.Equal(accepted, result.IsSuccess);
    }

    [Fact]
    public async Task Leave_that_starts_on_days_off_counts_from_its_first_working_day()
    {
        var (employee, type) = await SeedAsync(0);
        host.AddHoliday(Today, "Sample holiday");

        // Saturday to Tuesday: the weekend and Monday's holiday are not worked, so Tuesday 09:00 decides.
        ResultAssert.Succeeded(await SubmitAtAsync(
            LeaveFixtures.NewApplication(employee.Id, type.Id, Today.AddDays(-2), Today.AddDays(1)), 17, 0));
    }

    [Fact]
    public async Task Hr_may_submit_late_for_someone_else_but_not_for_themselves()
    {
        var (employee, type) = await SeedAsync(0);
        host.Clock.TimeNow = new TimeOnly(10, 0);
        var first = await host.CreateApplicationAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today));

        host.User.EmployeeId = employee.Id;
        Assert.True((await host.Submit(first)).IsFailure);

        host.User.EmployeeId = employee.Id + 1000;
        ResultAssert.Succeeded(await host.Submit(first));
    }

    [Fact]
    public async Task A_manager_is_not_exempt_for_a_direct_report()
    {
        var (employee, type) = await SeedAsync(0);
        host.Clock.TimeNow = new TimeOnly(10, 0);
        var draft = await host.CreateApplicationAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Today));
        host.User.EmployeeId = employee.Id + 1000;
        host.Team.Set([employee.Id]);
        host.Permissions.Only("leave:View", "leave:Create", "leave:Approve");

        ResultAssert.FailedOnField(await host.Submit(draft), "startDate", "Annual Leave must be requested before 09:00 on 09/11/2026.");
    }

    [Theory]
    [InlineData(null, 8, 59, "2026-11-09 09:00", false)]
    [InlineData(null, 9, 0, "2026-11-09 09:00", true)]
    [InlineData("Afternoon", 9, 0, "2026-11-09 13:30", false)]
    public async Task The_form_is_told_the_deadline_that_the_submit_checks(string? period, int hour, int minute, string before, bool tooLate)
    {
        var (employee, type) = await SeedAsync(0);
        host.User.EmployeeId = employee.Id;
        host.Permissions.Only("leave:View", "leave:Create");
        host.Clock.TimeNow = new TimeOnly(hour, minute);
        HalfDayPeriod? half = period is null ? null : Enum.Parse<HalfDayPeriod>(period);

        var found = ResultAssert.Succeeded(await host.Get<ILeaveDeadlinePreviewHandler>().HandleAsync(
            new LeaveDeadlinePreviewRequest(employee.Id, type.Id, Today, Today, half), default));

        Assert.Equal((DateTime.Parse(before, CultureInfo.InvariantCulture), tooLate), (found.ApplyBefore!.Value, found.IsTooLate));
    }

    [Fact]
    public async Task The_form_gets_no_deadline_without_a_cutoff_and_none_of_a_colleague()
    {
        var (employee, type) = await SeedAsync(null);
        var preview = host.Get<ILeaveDeadlinePreviewHandler>();
        host.User.EmployeeId = employee.Id;
        host.Permissions.Only("leave:View", "leave:Create");

        var none = await preview.HandleAsync(new LeaveDeadlinePreviewRequest(employee.Id, type.Id, Today, Today), default);
        Assert.Equal(new LeaveDeadlinePreviewDto(null, false), ResultAssert.Succeeded(none));
        Assert.True((await preview.HandleAsync(new LeaveDeadlinePreviewRequest(employee.Id, type.Id, Today, Today.AddYears(50)), default)).IsFailure);
        Assert.True((await preview.HandleAsync(new LeaveDeadlinePreviewRequest(employee.Id + 1000, type.Id, Today, Today), default)).IsFailure);
    }

    [Theory]
    [InlineData(10080, true)]
    [InlineData(-10080, true)]
    [InlineData(10081, false)]
    [InlineData(-10081, false)]
    public async Task The_cutoff_is_within_seven_days(int cutoff, bool accepted)
    {
        var result = await host.CreateType(LeaveFixtures.NewType() with { ApplyCutoffMinutes = (short)cutoff });

        if (accepted)
        {
            Assert.Equal((short)cutoff, ResultAssert.Succeeded(result).ApplyCutoffMinutes);
        }
        else
        {
            ResultAssert.FailedOnField(result, "applyCutoffMinutes", "The apply cutoff must be within 7 days of the shift start.");
        }
    }
}
