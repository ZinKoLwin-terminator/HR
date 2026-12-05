using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Announcements;

internal sealed class MyAnnouncements(
    IReadModel read,
    IRepository<AnnouncementReceipt> receipts,
    INotificationStore notifications,
    AnnouncementFiles files,
    ICurrentUser user,
    IClock clock,
    IUnitOfWork unitOfWork) : IMyAnnouncements
{
    private static readonly AppError SignIn = AppError.Unauthorized("Sign in to see announcements.");

    private DateTime Now => clock.UtcNow.UtcDateTime;

    public async Task<Result<PagedResult<MyAnnouncementDto>>> QueryAsync(int pageIndex, int pageSize, bool unreadOnly, CancellationToken cancellationToken)
    {
        if (user is not { IsAuthenticated: true, UserId: { } userId })
        {
            return Result.Failure<PagedResult<MyAnnouncementDto>>(SignIn);
        }

        var rows = await VisibleAsync(cancellationToken);
        if (unreadOnly)
        {
            rows = Unread(rows, userId);
        }

        var size = Paging.ClampPageSize(pageSize);
        var total = await read.CountAsync(rows, cancellationToken);
        var index = Paging.ClampPageIndex(pageIndex, total, size);
        var page = await read.ToListAsync(
            rows.OrderByDescending(row => row.IsPinned).ThenByDescending(row => row.PublishAtUtc).ThenByDescending(row => row.Id)
                .Skip(index * size).Take(size),
            cancellationToken);
        var ids = page.Select(row => row.Id).ToList();
        var opened = (await read.ToListAsync(
                read.Query<AnnouncementReceipt>().Where(receipt => receipt.UserId == userId && ids.Contains(receipt.AnnouncementId)), cancellationToken))
            .ToDictionary(receipt => receipt.AnnouncementId);
        var attached = (await read.ToListAsync(
                read.Query<AnnouncementAttachment>().Where(file => ids.Contains(file.AnnouncementId)).OrderBy(file => file.Id), cancellationToken))
            .ToLookup(file => file.AnnouncementId);
        return Result.Success(new PagedResult<MyAnnouncementDto>(
            [.. page.Select(row => ToDto(row, string.Empty, opened.GetValueOrDefault(row.Id), attached[row.Id]))], total, index, size));
    }

    public async Task<Result<int>> UnreadCountAsync(CancellationToken cancellationToken) =>
        user is { IsAuthenticated: true, UserId: { } userId }
            ? Result.Success(await read.CountAsync(Unread(await VisibleAsync(cancellationToken), userId), cancellationToken))
            : Result.Failure<int>(SignIn);

    public async Task<Result<MyAnnouncementDto>> GetAsync(int id, CancellationToken cancellationToken)
    {
        var found = await FindAsync(id, cancellationToken);
        if (found.IsFailure)
        {
            return Result.Failure<MyAnnouncementDto>(found.Error);
        }

        var userId = user.UserId;
        var receipt = await read.FirstOrDefaultAsync(
            read.Query<AnnouncementReceipt>().Where(row => row.AnnouncementId == id && row.UserId == userId), cancellationToken);
        var attached = await read.ToListAsync(
            read.Query<AnnouncementAttachment>().Where(file => file.AnnouncementId == id).OrderBy(file => file.Id), cancellationToken);
        return Result.Success(ToDto(found.Value, found.Value.Body, receipt, attached));
    }

    public Task<Result> MarkReadAsync(int id, CancellationToken cancellationToken) => RecordAsync(id, acknowledge: false, cancellationToken);

    public Task<Result> AcknowledgeAsync(int id, CancellationToken cancellationToken) => RecordAsync(id, acknowledge: true, cancellationToken);

    public async Task<Result<EvidenceDownload>> DownloadAsync(int fileId, CancellationToken cancellationToken)
    {
        if (user is not { IsAuthenticated: true, UserId: not null })
        {
            return Result.Failure<EvidenceDownload>(SignIn);
        }

        var visible = await VisibleAsync(cancellationToken);
        return await files.OpenAsync(
            await read.FirstOrDefaultAsync(
                read.Query<AnnouncementAttachment>().Where(file => file.Id == fileId && visible.Any(row => row.Id == file.AnnouncementId)),
                cancellationToken),
            fileId,
            cancellationToken);
    }

    private async Task<Result> RecordAsync(int id, bool acknowledge, CancellationToken cancellationToken)
    {
        var found = await FindAsync(id, cancellationToken);
        if (found.IsFailure)
        {
            return Result.Failure(found.Error);
        }

        if (acknowledge && !found.Value.RequiresAck)
        {
            return Result.Failure(AppError.Conflict("This announcement does not need to be acknowledged."));
        }

        var userId = user.UserId!.Value;
        var now = Now;
        var existing = await receipts.ListForChangeAsync(row => row.AnnouncementId == id && row.UserId == userId, cancellationToken);
        var receipt = existing.Count > 0 ? existing[0] : AnnouncementReceipt.Create(id, userId, now);
        if (existing.Count == 0)
        {
            receipts.Add(receipt);
        }

        if (acknowledge)
        {
            receipt.Acknowledge(now);
        }

        var link = AnnouncementDelivery.LinkOf(id);
        foreach (var notification in await notifications.ListUnreadVisibleAsync(userId, cancellationToken))
        {
            if (!notification.IsBroadcast && notification.Link == link)
            {
                notification.MarkRead(now);
            }
        }

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);

        // The same person opened it twice at once: the other request recorded the read.
        return saved.IsFailure && saved.Error.Type == ErrorType.Conflict && existing.Count == 0 && !acknowledge ? Result.Success() : saved;
    }

    private async Task<Result<Announcement>> FindAsync(int id, CancellationToken cancellationToken)
    {
        if (user is not { IsAuthenticated: true, UserId: not null })
        {
            return Result.Failure<Announcement>(SignIn);
        }

        var visible = await VisibleAsync(cancellationToken);
        return await read.FirstOrDefaultAsync(visible.Where(row => row.Id == id), cancellationToken) is { } announcement
            ? Result.Success(announcement)
            : Result.Failure<Announcement>(NotFoundError.For("Announcement", id));
    }

    /// <summary>The live announcements for everybody or for the place the caller's employee has now.</summary>
    private async Task<IQueryable<Announcement>> VisibleAsync(CancellationToken cancellationToken)
    {
        var live = read.Query<Announcement>().Where(AnnouncementDelivery.IsLive(Now));
        var own = user.EmployeeId;
        var place = own is null
            ? null
            : await read.FirstOrDefaultAsync(
                read.Query<Employee>().Where(employee => employee.Id == own)
                    .Select(employee => new { employee.Id, employee.CompanyId, employee.BranchId, employee.DepartmentId }),
                cancellationToken);
        if (place is null)
        {
            return live.Where(row => row.AppliesToAll);
        }

        var (employeeId, companyId, branchId, departmentId) = (place.Id, place.CompanyId, place.BranchId, place.DepartmentId);
        return live.Where(row => row.AppliesToAll || row.Audience.Any(target =>
            target.CompanyId == companyId
            || target.BranchId == branchId
            || target.DepartmentId == departmentId
            || target.EmployeeId == employeeId));
    }

    private IQueryable<Announcement> Unread(IQueryable<Announcement> rows, int userId)
    {
        var mine = read.Query<AnnouncementReceipt>().Where(receipt => receipt.UserId == userId);
        return rows.Where(row => !mine.Any(receipt => receipt.AnnouncementId == row.Id));
    }

    private static MyAnnouncementDto ToDto(Announcement row, string body, AnnouncementReceipt? receipt, IEnumerable<AnnouncementAttachment> attached) => new(
        row.Id,
        row.Title,
        row.Summary,
        body,
        AnnouncementCategoryText.Map.ToText(row.Category),
        AnnouncementPriorityText.Map.ToText(row.Priority),
        row.IsPinned,
        row.RequiresAck,
        AnnouncementDelivery.Utc(row.PublishAtUtc) ?? DateTimeOffset.MinValue,
        row.PublishedByName,
        AnnouncementDelivery.Utc(receipt?.ReadAtUtc),
        AnnouncementDelivery.Utc(receipt?.AcknowledgedAtUtc),
        [.. attached.Select(AnnouncementDelivery.ToDto)]);
}
