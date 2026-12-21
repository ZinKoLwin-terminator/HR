using Apex.Hrms.Api.Authorization;
using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.Background;
using Apex.Hrms.Application.Employees.Photos;
using Apex.Hrms.Application.Employees.Salary;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.UseCases;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.Api.Endpoints;

internal static class EmployeeEndpoints
{
    private const string Route = "/api/employees";
    private const string Tag = "Employees";

    private const int ShiftAssignmentBodyLimit = 16 * 1024;
    /// <summary>
    /// 60 rows at their longest are about 140 KB of UTF-8 when the text is in a script of 3 bytes a character (Myanmar), so the
    /// cap leaves room for that and nothing much more.
    /// </summary>
    private const int BackgroundBodyLimit = 256 * 1024;

    private static readonly PermissionModule Module = PermissionModule.Employees;

    public static IEndpointRouteBuilder MapEmployeeEndpoints(this IEndpointRouteBuilder app)
    {
        // Create, update and delete come from the shared CRUD mapping. There is deliberately no "get all": employees
        // are only listed through /query (pages of at most 200), so no single call returns the whole workforce.
        var group = app.MapCrud<EmployeeDto, EmployeeCreateRequest, EmployeeUpdateRequest, EmployeeFilter>(
            Route,
            Tag,
            Module,
            CrudOperations.Create | CrudOperations.Update | CrudOperations.Delete);

        MapReads(group);
        MapPersonal(group);
        MapBankAccount(group);
        MapBackground(group);
        MapCommands(group);
        MapShiftAssignments(group);
        MapPhoto(group);
        return app;
    }

    private static void MapReads(RouteGroupBuilder group)
    {
        var view = Module.PolicyName(Permission.View);

        group.MapGet(
            "/query",
            async (
                [AsParameters] PageQuery page,
                [AsParameters] EmployeeFilter filter,
                IQueryHandler<EmployeeListItemDto, EmployeeFilter> handler,
                CancellationToken cancellationToken) =>
                (await handler.HandleAsync(page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);

        group.MapGet("/{id:int}", async (int id, IGetByIdHandler<EmployeeDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        group.MapGet("/{id:int}/history", async (int id, IEmployeeHistoryHandler handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // Suggests a code for the form. It consumes a number of the database sequence, so it is not a plain read:
        // the caller needs the right to create employees.
        group.MapGet("/next-code", async (INextEmployeeCodeHandler handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.Create));

        // DEMONSTRATION figures for the employee's current salary; a salary is personal data, so this is a payroll permission.
        group.MapGet("/{id:int}/salary-summary", async (int id, IGetByIdHandler<EmployeeSalarySummaryDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(PermissionModule.Payroll.PolicyName(Permission.View));
    }

    /// <summary>Personal data lives behind its own permission; no other employee endpoint returns it (security review H2).</summary>
    private static void MapPersonal(RouteGroupBuilder group)
    {
        group.MapGet("/{id:int}/personal", async (int id, IGetByIdHandler<EmployeePersonalDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.ViewSensitive));

        group.MapPut(
            "/{id:int}/personal",
            async (int id, EmployeePersonalUpdateRequest request, IUpdateHandler<EmployeePersonalUpdateRequest, EmployeePersonalDto> handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.EditSensitive));
    }

    /// <summary>The salary bank account is a sub-resource with its own permissions; the account number is only returned in full here.</summary>
    private static void MapBankAccount(RouteGroupBuilder group)
    {
        group.MapGet("/{id:int}/bank-account", async (int id, IGetByIdHandler<BankAccountDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.ViewBank));

        group.MapPut(
            "/{id:int}/bank-account",
            async (int id, BankAccountUpdateRequest request, IUpdateHandler<BankAccountUpdateRequest, BankAccountDto> handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.EditBank));
    }

    /// <summary>
    /// The employee's background (family members, earlier jobs, qualifications): personal data, so it has the sensitive permissions and
    /// no other endpoint returns it. PUT replaces the three lists at once; the body is at most 60 rows, so it is capped (<see cref="BackgroundBodyLimit"/>).
    /// </summary>
    private static void MapBackground(RouteGroupBuilder group)
    {
        group.MapGet("/{id:int}/background", async (int id, IGetByIdHandler<EmployeeBackgroundDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.ViewSensitive));

        group.MapPut(
            "/{id:int}/background",
            async (int id, EmployeeBackgroundUpdateRequest request, IUpdateHandler<EmployeeBackgroundUpdateRequest, EmployeeBackgroundDto> handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(id, request, cancellationToken)).ToOk())
            .WithMetadata(new RequestSizeLimitAttribute(BackgroundBodyLimit))
            .RequireAuthorization(Module.PolicyName(Permission.EditSensitive));
    }

    /// <summary>Status never changes through PUT: leaving, returning and the other status moves are commands.</summary>
    private static void MapCommands(RouteGroupBuilder group) => group
        .MapCommand<EmployeeDto, ExitBody, ExitEmployeeCommand>(
            "exit",
            Module,
            (id, body) => new ExitEmployeeCommand(id, body?.RowVersion, body?.ExitDate, body?.Status))
        .MapCommand<EmployeeDto, StatusBody, ReinstateEmployeeCommand>(
            "reinstate",
            Module,
            (id, body) => new ReinstateEmployeeCommand(id, body?.RowVersion, body?.Status))
        .MapCommand<EmployeeDto, StatusBody, ChangeEmployeeStatusCommand>(
            "status",
            Module,
            (id, body) => new ChangeEmployeeStatusCommand(id, body?.RowVersion, body?.Status));

    /// <summary>
    /// Moves many employees to a shift from a date (today applies at once, a later date is scheduled). The same power as
    /// changing the shift through PUT, so the same permission. The body is at most 200 ids, so it is capped at 16 KiB. The delete
    /// cancels one scheduled move of one employee, named by its start date.
    /// </summary>
    private static void MapShiftAssignments(RouteGroupBuilder group)
    {
        group.MapPost(
            "/shift-assignments",
            async ([FromBody] ShiftAssignmentRequest? request, IShiftAssignmentHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(request ?? new ShiftAssignmentRequest(null, null, null), cancellationToken)).ToOk())
            .WithMetadata(new RequestSizeLimitAttribute(ShiftAssignmentBodyLimit))
            .RequireAuthorization(Module.PolicyName(Permission.Edit));

        group.MapDelete(
            "/{id:int}/scheduled-shifts/{effectiveFrom}",
            async (int id, DateOnly effectiveFrom, ICancelScheduledShiftHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(id, effectiveFrom, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
    }

    /// <summary>
    /// The profile photo. Upload and remove need the same permission as <c>PUT /api/employees/{id}</c> (employees:Edit) and reach only the
    /// employees that PUT reaches (the caller's access scope; outside it the employee does not exist). The upload is multipart: one file
    /// part <c>file</c> (PNG or JPEG by content, at most 1 MB) and the text part <c>rowVersion</c>; the employee is checked before a byte
    /// of the body is read. The picture is served from the address stored in <c>photoUrl</c>, inline (it is an <c>img</c> source on the
    /// same origin), with the type its bytes show; its key is new on every upload, so the browser may keep it for a session window (<see cref="PrivateSessionCache"/>).
    /// </summary>
    private static void MapPhoto(RouteGroupBuilder group)
    {
        var edit = Module.PolicyName(Permission.Edit);

        group.MapPost(
            "/{id:int}/photo",
            async (int id, HttpRequest request, IEmployeePhotoHandler handler, CancellationToken cancellationToken) =>
            {
                var allowed = await handler.PrecheckUploadAsync(id, cancellationToken);
                if (allowed.IsFailure)
                {
                    return Results.Problem(ApiProblems.From(allowed.Error));
                }

                var form = await EvidenceUploadReader.ReadFormAsync(request, extraField: null, UploadLimits.EmployeePhoto, cancellationToken);
                return form.IsFailure
                    ? Results.Problem(ApiProblems.From(form.Error))
                    : (await handler.UploadAsync(id, form.Value.Upload, cancellationToken)).ToOk();
            })
            .RequireAuthorization(edit)
            .RequireRateLimiting(EmployeePhotoUploadRateLimit.Policy);

        group.MapDelete("/{id:int}/photo", async (int id, [FromBody] VersionedBody? body, IEmployeePhotoHandler handler, CancellationToken cancellationToken) =>
            (await handler.RemoveAsync(id, body?.RowVersion, cancellationToken)).ToOk())
            .RequireAuthorization(edit);

        group.MapGet(
            "/{id:int}/photo/{key:regex(^(?-i)[0-9a-f]{{32}}$)}",
            async (int id, string key, IEmployeePhotoHandler handler, CancellationToken cancellationToken) =>
            {
                var photo = await handler.OpenAsync(id, key, cancellationToken);
                return photo.IsSuccess
                    ? Results.File(photo.Value.Content, photo.Value.ContentType)
                    : Results.Problem(ApiProblems.From(photo.Error));
            })
            .RequireAuthorization(Module.PolicyName(Permission.View))
            .WithMetadata(PrivateSessionCache.Instance);
    }

    /// <summary>Body of <c>POST /api/employees/{id}/exit</c>: <c>status</c> is Resigned or Terminated.</summary>
    private sealed record ExitBody(string? RowVersion, DateOnly? ExitDate, string? Status);

    /// <summary>Body of <c>reinstate</c> (status optional, default Active) and <c>status</c> (required).</summary>
    private sealed record StatusBody(string? RowVersion, string? Status);
}
