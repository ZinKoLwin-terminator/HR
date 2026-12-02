using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>The location settings of a branch and the location log against SQL Server: columns, check constraints and the read query.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class PunchLocationTests : DatabaseTest
{
    [IntegrationFact]
    public async Task The_location_settings_of_a_branch_are_saved_and_kept_by_an_update_without_them()
    {
        var org = await SeedOrganizationAsync();
        var set = Succeeded(await Update(org.Branch.Id, Requests.BranchUpdate(org.Branch) with
        {
            GeofenceMode = "Enforce", Latitude = 16.9123456m, Longitude = 96.0876543m, GeofenceRadiusMeters = 200,
        }));

        Assert.Equal("Enforce", set.GeofenceMode);
        Assert.Equal(16.912346m, set.Latitude);
        Assert.Equal("Off", org.Branch.GeofenceMode);

        var kept = Succeeded(await Update(org.Branch.Id, Requests.BranchUpdate(set)));
        Assert.Equal("Enforce", kept.GeofenceMode);
        Assert.Equal(200, kept.GeofenceRadiusMeters);
    }

    [IntegrationFact]
    public async Task A_location_check_is_stored_read_and_removed()
    {
        var org = await SeedOrganizationAsync();
        var employee = Succeeded(await Create(Requests.Employee(org.Company.Id, org.Branch.Id, org.Department.Id, org.Position.Id, org.Grade.Id, "1", "mia")));
        var at = new DateTime(2000, 1, 1, 8, 0, 0, DateTimeKind.Utc);
        await InScopeAsync(async sp =>
        {
            var locations = sp.GetRequiredService<IRepository<PunchLocation>>();
            locations.Add(PunchLocation.Record(
                employee.Id, PunchKind.CheckIn, PunchChannel.Mobile, at, new PunchCoordinates(16.91, 96.08, 12.4, false), org.Branch.Id, 340.2, PunchLocationVerdict.Outside, false));
            locations.Add(PunchLocation.Record(
                employee.Id, PunchKind.CheckIn, PunchChannel.Web, at.AddMinutes(1), null, null, null, PunchLocationVerdict.NoLocation, true));
            return await sp.GetRequiredService<IUnitOfWork>().SaveChangesAsync(default);
        });

        var page = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IQueryHandler<PunchLocationDto, PunchLocationFilter>>().HandleAsync(
            new PageRequest<PunchLocationFilter>(
                0, 10, null, employee.EmployeeCode, new PunchLocationFilter(employee.Id, DateFrom: new DateOnly(2000, 1, 1), DateTo: new DateOnly(2000, 1, 1))),
            default)));

        Assert.Equal(["No location", "Outside"], page.Items.Select(row => row.Verdict));
        Assert.Equal(string.Empty, page.Items[0].BranchName);
        Assert.Equal(org.Branch.Name, page.Items[1].BranchName);
        Assert.Equal(13, page.Items[1].AccuracyMeters);
        Assert.Equal(340, page.Items[1].DistanceMeters);

        var removed = await InScopeAsync(sp => sp.GetRequiredService<IPunchLocationRetention>().RemoveAsync(at.AddSeconds(30), default));
        Assert.Equal(1, removed);
        Assert.Equal(1, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM att.PunchLocation WHERE EmployeeId = @id", ("@id", employee.Id)));
    }
}
