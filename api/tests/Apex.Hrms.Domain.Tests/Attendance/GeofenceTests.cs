using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Domain.Tests.Attendance;

public sealed class GeofenceTests
{
    private static readonly DateOnly Today = new(2026, 11, 9);

    private static BranchDetails Details(BranchGeofence? geofence) => new(
        1, "YGN-LH", "Yangon Logistics Hub", BranchType.Warehouse, null, null, null, "Yangon", "Myanmar", null, new DateOnly(2020, 1, 1), geofence);

    [Fact]
    public void Distance_is_in_metres()
    {
        Assert.Equal(0, GeoDistance.Meters(16.9, 96.1, 16.9, 96.1), 6);

        // One degree of latitude is about 111.2 km everywhere.
        Assert.InRange(GeoDistance.Meters(16, 96, 17, 96), 111_100, 111_300);

        // Near Yangon a degree of longitude is shorter (the cosine of the latitude).
        Assert.InRange(GeoDistance.Meters(16.9, 96, 16.9, 97), 106_300, 106_500);
    }

    [Fact]
    public void A_new_branch_does_not_check_locations()
    {
        var branch = Branch.Create(Details(null), RecordStatus.Active, Today).Value;

        Assert.Equal(GeofenceMode.Off, branch.GeofenceMode);
        Assert.Equal(BranchGeofence.DefaultRadiusMeters, branch.GeofenceRadiusMeters);
        Assert.Null(branch.Latitude);
    }

    [Fact]
    public void An_update_without_a_geofence_keeps_the_stored_one()
    {
        var branch = Branch.Create(Details(new BranchGeofence(GeofenceMode.Enforce, 16.91m, 96.08m, 200)), RecordStatus.Active, Today).Value;

        Assert.True(branch.Update(Details(null), Today).IsSuccess);

        Assert.Equal(GeofenceMode.Enforce, branch.GeofenceMode);
        Assert.Equal(16.91m, branch.Latitude);
        Assert.Equal(96.08m, branch.Longitude);
        Assert.Equal(200, branch.GeofenceRadiusMeters);
    }

    [Theory]
    [InlineData(GeofenceMode.Enforce, null, null, 150, "latitude")]
    [InlineData(GeofenceMode.Monitor, 16.9, null, 150, "longitude")]
    [InlineData(GeofenceMode.Off, 16.9, null, 150, "longitude")]
    [InlineData(GeofenceMode.Off, null, 96.1, 150, "latitude")]
    [InlineData(GeofenceMode.Off, 91.0, 96.1, 150, "latitude")]
    [InlineData(GeofenceMode.Off, 16.9, -181.0, 150, "longitude")]
    [InlineData(GeofenceMode.Off, 16.9, 96.1, 29, "geofenceRadiusMeters")]
    [InlineData(GeofenceMode.Off, 16.9, 96.1, 5001, "geofenceRadiusMeters")]
    public void Wrong_settings_are_refused(GeofenceMode mode, double? latitude, double? longitude, int radius, string field)
    {
        var result = Branch.Create(Details(new BranchGeofence(mode, (decimal?)latitude, (decimal?)longitude, radius)), RecordStatus.Active, Today);

        Assert.True(result.IsFailure);
        Assert.Contains(field, result.Error.FieldErrors!.Keys);
    }

    [Fact]
    public void A_location_may_be_kept_while_the_check_is_off() =>
        Assert.True(Branch.Create(Details(new BranchGeofence(GeofenceMode.Off, 16.9m, 96.1m, 150)), RecordStatus.Active, Today).IsSuccess);
}
