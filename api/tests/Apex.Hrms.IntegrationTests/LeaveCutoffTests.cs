using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The apply cutoff of a leave type against the real schema: the column and its check constraint, the shift read from the
/// database, and the submit route. The handlers use the test clock: Monday 2026-11-09, 14:30 in Yangon.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class LeaveCutoffTests : DatabaseTest
{
    private static readonly DateOnly Today = new(2026, 11, 9);

    private async Task<(EmployeeDto Employee, LeaveTypeDto Type)> SeedAsync(short? cutoff, TimeOnly start, TimeOnly end, bool night = false)
    {
        var org = await SeedOrganizationAsync();
        var shift = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<ICreateHandler<ShiftCreateRequest, ShiftDto>>().HandleAsync(
            new ShiftCreateRequest(Code("SFT"), Name("Shift"), start, end, 60, 15, [1, 2, 3, 4, 5], night, "#3f6fd8", "Active"), default)));
        var employee = Succeeded(await Create(
            Requests.Employee(org.Company.Id, org.Branch.Id, org.Department.Id, org.Position.Id, org.Grade.Id, "1") with { ShiftId = shift.Id }));
        var type = Succeeded(await Create(Requests.LeaveType() with { ApplyCutoffMinutes = cutoff }));
        return (employee, type);
    }

    private Task<Result<LeaveApplicationDto>> Submit(LeaveApplicationDto draft) =>
        RunCommand<SubmitLeaveCommand, LeaveApplicationDto>(new SubmitLeaveCommand(draft.Id, Requests.Version(draft.RowVersion)));

    private static Task<string> StatusOfAsync(int id) =>
        Sql.ScalarAsync<string>("SELECT Status FROM lve.LeaveApplication WHERE Id = @id", ("@id", id));

    [IntegrationFact]
    public async Task The_cutoff_is_stored_changed_and_cleared_and_the_column_is_checked()
    {
        var type = Succeeded(await Create(Requests.LeaveType() with { ApplyCutoffMinutes = -60 }));
        Assert.Equal(-60, await Sql.ScalarAsync<short>("SELECT ApplyCutoffMinutes FROM lve.LeaveType WHERE Id = @id", ("@id", type.Id)));
        Assert.Equal((short)-60, Succeeded(await Get<LeaveTypeDto>(type.Id)).ApplyCutoffMinutes);

        var changed = Succeeded(await Update(type.Id, Requests.LeaveTypeUpdate(type) with { ApplyCutoffMinutes = 120 }));
        Assert.Equal((short)120, changed.ApplyCutoffMinutes);
        Assert.Null(Succeeded(await Update(type.Id, Requests.LeaveTypeUpdate(changed))).ApplyCutoffMinutes);

        foreach (var (minutes, error) in new[] { (-10081, 547), (10081, 547), (-10080, 0), (10080, 0) })
        {
            Assert.Equal(error, await Sql.ErrorNumberOfAsync(
                $"UPDATE lve.LeaveType SET ApplyCutoffMinutes = {minutes} WHERE Id = @id", ("@id", type.Id)));
        }
    }

    [IntegrationFact]
    public async Task An_employee_is_refused_after_the_shift_started_and_hr_may_submit_for_them()
    {
        var (employee, type) = await SeedAsync(0, new TimeOnly(9, 0), new TimeOnly(18, 0));
        var today = await SeedLeaveApplicationAsync(employee.Id, type.Id, Today);
        var tomorrow = await SeedLeaveApplicationAsync(employee.Id, type.Id, Today.AddDays(1));

        CurrentEmployeeId = employee.Id;
        Assert.Contains("apply before 09:00 on 09/11/2026", FailedOnField(await Submit(today), "startDate"), StringComparison.Ordinal);
        Assert.Equal("Draft", await StatusOfAsync(today.Id));
        Succeeded(await Submit(tomorrow));

        CurrentEmployeeId = null;
        Succeeded(await Submit(today));
        Assert.Equal("Submitted", await StatusOfAsync(today.Id));
    }

    [IntegrationFact]
    public async Task The_minutes_move_the_deadline_to_the_minute()
    {
        var (employee, type) = await SeedAsync(120, new TimeOnly(9, 0), new TimeOnly(18, 0));
        var draft = await SeedLeaveApplicationAsync(employee.Id, type.Id, Today);
        CurrentEmployeeId = employee.Id;

        // 14:30 back to 11:00, the deadline, and then to 10:59.
        Time.Advance(TimeSpan.FromMinutes(-210));
        FailedOnField(await Submit(draft), "startDate");
        Time.Advance(TimeSpan.FromMinutes(-1));
        Succeeded(await Submit(draft));
    }

    [IntegrationFact]
    public async Task A_night_shift_is_still_in_time_in_the_afternoon()
    {
        var (employee, type) = await SeedAsync(0, new TimeOnly(22, 0), new TimeOnly(6, 0), night: true);
        var draft = await SeedLeaveApplicationAsync(employee.Id, type.Id, Today);
        CurrentEmployeeId = employee.Id;

        Succeeded(await Submit(draft));
    }

    [IntegrationFact]
    public async Task The_route_answers_400_on_the_start_date_for_a_signed_in_employee()
    {
        var (employee, type) = await SeedAsync(0, new TimeOnly(9, 0), new TimeOnly(18, 0));
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "mia"), roleName: "Employee", employeeId: employee.Id);
        using var factory = new ApiFactory();
        factory.EnsurePointsAtTestDatabase();
        using var client = factory.CreateBrowserClient(out _);
        await client.SignInAsync(account);

        // The host uses the real clock: a Monday at least a week ago is past any deadline.
        var past = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-7);
        while (past.DayOfWeek != DayOfWeek.Monday)
        {
            past = past.AddDays(-1);
        }

        var created = await client.PostAsJsonAsync("/api/leave-applications", Requests.LeaveApplication(employee.Id, type.Id, past, past.AddDays(1)));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var draft = (await created.Content.ReadFromJsonAsync<LeaveApplicationDto>())!;
        var refused = await client.PostAsJsonAsync(
            $"/api/leave-applications/{draft.Id}/submit", new { rowVersion = Requests.Version(draft.RowVersion) });

        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        var problem = await refused.Content.ReadFromJsonAsync<JsonElement>();
        Assert.StartsWith("Too late: apply before 09:00 on", problem.GetProperty("errors").GetProperty("startDate")[0].GetString(), StringComparison.Ordinal);
        Assert.Equal("Draft", await StatusOfAsync(draft.Id));
    }
}
