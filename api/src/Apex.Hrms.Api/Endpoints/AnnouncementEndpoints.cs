using Apex.Hrms.Api.Authorization;
using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Announcements;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.Api.Endpoints;

/// <summary>
/// Announcements. Under <c>/api/announcements</c> HR writes and manages them (announcements permissions; Approve publishes, schedules,
/// pins and withdraws). Under <c>/api/me/announcements</c> every signed-in user reads the ones that are for them.
/// </summary>
internal static class AnnouncementEndpoints
{
    private const string Tag = "Announcements";

    private const string Root = "/api/announcements";

    private static readonly PermissionModule Module = PermissionModule.Announcements;

    public static IEndpointRouteBuilder MapAnnouncementEndpoints(this IEndpointRouteBuilder app)
    {
        MapManagement(app);
        MapFiles(app);
        MapMine(app);
        return app;
    }

    private static void MapManagement(IEndpointRouteBuilder app)
    {
        var view = Module.PolicyName(Permission.View);
        var approve = Module.PolicyName(Permission.Approve);
        var group = app.MapGroup(Root).WithTags(Tag);

        group.MapGet(
            "/query",
            async ([AsParameters] PageQuery page, [AsParameters] AnnouncementFilter filter, IAnnouncementReader reader, CancellationToken cancellationToken) =>
                (await reader.QueryAsync(page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet("/{id:int}", async (int id, IAnnouncementReader reader, CancellationToken cancellationToken) =>
            (await reader.GetAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet(
            "/{id:int}/readers",
            async (int id, [AsParameters] PageQuery page, [AsParameters] AnnouncementReaderFilter filter, IAnnouncementReader reader, CancellationToken cancellationToken) =>
                (await reader.ReadersAsync(id, page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);

        group.MapPost("/", async (AnnouncementRequest request, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.CreateAsync(request, cancellationToken)).ToCreated(dto => $"{Root}/{dto.Id}"))
            .RequireAuthorization(Module.PolicyName(Permission.Create));
        group.MapPut("/{id:int}", async (int id, AnnouncementRequest request, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.UpdateAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.DeleteAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Delete));

        // Without publishAt, or with one that has passed, it is published at once.
        group.MapPost("/{id:int}/publish", async (int id, [FromBody] PublishBody? body, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.PublishAsync(id, body?.RowVersion, body?.PublishAt, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
        group.MapPost("/{id:int}/unschedule", async (int id, [FromBody] VersionedBody? body, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.UnscheduleAsync(id, body?.RowVersion, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
        group.MapPost("/{id:int}/withdraw", async (int id, [FromBody] VersionedBody? body, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.WithdrawAsync(id, body?.RowVersion, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
        group.MapPost("/{id:int}/pin", async (int id, [FromBody] PinBody? body, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.PinAsync(id, body?.RowVersion, body?.IsPinned ?? false, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
    }

    private static void MapFiles(IEndpointRouteBuilder app)
    {
        var edit = Module.PolicyName(Permission.Edit);
        var group = app.MapGroup(Root).WithTags(Tag);

        // Multipart: file, rowVersion, and cover ("true" for the picture on top). Checked before a byte of the body is read.
        group.MapPost(
            "/{id:int}/files",
            async (int id, HttpRequest request, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            {
                var allowed = await handler.PrecheckUploadAsync(id, cancellationToken);
                if (allowed.IsFailure)
                {
                    return Results.Problem(ApiProblems.From(allowed.Error));
                }

                var form = await EvidenceUploadReader.ReadFormAsync(request, "cover", cancellationToken);
                return form.IsFailure
                    ? Results.Problem(ApiProblems.From(form.Error))
                    : (await handler.AddFileAsync(id, form.Value.Extra == "true", form.Value.Upload, cancellationToken)).ToOk();
            })
            .RequireAuthorization(edit)
            .RequireRateLimiting(AnnouncementUploadRateLimit.Policy);
        group.MapGet("/files/{fileId:int}", async (int fileId, IAnnouncementReader reader, CancellationToken cancellationToken) =>
            (await reader.DownloadAsync(fileId, cancellationToken)).ToAttachmentFile())
            .RequireAuthorization(Module.PolicyName(Permission.View));
        group.MapDelete("/files/{fileId:int}", async (int fileId, [FromBody] VersionedBody? body, IAnnouncementHandler handler, CancellationToken cancellationToken) =>
            (await handler.RemoveFileAsync(fileId, body?.RowVersion, cancellationToken)).ToOk())
            .RequireAuthorization(edit);
    }

    private static void MapMine(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/me/announcements").WithTags("Self service");

        group.MapGet(
            "/",
            async (int? pageIndex, int? pageSize, bool? unreadOnly, IMyAnnouncements mine, CancellationToken cancellationToken) =>
                (await mine.QueryAsync(pageIndex ?? 0, pageSize ?? 12, unreadOnly ?? false, cancellationToken)).ToOk())
            .RequireAuthorization(AuthorizationSetup.SignedInPolicy);
        group.MapGet("/{id:int}", async (int id, IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.GetAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(AuthorizationSetup.SignedInPolicy);
        group.MapPost("/{id:int}/read", async (int id, IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.MarkReadAsync(id, cancellationToken)).ToNoContent())
            .RequireAuthorization(AuthorizationSetup.SignedInPolicy);
        group.MapPost("/{id:int}/acknowledge", async (int id, IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.AcknowledgeAsync(id, cancellationToken)).ToNoContent())
            .RequireAuthorization(AuthorizationSetup.SignedInPolicy);
        group.MapGet("/files/{fileId:int}", async (int fileId, IMyAnnouncements mine, CancellationToken cancellationToken) =>
            (await mine.DownloadAsync(fileId, cancellationToken)).ToAttachmentFile())
            .RequireAuthorization(AuthorizationSetup.SignedInPolicy);
    }

    private sealed record PublishBody(string? RowVersion, DateTimeOffset? PublishAt);

    private sealed record PinBody(string? RowVersion, bool IsPinned);
}
