using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Announcements;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Domain.Announcements;
using Microsoft.EntityFrameworkCore;

namespace Apex.Hrms.Infrastructure.Persistence;

/// <summary>
/// Publishes the due announcements one by one, each in a transaction of its own: the row moves from Scheduled to Published only if it
/// still is Scheduled and due, and its notifications are added with it, so a second run (or a second server) never tells anybody twice.
/// The status is set by a direct update, outside the change tracker, so no system identity is needed: who scheduled it stays its
/// publisher and its last modifier.
/// </summary>
internal sealed class EfDueAnnouncements(HrmsDbContext context, IReadModel read, INotificationWriter notifications) : IDueAnnouncements
{
    public async Task<int> PublishAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var nowUtc = now.UtcDateTime;
        var due = await context.Set<Announcement>().AsNoTracking()
            .Where(row => row.Status == AnnouncementStatus.Scheduled && row.PublishAtUtc <= nowUtc)
            .OrderBy(row => row.PublishAtUtc).ThenBy(row => row.Id)
            .Select(row => row.Id)
            .ToListAsync(cancellationToken);
        var published = 0;
        foreach (var id in due)
        {
            published += await PublishOneAsync(id, nowUtc, cancellationToken) ? 1 : 0;
        }

        return published;
    }

    private async Task<bool> PublishOneAsync(int id, DateTime nowUtc, CancellationToken cancellationToken)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(cancellationToken);
        var moved = await context.Set<Announcement>()
            .Where(row => row.Id == id && row.Status == AnnouncementStatus.Scheduled && row.PublishAtUtc <= nowUtc)
            .ExecuteUpdateAsync(
                set => set.SetProperty(row => row.Status, AnnouncementStatus.Published).SetProperty(row => row.ModifiedAtUtc, nowUtc),
                cancellationToken);
        if (moved == 0)
        {
            return false;
        }

        // Read after the update, which holds the row: nobody changes the audience in between.
        var announcement = await context.Set<Announcement>().AsNoTracking().SingleAsync(row => row.Id == id, cancellationToken);
        var recipients = await read.ToListAsync(AnnouncementDelivery.Recipients(read, announcement).Select(account => account.Id), cancellationToken);
        var added = notifications.Add(recipients, AnnouncementDelivery.NotificationOf(announcement));
        if (added.IsFailure)
        {
            throw new InvalidOperationException("The notification of an announcement broke the column limits.");
        }

        try
        {
            await context.SaveChangesAsync(cancellationToken);
        }
        finally
        {
            // Nothing of one announcement may be saved with the next one.
            context.ChangeTracker.Clear();
        }

        await transaction.CommitAsync(cancellationToken);
        return true;
    }
}
