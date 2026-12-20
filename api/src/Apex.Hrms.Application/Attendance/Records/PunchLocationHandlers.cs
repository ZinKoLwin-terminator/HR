using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Attendance.Records;

/// <summary>
/// What the caller's own punches need. <c>Mode</c> is "Off" (do not read the position), "Monitor" (send it when available) or
/// "Enforce" (a check-in needs it). <c>Sites</c> are the places a check-in is accepted at, by name only: where they are stays on
/// the server, which decides.
/// </summary>
public sealed record PunchLocationPolicyDto(
    string Mode,
    bool WebCheckInAllowed,
    int MaxAccuracyMeters,
    IReadOnlyList<PunchSiteDto> Sites,
    IReadOnlyList<PunchPlaceDto>? Places = null);

public sealed record PunchSiteDto(string Name, int RadiusMeters);

/// <summary>
/// A place the employee may choose for a check-in today: the own branch first, then the branches a check-in permission names,
/// then "Any place" (<c>AnyPlace</c> true, no branch). Empty when there is nothing to choose between (only the own branch).
/// </summary>
public sealed record PunchPlaceDto(int? BranchId, string Name, bool AnyPlace);

/// <summary><c>GET /api/attendance/punch-location-policy</c>: so a client asks for the position only where it is used.</summary>
public interface IPunchLocationPolicyHandler
{
    Task<Result<PunchLocationPolicyDto>> HandleAsync(CancellationToken cancellationToken);
}

internal sealed class PunchLocationPolicyHandler(
    IRepository<Employee> employees,
    PunchGeofence geofence,
    ICurrentUser user) : IPunchLocationPolicyHandler
{
    public async Task<Result<PunchLocationPolicyDto>> HandleAsync(CancellationToken cancellationToken)
    {
        // An account with no linked employee punches for others, where the position of the caller says nothing.
        var employee = user.EmployeeId is { } id ? await employees.FindAsync(id, cancellationToken) : null;
        var (mode, sites) = employee is not null
            ? await geofence.RulesForAsync(employee, cancellationToken)
            : (GeofenceMode.Off, []);
        var places = employee is not null ? await geofence.PlacesAsync(employee, cancellationToken) : [];
        return Result.Success(new PunchLocationPolicyDto(
            GeofenceModeText.ToText(mode),
            mode != GeofenceMode.Enforce,
            PunchGeofence.MaxAccuracyMeters,
            [.. sites.OrderBy(site => site.Name, StringComparer.Ordinal).Select(site => new PunchSiteDto(site.Name, site.GeofenceRadiusMeters))],
            places));
    }
}

/// <summary>One location check. <c>BranchName</c> is the closest site (empty without a position).</summary>
public sealed record PunchLocationDto(
    int Id,
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    string Kind,
    string Channel,
    DateTime AttemptedAtUtc,
    decimal? Latitude,
    decimal? Longitude,
    int? AccuracyMeters,
    string BranchName,
    int? DistanceMeters,
    string Verdict,
    bool Accepted) : IIdentified;

/// <summary><c>verdict</c> is a verdict text ("Outside"); the dates are business dates and inclusive.</summary>
public sealed record PunchLocationFilter(
    int? EmployeeId = null,
    string? Verdict = null,
    bool? Accepted = null,
    DateOnly? DateFrom = null,
    DateOnly? DateTo = null);

/// <summary>
/// The location log, newest first. Where people were is for HR staff only (the "All" attendance tier): managers do not see it.
/// <c>search</c> matches the employee name or code.
/// </summary>
internal sealed class PunchLocationQueryHandler(IReadModel read, SelfService self, IClock clock) : IQueryHandler<PunchLocationDto, PunchLocationFilter>
{
    public async Task<Result<PagedResult<PunchLocationDto>>> HandleAsync(
        PageRequest<PunchLocationFilter> request,
        CancellationToken cancellationToken)
    {
        if (self.TierOf("attendance") != AccessTier.All)
        {
            return Result.Failure<PagedResult<PunchLocationDto>>(AppError.Forbidden("Only HR staff can see punch locations."));
        }

        var search = request.Search?.Trim() ?? string.Empty;
        if (search.Length > Paging.MaxSearchLength)
        {
            var message = $"Search must be at most {Paging.MaxSearchLength} characters.";
            return Result.Failure<PagedResult<PunchLocationDto>>(AppError.Validation(message, "search", message));
        }

        var filtered = Filtered(request.Filters ?? new PunchLocationFilter());
        if (filtered.IsFailure)
        {
            return Result.Failure<PagedResult<PunchLocationDto>>(filtered.Error);
        }

        var people = read.Query<Employee>();
        if (search.Length > 0)
        {
            people = people.Where(Predicates.ContainsAny<Employee>(search, e => e.FirstName, e => e.LastName, e => e.EmployeeCode));
        }

        var rows =
            from location in filtered.Value
            join employee in people on location.EmployeeId equals employee.Id
            join branch in read.Query<Branch>() on location.BranchId equals (int?)branch.Id into sites
            from site in sites.DefaultIfEmpty()
            orderby location.AttemptedAtUtc descending, location.Id descending
            select new
            {
                Location = location,
                employee.EmployeeCode,
                employee.FirstName,
                employee.LastName,
                BranchName = site == null ? string.Empty : site.Name,
            };

        var pageSize = Paging.ClampPageSize(request.PageSize);
        var total = await read.CountAsync(rows, cancellationToken);
        var pageIndex = Paging.ClampPageIndex(request.PageIndex, total, pageSize);
        var page = await read.ToListAsync(rows.Skip(pageIndex * pageSize).Take(pageSize), cancellationToken);
        return Result.Success(new PagedResult<PunchLocationDto>(
            [.. page.Select(row => new PunchLocationDto(
                row.Location.Id,
                row.Location.EmployeeId,
                row.EmployeeCode,
                $"{row.FirstName} {row.LastName}",
                PunchKindText.ToText(row.Location.Kind),
                PunchChannelText.Map.ToText(row.Location.Channel),
                DateTime.SpecifyKind(row.Location.AttemptedAtUtc, DateTimeKind.Utc),
                row.Location.Latitude,
                row.Location.Longitude,
                row.Location.AccuracyMeters,
                row.BranchName,
                row.Location.DistanceMeters,
                PunchLocationVerdictText.Map.ToText(row.Location.Verdict),
                row.Location.Accepted))],
            total,
            pageIndex,
            pageSize));
    }

    private Result<IQueryable<PunchLocation>> Filtered(PunchLocationFilter filter)
    {
        var rows = read.Query<PunchLocation>();
        if (filter.EmployeeId is { } employeeId)
        {
            rows = rows.Where(row => row.EmployeeId == employeeId);
        }

        if (!string.IsNullOrWhiteSpace(filter.Verdict))
        {
            if (!PunchLocationVerdictText.Map.TryParse(filter.Verdict, out var verdict))
            {
                return Result.Failure<IQueryable<PunchLocation>>(AppError.Validation(
                    $"Verdict must be {PunchLocationVerdictText.Map.OneOf}.",
                    "verdict",
                    $"Verdict must be {PunchLocationVerdictText.Map.OneOf}."));
            }

            rows = rows.Where(row => row.Verdict == verdict);
        }

        if (filter.Accepted is { } accepted)
        {
            rows = rows.Where(row => row.Accepted == accepted);
        }

        if (filter.DateFrom is { } from)
        {
            var start = clock.StartOfDayUtc(from);
            rows = rows.Where(row => row.AttemptedAtUtc >= start);
        }

        if (filter.DateTo is { } to && to < DateOnly.MaxValue)
        {
            var end = clock.StartOfDayUtc(to.AddDays(1));
            rows = rows.Where(row => row.AttemptedAtUtc < end);
        }

        return Result.Success(rows);
    }
}

/// <summary>Removes location checks older than the retention period.</summary>
public interface IPunchLocationRetention
{
    /// <summary>Removes at most one batch of the rows before <paramref name="beforeUtc"/> and returns how many went.</summary>
    Task<int> RemoveAsync(DateTime beforeUtc, CancellationToken cancellationToken);
}

internal sealed class PunchLocationRetention(
    IRepository<PunchLocation> locations,
    IReadModel read,
    IUnitOfWork unitOfWork) : IPunchLocationRetention
{
    private const int BatchSize = 500;

    public async Task<int> RemoveAsync(DateTime beforeUtc, CancellationToken cancellationToken)
    {
        var ids = await read.ToListAsync(
            read.Query<PunchLocation>()
                .Where(row => row.AttemptedAtUtc < beforeUtc)
                .OrderBy(row => row.AttemptedAtUtc)
                .Select(row => row.Id)
                .Take(BatchSize),
            cancellationToken);
        if (ids.Count == 0)
        {
            return 0;
        }

        var rows = await locations.ListForChangeAsync(row => ids.Contains(row.Id), cancellationToken);
        foreach (var row in rows)
        {
            locations.Remove(row);
        }

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? 0 : rows.Count;
    }
}
