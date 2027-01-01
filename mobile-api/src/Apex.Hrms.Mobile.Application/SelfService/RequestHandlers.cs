using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>The body of a new adjustment request: the employee is always the caller.</summary>
public sealed record MobileAdjustmentBody(DateOnly Date, TimeOnly? RequestedCheckIn, TimeOnly? RequestedCheckOut, string? Reason);

public sealed record MobileOvertimeBody(DateOnly Date, TimeOnly StartTime, TimeOnly EndTime, string? Reason);

public sealed record GetMyAdjustmentsQuery(MobilePageRequest Page);

public sealed record CreateMyAdjustmentCommand(MobileAdjustmentBody Body);

public sealed record GetMyOvertimeQuery(MobilePageRequest Page);

/// <summary>What the caller's overtime policy of a date (today when left out) allows and offers.</summary>
public sealed record GetMyOvertimeLimitsQuery(DateOnly? Date);

public sealed record CreateMyOvertimeCommand(MobileOvertimeBody Body);

public sealed record GetMyHolidaysQuery(int? Year);

public sealed record MobileHolidayDto(DateOnly Date, string Name, string Type);

public sealed record GetMyScheduleQuery(DateOnly? WeekStart);

/// <summary>A week of the caller. <c>Days</c> is empty for somebody the roster does not list (no longer employed).</summary>
public sealed record MobileScheduleDto(DateOnly WeekStart, IReadOnlyList<ScheduleCellDto> Days, IReadOnlyList<ScheduleShiftDto> Shifts);

public sealed record GetMyDocumentsQuery;

/// <summary>A document HR registered for the caller. The HRMS keeps the details only, not the file.</summary>
public sealed record MobileDocumentDto(string Type, string Title, string FileName, DateOnly UploadedOn, DateOnly? ExpiryDate);

internal sealed class GetMyAdjustmentsHandler(MobileSelf self, IQueryHandler<AdjustmentDto, AdjustmentFilter> query)
    : IUseCase<GetMyAdjustmentsQuery, MobilePage<AdjustmentDto>>
{
    public async Task<Result<MobilePage<AdjustmentDto>>> HandleAsync(GetMyAdjustmentsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        return own.IsFailure
            ? Result.Failure<MobilePage<AdjustmentDto>>(own.Error)
            : MobileLists.Page(request.Page, await query.HandleAsync(MobileLists.Newest(request.Page, new AdjustmentFilter(own.Value)), cancellationToken));
    }
}

/// <summary>An employee may ask for a correction only to a day of the current month.</summary>
internal sealed class CreateMyAdjustmentHandler(MobileSelf self, ICreateHandler<AdjustmentCreateRequest, AdjustmentDto> create, IClock clock)
    : IUseCase<CreateMyAdjustmentCommand, AdjustmentDto>
{
    public async Task<Result<AdjustmentDto>> HandleAsync(CreateMyAdjustmentCommand request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        var body = request.Body;
        if (own.IsSuccess && (body.Date.Year != clock.Today.Year || body.Date.Month != clock.Today.Month))
        {
            return Result.Failure<AdjustmentDto>(MobileErrors.Validation("date", "A correction can only be asked for a day of the current month."));
        }

        return own.IsFailure
            ? Result.Failure<AdjustmentDto>(own.Error)
            : await create.HandleAsync(
                new AdjustmentCreateRequest(own.Value, body.Date, body.RequestedCheckIn, body.RequestedCheckOut, null, body.Reason ?? string.Empty),
                cancellationToken);
    }
}

internal sealed class GetMyOvertimeHandler(MobileSelf self, IQueryHandler<OvertimeDto, OvertimeFilter> query)
    : IUseCase<GetMyOvertimeQuery, MobilePage<OvertimeDto>>
{
    public async Task<Result<MobilePage<OvertimeDto>>> HandleAsync(GetMyOvertimeQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        return own.IsFailure
            ? Result.Failure<MobilePage<OvertimeDto>>(own.Error)
            : MobileLists.Page(request.Page, await query.HandleAsync(MobileLists.Newest(request.Page, new OvertimeFilter(own.Value)), cancellationToken));
    }
}

internal sealed class GetMyOvertimeLimitsHandler(MobileSelf self, IOvertimeLimitsHandler limits, IClock clock)
    : IUseCase<GetMyOvertimeLimitsQuery, OvertimeLimitsDto>
{
    public async Task<Result<OvertimeLimitsDto>> HandleAsync(GetMyOvertimeLimitsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        return own.IsFailure
            ? Result.Failure<OvertimeLimitsDto>(own.Error)
            : await limits.HandleAsync(own.Value, request.Date ?? clock.Today, cancellationToken);
    }
}

internal sealed class CreateMyOvertimeHandler(MobileSelf self, ICreateHandler<OvertimeCreateRequest, OvertimeDto> create)
    : IUseCase<CreateMyOvertimeCommand, OvertimeDto>
{
    public async Task<Result<OvertimeDto>> HandleAsync(CreateMyOvertimeCommand request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        var body = request.Body;
        return own.IsFailure
            ? Result.Failure<OvertimeDto>(own.Error)
            : await create.HandleAsync(
                new OvertimeCreateRequest(own.Value, body.Date, body.StartTime, body.EndTime, body.Reason ?? string.Empty),
                cancellationToken);
    }
}

/// <summary>The holidays of a year that apply to the caller: those for every company and those for theirs.</summary>
internal sealed class GetMyHolidaysHandler(MobileSelf self, IReadModel read, IClock clock)
    : IUseCase<GetMyHolidaysQuery, IReadOnlyList<MobileHolidayDto>>
{
    public async Task<Result<IReadOnlyList<MobileHolidayDto>>> HandleAsync(GetMyHolidaysQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<IReadOnlyList<MobileHolidayDto>>(own.Error);
        }

        var year = request.Year ?? clock.Today.Year;
        if (year is < 2000 or > 2100)
        {
            return Result.Failure<IReadOnlyList<MobileHolidayDto>>(MobileErrors.Validation("year", "Year must be between 2000 and 2100."));
        }

        var employeeId = own.Value;
        var companyId = await read.FirstOrDefaultAsync(
            read.Query<Employee>().Where(employee => employee.Id == employeeId).Select(employee => (int?)employee.CompanyId),
            cancellationToken) ?? 0;
        var first = new DateOnly(year, 1, 1);
        var last = new DateOnly(year, 12, 31);
        var holidays = await read.ToListAsync(
            read.Query<Holiday>()
                .Where(Holiday.AppliesTo(companyId))
                .Where(holiday => holiday.Date >= first && holiday.Date <= last)
                .OrderBy(holiday => holiday.Date)
                .Select(holiday => new { holiday.Date, holiday.Name, holiday.Type }),
            cancellationToken);
        return Result.Success<IReadOnlyList<MobileHolidayDto>>([.. holidays.Select(h => new MobileHolidayDto(h.Date, h.Name, h.Type.ToString()))]);
    }
}

internal sealed class GetMyScheduleHandler(MobileSelf self, IWorkScheduleHandler schedule, IClock clock)
    : IUseCase<GetMyScheduleQuery, MobileScheduleDto>
{
    public async Task<Result<MobileScheduleDto>> HandleAsync(GetMyScheduleQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileScheduleDto>(own.Error);
        }

        // The week from its Monday.
        var day = request.WeekStart ?? clock.Today;
        var start = day.AddDays(-(((int)day.DayOfWeek + 6) % 7));
        var week = await schedule.HandleAsync(new WorkScheduleRequest(start), cancellationToken);
        return week.IsFailure
            ? Result.Failure<MobileScheduleDto>(week.Error)
            : Result.Success(new MobileScheduleDto(
                start,
                week.Value.Rows.FirstOrDefault(row => row.EmployeeId == own.Value)?.Cells ?? [],
                week.Value.Shifts));
    }
}

internal sealed class GetMyDocumentsHandler(MobileSelf self, IReadModel read) : IUseCase<GetMyDocumentsQuery, IReadOnlyList<MobileDocumentDto>>
{
    public async Task<Result<IReadOnlyList<MobileDocumentDto>>> HandleAsync(GetMyDocumentsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<IReadOnlyList<MobileDocumentDto>>(own.Error);
        }

        var employeeId = own.Value;
        var documents = await read.ToListAsync(
            read.Query<EmployeeDocument>().Where(document => document.EmployeeId == employeeId).OrderByDescending(document => document.UploadedOn).ThenByDescending(document => document.Id),
            cancellationToken);
        return Result.Success<IReadOnlyList<MobileDocumentDto>>(
            [.. documents.Select(d => new MobileDocumentDto(DocumentTypeText.ToText(d.Type), d.Title, d.FileName, d.UploadedOn, d.ExpiryDate))]);
    }
}

internal static class MobileLists
{
    public static PageRequest<TFilter> Newest<TFilter>(MobilePageRequest page, TFilter filter) =>
        new(page.PageNumber - 1, page.PageSize, new SortState("id", "desc"), null, filter);

    /// <summary>A shared page as the app's. The shared queries clamp a page past the end to the last one; the app asked for nothing there.</summary>
    public static Result<MobilePage<T>> Page<T>(MobilePageRequest asked, Result<PagedResult<T>> result)
    {
        if (result.IsFailure)
        {
            return Result.Failure<MobilePage<T>>(result.Error);
        }

        var page = result.Value;
        return Result.Success(MobilePage.Of(page.PageIndex == asked.PageNumber - 1 ? page.Items : [], asked.PageNumber, asked.PageSize, page.Total));
    }
}
