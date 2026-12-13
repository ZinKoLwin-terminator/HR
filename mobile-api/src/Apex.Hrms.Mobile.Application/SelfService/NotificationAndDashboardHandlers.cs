using System.Text.RegularExpressions;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Mobile.Application.Abstractions;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>
/// The caller's notifications through the HRMS notification rules: their own and the broadcasts, newest first. The web stores an
/// icon and a web route; the app wants a type and an <c>hrapp://</c> link, worked out here.
/// </summary>
internal static partial class MobileNotifications
{
    public static MobileNotificationDto ToDto(NotificationDto notification) => new(
        MobileIds.Text(notification.Id),
        notification.Title,
        notification.Message,
        TypeOf(notification),
        notification.Read,
        notification.Timestamp.UtcDateTime,
        null,
        DeepLinkOf(notification.Link),
        null);

    /// <summary>
    /// The app's type, worked out from the notification (the HRMS keeps no type of its own): a leave decision by its wording, the
    /// employee's attendance or payslip by its route or icon, an announcement by its icon; anything else (an HR task, a grievance
    /// update) is General.
    /// </summary>
    public static string TypeOf(NotificationDto notification)
    {
        var icon = notification.Icon ?? string.Empty;
        var link = notification.Link ?? string.Empty;
        var title = notification.Title ?? string.Empty;
        var aboutLeave = icon.StartsWith("event", StringComparison.OrdinalIgnoreCase) || link.StartsWith("/leave", StringComparison.OrdinalIgnoreCase);
        if (aboutLeave && title.Contains("rejected", StringComparison.OrdinalIgnoreCase))
        {
            return "LeaveRejection";
        }

        if (aboutLeave && title.Contains("approved", StringComparison.OrdinalIgnoreCase))
        {
            return "LeaveApproval";
        }

        if (link.Contains("payslip", StringComparison.OrdinalIgnoreCase))
        {
            return "Payslip";
        }

        if (link.StartsWith("/attendance", StringComparison.OrdinalIgnoreCase) || icon is "schedule" or "fingerprint")
        {
            return "Attendance";
        }

        return icon is "campaign" or "announcement" ? "Announcement" : "General";
    }

    /// <summary>
    /// The web route as a link the app can open: the employee's own grievance (<c>/grievances/my/{id}</c>), an announcement, leave request, attendance
    /// record or payslip. Anything else (a case-team route, a web-only screen) has no link in the app.
    /// </summary>
    public static string? DeepLinkOf(string? link)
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

internal sealed class GetNotificationsHandler(MobileSelf self, INotificationQueryHandler notifications) : IUseCase<GetNotificationsQuery, MobilePage<MobileNotificationDto>>
{
    public async Task<Result<MobilePage<MobileNotificationDto>>> HandleAsync(GetNotificationsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobilePage<MobileNotificationDto>>(own.Error);
        }

        var page = request.Page;
        var result = await notifications.HandleAsync(
            new PageRequest<NotificationFilter>(page.PageNumber - 1, page.PageSize, null, null, new NotificationFilter(request.OnlyUnread)),
            cancellationToken);
        if (result.IsFailure)
        {
            return Result.Failure<MobilePage<MobileNotificationDto>>(result.Error);
        }

        // The store answers the page asked for; a page past the end is empty.
        var items = result.Value.PageIndex == page.PageNumber - 1 ? result.Value.Items : [];
        return Result.Success(MobilePage.Of([.. items.Select(MobileNotifications.ToDto)], page.PageNumber, page.PageSize, result.Value.Total));
    }
}

internal sealed class GetUnreadNotificationCountHandler(MobileSelf self, INotificationQueryHandler notifications) : IUseCase<GetUnreadNotificationCountQuery, UnreadCountDto>
{
    public async Task<Result<UnreadCountDto>> HandleAsync(GetUnreadNotificationCountQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<UnreadCountDto>(own.Error);
        }

        var page = await notifications.HandleAsync(new PageRequest<NotificationFilter>(0, 1, null, null, new NotificationFilter(true)), cancellationToken);
        return page.IsFailure ? Result.Failure<UnreadCountDto>(page.Error) : Result.Success(new UnreadCountDto(page.Value.Total));
    }
}

/// <summary>Marks one notification read (idempotent). Reading a broadcast marks the shared row: the table has one read flag per row.</summary>
internal sealed class MarkNotificationReadHandler(MobileSelf self, IMarkNotificationReadHandler markRead) : IUseCase<MarkNotificationReadCommand, Done>
{
    public async Task<Result<Done>> HandleAsync(MarkNotificationReadCommand request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<Done>(own.Error);
        }

        if (!long.TryParse(request.Id, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var id))
        {
            return Result.Failure<Done>(MobileIds.NotFound("notification"));
        }

        var marked = await markRead.HandleAsync(id, cancellationToken);
        return marked.IsFailure ? Result.Failure<Done>(marked.Error) : Result.Success(Done.Value);
    }
}

internal sealed class MarkAllNotificationsReadHandler(MobileSelf self, IMarkAllNotificationsReadHandler markAll) : IUseCase<MarkAllNotificationsReadCommand, Done>
{
    public async Task<Result<Done>> HandleAsync(MarkAllNotificationsReadCommand request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<Done>(own.Error);
        }

        var marked = await markAll.HandleAsync(cancellationToken);
        return marked.IsFailure ? Result.Failure<Done>(marked.Error) : Result.Success(Done.Value);
    }
}

/// <summary>
/// The home screen in one call (§3): the work identity, today's attendance, this year's leave balances, the five newest
/// notifications and the unread count. Each part comes from the same use case as its own endpoint.
/// </summary>
internal sealed class GetDashboardSummaryHandler(
    MobileSelf self,
    IMobileEmployeeDirectory directory,
    MobileAttendanceReader attendance,
    IUseCase<GetLeaveBalancesQuery, IReadOnlyList<MobileLeaveBalanceDto>> balances,
    IUseCase<GetNotificationsQuery, MobilePage<MobileNotificationDto>> notifications,
    IUseCase<GetUnreadNotificationCountQuery, UnreadCountDto> unread) : IUseCase<GetDashboardSummaryQuery, MobileDashboardDto>
{
    public const int RecentNotifications = 5;

    public async Task<Result<MobileDashboardDto>> HandleAsync(GetDashboardSummaryQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileDashboardDto>(own.Error);
        }

        if (await directory.FindProfileAsync(own.Value, cancellationToken) is not { } profile)
        {
            return Result.Failure<MobileDashboardDto>(MobileIds.NotFound("employee record"));
        }

        // One DbContext per request: the parts run one after the other.
        var today = await attendance.TodayAsync(own.Value, cancellationToken);
        var leave = await balances.HandleAsync(new GetLeaveBalancesQuery(null), cancellationToken);
        var recent = await notifications.HandleAsync(new GetNotificationsQuery(new MobilePageRequest(1, RecentNotifications), false), cancellationToken);
        var count = await unread.HandleAsync(new GetUnreadNotificationCountQuery(), cancellationToken);

        return Result.Success(new MobileDashboardDto(
            new MobileEmployeeHeadlineDto(profile.EmployeeCode, profile.FullName, profile.Department, profile.Designation, MobilePhotoUrl.ForSelf(own.Value, profile.PhotoUrl)),
            today,
            leave.IsSuccess ? leave.Value : [],
            recent.IsSuccess ? recent.Value.Items : [],
            count.IsSuccess ? count.Value.Count : 0));
    }
}
