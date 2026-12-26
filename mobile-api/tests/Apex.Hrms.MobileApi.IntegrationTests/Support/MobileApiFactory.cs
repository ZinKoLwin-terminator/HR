using System.Globalization;
using System.Security.Cryptography;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.IntegrationTests.Support;

/// <summary>
/// The real mobile API host on the test database, with the clock of the test. The appsettings name the developer database
/// <c>HR</c>, so the override is set three ways (environment, host setting, in-memory source), as in the web API's ApiFactory, and
/// <see cref="EnsurePointsAtTestDatabase"/> refuses anything else. Files go to one private temporary folder, removed with the host.
/// </summary>
internal sealed class MobileApiFactory : WebApplicationFactory<Program>
{
    private const string Key = "ConnectionStrings:Hrms";

    private readonly TimeProvider clock;

    private readonly string folder = Path.Combine(Path.GetTempPath(), "hrms-mobile-it-" + Guid.NewGuid().ToString("N"));

    public MobileApiFactory(TimeProvider clock)
    {
        this.clock = clock;
        Environment.SetEnvironmentVariable(Key.Replace(":", "__", StringComparison.Ordinal), SqlServerEnvironment.ConnectionString);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        const int Unlimited = 10000;
        builder.UseEnvironment("Development");
        builder.UseSetting(Key, SqlServerEnvironment.ConnectionString);

        // Host settings, not ConfigureAppConfiguration: the host reads these while it registers its services.
        builder.UseSetting("Email:DevelopmentFolder", Path.Combine(folder, "mail"));
        builder.UseSetting("Kpi:EvidenceFolder", Path.Combine(folder, "evidence"));
        builder.UseSetting("Grievance:FileFolder", Path.Combine(folder, "grievance"));
        builder.UseSetting("Announcement:FileFolder", Path.Combine(folder, "announcement"));
        builder.UseSetting("Employee:PhotoFolder", Path.Combine(folder, "photo"));

        // A random pseudonym key for this host only: never the development placeholder, never a real secret.
        builder.UseSetting("Grievance:PseudonymKey", Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)));
        builder.UseSetting("MobileAuth:RateLimit:PermitsPerMinute", Unlimited.ToString(CultureInfo.InvariantCulture));
        builder.UseSetting("Kpi:EvidenceUploadsPerMinute", Unlimited.ToString(CultureInfo.InvariantCulture));
        builder.ConfigureAppConfiguration((_, configuration) =>
            configuration.AddInMemoryCollection(new Dictionary<string, string?> { [Key] = SqlServerEnvironment.ConnectionString }));
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton(clock);

            // The host issues tokens with the clock above, but the JWT library checks their lifetime with the real one: the same check
            // (same allowed skew), on the clock of the test.
            services.PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme, options =>
                options.TokenValidationParameters.LifetimeValidator = (notBefore, expires, _, parameters) =>
                {
                    var now = clock.GetUtcNow().UtcDateTime;
                    return expires is { } end && end + parameters.ClockSkew > now && (notBefore is not { } start || start - parameters.ClockSkew <= now);
                });
        });
    }

    /// <summary>Builds the host and checks which database it is configured for. Call before the first request.</summary>
    public void EnsurePointsAtTestDatabase()
    {
        var configured = Services.GetRequiredService<IConfiguration>()[Key];
        if (configured is null || new SqlConnectionStringBuilder(configured).InitialCatalog != SqlServerEnvironment.DatabaseName)
        {
            throw new InvalidOperationException($"The mobile API host is not configured for {SqlServerEnvironment.DatabaseName}; refusing to send requests.");
        }
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing && Directory.Exists(folder))
        {
            Directory.Delete(folder, recursive: true);
        }
    }
}
