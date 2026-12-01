using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>
/// Decides whether the caller's role holds a <c>module:Action</c> grant, read live from the account (the same grants the web API
/// checks). The mobile endpoints ask for the grant the web API asks for: attendance:Create to punch, leave:Create to apply and
/// cancel, grievance:View / grievance:Create for grievances, kpi:View / kpi:Create for scorecards. The reads of one's own records need no grant, like /api/me.
/// </summary>
public interface IMobilePermissionGate
{
    Task<bool> HasAsync(string moduleKey, string action, CancellationToken cancellationToken);
}

/// <summary>Reads the grants once per request.</summary>
internal sealed class MobilePermissionGate(ICurrentUser user, IAccountDirectory accounts) : IMobilePermissionGate
{
    private HashSet<string>? held;

    public async Task<bool> HasAsync(string moduleKey, string action, CancellationToken cancellationToken)
    {
        if (held is null)
        {
            var account = user.UserId is { } id ? await accounts.FindByIdAsync(id, includePermissions: true, cancellationToken) : null;
            held = account is { CanSignIn: true } ? account.Permissions.ToHashSet(StringComparer.Ordinal) : [];
        }

        return held.Contains($"{moduleKey}:{action}");
    }
}

/// <summary>
/// The signed-in caller's own employee. The mobile use cases never take an employee id from the request: they act for this one
/// only, whatever the caller's role may see on the web. The shared HRMS scopes (SelfService) agree, because the mobile host never
/// fills the caller's grants and so every caller is in the "own records" tier.
/// </summary>
internal sealed class MobileSelf(ICurrentUser user)
{
    public const string NoEmployeeMessage = "Your account is not linked to an employee record.";

    public int? UserId => user.UserId;

    /// <summary>The caller's employee id, or a failure when the account has none (the mobile app needs one to sign in).</summary>
    public Result<int> EmployeeId() =>
        user is { IsAuthenticated: true, EmployeeId: { } id }
            ? Result.Success(id)
            : Result.Failure<int>(AppError.Unauthorized(NoEmployeeMessage));

    public string DisplayName => user.DisplayName;
}

internal static class MobileIds
{
    /// <summary>Parses a text id of the app into the HRMS's int key; false for anything else (treated as not found).</summary>
    public static bool TryParse(string? text, out int id) =>
        int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out id) && id > 0;

    public static string Text(int id) => id.ToString(CultureInfo.InvariantCulture);

    public static string Text(long id) => id.ToString(CultureInfo.InvariantCulture);

    public static AppError NotFound(string label) => AppError.NotFound($"The {label} was not found.");
}

internal static class MobileTime
{
    /// <summary>The UTC instant of <paramref name="time"/> on <paramref name="date"/> in the business time zone.</summary>
    public static DateTime At(IClock clock, DateOnly date, TimeOnly time) =>
        DateTime.SpecifyKind(clock.StartOfDayUtc(date).Add(time.ToTimeSpan()), DateTimeKind.Utc);

    public static DateTime? At(IClock clock, DateOnly date, TimeOnly? time) => time is { } value ? At(clock, date, value) : null;

    /// <summary>A stored UTC time (EF returns it with an unspecified kind) as a UTC instant.</summary>
    public static DateTime Utc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);

    public static DateTime? Utc(DateTime? value) => value is { } stored ? Utc(stored) : null;
}

internal static class MobileErrors
{
    public static AppError Validation(string field, string message) => AppError.Validation(message, field, message);
}
