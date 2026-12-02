using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.MobileApi.Auth;
using Apex.Hrms.MobileApi.Http;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.MobileApi.Endpoints;

/// <summary>
/// The caller's own KPI scorecards under <c>/api/v1/performance</c> (hr_employee_app/docs/api_contracts.md §11): enter results, attach
/// evidence and submit, with the use cases, bodies and rules of the web's My KPIs, in the mobile envelope. Reads need kpi:View, writes
/// kpi:Create, as on the web. Reviewing is web only.
/// </summary>
internal static class MobilePerformanceEndpoints
{
    public const string Prefix = "/api/v1/performance";
    private const string Module = "kpi";

    public static IEndpointRouteBuilder MapMobilePerformanceEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup(Prefix).WithTags("Performance");
        MapScorecards(group);
        MapEvidence(group);
        return app;
    }

    private static void MapScorecards(RouteGroupBuilder group)
    {
        group.MapGet(
                "/scorecards",
                async (int? pageNumber, int? pageSize, IUseCase<GetMyScorecardsQuery, MobilePage<ScorecardDto>> scorecards, CancellationToken cancellationToken) =>
                    (await scorecards.HandleAsync(new GetMyScorecardsQuery(MobilePageRequest.From(pageNumber, pageSize)), cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "View");

        group.MapGet("/scorecards/{id:int}", async (int id, IUseCase<GetMyScorecardQuery, MobileScorecardDto> scorecard, CancellationToken cancellationToken) =>
                (await scorecard.HandleAsync(new GetMyScorecardQuery(id), cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "View");

        group.MapPut(
                "/scorecards/{id:int}/results",
                async (int id, SaveScorecardResultsRequest request, IUseCase<SaveMyResultsCommand, MobileScorecardDto> save, CancellationToken cancellationToken) =>
                    (await save.HandleAsync(new SaveMyResultsCommand(id, request), cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "Create");

        group.MapPost(
                "/scorecards/{id:int}/submit",
                async (int id, [FromBody] VersionedBody? body, IUseCase<SubmitMyScorecardCommand, MobileScorecardDto> submit, CancellationToken cancellationToken) =>
                    (await submit.HandleAsync(new SubmitMyScorecardCommand(id, body?.RowVersion), cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "Create");
    }

    /// <summary>
    /// Evidence files. The permission, the item, its owner, the status and the period are checked before the body of an upload is read,
    /// and uploads are limited per account (<see cref="MobileUploadRateLimit"/>). The reader is the web API's own file (linked), so both
    /// hosts enforce the same limits. A download is the file itself; its errors are enveloped.
    /// </summary>
    private static void MapEvidence(RouteGroupBuilder group)
    {
        group.MapPost(
                "/scorecard-items/{itemId:int}/attachments",
                async (int itemId, HttpRequest request, IUploadEvidenceHandler handler, CancellationToken cancellationToken) =>
                {
                    var allowed = await handler.PrecheckAsync(itemId, cancellationToken);
                    if (allowed.IsFailure)
                    {
                        return MobileResults.Error(allowed.Error);
                    }

                    var upload = await EvidenceUploadReader.ReadAsync(request, cancellationToken);
                    return upload.IsFailure
                        ? MobileResults.Error(upload.Error)
                        : (await handler.HandleAsync(itemId, upload.Value, cancellationToken)).ToCreated();
                })
            .RequireMobilePermission(Module, "Create")
            .RequireRateLimiting(MobileUploadRateLimit.Policy);

        group.MapGet("/attachments/{id:int}", async (int id, IDownloadEvidenceHandler handler, CancellationToken cancellationToken) =>
            {
                var file = await handler.HandleAsync(id, cancellationToken);
                return file.IsSuccess
                    ? Results.File(file.Value.Content, file.Value.ContentType, file.Value.FileName)
                    : MobileResults.Error(file.Error);
            })
            .RequireMobilePermission(Module, "View");

        group.MapDelete("/attachments/{id:int}", async (int id, [FromBody] VersionedBody? body, IRemoveEvidenceHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(id, body?.RowVersion, cancellationToken)).ToEnvelope())
            .RequireMobilePermission(Module, "Create");
    }

    /// <summary>Body of a submit and of an evidence removal: <c>{ "rowVersion": "..." }</c>.</summary>
    internal sealed record VersionedBody(string? RowVersion);
}
