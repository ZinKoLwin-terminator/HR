using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Security;

namespace Apex.Hrms.Application.Announcements;

internal sealed class AnnouncementReader(IReadModel read, AnnouncementFiles files, IClock clock) : IAnnouncementReader
{
    public async Task<Result<PagedResult<AnnouncementListItemDto>>> QueryAsync(
        PageRequest<AnnouncementFilter> request,
        CancellationToken cancellationToken)
    {
        if (SearchProblem(request.Search) is { } problem)
        {
            return Result.Failure<PagedResult<AnnouncementListItemDto>>(problem);
        }

        var now = clock.UtcNow.UtcDateTime;
        var rows = InState(read.Query<Announcement>(), request.Filters.State, now);
        if (AnnouncementCategoryText.Map.TryParse(request.Filters.Category, out var category))
        {
            rows = rows.Where(announcement => announcement.Category == category);
        }

        if (!string.IsNullOrWhiteSpace(request.Search))
        {
            rows = rows.Where(Predicates.ContainsAny<Announcement>(request.Search.Trim(), a => a.Title, a => a.Summary));
        }

        var size = Paging.ClampPageSize(request.PageSize);
        var total = await read.CountAsync(rows, cancellationToken);
        var index = Paging.ClampPageIndex(request.PageIndex, total, size);
        var receipts = read.Query<AnnouncementReceipt>();
        var page = await read.ToListAsync(
            Ordered(rows, request.Sort).Skip(index * size).Take(size).Select(announcement => new
            {
                Announcement = announcement,
                Reads = receipts.Count(receipt => receipt.AnnouncementId == announcement.Id),
                Acknowledged = receipts.Count(receipt => receipt.AnnouncementId == announcement.Id && receipt.AcknowledgedAtUtc != null),
            }),
            cancellationToken);
        return Result.Success(new PagedResult<AnnouncementListItemDto>(
            [.. page.Select(row => new AnnouncementListItemDto(
                row.Announcement.Id,
                row.Announcement.Title,
                row.Announcement.Summary,
                AnnouncementCategoryText.Map.ToText(row.Announcement.Category),
                AnnouncementPriorityText.Map.ToText(row.Announcement.Priority),
                row.Announcement.IsPinned,
                row.Announcement.RequiresAck,
                row.Announcement.AppliesToAll,
                row.Announcement.Audience.Count,
                AnnouncementDelivery.StateOf(row.Announcement, now),
                AnnouncementDelivery.Utc(row.Announcement.PublishAtUtc),
                AnnouncementDelivery.Utc(row.Announcement.ExpiresAtUtc),
                row.Announcement.PublishedByName,
                row.Reads,
                row.Acknowledged,
                row.Announcement.RowVersion))],
            total,
            index,
            size));
    }

    public async Task<Result<AnnouncementDto>> GetAsync(int id, CancellationToken cancellationToken)
    {
        var announcement = await read.FirstOrDefaultAsync(read.Query<Announcement>().Where(row => row.Id == id), cancellationToken);
        if (announcement is null)
        {
            return Result.Failure<AnnouncementDto>(NotFoundError.For("Announcement", id));
        }

        var recipients = AnnouncementDelivery.Recipients(read, announcement);
        var receipts = read.Query<AnnouncementReceipt>()
            .Where(receipt => receipt.AnnouncementId == id && recipients.Any(account => account.Id == receipt.UserId));
        var attachments = await read.ToListAsync(
            read.Query<AnnouncementAttachment>().Where(file => file.AnnouncementId == id).OrderBy(file => file.Id), cancellationToken);
        return Result.Success(new AnnouncementDto(
            announcement.Id,
            announcement.Title,
            announcement.Summary,
            announcement.Body,
            AnnouncementCategoryText.Map.ToText(announcement.Category),
            AnnouncementPriorityText.Map.ToText(announcement.Priority),
            announcement.IsPinned,
            announcement.RequiresAck,
            announcement.AppliesToAll,
            await AudienceAsync(announcement, cancellationToken),
            AnnouncementDelivery.StateOf(announcement, clock.UtcNow.UtcDateTime),
            AnnouncementDelivery.Utc(announcement.PublishAtUtc),
            AnnouncementDelivery.Utc(announcement.ExpiresAtUtc),
            announcement.PublishedByName,
            [.. attachments.Select(AnnouncementDelivery.ToDto)],
            await read.CountAsync(recipients, cancellationToken),
            await read.CountAsync(receipts, cancellationToken),
            await read.CountAsync(receipts.Where(receipt => receipt.AcknowledgedAtUtc != null), cancellationToken),
            announcement.RowVersion));
    }

    public async Task<Result<PagedResult<AnnouncementReaderDto>>> ReadersAsync(
        int id,
        PageRequest<AnnouncementReaderFilter> request,
        CancellationToken cancellationToken)
    {
        if (SearchProblem(request.Search) is { } problem)
        {
            return Result.Failure<PagedResult<AnnouncementReaderDto>>(problem);
        }

        var announcement = await read.FirstOrDefaultAsync(read.Query<Announcement>().Where(row => row.Id == id), cancellationToken);
        if (announcement is null)
        {
            return Result.Failure<PagedResult<AnnouncementReaderDto>>(NotFoundError.For("Announcement", id));
        }

        var accounts = AnnouncementDelivery.Recipients(read, announcement);
        if (!string.IsNullOrWhiteSpace(request.Search))
        {
            accounts = accounts.Where(Predicates.ContainsAny<AppAccount>(request.Search.Trim(), account => account.DisplayName));
        }

        var receipts = read.Query<AnnouncementReceipt>().Where(receipt => receipt.AnnouncementId == id);
        accounts = request.Filters.State switch
        {
            "Read" => accounts.Where(account => receipts.Any(receipt => receipt.UserId == account.Id)),
            "Unread" => accounts.Where(account => !receipts.Any(receipt => receipt.UserId == account.Id)),
            "Acknowledged" => accounts.Where(account => receipts.Any(receipt => receipt.UserId == account.Id && receipt.AcknowledgedAtUtc != null)),
            "NotAcknowledged" => accounts.Where(account => !receipts.Any(receipt => receipt.UserId == account.Id && receipt.AcknowledgedAtUtc != null)),
            _ => accounts,
        };

        var size = Paging.ClampPageSize(request.PageSize);
        var total = await read.CountAsync(accounts, cancellationToken);
        var index = Paging.ClampPageIndex(request.PageIndex, total, size);
        var page = await read.ToListAsync(
            accounts.OrderBy(account => account.DisplayName).ThenBy(account => account.Id).Skip(index * size).Take(size)
                .Select(account => new { account.Id, account.DisplayName, account.EmployeeId }),
            cancellationToken);

        var userIds = page.Select(row => row.Id).ToList();
        var employeeIds = page.Where(row => row.EmployeeId != null).Select(row => row.EmployeeId!.Value).ToList();
        var opened = (await read.ToListAsync(receipts.Where(receipt => userIds.Contains(receipt.UserId)), cancellationToken))
            .ToDictionary(receipt => receipt.UserId);
        var people = (await read.ToListAsync(
                from employee in read.Query<Employee>()
                where employeeIds.Contains(employee.Id)
                join department in read.Query<Department>() on employee.DepartmentId equals department.Id
                select new { employee.Id, employee.EmployeeCode, department.Name },
                cancellationToken))
            .ToDictionary(row => row.Id);
        return Result.Success(new PagedResult<AnnouncementReaderDto>(
            [.. page.Select(row =>
            {
                var person = row.EmployeeId is { } employeeId ? people.GetValueOrDefault(employeeId) : null;
                var receipt = opened.GetValueOrDefault(row.Id);
                return new AnnouncementReaderDto(
                    row.Id,
                    row.DisplayName,
                    person?.EmployeeCode,
                    person?.Name,
                    AnnouncementDelivery.Utc(receipt?.ReadAtUtc),
                    AnnouncementDelivery.Utc(receipt?.AcknowledgedAtUtc));
            })],
            total,
            index,
            size));
    }

    public async Task<Result<EvidenceDownload>> DownloadAsync(int fileId, CancellationToken cancellationToken) =>
        await files.OpenAsync(
            await read.FirstOrDefaultAsync(read.Query<AnnouncementAttachment>().Where(file => file.Id == fileId), cancellationToken),
            fileId,
            cancellationToken);

    private static IQueryable<Announcement> InState(IQueryable<Announcement> rows, string? state, DateTime now) => state switch
    {
        AnnouncementDelivery.Expired => rows.Where(row => row.Status == AnnouncementStatus.Published && row.ExpiresAtUtc <= now),
        "Published" => rows.Where(AnnouncementDelivery.IsLive(now)),
        "Draft" => rows.Where(row => row.Status == AnnouncementStatus.Draft),
        "Scheduled" => rows.Where(row => row.Status == AnnouncementStatus.Scheduled),
        "Withdrawn" => rows.Where(row => row.Status == AnnouncementStatus.Withdrawn),
        _ => rows,
    };

    private static IOrderedQueryable<Announcement> Ordered(IQueryable<Announcement> rows, SortState? sort) => (sort?.Active, sort?.Direction) switch
    {
        ("title", "asc") => rows.OrderBy(row => row.Title).ThenBy(row => row.Id),
        ("title", "desc") => rows.OrderByDescending(row => row.Title).ThenByDescending(row => row.Id),
        ("publishAt", "asc") => rows.OrderBy(row => row.PublishAtUtc).ThenBy(row => row.Id),
        ("publishAt", "desc") => rows.OrderByDescending(row => row.PublishAtUtc).ThenByDescending(row => row.Id),
        _ => rows.OrderByDescending(row => row.Id),
    };

    private static AppError? SearchProblem(string? search)
    {
        if (search is not { Length: > Paging.MaxSearchLength })
        {
            return null;
        }

        var message = $"Search must be at most {Paging.MaxSearchLength} characters.";
        return AppError.Validation(message, "search", message);
    }

    private async Task<IReadOnlyList<AudienceTargetDto>> AudienceAsync(Announcement announcement, CancellationToken cancellationToken)
    {
        var targets = announcement.Audience.Select(row => row.Target).ToList();
        var companies = AnnouncementDelivery.IdsOf(targets, AudienceKind.Company);
        var branches = AnnouncementDelivery.IdsOf(targets, AudienceKind.Branch);
        var departments = AnnouncementDelivery.IdsOf(targets, AudienceKind.Department);
        var people = AnnouncementDelivery.IdsOf(targets, AudienceKind.Employee);
        var names = new Dictionary<AudienceTarget, string>();
        if (companies.Count > 0)
        {
            foreach (var row in await read.ToListAsync(read.Query<Company>().Where(c => companies.Contains(c.Id)).Select(c => new { c.Id, c.Name }), cancellationToken))
            {
                names[new AudienceTarget(AudienceKind.Company, row.Id)] = row.Name;
            }
        }

        if (branches.Count > 0)
        {
            foreach (var row in await read.ToListAsync(read.Query<Branch>().Where(b => branches.Contains(b.Id)).Select(b => new { b.Id, b.Name }), cancellationToken))
            {
                names[new AudienceTarget(AudienceKind.Branch, row.Id)] = row.Name;
            }
        }

        if (departments.Count > 0)
        {
            foreach (var row in await read.ToListAsync(read.Query<Department>().Where(d => departments.Contains(d.Id)).Select(d => new { d.Id, d.Name }), cancellationToken))
            {
                names[new AudienceTarget(AudienceKind.Department, row.Id)] = row.Name;
            }
        }

        if (people.Count > 0)
        {
            foreach (var row in await read.ToListAsync(read.Query<Employee>().Where(e => people.Contains(e.Id)).Select(e => new { e.Id, e.FirstName, e.LastName, e.EmployeeCode }), cancellationToken))
            {
                names[new AudienceTarget(AudienceKind.Employee, row.Id)] = $"{row.FirstName} {row.LastName} ({row.EmployeeCode})";
            }
        }

        return [.. targets.OrderBy(target => target.Kind).ThenBy(target => target.Id)
            .Select(target => new AudienceTargetDto(AudienceKindText.Map.ToText(target.Kind), target.Id, names.GetValueOrDefault(target)))];
    }
}
