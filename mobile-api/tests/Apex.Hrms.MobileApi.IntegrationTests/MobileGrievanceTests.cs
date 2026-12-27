using System.Net;
using System.Text.Json;
using Apex.Hrms.Application.Grievances.Categories;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>A grievance from draft to a message on the submitted case, and that nobody else can reach it.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileGrievanceTests : MobileApiTest
{
    private const string Cases = "grv.CaseSubmitter WHERE EmployeeId = @id";

    private async Task<int> CategoryAsync() => Succeeded(await CreateAsync<GrievanceCategoryCreateRequest, GrievanceCategoryDto>(
        new GrievanceCategoryCreateRequest(Code("CAT"), Name("Shifts"), null, true, 14, 1, "Active"))).Id;

    private object Draft(int categoryId, string subject = "Unfair shift changes", string? rowVersion = null) => new
    {
        rowVersion,
        categoryId,
        subject = Name(subject),
        description = "My shifts are changed without notice every single week.",
        incidentDate = "2026-11-02",
        isAnonymous = false,
    };

    private static object Version(JsonElement grievance) => new { rowVersion = grievance.Text("rowVersion") };

    [IntegrationFact]
    public async Task A_grievance_is_drafted_edited_submitted_and_answered()
    {
        var category = await CategoryAsync();
        var sam = await SignInAsync(await HireAsync(await SeedOrganizationAsync(), "1", "sam"));
        Assert.Contains((await GetAsync(sam, "/grievances/options")).GetProperty("categories").Rows(), row => row.Int("id") == category);

        var draft = await PostAsync(sam, "/grievances/my", Draft(category), HttpStatusCode.Created);
        var path = $"/grievances/my/{draft.Int("id")}";
        Assert.Equal("Draft", draft.Text("status"));
        Assert.True(draft.IsNull("caseNo"));

        var edited = await OkAsync(sam.Client, HttpMethod.Put, path, Draft(category, "Shift changes", draft.Text("rowVersion")));
        Assert.Equal(Name("Shift changes"), edited.Text("subject"));
        await RefusedAsync(sam.Client, HttpMethod.Put, path, HttpStatusCode.Conflict, Draft(category, "Stale", draft.Text("rowVersion")));

        await RefusedAsync(sam.Client, HttpMethod.Post, $"{path}/submit", HttpStatusCode.BadRequest, new { rowVersion = edited.Text("rowVersion"), declarationAccepted = false });
        var submitted = await PostAsync(sam, $"{path}/submit", new { rowVersion = edited.Text("rowVersion"), declarationAccepted = true });
        Assert.Equal("Submitted", submitted.Text("status"));
        Assert.Matches("^GRV-[0-9]{4}-[0-9]{5,}$", submitted.Text("caseNo"));
        Assert.EndsWith("Z", submitted.Text("submittedAtUtc"), StringComparison.Ordinal); // else the app reads it as local time

        var answered = await PostAsync(sam, $"{path}/messages", new { rowVersion = submitted.Text("rowVersion"), body = "It happened again today." });
        Assert.Contains("It happened again today.", answered.ToString(), StringComparison.Ordinal);
        await PostAsync(sam, $"{path}/seen", expected: HttpStatusCode.NoContent);
        Assert.Equal(1, await CountAsync("grv.Communication WHERE CaseId = @id", draft.Int("id")));

        // A submitted case is no longer the submitter's to change or delete.
        await RefusedAsync(sam.Client, HttpMethod.Put, path, HttpStatusCode.Conflict, Draft(category, "Too late", answered.Text("rowVersion")));
        await RefusedAsync(sam.Client, HttpMethod.Delete, path, HttpStatusCode.Conflict, Version(answered));
        Assert.Equal(draft.Int("id"), Assert.Single((await GetAsync(sam, "/grievances/my?status=Submitted")).Rows()).Int("id"));
    }

    [IntegrationFact]
    public async Task A_draft_is_deleted_by_its_owner_only()
    {
        var category = await CategoryAsync();
        var org = await SeedOrganizationAsync();
        var sam = await SignInAsync(await HireAsync(org, "1", "sam"));
        var ben = await SignInAsync(await HireAsync(org, "2", "ben"));
        var draft = await PostAsync(sam, "/grievances/my", Draft(category), HttpStatusCode.Created);
        var path = $"/grievances/my/{draft.Int("id")}";

        await RefusedAsync(ben.Client, HttpMethod.Get, path, HttpStatusCode.NotFound);
        await RefusedAsync(ben.Client, HttpMethod.Put, path, HttpStatusCode.NotFound, Draft(category, "Mine now", draft.Text("rowVersion")));
        await RefusedAsync(ben.Client, HttpMethod.Post, $"{path}/submit", HttpStatusCode.NotFound, new { rowVersion = draft.Text("rowVersion"), declarationAccepted = true });
        await RefusedAsync(ben.Client, HttpMethod.Post, $"{path}/messages", HttpStatusCode.NotFound, new { rowVersion = draft.Text("rowVersion"), body = "Hello" });
        await RefusedAsync(ben.Client, HttpMethod.Delete, path, HttpStatusCode.NotFound, Version(draft));
        Assert.Empty((await GetAsync(ben, "/grievances/my")).Rows());
        Assert.Equal(draft.Text("rowVersion"), (await GetAsync(sam, path)).Text("rowVersion"));

        await OkAsync(sam.Client, HttpMethod.Delete, path, Version(draft), HttpStatusCode.NoContent);
        await RefusedAsync(sam.Client, HttpMethod.Get, path, HttpStatusCode.NotFound);
        Assert.Equal(0, await CountAsync(Cases, sam.Id));
    }

    [IntegrationFact]
    public async Task Raising_and_reading_need_their_grants()
    {
        var category = await CategoryAsync();
        var org = await SeedOrganizationAsync();
        var viewer = await SignInAsync(await HireAsync(org, "1", "zoe"), await RoleAsync("Viewer", "grievance:View"));
        var none = await SignInAsync(await HireAsync(org, "2", "ned"), await RoleAsync("None", "dashboard:View"));

        Assert.Empty((await GetAsync(viewer, "/grievances/my")).Rows());
        await RefusedAsync(viewer.Client, HttpMethod.Post, "/grievances/my", HttpStatusCode.Forbidden, Draft(category));
        await RefusedAsync(none.Client, HttpMethod.Get, "/grievances/my", HttpStatusCode.Forbidden);
        await RefusedAsync(none.Client, HttpMethod.Get, "/grievances/options", HttpStatusCode.Forbidden);
        Assert.Equal(0, await CountAsync(Cases, viewer.Id));
    }
}
