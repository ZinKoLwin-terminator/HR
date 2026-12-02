using System.Net;
using System.Net.Http.Json;
using System.Text;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.MobileApi.Tests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.Tests;

/// <summary>
/// The location of a punch at the HTTP edge: what the app sends reaches the HRMS punch rules as a mobile punch, a refusal comes
/// back with its message, and the policy is in the words of the app. The rules themselves are tested with the HRMS.
/// </summary>
public sealed class MobilePunchLocationTests
{
    private const string Refusal = "You are about 340 m from Yangon Logistics Hub. Check-in is allowed within 150 m.";

    private readonly RecordingPunch punch = new();

    private MobileHost Host(PunchLocationPolicyDto? policy = null)
    {
        var host = new MobileHost(configure: services =>
        {
            services.AddSingleton<IPunchHandler>(punch);
            services.AddSingleton<IPunchLocationPolicyHandler>(new FixedPolicy(policy ?? new PunchLocationPolicyDto("Off", true, 100, [])));
        });
        host.Accounts.Set(TestPeople.Account(host.Employee.Id) with { Permissions = ["attendance:View", "attendance:Create"] });
        return host;
    }

    private static async Task<HttpClient> SignedInAsync(MobileHost host) =>
        host.CreateClient((await host.LoginAsync()).GetProperty("accessToken").GetString());

    [Theory]
    [InlineData("check-in", "CheckIn")]
    [InlineData("check-out", "CheckOut")]
    public async Task The_position_of_the_app_reaches_the_punch_rules(string path, string kind)
    {
        using var host = Host();
        using var client = await SignedInAsync(host);

        using var response = await client.PostAsJsonAsync($"/api/v1/attendance/{path}", new
        {
            capturedAt = DateTime.UtcNow,
            deviceId = "device-a",
            remark = (string?)null,
            channel = "Web",
            location = new { latitude = 16.8409, longitude = 96.1735, accuracyMeters = 12.4, address = "Yangon", isMocked = true },
        });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(Refusal, (await MobileHost.Json(response)).GetProperty("message").GetString());
        var (request, channel) = Assert.Single(punch.Calls);
        Assert.Equal(PunchChannel.Mobile, channel);
        Assert.Equal(TestPeople.EmployeeId, request.EmployeeId);
        Assert.Equal(kind, request.Kind);
        Assert.Equal(new PunchPosition(16.8409, 96.1735, 12.4, true), request.Location);
    }

    [Fact]
    public async Task A_punch_may_carry_no_position_and_no_body()
    {
        using var host = Host();
        using var client = await SignedInAsync(host);

        using var withoutPosition = await client.PostAsJsonAsync("/api/v1/attendance/check-in", new { deviceId = "device-a", location = (object?)null });
        using var withoutBody = await client.PostAsync("/api/v1/attendance/check-in", null);

        Assert.Equal(2, punch.Calls.Count);
        Assert.All(punch.Calls, call => Assert.Null(call.Request.Location));
    }

    [Fact]
    public async Task A_position_that_is_not_a_number_is_a_malformed_request()
    {
        using var host = Host();
        using var client = await SignedInAsync(host);

        using var content = new StringContent("""{ "location": { "latitude": "north" } }""", Encoding.UTF8, "application/json");
        using var response = await client.PostAsync("/api/v1/attendance/check-in", content);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(punch.Calls);
    }

    [Theory]
    [InlineData("Off", "disabled")]
    [InlineData("Monitor", "optional")]
    [InlineData("Enforce", "required")]
    public async Task The_policy_is_in_the_words_of_the_app(string mode, string expected)
    {
        using var host = Host(new PunchLocationPolicyDto(mode, mode != "Enforce", 100, [new PunchSiteDto("Yangon Logistics Hub", 150)]));
        using var client = await SignedInAsync(host);

        using var response = await client.GetAsync("/api/v1/attendance/location-policy");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var data = (await MobileHost.Json(response)).GetProperty("data");
        Assert.Equal(expected, data.GetProperty("policy").GetString());
        Assert.Equal(100, data.GetProperty("maxAccuracyMeters").GetInt32());
        var site = Assert.Single(data.GetProperty("sites").EnumerateArray());
        Assert.Equal("Yangon Logistics Hub", site.GetProperty("name").GetString());
        Assert.Equal(150, site.GetProperty("radiusMeters").GetInt32());
        Assert.False(site.TryGetProperty("latitude", out _));
    }

    [Fact]
    public async Task The_policy_needs_the_attendance_create_grant()
    {
        using var host = new MobileHost();
        using var client = await SignedInAsync(host);

        using var response = await client.GetAsync("/api/v1/attendance/location-policy");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    /// <summary>Remembers the punches and refuses each of them, so nothing is read back from a database.</summary>
    private sealed class RecordingPunch : IPunchHandler
    {
        public List<(PunchRequest Request, PunchChannel Channel)> Calls { get; } = [];

        public Task<Result<AttendanceRecordDto>> HandleAsync(PunchRequest request, PunchChannel channel, CancellationToken cancellationToken)
        {
            Calls.Add((request, channel));
            return Task.FromResult(Result.Failure<AttendanceRecordDto>(AppError.Validation(Refusal)));
        }
    }

    private sealed class FixedPolicy(PunchLocationPolicyDto policy) : IPunchLocationPolicyHandler
    {
        public Task<Result<PunchLocationPolicyDto>> HandleAsync(CancellationToken cancellationToken) => Task.FromResult(Result.Success(policy));
    }
}
