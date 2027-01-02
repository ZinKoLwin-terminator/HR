using System.Globalization;
using System.Text.Json;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// The HR side of the emulator test <c>hr_employee_app/integration_test/sandwich_leave_test.dart</c>, started only by
/// <c>hr_employee_app/tool/run-sandwich-test.sh</c>: it seeds a company with the sandwich rule on, a manager and an employee with
/// accounts in <c>HR_IntegrationTests</c>, keeps the Friday paid when the script asks for it, and removes everything again.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class EmulatorSandwichHost : MobileApiTest
{
    [LeaverHostFact]
    public async Task Seeds_a_team_and_keeps_a_day_paid_when_the_emulator_is_ready()
    {
        var org = await SeedOrganizationAsync();
        var type = Succeeded(await Create(Requests.LeaveType() with { SandwichRule = true }));
        await SeedLeavePolicyAsync(type.Id);
        Succeeded(await InScopeAsync(sp => sp.GetRequiredService<ISandwichLeaveRuleHandler>().CreateAsync(
            new SandwichLeaveRuleRequest(org.Company.Id, true, true, 5, new DateOnly(2026, 1, 1)), default)));
        var anna = await HireAsync(org, "1", "anna");
        var ben = await HireAsync(org, "2", "ben", anna.Id);
        var manager = await TestAccounts.CreateAsync(
            TestAccounts.EmailFor(Tag, "manager"),
            roleName: await RoleAsync("Manager", "leave:View", "leave:Create", "leave:Approve"),
            employeeId: anna.Id);
        var employee = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "employee"), roleName: EmployeeRole, employeeId: ben.Id);

        // The phone and the mobile API run on the real clock, not on the one of the tests.
        var friday = await FreeFridayAsync(DateOnly.FromDateTime(DateTime.Today).AddDays(14));
        await EmulatorFiles.WriteAsync("defines.json", JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["APP_ENV"] = "development",
            ["USE_MOCK_DATA"] = "false",
            ["API_BASE_URL"] = EmulatorFiles.ApiBaseUrl,
            ["HRMS_E2E_PORT"] = EmulatorFiles.ApiPort,
            ["HRMS_E2E_PHONE"] = EmulatorFiles.IsPhone,
            ["HRMS_E2E_ALLOW_WRITES"] = "1",
            ["SANDWICH_EMPLOYEE"] = ben.EmployeeCode,
            ["SANDWICH_EMPLOYEE_PASSWORD"] = employee.Password,
            ["SANDWICH_MANAGER"] = anna.EmployeeCode,
            ["SANDWICH_MANAGER_PASSWORD"] = manager.Password,
            ["SANDWICH_FRIDAY"] = friday.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        }));

        Assert.True(await EmulatorFiles.WaitForAsync("go"), "The app never showed the unpaid day, so nothing was kept paid.");
        var id = await Sql.ScalarAsync<int>(
            "SELECT Id FROM lve.LeaveApplication WHERE EmployeeId = @id AND StartDate = @day", ("@id", ben.Id), ("@day", friday));
        var leave = Succeeded(await Get<LeaveApplicationDto>(id));
        leave = Succeeded(await RunCommand<WaiveUnpaidDaysCommand, LeaveApplicationDto>(
            new WaiveUnpaidDaysCommand(id, Requests.Version(leave.RowVersion), null, "Family emergency")));
        await EmulatorFiles.WriteAsync("done", Assert.Single(leave.UnpaidDays).Outcome);

        await EmulatorFiles.WaitForAsync("finish");
    }

    /// <summary>A Friday without a holiday of any company from the day before it to the Tuesday after it.</summary>
    private static async Task<DateOnly> FreeFridayAsync(DateOnly from)
    {
        var day = from.AddDays(((int)DayOfWeek.Friday - (int)from.DayOfWeek + 7) % 7);
        while (await Sql.ScalarAsync<int>(
            "SELECT COUNT(*) FROM att.Holiday WHERE [Date] BETWEEN @from AND @to", ("@from", day.AddDays(-1)), ("@to", day.AddDays(4))) > 0)
        {
            day = day.AddDays(7);
        }

        return day;
    }
}
