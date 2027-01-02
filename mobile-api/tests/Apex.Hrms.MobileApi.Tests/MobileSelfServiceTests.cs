using System.Net;
using System.Net.Http.Json;
using System.Text;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Announcements;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.MobileApi.Auth;
using Apex.Hrms.MobileApi.Endpoints;
using Apex.Hrms.MobileApi.Tests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.Tests;

/// <summary>
/// The self-service and grievance endpoints at the HTTP edge: sign-in required, the grants of the web API required for writes,
/// and the requests refused before any database work. The test employee's role holds attendance:View and leave:Create only.
/// </summary>
public sealed class MobileSelfServiceTests
{
    [Theory]
    [InlineData("GET", "/api/v1/dashboard/summary")]
    [InlineData("GET", "/api/v1/attendance/today")]
    [InlineData("POST", "/api/v1/attendance/check-in")]
    [InlineData("GET", "/api/v1/attendance/location-policy")]
    [InlineData("GET", "/api/v1/attendance-adjustments")]
    [InlineData("POST", "/api/v1/attendance-adjustments")]
    [InlineData("GET", "/api/v1/overtime")]
    [InlineData("POST", "/api/v1/overtime")]
    [InlineData("GET", "/api/v1/overtime/limits")]
    [InlineData("GET", "/api/v1/holidays")]
    [InlineData("GET", "/api/v1/schedule")]
    [InlineData("GET", "/api/v1/employees/me/documents")]
    [InlineData("POST", "/api/v1/grievances/my/1/attachments")]
    [InlineData("GET", "/api/v1/grievances/my/attachments/1")]
    [InlineData("GET", "/api/v1/team/summary")]
    [InlineData("GET", "/api/v1/team/requests/leave")]
    [InlineData("POST", "/api/v1/team/requests/leave/1/approve")]
    [InlineData("POST", "/api/v1/team/requests/overtime/1/reject")]
    [InlineData("GET", "/api/v1/team/attendance")]
    [InlineData("GET", "/api/v1/team/reviews")]
    [InlineData("GET", "/api/v1/team/reviews/1")]
    [InlineData("POST", "/api/v1/team/reviews/1/approve")]
    [InlineData("GET", "/api/v1/team/reviews/attachments/1")]
    [InlineData("GET", "/api/v1/attendance/history")]
    [InlineData("GET", "/api/v1/leave/balances")]
    [InlineData("GET", "/api/v1/leave/unpaid-days")]
    [InlineData("GET", "/api/v1/leave/apply-deadline")]
    [InlineData("GET", "/api/v1/team/requests/leave/1/unpaid-days")]
    [InlineData("POST", "/api/v1/leave/requests")]
    [InlineData("GET", "/api/v1/payslips")]
    [InlineData("GET", "/api/v1/payslips/1/pdf")]
    [InlineData("GET", "/api/v1/fines")]
    [InlineData("GET", "/api/v1/fines/totals")]
    [InlineData("GET", "/api/v1/announcements")]
    [InlineData("GET", "/api/v1/announcements/1")]
    [InlineData("POST", "/api/v1/announcements/1/read")]
    [InlineData("GET", "/api/v1/announcements/files/1")]
    [InlineData("GET", "/api/v1/employees/me")]
    [InlineData("PUT", "/api/v1/employees/me/contact")]
    [InlineData("GET", "/api/v1/employees/me/photo/0123456789abcdef0123456789abcdef")]
    [InlineData("GET", "/api/v1/notifications")]
    [InlineData("GET", "/api/v1/grievances/my")]
    public async Task Every_self_service_endpoint_needs_a_signed_in_employee(string method, string path)
    {
        using var host = new MobileHost();
        using var client = host.CreateClient();

        using var response = await client.SendAsync(new HttpRequestMessage(new HttpMethod(method), path));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        var body = await MobileHost.Json(response);
        Assert.False(body.GetProperty("success").GetBoolean());
    }

    [Fact]
    public async Task A_punch_needs_the_attendance_create_grant()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var response = await client.PostAsJsonAsync("/api/v1/attendance/check-in", new { capturedAt = DateTime.UtcNow, deviceId = "device-a" });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(MobilePermissions.NotPermitted, (await MobileHost.Json(response)).GetProperty("message").GetString());
    }

    [Theory]
    [InlineData("POST", "/api/v1/attendance-adjustments", "{\"date\":\"2026-11-09\",\"requestedCheckIn\":\"09:00:00\",\"reason\":\"x\"}")]
    [InlineData("POST", "/api/v1/overtime", "{\"date\":\"2026-11-09\",\"startTime\":\"18:00:00\",\"endTime\":\"20:00:00\",\"reason\":\"x\"}")]
    [InlineData("DELETE", "/api/v1/overtime/1", "{}")]
    [InlineData("POST", "/api/v1/grievances/my/1/attachments", "{}")]
    [InlineData("GET", "/api/v1/team/requests/leave", null)]
    [InlineData("GET", "/api/v1/team/requests/leave/1/unpaid-days", null)]
    [InlineData("POST", "/api/v1/team/requests/adjustment/1/approve", "{\"rowVersion\":\"AAAAAAAAB9E=\"}")]
    [InlineData("GET", "/api/v1/team/attendance", null)]
    [InlineData("GET", "/api/v1/team/leave?from=2026-11-01&to=2026-11-30", null)]
    [InlineData("GET", "/api/v1/team/reviews", null)]
    [InlineData("GET", "/api/v1/team/reviews/1", null)]
    [InlineData("POST", "/api/v1/team/reviews/1/approve", "{}")]
    [InlineData("GET", "/api/v1/team/reviews/attachments/1", null)]
    public async Task An_ordinary_employee_is_refused_what_the_role_does_not_grant(string method, string path, string? body)
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var request = new HttpRequestMessage(new HttpMethod(method), path) { Content = body is null ? null : new StringContent(body, Encoding.UTF8, "application/json") };
        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Grievances_need_the_grievance_grants()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var list = await client.GetAsync("/api/v1/grievances/my");
        using var create = await client.PostAsJsonAsync("/api/v1/grievances/my", new { categoryId = 1, subject = "A subject" });

        Assert.Equal(HttpStatusCode.Forbidden, list.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, create.StatusCode);
    }

    [Fact]
    public async Task A_grant_removed_from_the_role_takes_effect_on_the_next_request()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);
        host.Accounts.Set(TestPeople.Account(host.Employee.Id) with { Permissions = ["attendance:View"] });

        using var content = new StringContent("hello", Encoding.UTF8, "text/plain");
        using var response = await client.PostAsync("/api/v1/leave/requests", content);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task A_leave_request_must_be_a_form_or_json()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var content = new StringContent("hello", Encoding.UTF8, "text/plain");
        using var response = await client.PostAsync("/api/v1/leave/requests", content);

        Assert.Equal(HttpStatusCode.UnsupportedMediaType, response.StatusCode);
    }

    [Fact]
    public async Task An_incomplete_leave_request_names_each_missing_field()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var form = new MultipartFormDataContent { { new StringContent("Sideways"), "dayPortion" } };
        using var response = await client.PostAsync("/api/v1/leave/requests", form);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var errors = (await MobileHost.Json(response)).GetProperty("errors");
        foreach (var field in new[] { "leaveTypeId", "startDate", "endDate", "dayPortion", "reason" })
        {
            Assert.True(errors.TryGetProperty(field, out _), field);
        }
    }

    [Fact]
    public async Task A_leave_file_of_another_type_is_refused()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var form = new MultipartFormDataContent
        {
            { new StringContent("1"), "leaveTypeId" },
            { new StringContent("2026-04-02"), "startDate" },
            { new StringContent("2026-04-03"), "endDate" },
            { new StringContent("FullDay"), "dayPortion" },
            { new StringContent("Family matters out of town."), "reason" },
            { new ByteArrayContent([1, 2, 3]), "attachments", "tool.exe" },
        };
        using var response = await client.PostAsync("/api/v1/leave/requests", form);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.True((await MobileHost.Json(response)).GetProperty("errors").TryGetProperty("attachments", out _));
    }

    [Fact]
    public async Task The_profile_photo_is_managed_by_hr()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var form = new MultipartFormDataContent { { new ByteArrayContent([1, 2, 3]), "file", "me.jpg" } };
        using var response = await client.PostAsync("/api/v1/employees/me/photo", form);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal(MobileSelfServiceEndpoints.PhotoManagedByHr, (await MobileHost.Json(response)).GetProperty("message").GetString());
    }

    [Theory]
    [InlineData("/api/v1/attendance/not-a-number")]
    [InlineData("/api/v1/leave/requests/-4")]
    [InlineData("/api/v1/payslips/abc")]
    public async Task An_id_that_is_not_a_record_id_is_not_found(string path)
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var response = await client.GetAsync(path);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task An_invalid_attendance_month_is_refused()
    {
        using var host = new MobileHost();
        using var client = await SignedInClientAsync(host);

        using var response = await client.GetAsync("/api/v1/attendance/summary?year=2026&month=13");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.True((await MobileHost.Json(response)).GetProperty("errors").TryGetProperty("month", out _));
    }

    [Fact]
    public async Task The_fines_are_a_page_of_the_shared_handler()
    {
        var fines = new OneFine();
        using var host = new MobileHost(configure: services => services.AddSingleton<IMyFinesHandler>(fines));
        using var client = await SignedInClientAsync(host);

        using var response = await client.GetAsync("/api/v1/fines?pageNumber=2&pageSize=5&employeeId=999");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal((1, 5), fines.Asked);
        var data = (await MobileHost.Json(response)).GetProperty("data");
        Assert.Equal(2, data.GetProperty("pageNumber").GetInt32());
        Assert.False(data.GetProperty("hasNextPage").GetBoolean());
        var item = Assert.Single(data.GetProperty("items").EnumerateArray());
        Assert.Equal("2026-11-09", item.GetProperty("date").GetString());
        Assert.Equal("In payroll", item.GetProperty("state").GetString());
        Assert.Equal(1500m, item.GetProperty("remaining").GetDecimal());
    }

    private sealed class OneFine : IMyFinesHandler
    {
        public (int PageIndex, int PageSize) Asked { get; private set; }

        public Task<Result<PagedResult<MyFineDto>>> QueryAsync(int pageIndex, int pageSize, CancellationToken cancellationToken)
        {
            Asked = (pageIndex, pageSize);
            var fine = new MyFineDto(7, "Late arrival", new DateOnly(2026, 11, 9), 2500m, string.Empty, 20, "16-30 min: 2,500", "In payroll", 1000m, 1500m, null);
            return Task.FromResult(Result.Success(new PagedResult<MyFineDto>([fine], 6, pageIndex, pageSize)));
        }

        public Task<Result<MyFineTotalsDto>> TotalsAsync(CancellationToken cancellationToken) =>
            Task.FromResult(Result.Success(new MyFineTotalsDto(0m, 1500m, 1000m)));
    }

    [Fact]
    public async Task The_announcements_come_from_the_shared_self_service()
    {
        var mine = new OneAnnouncement();
        using var host = new MobileHost(configure: services => services.AddSingleton<IMyAnnouncements>(mine));
        using var client = await SignedInClientAsync(host);

        using var page = await client.GetAsync("/api/v1/announcements?pageNumber=1&pageSize=5&onlyUnread=true");
        Assert.Equal((0, 5, true), mine.Asked);
        var item = Assert.Single((await MobileHost.Json(page)).GetProperty("data").GetProperty("items").EnumerateArray());
        Assert.Equal("Office closed", item.GetProperty("title").GetString());
        Assert.True(item.GetProperty("requiresAck").GetBoolean());

        using var count = await client.GetAsync("/api/v1/announcements/unread-count");
        Assert.Equal(1, (await MobileHost.Json(count)).GetProperty("data").GetProperty("count").GetInt32());
        using var read = await client.PostAsync("/api/v1/announcements/7/read", null);
        Assert.Equal(HttpStatusCode.NoContent, read.StatusCode);
        using var other = await client.GetAsync("/api/v1/announcements/8");
        Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
        using var file = await client.GetAsync("/api/v1/announcements/files/3");
        Assert.Equal("application/pdf", file.Content.Headers.ContentType!.MediaType);
    }

    private sealed class OneAnnouncement : IMyAnnouncements
    {
        private static readonly MyAnnouncementDto Item = new(
            7, "Office closed", "Closed on Friday.", string.Empty, "Holiday", "Urgent", true, true, DateTimeOffset.UnixEpoch, "HR", null, null, []);

        public (int PageIndex, int PageSize, bool UnreadOnly) Asked { get; private set; }

        public Task<Result<PagedResult<MyAnnouncementDto>>> QueryAsync(int pageIndex, int pageSize, bool unreadOnly, CancellationToken cancellationToken)
        {
            Asked = (pageIndex, pageSize, unreadOnly);
            return Task.FromResult(Result.Success(new PagedResult<MyAnnouncementDto>([Item], 1, pageIndex, pageSize)));
        }

        public Task<Result<int>> UnreadCountAsync(CancellationToken cancellationToken) => Task.FromResult(Result.Success(1));

        public Task<Result<MyAnnouncementDto>> GetAsync(int id, CancellationToken cancellationToken) => Task.FromResult(
            id == Item.Id ? Result.Success(Item) : Result.Failure<MyAnnouncementDto>(AppError.NotFound("Announcement #8 was not found.")));

        public Task<Result> MarkReadAsync(int id, CancellationToken cancellationToken) => Task.FromResult(Result.Success());

        public Task<Result> AcknowledgeAsync(int id, CancellationToken cancellationToken) => Task.FromResult(Result.Success());

        public Task<Result<EvidenceDownload>> DownloadAsync(int fileId, CancellationToken cancellationToken) =>
            Task.FromResult(Result.Success(new EvidenceDownload("a.pdf", "application/pdf", new MemoryStream([1, 2, 3]))));
    }

    private static async Task<HttpClient> SignedInClientAsync(MobileHost host)
    {
        var login = await host.LoginAsync();
        return host.CreateClient(login.GetProperty("accessToken").GetString());
    }
}
