using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Grievances;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.MobileApi.Auth;
using Apex.Hrms.MobileApi.Http;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.MobileApi.Endpoints;

/// <summary>
/// More of the caller's own records (hr_employee_app/docs/api_contracts.md §12): attendance corrections, overtime, the week's shifts,
/// holidays, documents and grievance files, with the use cases and rules of the web.
/// </summary>
internal static class MobileRequestEndpoints
{
    private const string Attendance = "attendance";

    public static IEndpointRouteBuilder MapMobileRequestEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup(MobileSelfServiceEndpoints.Prefix);
        MapAdjustments(api);
        MapOvertime(api);
        MapCalendar(api);
        MapGrievanceFiles(api);
        return app;
    }

    private static void MapAdjustments(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/attendance-adjustments").WithTags("Attendance");
        group.MapGet(string.Empty, async (int? pageNumber, int? pageSize, IUseCase<GetMyAdjustmentsQuery, MobilePage<AdjustmentDto>> list, CancellationToken cancellationToken) =>
            (await list.HandleAsync(new GetMyAdjustmentsQuery(MobilePageRequest.From(pageNumber, pageSize)), cancellationToken)).ToEnvelope());
        group.MapPost(string.Empty, async (MobileAdjustmentBody body, IUseCase<CreateMyAdjustmentCommand, AdjustmentDto> create, CancellationToken cancellationToken) =>
                (await create.HandleAsync(new CreateMyAdjustmentCommand(body), cancellationToken)).ToCreated())
            .RequireMobilePermission(Attendance, "Create");

        // The shared delete sees the caller's own rows only and refuses a decided one.
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IDeleteHandler<AdjustmentDto> delete, CancellationToken cancellationToken) =>
                (await delete.HandleAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireMobilePermission(Attendance, "Delete");
    }

    private static void MapOvertime(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/overtime").WithTags("Attendance");
        group.MapGet(string.Empty, async (int? pageNumber, int? pageSize, IUseCase<GetMyOvertimeQuery, MobilePage<OvertimeDto>> list, CancellationToken cancellationToken) =>
            (await list.HandleAsync(new GetMyOvertimeQuery(MobilePageRequest.From(pageNumber, pageSize)), cancellationToken)).ToEnvelope());
        group.MapGet("/limits", async (DateOnly? date, IUseCase<GetMyOvertimeLimitsQuery, OvertimeLimitsDto> limits, CancellationToken cancellationToken) =>
            (await limits.HandleAsync(new GetMyOvertimeLimitsQuery(date), cancellationToken)).ToEnvelope());
        group.MapPost(string.Empty, async (MobileOvertimeBody body, IUseCase<CreateMyOvertimeCommand, OvertimeDto> create, CancellationToken cancellationToken) =>
                (await create.HandleAsync(new CreateMyOvertimeCommand(body), cancellationToken)).ToCreated())
            .RequireMobilePermission(Attendance, "Create");
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IDeleteHandler<OvertimeDto> delete, CancellationToken cancellationToken) =>
                (await delete.HandleAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireMobilePermission(Attendance, "Delete");
    }

    private static void MapCalendar(RouteGroupBuilder api)
    {
        api.MapGet("/holidays", async (int? year, IUseCase<GetMyHolidaysQuery, IReadOnlyList<MobileHolidayDto>> holidays, CancellationToken cancellationToken) =>
                (await holidays.HandleAsync(new GetMyHolidaysQuery(year), cancellationToken)).ToEnvelope())
            .WithTags("Attendance");
        api.MapGet("/schedule", async (DateOnly? weekStart, IUseCase<GetMyScheduleQuery, MobileScheduleDto> schedule, CancellationToken cancellationToken) =>
                (await schedule.HandleAsync(new GetMyScheduleQuery(weekStart), cancellationToken)).ToEnvelope())
            .WithTags("Attendance");
        api.MapGet("/employees/me/documents", async (IUseCase<GetMyDocumentsQuery, IReadOnlyList<MobileDocumentDto>> documents, CancellationToken cancellationToken) =>
                (await documents.HandleAsync(new GetMyDocumentsQuery(), cancellationToken)).ToEnvelope())
            .WithTags("Profile");
    }

    /// <summary>The submitter's files, as on the web: the checks run before the body is read and uploads are limited per account.</summary>
    private static void MapGrievanceFiles(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/grievances/my").WithTags("Grievances");
        group.MapPost(
                "/{id:int}/attachments",
                async (int id, HttpRequest request, IMyGrievanceService my, CancellationToken cancellationToken) =>
                {
                    var allowed = await my.PrecheckUploadAsync(id, cancellationToken);
                    if (allowed.IsFailure)
                    {
                        return MobileResults.Error(allowed.Error);
                    }

                    var form = await EvidenceUploadReader.ReadAsync(request, cancellationToken);
                    return form.IsFailure
                        ? MobileResults.Error(form.Error)
                        : (await my.UploadAttachmentAsync(id, new GrievanceFileUpload(form.Value.RowVersion, form.Value.FileName, form.Value.Content), cancellationToken)).ToCreated();
                })
            .RequireMobilePermission("grievance", "Create")
            .RequireRateLimiting(MobileUploadRateLimit.Policy);
        group.MapGet("/attachments/{id:int}", async (int id, IMyGrievanceService my, CancellationToken cancellationToken) =>
            {
                var file = await my.DownloadAttachmentAsync(id, cancellationToken);
                return file.IsSuccess
                    ? Results.File(file.Value.Content, file.Value.ContentType, file.Value.FileName)
                    : MobileResults.Error(file.Error);
            })
            .RequireMobilePermission("grievance", "View");
    }

    internal sealed record VersionedBody(string? RowVersion);
}
