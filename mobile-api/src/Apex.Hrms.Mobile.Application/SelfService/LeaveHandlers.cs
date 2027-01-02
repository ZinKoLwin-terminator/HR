using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.Balances;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>
/// Reads the caller's own leave applications with their leave type. Drafts are left out: the app has no draft step (it applies and
/// submits at once), so a draft made on the web stays on the web until it is submitted there.
/// </summary>
internal sealed class MobileLeaveReader(IReadModel read, IClock clock)
{
    /// <summary>Separates several document names in the one DocumentName column.</summary>
    public const string DocumentSeparator = "; ";

    public async Task<LeaveRow?> RowAsync(int employeeId, int id, CancellationToken cancellationToken) =>
        await read.FirstOrDefaultAsync(Rows(employeeId).Where(row => row.Id == id), cancellationToken);

    public async Task<MobileLeaveRequestDto?> ByIdAsync(int employeeId, int id, CancellationToken cancellationToken) =>
        await RowAsync(employeeId, id, cancellationToken) is { } row ? ToDto(row) : null;

    public async Task<MobilePage<MobileLeaveRequestDto>> PageAsync(int employeeId, MobilePageRequest page, LeaveStatus? status, CancellationToken cancellationToken)
    {
        var rows = Rows(employeeId);
        if (status is { } wanted)
        {
            rows = rows.Where(row => row.Status == wanted);
        }

        var total = await read.CountAsync(rows, cancellationToken);
        var items = await read.ToListAsync(
            rows.OrderByDescending(row => row.CreatedAtUtc).ThenByDescending(row => row.Id).Skip(page.Skip).Take(page.PageSize),
            cancellationToken);
        return MobilePage.Of([.. items.Select(ToDto)], page.PageNumber, page.PageSize, total);
    }

    /// <summary>Submitted is Pending in the app; the other statuses keep their names.</summary>
    public static string StatusText(LeaveStatus status) => status == LeaveStatus.Submitted ? "Pending" : LeaveStatusText.ToText(status);

    public static bool TryParseStatus(string? text, out LeaveStatus status)
    {
        status = default;
        switch (text?.Trim().ToUpperInvariant())
        {
            case "PENDING":
            case "SUBMITTED":
                status = LeaveStatus.Submitted;
                return true;
            case "APPROVED":
                status = LeaveStatus.Approved;
                return true;
            case "REJECTED":
                status = LeaveStatus.Rejected;
                return true;
            case "CANCELLED":
            case "CANCELED":
                status = LeaveStatus.Cancelled;
                return true;
            default:
                return false;
        }
    }

    private IQueryable<LeaveRow> Rows(int employeeId) =>
        from application in read.Query<LeaveApplication>()
        where application.EmployeeId == employeeId && application.Status != LeaveStatus.Draft
        join type in read.Query<LeaveType>() on application.LeaveTypeId equals type.Id
        select new LeaveRow
        {
            Id = application.Id,
            ApplicationNo = application.ApplicationNo,
            LeaveTypeId = application.LeaveTypeId,
            LeaveTypeName = type.Name,
            Color = type.Color,
            // Drafts are left out above, and only a draft may lack its dates and reason.
            StartDate = application.StartDate ?? DateOnly.MinValue,
            EndDate = application.EndDate ?? DateOnly.MinValue,
            Days = application.Days,
            HalfDay = application.HalfDay,
            HalfDayPeriod = application.HalfDayPeriod,
            Reason = application.Reason ?? string.Empty,
            DocumentName = application.DocumentName,
            Status = application.Status,
            AppliedOn = application.AppliedOn,
            CreatedAtUtc = application.CreatedAtUtc,
            ActionedByName = application.ActionedByName,
            ActionedOn = application.ActionedOn,
            ApproverRemarks = application.ApproverRemarks,
            UnpaidDays = application.UnpaidDays.ToList(),
            RowVersion = application.RowVersion,
        };

    private MobileLeaveRequestDto ToDto(LeaveRow row)
    {
        var decided = row.Status is LeaveStatus.Approved or LeaveStatus.Rejected or LeaveStatus.Cancelled;
        return new MobileLeaveRequestDto(
            MobileIds.Text(row.Id),
            row.ApplicationNo,
            MobileIds.Text(row.LeaveTypeId),
            row.LeaveTypeName,
            string.IsNullOrEmpty(row.Color) ? null : row.Color,
            row.StartDate,
            row.EndDate,
            DayPortion(row),
            row.Days,
            row.Reason,
            StatusText(row.Status),
            AppliedAt(row),
            decided && row.ActionedOn is { } on ? MobileTime.Utc(clock.StartOfDayUtc(on)) : null,
            decided ? row.ActionedByName : null,
            decided ? row.ApproverRemarks : null,
            Attachments(row.DocumentName),
            UnpaidDays(row.UnpaidDays));
    }

    public static IReadOnlyList<MobileUnpaidDayDto> UnpaidDays(IEnumerable<LeaveUnpaidDay> days) =>
        [.. days.OrderBy(day => day.Date).Select(day => new MobileUnpaidDayDto(day.Date, LeaveUnpaidOutcomeText.ToText(day.Outcome), day.Reason))];

    /// <summary>FullDay, FirstHalf (morning), SecondHalf (afternoon), or HalfDay for a half day recorded without its half.</summary>
    private static string DayPortion(LeaveRow row) => !row.HalfDay
        ? "FullDay"
        : row.HalfDayPeriod switch
        {
            HalfDayPeriod.Morning => "FirstHalf",
            HalfDayPeriod.Afternoon => "SecondHalf",
            _ => "HalfDay",
        };

    /// <summary>
    /// The application date is a date (it moves to the day of the submit). When the record was made that same day, its creation
    /// time is the moment; otherwise the start of the application day.
    /// </summary>
    private DateTime AppliedAt(LeaveRow row)
    {
        var dayStart = MobileTime.Utc(clock.StartOfDayUtc(row.AppliedOn));
        var created = MobileTime.Utc(row.CreatedAtUtc);
        return created >= dayStart && created < dayStart.AddDays(1) ? created : dayStart;
    }

    /// <summary>The document names of the application. Only names are kept, so there is nothing to download.</summary>
    private static IReadOnlyList<MobileLeaveAttachmentDto> Attachments(string? documentName) =>
        string.IsNullOrWhiteSpace(documentName)
            ? []
            : [.. documentName
                .Split(DocumentSeparator, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select((name, index) => new MobileLeaveAttachmentDto(MobileIds.Text(index + 1), name, LeaveFiles.ContentTypeOf(name), 0, null))];
}

/// <summary>A leave application with its type, as the database returns it.</summary>
internal sealed class LeaveRow
{
    public int Id { get; init; }

    public string ApplicationNo { get; init; } = string.Empty;

    public int LeaveTypeId { get; init; }

    public string LeaveTypeName { get; init; } = string.Empty;

    public string Color { get; init; } = string.Empty;

    public DateOnly StartDate { get; init; }

    public DateOnly EndDate { get; init; }

    public decimal Days { get; init; }

    public bool HalfDay { get; init; }

    public HalfDayPeriod? HalfDayPeriod { get; init; }

    public string Reason { get; init; } = string.Empty;

    public string? DocumentName { get; init; }

    public LeaveStatus Status { get; init; }

    public DateOnly AppliedOn { get; init; }

    public DateTime CreatedAtUtc { get; init; }

    public string? ActionedByName { get; init; }

    public DateOnly? ActionedOn { get; init; }

    public string? ApproverRemarks { get; init; }

    public IReadOnlyList<LeaveUnpaidDay> UnpaidDays { get; init; } = [];

    public byte[] RowVersion { get; init; } = [];
}

/// <summary>The files the app may send with a leave request (§5): at most 5, of at most 5 MB each, PDF or JPEG or PNG.</summary>
internal static class LeaveFiles
{
    public const int MaxFiles = 5;
    public const long MaxBytes = 5 * 1024 * 1024;

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".pdf"] = "application/pdf",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".png"] = "image/png",
    };

    public static string? ContentTypeOf(string fileName) => ContentTypes.GetValueOrDefault(Path.GetExtension(fileName));

    /// <summary>The cleaned names joined for the DocumentName column, or a validation error.</summary>
    public static Result<string?> DocumentName(IReadOnlyList<LeaveAttachmentInfo> files)
    {
        if (files.Count == 0)
        {
            return Result.Success<string?>(null);
        }

        if (files.Count > MaxFiles)
        {
            return Result.Failure<string?>(MobileErrors.Validation("attachments", $"Attach at most {MaxFiles} files."));
        }

        var names = new List<string>(files.Count);
        foreach (var file in files)
        {
            var name = Path.GetFileName(file.FileName?.Replace('\\', '/') ?? string.Empty).Replace(";", ",", StringComparison.Ordinal).Trim();
            if (name.Length == 0 || ContentTypeOf(name) is null)
            {
                return Result.Failure<string?>(MobileErrors.Validation("attachments", "Attach PDF, JPG or PNG files only."));
            }

            if (file.SizeBytes is <= 0 or > MaxBytes)
            {
                return Result.Failure<string?>(MobileErrors.Validation("attachments", "Each file must be at most 5 MB."));
            }

            names.Add(name);
        }

        var joined = string.Join(MobileLeaveReader.DocumentSeparator, names);
        return joined.Length > LeaveApplicationLimits.DocumentNameMaxLength
            ? Result.Failure<string?>(MobileErrors.Validation("attachments", "The file names are too long. Rename the files and try again."))
            : Result.Success<string?>(joined);
    }
}

/// <summary>The active leave types the caller may apply for (a type limited to one gender is left out for the others).</summary>
internal sealed class GetLeaveTypesHandler(MobileSelf self, IReadModel read) : IUseCase<GetLeaveTypesQuery, IReadOnlyList<MobileLeaveTypeDto>>
{
    public async Task<Result<IReadOnlyList<MobileLeaveTypeDto>>> HandleAsync(GetLeaveTypesQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<IReadOnlyList<MobileLeaveTypeDto>>(own.Error);
        }

        var gender = await read.FirstOrDefaultAsync(
            read.Query<Employee>().Where(employee => employee.Id == own.Value).Select(employee => (Gender?)employee.Gender),
            cancellationToken);
        var types = await read.ToListAsync(
            read.Query<LeaveType>()
                .Where(type => type.Status == RecordStatus.Active && (type.EligibleGender == null || type.EligibleGender == gender))
                .OrderBy(type => type.Name),
            cancellationToken);

        return Result.Success<IReadOnlyList<MobileLeaveTypeDto>>([
            .. types.Select(type => new MobileLeaveTypeDto(
                MobileIds.Text(type.Id),
                type.Name,
                type.Code,
                type.RequiresDocument,
                type.MaxConsecutiveDays > 0 ? type.MaxConsecutiveDays : null,
                string.IsNullOrEmpty(type.Color) ? null : type.Color,
                true)),
        ]);
    }
}

/// <summary>The caller's balances of a year (the current one by default), worked out by the HRMS leave rules.</summary>
internal sealed class GetLeaveBalancesHandler(MobileSelf self, ILeaveBalanceHandler balances, IClock clock) : IUseCase<GetLeaveBalancesQuery, IReadOnlyList<MobileLeaveBalanceDto>>
{
    public async Task<Result<IReadOnlyList<MobileLeaveBalanceDto>>> HandleAsync(GetLeaveBalancesQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<IReadOnlyList<MobileLeaveBalanceDto>>(own.Error);
        }

        var year = request.Year ?? clock.Today.Year;
        var lines = await balances.HandleAsync(own.Value, year, cancellationToken);
        return lines.IsFailure
            ? Result.Failure<IReadOnlyList<MobileLeaveBalanceDto>>(lines.Error)
            : Result.Success<IReadOnlyList<MobileLeaveBalanceDto>>([
                .. lines.Value.Select(line => new MobileLeaveBalanceDto(
                    MobileIds.Text(line.LeaveTypeId),
                    line.Name,
                    year,
                    line.Code,
                    line.Entitled,
                    line.Taken,
                    line.Pending,
                    line.Available,
                    string.IsNullOrEmpty(line.Color) ? null : line.Color)),
            ]);
    }
}

/// <summary>
/// Applies for leave: the HRMS create (a Draft with a server-made number and days) and submit (overlap, supporting document and
/// balance checks) in one step. When the submit is refused the draft is removed again, so a refused request leaves nothing behind.
/// A half day covers a single date: FirstHalf is kept as a morning, SecondHalf as an afternoon, HalfDay without its half.
/// </summary>
internal sealed class ApplyLeaveHandler(
    MobileSelf self,
    ICreateHandler<LeaveApplicationCreateRequest, LeaveApplicationDto> create,
    ICommandHandler<SubmitLeaveCommand, LeaveApplicationDto> submit,
    IDeleteHandler<LeaveApplicationDto> delete,
    MobileLeaveReader reader) : IUseCase<ApplyLeaveCommand, MobileLeaveRequestDto>
{
    public async Task<Result<MobileLeaveRequestDto>> HandleAsync(ApplyLeaveCommand request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileLeaveRequestDto>(own.Error);
        }

        if (Validate(request, out var leaveTypeId, out var halfDay, out var period) is { } invalid)
        {
            return Result.Failure<MobileLeaveRequestDto>(invalid);
        }

        var documentName = LeaveFiles.DocumentName(request.Attachments);
        if (documentName.IsFailure)
        {
            return Result.Failure<MobileLeaveRequestDto>(documentName.Error);
        }

        var created = await create.HandleAsync(
            new LeaveApplicationCreateRequest(
                own.Value,
                leaveTypeId,
                request.StartDate!.Value,
                request.EndDate!.Value,
                halfDay,
                request.Reason ?? string.Empty,
                documentName.Value,
                period is { } half ? HalfDayPeriodText.ToText(half) : null),
            cancellationToken);
        if (created.IsFailure)
        {
            return Result.Failure<MobileLeaveRequestDto>(created.Error);
        }

        var draft = created.Value;
        var submitted = await submit.HandleAsync(new SubmitLeaveCommand(draft.Id, Convert.ToBase64String(draft.RowVersion)), cancellationToken);
        if (submitted.IsFailure)
        {
            await delete.HandleAsync(draft.Id, Convert.ToBase64String(draft.RowVersion), cancellationToken);
            return Result.Failure<MobileLeaveRequestDto>(submitted.Error);
        }

        return await reader.ByIdAsync(own.Value, draft.Id, cancellationToken) is { } saved
            ? Result.Success(saved)
            : Result.Failure<MobileLeaveRequestDto>(MobileIds.NotFound("leave request"));
    }

    private static AppError? Validate(ApplyLeaveCommand request, out int leaveTypeId, out bool halfDay, out HalfDayPeriod? period)
    {
        halfDay = false;
        period = null;
        var errors = new Dictionary<string, string[]>();
        if (!MobileIds.TryParse(request.LeaveTypeId, out leaveTypeId))
        {
            errors["leaveTypeId"] = ["Choose a leave type."];
        }

        if (request.StartDate is null)
        {
            errors["startDate"] = ["Choose the first day of leave."];
        }

        if (request.EndDate is null)
        {
            errors["endDate"] = ["Choose the last day of leave."];
        }

        switch (request.DayPortion?.Trim().ToUpperInvariant())
        {
            case null or "" or "FULLDAY":
                break;
            case "FIRSTHALF":
                halfDay = true;
                period = HalfDayPeriod.Morning;
                break;
            case "SECONDHALF":
                halfDay = true;
                period = HalfDayPeriod.Afternoon;
                break;
            case "HALFDAY":
                halfDay = true;
                break;
            default:
                errors["dayPortion"] = ["Day portion must be FullDay, FirstHalf or SecondHalf."];
                break;
        }

        if (string.IsNullOrWhiteSpace(request.Reason))
        {
            errors["reason"] = ["Enter a reason."];
        }

        return errors.Count == 0 ? null : AppError.Validation("The leave request is not valid.", errors);
    }
}

/// <summary>The days that may become unpaid because of a request that is not sent yet; the caller's undecided requests count too.</summary>
internal sealed class GetUnpaidDaysPreviewHandler(MobileSelf self, IUnpaidLeavePreviewHandler preview) : IUseCase<GetUnpaidDaysPreviewQuery, IReadOnlyList<UnpaidLeavePreviewDto>>
{
    public async Task<Result<IReadOnlyList<UnpaidLeavePreviewDto>>> HandleAsync(GetUnpaidDaysPreviewQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<IReadOnlyList<UnpaidLeavePreviewDto>>(own.Error);
        }

        if (!MobileIds.TryParse(request.LeaveTypeId, out var leaveTypeId))
        {
            return Result.Failure<IReadOnlyList<UnpaidLeavePreviewDto>>(MobileErrors.Validation("leaveTypeId", "Choose a leave type."));
        }

        var halfDay = !string.IsNullOrWhiteSpace(request.DayPortion) && !string.Equals(request.DayPortion.Trim(), "FullDay", StringComparison.OrdinalIgnoreCase);
        return await preview.ForRequestAsync(
            new UnpaidLeavePreviewRequest(own.Value, leaveTypeId, request.StartDate, request.EndDate, halfDay),
            cancellationToken);
    }
}

/// <summary>Until when a request that is not sent yet may be sent, by the rule that the submit checks.</summary>
internal sealed class GetLeaveDeadlineHandler(MobileSelf self, ILeaveDeadlinePreviewHandler preview) : IUseCase<GetLeaveDeadlineQuery, MobileLeaveDeadlineDto>
{
    public async Task<Result<MobileLeaveDeadlineDto>> HandleAsync(GetLeaveDeadlineQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileLeaveDeadlineDto>(own.Error);
        }

        if (!MobileIds.TryParse(request.LeaveTypeId, out var leaveTypeId))
        {
            return Result.Failure<MobileLeaveDeadlineDto>(MobileErrors.Validation("leaveTypeId", "Choose a leave type."));
        }

        // Only the second half starts later than the day.
        HalfDayPeriod? half = string.Equals(request.DayPortion?.Trim(), "SecondHalf", StringComparison.OrdinalIgnoreCase) ? HalfDayPeriod.Afternoon : null;
        var found = await preview.HandleAsync(
            new LeaveDeadlinePreviewRequest(own.Value, leaveTypeId, request.StartDate, request.EndDate, half), cancellationToken);
        if (found.IsFailure)
        {
            return Result.Failure<MobileLeaveDeadlineDto>(found.Error);
        }

        return Result.Success(found.Value.ApplyBefore is { } before
            ? new MobileLeaveDeadlineDto(DateOnly.FromDateTime(before), before.ToString("HH:mm", CultureInfo.InvariantCulture), found.Value.IsTooLate)
            : new MobileLeaveDeadlineDto(null, null, false));
    }
}

internal sealed class GetLeaveRequestsHandler(MobileSelf self, MobileLeaveReader reader) : IUseCase<GetLeaveRequestsQuery, MobilePage<MobileLeaveRequestDto>>
{
    public async Task<Result<MobilePage<MobileLeaveRequestDto>>> HandleAsync(GetLeaveRequestsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobilePage<MobileLeaveRequestDto>>(own.Error);
        }

        LeaveStatus? status = null;
        if (!string.IsNullOrWhiteSpace(request.Status))
        {
            if (!MobileLeaveReader.TryParseStatus(request.Status, out var parsed))
            {
                return Result.Failure<MobilePage<MobileLeaveRequestDto>>(
                    MobileErrors.Validation("status", "Status must be Pending, Approved, Rejected or Cancelled."));
            }

            status = parsed;
        }

        return Result.Success(await reader.PageAsync(own.Value, request.Page, status, cancellationToken));
    }
}

internal sealed class GetLeaveRequestHandler(MobileSelf self, MobileLeaveReader reader) : IUseCase<GetLeaveRequestQuery, MobileLeaveRequestDto>
{
    public async Task<Result<MobileLeaveRequestDto>> HandleAsync(GetLeaveRequestQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileLeaveRequestDto>(own.Error);
        }

        return MobileIds.TryParse(request.Id, out var id) && await reader.ByIdAsync(own.Value, id, cancellationToken) is { } found
            ? Result.Success(found)
            : Result.Failure<MobileLeaveRequestDto>(MobileIds.NotFound("leave request"));
    }
}

/// <summary>
/// Cancels a request through the HRMS cancel rule: a pending request, or approved leave that has not started. The app holds no row
/// version, so the current one is read first.
/// </summary>
internal sealed class CancelLeaveRequestHandler(
    MobileSelf self,
    MobileLeaveReader reader,
    ICommandHandler<CancelLeaveCommand, LeaveApplicationDto> cancel) : IUseCase<CancelLeaveRequestCommand, MobileLeaveRequestDto>
{
    public async Task<Result<MobileLeaveRequestDto>> HandleAsync(CancelLeaveRequestCommand request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileLeaveRequestDto>(own.Error);
        }

        if (!MobileIds.TryParse(request.Id, out var id) || await reader.RowAsync(own.Value, id, cancellationToken) is not { } row)
        {
            return Result.Failure<MobileLeaveRequestDto>(MobileIds.NotFound("leave request"));
        }

        var cancelled = await cancel.HandleAsync(new CancelLeaveCommand(id, Convert.ToBase64String(row.RowVersion), null), cancellationToken);
        if (cancelled.IsFailure)
        {
            return Result.Failure<MobileLeaveRequestDto>(cancelled.Error);
        }

        return await reader.ByIdAsync(own.Value, id, cancellationToken) is { } saved
            ? Result.Success(saved)
            : Result.Failure<MobileLeaveRequestDto>(MobileIds.NotFound("leave request"));
    }
}
