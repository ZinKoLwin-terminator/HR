using System.Text.RegularExpressions;

namespace Apex.Hrms.Application.Notifications;

/// <summary>Turns the web route of a notification into a link the employee app can open.</summary>
public static partial class MobileDeepLinks
{
    /// <summary>
    /// The web route as a link the app can open: the employee's own grievance (<c>/grievances/my/{id}</c>), an announcement, leave request, attendance
    /// record or payslip. Anything else (a case-team route, a web-only screen) has no link in the app.
    /// </summary>
    public static string? Of(string? link)
    {
        if (string.IsNullOrWhiteSpace(link))
        {
            return null;
        }

        var match = KnownRoute().Match(link.Trim());
        if (!match.Success)
        {
            return null;
        }

        var area = match.Groups["area"].Value.ToUpperInvariant() switch
        {
            "GRIEVANCES/MY" => "grievance",
            "MY/ANNOUNCEMENTS" => "announcement",
            "LEAVE" or "LEAVE/APPLICATIONS" or "LEAVE/REQUESTS" => "leave",
            "ATTENDANCE" or "ATTENDANCE/RECORDS" => "attendance",
            "ME/PAYSLIPS" or "PAYSLIPS" => "payslip",
            _ => null,
        };
        return area is null ? null : $"hrapp://{area}/{match.Groups["id"].Value}";
    }

    [GeneratedRegex(@"^/(?<area>grievances/my|my/announcements|leave/applications|leave/requests|leave|attendance/records|attendance|me/payslips|payslips)/(?<id>\d+)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 200)]
    private static partial Regex KnownRoute();
}
