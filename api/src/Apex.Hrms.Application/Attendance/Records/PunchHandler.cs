using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Attendance.Records;

public interface IPunchHandler
{
    /// <param name="channel">The application the punch came from: the host says so, never the request.</param>
    Task<Result<AttendanceRecordDto>> HandleAsync(PunchRequest request, PunchChannel channel, CancellationToken cancellationToken);

    /// <summary>A punch from the web application.</summary>
    Task<Result<AttendanceRecordDto>> HandleAsync(PunchRequest request, CancellationToken cancellationToken) =>
        HandleAsync(request, PunchChannel.Web, cancellationToken);
}

/// <summary>
/// Records a check-in or check-out. The server decides the date and the time: today and now in the business time zone,
/// never a value from the client. The first punch of a day creates the record of that day; the day's record is then
/// updated by the next punch. Rules, in order:
/// <list type="bullet">
/// <item>The caller may punch only for the employee linked to the account (an account with no linked employee, such as the built-in administrator, may punch only for another employee when its role is in the "All" attendance tier).</item>
/// <item>The employee exists and has not left.</item>
/// <item>A day of approved (whole-day) leave cannot be punched; a holiday or a day off (a weekday the shift does not work, or a rotation's days off) is punched as work on a day off.</item>
/// <item>The shift of the day comes from the employee's schedule (<see cref="ShiftSchedule"/>); on a rotation's days off it is the employee's current (representative) shift.</item>
/// <item>On an overnight shift, a check-in after midnight and before the end is for the night before, like the check-out that closes it.</item>
/// <item>Check-in once a day; check-out only after a check-in, once, and after the check-in time unless the shift is a night shift.</item>
/// <item>Where the employee's branch checks locations, the position is checked and logged (<see cref="PunchGeofence"/>); a refused check-in is logged too. Not when an account with no linked employee punches for somebody.</item>
/// </list>
/// </summary>
internal sealed class PunchHandler(
    IRepository<Employee> employees,
    IRepository<LeaveApplication> leave,
    IRepository<AttendanceRecord> records,
    IRepository<PunchLocation> locations,
    PunchGeofence geofence,
    AttendanceLookup lookup,
    ShiftScheduleLoader schedules,
    OvertimePolicyLookup policies,
    IClock clock,
    ICurrentUser user,
    SelfService self,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    AttendanceRecordMapping mapper) : IPunchHandler
{
    public async Task<Result<AttendanceRecordDto>> HandleAsync(PunchRequest request, PunchChannel channel, CancellationToken cancellationToken)
    {
        if (user is not { IsAuthenticated: true, UserId: not null })
        {
            return Result.Failure<AttendanceRecordDto>(AppError.Unauthorized("Sign in to record attendance."));
        }

        var invalid = Validate(request, out var kind);
        if (invalid is not null)
        {
            return Result.Failure<AttendanceRecordDto>(invalid);
        }

        if (user.EmployeeId is { } own && own != request.EmployeeId)
        {
            return Result.Failure<AttendanceRecordDto>(AppError.Forbidden("You can only record your own attendance."));
        }

        if (user.EmployeeId is null)
        {
            var allowed = self.EnsureCanActFor("attendance", request.EmployeeId);
            if (allowed.IsFailure)
            {
                return Result.Failure<AttendanceRecordDto>(allowed.Error);
            }
        }

        var employee = await employees.FindAsync(request.EmployeeId, cancellationToken);
        if (employee is null)
        {
            return Result.Failure<AttendanceRecordDto>(AppError.NotFound($"Employee #{request.EmployeeId} was not found."));
        }

        if (employee.HasLeft)
        {
            return Result.Failure<AttendanceRecordDto>(AppError.Conflict("This employee has left and cannot record attendance."));
        }

        var today = clock.Today;
        var now = clock.TimeNow;

        // The scheduled day comes from the shift timeline (a fixed shift, a rotation step or none). The rows up to today also
        // cover yesterday, for a night shift that started then.
        var schedule = await schedules.LoadAsync(employee.Id, today, cancellationToken);
        var shift = await ShiftOfDayAsync(schedule.DayOf(employee, today), employee, cancellationToken);
        if (shift is null)
        {
            return Result.Failure<AttendanceRecordDto>(AppError.Conflict("No shift exists yet. Create a shift before recording attendance."));
        }

        var workDate = today;
        var openShift = shift;
        var record = await lookup.RecordOfAsync(employee.Id, today, cancellationToken);
        if (kind == PunchKind.CheckIn)
        {
            // An overnight shift belongs to the day it starts: a check-in after midnight, before the shift ends, is for the
            // night before. Dated today, it would also block tonight's check-in. Yesterday's shift is that of its record, else the
            // one its schedule gives (a rotation's days off have none).
            var night = await lookup.RecordOfAsync(employee.Id, today.AddDays(-1), cancellationToken);
            Shift? nightShift;
            if (night?.ShiftId is { } nightShiftId)
            {
                nightShift = nightShiftId == shift.Id ? shift : await lookup.ShiftForAsync(nightShiftId, cancellationToken) ?? shift;
            }
            else
            {
                var yesterday = schedule.DayOf(employee, today.AddDays(-1));
                nightShift = yesterday.IsRotationOff ? null : await ShiftOfDayAsync(yesterday, employee, cancellationToken);
            }

            if (nightShift is not null && nightShift.Rules.EndsNextDay && now < nightShift.EndTime)
            {
                workDate = today.AddDays(-1);
                record = night;
                openShift = nightShift;
            }
        }

        if (record is null && kind == PunchKind.CheckOut)
        {
            // A night shift that started yesterday ends after midnight: that check-out closes yesterday's open record.
            var previous = await lookup.RecordOfAsync(employee.Id, today.AddDays(-1), cancellationToken);
            if (previous is { CheckIn: not null, CheckOut: null }
                && await lookup.ShiftForAsync(previous.ShiftId, cancellationToken) is { IsNightShift: true })
            {
                record = previous;
            }
        }

        // An existing record keeps the shift it was opened with, so a later change of the employee's shift does not
        // change how the day is judged.
        var punchShift = record?.ShiftId is { } recordShiftId && recordShiftId != openShift.Id
            ? await lookup.ShiftForAsync(recordShiftId, cancellationToken) ?? openShift
            : openShift;
        workDate = record?.Date ?? workDate;

        // A rotation's step decides whether the day is worked (its days off count as a weekly day off: Weekend); otherwise the
        // weekdays of the shift the day is judged by, as before rotations.
        var workDay = schedule.DayOf(employee, workDate);
        var calendarDay = await lookup.CalendarDayAsync(
            employee.CompanyId,
            workDay.WorksWith(punchShift, workDate) ?? workDay.IsWorkDay,
            workDate,
            cancellationToken);
        var leaveHalf = await lookup.LeaveHalfAsync(employee.Id, workDate, cancellationToken);
        var isNew = record is null;
        if (record is null)
        {
            if (await IsOnLeaveAsync(employee.Id, workDate, cancellationToken))
            {
                return Result.Failure<AttendanceRecordDto>(AppError.Conflict("You are on approved leave on this day."));
            }

            record = AttendanceRecord.Open(employee.Id, workDate, openShift.Id, calendarDay ?? AttendanceStatus.Absent);
        }

        // Before the record changes, so logging a refused attempt saves nothing else. A check-in that cannot happen anyway
        // (already checked in, on leave) is left to the record's own rules.
        var check = user.EmployeeId is null || (kind == PunchKind.CheckIn && !record.CanCheckIn)
            ? null
            : await geofence.CheckAsync(employee, kind, channel, Coordinates(request.Location), cancellationToken);
        if (check is { Refusal: { } refusal })
        {
            locations.Add(check.Entry);
            await unitOfWork.SaveChangesAsync(cancellationToken);
            return Result.Failure<AttendanceRecordDto>(refusal);
        }

        var source = channel == PunchChannel.Mobile ? AttendanceSource.Mobile : AttendanceSource.Web;
        var rules = await policies.RulesAsync(punchShift, employee, record.Date, cancellationToken);
        var punched = record.Punch(kind, now, rules, calendarDay, source, leaveHalf);
        if (punched.IsFailure)
        {
            return Result.Failure<AttendanceRecordDto>(punched.Error);
        }

        if (check is not null)
        {
            locations.Add(check.Entry);
        }

        if (isNew)
        {
            records.Add(record);
        }

        activity.Record(
            mapper.ActivityCategory,
            ActivityMessages.Punch(employee.EmployeeCode, kind == PunchKind.CheckIn, now));

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<AttendanceRecordDto>(saved.Error)
            : Result.Success(mapper.ToDto(record));
    }

    private static AppError? Validate(PunchRequest request, out PunchKind kind)
    {
        kind = default;
        if (request.EmployeeId <= 0)
        {
            return AppError.Validation("Choose an employee.", "employeeId", "Choose an employee.");
        }

        if (!PunchKindText.TryParse(request.Kind, out kind))
        {
            return AppError.Validation(
                $"Kind must be {PunchKindText.Map.OneOf}.",
                "kind",
                $"Kind must be {PunchKindText.Map.OneOf}.");
        }

        return request.Location is null or { Latitude: >= -90 and <= 90, Longitude: >= -180 and <= 180 }
            ? null
            : AppError.Validation("The location is not valid.", "location", "The location is not valid.");
    }

    /// <summary>
    /// The shift a day is punched with: the scheduled shift, else (a rotation's days off, no shift) the employee's current one, which
    /// for a rotation is its first working shift (decision D3), else the first shift, as before.
    /// </summary>
    private Task<Shift?> ShiftOfDayAsync(ScheduledDay day, Employee employee, CancellationToken cancellationToken) =>
        lookup.ShiftForAsync(day.ShiftId ?? employee.ShiftId, cancellationToken);

    private static PunchCoordinates? Coordinates(PunchPosition? position) =>
        position is { Latitude: { } latitude, Longitude: { } longitude }
            ? new PunchCoordinates(latitude, longitude, position.AccuracyMeters, position.IsMocked)
            : null;

    private Task<bool> IsOnLeaveAsync(int employeeId, DateOnly date, CancellationToken cancellationToken) =>
        leave.AnyAsync(
            application => application.EmployeeId == employeeId
                && application.Status == LeaveStatus.Approved
                && !application.HalfDay
                && application.StartDate <= date
                && application.EndDate >= date,
            cancellationToken);
}
