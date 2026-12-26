using System.Net;
using System.Text.Json;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// The manager side: Anna manages Ben and Cara; Zed is a colleague who reports to nobody. She decides for her direct reports only,
/// never for herself, and only with the grant.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileTeamTests : MobileApiTest
{
    private sealed record Team(Person Anna, Person Ben, Person Cara, Person Zed, int LeaveTypeId);

    private async Task<Team> TeamAsync()
    {
        var shift = await SeedDayShiftAsync();
        var type = await SeedLeaveTypeAsync();
        await SeedLeavePolicyAsync(type.Id);
        var org = await SeedOrganizationAsync();
        var anna = await HireAsync(org, "1", "anna", shiftId: shift.Id);

        // The manager role of the seed plus what an employee has, so she can also ask for things herself.
        var manager = await RoleAsync("Manager", "leave:View", "leave:Create", "leave:Approve", "attendance:View", "attendance:Create", "attendance:Approve");
        return new Team(
            await SignInAsync(anna, manager),
            await SignInAsync(await HireAsync(org, "2", "ben", anna.Id, shift.Id)),
            await SignInAsync(await HireAsync(org, "3", "cara", anna.Id, shift.Id)),
            await SignInAsync(await HireAsync(org, "4", "zed", shiftId: shift.Id)),
            type.Id);
    }

    private static Task<JsonElement> ApplyAsync(Team team, Person person, string day) =>
        PostAsync(person, "/leave/requests", new { leaveTypeId = team.LeaveTypeId, startDate = day, endDate = day, dayPortion = "FullDay", reason = "Family visit" }, HttpStatusCode.Created);

    private static async Task<JsonElement> WaitingAsync(Person manager, string kind, string id) =>
        (await GetAsync(manager, $"/team/requests/{kind}")).Rows().Single(row => $"{row.Int("id")}" == id);

    private static object Decision(JsonElement row, string? remarks = null) => new { rowVersion = row.Text("rowVersion"), remarks };

    [IntegrationFact]
    public async Task The_manager_approves_one_leave_request_and_rejects_another()
    {
        var team = await TeamAsync();
        var bens = (await ApplyAsync(team, team.Ben, "2026-11-16")).Text("id")!;
        var caras = (await ApplyAsync(team, team.Cara, "2026-11-17")).Text("id")!;
        await ApplyAsync(team, team.Zed, "2026-11-18");

        var summary = await GetAsync(team.Anna, "/team/summary");
        Assert.Equal((2, 2, true), (summary.Int("directReports"), summary.Int("pendingLeave"), summary.Flag("canApproveLeave")));
        Assert.Equal(2, (await GetAsync(team.Anna, "/team/requests/leave")).Rows().Length); // not Zed's

        var first = await WaitingAsync(team.Anna, "leave", bens);
        Assert.Equal(team.Ben.Employee.EmployeeCode, first.Text("employeeCode"));
        await PostAsync(team.Anna, $"/team/requests/leave/{bens}/approve", Decision(first), HttpStatusCode.NoContent);

        var second = await WaitingAsync(team.Anna, "leave", caras);
        await RefusedAsync(team.Anna.Client, HttpMethod.Post, $"/team/requests/leave/{caras}/reject", HttpStatusCode.BadRequest, Decision(second));
        await PostAsync(team.Anna, $"/team/requests/leave/{caras}/reject", Decision(second, "Stock taking"), HttpStatusCode.NoContent);
        await RefusedAsync(team.Anna.Client, HttpMethod.Post, $"/team/requests/leave/{caras}/approve", HttpStatusCode.Conflict, Decision(second));

        Assert.Equal("Approved", (await GetAsync(team.Ben, $"/leave/requests/{bens}")).Text("status"));
        var rejected = await GetAsync(team.Cara, $"/leave/requests/{caras}");
        Assert.Equal(("Rejected", "Stock taking"), (rejected.Text("status"), rejected.Text("decisionRemark")));
        Assert.Empty((await GetAsync(team.Anna, "/team/requests/leave")).Rows());
        Assert.Equal(1, await CountAsync("lve.LeaveApplication WHERE EmployeeId = @id AND Status = 'Submitted'", team.Zed.Id));
    }

    [IntegrationFact]
    public async Task An_approved_correction_becomes_the_record_and_rejected_overtime_changes_nothing()
    {
        var team = await TeamAsync();
        var correction = await PostAsync(
            team.Ben, "/attendance-adjustments", new { date = "2026-11-05", requestedCheckIn = "09:00:00", requestedCheckOut = "18:00:00", reason = "Forgot to punch" }, HttpStatusCode.Created);
        var overtime = await PostAsync(team.Ben, "/overtime", new { date = "2026-11-06", startTime = "18:30:00", endTime = "20:30:00", reason = "Month end" }, HttpStatusCode.Created);
        var extra = await PostAsync(team.Cara, "/overtime", new { date = "2026-11-06", startTime = "18:30:00", endTime = "19:30:00", reason = "Month end" }, HttpStatusCode.Created);

        var asked = await WaitingAsync(team.Anna, "adjustment", $"{correction.Int("id")}");
        await PostAsync(team.Anna, $"/team/requests/adjustment/{correction.Int("id")}/approve", Decision(asked), HttpStatusCode.NoContent);
        await PostAsync(team.Anna, $"/team/requests/overtime/{overtime.Int("id")}/reject", Decision(await WaitingAsync(team.Anna, "overtime", $"{overtime.Int("id")}"), "Not agreed"), HttpStatusCode.NoContent);
        await PostAsync(team.Anna, $"/team/requests/overtime/{extra.Int("id")}/approve", Decision(await WaitingAsync(team.Anna, "overtime", $"{extra.Int("id")}")), HttpStatusCode.NoContent);

        var day = Assert.Single((await GetAsync(team.Ben, "/attendance/history?fromDate=2026-11-05&toDate=2026-11-05")).Rows());
        Assert.Equal(("Present", 480), (day.Text("status"), day.Int("workedMinutes")));
        Assert.Equal("Approved", Assert.Single((await GetAsync(team.Ben, "/attendance-adjustments")).Rows()).Text("status"));
        var refused = Assert.Single((await GetAsync(team.Ben, "/overtime")).Rows());
        Assert.Equal(("Rejected", "Not agreed"), (refused.Text("status"), refused.Text("remarks")));
        Assert.Equal("Approved", Assert.Single((await GetAsync(team.Cara, "/overtime")).Rows()).Text("status"));
        var summary = await GetAsync(team.Anna, "/team/summary");
        Assert.Equal((0, 0), (summary.Int("pendingAdjustments"), summary.Int("pendingOvertime")));
    }

    [IntegrationFact]
    public async Task Nobody_decides_their_own_request_or_one_outside_their_team()
    {
        var team = await TeamAsync();
        var own = (await ApplyAsync(team, team.Anna, "2026-11-16")).Text("id")!;
        var colleagues = (await ApplyAsync(team, team.Zed, "2026-11-16")).Text("id")!;
        var ownOvertime = await PostAsync(team.Anna, "/overtime", new { date = "2026-11-06", startTime = "18:30:00", endTime = "20:30:00", reason = "Month end" }, HttpStatusCode.Created);

        async Task<object> Current(string id) => new
        {
            rowVersion = Convert.ToBase64String(await Sql.ScalarAsync<byte[]>("SELECT RowVersion FROM lve.LeaveApplication WHERE Id = @id", ("@id", id))),
            remarks = "Fine",
        };

        foreach (var step in new[] { "approve", "reject" })
        {
            await RefusedAsync(team.Anna.Client, HttpMethod.Post, $"/team/requests/leave/{own}/{step}", HttpStatusCode.NotFound, await Current(own));
            await RefusedAsync(team.Anna.Client, HttpMethod.Post, $"/team/requests/leave/{colleagues}/{step}", HttpStatusCode.NotFound, await Current(colleagues));
            await RefusedAsync(team.Anna.Client, HttpMethod.Post, $"/team/requests/overtime/{ownOvertime.Int("id")}/{step}", HttpStatusCode.NotFound, Decision(ownOvertime, "Fine"));
        }

        Assert.Empty((await GetAsync(team.Anna, "/team/requests/leave")).Rows());
        Assert.Equal("Pending", (await GetAsync(team.Anna, $"/leave/requests/{own}")).Text("status"));
        Assert.Equal("Pending", (await GetAsync(team.Zed, $"/leave/requests/{colleagues}")).Text("status"));
        Assert.Equal("Pending", Assert.Single((await GetAsync(team.Anna, "/overtime")).Rows()).Text("status"));
    }

    [IntegrationFact]
    public async Task Deciding_needs_the_grant_and_the_current_version()
    {
        var team = await TeamAsync();
        var id = (await ApplyAsync(team, team.Ben, "2026-11-16")).Text("id")!;
        var row = await WaitingAsync(team.Anna, "leave", id);

        await RefusedAsync(team.Cara.Client, HttpMethod.Get, "/team/requests/leave", HttpStatusCode.Forbidden);
        await RefusedAsync(team.Cara.Client, HttpMethod.Post, $"/team/requests/leave/{id}/approve", HttpStatusCode.Forbidden, Decision(row));
        Assert.False((await GetAsync(team.Cara, "/team/summary")).Flag("canApproveLeave"));
        await RefusedAsync(team.Anna.Client, HttpMethod.Get, "/team/requests/salary", HttpStatusCode.NotFound);

        await Sql.ExecuteAsync("UPDATE lve.LeaveApplication SET Reason = 'Changed meanwhile' WHERE Id = @id", ("@id", id));
        await RefusedAsync(team.Anna.Client, HttpMethod.Post, $"/team/requests/leave/{id}/approve", HttpStatusCode.Conflict, Decision(row));
        Assert.Equal("Pending", (await GetAsync(team.Ben, $"/leave/requests/{id}")).Text("status"));
    }

    [IntegrationFact]
    public async Task The_team_day_and_the_team_leave_list_the_direct_reports_only()
    {
        var team = await TeamAsync();
        await PostAsync(team.Ben, "/attendance/check-in", new { });
        await PostAsync(team.Zed, "/attendance/check-in", new { });
        await ApplyAsync(team, team.Cara, "2026-11-16");
        await ApplyAsync(team, team.Zed, "2026-11-16");

        var day = (await GetAsync(team.Anna, "/team/attendance?date=2026-11-09")).Rows();
        Assert.Equal([team.Ben.Id, team.Cara.Id], day.Select(row => row.Int("employeeId")).Order());
        Assert.Equal("No record", day.Single(row => row.Int("employeeId") == team.Cara.Id).Text("status"));
        Assert.False(day.Single(row => row.Int("employeeId") == team.Ben.Id).IsNull("checkIn"));

        var leave = Assert.Single((await GetAsync(team.Anna, "/team/leave?from=2026-11-01&to=2026-11-30")).Rows());
        Assert.Equal(team.Cara.Employee.EmployeeCode, leave.Text("employeeCode"));
    }
}
