using System.Text.Json;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// The HR side of the emulator test <c>hr_employee_app/integration_test/leaver_test.dart</c>, started only by
/// <c>hr_employee_app/tool/run-leaver-test.sh</c>: it seeds a fictional employee with an account in <c>HR_IntegrationTests</c>, records
/// the exit when the script asks for it, and removes everything again. The two talk through files in the folder
/// <c>HRMS_LEAVER_DIR</c>: <c>defines.json</c> (out), <c>go</c> (in), <c>done</c> (out) and <c>finish</c> (in, ends the wait at any time).
/// Skipped in every ordinary run.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class EmulatorLeaverHost : MobileApiTest
{
    [LeaverHostFact]
    public async Task Seeds_a_leaver_and_records_the_exit_when_the_emulator_is_ready()
    {
        var employee = await SeedEmployeeAsync(await SeedOrganizationAsync());
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "leaver"), roleName: EmployeeRole, employeeId: employee.Id);

        // The account lives only as long as this test; the script empties the file at its end.
        await EmulatorFiles.WriteAsync("defines.json", JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["APP_ENV"] = "development",
            ["USE_MOCK_DATA"] = "false",
            ["API_BASE_URL"] = EmulatorFiles.ApiBaseUrl,
            ["HRMS_E2E_PORT"] = EmulatorFiles.ApiPort,
            ["HRMS_E2E_PHONE"] = EmulatorFiles.IsPhone,
            ["HRMS_E2E_ALLOW_WRITES"] = "1",
            ["LEAVER_CODE"] = employee.EmployeeCode,
            ["LEAVER_PASSWORD"] = account.Password,
        }));

        Assert.True(await EmulatorFiles.WaitForAsync("go"), "The app never signed in, so no exit was recorded.");
        var today = DateOnly.FromDateTime(Time.GetUtcNow().UtcDateTime);
        var exited = Succeeded(await RunCommand<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(employee.Id, Requests.Version(employee.RowVersion), today, "Resigned")));
        await EmulatorFiles.WriteAsync("done", exited.EmploymentStatus);

        // The account must stay until the app has tried to sign in again.
        await EmulatorFiles.WaitForAsync("finish");
    }
}

/// <summary>The files an emulator script and its HR side talk through, in the folder <c>HRMS_LEAVER_DIR</c>.</summary>
internal static class EmulatorFiles
{
    private static readonly TimeSpan Patience = TimeSpan.FromMinutes(30);

    private static string Folder => Environment.GetEnvironmentVariable(LeaverHostFactAttribute.FolderVariable)!;

    /// <summary>The port the script starts the mobile API on: 5000 unless it is in use and the run names another one.</summary>
    public static string ApiPort => Environment.GetEnvironmentVariable("HRMS_E2E_PORT") is { Length: > 0 } port ? port : "5000";

    /// <summary>"true" for a phone on the USB cable, which reaches this PC through <c>adb reverse</c>.</summary>
    public static string IsPhone => Environment.GetEnvironmentVariable("HRMS_E2E_PHONE") == "true" ? "true" : "false";

    /// <summary>The mobile API of the script, as the emulator or the phone sees it.</summary>
    public static string ApiBaseUrl => $"http://{(IsPhone == "true" ? "127.0.0.1" : "10.0.2.2")}:{ApiPort}/api/v1";

    /// <summary>Written under another name first, so the script never reads half a file.</summary>
    public static async Task WriteAsync(string name, string text)
    {
        var target = Path.Combine(Folder, name);
        await File.WriteAllTextAsync(target + ".tmp", text);
        File.Move(target + ".tmp", target);
    }

    /// <summary>True when the file appears, false when <c>finish</c> does first.</summary>
    public static async Task<bool> WaitForAsync(string name)
    {
        var end = DateTime.UtcNow + Patience;
        while (DateTime.UtcNow < end)
        {
            if (File.Exists(Path.Combine(Folder, name)))
            {
                return true;
            }

            if (File.Exists(Path.Combine(Folder, "finish")))
            {
                return false;
            }

            await Task.Delay(500);
        }

        throw new TimeoutException($"Waited {Patience.TotalMinutes} minutes for '{name}'.");
    }
}

/// <summary>Runs only when the emulator script names its folder; skipped otherwise.</summary>
[AttributeUsage(AttributeTargets.Method)]
internal sealed class LeaverHostFactAttribute : FactAttribute
{
    public const string FolderVariable = "HRMS_LEAVER_DIR";

    public LeaverHostFactAttribute()
    {
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(FolderVariable)))
        {
            Skip = "Started by the scripts in hr_employee_app/tool only.";
        }
        else if (SqlServerEnvironment.UnavailableReason is { } reason)
        {
            Skip = reason;
        }
    }
}
