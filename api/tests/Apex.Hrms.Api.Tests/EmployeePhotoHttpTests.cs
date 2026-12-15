using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.Photos;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.TestSupport;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Api.Tests;

/// <summary>
/// The photo routes through the real pipeline with the application handler replaced by a recorder (no database): the employee is
/// checked before the body is read, the upload is capped at 1 MB (a 400 on <c>file</c> with the photo's message) and its request at
/// 2 MB, the remove passes the row version on, and the picture is served inline with its type, <c>nosniff</c> and a private
/// cache of 30 minutes (errors are never cached).
/// </summary>
public sealed class EmployeePhotoHttpTests : IClassFixture<WebApplicationFactory<Program>>
{
    private const string Key = "0123456789abcdef0123456789abcdef";
    private const string UploadUrl = "/api/employees/5/photo";
    private const string PhotoUrl = "/api/employees/5/photo/" + Key;

    private static readonly byte[] SmallPng = EvidenceSamples.Png(64);

    private readonly RecordingPhotoHandler handler = new();
    private readonly WebApplicationFactory<Program> factory;
    private readonly WebApplicationFactory<Program> host;

    public EmployeePhotoHttpTests(WebApplicationFactory<Program> factory)
    {
        this.factory = factory;
        host = SignedInHost.Customize(factory, AccessFakes.Account(), ["employees:View", "employees:Edit"])
            .WithWebHostBuilder(builder => builder.ConfigureServices(services => services.AddSingleton<IEmployeePhotoHandler>(handler)));
    }

    private HttpClient Client() => BrowserHandler.CreateClient(host.Server.CreateHandler(), out _);

    [Fact]
    public async Task An_upload_reaches_the_handler_with_the_row_version_and_the_exact_bytes_and_answers_the_employee()
    {
        using var client = Client();

        var response = await client.PostAsync(UploadUrl, Form(SmallPng, "AAAAAAAAAAE="));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var call = Assert.Single(handler.Uploads);
        Assert.Equal((5, "AAAAAAAAAAE="), (call.EmployeeId, call.Request.RowVersion));
        Assert.Equal(SmallPng, call.Request.Content);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(PhotoUrl, body.GetProperty("photoUrl").GetString());
        Assert.Equal("AAAAAAAAAAI=", body.GetProperty("rowVersion").GetString());
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task A_file_over_one_megabyte_is_a_400_on_file_with_the_photo_message_and_never_reaches_the_handler()
    {
        using var client = Client();

        var response = await client.PostAsync(UploadUrl, Form(new byte[(int)EmployeePhoto.MaxBytes + 1], "AAAAAAAAAAE="));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("The image is larger than 1 MB.", FieldMessage(await response.Content.ReadFromJsonAsync<JsonElement>(), "file"));
        Assert.Empty(handler.Uploads);
    }

    [Fact]
    public async Task A_file_of_exactly_one_megabyte_is_passed_on()
    {
        using var client = Client();
        var file = EvidenceSamples.Png((int)EmployeePhoto.MaxBytes);

        var response = await client.PostAsync(UploadUrl, Form(file, "AAAAAAAAAAE="));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(file.Length, Assert.Single(handler.Uploads).Request.Content.Length);
    }

    [Fact]
    public async Task A_request_declared_larger_than_the_photo_limit_is_a_413_although_evidence_would_accept_it()
    {
        using var client = Client();
        var tooBig = new byte[(int)UploadLimits.EmployeePhoto.MaxRequestBytes + 1];

        var response = await client.PostAsync(UploadUrl, Form(tooBig, "AAAAAAAAAAE="));

        Assert.Equal(2 * 1024 * 1024, UploadLimits.EmployeePhoto.MaxRequestBytes);
        Assert.True(tooBig.Length < EvidenceUploadReader.MaxRequestBytes);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Empty(handler.Uploads);
    }

    [Fact]
    public async Task An_employee_the_precheck_refuses_is_answered_at_once_without_reading_the_body()
    {
        handler.Refusal = AppError.NotFound("Employee #5 was not found.");
        using var client = Client();

        var response = await client.PostAsync(UploadUrl, Form(new byte[(int)UploadLimits.EmployeePhoto.MaxRequestBytes + 1], "AAAAAAAAAAE="));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("Employee #5 was not found.", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        Assert.Equal([5], handler.Prechecks);
        Assert.Empty(handler.Uploads);
    }

    [Fact]
    public async Task A_body_that_is_not_multipart_is_a_400_on_file()
    {
        using var client = Client();

        var response = await client.PostAsJsonAsync(UploadUrl, new { rowVersion = "AAAAAAAAAAE=" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(FieldMessage(await response.Content.ReadFromJsonAsync<JsonElement>(), "file"));
        Assert.Empty(handler.Uploads);
    }

    [Fact]
    public async Task The_eleventh_photo_upload_of_one_account_within_a_minute_is_a_429_with_the_photo_message()
    {
        using var client = Client();
        for (var attempt = 0; attempt < EmployeePhotoUploadRateLimit.DefaultPermitsPerMinute; attempt++)
        {
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsync(UploadUrl, Form(SmallPng, "AAAAAAAAAAE="))).StatusCode);
        }

        var refused = await client.PostAsync(UploadUrl, Form(SmallPng, "AAAAAAAAAAE="));

        Assert.Equal(HttpStatusCode.TooManyRequests, refused.StatusCode);
        Assert.Equal(
            "Too many photo uploads. Wait a minute and try again.",
            (await refused.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        Assert.True(refused.Headers.Contains("Retry-After"));
    }

    [Fact]
    public async Task A_remove_passes_the_row_version_of_its_json_body_on()
    {
        using var client = Client();
        using var request = new HttpRequestMessage(HttpMethod.Delete, UploadUrl) { Content = JsonContent.Create(new { rowVersion = "AAAAAAAAAAE=" }) };

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal([(5, "AAAAAAAAAAE=")], handler.Removals);
        Assert.Equal(JsonValueKind.Null, (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("photoUrl").ValueKind);
    }

    [Fact]
    public async Task The_photo_is_served_inline_with_its_type_nosniff_and_a_private_session_long_cache()
    {
        using var client = Client();

        var response = await client.GetAsync(PhotoUrl);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("image/png", response.Content.Headers.ContentType?.MediaType);
        Assert.Null(response.Content.Headers.ContentDisposition);
        Assert.Equal(SmallPng, await response.Content.ReadAsByteArrayAsync());
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("private, max-age=1800", response.Headers.NonValidated["Cache-Control"].ToString());
        Assert.Equal([(5, Key)], handler.Opens);
    }

    [Fact]
    public async Task A_photo_that_is_not_found_is_a_404_that_is_not_cached()
    {
        handler.OpenRefusal = AppError.NotFound("The photo was not found.");
        using var client = Client();

        var response = await client.GetAsync(PhotoUrl);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
    }

    [Theory]
    [InlineData("0123456789ABCDEF0123456789ABCDEF")]
    [InlineData("0123456789abcdef")]
    [InlineData("0123456789abcdef0123456789abcdeg")]
    [InlineData("0123456789abcdef0123456789abcdef0")]
    public async Task A_key_that_is_not_32_lower_case_hex_characters_is_not_found(string key)
    {
        using var client = Client();

        var response = await client.GetAsync($"/api/employees/5/photo/{key}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.NotEqual("private, max-age=1800", response.Headers.NonValidated["Cache-Control"].ToString());
    }

    [Fact]
    public async Task A_caller_without_the_edit_permission_cannot_upload_or_remove_and_without_view_cannot_see_the_photo()
    {
        using var perRequest = SignedInHost.Customize(factory, AccessFakes.Account("HR Officer"), grantsFromHeader: true)
            .WithWebHostBuilder(builder => builder.ConfigureServices(services => services.AddSingleton<IEmployeePhotoHandler>(handler)));
        using var viewer = SignedInHost.CreateClientWithGrants(perRequest, ["employees:View"]);
        using var editor = SignedInHost.CreateClientWithGrants(perRequest, ["employees:Edit"]);
        using var remove = new HttpRequestMessage(HttpMethod.Delete, UploadUrl) { Content = JsonContent.Create(new { rowVersion = "AAAAAAAAAAE=" }) };

        var upload = await viewer.PostAsync(UploadUrl, Form(SmallPng, "AAAAAAAAAAE="));
        var removal = await viewer.SendAsync(remove);
        var read = await editor.GetAsync(PhotoUrl);

        Assert.Equal(
            [HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden],
            new[] { upload.StatusCode, removal.StatusCode, read.StatusCode });
        Assert.Empty(handler.Prechecks);
        Assert.Empty(handler.Uploads);
        Assert.Empty(handler.Removals);
        Assert.Empty(handler.Opens);
    }

    private static MultipartFormDataContent Form(byte[] file, string rowVersion) => new()
    {
        { new StringContent(rowVersion), "rowVersion" },
        { new ByteArrayContent(file) { Headers = { ContentType = new MediaTypeHeaderValue("image/png") } }, "file", "photo.png" },
    };

    private static string? FieldMessage(JsonElement problem, string field) =>
        problem.GetProperty("errors").GetProperty(field)[0].GetString();

    private static EmployeeDto Dto(string? photoUrl) => new(
        5, "EMP005", "Mia", "Hartley", "Mia Hartley", "mia.hartley@example.test", photoUrl, "Female", 1, 1, 1, null, 1, 1, null, null,
        "Full-time", "Active", new DateOnly(2024, 3, 1), null, null, null, [0, 0, 0, 0, 0, 0, 0, 2], "Bank");

    private sealed class RecordingPhotoHandler : IEmployeePhotoHandler
    {
        public List<int> Prechecks { get; } = [];

        public List<(int EmployeeId, EvidenceUploadRequest Request)> Uploads { get; } = [];

        public List<(int EmployeeId, string? RowVersion)> Removals { get; } = [];

        public List<(int EmployeeId, string Key)> Opens { get; } = [];

        public AppError? Refusal { get; set; }

        public AppError? OpenRefusal { get; set; }

        public Task<Result> PrecheckUploadAsync(int employeeId, CancellationToken cancellationToken)
        {
            Prechecks.Add(employeeId);
            return Task.FromResult(Refusal is { } refusal ? Result.Failure(refusal) : Result.Success());
        }

        public Task<Result<EmployeeDto>> UploadAsync(int employeeId, EvidenceUploadRequest upload, CancellationToken cancellationToken)
        {
            Uploads.Add((employeeId, upload));
            return Task.FromResult(Result.Success(Dto(PhotoUrl)));
        }

        public Task<Result<EmployeeDto>> RemoveAsync(int employeeId, string? rowVersion, CancellationToken cancellationToken)
        {
            Removals.Add((employeeId, rowVersion));
            return Task.FromResult(Result.Success(Dto(null)));
        }

        public Task<Result<EmployeePhotoFile>> OpenAsync(int employeeId, string key, CancellationToken cancellationToken)
        {
            Opens.Add((employeeId, key));
            return Task.FromResult(OpenRefusal is { } refusal
                ? Result.Failure<EmployeePhotoFile>(refusal)
                : Result.Success(new EmployeePhotoFile("image/png", SmallPng)));
        }
    }
}
