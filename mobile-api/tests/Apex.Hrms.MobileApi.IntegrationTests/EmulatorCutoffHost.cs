using System.Globalization;
using System.Text.Json;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// The HR side of the emulator test <c>hr_employee_app/integration_test/leave_cutoff_test.dart</c>, started only by
/// <c>hr_employee_app/tool/run-cutoff-test.sh</c>: it seeds an employee on a 09:00 shift and a leave type that must be requested
/// seven days ahead in <c>HR_IntegrationTests</c>, moves the cutoff to the start of the shift when the script asks for it, checks
/// that only the accepted request is left, and removes everything again.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class EmulatorCutoffHost : MobileApiTest
{
    /// <summary>The app does not see the cutoff, so the colour tells it that HR has changed the type.</summary>
    private const string ChangedColor = "#2e7d32";

    [LeaverHostFact]
    public async Task Seeds_a_cutoff_and_changes_it_when_the_emulator_is_ready()
    {
        var org = await SeedOrganizationAsync();
        var shift = await SeedDayShiftAsync();
        var type = Succeeded(await Create(Requests.LeaveType() with { ApplyCutoffMinutes = -7 * 24 * 60 }));
        await SeedLeavePolicyAsync(type.Id);
        var mia = await HireAsync(org, "1", "mia", shiftId: shift.Id);
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "employee"), roleName: EmployeeRole, employeeId: mia.Id);

        // The phone and the mobile API run on the real clock, not on the one of the tests.
        var today = DateOnly.FromDateTime(DateTime.Today);
        var coming = await WorkingDayAsync(today, 1);
        var past = await WorkingDayAsync(today, -1);
        Assert.True(coming < today.AddDays(7), "The next working day is a week away, so it is not too late for it.");
        await EmulatorFiles.WriteAsync("defines.json", JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["APP_ENV"] = "development",
            ["USE_MOCK_DATA"] = "false",
            ["API_BASE_URL"] = EmulatorFiles.ApiBaseUrl,
            ["HRMS_E2E_PORT"] = EmulatorFiles.ApiPort,
            ["HRMS_E2E_PHONE"] = EmulatorFiles.IsPhone,
            ["HRMS_E2E_ALLOW_WRITES"] = "1",
            ["CUTOFF_EMPLOYEE"] = mia.EmployeeCode,
            ["CUTOFF_EMPLOYEE_PASSWORD"] = account.Password,
            ["CUTOFF_COMING"] = Text(coming),
            ["CUTOFF_PAST"] = Text(past),
            ["CUTOFF_CHANGED_COLOR"] = ChangedColor,
        }));

        Assert.True(await EmulatorFiles.WaitForAsync("go"), "The app never showed the refusal, so the cutoff was not changed.");
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM lve.LeaveApplication WHERE EmployeeId = @id", ("@id", mia.Id)));
        var changed = Succeeded(await Update(type.Id, Requests.LeaveTypeUpdate(type) with { ApplyCutoffMinutes = 0, Color = ChangedColor }));
        await EmulatorFiles.WriteAsync("done", $"cutoff {changed.ApplyCutoffMinutes} minutes");

        await EmulatorFiles.WaitForAsync("finish");
        var left = await Sql.ScalarAsync<string>(
            "SELECT STRING_AGG(CONCAT(CONVERT(char(10), StartDate, 23), ' ', Status), ', ') FROM lve.LeaveApplication WHERE EmployeeId = @id",
            ("@id", mia.Id));
        Assert.Equal($"{Text(coming)} Submitted", left);
    }

    private static string Text(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>The nearest Monday to Friday before or after the day that is no holiday of any company.</summary>
    private static async Task<DateOnly> WorkingDayAsync(DateOnly from, int step)
    {
        var day = from.AddDays(step);
        while (day.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday
            || await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM att.Holiday WHERE [Date] = @day", ("@day", day)) > 0)
        {
            day = day.AddDays(step);
        }

        return day;
    }
}
