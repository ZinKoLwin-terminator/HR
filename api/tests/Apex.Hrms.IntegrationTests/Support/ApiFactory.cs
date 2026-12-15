using System.Net.Http.Json;
using Apex.Hrms.TestSupport;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests.Support;

/// <summary>
/// The real API host with its connection string pointed at the test database. The appsettings default names the
/// developer database <c>HR</c>, so the override is set three ways (environment, host setting, in-memory source) and
/// the host refuses to start when the resulting setting is anything but the test database.
/// The host runs in Development; its mail goes to a private temporary folder (never <c>App_Data</c>) and its sign-in
/// rate limit and its evidence upload limit are raised so the many sign-ins and uploads of the tests do not trip them.
/// </summary>
internal sealed class ApiFactory : WebApplicationFactory<Program>
{
    private const string Key = "ConnectionStrings:Hrms";

    private readonly int loginPermitsPerMinute;

    private readonly int evidenceUploadsPerMinute;

    public ApiFactory(int loginPermitsPerMinute = 10000, int evidenceUploadsPerMinute = 10000)
    {
        this.loginPermitsPerMinute = loginPermitsPerMinute;
        this.evidenceUploadsPerMinute = evidenceUploadsPerMinute;
        Environment.SetEnvironmentVariable(Key.Replace(":", "__", StringComparison.Ordinal), SqlServerEnvironment.ConnectionString);
    }

    /// <summary>Where the development mail sink of this host writes. Removed with the host.</summary>
    public string MailFolder { get; } = Path.Combine(Path.GetTempPath(), "hrms-it-mail-" + Guid.NewGuid().ToString("N"));

    /// <summary>Where the evidence files of this host are kept: a private temporary folder, removed with the host (never <c>App_Data</c>).</summary>
    public string EvidenceFolder { get; } = Path.Combine(Path.GetTempPath(), "hrms-it-evidence-" + Guid.NewGuid().ToString("N"));

    /// <summary>Where the grievance files of this host are kept: a private temporary folder, removed with the host (never <c>App_Data</c>).</summary>
    public string GrievanceFolder { get; } = Path.Combine(Path.GetTempPath(), "hrms-it-grievance-" + Guid.NewGuid().ToString("N"));

    /// <summary>A random pseudonym key for this host only (48 random bytes in Base64): never the development placeholder, never a real secret.</summary>
    public string PseudonymKey { get; } = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48));

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting(Key, SqlServerEnvironment.ConnectionString);

        // Host settings, not ConfigureAppConfiguration: the API reads these while it registers its services, before
        // the app configuration of a test host is applied.
        builder.UseSetting("Email:DevelopmentFolder", MailFolder);
        builder.UseSetting("Kpi:EvidenceFolder", EvidenceFolder);
        builder.UseSetting("Grievance:FileFolder", GrievanceFolder);
        builder.UseSetting("Grievance:PseudonymKey", PseudonymKey);
        builder.UseSetting("Grievance:FileUploadsPerMinute", evidenceUploadsPerMinute.ToString(System.Globalization.CultureInfo.InvariantCulture));
        builder.UseSetting("Auth:RateLimit:PermitsPerMinute", loginPermitsPerMinute.ToString(System.Globalization.CultureInfo.InvariantCulture));
        builder.UseSetting("Kpi:EvidenceUploadsPerMinute", evidenceUploadsPerMinute.ToString(System.Globalization.CultureInfo.InvariantCulture));
        builder.UseSetting("Auth:PasswordResetUrl", "https://app.example.test/reset-password");

        // The shift-assignment activator would apply other tests' scheduled rows in the background (on the real date, not the
        // tests' clock); ShiftAssignmentTests drive its batch directly instead.
        builder.UseSetting(Apex.Hrms.Api.Hosting.ShiftAssignmentActivator.EnabledKey, "false");
        builder.UseSetting(Apex.Hrms.Api.Hosting.PunchLocationCleaner.EnabledKey, "false");
        builder.UseSetting(Apex.Hrms.Api.Hosting.AnnouncementPublisher.EnabledKey, "false");
        builder.UseSetting(Apex.Hrms.Api.Hosting.FamilyMemberCleaner.EnabledKey, "false");
        builder.ConfigureAppConfiguration((_, configuration) =>
            configuration.AddInMemoryCollection(new Dictionary<string, string?> { [Key] = SqlServerEnvironment.ConnectionString }));
    }

    /// <summary>A client that keeps cookies and sends the antiforgery header like the Angular frontend. Not signed in.</summary>
    public HttpClient CreateBrowserClient(out BrowserHandler browser, bool sendXsrfHeader = true) =>
        BrowserHandler.CreateClient(Server.CreateHandler(), out browser, sendXsrfHeader);

    /// <summary>Builds the host and checks which database it is configured for. Call before the first request.</summary>
    public void EnsurePointsAtTestDatabase()
    {
        var configured = Services.GetRequiredService<IConfiguration>()[Key];
        if (configured is null || new SqlConnectionStringBuilder(configured).InitialCatalog != SqlServerEnvironment.DatabaseName)
        {
            throw new InvalidOperationException($"The API host is not configured for {SqlServerEnvironment.DatabaseName}; refusing to send requests.");
        }
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing && Directory.Exists(EvidenceFolder))
        {
            Directory.Delete(EvidenceFolder, recursive: true);
        }

        if (disposing && Directory.Exists(GrievanceFolder))
        {
            Directory.Delete(GrievanceFolder, recursive: true);
        }

        if (disposing && Directory.Exists(MailFolder))
        {
            Directory.Delete(MailFolder, recursive: true);
        }
    }
}

internal static class SignInExtensions
{
    /// <summary>Signs a browser-like client in through <c>POST /api/auth/login</c> and fails the test when that is refused.</summary>
    public static async Task SignInAsync(this HttpClient client, TestAccount account, bool rememberMe = false)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new { email = account.Email, password = account.Password, rememberMe });
        Assert.True(response.IsSuccessStatusCode, $"Sign-in of the test account failed with {(int)response.StatusCode}.");
    }
}
