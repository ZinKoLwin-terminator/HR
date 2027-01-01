using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// docs/test-data/sql/seed-sandwich-leave.sql against the real schema: the days it stores are the ones the rule finds, and it removes
/// everything it added. The guard of the script names the developer database, so the test puts the name of the test database there.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class SandwichLeaveSeedTests : DatabaseTest
{
    private const string Leave =
        "SELECT a.Id FROM lve.LeaveApplication a JOIN hr.Employee e ON e.Id = a.EmployeeId WHERE e.EmployeeCode = @code AND a.StartDate = "
        + "(SELECT {0}(b.StartDate) FROM lve.LeaveApplication b WHERE b.EmployeeId = e.Id)";

    private static async Task RunAsync(bool remove = false)
    {
        var script = (await File.ReadAllTextAsync(ScriptPath())).ReplaceLineEndings("\n");
        script = Replaced(script, "IF DB_NAME() <> N'HR'", $"IF DB_NAME() <> N'{SqlServerEnvironment.DatabaseName}'");
        script = Replaced(script, "DECLARE @remove bit = 0;", $"DECLARE @remove bit = {(remove ? 1 : 0)};");
        foreach (var batch in script.Split("\nGO\n", StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            await Sql.ExecuteAsync(batch);
        }
    }

    private static string Replaced(string script, string text, string replacement)
    {
        Assert.Contains(text, script, StringComparison.Ordinal);
        return script.Replace(text, replacement, StringComparison.Ordinal);
    }

    private static string ScriptPath()
    {
        for (var folder = new DirectoryInfo(AppContext.BaseDirectory); folder is not null; folder = folder.Parent)
        {
            var path = Path.Combine(folder.FullName, "docs", "test-data", "sql", "seed-sandwich-leave.sql");
            if (File.Exists(path))
            {
                return path;
            }
        }

        throw new FileNotFoundException("seed-sandwich-leave.sql was not found above the test binaries.");
    }

    private async Task<LeaveApplicationDto> LeaveAsync(string code, bool last = false)
    {
        var id = await Sql.ScalarAsync<int>(Leave.Replace("{0}", last ? "MAX" : "MIN", StringComparison.Ordinal), ("@code", code));
        return Succeeded(await Get<LeaveApplicationDto>(id));
    }

    private static string Outcomes(params LeaveApplicationDto[] leaves) =>
        string.Join(", ", leaves.Select(leave => string.Join("+", leave.UnpaidDays.Select(day => day.Outcome)) is { Length: > 0 } text ? text : "-"));

    private async Task<LeaveApplicationDto> WorkedOutAgainAsync(LeaveApplicationDto leave) =>
        Succeeded(await RunCommand<RefreshUnpaidDaysCommand, LeaveApplicationDto>(new RefreshUnpaidDaysCommand(leave.Id, Requests.Version(leave.RowVersion))));

    [IntegrationFact]
    public async Task The_examples_are_what_the_rule_decides_and_go_away_again()
    {
        await SeedOrganizationAsync();
        await RunAsync(remove: true);
        try
        {
            await RunAsync();
            await RunAsync(); // adds nothing the second time
            Assert.Equal(11, await Sql.ScalarAsync<int>(
                "SELECT COUNT(*) FROM lve.LeaveApplication a JOIN hr.Employee e ON e.Id = a.EmployeeId WHERE e.EmployeeCode LIKE 'SWX-%'"));

            var expected = new Dictionary<string, string>
            {
                ["SWX-001"] = "Unpaid, Unpaid",
                ["SWX-003"] = "Unpaid, Waived",
                ["SWX-004"] = "-, -",
                ["SWX-005"] = "-, -",
                ["SWX-006"] = "-, -",
            };
            foreach (var (code, outcomes) in expected)
            {
                Assert.Equal((code, outcomes), (code, Outcomes(await LeaveAsync(code), await LeaveAsync(code, last: true))));
                await WorkedOutAgainAsync(await LeaveAsync(code));
                await WorkedOutAgainAsync(await LeaveAsync(code, last: true));
                Assert.Equal((code, outcomes), (code, Outcomes(await LeaveAsync(code), await LeaveAsync(code, last: true))));
            }

            // The one to approve by hand.
            var monday = await LeaveAsync("SWX-002", last: true);
            Assert.Equal(("Submitted", "-"), (monday.Status, Outcomes(await LeaveAsync("SWX-002"))));
            Succeeded(await RunCommand<ApproveLeaveCommand, LeaveApplicationDto>(new ApproveLeaveCommand(monday.Id, Requests.Version(monday.RowVersion), null)));
            Assert.Equal("Unpaid, Unpaid", Outcomes(await LeaveAsync("SWX-002"), await LeaveAsync("SWX-002", last: true)));
        }
        finally
        {
            await RunAsync(remove: true);
        }

        Assert.Equal(0, await Sql.ScalarAsync<int>(
            "SELECT (SELECT COUNT(*) FROM org.Company WHERE Code = 'SWDEMO') + (SELECT COUNT(*) FROM hr.Employee WHERE EmployeeCode LIKE 'SWX-%') + (SELECT COUNT(*) FROM lve.LeaveType WHERE Code LIKE 'SW-%')"));
    }
}
