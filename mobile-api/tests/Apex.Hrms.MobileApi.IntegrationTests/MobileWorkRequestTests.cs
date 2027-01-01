using System.Net;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>Attendance corrections and overtime of the caller: asking, the refusals, and deleting while pending.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileWorkRequestTests : MobileApiTest
{
    private const string Adjustments = "att.AttendanceAdjustment WHERE EmployeeId = @id";
    private const string Overtime = "att.OvertimeRecord WHERE EmployeeId = @id";

    private static object Correction(string date) => new { date, requestedCheckIn = "09:00:00", requestedCheckOut = "18:00:00", reason = "Forgot to punch" };

    private static object Extra(string date, string start = "18:30:00", string end = "20:30:00") => new { date, startTime = start, endTime = end, reason = "Month end" };

    /// <summary>Mia with the Employee role plus <c>attendance:Delete</c>, which that role does not have.</summary>
    private async Task<(Person Mia, Person Ben)> PeopleAsync()
    {
        var shift = await SeedDayShiftAsync();
        var org = await SeedOrganizationAsync();
        var role = await RoleAsync("Deleter", "attendance:View", "attendance:Create", "attendance:Delete");
        return (
            await SignInAsync(await HireAsync(org, "1", "mia", shiftId: shift.Id), role),
            await SignInAsync(await HireAsync(org, "2", "ben", shiftId: shift.Id), role));
    }

    [IntegrationFact]
    public async Task A_correction_is_asked_for_once_and_deleted_while_pending()
    {
        var (mia, ben) = await PeopleAsync();

        var sent = await PostAsync(mia, "/attendance-adjustments", Correction("2026-11-05"), HttpStatusCode.Created);
        Assert.Equal((mia.Id, "Pending", "2026-11-05"), (sent.Int("employeeId"), sent.Text("status"), sent.Text("date")));
        Assert.Equal(sent.Int("id"), Assert.Single((await GetAsync(mia, "/attendance-adjustments")).Rows()).Int("id"));

        foreach (var date in new[] { "2026-11-05", "2026-11-10", "2026-10-30" }) // asked already, tomorrow, last month
        {
            Assert.True((await RefusedAsync(mia.Client, HttpMethod.Post, "/attendance-adjustments", HttpStatusCode.BadRequest, Correction(date))).HasFieldError("date"), date);
        }

        Assert.Equal(1, await CountAsync(Adjustments, mia.Id));
        var version = new { rowVersion = sent.Text("rowVersion") };
        Assert.Empty((await GetAsync(ben, "/attendance-adjustments")).Rows());
        await RefusedAsync(ben.Client, HttpMethod.Delete, $"/attendance-adjustments/{sent.Int("id")}", HttpStatusCode.NotFound, version);
        Assert.Equal(1, await CountAsync(Adjustments, mia.Id));

        await OkAsync(mia.Client, HttpMethod.Delete, $"/attendance-adjustments/{sent.Int("id")}", version, HttpStatusCode.NoContent);
        Assert.Equal(0, await CountAsync(Adjustments, mia.Id));
        Assert.Equal(0, await CountAsync("att.AttendanceRecord WHERE EmployeeId = @id", mia.Id));
    }

    [IntegrationFact]
    public async Task Overtime_is_asked_for_and_deleted_while_pending()
    {
        var (mia, ben) = await PeopleAsync();

        var sent = await PostAsync(mia, "/overtime", Extra("2026-11-06"), HttpStatusCode.Created);
        Assert.Equal((mia.Id, "Pending", 120), (sent.Int("employeeId"), sent.Text("status"), sent.Int("minutes")));
        Assert.Equal(sent.Int("id"), Assert.Single((await GetAsync(mia, "/overtime")).Rows()).Int("id"));

        // One entry a day, and never inside the shift (those hours are paid already).
        Assert.True((await RefusedAsync(mia.Client, HttpMethod.Post, "/overtime", HttpStatusCode.BadRequest, Extra("2026-11-06"))).HasFieldError("date"));
        Assert.True((await RefusedAsync(mia.Client, HttpMethod.Post, "/overtime", HttpStatusCode.BadRequest, Extra("2026-11-05", "10:00:00", "12:00:00"))).HasFieldError("startTime"));
        Assert.Equal(1, await CountAsync(Overtime, mia.Id));

        var version = new { rowVersion = sent.Text("rowVersion") };
        Assert.Empty((await GetAsync(ben, "/overtime")).Rows());
        await RefusedAsync(ben.Client, HttpMethod.Delete, $"/overtime/{sent.Int("id")}", HttpStatusCode.NotFound, version);

        await OkAsync(mia.Client, HttpMethod.Delete, $"/overtime/{sent.Int("id")}", version, HttpStatusCode.NoContent);
        Assert.Equal(0, await CountAsync(Overtime, mia.Id));
    }

    [IntegrationFact]
    public async Task The_limits_say_when_to_offer_an_overtime_request()
    {
        var (mia, _) = await PeopleAsync();

        foreach (var path in new[] { "/overtime/limits?date=2026-11-06", "/overtime/limits" })
        {
            var limits = await GetAsync(mia, path);
            Assert.Equal((15, 720, 15), (limits.Int("minMinutes"), limits.Int("maxMinutes"), limits.Int("promptMinMinutes")));
            Assert.True(limits.GetProperty("isEligible").GetBoolean());
            Assert.True(limits.GetProperty("promptAfterCheckOut").GetBoolean());
            Assert.True(limits.GetProperty("showMissingRequest").GetBoolean());
        }
    }

    [IntegrationFact]
    public async Task Asking_and_deleting_need_their_grants()
    {
        var shift = await SeedDayShiftAsync();
        var org = await SeedOrganizationAsync();
        var mia = await SignInAsync(await HireAsync(org, "1", "mia", shiftId: shift.Id));
        var viewer = await SignInAsync(await HireAsync(org, "2", "zoe", shiftId: shift.Id), await RoleAsync("Viewer", "attendance:View"));
        var correction = await PostAsync(mia, "/attendance-adjustments", Correction("2026-11-05"), HttpStatusCode.Created);
        var overtime = await PostAsync(mia, "/overtime", Extra("2026-11-06"), HttpStatusCode.Created);

        // The seeded Employee role may ask but not delete.
        await RefusedAsync(mia.Client, HttpMethod.Delete, $"/attendance-adjustments/{correction.Int("id")}", HttpStatusCode.Forbidden, new { rowVersion = correction.Text("rowVersion") });
        await RefusedAsync(mia.Client, HttpMethod.Delete, $"/overtime/{overtime.Int("id")}", HttpStatusCode.Forbidden, new { rowVersion = overtime.Text("rowVersion") });
        Assert.Equal((1, 1), (await CountAsync(Adjustments, mia.Id), await CountAsync(Overtime, mia.Id)));

        await RefusedAsync(viewer.Client, HttpMethod.Post, "/attendance-adjustments", HttpStatusCode.Forbidden, Correction("2026-11-05"));
        await RefusedAsync(viewer.Client, HttpMethod.Post, "/overtime", HttpStatusCode.Forbidden, Extra("2026-11-06"));
        Assert.Equal((0, 0), (await CountAsync(Adjustments, viewer.Id), await CountAsync(Overtime, viewer.Id)));
    }

    [IntegrationFact]
    public async Task The_schedule_and_the_holidays_are_those_of_the_caller()
    {
        var (mia, _) = await PeopleAsync();

        var week = await GetAsync(mia, "/schedule?weekStart=2026-11-11");
        Assert.Equal("2026-11-09", week.Text("weekStart"));
        Assert.Equal(7, week.GetProperty("days").GetArrayLength());

        await GetAsync(mia, "/holidays?year=2026");
        Assert.True((await RefusedAsync(mia.Client, HttpMethod.Get, "/holidays?year=1990", HttpStatusCode.BadRequest)).HasFieldError("year"));
    }
}
