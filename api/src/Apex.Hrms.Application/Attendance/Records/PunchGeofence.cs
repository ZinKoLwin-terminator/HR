using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Attendance.Records;

/// <summary>The log row of a checked punch, and why the punch is refused (null when it is accepted).</summary>
internal sealed record PunchLocationCheck(PunchLocation Entry, AppError? Refusal);

/// <summary>
/// The location rule of punches. The branch of the employee decides whether it applies (<see cref="GeofenceMode"/>); the
/// position may then be at any active site of the employee's company that has the check on, or at the employee's own branch.
/// <list type="bullet">
/// <item>Off: nothing is checked and no position is kept.</item>
/// <item>Monitor: the result is logged; the punch is always accepted.</item>
/// <item>Enforce: a check-in needs the mobile app (a browser cannot report a faked position) and a precise, genuine position
/// inside a site. A check-out is logged and always accepted, so a day is never left open.</item>
/// </list>
/// </summary>
internal sealed class PunchGeofence(IRepository<Branch> branches, IClock clock)
{
    /// <summary>A position less certain than this cannot be judged.</summary>
    public const int MaxAccuracyMeters = 100;

    /// <summary>The sites a check-in is accepted at; none where the check is off.</summary>
    public async Task<(GeofenceMode Mode, IReadOnlyList<Branch> Sites)> RulesForAsync(Employee employee, CancellationToken cancellationToken)
    {
        var own = await branches.FindAsync(employee.BranchId, cancellationToken);
        return own is null || own.GeofenceMode == GeofenceMode.Off
            ? (GeofenceMode.Off, [])
            : (own.GeofenceMode, await SitesAsync(own, cancellationToken));
    }

    /// <summary>Checks the position, or returns null where the check is off.</summary>
    public async Task<PunchLocationCheck?> CheckAsync(
        Employee employee,
        PunchKind kind,
        PunchChannel channel,
        PunchCoordinates? position,
        CancellationToken cancellationToken)
    {
        var own = await branches.FindAsync(employee.BranchId, cancellationToken);
        if (own is null || own.GeofenceMode == GeofenceMode.Off)
        {
            return null;
        }

        var enforced = own.GeofenceMode == GeofenceMode.Enforce && kind == PunchKind.CheckIn;
        var site = position is null ? null : Closest(position, await SitesAsync(own, cancellationToken));
        var verdict = Judge(position, site, webRefused: enforced && channel == PunchChannel.Web);
        var refusal = enforced ? Refusal(verdict, site) : null;
        var entry = PunchLocation.Record(
            employee.Id,
            kind,
            channel,
            clock.UtcNow.UtcDateTime,
            position,
            site?.Branch.Id,
            site?.Meters,
            verdict,
            refusal is null);
        return new PunchLocationCheck(entry, refusal);
    }

    private static PunchLocationVerdict Judge(PunchCoordinates? position, Site? site, bool webRefused)
    {
        if (webRefused)
        {
            return PunchLocationVerdict.WebNotAllowed;
        }

        if (position is null || site is null)
        {
            return PunchLocationVerdict.NoLocation;
        }

        if (position.IsMocked)
        {
            return PunchLocationVerdict.MockLocation;
        }

        if (position.AccuracyMeters is null or <= 0 or > MaxAccuracyMeters)
        {
            return PunchLocationVerdict.LowAccuracy;
        }

        return site.IsInside ? PunchLocationVerdict.Inside : PunchLocationVerdict.Outside;
    }

    private static AppError? Refusal(PunchLocationVerdict verdict, Site? site) => verdict switch
    {
        PunchLocationVerdict.Inside => null,
        PunchLocationVerdict.WebNotAllowed => AppError.Validation("Check-in at your branch needs the mobile app."),
        PunchLocationVerdict.MockLocation => AppError.Validation("A simulated location cannot be used to check in. Turn it off and try again."),
        PunchLocationVerdict.LowAccuracy => AppError.Validation("Your location is not precise enough. Move to an open area and try again."),
        PunchLocationVerdict.Outside => AppError.Validation(
            $"You are about {Math.Round(site!.Meters)} m from {site.Branch.Name}. Check-in is allowed within {site.Branch.GeofenceRadiusMeters} m."),
        _ => AppError.Validation("Your location is needed to check in. Allow location access and try again."),
    };

    private async Task<IReadOnlyList<Branch>> SitesAsync(Branch own, CancellationToken cancellationToken)
    {
        var companyId = own.CompanyId;
        var ownId = own.Id;
        return await branches.ListAsync(
            branch => branch.Id == ownId
                || (branch.CompanyId == companyId && branch.Status == RecordStatus.Active && branch.GeofenceMode != GeofenceMode.Off),
            cancellationToken);
    }

    /// <summary>The closest site the position is inside of, otherwise the closest one.</summary>
    private static Site? Closest(PunchCoordinates position, IReadOnlyList<Branch> sites) => sites
        .Where(branch => branch.Latitude is not null && branch.Longitude is not null)
        .Select(branch => new Site(
            branch,
            GeoDistance.Meters(position.Latitude, position.Longitude, (double)branch.Latitude!.Value, (double)branch.Longitude!.Value)))
        .OrderByDescending(site => site.IsInside)
        .ThenBy(site => site.Meters)
        .FirstOrDefault();

    private sealed record Site(Branch Branch, double Meters)
    {
        public bool IsInside => Meters <= Branch.GeofenceRadiusMeters;
    }
}
