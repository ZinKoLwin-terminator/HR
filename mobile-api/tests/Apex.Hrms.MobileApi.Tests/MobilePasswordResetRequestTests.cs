using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Application.Settings;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Security;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.MobileApi.Tests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.Tests;

/// <summary>POST /api/v1/auth/request-password-reset: anonymous, asks an administrator for a new password, the same answer for every value.</summary>
public sealed class MobilePasswordResetRequestTests
{
    private const string Path = "/api/v1/auth/request-password-reset";

    [Fact]
    public async Task A_request_is_recorded_with_the_mobile_channel_and_answers_200_with_the_same_message_for_any_value()
    {
        var intake = new FakeIntake();
        using var host = new MobileHost(configure: services => services.AddSingleton<IPasswordResetRequestIntake>(intake));
        using var client = host.CreateClient();

        using var known = await client.PostAsJsonAsync(Path, new { identifier = "EMP-00421" });
        using var unknown = await client.PostAsJsonAsync(Path, new { identifier = "+95 9 000 000 000" });

        Assert.Equal(HttpStatusCode.OK, known.StatusCode);
        Assert.Equal(HttpStatusCode.OK, unknown.StatusCode);
        var first = (await known.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("message").GetString();
        var second = (await unknown.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").GetProperty("message").GetString();
        Assert.Equal(MobileAuthMessages.PasswordResetRequested, first);
        Assert.Equal(first, second);
        Assert.Equal([("EMP-00421", PasswordResetChannel.Mobile), ("+95 9 000 000 000", PasswordResetChannel.Mobile)], intake.Calls);
    }

    [Fact]
    public async Task A_blank_value_is_a_400_on_identifier()
    {
        var intake = new FakeIntake();
        using var host = new MobileHost(configure: services => services.AddSingleton<IPasswordResetRequestIntake>(intake));
        using var client = host.CreateClient();

        using var response = await client.PostAsJsonAsync(Path, new { identifier = " " });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(intake.Calls);
    }

    private sealed class FakeIntake : IPasswordResetRequestIntake
    {
        public List<(string?, PasswordResetChannel)> Calls { get; } = [];

        public Task<Result> RequestAsync(string? identifier, PasswordResetChannel channel, CancellationToken cancellationToken)
        {
            if (string.IsNullOrWhiteSpace(identifier))
            {
                return Task.FromResult(Result.Failure(AppError.Validation("Enter your employee code or phone number.", "identifier", "Enter your employee code or phone number.")));
            }

            Calls.Add((identifier, channel));
            return Task.FromResult(Result.Success());
        }
    }
}
