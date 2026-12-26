using System.Net;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>Check-in and check-out with the clock of the server, the location rule of the branch, and whose records are seen.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileAttendanceTests : MobileApiTest
{
    private const string Records = "att.AttendanceRecord WHERE EmployeeId = @id";
    private const string Locations = "att.PunchLocation WHERE EmployeeId = @id";

    [IntegrationFact]
    public async Task A_day_from_check_in_to_check_out()
    {
        SetYangonTime(9);
        var shift = await SeedDayShiftAsync();
        var mia = await SignInAsync(await HireAsync(await SeedOrganizationAsync(), "1", "mia", shiftId: shift.Id));
        Assert.Equal(System.Text.Json.JsonValueKind.Null, (await GetAsync(mia, "/attendance/today")).ValueKind);
        await RefusedAsync(mia.Client, HttpMethod.Post, "/attendance/check-out", HttpStatusCode.Conflict, new { });

        // The time the phone sends is ignored: the server stamps its own.
        var checkedIn = await PostAsync(mia, "/attendance/check-in", new { capturedAt = "2026-11-09T00:00:00Z" });
        Assert.Equal("2026-11-09", checkedIn.Text("attendanceDate"));
        Assert.Equal(new DateTime(2026, 11, 9, 2, 30, 0, DateTimeKind.Utc), checkedIn.GetProperty("checkInAt").GetDateTime());
        Assert.False(checkedIn.Flag("isLateArrival"));
        Assert.True(checkedIn.IsNull("checkOutAt") && checkedIn.IsNull("workedMinutes"));

        var second = await RefusedAsync(mia.Client, HttpMethod.Post, "/attendance/check-in", HttpStatusCode.Conflict, new { });
        Assert.Contains("Already checked in", second.Text("message"), StringComparison.Ordinal);

        SetYangonTime(18);
        await SignInAgainAsync(mia);
        var checkedOut = await PostAsync(mia, "/attendance/check-out", new { });
        Assert.Equal(checkedIn.Text("id"), checkedOut.Text("id"));
        Assert.Equal(new DateTime(2026, 11, 9, 11, 30, 0, DateTimeKind.Utc), checkedOut.GetProperty("checkOutAt").GetDateTime());
        Assert.Equal((480, "Present"), (checkedOut.Int("workedMinutes"), checkedOut.Text("status")));
        await RefusedAsync(mia.Client, HttpMethod.Post, "/attendance/check-out", HttpStatusCode.Conflict, new { });

        Assert.Equal(checkedOut.Text("id"), (await GetAsync(mia, "/attendance/today")).Text("id"));
        Assert.Equal(checkedOut.Text("id"), Assert.Single((await GetAsync(mia, "/attendance/history?fromDate=2026-11-01&toDate=2026-11-30")).Rows()).Text("id"));
        Assert.Empty((await GetAsync(mia, "/attendance/history?fromDate=2026-10-01&toDate=2026-10-31")).Rows());
        var month = await GetAsync(mia, "/attendance/summary?year=2026&month=11");
        Assert.Equal((1, 480, 0), (month.Int("presentDays"), month.Int("totalWorkedMinutes"), month.Int("lateArrivals")));
        var backwards = await RefusedAsync(mia.Client, HttpMethod.Get, "/attendance/history?fromDate=2026-11-30&toDate=2026-11-01", HttpStatusCode.BadRequest);
        Assert.True(backwards.HasFieldError("toDate"));

        Assert.Equal(1, await CountAsync($"{Records} AND CheckInSource = 'Mobile' AND CheckOutSource = 'Mobile'", mia.Id));
        Assert.Equal(0, await CountAsync(Locations, mia.Id));
    }

    [IntegrationFact]
    public async Task A_late_check_in_says_how_late()
    {
        SetYangonTime(9, 45);
        var shift = await SeedDayShiftAsync();
        var mia = await SignInAsync(await HireAsync(await SeedOrganizationAsync(), "1", "mia", shiftId: shift.Id));

        var record = await PostAsync(mia, "/attendance/check-in", new { });

        Assert.True(record.Flag("isLateArrival"));
        Assert.Equal(await Sql.ScalarAsync<int>("SELECT CAST(LateMinutes AS int) FROM att.AttendanceRecord WHERE EmployeeId = @id", ("@id", mia.Id)), record.Int("lateByMinutes"));
        Assert.InRange(record.Int("lateByMinutes"), 35, 45);
    }

    [IntegrationFact]
    public async Task Where_the_branch_asks_for_it_a_check_in_needs_a_real_position_inside_the_site()
    {
        SetYangonTime(9);
        var shift = await SeedDayShiftAsync();
        var org = await SeedOrganizationAsync();
        Succeeded(await Update(org.Branch.Id, Requests.BranchUpdate(org.Branch) with
        {
            GeofenceMode = "Enforce", Latitude = 16.9m, Longitude = 96.1m, GeofenceRadiusMeters = 200,
        }));
        var mia = await SignInAsync(await HireAsync(org, "1", "mia", shiftId: shift.Id));

        var policy = await GetAsync(mia, "/attendance/location-policy");
        Assert.Equal("required", policy.Text("policy"));
        Assert.Equal(org.Branch.Name, Assert.Single(policy.GetProperty("sites").Rows()).Text("name"));
        Assert.DoesNotContain("16.9", policy.ToString(), StringComparison.Ordinal);

        async Task<string?> Refused(object body) =>
            (await RefusedAsync(mia.Client, HttpMethod.Post, "/attendance/check-in", HttpStatusCode.BadRequest, body)).Text("message");

        Assert.Contains("location is needed", await Refused(new { }), StringComparison.Ordinal);
        Assert.Contains("Check-in is allowed within 200 m", await Refused(new { location = new { latitude = 16.95, longitude = 96.1, accuracyMeters = 10 } }), StringComparison.Ordinal);
        Assert.Contains("simulated", await Refused(new { location = new { latitude = 16.9, longitude = 96.1, accuracyMeters = 10, isMocked = true } }), StringComparison.Ordinal);
        Assert.Contains("not precise", await Refused(new { location = new { latitude = 16.9, longitude = 96.1, accuracyMeters = 500 } }), StringComparison.Ordinal);
        Assert.Contains("not allowed to check in at that place", await Refused(new { location = new { latitude = 16.9, longitude = 96.1, accuracyMeters = 10 }, place = new { anyPlace = true } }), StringComparison.Ordinal);
        Assert.Equal(0, await CountAsync(Records, mia.Id));

        await PostAsync(mia, "/attendance/check-in", new { location = new { latitude = 16.9003, longitude = 96.1002, accuracyMeters = 12 } });

        Assert.Equal(1, await CountAsync(Records, mia.Id));
        Assert.Equal(5, await CountAsync($"{Locations} AND Accepted = 0", mia.Id));
        Assert.Equal(1, await CountAsync($"{Locations} AND Accepted = 1 AND Verdict = 'Inside'", mia.Id));
    }

    [IntegrationFact]
    public async Task A_record_of_somebody_else_does_not_exist_and_a_punch_needs_the_grant()
    {
        SetYangonTime(9);
        var shift = await SeedDayShiftAsync();
        var org = await SeedOrganizationAsync();
        var mia = await SignInAsync(await HireAsync(org, "1", "mia", shiftId: shift.Id));
        var ben = await SignInAsync(await HireAsync(org, "2", "ben", shiftId: shift.Id));
        var viewer = await SignInAsync(await HireAsync(org, "3", "zoe", shiftId: shift.Id), await RoleAsync("Viewer", "attendance:View"));
        var record = await PostAsync(mia, "/attendance/check-in", new { });

        await GetAsync(mia, $"/attendance/{record.Text("id")}");
        var hidden = await RefusedAsync(ben.Client, HttpMethod.Get, $"/attendance/{record.Text("id")}", HttpStatusCode.NotFound);
        var missing = await RefusedAsync(ben.Client, HttpMethod.Get, "/attendance/2147483647", HttpStatusCode.NotFound);
        Assert.Equal(missing.Text("message"), hidden.Text("message"));
        Assert.Empty((await GetAsync(ben, "/attendance/history")).Rows());

        await RefusedAsync(viewer.Client, HttpMethod.Post, "/attendance/check-in", HttpStatusCode.Forbidden, new { });
        await RefusedAsync(viewer.Client, HttpMethod.Post, "/attendance/check-out", HttpStatusCode.Forbidden, new { });
        Assert.Equal(0, await CountAsync(Records, viewer.Id));
    }
}
