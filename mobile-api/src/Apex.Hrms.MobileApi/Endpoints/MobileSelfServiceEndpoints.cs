using Apex.Hrms.Application.Leave.SandwichRules;
using System.Text.Json;
using Apex.Hrms.Application.Employees.Photos;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.MobileApi.Auth;
using Apex.Hrms.MobileApi.Http;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;

namespace Apex.Hrms.MobileApi.Endpoints;

/// <summary>
/// The employee self-service endpoints of the app under <c>/api/v1</c> (hr_employee_app/docs/api_contracts.md §3 to §8). Every one
/// needs a valid access token (the fallback policy) and acts for the caller's own employee only; writes also need the grant the web
/// API asks for (attendance:Create to punch, leave:Create to apply or cancel). Each endpoint binds the request, runs its use case
/// and writes the envelope; nothing else.
/// </summary>
internal static class MobileSelfServiceEndpoints
{
    public const string Prefix = "/api/v1";

    public const string PhotoManagedByHr = "Your profile photo is managed by HR. Ask HR to change it.";

    public static IEndpointRouteBuilder MapMobileSelfServiceEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup(Prefix);
        MapDashboard(api);
        MapAttendance(api);
        MapLeave(api);
        MapPayslips(api);
        MapFines(api);
        MapProfile(api);
        MapNotifications(api);
        return app;
    }

    private static void MapDashboard(RouteGroupBuilder api) =>
        api.MapGet("/dashboard/summary", async (IUseCase<GetDashboardSummaryQuery, MobileDashboardDto> summary, CancellationToken cancellationToken) =>
                (await summary.HandleAsync(new GetDashboardSummaryQuery(), cancellationToken)).ToEnvelope())
            .WithTags("Dashboard");

    private static void MapAttendance(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/attendance").WithTags("Attendance");

        group.MapGet("/today", async (IUseCase<GetTodayAttendanceQuery, TodayAttendance> today, CancellationToken cancellationToken) =>
            (await today.HandleAsync(new GetTodayAttendanceQuery(), cancellationToken)).ToEnvelope(value => value.Record));

        group.MapGet("/location-policy", async (IUseCase<GetPunchLocationPolicyQuery, MobileLocationPolicyDto> policy, CancellationToken cancellationToken) =>
                (await policy.HandleAsync(new GetPunchLocationPolicyQuery(), cancellationToken)).ToEnvelope())
            .RequireMobilePermission("attendance", "Create");

        // Only the location and the place of the body ({ capturedAt, location, place, deviceId, remark }) are read: the server stamps the time.
        group.MapPost("/check-in", async (MobilePunchBody? body, IUseCase<PunchAttendanceCommand, MobileAttendanceRecordDto> punch, CancellationToken cancellationToken) =>
                (await punch.HandleAsync(new PunchAttendanceCommand(IsCheckIn: true, body?.Location, body?.Place), cancellationToken)).ToEnvelope())
            .RequireMobilePermission("attendance", "Create");

        group.MapPost("/check-out", async (MobilePunchBody? body, IUseCase<PunchAttendanceCommand, MobileAttendanceRecordDto> punch, CancellationToken cancellationToken) =>
                (await punch.HandleAsync(new PunchAttendanceCommand(IsCheckIn: false, body?.Location), cancellationToken)).ToEnvelope())
            .RequireMobilePermission("attendance", "Create");

        group.MapGet(
            "/history",
            async (int? pageNumber, int? pageSize, DateOnly? fromDate, DateOnly? toDate, IUseCase<GetAttendanceHistoryQuery, MobilePage<MobileAttendanceRecordDto>> history, CancellationToken cancellationToken) =>
                (await history.HandleAsync(new GetAttendanceHistoryQuery(MobilePageRequest.From(pageNumber, pageSize), fromDate, toDate), cancellationToken)).ToEnvelope());

        group.MapGet("/summary", async (int? year, int? month, IUseCase<GetAttendanceSummaryQuery, MobileAttendanceSummaryDto> summary, CancellationToken cancellationToken) =>
            (await summary.HandleAsync(new GetAttendanceSummaryQuery(year, month), cancellationToken)).ToEnvelope());

        group.MapGet("/{id}", async (string id, IUseCase<GetAttendanceRecordQuery, MobileAttendanceRecordDto> record, CancellationToken cancellationToken) =>
            (await record.HandleAsync(new GetAttendanceRecordQuery(id), cancellationToken)).ToEnvelope());
    }

    private static void MapLeave(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/leave").WithTags("Leave");

        group.MapGet("/types", async (IUseCase<GetLeaveTypesQuery, IReadOnlyList<MobileLeaveTypeDto>> types, CancellationToken cancellationToken) =>
            (await types.HandleAsync(new GetLeaveTypesQuery(), cancellationToken)).ToEnvelope());

        group.MapGet("/balances", async (int? year, IUseCase<GetLeaveBalancesQuery, IReadOnlyList<MobileLeaveBalanceDto>> balances, CancellationToken cancellationToken) =>
            (await balances.HandleAsync(new GetLeaveBalancesQuery(year), cancellationToken)).ToEnvelope());

        group.MapPost("/requests", async (HttpRequest request, IUseCase<ApplyLeaveCommand, MobileLeaveRequestDto> apply, CancellationToken cancellationToken) =>
                await ReadApplyLeaveAsync(request, cancellationToken) is { } command
                    ? (await apply.HandleAsync(command, cancellationToken)).ToCreated()
                    : MobileResults.Error(AppError.Validation(MobileResults.MessageFor(StatusCodes.Status415UnsupportedMediaType)), StatusCodes.Status415UnsupportedMediaType))
            .RequireMobilePermission("leave", "Create");

        group.MapGet("/unpaid-days", async (string? leaveTypeId, string? startDate, string? endDate, string? dayPortion, IUseCase<GetUnpaidDaysPreviewQuery, IReadOnlyList<UnpaidLeavePreviewDto>> preview, CancellationToken cancellationToken) =>
            (await preview.HandleAsync(new GetUnpaidDaysPreviewQuery(leaveTypeId, Date(startDate), Date(endDate), dayPortion), cancellationToken)).ToEnvelope());

        group.MapGet("/apply-deadline", async (string? leaveTypeId, string? startDate, string? endDate, string? dayPortion, IUseCase<GetLeaveDeadlineQuery, MobileLeaveDeadlineDto> deadline, CancellationToken cancellationToken) =>
            (await deadline.HandleAsync(new GetLeaveDeadlineQuery(leaveTypeId, Date(startDate), Date(endDate), dayPortion), cancellationToken)).ToEnvelope());

        group.MapGet("/requests", async (int? pageNumber, int? pageSize, string? status, IUseCase<GetLeaveRequestsQuery, MobilePage<MobileLeaveRequestDto>> requests, CancellationToken cancellationToken) =>
            (await requests.HandleAsync(new GetLeaveRequestsQuery(MobilePageRequest.From(pageNumber, pageSize), status), cancellationToken)).ToEnvelope());

        group.MapGet("/requests/{id}", async (string id, IUseCase<GetLeaveRequestQuery, MobileLeaveRequestDto> leaveRequest, CancellationToken cancellationToken) =>
            (await leaveRequest.HandleAsync(new GetLeaveRequestQuery(id), cancellationToken)).ToEnvelope());

        group.MapPost("/requests/{id}/cancel", async (string id, IUseCase<CancelLeaveRequestCommand, MobileLeaveRequestDto> cancel, CancellationToken cancellationToken) =>
                (await cancel.HandleAsync(new CancelLeaveRequestCommand(id), cancellationToken)).ToEnvelope())
            .RequireMobilePermission("leave", "Create");
    }

    private static void MapPayslips(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/payslips").WithTags("Payslips");

        group.MapGet(string.Empty, async (int? pageNumber, int? pageSize, int? year, IUseCase<GetPayslipsQuery, MobilePage<MobilePayslipSummaryDto>> payslips, CancellationToken cancellationToken) =>
            (await payslips.HandleAsync(new GetPayslipsQuery(MobilePageRequest.From(pageNumber, pageSize ?? 12), year), cancellationToken)).ToEnvelope());

        group.MapGet("/{id}", async (string id, IUseCase<GetPayslipQuery, MobilePayslipDetailDto> payslip, CancellationToken cancellationToken) =>
            (await payslip.HandleAsync(new GetPayslipQuery(id), cancellationToken)).ToEnvelope());

        // The PDF itself, not the envelope; errors are still enveloped. Cache-Control: no-store comes with every response.
        group.MapGet("/{id}/pdf", async (string id, IUseCase<GetPayslipPdfQuery, PayslipDocument> pdf, CancellationToken cancellationToken) =>
        {
            var document = await pdf.HandleAsync(new GetPayslipPdfQuery(id), cancellationToken);
            return document.IsSuccess
                ? Results.File(document.Value.Content, "application/pdf", document.Value.FileName)
                : MobileResults.Error(document.Error);
        });
    }

    private static void MapFines(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/fines").WithTags("Fines");

        group.MapGet(string.Empty, async (int? pageNumber, int? pageSize, IUseCase<GetMyFinesQuery, MobilePage<MyFineDto>> fines, CancellationToken cancellationToken) =>
            (await fines.HandleAsync(new GetMyFinesQuery(MobilePageRequest.From(pageNumber, pageSize)), cancellationToken)).ToEnvelope());

        group.MapGet("/totals", async (IUseCase<GetMyFineTotalsQuery, MobileFineTotalsDto> totals, CancellationToken cancellationToken) =>
            (await totals.HandleAsync(new GetMyFineTotalsQuery(), cancellationToken)).ToEnvelope());
    }

    private static void MapProfile(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/employees/me").WithTags("Profile");

        group.MapGet(string.Empty, async (IUseCase<GetMyProfileQuery, MobileProfileDto> profile, CancellationToken cancellationToken) =>
            (await profile.HandleAsync(new GetMyProfileQuery(), cancellationToken)).ToEnvelope());

        group.MapPut("/contact", async (ContactBody body, IUseCase<UpdateMyContactCommand, MobileProfileDto> update, CancellationToken cancellationToken) =>
            (await update.HandleAsync(new UpdateMyContactCommand(body.MobileNumber, body.Address), cancellationToken)).ToEnvelope());

        group.MapPut("/emergency-contact", async (EmergencyContactBody body, IUseCase<UpdateMyEmergencyContactCommand, MobileProfileDto> update, CancellationToken cancellationToken) =>
            (await update.HandleAsync(
                new UpdateMyEmergencyContactCommand(body.Name, body.Relationship, body.MobileNumber, body.AlternateNumber, body.Address),
                cancellationToken)).ToEnvelope());

        // HR uploads the photo on the web; the app cannot change it. Refused before the body is read.
        group.MapPost("/photo", () => MobileResults.Error(AppError.Validation(PhotoManagedByHr), StatusCodes.Status422UnprocessableEntity));

        // The caller's own photo, at the address profilePhotoUrl gives (MobilePhotoUrl): the key must be exactly 32 lower-case hex
        // characters (case-sensitive; anything else is no route, 404) and the caller's current photo key (404 otherwise). Served
        // inline with the type its bytes show; the key is new on every upload, so a 200 may be kept privately for 30 minutes.
        group.MapGet(
                "/photo/{key:regex(^(?-i)[0-9a-f]{{32}}$)}",
                async (string key, IUseCase<GetMyPhotoQuery, EmployeePhotoFile> photo, CancellationToken cancellationToken) =>
                {
                    var file = await photo.HandleAsync(new GetMyPhotoQuery(key), cancellationToken);
                    return file.IsSuccess
                        ? Results.File(file.Value.Content, file.Value.ContentType)
                        : MobileResults.Error(file.Error);
                })
            .WithMetadata(MobilePrivateCache.Instance);
    }

    private static void MapNotifications(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/notifications").WithTags("Notifications");

        group.MapGet(string.Empty, async (int? pageNumber, int? pageSize, bool? onlyUnread, IUseCase<GetNotificationsQuery, MobilePage<MobileNotificationDto>> notifications, CancellationToken cancellationToken) =>
            (await notifications.HandleAsync(new GetNotificationsQuery(MobilePageRequest.From(pageNumber, pageSize), onlyUnread ?? false), cancellationToken)).ToEnvelope());

        group.MapGet("/unread-count", async (IUseCase<GetUnreadNotificationCountQuery, UnreadCountDto> unread, CancellationToken cancellationToken) =>
            (await unread.HandleAsync(new GetUnreadNotificationCountQuery(), cancellationToken)).ToEnvelope());

        group.MapPost("/read-all", async (IUseCase<MarkAllNotificationsReadCommand, Done> markAll, CancellationToken cancellationToken) =>
            (await markAll.HandleAsync(new MarkAllNotificationsReadCommand(), cancellationToken)).ToNoContent());

        group.MapPost("/{id}/read", async (string id, IUseCase<MarkNotificationReadCommand, Done> markRead, CancellationToken cancellationToken) =>
            (await markRead.HandleAsync(new MarkNotificationReadCommand(id), cancellationToken)).ToNoContent());
    }

    /// <summary>
    /// The leave request of §5: <c>multipart/form-data</c> with the fields and optional <c>attachments</c> files, or the same fields
    /// as JSON. Only the names and sizes of the files are used. Null for any other content type.
    /// </summary>
    private static async Task<ApplyLeaveCommand?> ReadApplyLeaveAsync(HttpRequest request, CancellationToken cancellationToken)
    {
        if (request.HasFormContentType)
        {
            var form = await request.ReadFormAsync(cancellationToken);
            return new ApplyLeaveCommand(
                Field(form, "leaveTypeId"),
                Date(Field(form, "startDate")),
                Date(Field(form, "endDate")),
                Field(form, "dayPortion"),
                Field(form, "reason"),
                Field(form, "contactDuringLeave"),
                [.. form.Files.Select(file => new LeaveAttachmentInfo(file.FileName, file.Length))]);
        }

        if (request.HasJsonContentType())
        {
            var options = request.HttpContext.RequestServices.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions;
            var body = await request.ReadFromJsonAsync<ApplyLeaveBody>(options, cancellationToken) ?? new ApplyLeaveBody(null, null, null, null, null, null);
            return new ApplyLeaveCommand(body.LeaveTypeId?.ToString(), Date(body.StartDate), Date(body.EndDate), body.DayPortion, body.Reason, body.ContactDuringLeave, []);
        }

        return null;
    }

    private static string? Field(IFormCollection form, string name) => form.TryGetValue(name, out var value) ? value.ToString() : null;

    /// <summary>A yyyy-MM-dd date; anything else is missing (the use case then asks for the date).</summary>
    private static DateOnly? Date(string? text) =>
        DateOnly.TryParseExact(text?.Trim(), "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var date)
            ? date
            : null;

    internal sealed record ContactBody(string? MobileNumber, string? Address);

    internal sealed record EmergencyContactBody(string? Name, string? Relationship, string? MobileNumber, string? AlternateNumber, string? Address);

    /// <summary>The JSON form of a leave request; <c>leaveTypeId</c> may be a number or a string.</summary>
    internal sealed record ApplyLeaveBody(JsonElement? LeaveTypeId, string? StartDate, string? EndDate, string? DayPortion, string? Reason, string? ContactDuringLeave);
}
