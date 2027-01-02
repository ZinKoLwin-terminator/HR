using System.Net;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>
/// The apply cutoff on the phone: the deadline the form shows is the one a request is refused after. Today is Monday 2026-11-09
/// and the shift is 09:00 to 18:00.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileLeaveCutoffTests : MobileApiTest
{
    private const string Today = "2026-11-09";

    private static string Deadline(int typeId, string dayPortion = "FullDay") =>
        $"/leave/apply-deadline?leaveTypeId={typeId}&startDate={Today}&endDate={Today}&dayPortion={dayPortion}";

    [IntegrationFact]
    public async Task The_form_shows_the_deadline_and_a_late_request_is_refused()
    {
        var org = await SeedOrganizationAsync();
        var shift = await SeedDayShiftAsync();
        var type = Succeeded(await Create(Requests.LeaveType() with { ApplyCutoffMinutes = 0 }));
        var open = Succeeded(await Create(Requests.LeaveType("OP", "Open Leave")));
        await SeedLeavePolicyAsync(type.Id);
        var employee = await HireAsync(org, "1", "mia", shiftId: shift.Id);

        // The clock goes back, so the session starts after that.
        SetYangonTime(8, 59);
        var mia = await SignInAsync(employee);
        var found = await GetAsync(mia, Deadline(type.Id));
        Assert.Equal((Today, "09:00", false), (found.Text("date"), found.Text("time"), found.GetProperty("isTooLate").GetBoolean()));

        SetYangonTime(9);
        found = await GetAsync(mia, Deadline(type.Id));
        Assert.Equal((Today, "09:00", true), (found.Text("date"), found.Text("time"), found.GetProperty("isTooLate").GetBoolean()));
        found = await GetAsync(mia, Deadline(type.Id, "SecondHalf"));
        Assert.False(found.GetProperty("isTooLate").GetBoolean());
        found = await GetAsync(mia, Deadline(open.Id));
        Assert.True(found.IsNull("date") && found.IsNull("time") && !found.GetProperty("isTooLate").GetBoolean());

        using var refused = await SendAsync(
            mia.Client,
            HttpMethod.Post,
            "/leave/requests",
            new { leaveTypeId = type.Id, startDate = Today, endDate = Today, dayPortion = "FullDay", reason = "Family visit" });
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM lve.LeaveApplication WHERE EmployeeId = @id", ("@id", mia.Employee.Id)));
    }
}
