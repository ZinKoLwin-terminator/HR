using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Application.Announcements;

/// <summary>Mirrors AudienceTarget in announcement.models.ts. <c>name</c> is for display and ignored in requests.</summary>
public sealed record AudienceTargetDto(string Kind, int Id, string? Name = null);

public sealed record AnnouncementFileDto(int Id, string FileName, string ContentType, long SizeBytes, bool IsCover);

/// <summary>A row of the HR list. <c>state</c> is the status, or Expired for a published one past its expiry.</summary>
public sealed record AnnouncementListItemDto(
    int Id,
    string Title,
    string Summary,
    string Category,
    string Priority,
    bool IsPinned,
    bool RequiresAck,
    bool AppliesToAll,
    int TargetCount,
    string State,
    DateTimeOffset? PublishAt,
    DateTimeOffset? ExpiresAt,
    string? PublishedBy,
    int ReadCount,
    int AcknowledgedCount,
    byte[] RowVersion);

/// <summary>An announcement as HR manages it. The counts cover the people it is for now.</summary>
public sealed record AnnouncementDto(
    int Id,
    string Title,
    string Summary,
    string Body,
    string Category,
    string Priority,
    bool IsPinned,
    bool RequiresAck,
    bool AppliesToAll,
    IReadOnlyList<AudienceTargetDto> Audience,
    string State,
    DateTimeOffset? PublishAt,
    DateTimeOffset? ExpiresAt,
    string? PublishedBy,
    IReadOnlyList<AnnouncementFileDto> Files,
    int RecipientCount,
    int ReadCount,
    int AcknowledgedCount,
    byte[] RowVersion);

public sealed record AnnouncementFilter(string? State = null, string? Category = null);

/// <summary>POST and PUT body. PUT needs the row version.</summary>
public sealed record AnnouncementRequest(
    string? Title,
    string? Summary,
    string? Body,
    string? Category,
    string? Priority,
    bool IsPinned,
    bool RequiresAck,
    bool AppliesToAll,
    IReadOnlyList<AudienceTargetDto>? Audience,
    DateTimeOffset? ExpiresAt,
    string? RowVersion = null);

/// <summary>One person an announcement is for, and whether they read it.</summary>
public sealed record AnnouncementReaderDto(
    int UserId,
    string Name,
    string? EmployeeCode,
    string? DepartmentName,
    DateTimeOffset? ReadAt,
    DateTimeOffset? AcknowledgedAt);

/// <summary>State: Read, Unread, Acknowledged or NotAcknowledged.</summary>
public sealed record AnnouncementReaderFilter(string? State = null);

/// <summary>An announcement as the employee sees it. The list leaves the body empty.</summary>
public sealed record MyAnnouncementDto(
    int Id,
    string Title,
    string Summary,
    string Body,
    string Category,
    string Priority,
    bool IsPinned,
    bool RequiresAck,
    DateTimeOffset PublishedAt,
    string? PublishedBy,
    DateTimeOffset? ReadAt,
    DateTimeOffset? AcknowledgedAt,
    IReadOnlyList<AnnouncementFileDto> Files);

/// <summary>Reading for HR: the list, one announcement, and who read it.</summary>
public interface IAnnouncementReader
{
    Task<Result<PagedResult<AnnouncementListItemDto>>> QueryAsync(PageRequest<AnnouncementFilter> request, CancellationToken cancellationToken);

    Task<Result<AnnouncementDto>> GetAsync(int id, CancellationToken cancellationToken);

    Task<Result<PagedResult<AnnouncementReaderDto>>> ReadersAsync(int id, PageRequest<AnnouncementReaderFilter> request, CancellationToken cancellationToken);

    Task<Result<EvidenceDownload>> DownloadAsync(int fileId, CancellationToken cancellationToken);
}

/// <summary>Writing, publishing and withdrawing.</summary>
public interface IAnnouncementHandler
{
    Task<Result<AnnouncementDto>> CreateAsync(AnnouncementRequest request, CancellationToken cancellationToken);

    Task<Result<AnnouncementDto>> UpdateAsync(int id, AnnouncementRequest request, CancellationToken cancellationToken);

    /// <summary>Deletes a draft and its files.</summary>
    Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken);

    /// <summary>Publishes a draft now, or schedules it for <paramref name="publishAt"/> when that is in the future.</summary>
    Task<Result<AnnouncementDto>> PublishAsync(int id, string? rowVersion, DateTimeOffset? publishAt, CancellationToken cancellationToken);

    Task<Result<AnnouncementDto>> UnscheduleAsync(int id, string? rowVersion, CancellationToken cancellationToken);

    Task<Result<AnnouncementDto>> WithdrawAsync(int id, string? rowVersion, CancellationToken cancellationToken);

    Task<Result<AnnouncementDto>> PinAsync(int id, string? rowVersion, bool pinned, CancellationToken cancellationToken);

    /// <summary>The checks that need only the id, before a byte of the upload is read: it exists and is a draft.</summary>
    Task<Result> PrecheckUploadAsync(int id, CancellationToken cancellationToken);

    Task<Result<AnnouncementDto>> AddFileAsync(int id, bool isCover, EvidenceUploadRequest upload, CancellationToken cancellationToken);

    Task<Result<AnnouncementDto>> RemoveFileAsync(int fileId, string? rowVersion, CancellationToken cancellationToken);
}

/// <summary>
/// The caller's own announcements (<c>/api/me/announcements</c> and the mobile app): published, not expired, and for everybody or for
/// the caller's company, branch, department or the caller. Anything else is "not found". No permission: signed in is enough.
/// </summary>
public interface IMyAnnouncements
{
    /// <summary>Pinned first, then newest first.</summary>
    Task<Result<PagedResult<MyAnnouncementDto>>> QueryAsync(int pageIndex, int pageSize, bool unreadOnly, CancellationToken cancellationToken);

    Task<Result<int>> UnreadCountAsync(CancellationToken cancellationToken);

    Task<Result<MyAnnouncementDto>> GetAsync(int id, CancellationToken cancellationToken);

    /// <summary>Records the first read and marks the caller's notification about it read. Idempotent.</summary>
    Task<Result> MarkReadAsync(int id, CancellationToken cancellationToken);

    /// <summary>Confirms an announcement that asks for it. Idempotent.</summary>
    Task<Result> AcknowledgeAsync(int id, CancellationToken cancellationToken);

    Task<Result<EvidenceDownload>> DownloadAsync(int fileId, CancellationToken cancellationToken);
}

/// <summary>Publishes the scheduled announcements that are due. Run by the web host's publisher; safe to run again at any time.</summary>
public interface IDueAnnouncements
{
    Task<int> PublishAsync(DateTimeOffset now, CancellationToken cancellationToken);
}
