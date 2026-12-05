using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Announcements;

public enum AnnouncementCategory
{
    General,
    Policy,
    Event,
    Holiday,
    Safety,
}

public enum AnnouncementPriority
{
    Normal,
    Important,
    Urgent,
}

/// <summary>Draft to Scheduled or Published; Scheduled to Published or back to Draft; Published to Withdrawn. Expiry is not a status.</summary>
public enum AnnouncementStatus
{
    Draft,
    Scheduled,
    Published,
    Withdrawn,
}

/// <summary>What one audience row points at.</summary>
public enum AudienceKind
{
    Company,
    Branch,
    Department,
    Employee,
}

public static class AnnouncementCategoryText
{
    public static readonly TextMap<AnnouncementCategory> Map = new(Enum.GetValues<AnnouncementCategory>().ToDictionary(value => value, value => value.ToString()));
}

public static class AnnouncementPriorityText
{
    public static readonly TextMap<AnnouncementPriority> Map = new(Enum.GetValues<AnnouncementPriority>().ToDictionary(value => value, value => value.ToString()));
}

public static class AnnouncementStatusText
{
    public static readonly TextMap<AnnouncementStatus> Map = new(Enum.GetValues<AnnouncementStatus>().ToDictionary(value => value, value => value.ToString()));
}

public static class AudienceKindText
{
    public static readonly TextMap<AudienceKind> Map = new(Enum.GetValues<AudienceKind>().ToDictionary(value => value, value => value.ToString()));
}

public readonly record struct AudienceTarget(AudienceKind Kind, int Id);

/// <summary>Who published or scheduled an announcement.</summary>
public sealed record AnnouncementActor(int UserId, string Name);

/// <summary>The editable fields of a draft.</summary>
public sealed record AnnouncementDetails(
    string Title,
    string Summary,
    string Body,
    AnnouncementCategory Category,
    AnnouncementPriority Priority,
    bool IsPinned,
    bool RequiresAck,
    bool AppliesToAll,
    IReadOnlyList<AudienceTarget> Audience,
    DateTime? ExpiresAtUtc)
{
    /// <summary>Trims the texts and drops repeated targets. Idempotent.</summary>
    public AnnouncementDetails Normalized() => this with
    {
        Title = TextNormalization.Clean(Title),
        Summary = TextNormalization.Clean(Summary),
        Body = TextNormalization.Clean(Body),
        Audience = [.. Audience.Distinct()],
    };
}

/// <summary>One target of an announcement (ann.Audience): exactly one of the ids is set.</summary>
public sealed class AnnouncementAudience : Entity
{
    private AnnouncementAudience()
    {
    }

    internal AnnouncementAudience(AudienceTarget target)
    {
        switch (target.Kind)
        {
            case AudienceKind.Company:
                CompanyId = target.Id;
                break;
            case AudienceKind.Branch:
                BranchId = target.Id;
                break;
            case AudienceKind.Department:
                DepartmentId = target.Id;
                break;
            default:
                EmployeeId = target.Id;
                break;
        }
    }

    public int AnnouncementId { get; private set; }

    public int? CompanyId { get; private set; }

    public int? BranchId { get; private set; }

    public int? DepartmentId { get; private set; }

    public int? EmployeeId { get; private set; }

    public AudienceTarget Target =>
        CompanyId is { } company ? new(AudienceKind.Company, company)
        : BranchId is { } branch ? new(AudienceKind.Branch, branch)
        : DepartmentId is { } department ? new(AudienceKind.Department, department)
        : new(AudienceKind.Employee, EmployeeId ?? 0);
}

/// <summary>
/// Something HR tells the employees (ann.Announcement). Plain text only. It can be changed while it is a draft; once people may have
/// read it, it can only be pinned, unpinned or withdrawn.
/// </summary>
public sealed class Announcement : AuditedEntity
{
    /// <summary>As long as a notification title, which carries it.</summary>
    public const int TitleMaxLength = 120;
    public const int SummaryMaxLength = 300;
    public const int BodyMaxLength = 10_000;
    public const int PublisherNameMaxLength = 130;
    public const int MaxTargets = 200;

    public const string NotDraft = "Only a draft can be changed.";

    private readonly List<AnnouncementAudience> audience = [];

    private Announcement()
    {
    }

    public string Title { get; private set; } = string.Empty;

    public string Summary { get; private set; } = string.Empty;

    public string Body { get; private set; } = string.Empty;

    public AnnouncementCategory Category { get; private set; }

    public AnnouncementPriority Priority { get; private set; }

    public bool IsPinned { get; private set; }

    public bool RequiresAck { get; private set; }

    public bool AppliesToAll { get; private set; }

    public AnnouncementStatus Status { get; private set; }

    public DateTime? PublishAtUtc { get; private set; }

    public DateTime? ExpiresAtUtc { get; private set; }

    public int? PublishedByUserId { get; private set; }

    public string? PublishedByName { get; private set; }

    public IReadOnlyCollection<AnnouncementAudience> Audience => audience;

    public static Result<Announcement> Create(AnnouncementDetails details)
    {
        var announcement = new Announcement();
        var updated = announcement.Update(details);
        return updated.IsFailure ? Result.Failure<Announcement>(updated.Error) : Result.Success(announcement);
    }

    /// <summary>Applies the details, or changes nothing when a rule is violated.</summary>
    public Result Update(AnnouncementDetails details)
    {
        ArgumentNullException.ThrowIfNull(details);
        var draft = EnsureDraft();
        if (draft.IsFailure)
        {
            return draft;
        }

        var normalized = details.Normalized();
        var valid = Validate(normalized);
        if (valid.IsFailure)
        {
            return valid;
        }

        Title = normalized.Title;
        Summary = normalized.Summary;
        Body = normalized.Body;
        Category = normalized.Category;
        Priority = normalized.Priority;
        IsPinned = normalized.IsPinned;
        RequiresAck = normalized.RequiresAck;
        AppliesToAll = normalized.AppliesToAll;
        ExpiresAtUtc = normalized.ExpiresAtUtc;

        IReadOnlyList<AudienceTarget> wanted = normalized.AppliesToAll ? [] : normalized.Audience;
        audience.RemoveAll(row => !wanted.Contains(row.Target));
        audience.AddRange(wanted
            .Where(target => audience.All(row => row.Target != target))
            .Select(target => new AnnouncementAudience(target))
            .ToList());
        return Result.Success();
    }

    public Result EnsureDraft() =>
        Status == AnnouncementStatus.Draft ? Result.Success() : Result.Failure(AppError.Conflict(NotDraft));

    /// <summary>Publishes a draft now, or schedules it when <paramref name="publishAtUtc"/> is in the future.</summary>
    public Result Publish(DateTime? publishAtUtc, AnnouncementActor actor, DateTime nowUtc)
    {
        ArgumentNullException.ThrowIfNull(actor);
        if (Status != AnnouncementStatus.Draft)
        {
            return Result.Failure(AppError.Conflict("Only a draft can be published."));
        }

        var start = publishAtUtc is { } wanted && wanted > nowUtc ? wanted : nowUtc;
        if (ExpiresAtUtc <= start)
        {
            const string message = "The announcement would already have expired. Change its expiry first.";
            return Result.Failure(AppError.Validation(message, "expiresAt", message));
        }

        Status = start > nowUtc ? AnnouncementStatus.Scheduled : AnnouncementStatus.Published;
        PublishAtUtc = start;
        PublishedByUserId = actor.UserId;
        PublishedByName = actor.Name.Length <= PublisherNameMaxLength ? actor.Name : actor.Name[..PublisherNameMaxLength];
        return Result.Success();
    }

    /// <summary>Takes a scheduled announcement back to a draft.</summary>
    public Result Unschedule()
    {
        if (Status != AnnouncementStatus.Scheduled)
        {
            return Result.Failure(AppError.Conflict("Only a scheduled announcement can be taken back to a draft."));
        }

        Status = AnnouncementStatus.Draft;
        PublishAtUtc = null;
        PublishedByUserId = null;
        PublishedByName = null;
        return Result.Success();
    }

    public Result Withdraw()
    {
        if (Status != AnnouncementStatus.Published)
        {
            return Result.Failure(AppError.Conflict("Only a published announcement can be withdrawn."));
        }

        Status = AnnouncementStatus.Withdrawn;
        return Result.Success();
    }

    public Result Pin(bool pinned)
    {
        if (Status != AnnouncementStatus.Published)
        {
            return Result.Failure(AppError.Conflict("Only a published announcement can be pinned or unpinned."));
        }

        IsPinned = pinned;
        return Result.Success();
    }

    private static Result Validate(AnnouncementDetails details) => new Violations()
        .Require("title", "Title", details.Title)
        .AddIf(details.Title.Length > TitleMaxLength, "title", $"Title must be at most {TitleMaxLength} characters.")
        .Require("summary", "Summary", details.Summary)
        .AddIf(details.Summary.Length > SummaryMaxLength, "summary", $"Summary must be at most {SummaryMaxLength} characters.")
        .Require("body", "Message", details.Body)
        .AddIf(details.Body.Length > BodyMaxLength, "body", $"Message must be at most {BodyMaxLength} characters.")
        .AddIf(!details.AppliesToAll && details.Audience.Count == 0, "audience", "Choose who the announcement is for.")
        .AddIf(!details.AppliesToAll && details.Audience.Count > MaxTargets, "audience", $"Choose at most {MaxTargets} targets.")
        .ToResult();
}

/// <summary>When a user first opened an announcement and when they confirmed it (ann.Receipt). One per user.</summary>
public sealed class AnnouncementReceipt : Entity
{
    private AnnouncementReceipt()
    {
    }

    public int AnnouncementId { get; private set; }

    public int UserId { get; private set; }

    public DateTime ReadAtUtc { get; private set; }

    public DateTime? AcknowledgedAtUtc { get; private set; }

    public static AnnouncementReceipt Create(int announcementId, int userId, DateTime nowUtc) =>
        new() { AnnouncementId = announcementId, UserId = userId, ReadAtUtc = nowUtc };

    /// <summary>Confirms it. The first time is kept.</summary>
    public void Acknowledge(DateTime nowUtc) => AcknowledgedAtUtc ??= nowUtc < ReadAtUtc ? ReadAtUtc : nowUtc;
}

/// <summary>A file of an announcement (ann.Attachment): metadata only. A cover is a picture, at most one per announcement.</summary>
public sealed class AnnouncementAttachment : Entity
{
    public const int MaxPerAnnouncement = 5;
    public const int Sha256Length = 32;

    private AnnouncementAttachment()
    {
    }

    public int AnnouncementId { get; private set; }

    public bool IsCover { get; private set; }

    public string FileName { get; private set; } = string.Empty;

    public string ContentType { get; private set; } = string.Empty;

    public long SizeBytes { get; private set; }

    public string StorageKey { get; private set; } = string.Empty;

    public byte[] Sha256 { get; private set; } = [];

    public DateTime UploadedAtUtc { get; private set; }

    public static AnnouncementAttachment Create(
        int announcementId,
        bool isCover,
        string fileName,
        string contentType,
        long sizeBytes,
        string storageKey,
        byte[] sha256,
        DateTime nowUtc) => new()
        {
            AnnouncementId = announcementId,
            IsCover = isCover,
            FileName = fileName,
            ContentType = contentType,
            SizeBytes = sizeBytes,
            StorageKey = storageKey,
            Sha256 = sha256,
            UploadedAtUtc = nowUtc,
        };
}
