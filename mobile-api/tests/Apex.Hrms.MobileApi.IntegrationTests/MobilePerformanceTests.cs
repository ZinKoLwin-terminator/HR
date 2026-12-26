using System.Net;
using System.Text.Json;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;
using Apex.Hrms.TestSupport;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// KPI scorecards: Ben enters results with evidence and submits; Anna, his manager, reviews on her phone. His plan has two KPIs
/// (60% and 40%, target 100 each).
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobilePerformanceTests : MobileApiTest
{
    private sealed record Plan(Person Anna, Person Ben, Person Zed, ScorecardDetailDto Card)
    {
        public string Path => $"/performance/scorecards/{Card.Id}";

        public int FirstItem => Card.Items.Single(item => item.Weight == 60m).Id;

        public int SecondItem => Card.Items.Single(item => item.Weight == 40m).Id;
    }

    private async Task<Plan> PlanAsync()
    {
        var org = await SeedOrganizationAsync();
        var category = await SeedKpiCategoryAsync();
        var first = await SeedKpiTemplateAsync(category.Id, "S-01", "Monthly sales");
        var second = await SeedKpiTemplateAsync(category.Id, "S-02", "Quality score");
        var period = await SeedActivePeriodAsync(org.Company.Id);
        var anna = await HireAsync(org, "1", "anna");
        var ben = await HireAsync(org, "2", "ben", anna.Id);
        var card = Succeeded(await FinalizePlan(await SeedScorecardAsync(ben.Id, period.Id, ItemOf(first.Id, weight: 60m), ItemOf(second.Id, weight: 40m))));
        return new Plan(await SignInAsync(anna, ManagerRole), await SignInAsync(ben), await SignInAsync(await HireAsync(org, "3", "zed")), card);
    }

    private static object Results(Plan plan, string? rowVersion, decimal? first = 100m, decimal? second = 50m) => new
    {
        rowVersion,
        employeeComment = "A busy quarter",
        items = new[]
        {
            new { id = plan.FirstItem, actualValue = first, employeeComment = "Hit it" },
            new { id = plan.SecondItem, actualValue = second, employeeComment = "Half way" },
        },
    };

    private static MultipartFormDataContent Evidence(string? rowVersion, byte[] content, string fileName) => new()
    {
        { new StringContent(rowVersion ?? string.Empty), "rowVersion" },
        { new ByteArrayContent(content), "file", fileName },
    };

    private static async Task<JsonElement> SaveAsync(Plan plan, string? rowVersion) =>
        (await OkAsync(plan.Ben.Client, HttpMethod.Put, $"{plan.Path}/results", Results(plan, rowVersion))).GetProperty("scorecard");

    [IntegrationFact]
    public async Task Results_and_evidence_are_entered_submitted_and_approved_by_the_manager()
    {
        var plan = await PlanAsync();
        Assert.Equal(plan.Card.Id, Assert.Single((await GetAsync(plan.Ben, "/performance/scorecards")).Rows()).Int("id"));
        var opened = await GetAsync(plan.Ben, plan.Path);
        Assert.True(opened.Flag("canEdit"));

        var saved = await SaveAsync(plan, opened.GetProperty("scorecard").Text("rowVersion"));
        Assert.Equal("Draft", saved.Text("status"));
        await RefusedAsync(plan.Ben.Client, HttpMethod.Put, $"{plan.Path}/results", HttpStatusCode.Conflict, Results(plan, Requests.Version(plan.Card.RowVersion)));

        var upload = $"/performance/scorecard-items/{plan.FirstItem}/attachments";
        await RefusedAsync(plan.Ben.Client, HttpMethod.Post, upload, HttpStatusCode.BadRequest, Evidence(saved.Text("rowVersion"), EvidenceSamples.Executable(), "report.pdf"));
        var pdf = EvidenceSamples.Pdf();
        var uploaded = await PostAsync(plan.Ben, upload, Evidence(saved.Text("rowVersion"), pdf, "report.pdf"), HttpStatusCode.Created);
        var file = uploaded.GetProperty("attachment").Int("id");
        using (var download = await SendAsync(plan.Ben.Client, HttpMethod.Get, $"/performance/attachments/{file}"))
        {
            Assert.Equal(pdf, await download.Content.ReadAsByteArrayAsync());
        }

        var submitted = await PostAsync(plan.Ben, $"{plan.Path}/submit", new { rowVersion = uploaded.Text("scorecardRowVersion") });
        Assert.False(submitted.Flag("canEdit"));
        var card = submitted.GetProperty("scorecard");
        Assert.Equal(("Submitted", 80m), (card.Text("status"), card.Number("overallScore"))); // 60% of 100 and 40% of 50
        await RefusedAsync(plan.Ben.Client, HttpMethod.Put, $"{plan.Path}/results", HttpStatusCode.Conflict, Results(plan, card.Text("rowVersion")));
        await RefusedAsync(plan.Ben.Client, HttpMethod.Delete, $"/performance/attachments/{file}", HttpStatusCode.Conflict, new { rowVersion = card.Text("rowVersion") });

        Assert.Equal(1, (await GetAsync(plan.Anna, "/team/summary")).Int("pendingReviews"));
        var review = $"/team/reviews/{plan.Card.Id}";
        var started = await PostAsync(plan.Anna, $"{review}/start", new { rowVersion = card.Text("rowVersion") });
        Assert.Equal("Under Review", started.Text("status"));
        var approved = await PostAsync(plan.Anna, $"{review}/approve", new { rowVersion = started.Text("rowVersion"), managerRating = 4, managerComment = "Good work" });
        // This period has no HR review, so the manager's approval is the final word.
        Assert.Equal(("Finalized", 4m), (approved.Text("status"), approved.Number("managerRating")));
        Assert.Equal("Finalized", (await GetAsync(plan.Ben, plan.Path)).GetProperty("scorecard").Text("status"));
        Assert.Equal(1, await CountAsync("kpi.Attachment WHERE ScorecardItemId = @id", plan.FirstItem));
    }

    [IntegrationFact]
    public async Task An_evidence_file_is_removed_while_the_scorecard_is_open()
    {
        var plan = await PlanAsync();
        var upload = await PostAsync(
            plan.Ben,
            $"/performance/scorecard-items/{plan.FirstItem}/attachments",
            Evidence(Requests.Version(plan.Card.RowVersion), EvidenceSamples.Png(), "photo.png"),
            HttpStatusCode.Created);
        var path = $"/performance/attachments/{upload.GetProperty("attachment").Int("id")}";
        var version = new { rowVersion = upload.Text("scorecardRowVersion") };

        await RefusedAsync(plan.Zed.Client, HttpMethod.Delete, path, HttpStatusCode.NotFound, version);
        await OkAsync(plan.Ben.Client, HttpMethod.Delete, path, version);

        await RefusedAsync(plan.Ben.Client, HttpMethod.Get, path, HttpStatusCode.NotFound);
        Assert.Equal(0, await CountAsync("kpi.Attachment WHERE ScorecardItemId = @id", plan.FirstItem));
    }

    [IntegrationFact]
    public async Task A_scorecard_of_somebody_else_does_not_exist()
    {
        var plan = await PlanAsync();
        var version = Requests.Version(plan.Card.RowVersion);

        // Also for his manager on the employee screens: she has her own screens for it.
        foreach (var other in new[] { plan.Zed, plan.Anna })
        {
            Assert.Empty((await GetAsync(other, "/performance/scorecards")).Rows());
            await RefusedAsync(other.Client, HttpMethod.Get, plan.Path, HttpStatusCode.NotFound);
            await RefusedAsync(other.Client, HttpMethod.Put, $"{plan.Path}/results", HttpStatusCode.NotFound, Results(plan, version));
            await RefusedAsync(other.Client, HttpMethod.Post, $"{plan.Path}/submit", HttpStatusCode.NotFound, new { rowVersion = version });
            await RefusedAsync(
                other.Client, HttpMethod.Post, $"/performance/scorecard-items/{plan.FirstItem}/attachments", HttpStatusCode.NotFound, Evidence(version, EvidenceSamples.Pdf(), "a.pdf"));
        }

        Assert.Equal(version, (await GetAsync(plan.Ben, plan.Path)).GetProperty("scorecard").Text("rowVersion"));
    }

    [IntegrationFact]
    public async Task Entering_and_reviewing_need_their_grants()
    {
        var plan = await PlanAsync();
        var viewer = await RoleAsync("Viewer", "kpi:View");
        await Sql.ExecuteAsync("UPDATE sec.AppUser SET RoleId = (SELECT Id FROM sec.Role WHERE Name = @role) WHERE Id = @id", ("@role", viewer), ("@id", plan.Ben.Account.AccountId));

        // The grants are read live: the same session loses them at once.
        Assert.False((await GetAsync(plan.Ben, plan.Path)).Flag("canEdit"));
        var version = Requests.Version(plan.Card.RowVersion);
        await RefusedAsync(plan.Ben.Client, HttpMethod.Put, $"{plan.Path}/results", HttpStatusCode.Forbidden, Results(plan, version));
        await RefusedAsync(plan.Ben.Client, HttpMethod.Post, $"{plan.Path}/submit", HttpStatusCode.Forbidden, new { rowVersion = version });
        await RefusedAsync(plan.Ben.Client, HttpMethod.Get, "/team/reviews", HttpStatusCode.Forbidden);
        await RefusedAsync(plan.Zed.Client, HttpMethod.Post, $"/team/reviews/{plan.Card.Id}/start", HttpStatusCode.Forbidden, new { rowVersion = version });
    }
}
