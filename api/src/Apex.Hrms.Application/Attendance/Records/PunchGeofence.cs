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
/// <item>An employee who may check in from any place, always (<see cref="Employee.AllowAnyLocation"/>) or for a period (a permission without a
/// branch), is treated as Monitor where the branch says Enforce. A permission with a branch adds that branch to the sites for its period.</item>
/// <item>Off: nothing is checked and no position is kept.</item>
/// <item>Monitor: the result is logged; the punch is always accepted.</item>
/// <item>Enforce: a check-in needs the mobile app (a browser cannot report a faked position) and a precise, genuine position
/// inside a site. A check-out is logged and always accepted, so a day is never left open.</item>
/// </list>
/// </summary>
internal sealed class PunchGeofence(IRepository<Branch> branches, IRepository<EmployeeCheckInAllowance> permissions, IClock clock)
{
    /// <summary>A position less certain than this cannot be judged.</summary>
    public const int MaxAccuracyMeters = 100;

    /// <summary>What the app shows for "anywhere" (the choice of a check-in that is not bound to a branch).</summary>
    public const string AnyPlaceName = "Any place";

    private static readonly AppError PlaceNotAllowed = AppError.Validation("You are not allowed to check in at that place today. Choose another place.");

    /// <summary>The sites a check-in is accepted at; none where the check is off.</summary>
    public async Task<(GeofenceMode Mode, IReadOnlyList<Branch> Sites)> RulesForAsync(Employee employee, CancellationToken cancellationToken)
    {
        var own = await branches.FindAsync(employee.BranchId, cancellationToken);
        if (own is null || own.GeofenceMode == GeofenceMode.Off)
        {
            return (GeofenceMode.Off, []);
        }

        var today = await TodaysPermissionsAsync(employee, cancellationToken);
        return (EffectiveMode(employee, own, today), await SitesAsync(own, today, cancellationToken));
    }

    /// <summary>
    /// The mode that applies to the employee today. An employee who may check in from any place (always, with
    /// <see cref="Employee.AllowAnyLocation"/>, or for a period, with an <see cref="EmployeeCheckInAllowance"/> that has no branch)
    /// is never held to the sites: Enforce becomes Monitor, so the position is still asked for and logged but never refuses.
    /// </summary>
    private static GeofenceMode EffectiveMode(Employee employee, Branch own, IReadOnlyList<EmployeeCheckInAllowance> today)
    {
        return IsAnywhere(employee, today) && own.GeofenceMode == GeofenceMode.Enforce ? GeofenceMode.Monitor : own.GeofenceMode;
    }

    /// <summary>True when the employee may check in from any place today: always, or by a permission without a branch.</summary>
    private static bool IsAnywhere(Employee employee, IReadOnlyList<EmployeeCheckInAllowance> today) =>
        employee.AllowAnyLocation || today.Any(permission => permission.BranchId is null);

    /// <summary>The branches today's permissions name (other than the own one) that are active and have a location.</summary>
    private async Task<IReadOnlyList<Branch>> NamedBranchesAsync(Branch own, IReadOnlyList<EmployeeCheckInAllowance> today, CancellationToken cancellationToken)
    {
        var ids = today.Where(permission => permission.BranchId is not null).Select(permission => permission.BranchId!.Value).Distinct().ToList();
        if (ids.Count == 0)
        {
            return [];
        }

        var ownId = own.Id;
        var found = await branches.ListAsync(branch => ids.Contains(branch.Id) && branch.Id != ownId && branch.Status == RecordStatus.Active, cancellationToken);
        return [.. found.Where(branch => branch.Latitude is not null && branch.Longitude is not null)];
    }

    /// <summary>The employee's permissions whose period includes today.</summary>
    private async Task<IReadOnlyList<EmployeeCheckInAllowance>> TodaysPermissionsAsync(Employee employee, CancellationToken cancellationToken)
    {
        var day = clock.Today;
        var employeeId = employee.Id;
        return await permissions.ListAsync(
            permission => permission.EmployeeId == employeeId && permission.DateFrom <= day && permission.DateTo >= day,
            cancellationToken);
    }

    /// <summary>
    /// The places the employee may choose for a check-in today, for the app to ask first: the own branch, the branches named by
    /// today's permissions (active, with a location) and "Any place" where the employee may check in from anywhere. Empty where
    /// the check is off or where there is nothing to choose between.
    /// </summary>
    public async Task<IReadOnlyList<PunchPlaceDto>> PlacesAsync(Employee employee, CancellationToken cancellationToken)
    {
        var own = await branches.FindAsync(employee.BranchId, cancellationToken);
        if (own is null || own.GeofenceMode == GeofenceMode.Off)
        {
            return [];
        }

        var today = await TodaysPermissionsAsync(employee, cancellationToken);
        var named = await NamedBranchesAsync(own, today, cancellationToken);
        var anywhere = IsAnywhere(employee, today);
        if (named.Count == 0 && !anywhere)
        {
            return [];
        }

        return
        [
            new PunchPlaceDto(own.Id, own.Name, false),
            .. named.OrderBy(branch => branch.Name, StringComparer.Ordinal).Select(branch => new PunchPlaceDto(branch.Id, branch.Name, false)),
            .. anywhere ? [new PunchPlaceDto(null, AnyPlaceName, true)] : Array.Empty<PunchPlaceDto>(),
        ];
    }

    /// <summary>
    /// Checks the position, or returns null where the check is off. A check-in may name the <paramref name="place"/> it is made at:
    /// a branch (the own one, or one today's permissions name) is then the only site the position is judged against, and the
    /// branch rule holds there even for an employee who may check in from anywhere; "any place" needs that permission and is
    /// logged, never refused for the position. A place the employee may not use today refuses the check-in.
    /// </summary>
    public async Task<PunchLocationCheck?> CheckAsync(
        Employee employee,
        PunchKind kind,
        PunchChannel channel,
        PunchCoordinates? position,
        PunchPlace? place,
        CancellationToken cancellationToken)
    {
        var own = await branches.FindAsync(employee.BranchId, cancellationToken);
        if (own is null || own.GeofenceMode == GeofenceMode.Off)
        {
            return null;
        }

        var today = await TodaysPermissionsAsync(employee, cancellationToken);
        var sites = await SitesAsync(own, today, cancellationToken);
        var judged = sites;
        var mode = EffectiveMode(employee, own, today);
        AppError? notAllowed = null;

        // A check-out never names a place: it is never refused.
        var chosen = kind == PunchKind.CheckIn ? place : null;
        if (chosen is { AnyPlace: true })
        {
            notAllowed = IsAnywhere(employee, today) ? null : PlaceNotAllowed;
        }
        else if (chosen is { BranchId: { } branchId })
        {
            var named = today.Any(permission => permission.BranchId == branchId);
            if (branchId != own.Id && !named)
            {
                notAllowed = PlaceNotAllowed;
            }
            else
            {
                // At a named branch the branch rule holds, wherever else the employee may check in.
                judged = [.. sites.Where(site => site.Id == branchId)];
                mode = own.GeofenceMode;
            }
        }

        var enforced = mode == GeofenceMode.Enforce && kind == PunchKind.CheckIn;
        var site = position is null ? null : Closest(position, judged);
        var verdict = Judge(position, site, webRefused: enforced && channel == PunchChannel.Web);
        var refusal = notAllowed ?? (enforced ? Refusal(verdict, site) : null);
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

    /// <summary>
    /// The own branch, the other active branches of the company that check locations, and the branches named by today's permissions
    /// (an active branch of any company; without a location it is no site, see <see cref="Closest"/>).
    /// </summary>
    private async Task<IReadOnlyList<Branch>> SitesAsync(Branch own, IReadOnlyList<EmployeeCheckInAllowance> today, CancellationToken cancellationToken)
    {
        var companyId = own.CompanyId;
        var ownId = own.Id;
        var named = today.Where(permission => permission.BranchId is not null).Select(permission => permission.BranchId!.Value).Distinct().ToList();
        return await branches.ListAsync(
            branch => branch.Id == ownId
                || (branch.CompanyId == companyId && branch.Status == RecordStatus.Active && branch.GeofenceMode != GeofenceMode.Off)
                || (branch.Status == RecordStatus.Active && named.Contains(branch.Id)),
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
