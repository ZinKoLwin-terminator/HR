using Apex.Hrms.Api.Authorization;
using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.Balances;
using Apex.Hrms.Application.Leave.Calendar;
using Apex.Hrms.Application.Leave.LeavePolicies;
using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.UseCases;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.Api.Endpoints;

internal static class LeaveEndpoints
{
    private const string Tag = "Leave";

    private static readonly PermissionModule Module = PermissionModule.Leave;

    public static IEndpointRouteBuilder MapLeaveEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapCrud<LeaveTypeDto, LeaveTypeCreateRequest, LeaveTypeUpdateRequest, LeaveTypeFilter>("/api/leave-types", Tag, Module)
            .MapStatusCommands<LeaveTypeDto>(Module);
        app.MapCrud<LeavePolicyDto, LeavePolicyCreateRequest, LeavePolicyUpdateRequest, LeavePolicyFilter>("/api/leave-policies", Tag, Module)
            .MapStatusCommands<LeavePolicyDto>(Module);

        // Head counts by grade and employment type are for the people who manage policies (leave:Edit), and only
        // count the employees the caller may see.
        app.MapGet(
            "/api/leave-policies/usage",
            async (ILeavePolicyUsageHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(cancellationToken)).ToOk())
            .WithTags(Tag)
            .RequireAuthorization(Module.PolicyName(Permission.Edit));

        MapSandwichRules(app);
        MapApplications(app);
        MapBalancesAndCalendar(app);
        return app;
    }

    /// <summary>
    /// The sandwich leave rules (one for every company, one per company that has its own; only a company's own rule can be deleted).
    /// Every employee has leave:Create for their own requests, so each change of a rule needs leave:Edit.
    /// </summary>
    private static void MapSandwichRules(IEndpointRouteBuilder app)
    {
        var edit = Module.PolicyName(Permission.Edit);
        var group = app.MapGroup("/api/sandwich-leave-rules").WithTags(Tag);
        group.MapGet("/", async (ISandwichLeaveRuleHandler handler, CancellationToken cancellationToken) =>
            (await handler.ListAsync(cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.View));
        group.MapPost("/", async (SandwichLeaveRuleRequest request, ISandwichLeaveRuleHandler handler, CancellationToken cancellationToken) =>
            (await handler.CreateAsync(request, cancellationToken)).ToCreated(dto => $"/api/sandwich-leave-rules/{dto.Id}"))
            .RequireAuthorization(edit);
        group.MapPut("/{id:int}", async (int id, SandwichLeaveRuleRequest request, ISandwichLeaveRuleHandler handler, CancellationToken cancellationToken) =>
            (await handler.UpdateAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(edit);
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, ISandwichLeaveRuleHandler handler, CancellationToken cancellationToken) =>
            (await handler.DeleteAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(edit);
    }

    /// <summary>
    /// Create, update and delete come from the shared CRUD mapping. Status never changes through PUT: each move is a
    /// command. Submitting and cancelling belong to the person who makes the request (leave:Create, which every
    /// employee has); deciding needs leave:Approve.
    /// </summary>
    private static void MapApplications(IEndpointRouteBuilder app)
    {
        // There is deliberately no "get all": applications carry reasons (sometimes medical), so they are only listed
        // through /query, in pages of a limited size.
        var group = app.MapCrud<LeaveApplicationDto, LeaveApplicationCreateRequest, LeaveApplicationUpdateRequest, LeaveApplicationFilter>(
            "/api/leave-applications",
            Tag,
            Module,
            CrudOperations.Create | CrudOperations.Update | CrudOperations.Delete);

        var view = Module.PolicyName(Permission.View);
        group.MapGet(
            "/query",
            async (
                [AsParameters] PageQuery page,
                [AsParameters] LeaveApplicationFilter filter,
                IQueryHandler<LeaveApplicationDto, LeaveApplicationFilter> handler,
                CancellationToken cancellationToken) =>
                (await handler.HandleAsync(page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet("/{id:int}", async (int id, IGetByIdHandler<LeaveApplicationDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // What the sandwich rule would make unpaid: for the request form, and for the approver of a submitted application.
        group.MapGet("/unpaid-days", async ([AsParameters] UnpaidLeavePreviewRequest request, IUnpaidLeavePreviewHandler handler, CancellationToken cancellationToken) =>
            (await handler.ForRequestAsync(request, cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet("/{id:int}/unpaid-days", async (int id, IUnpaidLeavePreviewHandler handler, CancellationToken cancellationToken) =>
            (await handler.ForApplicationAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        MapApplicationCommands(group);
    }

    private static void MapApplicationCommands(RouteGroupBuilder group) => group
        .MapCommand<LeaveApplicationDto, SubmitLeaveCommand>("submit", Module, Permission.Create)
        .MapCommand<LeaveApplicationDto, RemarksBody, ApproveLeaveCommand>(
            "approve",
            Module,
            (id, body) => new ApproveLeaveCommand(id, body?.RowVersion, body?.Remarks),
            Permission.Approve)
        .MapCommand<LeaveApplicationDto, RemarksBody, RejectLeaveCommand>(
            "reject",
            Module,
            (id, body) => new RejectLeaveCommand(id, body?.RowVersion, body?.Remarks),
            Permission.Approve)
        .MapCommand<LeaveApplicationDto, RemarksBody, CancelLeaveCommand>(
            "cancel",
            Module,
            (id, body) => new CancelLeaveCommand(id, body?.RowVersion, body?.Remarks),
            Permission.Create)
        .MapCommand<LeaveApplicationDto, RefreshUnpaidDaysCommand>("refresh-unpaid-days", Module, Permission.Approve)
        .MapCommand<LeaveApplicationDto, WaiveBody, WaiveUnpaidDaysCommand>(
            "waive-unpaid-days",
            Module,
            (id, body) => new WaiveUnpaidDaysCommand(id, body?.RowVersion, body?.Dates, body?.Reason),
            Permission.Approve);

    private static void MapBalancesAndCalendar(IEndpointRouteBuilder app)
    {
        var view = Module.PolicyName(Permission.View);

        app.MapGet(
            "/api/leave/balances",
            async ([FromQuery] int employeeId, [FromQuery] int? year, ILeaveBalanceHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(employeeId, year, cancellationToken)).ToOk())
            .WithTags(Tag)
            .RequireAuthorization(view);

        // The balances page: one request for a page of employees (employeeIds=1&employeeIds=2).
        app.MapGet(
            "/api/leave/balances/employees",
            async ([FromQuery] int[] employeeIds, [FromQuery] int? year, ILeaveBalanceHandler handler, CancellationToken cancellationToken) =>
                (await handler.ForEmployeesAsync(employeeIds, year, cancellationToken)).ToOk())
            .WithTags(Tag)
            .RequireAuthorization(view);

        app.MapGet(
            "/api/leave/calendar",
            async ([AsParameters] LeaveCalendarRequest request, ILeaveCalendarHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(request, cancellationToken)).ToOk())
            .WithTags(Tag)
            .RequireAuthorization(view);
    }

    /// <summary>Body of approve, reject and cancel: <c>{ "rowVersion": "...", "remarks": "..." }</c>. Remarks are required to reject.</summary>
    private sealed record RemarksBody(string? RowVersion, string? Remarks);

    /// <summary>Body of waive-unpaid-days: <c>{ "rowVersion": "...", "dates": ["2027-01-08"], "reason": "..." }</c>. Without dates: every unpaid day.</summary>
    private sealed record WaiveBody(string? RowVersion, IReadOnlyList<DateOnly>? Dates, string? Reason);
}
