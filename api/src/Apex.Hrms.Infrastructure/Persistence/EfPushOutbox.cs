using System.Text.Json;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Domain.Notifications;
using Apex.Hrms.Infrastructure.Persistence.Configurations;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Apex.Hrms.Infrastructure.Persistence;

/// <summary>The push queue: app.Notification rows with no PushedAtUtc. The content is never logged.</summary>
internal sealed class EfPushOutbox(HrmsDbContext context, IClock clock) : IPushOutbox
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<PendingPush>> ClaimAsync(DateTimeOffset since, int limit, CancellationToken cancellationToken)
    {
        var sinceUtc = since.UtcDateTime;
        var nowUtc = clock.UtcNow.UtcDateTime;
        var waiting = await context.Set<Notification>().AsNoTracking()
            .Where(row => EF.Property<DateTime?>(row, NotificationConfiguration.PushedAtUtc) == null
                && row.CreatedAtUtc >= sinceUtc
                && row.RecipientUserId != null
                && !row.IsRead)
            .OrderBy(row => row.CreatedAtUtc).ThenBy(row => row.Id)
            .Take(limit)
            .Select(row => new PendingPush(row.Id, row.RecipientUserId!.Value, row.Title, row.Message, row.Link))
            .ToListAsync(cancellationToken);

        var claimed = new List<PendingPush>(waiting.Count);
        foreach (var push in waiting)
        {
            var taken = await context.Set<Notification>()
                .Where(row => row.Id == push.NotificationId && EF.Property<DateTime?>(row, NotificationConfiguration.PushedAtUtc) == null)
                .ExecuteUpdateAsync(
                    set => set.SetProperty(row => EF.Property<DateTime?>(row, NotificationConfiguration.PushedAtUtc), nowUtc),
                    cancellationToken);
            if (taken == 1)
            {
                claimed.Add(push);
            }
        }

        return claimed;
    }

    public async Task<IReadOnlyList<string>> TokensAsync(int userId, CancellationToken cancellationToken)
    {
        var rows = await (
            from account in ReachableAccounts.Of(context)
            where account.Id == userId
            join user in context.Users on account.ExternalSubject equals user.Id
            join session in context.Set<IdentityUserToken<string>>() on user.Id equals session.UserId
            where session.LoginProvider == MobileSessionTokens.LoginProvider
            join device in context.Set<PushDeviceRow>() on session.Name equals device.DeviceId
            where device.UserId == userId
            select new { device.Token, session.Value, user.SecurityStamp }).ToListAsync(cancellationToken);

        var now = clock.UtcNow;
        return [.. rows.Where(row => IsSignedIn(row.Value, row.SecurityStamp, now)).Select(row => row.Token)];
    }

    public Task ReleaseAsync(long notificationId, CancellationToken cancellationToken) =>
        context.Set<Notification>()
            .Where(row => row.Id == notificationId)
            .ExecuteUpdateAsync(
                set => set.SetProperty(row => EF.Property<DateTime?>(row, NotificationConfiguration.PushedAtUtc), (DateTime?)null),
                cancellationToken);

    public Task RemoveTokenAsync(string token, CancellationToken cancellationToken) =>
        context.Set<PushDeviceRow>().Where(device => device.Token == token).ExecuteDeleteAsync(cancellationToken);

    /// <summary>
    /// The mobile session value is <c>{refresh token hash}|{json}</c> (EfMobileSessionStore). It is over when it expired or the
    /// password changed (a new security stamp).
    /// </summary>
    internal static bool IsSignedIn(string? value, string? securityStamp, DateTimeOffset now)
    {
        var separator = value?.IndexOf('|', StringComparison.Ordinal) ?? -1;
        if (value is null || separator <= 0)
        {
            return false;
        }

        try
        {
            var session = JsonSerializer.Deserialize<Session>(value.AsSpan(separator + 1), Json);
            return session is not null
                && string.Equals(session.SecurityStamp, securityStamp, StringComparison.Ordinal)
                && session.ExpiresAtUtc > now
                && session.AbsoluteExpiresAtUtc > now;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private sealed record Session(string? SecurityStamp, DateTimeOffset ExpiresAtUtc, DateTimeOffset AbsoluteExpiresAtUtc);
}
