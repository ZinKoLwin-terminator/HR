using System.Text.Json;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// The HR side of the emulator test <c>hr_employee_app/integration_test/leaver_test.dart</c>, started only by
/// <c>hr_employee_app/tool/run-leaver-test.sh</c>: it seeds a fictional employee with an account in <c>HR_IntegrationTests</c>, records
/// the exit when the script asks for it, and removes everything again. The two talk through files in the folder
/// <c>HRMS_LEAVER_DIR</c>: <c>defines.json</c> (out), <c>go</c> (in), <c>exited</c> (out) and <c>finish</c> (in, ends the wait at any time).
/// Skipped in every ordinary run.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class EmulatorLeaverHost : MobileApiTest
{
    private static readonly TimeSpan Patience = TimeSpan.FromMinutes(30);

    [LeaverHostFact]
    public async Task Seeds_a_leaver_and_records_the_exit_when_the_emulator_is_ready()
    {
        var folder = Environment.GetEnvironmentVariable(LeaverHostFactAttribute.FolderVariable)!;
        var employee = await SeedEmployeeAsync(await SeedOrganizationAsync());
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "leaver"), roleName: EmployeeRole, employeeId: employee.Id);

        // The account lives only as long as this test; the script empties the file at its end.
        await WriteAsync(folder, "defines.json", JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["APP_ENV"] = "development",
            ["USE_MOCK_DATA"] = "false",
            ["API_BASE_URL"] = "http://10.0.2.2:5000/api/v1",
            ["LEAVER_CODE"] = employee.EmployeeCode,
            ["LEAVER_PASSWORD"] = account.Password,
        }));

        Assert.True(await WaitForAsync(folder, "go"), "The app never signed in, so no exit was recorded.");
        var today = DateOnly.FromDateTime(Time.GetUtcNow().UtcDateTime);
        var exited = Succeeded(await RunCommand<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(employee.Id, Requests.Version(employee.RowVersion), today, "Resigned")));
        await WriteAsync(folder, "exited", exited.EmploymentStatus);

        // The account must stay until the app has tried to sign in again.
        await WaitForAsync(folder, "finish");
    }

    /// <summary>Written under another name first, so the script never reads half a file.</summary>
    private static async Task WriteAsync(string folder, string name, string text)
    {
        var target = Path.Combine(folder, name);
        await File.WriteAllTextAsync(target + ".tmp", text);
        File.Move(target + ".tmp", target);
    }

    /// <summary>True when the file appears, false when <c>finish</c> does first.</summary>
    private static async Task<bool> WaitForAsync(string folder, string name)
    {
        var end = DateTime.UtcNow + Patience;
        while (DateTime.UtcNow < end)
        {
            if (File.Exists(Path.Combine(folder, name)))
            {
                return true;
            }

            if (File.Exists(Path.Combine(folder, "finish")))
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
            Skip = "Started by hr_employee_app/tool/run-leaver-test.sh only.";
        }
        else if (SqlServerEnvironment.UnavailableReason is { } reason)
        {
            Skip = reason;
        }
    }
}
