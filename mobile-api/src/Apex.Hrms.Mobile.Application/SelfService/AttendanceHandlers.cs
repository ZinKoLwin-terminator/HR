using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>
/// Reads the caller's own attendance records with the times of their shift, and shapes them for the app: local times of the
/// business time zone become UTC instants (a check-out after midnight of a night shift falls on the next day).
/// </summary>
internal sealed class MobileAttendanceReader(IReadModel read, IClock clock)
{
    public async Task<MobileAttendanceRecordDto?> ByIdAsync(int employeeId, int id, CancellationToken cancellationToken) =>
        (await read.FirstOrDefaultAsync(Rows(employeeId).Where(row => row.Id == id), cancellationToken)) is { } row ? ToDto(row) : null;

    /// <summary>
    /// Today's record; before any punch today, yesterday's night-shift record that is still open (its check-out is due today).
    /// </summary>
    public async Task<MobileAttendanceRecordDto?> TodayAsync(int employeeId, CancellationToken cancellationToken)
    {
        var today = clock.Today;
        var yesterday = today.AddDays(-1);
        var rows = await read.ToListAsync(Rows(employeeId).Where(row => row.Date == today || row.Date == yesterday), cancellationToken);
        var current = rows.FirstOrDefault(row => row.Date == today)
            ?? rows.FirstOrDefault(row => row.Date == yesterday && row.IsNightShift && row.CheckIn != null && row.CheckOut == null);
        return current is null ? null : ToDto(current);
    }

    public async Task<MobilePage<MobileAttendanceRecordDto>> PageAsync(
        int employeeId,
        MobilePageRequest page,
        DateOnly? from,
        DateOnly? to,
        CancellationToken cancellationToken)
    {
        var rows = Rows(employeeId);
        if (from is { } start)
        {
            rows = rows.Where(row => row.Date >= start);
        }

        if (to is { } end)
        {
            rows = rows.Where(row => row.Date <= end);
        }

        var total = await read.CountAsync(rows, cancellationToken);
        var items = await read.ToListAsync(
            rows.OrderByDescending(row => row.Date).ThenByDescending(row => row.Id).Skip(page.Skip).Take(page.PageSize),
            cancellationToken);
        return MobilePage.Of([.. items.Select(ToDto)], page.PageNumber, page.PageSize, total);
    }

    public Task<List<AttendanceRow>> BetweenAsync(int employeeId, DateOnly from, DateOnly to, CancellationToken cancellationToken) =>
        read.ToListAsync(Rows(employeeId).Where(row => row.Date >= from && row.Date <= to), cancellationToken);

    /// <summary>Present and Late are Present (a late day says so with IsLateArrival); a weekend is WeeklyOff.</summary>
    public static string StatusText(AttendanceStatus status) => status switch
    {
        AttendanceStatus.Present or AttendanceStatus.Late => "Present",
        AttendanceStatus.HalfDay => "HalfDay",
        AttendanceStatus.OnLeave => "OnLeave",
        AttendanceStatus.Holiday => "Holiday",
        AttendanceStatus.Weekend => "WeeklyOff",
        _ => "Absent",
    };

    private IQueryable<AttendanceRow> Rows(int employeeId) =>
        from record in read.Query<AttendanceRecord>()
        where record.EmployeeId == employeeId
        join shift in read.Query<Shift>() on record.ShiftId equals (int?)shift.Id into shifts
        from shift in shifts.DefaultIfEmpty()
        select new AttendanceRow
        {
            Id = record.Id,
            Date = record.Date,
            Status = record.Status,
            CheckIn = record.CheckIn,
            CheckOut = record.CheckOut,
            WorkedMinutes = record.WorkedMinutes,
            LateMinutes = record.LateMinutes,
            EarlyLeaveMinutes = record.EarlyLeaveMinutes,
            OvertimeMinutes = record.OvertimeMinutes,
            Remarks = record.Remarks,
            ShiftStart = shift == null ? null : shift.StartTime,
            ShiftEnd = shift == null ? null : shift.EndTime,
            IsNightShift = shift != null && shift.IsNightShift,
        };

    private MobileAttendanceRecordDto ToDto(AttendanceRow row)
    {
        var checkIn = MobileTime.At(clock, row.Date, row.CheckIn);
        DateTime? checkOut = null;
        if (row.CheckOut is { } outTime)
        {
            var outDate = row.CheckIn is { } inTime && outTime < inTime ? row.Date.AddDays(1) : row.Date;
            checkOut = MobileTime.At(clock, outDate, outTime);
        }

        var shiftStart = MobileTime.At(clock, row.Date, row.ShiftStart);
        DateTime? shiftEnd = null;
        if (row.ShiftEnd is { } end)
        {
            var endDate = row.ShiftStart is { } start && end <= start ? row.Date.AddDays(1) : row.Date;
            shiftEnd = MobileTime.At(clock, endDate, end);
        }

        return new MobileAttendanceRecordDto(
            MobileIds.Text(row.Id),
            row.Date,
            StatusText(row.Status),
            checkIn,
            checkOut,
            shiftStart,
            shiftEnd,
            row.LateMinutes > 0,
            row.LateMinutes,
            row.EarlyLeaveMinutes > 0,
            row.EarlyLeaveMinutes,
            row.CheckOut is null ? null : row.WorkedMinutes,
            row.OvertimeMinutes,
            string.IsNullOrWhiteSpace(row.Remarks) ? null : row.Remarks);
    }
}

/// <summary>An attendance record with the times of its shift, as the database returns it (member-initialised, so EF can filter on it).</summary>
internal sealed class AttendanceRow
{
    public int Id { get; init; }

    public DateOnly Date { get; init; }

    public AttendanceStatus Status { get; init; }

    public TimeOnly? CheckIn { get; init; }

    public TimeOnly? CheckOut { get; init; }

    public int WorkedMinutes { get; init; }

    public int LateMinutes { get; init; }

    public int EarlyLeaveMinutes { get; init; }

    public int OvertimeMinutes { get; init; }

    public string? Remarks { get; init; }

    public TimeOnly? ShiftStart { get; init; }

    public TimeOnly? ShiftEnd { get; init; }

    public bool IsNightShift { get; init; }
}

internal sealed class GetTodayAttendanceHandler(MobileSelf self, MobileAttendanceReader reader) : IUseCase<GetTodayAttendanceQuery, TodayAttendance>
{
    public async Task<Result<TodayAttendance>> HandleAsync(GetTodayAttendanceQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        return own.IsFailure
            ? Result.Failure<TodayAttendance>(own.Error)
            : Result.Success(new TodayAttendance(await reader.TodayAsync(own.Value, cancellationToken)));
    }
}

/// <summary>
/// A check-in or check-out through the HRMS punch rules (<see cref="IPunchHandler"/>): the server stamps the date and time, one
/// check-in a day, a check-out only after it, no punch on approved leave. A second check-in is 409 with the time of the first.
/// </summary>
internal sealed class PunchAttendanceHandler(MobileSelf self, IPunchHandler punch, MobileAttendanceReader reader) : IUseCase<PunchAttendanceCommand, MobileAttendanceRecordDto>
{
    public async Task<Result<MobileAttendanceRecordDto>> HandleAsync(PunchAttendanceCommand request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileAttendanceRecordDto>(own.Error);
        }

        var kind = PunchKindText.ToText(request.IsCheckIn ? PunchKind.CheckIn : PunchKind.CheckOut);
        var punched = await punch.HandleAsync(new PunchRequest(own.Value, kind, request.Location, request.Place), PunchChannel.Mobile, cancellationToken);
        if (punched.IsFailure)
        {
            return Result.Failure<MobileAttendanceRecordDto>(punched.Error);
        }

        return await reader.ByIdAsync(own.Value, punched.Value.Id, cancellationToken) is { } record
            ? Result.Success(record)
            : Result.Failure<MobileAttendanceRecordDto>(MobileIds.NotFound("attendance record"));
    }
}

/// <summary>The location mode of the caller's branch in the words of the app.</summary>
internal sealed class GetPunchLocationPolicyHandler(MobileSelf self, IPunchLocationPolicyHandler policy) : IUseCase<GetPunchLocationPolicyQuery, MobileLocationPolicyDto>
{
    public async Task<Result<MobileLocationPolicyDto>> HandleAsync(GetPunchLocationPolicyQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileLocationPolicyDto>(own.Error);
        }

        var found = await policy.HandleAsync(cancellationToken);
        if (found.IsFailure)
        {
            return Result.Failure<MobileLocationPolicyDto>(found.Error);
        }

        var policyText = GeofenceModeText.Parse(found.Value.Mode) switch
        {
            GeofenceMode.Enforce => "required",
            GeofenceMode.Monitor => "optional",
            _ => "disabled",
        };
        return Result.Success(new MobileLocationPolicyDto(policyText, found.Value.MaxAccuracyMeters, found.Value.Sites, found.Value.Places ?? []));
    }
}

internal sealed class GetAttendanceHistoryHandler(MobileSelf self, MobileAttendanceReader reader) : IUseCase<GetAttendanceHistoryQuery, MobilePage<MobileAttendanceRecordDto>>
{
    public async Task<Result<MobilePage<MobileAttendanceRecordDto>>> HandleAsync(GetAttendanceHistoryQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobilePage<MobileAttendanceRecordDto>>(own.Error);
        }

        if (request.FromDate is { } from && request.ToDate is { } to && to < from)
        {
            return Result.Failure<MobilePage<MobileAttendanceRecordDto>>(MobileErrors.Validation("toDate", "The end date cannot be before the start date."));
        }

        return Result.Success(await reader.PageAsync(own.Value, request.Page, request.FromDate, request.ToDate, cancellationToken));
    }
}

internal sealed class GetAttendanceRecordHandler(MobileSelf self, MobileAttendanceReader reader) : IUseCase<GetAttendanceRecordQuery, MobileAttendanceRecordDto>
{
    public async Task<Result<MobileAttendanceRecordDto>> HandleAsync(GetAttendanceRecordQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileAttendanceRecordDto>(own.Error);
        }

        // Another employee's record looks exactly like a missing one.
        return MobileIds.TryParse(request.Id, out var id) && await reader.ByIdAsync(own.Value, id, cancellationToken) is { } record
            ? Result.Success(record)
            : Result.Failure<MobileAttendanceRecordDto>(MobileIds.NotFound("attendance record"));
    }
}

/// <summary>
/// The month in figures. Working days are the days of the month that are neither a weekend day (<c>Business:WeekendDays</c>) nor a
/// holiday that applies to the caller's company (one for every company or for theirs), as leave counts them; the other figures come from the caller's records of the month. Present counts Present, Late and
/// Half Day.
/// </summary>
internal sealed class GetAttendanceSummaryHandler(
    MobileSelf self,
    MobileAttendanceReader reader,
    IReadModel read,
    IBusinessWeek week,
    IClock clock) : IUseCase<GetAttendanceSummaryQuery, MobileAttendanceSummaryDto>
{
    public async Task<Result<MobileAttendanceSummaryDto>> HandleAsync(GetAttendanceSummaryQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileAttendanceSummaryDto>(own.Error);
        }

        var year = request.Year ?? clock.Today.Year;
        var month = request.Month ?? clock.Today.Month;
        if (year is < 2000 or > 2100)
        {
            return Result.Failure<MobileAttendanceSummaryDto>(MobileErrors.Validation("year", "Year must be between 2000 and 2100."));
        }

        if (month is < 1 or > 12)
        {
            return Result.Failure<MobileAttendanceSummaryDto>(MobileErrors.Validation("month", "Month must be between 1 and 12."));
        }

        var first = new DateOnly(year, month, 1);
        var last = first.AddMonths(1).AddDays(-1);
        var rows = await reader.BetweenAsync(own.Value, first, last, cancellationToken);
        var employeeId = own.Value;
        var companyId = await read.FirstOrDefaultAsync(
            read.Query<Employee>().Where(employee => employee.Id == employeeId).Select(employee => (int?)employee.CompanyId),
            cancellationToken) ?? 0;
        var holidays = await read.ToListAsync(
            read.Query<Holiday>()
                .Where(Holiday.AppliesTo(companyId))
                .Where(holiday => holiday.Date >= first && holiday.Date <= last)
                .Select(holiday => holiday.Date),
            cancellationToken);

        return Result.Success(new MobileAttendanceSummaryDto(
            year,
            month,
            WorkingDays.Count(first, last, week.WeekendDays, holidays.ToHashSet()),
            rows.Count(row => row.Status is AttendanceStatus.Present or AttendanceStatus.Late or AttendanceStatus.HalfDay),
            rows.Count(row => row.Status == AttendanceStatus.Absent),
            rows.Count(row => row.Status == AttendanceStatus.OnLeave),
            rows.Count(row => row.Status == AttendanceStatus.Holiday),
            rows.Count(row => row.LateMinutes > 0),
            rows.Count(row => row.EarlyLeaveMinutes > 0),
            rows.Sum(row => row.WorkedMinutes),
            rows.Sum(row => row.OvertimeMinutes)));
    }
}
