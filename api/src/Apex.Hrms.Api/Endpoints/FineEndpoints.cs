using Apex.Hrms.Api.Authorization;
using Apex.Hrms.Api.Http;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.UseCases;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.Api.Endpoints;

/// <summary>
/// The fine module: types, attendance rules, and the fines of the employees. A fine is personal data: the list is paged only and every
/// route needs a fines permission. Payroll deducts approved fines when a run is processed; nothing here writes a payslip. The database
/// seed has no fines Delete, so deleting needs fines:Edit.
/// </summary>
internal static class FineEndpoints
{
    private const string Tag = "Fines";

    private static readonly PermissionModule Module = PermissionModule.Fines;

    public static IEndpointRouteBuilder MapFineEndpoints(this IEndpointRouteBuilder app)
    {
        MapTypes(app);
        MapPolicies(app);
        MapFines(app);
        return app;
    }

    private static void MapTypes(IEndpointRouteBuilder app)
    {
        var group = app.MapCrud<FineTypeDto, FineTypeCreateRequest, FineTypeUpdateRequest, FineTypeFilter>(
                "/api/fine-types", Tag, Module, CrudOperations.Read | CrudOperations.Create | CrudOperations.Update)
            .MapStatusCommands<FineTypeDto>(Module);
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IDeleteHandler<FineTypeDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
    }

    private static void MapPolicies(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/fine-policies").WithTags(Tag);
        group.MapGet("/", async (IFinePolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.ListAsync(cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.View));
        group.MapPost("/", async (FinePolicyRequest request, IFinePolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.CreateAsync(request, cancellationToken)).ToCreated(dto => $"/api/fine-policies/{dto.Id}"))
            .RequireAuthorization(Module.PolicyName(Permission.Create));
        group.MapPut("/{id:int}", async (int id, FinePolicyRequest request, IFinePolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.UpdateAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IFinePolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.DeleteAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
    }

    private static void MapFines(IEndpointRouteBuilder app)
    {
        var view = Module.PolicyName(Permission.View);
        var create = Module.PolicyName(Permission.Create);
        var edit = Module.PolicyName(Permission.Edit);
        var approve = Module.PolicyName(Permission.Approve);
        var group = app.MapGroup("/api/fines").WithTags(Tag);

        group.MapGet(
            "/query",
            async ([AsParameters] PageQuery page, [AsParameters] FineFilter filter, IFineReadHandler handler, CancellationToken cancellationToken) =>
                (await handler.QueryAsync(page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet("/{id:int}", async (int id, IFineReadHandler handler, CancellationToken cancellationToken) =>
            (await handler.GetAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet(
            "/summary",
            async ([AsParameters] FineFilter filter, string? search, IFineReadHandler handler, CancellationToken cancellationToken) =>
                (await handler.SummaryAsync(filter, search, cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet(
            "/by-employee",
            async ([AsParameters] FineFilter filter, string? search, IFineReadHandler handler, CancellationToken cancellationToken) =>
                (await handler.StaffAsync(filter, search, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // What must be settled before the payroll run can be approved.
        group.MapGet("/issues", async (int runId, IFineReadHandler handler, CancellationToken cancellationToken) =>
            (await handler.IssuesAsync(runId, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        group.MapPost("/", async (FineRequest request, IFineHandler handler, CancellationToken cancellationToken) =>
            (await handler.CreateAsync(request, cancellationToken)).ToCreated(dto => $"/api/fines/{dto.Id}"))
            .RequireAuthorization(create);
        group.MapPut("/{id:int}", async (int id, FineRequest request, IFineHandler handler, CancellationToken cancellationToken) =>
            (await handler.UpdateAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(edit);
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IFineHandler handler, CancellationToken cancellationToken) =>
            (await handler.DeleteAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(edit);

        // save false only shows what would happen.
        group.MapPost("/generate", async ([FromBody] GenerateBody? body, IFineGenerator generator, CancellationToken cancellationToken) =>
            (await generator.GenerateAsync(body?.Year ?? 0, body?.Month ?? 0, body?.Save ?? false, cancellationToken)).ToOk())
            .RequireAuthorization(create);

        group.MapPost("/approve", async ([FromBody] ApproveBody? body, IFineHandler handler, CancellationToken cancellationToken) =>
            (await handler.ApproveAsync(body?.Ids, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
        group.MapPost("/{id:int}/reject", async (int id, [FromBody] DecisionBody? body, IFineHandler handler, CancellationToken cancellationToken) =>
            (await handler.RejectAsync(id, body?.RowVersion, body?.Reason, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
        group.MapPost("/{id:int}/waive", async (int id, [FromBody] DecisionBody? body, IFineHandler handler, CancellationToken cancellationToken) =>
            (await handler.WaiveAsync(id, body?.RowVersion, body?.Reason, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
        group.MapPost("/{id:int}/reopen", async (int id, [FromBody] DecisionBody? body, IFineHandler handler, CancellationToken cancellationToken) =>
            (await handler.ReopenAsync(id, body?.RowVersion, cancellationToken)).ToOk())
            .RequireAuthorization(approve);
    }

    private sealed record GenerateBody(int Year, int Month, bool Save);

    private sealed record ApproveBody(IReadOnlyList<int>? Ids);

    private sealed record DecisionBody(string? RowVersion, string? Reason);
}
