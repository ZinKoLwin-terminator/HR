using Microsoft.SqlServer.Dac;

namespace Apex.Hrms.IntegrationTests.Support;

[CollectionDefinition(Name)]
public sealed class SqlServerFixtureDefinition : ICollectionFixture<DatabaseFixture>
{
    /// <summary>One collection for every integration test: they share one database, so they run one at a time.</summary>
    public const string Name = "SqlServer";
}

/// <summary>
/// Deploys the schema of the SSDT database project (its dacpac) into <c>HR_IntegrationTests</c> once per test run.
/// The deployment is an upgrade: it creates the database when it is missing, never drops objects that are not in the
/// dacpac and refuses changes that could lose data. Tests commit their rows and delete them again (see <see cref="TestRows"/>); the
/// fixture checks at the start and at the end of the run that no row with a test code is left.
/// </summary>
public sealed class DatabaseFixture : IAsyncLifetime
{
    public Task InitializeAsync()
    {
        if (SqlServerEnvironment.UnavailableReason is not null)
        {
            return Task.CompletedTask;
        }

        return Task.Run(async () =>
        {
            Deploy();
            await AssertNoTestRowsAsync("A previous run left test data behind (start of run).");
            await TestAdministrator.CreateAsync();
        });
    }

    public async Task DisposeAsync()
    {
        if (SqlServerEnvironment.UnavailableReason is null)
        {
            await TestRows.DeleteAsync(TestAdministrator.Tag);
            await AssertNoTestRowsAsync("A test did not clean up its rows (end of run).");
        }
    }

    private static void Deploy()
    {
        var services = new DacServices(SqlServerEnvironment.ServerConnectionString);
        using var package = DacPackage.Load(SqlServerEnvironment.DacpacPath);
        var options = new DacDeployOptions
        {
            CreateNewDatabase = false,
            BlockOnPossibleDataLoss = true,
            DropObjectsNotInSource = false,

            // As deploy/vps/publish-schema.ps1 does: a NOT NULL column appended to a temporal table (hr.Employee.PaymentMethod,
            // pay.PayItem.Source) also lands in its history table, which has no defaults, so without this a history table that
            // already holds rows (this database keeps the history of every test run) makes the deployment fail.
            GenerateSmartDefaults = true,
        };
        services.Deploy(package, SqlServerEnvironment.DatabaseName, upgradeExisting: true, options);
    }

    private static async Task AssertNoTestRowsAsync(string problem)
    {
        var disabledTriggers = await TestRows.DisabledPayTriggersAsync();
        if (disabledTriggers != 0)
        {
            throw new InvalidOperationException(
                $"{problem} {disabledTriggers} trigger(s) of the pay schema are disabled in {SqlServerEnvironment.DatabaseName}. The payroll cleanup disables them only while it deletes test rows; enable them again with ENABLE TRIGGER ALL ON each pay table (in that database only).");
        }

        var leftovers = await TestRows.CountAsync(TestRows.TagFamily);
        if (leftovers.Count != 0)
        {
            var detail = string.Join(", ", leftovers.Select(pair => $"{pair.Key}: {pair.Value}"));
            throw new InvalidOperationException(
                $"{problem} {leftovers.Values.Sum()} row(s) tagged '{TestRows.TagFamily}' (code, work email, account email or role name) remain in {SqlServerEnvironment.DatabaseName} ({detail}). " +
                $"Delete them (child tables first: accounts, leave applications, policies and types, employees, then org tables) in that database only.");
        }
    }
}
