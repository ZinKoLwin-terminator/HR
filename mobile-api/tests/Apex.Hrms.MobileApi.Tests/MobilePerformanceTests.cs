using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.MobileApi.Auth;
using Apex.Hrms.MobileApi.Tests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.Tests;

/// <summary>
/// The caller's own scorecards at the HTTP edge: grants, what reaches the shared KPI use cases, whether the app is told it may edit,
/// the evidence upload and download. The KPI rules themselves are tested with the HRMS.
/// </summary>
public sealed class MobilePerformanceTests
{
    private const string Version = "AAAAAAAAB9E=";
    private const string Root = "/api/v1/performance";

    private readonly FakeKpi kpi = new();

    private MobileHost Host(params string[] permissions)
    {
        var host = new MobileHost(configure: services =>
        {
            services.AddSingleton<IMyScorecardsHandler>(kpi);
            services.AddSingleton<IGetByIdHandler<ScorecardDetailDto>>(kpi);
            services.AddSingleton<IUpdateHandler<SaveScorecardResultsRequest, ScorecardDetailDto>>(kpi);
            services.AddSingleton<ICommandHandler<SubmitScorecardCommand, ScorecardDetailDto>>(kpi);
            services.AddSingleton<IUploadEvidenceHandler>(kpi);
            services.AddSingleton<IRemoveEvidenceHandler>(kpi);
            services.AddSingleton<IDownloadEvidenceHandler>(kpi);
        });
        host.Accounts.Set(TestPeople.Account(host.Employee.Id) with { Permissions = [.. permissions] });
        return host;
    }

    private static async Task<HttpClient> SignedInAsync(MobileHost host) =>
        host.CreateClient((await host.LoginAsync()).GetProperty("accessToken").GetString());

    private static async Task<JsonElement> DataAsync(HttpResponseMessage response)
    {
        var body = await MobileHost.Json(response);
        Assert.True(response.IsSuccessStatusCode, body.ToString());
        return body.GetProperty("data");
    }

    private static MultipartFormDataContent File(byte[] content)
    {
        var file = new ByteArrayContent(content);
        file.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        return new MultipartFormDataContent { { new StringContent(Version), "rowVersion" }, { file, "file", "report.pdf" } };
    }

    [Theory]
    [InlineData("GET", "/scorecards", "kpi:Create")]
    [InlineData("GET", "/scorecards/7", "kpi:Create")]
    [InlineData("GET", "/attachments/3", "kpi:Create")]
    [InlineData("PUT", "/scorecards/7/results", "kpi:View")]
    [InlineData("POST", "/scorecards/7/submit", "kpi:View")]
    [InlineData("POST", "/scorecard-items/11/attachments", "kpi:View")]
    [InlineData("DELETE", "/attachments/3", "kpi:View")]
    public async Task Reads_need_view_and_writes_need_create(string method, string path, string otherGrant)
    {
        using var host = Host(otherGrant);
        using var anonymous = host.CreateClient();
        using var client = await SignedInAsync(host);

        HttpRequestMessage Request() => new(new HttpMethod(method), Root + path)
        {
            Content = method == "GET" ? null : JsonContent.Create(new { rowVersion = Version, items = Array.Empty<object>() }),
        };

        using var signedOut = await anonymous.SendAsync(Request());
        using var refused = await client.SendAsync(Request());

        Assert.Equal(HttpStatusCode.Unauthorized, signedOut.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(MobilePermissions.NotPermitted, (await MobileHost.Json(refused)).GetProperty("message").GetString());
        Assert.Equal(0, kpi.Calls);
    }

    [Fact]
    public async Task The_list_is_a_page_of_the_app()
    {
        using var host = Host("kpi:View");
        using var client = await SignedInAsync(host);

        var page = await DataAsync(await client.GetAsync($"{Root}/scorecards?pageNumber=2&pageSize=5"));

        Assert.Equal((1, 5), (kpi.Page!.PageIndex, kpi.Page.PageSize));
        Assert.Equal(2, page.GetProperty("pageNumber").GetInt32());
        Assert.Equal(6, page.GetProperty("totalCount").GetInt32());
        Assert.Equal("2026 Q4", page.GetProperty("items")[0].GetProperty("periodName").GetString());
    }

    [Theory]
    [InlineData("Draft", "Active", true, true)]
    [InlineData("Returned", "Completed", true, true)]
    [InlineData("Draft", "Completed", true, false)]
    [InlineData("Returned", "Closed", true, false)]
    [InlineData("Submitted", "Active", true, false)]
    [InlineData("Finalized", "Active", true, false)]
    [InlineData("Draft", "Active", false, false)]
    public async Task The_app_is_told_whether_it_may_edit(string status, string period, bool mayCreate, bool expected)
    {
        using var host = Host(mayCreate ? ["kpi:View", "kpi:Create"] : ["kpi:View"]);
        using var client = await SignedInAsync(host);
        kpi.Detail = Detail(TestPeople.EmployeeId, status, period);

        var data = await DataAsync(await client.GetAsync($"{Root}/scorecards/7"));

        Assert.Equal(expected, data.GetProperty("canEdit").GetBoolean());
        Assert.Equal(Version, data.GetProperty("scorecard").GetProperty("rowVersion").GetString());
    }

    [Fact]
    public async Task Somebody_elses_scorecard_looks_like_a_missing_one()
    {
        using var host = Host("kpi:View", "kpi:Create");
        using var client = await SignedInAsync(host);
        kpi.Detail = Detail(TestPeople.EmployeeId + 1, "Draft", "Active");

        using var response = await client.GetAsync($"{Root}/scorecards/7");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Results_are_saved_and_the_scorecard_submitted_with_its_row_version()
    {
        using var host = Host("kpi:View", "kpi:Create");
        using var client = await SignedInAsync(host);

        await DataAsync(await client.PutAsJsonAsync($"{Root}/scorecards/7/results", new
        {
            rowVersion = Version,
            employeeComment = "Busy quarter",
            items = new object[] { new { id = 11, actualValue = 85.5m, employeeComment = (string?)null }, new { id = 12, actualValue = (decimal?)null } },
        }));
        await DataAsync(await client.PostAsJsonAsync($"{Root}/scorecards/7/submit", new { rowVersion = Version }));

        Assert.Equal(Version, kpi.Saved!.RowVersion);
        Assert.Equal([85.5m, null], kpi.Saved.Items!.Select(item => item.ActualValue));
        Assert.Equal(new SubmitScorecardCommand(7, Version), kpi.Submitted);
    }

    [Fact]
    public async Task A_refused_result_names_its_kpi_and_a_stale_version_is_a_conflict()
    {
        using var host = Host("kpi:View", "kpi:Create");
        using var client = await SignedInAsync(host);

        kpi.Failure = AppError.Validation("The rating must be between 0 and 5.", "items[0].actualValue", "The rating must be between 0 and 5.");
        using var invalid = await client.PutAsJsonAsync($"{Root}/scorecards/7/results", new { rowVersion = Version, items = Array.Empty<object>() });
        kpi.Failure = AppError.Conflict("The record changed.");
        using var stale = await client.PostAsJsonAsync($"{Root}/scorecards/7/submit", new { rowVersion = Version });

        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.True((await MobileHost.Json(invalid)).GetProperty("errors").TryGetProperty("items[0].actualValue", out _));
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
    }

    [Fact]
    public async Task Evidence_is_added_removed_and_downloaded()
    {
        using var host = Host("kpi:View", "kpi:Create");
        using var client = await SignedInAsync(host);

        using var added = await client.PostAsync($"{Root}/scorecard-items/11/attachments", File([1, 2, 3]));
        using var removed = await client.SendAsync(new HttpRequestMessage(HttpMethod.Delete, $"{Root}/attachments/3") { Content = JsonContent.Create(new { rowVersion = Version }) });
        using var file = await client.GetAsync($"{Root}/attachments/3");

        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        Assert.Equal("report.pdf", (await DataAsync(added)).GetProperty("attachment").GetProperty("fileName").GetString());
        Assert.Equal(Version, kpi.Upload!.RowVersion);
        Assert.Equal([1, 2, 3], kpi.Upload.Content);
        Assert.Equal(Version, (await DataAsync(removed)).GetProperty("scorecardRowVersion").GetString());
        Assert.Equal("application/pdf", file.Content.Headers.ContentType!.MediaType);
        Assert.Equal("attachment", file.Content.Headers.ContentDisposition!.DispositionType);
        Assert.Equal("evidence", await file.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task A_refused_upload_is_not_read_and_a_body_that_is_no_form_is_refused()
    {
        using var host = Host("kpi:View", "kpi:Create");
        using var client = await SignedInAsync(host);

        using var text = new StringContent("hello", Encoding.UTF8, "text/plain");
        using var notForm = await client.PostAsync($"{Root}/scorecard-items/11/attachments", text);
        kpi.Failure = AppError.NotFound("KPI item #11 was not found.");
        using var refused = await client.PostAsync($"{Root}/scorecard-items/11/attachments", File([1]));

        Assert.Equal(HttpStatusCode.BadRequest, notForm.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, refused.StatusCode);
        Assert.Null(kpi.Upload);
    }

    [Fact]
    public async Task A_file_over_ten_megabytes_is_refused()
    {
        using var host = Host("kpi:View", "kpi:Create");
        using var client = await SignedInAsync(host);

        using var response = await client.PostAsync($"{Root}/scorecard-items/11/attachments", File(new byte[(10 * 1024 * 1024) + 1]));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Null(kpi.Upload);
    }

    [Fact]
    public async Task Uploads_are_limited_per_account()
    {
        using var host = Host("kpi:View", "kpi:Create");
        using var client = await SignedInAsync(host);

        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 11; i++)
        {
            using var response = await client.PostAsync($"{Root}/scorecard-items/11/attachments", File([1]));
            statuses.Add(response.StatusCode);
        }

        Assert.All(statuses.Take(10), status => Assert.Equal(HttpStatusCode.Created, status));
        Assert.Equal(HttpStatusCode.TooManyRequests, statuses[10]);
    }

    private static ScorecardDetailDto Detail(int employeeId, string status, string period) => new(
        7, employeeId, "EMP-1", "Test Person", 1, "2026 Q4", 1, "Finance", status, 0, 100m, null, null, null, null, null, null, null, null,
        period, new DateOnly(2027, 1, 14), false, null, null, null, null, Convert.FromBase64String(Version), [], []);

    /// <summary>The KPI use cases of the HRMS, remembering what reached them.</summary>
    private sealed class FakeKpi :
        IMyScorecardsHandler,
        IGetByIdHandler<ScorecardDetailDto>,
        IUpdateHandler<SaveScorecardResultsRequest, ScorecardDetailDto>,
        ICommandHandler<SubmitScorecardCommand, ScorecardDetailDto>,
        IUploadEvidenceHandler,
        IRemoveEvidenceHandler,
        IDownloadEvidenceHandler
    {
        public int Calls { get; private set; }

        public AppError? Failure { get; set; }

        public ScorecardDetailDto Detail { get; set; } = MobilePerformanceTests.Detail(TestPeople.EmployeeId, "Draft", "Active");

        public PageRequest<ScorecardFilter>? Page { get; private set; }

        public SaveScorecardResultsRequest? Saved { get; private set; }

        public SubmitScorecardCommand? Submitted { get; private set; }

        public EvidenceUploadRequest? Upload { get; private set; }

        public Task<Result<PagedResult<ScorecardDto>>> HandleAsync(PageRequest<ScorecardFilter> request, CancellationToken cancellationToken)
        {
            Page = request;
            var row = new ScorecardDto(7, TestPeople.EmployeeId, "EMP-1", "Test Person", 1, "2026 Q4", 1, "Finance", "Draft", 0, 100m, null, null, null, null, null, null, null, null, []);
            return Answer(new PagedResult<ScorecardDto>([row], 6, request.PageIndex, request.PageSize));
        }

        public Task<Result<ScorecardDetailDto>> HandleAsync(int id, CancellationToken cancellationToken) => Answer(Detail);

        public Task<Result<ScorecardDetailDto>> HandleAsync(int id, SaveScorecardResultsRequest request, CancellationToken cancellationToken)
        {
            Saved = request;
            return Answer(Detail);
        }

        public Task<Result<ScorecardDetailDto>> HandleAsync(SubmitScorecardCommand command, CancellationToken cancellationToken)
        {
            Submitted = command;
            return Answer(Detail);
        }

        public Task<Result> PrecheckAsync(int itemId, CancellationToken cancellationToken) =>
            Task.FromResult(Failure is null ? Result.Success() : Result.Failure(Failure));

        public Task<Result<EvidenceUploadResult>> HandleAsync(int itemId, EvidenceUploadRequest request, CancellationToken cancellationToken)
        {
            Upload = request;
            return Answer(new EvidenceUploadResult(
                new AttachmentDto(3, request.FileName!, "application/pdf", request.Content.Length, new DateOnly(2026, 12, 1)), Convert.FromBase64String(Version)));
        }

        public Task<Result<EvidenceRemovalResult>> HandleAsync(int id, string? rowVersion, CancellationToken cancellationToken) =>
            Answer(new EvidenceRemovalResult(Convert.FromBase64String(rowVersion!)));

        Task<Result<EvidenceDownload>> IDownloadEvidenceHandler.HandleAsync(int id, CancellationToken cancellationToken) =>
            Answer(new EvidenceDownload("report.pdf", "application/pdf", new MemoryStream(Encoding.UTF8.GetBytes("evidence"))));

        private Task<Result<T>> Answer<T>(T value)
            where T : notnull
        {
            Calls++;
            return Task.FromResult(Failure is null ? Result.Success(value) : Result.Failure<T>(Failure));
        }
    }
}
