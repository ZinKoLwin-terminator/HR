using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.Mobile.Application.Team;
using Apex.Hrms.MobileApi.Http;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.MobileApi.Endpoints;

/// <summary>
/// The manager side under <c>/api/v1/team</c> (hr_employee_app/docs/api_contracts.md §13): decide the requests of one's direct reports,
/// see their attendance and leave, and review their scorecards. Every use case opens the team first (<c>MobileTeam</c>): the live
/// <c>module:Approve</c> grant, and direct reports only, whatever else the role may do on the web.
/// </summary>
internal static class MobileTeamEndpoints
{
    public const string Prefix = "/api/v1/team";

    public static IEndpointRouteBuilder MapMobileTeamEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup(Prefix).WithTags("Team");

        group.MapGet("/summary", async (IUseCase<GetTeamSummaryQuery, TeamSummaryDto> summary, CancellationToken cancellationToken) =>
            (await summary.HandleAsync(new GetTeamSummaryQuery(), cancellationToken)).ToEnvelope());

        group.MapGet("/requests/{kind}", async (string kind, IUseCase<GetTeamRequestsQuery, IReadOnlyList<TeamRequestDto>> requests, CancellationToken cancellationToken) =>
            (await requests.HandleAsync(new GetTeamRequestsQuery(kind), cancellationToken)).ToEnvelope());

        group.MapPost("/requests/{kind}/{id:int}/approve", (string kind, int id, [FromBody] DecisionBody? body, IUseCase<DecideTeamRequestCommand, Done> decide, CancellationToken cancellationToken) =>
            DecideAsync(decide, new DecideTeamRequestCommand(kind, id, true, body?.RowVersion, body?.Remarks), cancellationToken));
        group.MapPost("/requests/{kind}/{id:int}/reject", (string kind, int id, [FromBody] DecisionBody? body, IUseCase<DecideTeamRequestCommand, Done> decide, CancellationToken cancellationToken) =>
            DecideAsync(decide, new DecideTeamRequestCommand(kind, id, false, body?.RowVersion, body?.Remarks), cancellationToken));

        group.MapGet("/requests/leave/{id:int}/unpaid-days", async (int id, IUseCase<GetTeamUnpaidDaysQuery, IReadOnlyList<UnpaidLeavePreviewDto>> unpaidDays, CancellationToken cancellationToken) =>
            (await unpaidDays.HandleAsync(new GetTeamUnpaidDaysQuery(id), cancellationToken)).ToEnvelope());

        group.MapGet("/attendance", async (DateOnly? date, IUseCase<GetTeamAttendanceQuery, IReadOnlyList<TeamAttendanceDto>> attendance, CancellationToken cancellationToken) =>
            (await attendance.HandleAsync(new GetTeamAttendanceQuery(date), cancellationToken)).ToEnvelope());
        group.MapGet("/leave", async (DateOnly from, DateOnly to, IUseCase<GetTeamLeaveQuery, IReadOnlyList<TeamLeaveDto>> leave, CancellationToken cancellationToken) =>
            (await leave.HandleAsync(new GetTeamLeaveQuery(from, to), cancellationToken)).ToEnvelope());

        MapReviews(group);
        return app;
    }

    private static void MapReviews(RouteGroupBuilder group)
    {
        group.MapGet("/reviews", async (int? pageNumber, int? pageSize, IUseCase<GetTeamReviewsQuery, MobilePage<ScorecardDto>> reviews, CancellationToken cancellationToken) =>
            (await reviews.HandleAsync(new GetTeamReviewsQuery(MobilePageRequest.From(pageNumber, pageSize)), cancellationToken)).ToEnvelope());
        group.MapGet("/reviews/{id:int}", async (int id, IUseCase<GetTeamReviewQuery, ScorecardDetailDto> review, CancellationToken cancellationToken) =>
            (await review.HandleAsync(new GetTeamReviewQuery(id), cancellationToken)).ToEnvelope());
        group.MapPost("/reviews/{id:int}/{step}", async (int id, string step, [FromBody] ReviewBody? body, IUseCase<ReviewScorecardCommand, ScorecardDetailDto> review, CancellationToken cancellationToken) =>
            (await review.HandleAsync(new ReviewScorecardCommand(id, step, body?.RowVersion, body?.Comment, body?.ManagerRating, body?.ManagerComment), cancellationToken)).ToEnvelope());
        group.MapGet("/reviews/attachments/{id:int}", async (int id, IUseCase<GetTeamEvidenceQuery, EvidenceDownload> evidence, CancellationToken cancellationToken) =>
        {
            var file = await evidence.HandleAsync(new GetTeamEvidenceQuery(id), cancellationToken);
            return file.IsSuccess
                ? Results.File(file.Value.Content, file.Value.ContentType, file.Value.FileName)
                : MobileResults.Error(file.Error);
        });
    }

    private static async Task<IResult> DecideAsync(IUseCase<DecideTeamRequestCommand, Done> decide, DecideTeamRequestCommand command, CancellationToken cancellationToken)
    {
        var decided = await decide.HandleAsync(command, cancellationToken);
        return decided.IsSuccess ? MobileResults.NoContent() : MobileResults.Error(decided.Error);
    }

    /// <summary>Remarks are required to reject.</summary>
    internal sealed record DecisionBody(string? RowVersion, string? Remarks);

    /// <summary>The comment is required to return or reject.</summary>
    internal sealed record ReviewBody(string? RowVersion, string? Comment, decimal? ManagerRating, string? ManagerComment);
}
