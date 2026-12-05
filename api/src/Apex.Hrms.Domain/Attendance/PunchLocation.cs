using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Attendance;

/// <summary>Which application a punch came from. The host decides it, never the request.</summary>
public enum PunchChannel
{
    Web,
    Mobile,
}

/// <summary>What the location check found.</summary>
public enum PunchLocationVerdict
{
    Inside,
    Outside,
    NoLocation,
    LowAccuracy,
    MockLocation,
    WebNotAllowed,
}

public static class PunchChannelText
{
    public static readonly TextMap<PunchChannel> Map = new(new Dictionary<PunchChannel, string>
    {
        [PunchChannel.Web] = "Web",
        [PunchChannel.Mobile] = "Mobile",
    });
}

public static class PunchLocationVerdictText
{
    public static readonly TextMap<PunchLocationVerdict> Map = new(new Dictionary<PunchLocationVerdict, string>
    {
        [PunchLocationVerdict.Inside] = "Inside",
        [PunchLocationVerdict.Outside] = "Outside",
        [PunchLocationVerdict.NoLocation] = "No location",
        [PunchLocationVerdict.LowAccuracy] = "Low accuracy",
        [PunchLocationVerdict.MockLocation] = "Mock location",
        [PunchLocationVerdict.WebNotAllowed] = "Web not allowed",
    });
}

/// <summary>A position a device reported. The accuracy is the radius of confidence in metres; null or 0 means unknown.</summary>
public sealed record PunchCoordinates(double Latitude, double Longitude, double? AccuracyMeters, bool IsMocked);

/// <summary>
/// The location check of one punch attempt, accepted or refused (att.PunchLocation). Personal data: written only where the
/// employee's branch has the check on, read by HR staff only and removed after the retention period.
/// </summary>
public sealed class PunchLocation : Entity
{
    private const int MaxAccuracy = 1_000_000;

    private PunchLocation()
    {
    }

    public int EmployeeId { get; private set; }

    public PunchKind Kind { get; private set; }

    public PunchChannel Channel { get; private set; }

    public DateTime AttemptedAtUtc { get; private set; }

    public decimal? Latitude { get; private set; }

    public decimal? Longitude { get; private set; }

    public int? AccuracyMeters { get; private set; }

    /// <summary>The closest site, when there was a position.</summary>
    public int? BranchId { get; private set; }

    public int? DistanceMeters { get; private set; }

    public PunchLocationVerdict Verdict { get; private set; }

    public bool Accepted { get; private set; }

    public static PunchLocation Record(
        int employeeId,
        PunchKind kind,
        PunchChannel channel,
        DateTime attemptedAtUtc,
        PunchCoordinates? position,
        int? branchId,
        double? distanceMeters,
        PunchLocationVerdict verdict,
        bool accepted) =>
        new()
        {
            EmployeeId = employeeId,
            Kind = kind,
            Channel = channel,
            AttemptedAtUtc = attemptedAtUtc,
            Latitude = position is null ? null : Math.Round((decimal)position.Latitude, 6),
            Longitude = position is null ? null : Math.Round((decimal)position.Longitude, 6),
            AccuracyMeters = position?.AccuracyMeters is { } accuracy ? (int)Math.Clamp(Math.Ceiling(accuracy), 0, MaxAccuracy) : null,
            BranchId = branchId,
            DistanceMeters = distanceMeters is { } distance ? (int)Math.Round(distance) : null,
            Verdict = verdict,
            Accepted = accepted,
        };
}
