using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Approvals;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.Mobile.Application.SelfService;

namespace Apex.Hrms.Mobile.Application.Team;

/// <summary>
/// Opens the manager side of a request. The caller needs <c>module:Approve</c>, read live; the shared scopes are then told this one
/// grant and the caller's direct reports, so they see the Team tier (own and direct reports) and no more. HR's other grants are left
/// out on purpose: on the phone even HR staff act for their direct reports only, and company-wide work stays on the web.
/// Until this runs the shared scopes know no grant, so every self-service endpoint stays in the "own records" tier.
/// </summary>
internal sealed class MobileTeam(
    MobileSelf self,
    IMobilePermissionGate gate,
    ITeamDirectory teams,
    CallerPermissions caller,
    CallerTeam team)
{
    public const string Leave = "leave";
    public const string Attendance = "attendance";
    public const string Kpi = "kpi";

    public const string NotAllowed = "You do not have permission to perform this action.";

    /// <summary>The ids of the caller's direct reports (never the caller), or a failure without the grant.</summary>
    public async Task<Result<int[]>> OpenAsync(string module, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<int[]>(own.Error);
        }

        if (!await gate.HasAsync(module, "Approve", cancellationToken))
        {
            return Result.Failure<int[]>(AppError.Forbidden(NotAllowed));
        }

        var reports = await ReportsAsync(own.Value, cancellationToken);
        caller.Set(new HashSet<string>(StringComparer.Ordinal) { $"{module}:Approve" });
        team.Set(reports);
        return Result.Success(reports);
    }

    private async Task<int[]> ReportsAsync(int own, CancellationToken cancellationToken) =>
        [.. (await teams.DirectReportIdsAsync(own, cancellationToken)).Where(id => id != own)];
}

/// <summary>What the caller may do for their team, and how much waits for them. All false for somebody who manages nobody.</summary>
public sealed record TeamSummaryDto(
    int DirectReports,
    bool CanApproveLeave,
    bool CanApproveAttendance,
    bool CanReviewKpi,
    int PendingLeave,
    int PendingAdjustments,
    int PendingOvertime,
    int PendingReviews);

public sealed record GetTeamSummaryQuery;

/// <summary>
/// A request waiting for the caller. <c>Kind</c> is Leave, Adjustment or Overtime; <c>Title</c> and <c>Detail</c> say what is asked;
/// <c>RowVersion</c> goes back with the decision.
/// </summary>
public sealed record TeamRequestDto(
    string Kind,
    int Id,
    string EmployeeName,
    string EmployeeCode,
    string Title,
    string Detail,
    DateOnly StartDate,
    DateOnly EndDate,
    string Reason,
    DateOnly RequestedOn,
    byte[] RowVersion);

public sealed record GetTeamRequestsQuery(string Kind);

public sealed record DecideTeamRequestCommand(string Kind, int Id, bool Approve, string? RowVersion, string? Remarks);

/// <summary>The days that become unpaid when this waiting leave request is approved now (the sandwich rule).</summary>
public sealed record GetTeamUnpaidDaysQuery(int Id);

public sealed record GetTeamAttendanceQuery(DateOnly? Date);

/// <summary><c>Status</c> is the record's status, or "On Leave", or "No record" (nobody punched).</summary>
public sealed record TeamAttendanceDto(int EmployeeId, string EmployeeName, string EmployeeCode, string Status, TimeOnly? CheckIn, TimeOnly? CheckOut, int LateMinutes);

public sealed record GetTeamLeaveQuery(DateOnly From, DateOnly To);

/// <summary>The decision fields (<c>ActionedByName</c>, <c>ActionedOn</c>, <c>ApproverRemarks</c>) are null until someone decides.</summary>
public sealed record TeamLeaveDto(
    string EmployeeName,
    string LeaveType,
    string Color,
    string Status,
    DateOnly StartDate,
    DateOnly EndDate,
    bool HalfDay,
    string ApplicationNo,
    string EmployeeCode,
    decimal Days,
    string? Reason,
    DateOnly AppliedOn,
    string? ActionedByName,
    DateOnly? ActionedOn,
    string? ApproverRemarks,
    IReadOnlyList<MobileUnpaidDayDto> UnpaidDays);

public sealed record GetTeamReviewsQuery(MobilePageRequest Page);

public sealed record GetTeamReviewQuery(int Id);

/// <summary><c>Action</c> is start, save, approve, return or reject. The rating and comment are saved first when given.</summary>
public sealed record ReviewScorecardCommand(int Id, string Action, string? RowVersion, string? Comment, decimal? ManagerRating, string? ManagerComment);

/// <summary>Reads what waits for the caller's decision, from their direct reports only.</summary>
internal sealed class TeamRequestReader(IReadModel read)
{
    public const int MaxRows = 200;

    public IQueryable<LeaveApplication> Leave(int[] reports) =>
        read.Query<LeaveApplication>().Where(a => a.Status == LeaveStatus.Submitted && reports.Contains(a.EmployeeId));

    public IQueryable<AttendanceAdjustment> Adjustments(int[] reports) =>
        read.Query<AttendanceAdjustment>().Where(a => a.Status == ApprovalStatus.Pending && reports.Contains(a.EmployeeId));

    public IQueryable<OvertimeRecord> Overtime(int[] reports) =>
        read.Query<OvertimeRecord>().Where(o => o.Status == ApprovalStatus.Pending && reports.Contains(o.EmployeeId));

    public async Task<IReadOnlyList<TeamRequestDto>> LeaveAsync(int[] reports, CancellationToken cancellationToken)
    {
        var rows = await read.ToListAsync(
            (from a in Leave(reports)
             join e in read.Query<Employee>() on a.EmployeeId equals e.Id
             join t in read.Query<LeaveType>() on a.LeaveTypeId equals t.Id
             orderby a.AppliedOn, a.Id
             select new { Request = a, e.FirstName, e.LastName, e.EmployeeCode, TypeName = t.Name }).Take(MaxRows),
            cancellationToken);
        return [.. rows.Where(r => r.Request.StartDate is not null && r.Request.EndDate is not null).Select(r => new TeamRequestDto(
            TeamRequestKinds.Leave,
            r.Request.Id,
            Name(r.FirstName, r.LastName),
            r.EmployeeCode,
            r.TypeName,
            r.Request.HalfDay ? "Half day" : $"{r.Request.Days:0.#} day(s)",
            r.Request.StartDate!.Value,
            r.Request.EndDate!.Value,
            r.Request.Reason ?? string.Empty,
            r.Request.AppliedOn,
            r.Request.RowVersion))];
    }

    public async Task<IReadOnlyList<TeamRequestDto>> AdjustmentsAsync(int[] reports, CancellationToken cancellationToken)
    {
        var rows = await read.ToListAsync(
            (from a in Adjustments(reports)
             join e in read.Query<Employee>() on a.EmployeeId equals e.Id
             orderby a.RequestedOn, a.Id
             select new { Request = a, e.FirstName, e.LastName, e.EmployeeCode }).Take(MaxRows),
            cancellationToken);
        return [.. rows.Select(r => new TeamRequestDto(
            TeamRequestKinds.Adjustment,
            r.Request.Id,
            Name(r.FirstName, r.LastName),
            r.EmployeeCode,
            "Attendance correction",
            Change(r.Request),
            r.Request.Date,
            r.Request.Date,
            r.Request.Reason,
            r.Request.RequestedOn,
            r.Request.RowVersion))];
    }

    public async Task<IReadOnlyList<TeamRequestDto>> OvertimeAsync(int[] reports, CancellationToken cancellationToken)
    {
        var rows = await read.ToListAsync(
            (from o in Overtime(reports)
             join e in read.Query<Employee>() on o.EmployeeId equals e.Id
             orderby o.RequestedOn, o.Id
             select new { Request = o, e.FirstName, e.LastName, e.EmployeeCode }).Take(MaxRows),
            cancellationToken);
        return [.. rows.Select(r => new TeamRequestDto(
            TeamRequestKinds.Overtime,
            r.Request.Id,
            Name(r.FirstName, r.LastName),
            r.EmployeeCode,
            "Overtime",
            $"{Time(r.Request.StartTime)} to {Time(r.Request.EndTime)} ({r.Request.Minutes / 60}h {r.Request.Minutes % 60:00}m)",
            r.Request.Date,
            r.Request.Date,
            r.Request.Reason,
            r.Request.RequestedOn,
            r.Request.RowVersion))];
    }

    public static string Name(string first, string last) => $"{first} {last}".Trim();

    private static string Change(AttendanceAdjustment a)
    {
        var parts = new List<string>();
        if (a.RequestedCheckIn is { } checkIn)
        {
            parts.Add($"In {Time(a.CurrentCheckIn)} to {Time(checkIn)}");
        }

        if (a.RequestedCheckOut is { } checkOut)
        {
            parts.Add($"Out {Time(a.CurrentCheckOut)} to {Time(checkOut)}");
        }

        if (a.RequestedStatus is { } status)
        {
            parts.Add($"Status {AttendanceStatusText.ToText(status)}");
        }

        return string.Join(", ", parts);
    }

    private static string Time(TimeOnly? time) => time is { } t ? AttendanceRecord.Format(t) : "none";
}

public static class TeamRequestKinds
{
    public const string Leave = "Leave";
    public const string Adjustment = "Adjustment";
    public const string Overtime = "Overtime";

    public static string? Parse(string? text) => text?.ToLowerInvariant() switch
    {
        "leave" => Leave,
        "adjustment" => Adjustment,
        "overtime" => Overtime,
        _ => null,
    };
}

internal sealed class GetTeamSummaryHandler(
    MobileSelf self,
    IMobilePermissionGate gate,
    ITeamDirectory teams,
    MobileTeam team,
    TeamRequestReader reader,
    IReadModel read,
    IPendingReviewsHandler reviews) : IUseCase<GetTeamSummaryQuery, TeamSummaryDto>
{
    public async Task<Result<TeamSummaryDto>> HandleAsync(GetTeamSummaryQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<TeamSummaryDto>(own.Error);
        }

        int[] reports = [.. (await teams.DirectReportIdsAsync(own.Value, cancellationToken)).Where(id => id != own.Value)];
        var leave = reports.Length > 0 && await gate.HasAsync(MobileTeam.Leave, "Approve", cancellationToken);
        var attendance = reports.Length > 0 && await gate.HasAsync(MobileTeam.Attendance, "Approve", cancellationToken);

        // A reviewer keeps a scorecard after a move, so KPI does not depend on today's reports.
        var kpi = await gate.HasAsync(MobileTeam.Kpi, "Approve", cancellationToken);
        var pendingReviews = 0;
        if (kpi && (await team.OpenAsync(MobileTeam.Kpi, cancellationToken)).IsSuccess)
        {
            var pending = await reviews.HandleAsync(new PageRequest<ScorecardFilter>(0, 1, null, null, new ScorecardFilter()), cancellationToken);
            pendingReviews = pending.IsSuccess ? pending.Value.Total : 0;
        }

        return Result.Success(new TeamSummaryDto(
            reports.Length,
            leave,
            attendance,
            kpi && (reports.Length > 0 || pendingReviews > 0),
            leave ? await read.CountAsync(reader.Leave(reports), cancellationToken) : 0,
            attendance ? await read.CountAsync(reader.Adjustments(reports), cancellationToken) : 0,
            attendance ? await read.CountAsync(reader.Overtime(reports), cancellationToken) : 0,
            pendingReviews));
    }
}

internal sealed class GetTeamRequestsHandler(MobileTeam team, TeamRequestReader reader) : IUseCase<GetTeamRequestsQuery, IReadOnlyList<TeamRequestDto>>
{
    public async Task<Result<IReadOnlyList<TeamRequestDto>>> HandleAsync(GetTeamRequestsQuery request, CancellationToken cancellationToken)
    {
        if (TeamRequestKinds.Parse(request.Kind) is not { } kind)
        {
            return Result.Failure<IReadOnlyList<TeamRequestDto>>(MobileIds.NotFound("request list"));
        }

        var reports = await team.OpenAsync(kind == TeamRequestKinds.Leave ? MobileTeam.Leave : MobileTeam.Attendance, cancellationToken);
        if (reports.IsFailure)
        {
            return Result.Failure<IReadOnlyList<TeamRequestDto>>(reports.Error);
        }

        return Result.Success(kind switch
        {
            TeamRequestKinds.Leave => await reader.LeaveAsync(reports.Value, cancellationToken),
            TeamRequestKinds.Adjustment => await reader.AdjustmentsAsync(reports.Value, cancellationToken),
            _ => await reader.OvertimeAsync(reports.Value, cancellationToken),
        });
    }
}

/// <summary>
/// Approves or rejects a request of a direct report with the rules of the web (a reason to reject, the row version current). A request
/// of anybody else, the caller's own included, looks like a missing one.
/// </summary>
internal sealed class DecideTeamRequestHandler(
    MobileTeam team,
    IReadModel read,
    ICommandHandler<ApproveLeaveCommand, LeaveApplicationDto> approveLeave,
    ICommandHandler<RejectLeaveCommand, LeaveApplicationDto> rejectLeave,
    ICommandHandler<ApproveAdjustmentCommand, AdjustmentDto> approveAdjustment,
    ICommandHandler<RejectAdjustmentCommand, AdjustmentDto> rejectAdjustment,
    ICommandHandler<ApproveOvertimeCommand, OvertimeDto> approveOvertime,
    ICommandHandler<RejectOvertimeCommand, OvertimeDto> rejectOvertime) : IUseCase<DecideTeamRequestCommand, Done>
{
    public async Task<Result<Done>> HandleAsync(DecideTeamRequestCommand request, CancellationToken cancellationToken)
    {
        if (TeamRequestKinds.Parse(request.Kind) is not { } kind)
        {
            return Result.Failure<Done>(MobileIds.NotFound("request"));
        }

        var opened = await team.OpenAsync(kind == TeamRequestKinds.Leave ? MobileTeam.Leave : MobileTeam.Attendance, cancellationToken);
        if (opened.IsFailure)
        {
            return Result.Failure<Done>(opened.Error);
        }

        var reports = opened.Value;
        var (id, version, remarks) = (request.Id, request.RowVersion, request.Remarks);
        return kind switch
        {
            TeamRequestKinds.Leave => await ExistsAsync(read.Query<LeaveApplication>().Where(a => a.Id == id && a.Status != LeaveStatus.Draft && reports.Contains(a.EmployeeId)), cancellationToken)
                ? Done(request.Approve
                    ? await approveLeave.HandleAsync(new ApproveLeaveCommand(id, version, remarks), cancellationToken)
                    : await rejectLeave.HandleAsync(new RejectLeaveCommand(id, version, remarks), cancellationToken))
                : Missing(),
            TeamRequestKinds.Adjustment => await ExistsAsync(read.Query<AttendanceAdjustment>().Where(a => a.Id == id && reports.Contains(a.EmployeeId)), cancellationToken)
                ? Done(request.Approve
                    ? await approveAdjustment.HandleAsync(new ApproveAdjustmentCommand(id, version, remarks), cancellationToken)
                    : await rejectAdjustment.HandleAsync(new RejectAdjustmentCommand(id, version, remarks), cancellationToken))
                : Missing(),
            _ => await ExistsAsync(read.Query<OvertimeRecord>().Where(o => o.Id == id && reports.Contains(o.EmployeeId)), cancellationToken)
                ? Done(request.Approve
                    ? await approveOvertime.HandleAsync(new ApproveOvertimeCommand(id, version, remarks), cancellationToken)
                    : await rejectOvertime.HandleAsync(new RejectOvertimeCommand(id, version, remarks), cancellationToken))
                : Missing(),
        };
    }

    private async Task<bool> ExistsAsync<T>(IQueryable<T> rows, CancellationToken cancellationToken) =>
        await read.CountAsync(rows, cancellationToken) > 0;

    private static Result<Done> Done<T>(Result<T> result)
        where T : notnull =>
        result.IsFailure ? Result.Failure<Done>(result.Error) : Result.Success(Auth.Done.Value);

    private static Result<Done> Missing() => Result.Failure<Done>(MobileIds.NotFound("request"));
}

/// <summary>Leave of anybody but a direct report looks like a missing one, as for the decision itself.</summary>
internal sealed class GetTeamUnpaidDaysHandler(MobileTeam team, IReadModel read, IUnpaidLeavePreviewHandler preview)
    : IUseCase<GetTeamUnpaidDaysQuery, IReadOnlyList<UnpaidLeavePreviewDto>>
{
    public async Task<Result<IReadOnlyList<UnpaidLeavePreviewDto>>> HandleAsync(GetTeamUnpaidDaysQuery request, CancellationToken cancellationToken)
    {
        var opened = await team.OpenAsync(MobileTeam.Leave, cancellationToken);
        if (opened.IsFailure)
        {
            return Result.Failure<IReadOnlyList<UnpaidLeavePreviewDto>>(opened.Error);
        }

        var reports = opened.Value;
        var found = await read.CountAsync(
            read.Query<LeaveApplication>().Where(a => a.Id == request.Id && a.Status != LeaveStatus.Draft && reports.Contains(a.EmployeeId)), cancellationToken);
        return found == 0
            ? Result.Failure<IReadOnlyList<UnpaidLeavePreviewDto>>(MobileIds.NotFound("request"))
            : await preview.ForApplicationAsync(request.Id, cancellationToken);
    }
}

internal sealed class GetTeamAttendanceHandler(MobileTeam team, IReadModel read, IClock clock) : IUseCase<GetTeamAttendanceQuery, IReadOnlyList<TeamAttendanceDto>>
{
    public async Task<Result<IReadOnlyList<TeamAttendanceDto>>> HandleAsync(GetTeamAttendanceQuery request, CancellationToken cancellationToken)
    {
        var opened = await team.OpenAsync(MobileTeam.Attendance, cancellationToken);
        if (opened.IsFailure)
        {
            return Result.Failure<IReadOnlyList<TeamAttendanceDto>>(opened.Error);
        }

        var reports = opened.Value;
        var date = request.Date ?? clock.Today;
        var people = await read.ToListAsync(
            read.Query<Employee>()
                .Where(e => reports.Contains(e.Id) && e.Status != EmploymentStatus.Resigned && e.Status != EmploymentStatus.Terminated)
                .OrderBy(e => e.FirstName).ThenBy(e => e.LastName).ThenBy(e => e.Id)
                .Select(e => new { e.Id, e.FirstName, e.LastName, e.EmployeeCode }),
            cancellationToken);
        var records = (await read.ToListAsync(read.Query<AttendanceRecord>().Where(r => r.Date == date && reports.Contains(r.EmployeeId)), cancellationToken))
            .ToDictionary(r => r.EmployeeId);
        var onLeave = (await read.ToListAsync(
            read.Query<LeaveApplication>()
                .Where(a => a.Status == LeaveStatus.Approved && !a.HalfDay && a.StartDate <= date && a.EndDate >= date && reports.Contains(a.EmployeeId))
                .Select(a => a.EmployeeId),
            cancellationToken)).ToHashSet();
        return Result.Success<IReadOnlyList<TeamAttendanceDto>>([.. people.Select(person =>
        {
            var record = records.GetValueOrDefault(person.Id);
            var status = record is not null
                ? AttendanceStatusText.ToText(record.Status)
                : onLeave.Contains(person.Id) ? AttendanceStatusText.ToText(AttendanceStatus.OnLeave) : "No record";
            return new TeamAttendanceDto(
                person.Id, TeamRequestReader.Name(person.FirstName, person.LastName), person.EmployeeCode, status, record?.CheckIn, record?.CheckOut, record?.LateMinutes ?? 0);
        })]);
    }
}

/// <summary>Submitted, approved, rejected and cancelled leave of the direct reports in a range of at most 62 days.</summary>
internal sealed class GetTeamLeaveHandler(MobileTeam team, IReadModel read) : IUseCase<GetTeamLeaveQuery, IReadOnlyList<TeamLeaveDto>>
{
    private const int MaxDays = 62;

    public async Task<Result<IReadOnlyList<TeamLeaveDto>>> HandleAsync(GetTeamLeaveQuery request, CancellationToken cancellationToken)
    {
        var opened = await team.OpenAsync(MobileTeam.Leave, cancellationToken);
        if (opened.IsFailure)
        {
            return Result.Failure<IReadOnlyList<TeamLeaveDto>>(opened.Error);
        }

        var (first, last) = (request.From, request.To);
        if (last < first || last.DayNumber - first.DayNumber >= MaxDays)
        {
            return Result.Failure<IReadOnlyList<TeamLeaveDto>>(MobileErrors.Validation("to", $"Choose a range of at most {MaxDays} days."));
        }

        var reports = opened.Value;
        var rows = await read.ToListAsync(
            from a in read.Query<LeaveApplication>()
            where (a.Status == LeaveStatus.Approved || a.Status == LeaveStatus.Submitted || a.Status == LeaveStatus.Rejected || a.Status == LeaveStatus.Cancelled) && a.StartDate <= last && a.EndDate >= first && reports.Contains(a.EmployeeId)
            join e in read.Query<Employee>() on a.EmployeeId equals e.Id
            join t in read.Query<LeaveType>() on a.LeaveTypeId equals t.Id
            orderby a.StartDate, a.Id
            select new { e.FirstName, e.LastName, e.EmployeeCode, TypeName = t.Name, t.Color, a.Status, a.StartDate, a.EndDate, a.HalfDay, a.ApplicationNo, a.Days, a.Reason, a.AppliedOn, a.ActionedByName, a.ActionedOn, a.ApproverRemarks, UnpaidDays = a.UnpaidDays.ToList() },
            cancellationToken);
        return Result.Success<IReadOnlyList<TeamLeaveDto>>([.. rows.Select(r => new TeamLeaveDto(
            TeamRequestReader.Name(r.FirstName, r.LastName), r.TypeName, r.Color, r.Status.ToString(), r.StartDate!.Value, r.EndDate!.Value, r.HalfDay,
            r.ApplicationNo, r.EmployeeCode, r.Days, r.Reason, r.AppliedOn, r.ActionedByName, r.ActionedOn, r.ApproverRemarks,
            MobileLeaveReader.UnpaidDays(r.UnpaidDays)))]);
    }
}

internal sealed class GetTeamReviewsHandler(MobileTeam team, IPendingReviewsHandler pending) : IUseCase<GetTeamReviewsQuery, MobilePage<ScorecardDto>>
{
    public async Task<Result<MobilePage<ScorecardDto>>> HandleAsync(GetTeamReviewsQuery request, CancellationToken cancellationToken)
    {
        var opened = await team.OpenAsync(MobileTeam.Kpi, cancellationToken);
        return opened.IsFailure
            ? Result.Failure<MobilePage<ScorecardDto>>(opened.Error)
            : MobileLists.Page(
                request.Page,
                await pending.HandleAsync(new PageRequest<ScorecardFilter>(request.Page.PageNumber - 1, request.Page.PageSize, null, null, new ScorecardFilter()), cancellationToken));
    }
}

/// <summary>A scorecard for its reviewer. The caller's own is a missing one here: it belongs to My KPIs, with its own visibility.</summary>
internal sealed class GetTeamReviewHandler(MobileTeam team, MobileSelf self, IGetByIdHandler<ScorecardDetailDto> scorecards) : IUseCase<GetTeamReviewQuery, ScorecardDetailDto>
{
    public async Task<Result<ScorecardDetailDto>> HandleAsync(GetTeamReviewQuery request, CancellationToken cancellationToken)
    {
        var opened = await team.OpenAsync(MobileTeam.Kpi, cancellationToken);
        if (opened.IsFailure)
        {
            return Result.Failure<ScorecardDetailDto>(opened.Error);
        }

        var found = await scorecards.HandleAsync(request.Id, cancellationToken);
        return found.IsSuccess && found.Value.EmployeeId == self.EmployeeId().Value
            ? Result.Failure<ScorecardDetailDto>(MobileIds.NotFound("scorecard"))
            : found;
    }
}

/// <summary>A step of the review, with the rules of the web (who may review, the reason to return or reject, the row version).</summary>
internal sealed class ReviewScorecardHandler(
    MobileTeam team,
    IUpdateHandler<SaveScorecardReviewRequest, ScorecardDetailDto> save,
    ICommandHandler<StartScorecardReviewCommand, ScorecardDetailDto> start,
    ICommandHandler<ApproveScorecardCommand, ScorecardDetailDto> approve,
    ICommandHandler<ReturnScorecardCommand, ScorecardDetailDto> giveBack,
    ICommandHandler<RejectScorecardCommand, ScorecardDetailDto> reject) : IUseCase<ReviewScorecardCommand, ScorecardDetailDto>
{
    public async Task<Result<ScorecardDetailDto>> HandleAsync(ReviewScorecardCommand request, CancellationToken cancellationToken)
    {
        var opened = await team.OpenAsync(MobileTeam.Kpi, cancellationToken);
        if (opened.IsFailure)
        {
            return Result.Failure<ScorecardDetailDto>(opened.Error);
        }

        var version = request.RowVersion;
        if (request.Action == "save" || (request.Action == "approve" && (request.ManagerRating is not null || !string.IsNullOrWhiteSpace(request.ManagerComment))))
        {
            var saved = await save.HandleAsync(request.Id, new SaveScorecardReviewRequest(version, request.ManagerRating, request.ManagerComment, []), cancellationToken);
            if (saved.IsFailure || request.Action == "save")
            {
                return saved;
            }

            version = Convert.ToBase64String(saved.Value.RowVersion);
        }

        return request.Action switch
        {
            "start" => await start.HandleAsync(new StartScorecardReviewCommand(request.Id, version), cancellationToken),
            "approve" => await approve.HandleAsync(new ApproveScorecardCommand(request.Id, version, request.Comment), cancellationToken),
            "return" => await giveBack.HandleAsync(new ReturnScorecardCommand(request.Id, version, request.Comment), cancellationToken),
            "reject" => await reject.HandleAsync(new RejectScorecardCommand(request.Id, version, request.Comment), cancellationToken),
            _ => Result.Failure<ScorecardDetailDto>(MobileIds.NotFound("review step")),
        };
    }
}

/// <summary>Downloads an evidence file of a scorecard the caller reviews.</summary>
public sealed record GetTeamEvidenceQuery(int Id);

internal sealed class GetTeamEvidenceHandler(MobileTeam team, IDownloadEvidenceHandler download) : IUseCase<GetTeamEvidenceQuery, EvidenceDownload>
{
    public async Task<Result<EvidenceDownload>> HandleAsync(GetTeamEvidenceQuery request, CancellationToken cancellationToken)
    {
        var opened = await team.OpenAsync(MobileTeam.Kpi, cancellationToken);
        return opened.IsFailure ? Result.Failure<EvidenceDownload>(opened.Error) : await download.HandleAsync(request.Id, cancellationToken);
    }
}
