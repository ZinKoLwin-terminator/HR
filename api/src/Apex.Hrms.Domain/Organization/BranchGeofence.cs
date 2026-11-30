using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Organization;

/// <summary>What the location of a check-in does at a branch.</summary>
public enum GeofenceMode
{
    /// <summary>The location is neither checked nor kept.</summary>
    Off,

    /// <summary>The location is checked and logged, and never refuses a punch.</summary>
    Monitor,

    /// <summary>A check-in outside every allowed site is refused. A check-out never is.</summary>
    Enforce,
}

public static class GeofenceModeText
{
    public static readonly TextMap<GeofenceMode> Map = new(new Dictionary<GeofenceMode, string>
    {
        [GeofenceMode.Off] = "Off",
        [GeofenceMode.Monitor] = "Monitor",
        [GeofenceMode.Enforce] = "Enforce",
    });

    public static string ToText(GeofenceMode value) => Map.ToText(value);

    public static GeofenceMode Parse(string? text) => Map.Parse(text);

    public static bool TryParse(string? text, out GeofenceMode value) => Map.TryParse(text, out value);
}

/// <summary>Where a branch is and how far from it a check-in is accepted.</summary>
public sealed record BranchGeofence(GeofenceMode Mode, decimal? Latitude, decimal? Longitude, int RadiusMeters)
{
    public const int DefaultRadiusMeters = 150;

    public const int MinRadiusMeters = 30;

    public const int MaxRadiusMeters = 5000;

    /// <summary>Six decimals, about 0.1 m: what the table keeps.</summary>
    public BranchGeofence Normalized() => this with
    {
        Latitude = Latitude is { } latitude ? Math.Round(latitude, 6) : null,
        Longitude = Longitude is { } longitude ? Math.Round(longitude, 6) : null,
    };

    internal void Check(Violations violations)
    {
        violations
            .AddIf(Latitude is < -90 or > 90, "latitude", "Latitude must be between -90 and 90.")
            .AddIf(Longitude is < -180 or > 180, "longitude", "Longitude must be between -180 and 180.")
            .AddIf(
                RadiusMeters is < MinRadiusMeters or > MaxRadiusMeters,
                "geofenceRadiusMeters",
                $"Radius must be between {MinRadiusMeters} and {MaxRadiusMeters} metres.")
            .AddIf(Latitude is null && (Longitude is not null || Mode != GeofenceMode.Off), "latitude", "Latitude is required.")
            .AddIf(Longitude is null && (Latitude is not null || Mode != GeofenceMode.Off), "longitude", "Longitude is required.");
    }
}
