using System.Net;
using System.Net.Http.Json;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Settings;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.MobileApi.Tests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.Tests;

/// <summary>POST /api/v1/auth/forgot-password: anonymous, the same answer for every address, fails closed without email.</summary>
public sealed class MobileForgotPasswordTests
{
    private const string Path = "/api/v1/auth/forgot-password";

    [Fact]
    public async Task A_known_address_gets_a_reset_mail_and_the_answer_is_204()
    {
        var logins = new RecordingLogins();
        using var host = new MobileHost(configure: services => Configure(services, logins, new FakeEmail(available: true)));
        using var client = host.CreateClient();

        using var response = await client.PostAsJsonAsync(Path, new { email = " " + TestPeople.Email + " " });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal([host.Employee.Id], logins.Sent);
    }

    [Fact]
    public async Task An_unknown_address_gets_the_same_answer_and_no_mail()
    {
        var logins = new RecordingLogins();
        using var host = new MobileHost(configure: services => Configure(services, logins, new FakeEmail(available: true)));
        using var client = host.CreateClient();

        using var response = await client.PostAsJsonAsync(Path, new { email = "nobody@example.test" });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Empty(logins.Sent);
    }

    [Fact]
    public async Task Without_email_configured_every_address_is_refused_with_503()
    {
        var logins = new RecordingLogins();
        using var host = new MobileHost(configure: services => Configure(services, logins, new FakeEmail(available: false)));
        using var client = host.CreateClient();

        using var response = await client.PostAsJsonAsync(Path, new { email = TestPeople.Email });

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Empty(logins.Sent);
    }

    [Fact]
    public async Task A_blank_address_is_a_validation_error()
    {
        var logins = new RecordingLogins();
        using var host = new MobileHost(configure: services => Configure(services, logins, new FakeEmail(available: true)));
        using var client = host.CreateClient();

        using var response = await client.PostAsJsonAsync(Path, new { email = "  " });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(logins.Sent);
    }

    private static void Configure(IServiceCollection services, RecordingLogins logins, FakeEmail email)
    {
        services.AddSingleton<IAccountLogins>(logins);
        services.AddSingleton<IEmailSender>(email);
    }

    private sealed class FakeEmail(bool available) : IEmailSender
    {
        public void EnsureAvailable()
        {
            if (!available)
            {
                throw new EmailNotConfiguredException();
            }
        }

        public Task SendAsync(EmailMessage message, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private sealed class RecordingLogins : IAccountLogins
    {
        public List<string> Sent { get; } = [];

        public Task<Result> SetPasswordAsync(string subject, string newPassword, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task SendPasswordResetAsync(string subject, CancellationToken cancellationToken)
        {
            Sent.Add(subject);
            return Task.CompletedTask;
        }

        public Task<Result<string>> CreateAsync(string email, string password, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task DeleteAsync(string subject, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task InvalidateSessionsAsync(string subject, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task UnlockAsync(string subject, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<IReadOnlySet<string>> LockedOutAsync(IReadOnlyCollection<string> subjects, CancellationToken cancellationToken) => throw new NotSupportedException();
    }
}
