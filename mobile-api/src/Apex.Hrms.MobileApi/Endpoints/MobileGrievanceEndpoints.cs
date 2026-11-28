using Apex.Hrms.Application;
using Apex.Hrms.Application.Grievances;
using Apex.Hrms.MobileApi.Auth;
using Apex.Hrms.MobileApi.Http;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.MobileApi.Endpoints;

/// <summary>
/// The caller's own grievances under <c>/api/v1/grievances</c> (hr_employee_app/docs/api_contracts.md §10): the same use cases,
/// request bodies, answers and rules as the web API's self-service (<c>IMyGrievanceService</c>), in the mobile envelope. Pages
/// keep the HRMS shape (<c>items, total, pageIndex, pageSize</c>, 0-based <c>pageIndex</c>), which the app reads as is. Reads need
/// grievance:View, writes grievance:Create, as on the web. Attachments are not on mobile yet.
/// </summary>
internal static class MobileGrievanceEndpoints
{
    public const string Prefix = "/api/v1/grievances";
    private const string Module = "grievance";

    public static IEndpointRouteBuilder MapMobileGrievanceEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup(Prefix).WithTags("Grievances");

        group.MapGet("/options", async (IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.OptionsAsync(cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "View");

        group.MapGet(
                "/my",
                async (int? pageIndex, int? pageSize, string? status, string? search, IMyGrievanceService my, CancellationToken cancellationToken) =>
                    (await my.QueryAsync(
                        new PageRequest<MyGrievanceFilter>(
                            Math.Max(0, pageIndex ?? 0),
                            Paging.ClampPageSize(pageSize ?? 20),
                            null,
                            string.IsNullOrWhiteSpace(search) ? null : search,
                            new MyGrievanceFilter(string.IsNullOrWhiteSpace(status) ? null : status)),
                        cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "View");

        group.MapGet("/my/{id:int}", async (int id, IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.GetAsync(id, cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "View");

        group.MapPost("/my", async (GrievanceDraftCreateRequest request, IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.CreateDraftAsync(request, cancellationToken)).ToCreated())
            .RequireMobilePermission(Module, "Create");

        group.MapPut("/my/{id:int}", async (int id, GrievanceDraftUpdateRequest request, IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.UpdateDraftAsync(id, request, cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "Create");

        group.MapDelete("/my/{id:int}", async (int id, [FromBody] VersionedBody? body, IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.DeleteDraftAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireMobilePermission(Module, "Create");

        group.MapPost("/my/{id:int}/submit", async (int id, [FromBody] SubmitGrievanceRequest? body, IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.SubmitAsync(id, body ?? new SubmitGrievanceRequest(null, false), cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "Create");

        group.MapPost("/my/{id:int}/messages", async (int id, [FromBody] MyGrievanceMessageRequest? body, IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.SendMessageAsync(id, body ?? new MyGrievanceMessageRequest(null, null, null), cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "Create");

        group.MapPost("/my/{id:int}/seen", async (int id, IMyGrievanceService my, CancellationToken cancellationToken) =>
                (await my.MarkSeenAsync(id, cancellationToken)).ToNoContent())
            .RequireMobilePermission(Module, "View");

        return app;
    }

    /// <summary>Body of a draft delete: <c>{ "rowVersion": "..." }</c>.</summary>
    internal sealed record VersionedBody(string? RowVersion);
}
