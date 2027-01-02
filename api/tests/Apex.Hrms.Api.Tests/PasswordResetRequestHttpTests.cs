using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Api.Auth;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Settings;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Security;
using Apex.Hrms.TestSupport;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Api.Tests;

/// <summary>
/// The admin-mediated password reset: the anonymous request endpoint and the administrator list, complete and reject endpoints.
/// The handlers are replaced by fakes (their rules are covered by the Application tests).
/// </summary>
public sealed class PasswordResetRequestHttpTests(WebApplicationFactory<Program> fixture) : IClassFixture<WebApplicationFactory<Program>>
{
    private const string Secret = "Correct-Horse-Battery-9";

    private static PasswordResetRequestDto Sample(string status = "Pending") => new(
        5, "EMP-00421", "EmployeeCode", 12, "Mia Hartley", "EMP-00421", "+95 9 123 456 789", "Web", status,
        new DateTime(2027, 1, 2, 3, 4, 5, DateTimeKind.Utc), null, null, null, [0, 0, 0, 0, 0, 0, 0, 9], CanReset: true);

    private HttpClient AdminClient(Fakes fakes, string role = "HR Administrator")
    {
        var host = SignedInHost.Customize(fixture, AccessFakes.Account(role), AccessFakes.AllGrants).WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services =>
            {
                services.AddSingleton<IQueryHandler<PasswordResetRequestDto, PasswordResetRequestFilter>>(fakes);
                services.AddSingleton<ICommandHandler<CompletePasswordResetCommand, PasswordResetRequestDto>>(fakes);
                services.AddSingleton<ICommandHandler<RejectPasswordResetCommand, PasswordResetRequestDto>>(fakes);
            }));
        return BrowserHandler.CreateClient(host.Server.CreateHandler(), out _);
    }

    [Fact]
    public async Task The_list_is_paged_and_passes_the_status_filter_and_search()
    {
        var fakes = new Fakes();
        using var client = AdminClient(fakes);

        var response = await client.GetAsync("/api/password-reset-requests?pageIndex=1&pageSize=5&status=Pending&search=mia");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = (await response.Content.ReadFromJsonAsync<JsonElement>())!;
        Assert.Equal(1, body.GetProperty("total").GetInt32());
        var item = body.GetProperty("items")[0];
        Assert.Equal("EMP-00421", item.GetProperty("requestedIdentifier").GetString());
        Assert.Equal("EmployeeCode", item.GetProperty("identifierType").GetString());
        Assert.True(item.GetProperty("canReset").GetBoolean());
        Assert.Equal(("Pending", "mia", 1), fakes.LastQuery);
    }

    [Fact]
    public async Task Complete_passes_the_password_to_the_handler_and_never_echoes_it()
    {
        var fakes = new Fakes();
        using var client = AdminClient(fakes);

        var response = await client.PostAsJsonAsync("/api/password-reset-requests/5/complete", new { newPassword = Secret, rowVersion = "AAAAAAAAAAk=" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.DoesNotContain(Secret, await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal((5, Secret, "AAAAAAAAAAk="), fakes.Completed);
        Assert.DoesNotContain(Secret, fakes.LastCommandText ?? string.Empty, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Reject_passes_the_note_and_row_version()
    {
        var fakes = new Fakes();
        using var client = AdminClient(fakes);

        var response = await client.PostAsJsonAsync("/api/password-reset-requests/5/reject", new { note = "Not you", rowVersion = "AAAAAAAAAAk=" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal((5, "Not you", "AAAAAAAAAAk="), fakes.Rejected);
    }

    [Fact]
    public async Task A_conflict_of_the_handler_is_a_409()
    {
        var fakes = new Fakes { Failure = AppError.Conflict(PasswordResetRequest.NotPendingMessage) };
        using var client = AdminClient(fakes);

        var response = await client.PostAsJsonAsync("/api/password-reset-requests/5/complete", new { newPassword = Secret, rowVersion = "AAAAAAAAAAk=" });

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("Conflict", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("GET", "/api/password-reset-requests")]
    [InlineData("POST", "/api/password-reset-requests/5/complete")]
    [InlineData("POST", "/api/password-reset-requests/5/reject")]
    public async Task Only_an_administrator_may_use_the_admin_endpoints(string method, string path)
    {
        var fakes = new Fakes();
        using var client = AdminClient(fakes, "HR Officer");

        var response = await client.SendAsync(new HttpRequestMessage(new HttpMethod(method), path) { Content = method == "POST" ? JsonContent.Create(new { }) : null });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(0, fakes.Calls);
    }

    [Fact]
    public void The_endpoints_use_the_settings_permissions_and_the_administrator_policy()
    {
        var factory = SignedInHost.Cached(fixture, "development", shared => shared.WithWebHostBuilder(builder => builder.UseEnvironment("Development")));
        using var client = factory.CreateClient();
        var policies = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(endpoint => endpoint.RoutePattern.RawText!.StartsWith("/api/password-reset-requests", StringComparison.Ordinal))
            .ToDictionary(
                endpoint => $"{endpoint.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.Single()} {endpoint.RoutePattern.RawText}",
                endpoint => endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Select(data => data.Policy!).Order(StringComparer.Ordinal).ToArray());

        Assert.Equal(3, policies.Count);
        Assert.Equal(["hr-administrator", "settings:View"], policies["GET /api/password-reset-requests/"]);
        Assert.Equal(["hr-administrator", "settings:Edit"], policies["POST /api/password-reset-requests/{id:int}/complete"]);
        Assert.Equal(["hr-administrator", "settings:Edit"], policies["POST /api/password-reset-requests/{id:int}/reject"]);
    }

    [Fact]
    public async Task The_anonymous_request_answers_the_same_text_and_records_the_web_channel()
    {
        var intake = new FakeIntake();
        var host = fixture.WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Development");
            builder.ConfigureTestServices(services => services.AddSingleton<IPasswordResetRequestIntake>(intake));
        });
        using var client = BrowserHandler.CreateClient(host.Server.CreateHandler(), out _);

        var known = await client.PostAsJsonAsync("/api/auth/request-password-reset", new { identifier = "EMP-00421" });
        var unknown = await client.PostAsJsonAsync("/api/auth/request-password-reset", new { identifier = "nobody" });

        Assert.Equal(HttpStatusCode.OK, known.StatusCode);
        Assert.Equal(HttpStatusCode.OK, unknown.StatusCode);
        var text = (await known.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString();
        Assert.Equal(AuthFlows.PasswordResetRequestAnswer, text);
        Assert.Equal(text, (await unknown.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString());
        Assert.Equal([("EMP-00421", PasswordResetChannel.Web), ("nobody", PasswordResetChannel.Web)], intake.Calls);
    }

    [Fact]
    public async Task A_blank_identifier_is_a_validation_error_on_identifier()
    {
        var intake = new FakeIntake();
        var host = fixture.WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Development");
            builder.ConfigureTestServices(services => services.AddSingleton<IPasswordResetRequestIntake>(intake));
        });
        using var client = BrowserHandler.CreateClient(host.Server.CreateHandler(), out _);

        var response = await client.PostAsJsonAsync("/api/auth/request-password-reset", new { identifier = "  " });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.True((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors").TryGetProperty("identifier", out _));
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

    private sealed class Fakes :
        IQueryHandler<PasswordResetRequestDto, PasswordResetRequestFilter>,
        ICommandHandler<CompletePasswordResetCommand, PasswordResetRequestDto>,
        ICommandHandler<RejectPasswordResetCommand, PasswordResetRequestDto>
    {
        public AppError? Failure { get; set; }

        public int Calls { get; private set; }

        public (string?, string?, int) LastQuery { get; private set; }

        public (int, string?, string?) Completed { get; private set; }

        public (int, string?, string?) Rejected { get; private set; }

        public string? LastCommandText { get; private set; }

        public Task<Result<PagedResult<PasswordResetRequestDto>>> HandleAsync(PageRequest<PasswordResetRequestFilter> request, CancellationToken cancellationToken)
        {
            Calls++;
            LastQuery = (request.Filters.Status, request.Search, request.PageIndex);
            return Task.FromResult(Result.Success(new PagedResult<PasswordResetRequestDto>([Sample()], 1, request.PageIndex, request.PageSize)));
        }

        public Task<Result<PasswordResetRequestDto>> HandleAsync(CompletePasswordResetCommand command, CancellationToken cancellationToken)
        {
            Calls++;
            Completed = (command.Id, command.NewPassword, command.RowVersion);
            LastCommandText = command.ToString();
            return Task.FromResult(Failure is null ? Result.Success(Sample("Completed")) : Result.Failure<PasswordResetRequestDto>(Failure));
        }

        public Task<Result<PasswordResetRequestDto>> HandleAsync(RejectPasswordResetCommand command, CancellationToken cancellationToken)
        {
            Calls++;
            Rejected = (command.Id, command.Note, command.RowVersion);
            return Task.FromResult(Result.Success(Sample("Rejected")));
        }
    }
}
