using System.Globalization;
using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Performance;
using Apex.Hrms.Domain.Security;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Application.Announcements;

/// <summary>The rules shared by publishing now, the scheduled publisher and reading: who an announcement is for, and what it tells them.</summary>
public static class AnnouncementDelivery
{
    public const string Expired = "Expired";

    public static string LinkOf(int id) => string.Create(CultureInfo.InvariantCulture, $"/my/announcements/{id}");

    public static NotificationContent NotificationOf(Announcement announcement)
    {
        ArgumentNullException.ThrowIfNull(announcement);
        return new NotificationContent(announcement.Title, announcement.Summary, "campaign", LinkOf(announcement.Id));
    }

    /// <summary>Published and not expired.</summary>
    public static Expression<Func<Announcement, bool>> IsLive(DateTime nowUtc) => announcement =>
        announcement.Status == AnnouncementStatus.Published
        && (announcement.ExpiresAtUtc == null || announcement.ExpiresAtUtc > nowUtc);

    /// <summary>
    /// The accounts an announcement is for now: they can sign in (an active account with an active role whose employee, if any, has not
    /// left) and, unless it is for everybody, their employee is in the audience.
    /// </summary>
    public static IQueryable<AppAccount> Recipients(IReadModel read, Announcement announcement)
    {
        ArgumentNullException.ThrowIfNull(read);
        ArgumentNullException.ThrowIfNull(announcement);
        var employees = read.Query<Employee>();
        var accounts =
            from account in read.Query<AppAccount>()
            join role in read.Query<AppRole>() on account.RoleId equals role.Id
            where account.Status == AccountStatus.Active && role.Status == RecordStatus.Active
            select account;
        if (announcement.AppliesToAll)
        {
            return accounts.Where(account => account.EmployeeId == null
                || !employees.Any(employee => employee.Id == account.EmployeeId && employee.ExitDate != null));
        }

        var targets = announcement.Audience.Select(row => row.Target).ToList();
        var companies = IdsOf(targets, AudienceKind.Company);
        var branches = IdsOf(targets, AudienceKind.Branch);
        var departments = IdsOf(targets, AudienceKind.Department);
        var people = IdsOf(targets, AudienceKind.Employee);
        return accounts.Where(account => employees.Any(employee =>
            employee.Id == account.EmployeeId
            && employee.ExitDate == null
            && (companies.Contains(employee.CompanyId)
                || branches.Contains(employee.BranchId)
                || departments.Contains(employee.DepartmentId)
                || people.Contains(employee.Id))));
    }

    internal static List<int> IdsOf(IEnumerable<AudienceTarget> targets, AudienceKind kind) =>
        [.. targets.Where(target => target.Kind == kind).Select(target => target.Id)];

    internal static string StateOf(Announcement announcement, DateTime nowUtc) =>
        announcement.Status == AnnouncementStatus.Published && announcement.ExpiresAtUtc <= nowUtc
            ? Expired
            : AnnouncementStatusText.Map.ToText(announcement.Status);

    internal static DateTimeOffset? Utc(DateTime? value) =>
        value is { } time ? new DateTimeOffset(DateTime.SpecifyKind(time, DateTimeKind.Utc)) : null;

    internal static AnnouncementFileDto ToDto(AnnouncementAttachment file) =>
        new(file.Id, file.FileName, file.ContentType, file.SizeBytes, file.IsCover);
}

/// <summary>Stores announcement files: PDF, PNG or JPEG recognised by content, at most 10 MB. Content and names are never logged.</summary>
internal sealed partial class AnnouncementFiles(IAnnouncementFileStorage storage, ILogger<AnnouncementFiles> logger)
{
    public const string NotAllowed = "Allowed files are PDF, PNG and JPEG, up to 10 MB.";

    public const string CoverNotImage = "A cover must be a PNG or JPEG picture.";

    public static Result<EvidenceFileInfo> Inspect(EvidenceUploadRequest upload, bool isCover)
    {
        var file = EvidenceFiles.Inspect(upload.FileName, upload.Content);
        if (file.IsFailure || file.Value.Kind is not (EvidenceKind.Pdf or EvidenceKind.Png or EvidenceKind.Jpeg))
        {
            return Refuse(NotAllowed);
        }

        return isCover && file.Value.Kind == EvidenceKind.Pdf ? Refuse(CoverNotImage) : file;
    }

    public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken) => storage.SaveAsync(key, content, cancellationToken);

    public async Task<Result<EvidenceDownload>> OpenAsync(AnnouncementAttachment? file, int id, CancellationToken cancellationToken)
    {
        if (file is null)
        {
            return Result.Failure<EvidenceDownload>(UseCases.NotFoundError.For("Attachment", id));
        }

        var content = KpiAttachment.IsValidStorageKey(file.StorageKey) ? await storage.OpenReadAsync(file.StorageKey, cancellationToken) : null;
        if (content is null)
        {
            LogFileMissing(id);
            return Result.Failure<EvidenceDownload>(AppError.NotFound("The file of this attachment is not available."));
        }

        return Result.Success(new EvidenceDownload(file.FileName, file.ContentType, content));
    }

    /// <summary>Removes a stored file whose row is gone or was never saved. Never throws.</summary>
    public async Task DiscardAsync(string key, int announcementId)
    {
        try
        {
            if (KpiAttachment.IsValidStorageKey(key))
            {
                await storage.DeleteAsync(key, CancellationToken.None);
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            LogDiscardFailed(announcementId);
        }
    }

    private static Result<EvidenceFileInfo> Refuse(string message) =>
        Result.Failure<EvidenceFileInfo>(AppError.Validation(message, "file", message));

    [LoggerMessage(Level = LogLevel.Warning, Message = "A file of announcement {AnnouncementId} could not be removed from storage.")]
    private partial void LogDiscardFailed(int announcementId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "The stored file of announcement attachment {AttachmentId} is missing.")]
    private partial void LogFileMissing(int attachmentId);
}
