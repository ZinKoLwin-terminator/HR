using Apex.Hrms.Application.Announcements;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.MobileApi.Http;

namespace Apex.Hrms.MobileApi.Endpoints;

/// <summary>
/// The caller's announcements under <c>/api/v1/announcements</c> (api_contracts.md §15), by the rules of the web self-service
/// (<see cref="IMyAnnouncements"/>): what is not for the caller is "not found". Needs a valid access token and no grant.
/// </summary>
internal static class MobileAnnouncementEndpoints
{
    public const string Prefix = "/api/v1/announcements";

    public static IEndpointRouteBuilder MapMobileAnnouncementEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup(Prefix).WithTags("Announcements");

        group.MapGet(string.Empty, async (int? pageNumber, int? pageSize, bool? onlyUnread, IMyAnnouncements mine, CancellationToken cancellationToken) =>
        {
            var page = MobilePageRequest.From(pageNumber, pageSize);
            var result = await mine.QueryAsync(page.PageNumber - 1, page.PageSize, onlyUnread ?? false, cancellationToken);
            return result.ToEnvelope(value => MobilePage.Of(
                // A page past the end is empty: the shared query answers the last one.
                value.PageIndex == page.PageNumber - 1 ? value.Items : [],
                page.PageNumber,
                page.PageSize,
                value.Total));
        });

        group.MapGet("/unread-count", async (IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.UnreadCountAsync(cancellationToken)).ToEnvelope(count => new UnreadCountDto(count)));

        group.MapGet("/{id:int}", async (int id, IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.GetAsync(id, cancellationToken)).ToEnvelope());

        group.MapPost("/{id:int}/read", async (int id, IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.MarkReadAsync(id, cancellationToken)).ToNoContent());

        group.MapPost("/{id:int}/acknowledge", async (int id, IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.AcknowledgeAsync(id, cancellationToken)).ToNoContent());

        group.MapGet("/files/{fileId:int}", async (int fileId, IMyAnnouncements mine, CancellationToken cancellationToken) =>
        {
            var file = await mine.DownloadAsync(fileId, cancellationToken);
            return file.IsSuccess
                ? Results.File(file.Value.Content, file.Value.ContentType, file.Value.FileName)
                : MobileResults.Error(file.Error);
        });

        return app;
    }
}
