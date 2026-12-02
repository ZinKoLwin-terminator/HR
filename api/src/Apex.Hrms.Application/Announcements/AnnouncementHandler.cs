using System.Security.Cryptography;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Announcements;

/// <summary>
/// Writing and publishing. Publishing now saves the status and one notification per recipient together, so nobody is told about an
/// announcement that was not published, or told twice. A file is stored before its row is saved and removed again when that save fails.
/// </summary>
internal sealed class AnnouncementHandler(
    IRepository<Announcement> announcements,
    IRepository<AnnouncementAttachment> attachments,
    IReadModel read,
    AnnouncementFiles files,
    IAnnouncementReader reader,
    INotificationWriter notifications,
    ICurrentUser user,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IAnnouncementHandler
{
    private const string Label = "Announcement";

    public async Task<Result<AnnouncementDto>> CreateAsync(AnnouncementRequest request, CancellationToken cancellationToken)
    {
        var details = await DetailsAsync(request, cancellationToken);
        if (details.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(details.Error);
        }

        var created = Announcement.Create(details.Value);
        if (created.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(created.Error);
        }

        announcements.Add(created.Value);
        activity.Record(ActivityCategories.Organization, ActivityMessages.Created(Label, created.Value.Title));
        return await SaveAsync(created.Value, cancellationToken);
    }

    public Task<Result<AnnouncementDto>> UpdateAsync(int id, AnnouncementRequest request, CancellationToken cancellationToken) =>
        ChangeAsync(
            id,
            request.RowVersion,
            async announcement =>
            {
                var draft = announcement.EnsureDraft();
                if (draft.IsFailure)
                {
                    return draft;
                }

                var details = await DetailsAsync(request, cancellationToken);
                if (details.IsFailure)
                {
                    return Result.Failure(details.Error);
                }

                // The audience is a child: the row version must move even when only that changed.
                announcements.MarkModified(announcement);
                return announcement.Update(details.Value);
            },
            "updated",
            cancellationToken);

    public async Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await LoadAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure(loaded.Error);
        }

        var announcement = loaded.Value;
        if (announcement.Status != AnnouncementStatus.Draft)
        {
            return Result.Failure(AppError.Conflict("Only a draft can be deleted. Withdraw a published announcement instead."));
        }

        var stored = await attachments.ListForChangeAsync(file => file.AnnouncementId == id, cancellationToken);
        foreach (var file in stored)
        {
            attachments.Remove(file);
        }

        announcements.Remove(announcement);
        activity.Record(ActivityCategories.Organization, ActivityMessages.Deleted(Label, announcement.Title));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsSuccess)
        {
            foreach (var file in stored)
            {
                await files.DiscardAsync(file.StorageKey, id);
            }
        }

        return saved;
    }

    public Task<Result<AnnouncementDto>> PublishAsync(int id, string? rowVersion, DateTimeOffset? publishAt, CancellationToken cancellationToken) =>
        ChangeAsync(
            id,
            rowVersion,
            async announcement =>
            {
                if (user is not { IsAuthenticated: true, UserId: { } userId })
                {
                    return Result.Failure(AppError.Unauthorized("Sign in to publish an announcement."));
                }

                var published = announcement.Publish(publishAt?.UtcDateTime, new AnnouncementActor(userId, user.DisplayName), clock.UtcNow.UtcDateTime);
                if (published.IsFailure || announcement.Status != AnnouncementStatus.Published)
                {
                    return published;
                }

                var recipients = await read.ToListAsync(
                    AnnouncementDelivery.Recipients(read, announcement).Select(account => account.Id), cancellationToken);
                return notifications.Add(recipients, AnnouncementDelivery.NotificationOf(announcement));
            },
            publishAt is { } wanted && wanted > clock.UtcNow ? "scheduled" : "published",
            cancellationToken);

    public Task<Result<AnnouncementDto>> UnscheduleAsync(int id, string? rowVersion, CancellationToken cancellationToken) =>
        ChangeAsync(id, rowVersion, announcement => Task.FromResult(announcement.Unschedule()), "taken back to a draft", cancellationToken);

    public Task<Result<AnnouncementDto>> WithdrawAsync(int id, string? rowVersion, CancellationToken cancellationToken) =>
        ChangeAsync(id, rowVersion, announcement => Task.FromResult(announcement.Withdraw()), "withdrawn", cancellationToken);

    public Task<Result<AnnouncementDto>> PinAsync(int id, string? rowVersion, bool pinned, CancellationToken cancellationToken) =>
        ChangeAsync(id, rowVersion, announcement => Task.FromResult(announcement.Pin(pinned)), pinned ? "pinned" : "unpinned", cancellationToken);

    public async Task<Result> PrecheckUploadAsync(int id, CancellationToken cancellationToken) =>
        await read.FirstOrDefaultAsync(read.Query<Announcement>().Where(row => row.Id == id), cancellationToken) is { } announcement
            ? announcement.EnsureDraft()
            : Result.Failure(NotFoundError.For(Label, id));

    public async Task<Result<AnnouncementDto>> AddFileAsync(int id, bool isCover, EvidenceUploadRequest upload, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(upload);
        var file = AnnouncementFiles.Inspect(upload, isCover);
        if (file.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(file.Error);
        }

        var loaded = await LoadDraftAsync(id, upload.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(loaded.Error);
        }

        var existing = await attachments.ListAsync(item => item.AnnouncementId == id, cancellationToken);
        if (existing.Count >= AnnouncementAttachment.MaxPerAnnouncement)
        {
            return Result.Failure<AnnouncementDto>(AppError.Conflict(
                $"An announcement can have at most {AnnouncementAttachment.MaxPerAnnouncement} files. Remove one before adding another."));
        }

        if (isCover && existing.Any(item => item.IsCover))
        {
            return Result.Failure<AnnouncementDto>(AppError.Conflict("The announcement already has a cover. Remove it before adding another."));
        }

        var key = IEvidenceStorage.NewKey();
        var committed = false;
        try
        {
            await files.SaveAsync(key, upload.Content, cancellationToken);
            attachments.Add(AnnouncementAttachment.Create(
                id,
                isCover,
                file.Value.FileName,
                file.Value.ContentType,
                upload.Content.LongLength,
                key,
                SHA256.HashData(upload.Content),
                clock.UtcNow.UtcDateTime));
            var saved = await SaveFilesAsync(loaded.Value, cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<AnnouncementDto>(saved.Error);
            }

            committed = true;
        }
        finally
        {
            if (!committed)
            {
                await files.DiscardAsync(key, id);
            }
        }

        return await reader.GetAsync(id, cancellationToken);
    }

    public async Task<Result<AnnouncementDto>> RemoveFileAsync(int fileId, string? rowVersion, CancellationToken cancellationToken)
    {
        var file = await attachments.FindAsync(fileId, cancellationToken);
        if (file is null)
        {
            return Result.Failure<AnnouncementDto>(NotFoundError.For("Attachment", fileId));
        }

        var loaded = await LoadDraftAsync(file.AnnouncementId, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(loaded.Error);
        }

        attachments.Remove(file);
        var saved = await SaveFilesAsync(loaded.Value, cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(saved.Error);
        }

        await files.DiscardAsync(file.StorageKey, file.AnnouncementId);
        return await reader.GetAsync(file.AnnouncementId, cancellationToken);
    }

    /// <summary>The files are children: the row version of the announcement moves with them.</summary>
    private Task<Result> SaveFilesAsync(Announcement announcement, CancellationToken cancellationToken)
    {
        announcements.MarkModified(announcement);
        activity.Record(ActivityCategories.Organization, ActivityMessages.Updated(Label, announcement.Title));
        return unitOfWork.SaveChangesAsync(cancellationToken);
    }

    private async Task<Result<AnnouncementDto>> ChangeAsync(
        int id,
        string? rowVersion,
        Func<Announcement, Task<Result>> change,
        string action,
        CancellationToken cancellationToken)
    {
        var loaded = await LoadAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(loaded.Error);
        }

        var changed = await change(loaded.Value);
        if (changed.IsFailure)
        {
            return Result.Failure<AnnouncementDto>(changed.Error);
        }

        activity.Record(ActivityCategories.Organization, $"{Label} \"{loaded.Value.Title}\" {action}");
        return await SaveAsync(loaded.Value, cancellationToken);
    }

    private async Task<Result<Announcement>> LoadAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<Announcement>(expected.Error);
        }

        // With the scope overload, so the audience is loaded too (Find does not apply automatic includes).
        var announcement = await announcements.FindAsync(id, Predicates.Always<Announcement>(), cancellationToken);
        if (announcement is null)
        {
            return Result.Failure<Announcement>(NotFoundError.For(Label, id));
        }

        if (!announcement.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<Announcement>(RowVersionToken.Stale);
        }

        announcements.ExpectRowVersion(announcement, expected.Value);
        return Result.Success(announcement);
    }

    private async Task<Result<Announcement>> LoadDraftAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await LoadAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return loaded;
        }

        var draft = loaded.Value.EnsureDraft();
        return draft.IsFailure ? Result.Failure<Announcement>(draft.Error) : loaded;
    }

    private async Task<Result<AnnouncementDto>> SaveAsync(Announcement announcement, CancellationToken cancellationToken)
    {
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<AnnouncementDto>(saved.Error) : await reader.GetAsync(announcement.Id, cancellationToken);
    }

    /// <summary>The request as details: known categories, priorities and kinds, and targets that exist.</summary>
    private async Task<Result<AnnouncementDetails>> DetailsAsync(AnnouncementRequest request, CancellationToken cancellationToken)
    {
        var violations = new Violations();
        if (!AnnouncementCategoryText.Map.TryParse(request.Category, out var category))
        {
            violations.Add("category", $"Category must be {AnnouncementCategoryText.Map.OneOf}.");
        }

        if (!AnnouncementPriorityText.Map.TryParse(request.Priority, out var priority))
        {
            violations.Add("priority", $"Priority must be {AnnouncementPriorityText.Map.OneOf}.");
        }

        var targets = new List<AudienceTarget>();
        var wanted = request.AppliesToAll ? [] : request.Audience ?? [];
        if (wanted.Count > Announcement.MaxTargets)
        {
            violations.Add("audience", $"Choose at most {Announcement.MaxTargets} targets.");
        }
        else
        {
            foreach (var target in wanted)
            {
                if (AudienceKindText.Map.TryParse(target?.Kind, out var kind))
                {
                    targets.Add(new AudienceTarget(kind, target!.Id));
                }
                else
                {
                    violations.Add("audience", $"A target must be {AudienceKindText.Map.OneOf}.");
                    break;
                }
            }

            violations.AddIf(
                !await AllExistAsync(targets, cancellationToken),
                "audience",
                "Some of the chosen targets no longer exist. Choose them again.");
        }

        return violations.Any
            ? Result.Failure<AnnouncementDetails>(violations.ToError())
            : Result.Success(new AnnouncementDetails(
                request.Title ?? string.Empty,
                request.Summary ?? string.Empty,
                request.Body ?? string.Empty,
                category,
                priority,
                request.IsPinned,
                request.RequiresAck,
                request.AppliesToAll,
                targets,
                request.ExpiresAt?.UtcDateTime));
    }

    private async Task<bool> AllExistAsync(List<AudienceTarget> targets, CancellationToken cancellationToken) =>
        await ExistAsync<Company>(AnnouncementDelivery.IdsOf(targets, AudienceKind.Company), cancellationToken)
        && await ExistAsync<Branch>(AnnouncementDelivery.IdsOf(targets, AudienceKind.Branch), cancellationToken)
        && await ExistAsync<Department>(AnnouncementDelivery.IdsOf(targets, AudienceKind.Department), cancellationToken)
        && await ExistAsync<Employee>(AnnouncementDelivery.IdsOf(targets, AudienceKind.Employee), cancellationToken);

    private async Task<bool> ExistAsync<TEntity>(List<int> ids, CancellationToken cancellationToken)
        where TEntity : Entity
    {
        var distinct = ids.Distinct().ToList();
        return distinct.Count == 0
            || await read.CountAsync(read.Query<TEntity>().Where(entity => distinct.Contains(entity.Id)), cancellationToken) == distinct.Count;
    }
}
