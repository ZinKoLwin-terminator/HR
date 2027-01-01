using System.Net;
using System.Text.Json;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// The sandwich rule on the phone: the warning before a request is sent, the days the manager sees before approving, and the days the
/// employee and the manager read afterwards. The leave is on a Friday and the Monday after it.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileSandwichLeaveTests : MobileApiTest
{
    private const string Friday = "2026-11-20";
    private const string Monday = "2026-11-23";

    private sealed record Team(Person Anna, Person Ben, Person Zed, int LeaveTypeId);

    private async Task<Team> TeamAsync(bool ruleOn = true)
    {
        var org = await SeedOrganizationAsync();
        var type = Succeeded(await Create(Requests.LeaveType() with { SandwichRule = true }));
        await SeedLeavePolicyAsync(type.Id);
        Succeeded(await InScopeAsync(sp => sp.GetRequiredService<ISandwichLeaveRuleHandler>().CreateAsync(
            new SandwichLeaveRuleRequest(org.Company.Id, ruleOn, ruleOn, 5, new DateOnly(2026, 1, 1)), default)));
        var anna = await HireAsync(org, "1", "anna");
        return new Team(
            await SignInAsync(anna, await RoleAsync("Manager", "leave:View", "leave:Create", "leave:Approve")),
            await SignInAsync(await HireAsync(org, "2", "ben", anna.Id)),
            await SignInAsync(await HireAsync(org, "3", "zed")),
            type.Id);
    }

    private static async Task<string> ApplyAsync(Team team, Person person, string day) =>
        (await PostAsync(
            person,
            "/leave/requests",
            new { leaveTypeId = team.LeaveTypeId, startDate = day, endDate = day, dayPortion = "FullDay", reason = "Family visit" },
            HttpStatusCode.Created)).Text("id")!;

    private static async Task ApproveAsync(Team team, string id)
    {
        var row = (await GetAsync(team.Anna, "/team/requests/leave")).Rows().Single(row => $"{row.Int("id")}" == id);
        await PostAsync(team.Anna, $"/team/requests/leave/{id}/approve", new { rowVersion = row.Text("rowVersion") }, HttpStatusCode.NoContent);
    }

    private static string Preview(Team team, string day, string dayPortion = "FullDay") =>
        $"/leave/unpaid-days?leaveTypeId={team.LeaveTypeId}&startDate={day}&endDate={day}&dayPortion={dayPortion}";

    private static string[] Dates(JsonElement days) => [.. days.Rows().Select(day => day.Text("date")!)];

    [IntegrationFact]
    public async Task The_days_are_announced_before_and_shown_after_the_approval()
    {
        var team = await TeamAsync();
        Assert.Empty((await GetAsync(team.Ben, Preview(team, Friday))).Rows());
        var friday = await ApplyAsync(team, team.Ben, Friday);

        // The waiting Friday counts for the employee; a half day is no side, and a colleague's leave does not matter.
        var preview = await GetAsync(team.Ben, Preview(team, Monday));
        Assert.Equal([Friday, Monday], Dates(preview).Order());
        Assert.False(string.IsNullOrEmpty(preview.Rows().Single(day => day.Text("date") == Friday).Text("applicationNo")));
        Assert.Empty((await GetAsync(team.Ben, Preview(team, Monday, "FirstHalf"))).Rows());
        Assert.Empty((await GetAsync(team.Zed, Preview(team, Monday))).Rows());

        // For the manager only approved leave counts: nothing for the first request, both days for the second.
        var monday = await ApplyAsync(team, team.Ben, Monday);
        Assert.Empty((await GetAsync(team.Anna, $"/team/requests/leave/{friday}/unpaid-days")).Rows());
        await ApproveAsync(team, friday);
        Assert.Equal([Friday, Monday], Dates(await GetAsync(team.Anna, $"/team/requests/leave/{monday}/unpaid-days")).Order());
        Assert.Empty((await GetAsync(team.Ben, $"/leave/requests/{friday}")).GetProperty("unpaidDays").Rows());
        await ApproveAsync(team, monday);

        var day = Assert.Single((await GetAsync(team.Ben, $"/leave/requests/{friday}")).GetProperty("unpaidDays").Rows());
        Assert.Equal((Friday, "Unpaid", true), (day.Text("date"), day.Text("outcome"), day.IsNull("reason")));
        Assert.Equal(2, (await GetAsync(team.Ben, "/leave/requests")).Rows().Sum(row => row.GetProperty("unpaidDays").Rows().Length));

        // HR keeps the Friday paid on the web; the phone shows it with the reason.
        var id = int.Parse(friday, System.Globalization.CultureInfo.InvariantCulture);
        var current = Succeeded(await Get<LeaveApplicationDto>(id));
        Succeeded(await RunCommand<WaiveUnpaidDaysCommand, LeaveApplicationDto>(
            new WaiveUnpaidDaysCommand(id, Requests.Version(current.RowVersion), null, "Family emergency")));
        var listed = (await GetAsync(team.Anna, "/team/leave?from=2026-11-01&to=2026-11-30")).Rows();
        Assert.Equal(2, listed.Length);
        day = Assert.Single(listed.Single(row => row.Text("startDate") == Friday).GetProperty("unpaidDays").Rows());
        Assert.Equal(("Waived", "Family emergency"), (day.Text("outcome"), day.Text("reason")));
    }

    [IntegrationFact]
    public async Task Only_the_manager_of_the_employee_sees_the_days_and_a_preview_needs_its_fields()
    {
        var team = await TeamAsync();
        var bens = await ApplyAsync(team, team.Ben, Friday);
        var zeds = await ApplyAsync(team, team.Zed, Friday);
        var own = await ApplyAsync(team, team.Anna, Friday);

        await RefusedAsync(team.Anna.Client, HttpMethod.Get, $"/team/requests/leave/{zeds}/unpaid-days", HttpStatusCode.NotFound);
        await RefusedAsync(team.Anna.Client, HttpMethod.Get, $"/team/requests/leave/{own}/unpaid-days", HttpStatusCode.NotFound);
        await RefusedAsync(team.Ben.Client, HttpMethod.Get, $"/team/requests/leave/{bens}/unpaid-days", HttpStatusCode.Forbidden);

        Assert.True((await RefusedAsync(team.Ben.Client, HttpMethod.Get, "/leave/unpaid-days", HttpStatusCode.BadRequest)).HasFieldError("leaveTypeId"));
        var noDates = await RefusedAsync(team.Ben.Client, HttpMethod.Get, $"/leave/unpaid-days?leaveTypeId={team.LeaveTypeId}", HttpStatusCode.BadRequest);
        Assert.True(noDates.HasFieldError("startDate") && noDates.HasFieldError("endDate"));
    }

    [IntegrationFact]
    public async Task Nothing_is_unpaid_while_the_rule_is_off()
    {
        var team = await TeamAsync(ruleOn: false);
        var friday = await ApplyAsync(team, team.Ben, Friday);
        Assert.Empty((await GetAsync(team.Ben, Preview(team, Monday))).Rows());

        await ApproveAsync(team, friday);
        await ApproveAsync(team, await ApplyAsync(team, team.Ben, Monday));

        Assert.All((await GetAsync(team.Ben, "/leave/requests")).Rows(), row => Assert.Empty(row.GetProperty("unpaidDays").Rows()));
    }
}
