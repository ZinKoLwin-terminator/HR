using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Api.Hosting;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Apex.Hrms.Api.Tests;

/// <summary>
/// <c>POST /api/employees/shift-assignments</c> and the shift fields of <c>GET /api/employees/query</c> through the real pipeline
/// without a database: the permission (employees:Edit), the camelCase request and response shapes, and the field keys of a
/// refused request (the real validator answers before any query would run). The handlers that would read the database are
/// fakes that echo the request with fictional values. The activator registration switch is checked on the service collection.
/// </summary>
public sealed class ShiftAssignmentHttpTests(WebApplicationFactory<Program> fixture) : IClassFixture<WebApplicationFactory<Program>>
{
    private const string Route = "/api/employees/shift-assignments";

    private static readonly int[] OneEmployee = [12];

    private HttpClient ClientWith(params string[] grants)
    {
        var host = SignedInHost.Cached(
            fixture,
            "shift-assignments",
            factory => SignedInHost.Customize(factory, AccessFakes.Account("HR Officer"), grantsFromHeader: true)
                .WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
                {
                    services.AddScoped<IShiftAssignmentHandler, EchoAssignment>();
                    services.AddScoped<ICancelScheduledShiftHandler, EchoCancel>();
                    services.AddScoped<IQueryHandler<EmployeeListItemDto, EmployeeFilter>, EchoList>();
                })));
        return SignedInHost.CreateClientWithGrants(host, grants);
    }

    private static string[] PropertiesOf(JsonElement element) =>
        [.. element.EnumerateObject().Select(property => property.Name)];

    private static object Body(int[]? employeeIds = null, int? shiftId = 4, string? effectiveFrom = "2026-12-01") =>
        new { employeeIds = employeeIds ?? [12, 13], shiftId, effectiveFrom };

    // ---- Permission ----

    [Theory]
    [InlineData]
    [InlineData("employees:View")]
    [InlineData("employees:View", "employees:Create", "attendance:Edit", "attendance:Approve")]
    public async Task A_caller_without_employees_edit_gets_403(params string[] grants)
    {
        using var client = ClientWith(grants);

        var response = await client.PostAsJsonAsync(Route, Body());

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task A_caller_with_employees_edit_gets_the_result_in_the_contract_shape()
    {
        using var client = ClientWith("employees:Edit");

        var response = await client.PostAsJsonAsync(Route, Body([12, 13, 14]));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(
            ["shiftId", "rotationPatternId", "rotationAnchorDate", "effectiveFrom", "assigned", "scheduled", "skipped", "employees"],
            PropertiesOf(body));
        Assert.Equal(4, body.GetProperty("shiftId").GetInt32());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("rotationPatternId").ValueKind);
        Assert.Equal(JsonValueKind.Null, body.GetProperty("rotationAnchorDate").ValueKind);
        Assert.Equal("2026-12-01", body.GetProperty("effectiveFrom").GetString());
        Assert.Equal(0, body.GetProperty("assigned").GetInt32());
        Assert.Equal(1, body.GetProperty("scheduled").GetInt32());
        Assert.Equal(2, body.GetProperty("skipped").GetInt32());
        var employees = body.GetProperty("employees");
        Assert.Equal(3, employees.GetArrayLength());
        Assert.Equal(["employeeId", "outcome"], PropertiesOf(employees[0]));
        Assert.Equal(
            [(12, "Scheduled"), (13, "Skipped"), (14, "Skipped")],
            employees.EnumerateArray().Select(line => (line.GetProperty("employeeId").GetInt32(), line.GetProperty("outcome").GetString())));
    }

    [Fact]
    public async Task A_rotation_body_binds_and_the_result_names_the_pattern_and_the_cycle_start()
    {
        using var client = ClientWith("employees:Edit");

        var response = await client.PostAsJsonAsync(
            Route,
            new { employeeIds = OneEmployee, shiftId = (int?)null, rotationPatternId = 3, rotationAnchorDate = "2026-11-28", effectiveFrom = "2026-12-01" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(JsonValueKind.Null, body.GetProperty("shiftId").ValueKind);
        Assert.Equal(3, body.GetProperty("rotationPatternId").GetInt32());
        Assert.Equal("2026-11-28", body.GetProperty("rotationAnchorDate").GetString());
        Assert.Equal("2026-12-01", body.GetProperty("effectiveFrom").GetString());
    }

    [Theory]
    [InlineData("""{ "employeeIds": [12], "shiftId": 4, "rotationPatternId": 3, "effectiveFrom": "2026-12-01" }""", "shiftId", "Choose a shift or a rotation.")]
    [InlineData("""{ "employeeIds": [12], "shiftId": 4, "rotationAnchorDate": "2026-11-01", "effectiveFrom": "2026-12-01" }""", "rotationAnchorDate", "Only a rotation has a cycle start.")]
    [InlineData("""{ "employeeIds": [12], "rotationPatternId": 3, "rotationAnchorDate": "2026-12-02", "effectiveFrom": "2026-12-01" }""", "rotationAnchorDate", "The cycle start cannot be after the start date.")]
    [InlineData("""{ "employeeIds": [12], "rotationPatternId": 3, "rotationAnchorDate": "2025-11-29", "effectiveFrom": "2026-12-01" }""", "rotationAnchorDate", "The cycle start can be at most 366 days before the start date.")]
    [InlineData("""{ "employeeIds": [12], "rotationPatternId": 0, "effectiveFrom": "2026-12-01" }""", "rotationPatternId", "Choose an active rotation.")]
    public async Task A_bad_rotation_body_is_a_validation_problem_on_its_field(string json, string field, string message)
    {
        using var client = SignedInHost.CreateClient(fixture);

        var response = await client.PostAsync(Route, new StringContent(json, System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var errors = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors");
        Assert.Equal([field], PropertiesOf(errors));
        Assert.Equal(message, errors.GetProperty(field)[0].GetString());
    }

    /// <summary>
    /// The 16 KiB cap is endpoint metadata that the routing middleware hands to the server (IHttpMaxRequestBodySizeFeature).
    /// Kestrel enforces it with a 413; the in-memory test server has no such feature, so a too-large body still gets through
    /// here. The test therefore checks the metadata, and that a full page of 200 ids stays well under the cap.
    /// </summary>
    [Fact]
    public void The_body_is_capped_at_16_KiB_which_a_full_page_of_ids_fits_in()
    {
        var host = SignedInHost.Cached(fixture, "shift-assignments-metadata", shared => SignedInHost.Customize(shared));
        using var warmup = host.CreateClient();
        var endpoint = host.Services.GetRequiredService<Microsoft.AspNetCore.Routing.EndpointDataSource>().Endpoints
            .OfType<Microsoft.AspNetCore.Routing.RouteEndpoint>()
            .Single(candidate => candidate.RoutePattern.RawText == Route
                && candidate.Metadata.GetMetadata<Microsoft.AspNetCore.Routing.HttpMethodMetadata>()!.HttpMethods.Contains("POST"));
        var fullPage = System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(Body([.. Enumerable.Range(1_000_000_000, 200)]));

        Assert.Equal(16 * 1024, endpoint.Metadata.GetMetadata<Microsoft.AspNetCore.Http.Metadata.IRequestSizeLimitMetadata>()?.MaxRequestBodySize);
        Assert.True(fullPage.Length < 16 * 1024 / 2, $"A page of 200 ten-digit ids is {fullPage.Length} bytes.");
    }

    // ---- Refused requests (the real handler; its validator answers before the database) ----

    [Fact]
    public async Task An_empty_body_is_a_validation_problem_on_every_field()
    {
        using var client = SignedInHost.CreateClient(fixture);

        var response = await client.PostAsJsonAsync(Route, new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Validation", body.GetProperty("code").GetString());
        var errors = body.GetProperty("errors");
        Assert.Equal(["effectiveFrom", "employeeIds", "shiftId"], PropertiesOf(errors).Order(StringComparer.Ordinal));
        Assert.Equal("Choose at least one employee.", errors.GetProperty("employeeIds")[0].GetString());
        Assert.Equal("Choose a shift or a rotation.", errors.GetProperty("shiftId")[0].GetString());
        Assert.Equal("Enter the date the shift starts.", errors.GetProperty("effectiveFrom")[0].GetString());
    }

    [Fact]
    public async Task Too_many_ids_and_non_positive_ids_are_refused_on_employeeIds()
    {
        using var client = SignedInHost.CreateClient(fixture);

        var tooMany = await client.PostAsJsonAsync(Route, Body([.. Enumerable.Range(1, 201)]));
        var negative = await client.PostAsJsonAsync(Route, Body([12, -1]));

        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
        Assert.Equal(
            "Choose at most 200 employees at a time.",
            (await tooMany.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors").GetProperty("employeeIds")[0].GetString());
        Assert.Equal(
            "Every employee id must be a positive number.",
            (await negative.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors").GetProperty("employeeIds")[0].GetString());
    }

    [Theory]
    [InlineData("{ not json")]
    [InlineData("""{ "employeeIds": [12], "shiftId": 4, "effectiveFrom": "1 Dec 2026" }""")]
    [InlineData("""{ "employeeIds": "12", "shiftId": 4, "effectiveFrom": "2026-12-01" }""")]
    public async Task A_body_that_does_not_bind_is_a_validation_problem(string json)
    {
        using var client = SignedInHost.CreateClient(fixture);

        var response = await client.PostAsync(Route, new StringContent(json, System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("Validation", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    // ---- The employee list ----

    [Fact]
    public async Task The_employee_list_binds_withoutShift_and_returns_the_timeline_fields_after_shiftId()
    {
        using var client = ClientWith("employees:View");

        var without = await client.GetFromJsonAsync<JsonElement>("/api/employees/query?pageIndex=0&pageSize=10&withoutShift=true");
        var all = await client.GetFromJsonAsync<JsonElement>("/api/employees/query?pageIndex=0&pageSize=10");

        var plain = without.GetProperty("items")[0];
        var moving = all.GetProperty("items")[0];
        var names = PropertiesOf(moving).ToList();
        Assert.Equal(["shiftId", "shiftSince", "nextShiftId", "nextShiftFrom"], names.Skip(names.IndexOf("shiftId")).Take(4));
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("shiftId").ValueKind);
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("shiftSince").ValueKind);
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("nextShiftId").ValueKind);
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("nextShiftFrom").ValueKind);
        Assert.Equal(2, moving.GetProperty("shiftId").GetInt32());
        Assert.Equal("2024-03-04", moving.GetProperty("shiftSince").GetString());
        Assert.Equal(4, moving.GetProperty("nextShiftId").GetInt32());
        Assert.Equal("2026-12-01", moving.GetProperty("nextShiftFrom").GetString());
    }

    [Fact]
    public async Task The_employee_list_returns_the_rotation_fields_in_camel_case()
    {
        using var client = ClientWith("employees:View");

        var all = await client.GetFromJsonAsync<JsonElement>("/api/employees/query?pageIndex=0&pageSize=10");
        var without = await client.GetFromJsonAsync<JsonElement>("/api/employees/query?pageIndex=0&pageSize=10&withoutShift=true");

        var rotating = all.GetProperty("items")[0];
        Assert.Equal(5, rotating.GetProperty("rotationPatternId").GetInt32());
        Assert.Equal("2024-03-04", rotating.GetProperty("rotationAnchorDate").GetString());
        Assert.Equal(6, rotating.GetProperty("nextRotationPatternId").GetInt32());
        Assert.Equal("2026-11-30", rotating.GetProperty("nextRotationAnchorDate").GetString());
        var plain = without.GetProperty("items")[0];
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("rotationPatternId").ValueKind);
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("rotationAnchorDate").ValueKind);
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("nextRotationPatternId").ValueKind);
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("nextRotationAnchorDate").ValueKind);
    }

    [Fact]
    public async Task The_employee_list_returns_every_scheduled_move_and_an_empty_list_without_one()
    {
        using var client = ClientWith("employees:View");

        var all = await client.GetFromJsonAsync<JsonElement>("/api/employees/query?pageIndex=0&pageSize=10");
        var without = await client.GetFromJsonAsync<JsonElement>("/api/employees/query?pageIndex=0&pageSize=10&withoutShift=true");

        var moves = all.GetProperty("items")[0].GetProperty("scheduledShifts");
        Assert.Equal(2, moves.GetArrayLength());
        Assert.Equal(["effectiveFrom", "shiftId", "rotationPatternId", "rotationAnchorDate"], PropertiesOf(moves[0]));
        Assert.Equal("2026-12-01", moves[0].GetProperty("effectiveFrom").GetString());
        Assert.Equal(4, moves[1].GetProperty("shiftId").GetInt32());
        Assert.Equal(0, without.GetProperty("items")[0].GetProperty("scheduledShifts").GetArrayLength());
    }

    // ---- Cancelling one scheduled move ----

    [Fact]
    public async Task Cancelling_a_scheduled_move_needs_employees_edit_and_returns_204()
    {
        using var viewer = ClientWith("employees:View", "attendance:Edit", "attendance:Approve");
        using var editor = ClientWith("employees:Edit");

        var refused = await viewer.DeleteAsync("/api/employees/12/scheduled-shifts/2026-12-01");
        var cancelled = await editor.DeleteAsync("/api/employees/12/scheduled-shifts/2026-12-01");
        var unknown = await editor.DeleteAsync("/api/employees/12/scheduled-shifts/2026-12-02");
        var notADate = await editor.DeleteAsync("/api/employees/12/scheduled-shifts/tomorrow");

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, cancelled.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, notADate.StatusCode);
    }

    // ---- The activator switch ----

    [Theory]
    [InlineData(null, true)]
    [InlineData("true", true)]
    [InlineData("false", false)]
    public void The_activator_runs_in_the_web_host_unless_it_is_switched_off(string? setting, bool registered)
    {
        var values = new Dictionary<string, string?>();
        if (setting is not null)
        {
            values[ShiftAssignmentActivator.EnabledKey] = setting;
        }

        var configuration = new ConfigurationBuilder().AddInMemoryCollection(values).Build();
        var services = new ServiceCollection();

        services.AddApi(configuration, new Microsoft.Extensions.Hosting.Internal.HostingEnvironment { EnvironmentName = Environments.Development });

        Assert.Equal(
            registered,
            services.Any(descriptor => descriptor.ServiceType == typeof(IHostedService) && descriptor.ImplementationType == typeof(ShiftAssignmentActivator)));
    }

    [Fact]
    public void The_test_hosts_never_start_the_activator_so_no_test_writes_to_a_database()
    {
        var host = SignedInHost.Cached(fixture, "signed-in-default", shared => SignedInHost.Customize(shared));

        Assert.DoesNotContain(host.Services.GetServices<IHostedService>(), service => service is ShiftAssignmentActivator);
    }

    /// <summary>Echoes the request: the first employee is scheduled, the others skipped (fictional).</summary>
    private sealed class EchoAssignment : IShiftAssignmentHandler
    {
        public Task<Result<ShiftAssignmentResultDto>> HandleAsync(ShiftAssignmentRequest request, CancellationToken cancellationToken)
        {
            var ids = request.EmployeeIds ?? [];
            return Task.FromResult(Result.Success(new ShiftAssignmentResultDto(
                request.ShiftId,
                request.RotationPatternId,
                request.RotationAnchorDate,
                request.EffectiveFrom ?? default,
                0,
                Math.Min(1, ids.Count),
                Math.Max(0, ids.Count - 1),
                [.. ids.Select((id, index) => new ShiftAssignmentEmployeeDto(id, index == 0 ? "Scheduled" : "Skipped"))])));
        }
    }

    /// <summary>One move is scheduled, for 2026-12-01.</summary>
    private sealed class EchoCancel : ICancelScheduledShiftHandler
    {
        public Task<Result> HandleAsync(int employeeId, DateOnly effectiveFrom, CancellationToken cancellationToken) =>
            Task.FromResult(effectiveFrom == new DateOnly(2026, 12, 1)
                ? Result.Success()
                : Result.Failure(AppError.NotFound("No shift move is scheduled.")));
    }

    /// <summary>One fictional employee: without a shift when the filter asks for that, otherwise on shift 2 and moving to 4.</summary>
    private sealed class EchoList : IQueryHandler<EmployeeListItemDto, EmployeeFilter>
    {
        public Task<Result<PagedResult<EmployeeListItemDto>>> HandleAsync(PageRequest<EmployeeFilter> request, CancellationToken cancellationToken)
        {
            var without = request.Filters?.WithoutShift is true;
            var item = new EmployeeListItemDto(
                12, "TST-012", "TST- Mia Hartley", "TST- Mia", "Hartley", "tst-mia@example.test", null, "Female", 1, 1, 1, null, 1, 1, null,
                "Full-time", "Active", new DateOnly(2024, 3, 4), null,
                without ? null : 2,
                without ? null : new DateOnly(2024, 3, 4),
                without ? null : 4,
                without ? null : new DateOnly(2026, 12, 1),
                [0, 0, 0, 0, 0, 0, 0, 1],
                without ? null : 5,
                without ? null : new DateOnly(2024, 3, 4),
                without ? null : 6,
                without ? null : new DateOnly(2026, 11, 30),
                ScheduledShifts: without
                    ? null
                    : [new ScheduledShiftDto(new DateOnly(2026, 12, 1), null, 6, new DateOnly(2026, 11, 30)), new ScheduledShiftDto(new DateOnly(2027, 1, 4), 4, null, null)]);
            return Task.FromResult(Result.Success(new PagedResult<EmployeeListItemDto>([item], 1, 0, 10)));
        }
    }
}
