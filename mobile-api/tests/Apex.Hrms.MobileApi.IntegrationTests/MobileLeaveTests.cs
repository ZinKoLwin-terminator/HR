using System.Net;
using System.Text.Json;
using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>Applying for leave in one step, the balance it changes, the refusals (which leave no draft behind) and cancelling.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileLeaveTests : MobileApiTest
{
    private const string Applications = "lve.LeaveApplication WHERE EmployeeId = @id";

    private static object Apply(LeaveTypeDto type, string start, string end, string dayPortion = "FullDay", string? reason = "Family visit") =>
        new { leaveTypeId = type.Id, startDate = start, endDate = end, dayPortion, reason };

    private async Task<LeaveTypeDto> TypeAsync(decimal days = 5m)
    {
        var type = await SeedLeaveTypeAsync(days: days);
        await SeedLeavePolicyAsync(type.Id, days: days);
        return type;
    }

    private static async Task<(decimal Used, decimal Pending, decimal Remaining)> BalanceAsync(Person person, LeaveTypeDto type)
    {
        var line = (await GetAsync(person, "/leave/balances?year=2026")).Rows().Single(row => row.Text("leaveTypeId") == $"{type.Id}");
        return (line.Number("usedDays"), line.Number("pendingDays"), line.Number("remainingDays"));
    }

    [IntegrationFact]
    public async Task A_request_is_sent_read_and_cancelled_and_the_balance_follows()
    {
        var type = await TypeAsync();
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));
        Assert.Contains((await GetAsync(mia, "/leave/types")).Rows(), row => row.Text("id") == $"{type.Id}");
        Assert.Equal((0m, 0m, 5m), await BalanceAsync(mia, type));

        // Monday and Tuesday.
        var sent = await PostAsync(mia, "/leave/requests", Apply(type, "2026-11-16", "2026-11-17"), HttpStatusCode.Created);
        var id = sent.Text("id");
        Assert.Equal(("Pending", 2m, "Family visit"), (sent.Text("status"), sent.Number("totalDays"), sent.Text("reason")));
        Assert.Equal((0m, 2m, 3m), await BalanceAsync(mia, type));
        Assert.Equal(id, Assert.Single((await GetAsync(mia, "/leave/requests?status=Pending")).Rows()).Text("id"));
        Assert.Empty((await GetAsync(mia, "/leave/requests?status=Approved")).Rows());
        Assert.Equal(sent.Text("applicationNo"), (await GetAsync(mia, $"/leave/requests/{id}")).Text("applicationNo"));

        var cancelled = await PostAsync(mia, $"/leave/requests/{id}/cancel");
        Assert.Equal("Cancelled", cancelled.Text("status"));
        Assert.Equal((0m, 0m, 5m), await BalanceAsync(mia, type));
        await RefusedAsync(mia.Client, HttpMethod.Post, $"/leave/requests/{id}/cancel", HttpStatusCode.Conflict);
        Assert.Equal(1, await CountAsync($"{Applications} AND Status = 'Cancelled'", mia.Id));
    }

    [IntegrationFact]
    public async Task A_half_day_with_a_file_is_sent_as_a_form()
    {
        var type = await TypeAsync();
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));
        using var form = new MultipartFormDataContent
        {
            { new StringContent($"{type.Id}"), "leaveTypeId" },
            { new StringContent("2026-11-16"), "startDate" },
            { new StringContent("2026-11-16"), "endDate" },
            { new StringContent("SecondHalf"), "dayPortion" },
            { new StringContent("Clinic"), "reason" },
            { new ByteArrayContent(Apex.Hrms.TestSupport.EvidenceSamples.Pdf()), "attachments", "note.pdf" },
        };

        var sent = await PostAsync(mia, "/leave/requests", form, HttpStatusCode.Created);

        Assert.Equal(("SecondHalf", 0.5m), (sent.Text("dayPortion"), sent.Number("totalDays")));
        Assert.Equal("note.pdf", Assert.Single(sent.GetProperty("attachments").Rows()).Text("fileName"));
    }

    [IntegrationFact]
    public async Task A_refused_request_leaves_nothing_behind()
    {
        var type = await TypeAsync(days: 3m);
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));
        await PostAsync(mia, "/leave/requests", Apply(type, "2026-11-16", "2026-11-17"), HttpStatusCode.Created);

        Task<JsonElement> Refused(object body, HttpStatusCode status = HttpStatusCode.BadRequest) =>
            RefusedAsync(mia.Client, HttpMethod.Post, "/leave/requests", status, body);

        Assert.Contains("verlap", (await Refused(Apply(type, "2026-11-17", "2026-11-17"))).ToString(), StringComparison.Ordinal);

        // Two of the three days are pending, so two more are one too many.
        var tooMany = await RefusedAsync(mia.Client, HttpMethod.Post, "/leave/requests", HttpStatusCode.Conflict, Apply(type, "2026-11-23", "2026-11-24"));
        Assert.False(string.IsNullOrEmpty(tooMany.Text("message")));
        var backwards = await Refused(Apply(type, "2026-11-25", "2026-11-24"));
        Assert.True(backwards.HasFieldError("endDate"));
        var empty = await Refused(new { });
        Assert.True(empty.HasFieldError("leaveTypeId") && empty.HasFieldError("startDate") && empty.HasFieldError("endDate") && empty.HasFieldError("reason"));

        Assert.Equal(1, await CountAsync(Applications, mia.Id));
        Assert.Equal((0m, 2m, 1m), await BalanceAsync(mia, type));
    }

    [IntegrationFact]
    public async Task A_request_of_somebody_else_does_not_exist_and_applying_needs_the_grant()
    {
        var type = await TypeAsync();
        var org = await SeedOrganizationAsync();
        var mia = await SignInAsync(await HireAsync(org, "1", "mia"));
        var ben = await SignInAsync(await HireAsync(org, "2", "ben"));
        var viewer = await SignInAsync(await HireAsync(org, "3", "zoe"), await RoleAsync("Viewer", "leave:View"));
        var sent = await PostAsync(mia, "/leave/requests", Apply(type, "2026-11-16", "2026-11-17"), HttpStatusCode.Created);

        await RefusedAsync(ben.Client, HttpMethod.Get, $"/leave/requests/{sent.Text("id")}", HttpStatusCode.NotFound);
        await RefusedAsync(ben.Client, HttpMethod.Post, $"/leave/requests/{sent.Text("id")}/cancel", HttpStatusCode.NotFound);
        Assert.Empty((await GetAsync(ben, "/leave/requests")).Rows());
        Assert.Equal(1, await CountAsync($"{Applications} AND Status = 'Submitted'", mia.Id));

        await RefusedAsync(viewer.Client, HttpMethod.Post, "/leave/requests", HttpStatusCode.Forbidden, Apply(type, "2026-11-16", "2026-11-17"));
        Assert.Equal(0, await CountAsync(Applications, viewer.Id));
    }
}
