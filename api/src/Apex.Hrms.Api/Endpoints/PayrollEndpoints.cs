using Apex.Hrms.Api.Authorization;
using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Payroll.Absences;
using Apex.Hrms.Application.Payroll.Assignments;
using Apex.Hrms.Application.Payroll.Bonuses;
using Apex.Hrms.Application.Payroll.Components;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Proration;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Payroll.Structures;
using Apex.Hrms.Application.UseCases;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.Api.Endpoints;

/// <summary>
/// The payroll module. ALL FIGURES ARE DEMONSTRATION FIGURES, not statutory tax or social security calculations. Salary
/// amounts and payslips are personal data: every route needs a payroll permission, the lists of salaries and payslips are
/// paged only, and no response carries more than the masked bank account.
/// The database seed has no payroll Delete (only View, Create, Edit and Approve), so deleting a component, a structure,
/// a salary assignment, an overtime policy or a draft period needs payroll:Edit.
/// </summary>
internal static class PayrollEndpoints
{
    private const string Tag = "Payroll";

    private static readonly PermissionModule Module = PermissionModule.Payroll;

    private const CrudOperations ReadCreateUpdate = CrudOperations.Read | CrudOperations.Create | CrudOperations.Update;

    public static IEndpointRouteBuilder MapPayrollEndpoints(this IEndpointRouteBuilder app)
    {
        MapDeleteWithEdit<SalaryComponentDto>(
            app.MapCrud<SalaryComponentDto, SalaryComponentCreateRequest, SalaryComponentUpdateRequest, SalaryComponentFilter>(
                "/api/salary-components", Tag, Module, ReadCreateUpdate)
            .MapStatusCommands<SalaryComponentDto>(Module));
        var structures = app.MapCrud<SalaryStructureDto, SalaryStructureCreateRequest, SalaryStructureUpdateRequest, SalaryStructureFilter>(
                "/api/salary-structures", Tag, Module, ReadCreateUpdate)
            .MapStatusCommands<SalaryStructureDto>(Module);
        MapDeleteWithEdit<SalaryStructureDto>(structures);

        // Who is on each structure today (counts and a few employee ids, no salary figures) and who last changed it.
        structures.MapGet("/summary", async (ISalaryStructureSummaryHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.View));

        MapAssignments(app);
        MapPayItems(app);
        MapAttendanceBonus(app);
        MapAbsenceDeduction(app);
        MapProration(app);
        MapOvertimePolicies(app);
        MapRuns(app);
        MapPayslips(app);
        return app;
    }

    /// <summary>
    /// Salaries are personal data, so there is deliberately no "get all": assignments are only listed through /query, in
    /// pages of a limited size. An employee's salary history is /query?employeeId=..&amp;sort=effectiveFrom:desc.
    /// </summary>
    private static void MapAssignments(IEndpointRouteBuilder app)
    {
        var group = app.MapCrud<SalaryAssignmentDto, SalaryAssignmentCreateRequest, SalaryAssignmentUpdateRequest, SalaryAssignmentFilter>(
            "/api/salary-assignments",
            Tag,
            Module,
            CrudOperations.Create | CrudOperations.Update);
        MapDeleteWithEdit<SalaryAssignmentDto>(group);

        var view = Module.PolicyName(Permission.View);
        group.MapGet(
            "/query",
            async (
                [AsParameters] PageQuery page,
                [AsParameters] SalaryAssignmentFilter filter,
                IQueryHandler<SalaryAssignmentDto, SalaryAssignmentFilter> handler,
                CancellationToken cancellationToken) =>
                (await handler.HandleAsync(page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet("/{id:int}", async (int id, IGetByIdHandler<SalaryAssignmentDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // What the assign, revise and edit forms would save: band, previous salary, change and a sample month of pay. Saves nothing.
        group.MapPost(
                "/preview",
                async ([FromBody] SalaryPreviewRequest? request, ISalaryPreviewHandler handler, CancellationToken cancellationToken) =>
                    (await handler.HandleAsync(request ?? new SalaryPreviewRequest(0, 0, 0, default), cancellationToken)).ToOk())
            .RequireAuthorization(view);
    }

    /// <summary>
    /// Monthly pay items: one-off earnings and deductions of an employee in a month, in a salary component. Reads need payroll:View
    /// and follow the salary scope (payroll:Approve sees everyone's items, anyone else only their own); create needs payroll:Create,
    /// update and delete payroll:Edit. Items of a month whose payroll period is past draft are locked (409).
    /// </summary>
    private static void MapPayItems(IEndpointRouteBuilder app)
    {
        var group = app.MapCrud<PayItemDto, PayItemCreateRequest, PayItemUpdateRequest, PayItemFilter>(
            "/api/pay-items",
            Tag,
            Module,
            CrudOperations.Create | CrudOperations.Update);
        MapDeleteWithEdit<PayItemDto>(group);

        var view = Module.PolicyName(Permission.View);
        group.MapGet(
            "/query",
            async (
                [AsParameters] PageQuery page,
                [AsParameters] PayItemFilter filter,
                IQueryHandler<PayItemDto, PayItemFilter> handler,
                CancellationToken cancellationToken) =>
                (await handler.HandleAsync(page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet("/{id:int}", async (int id, IGetByIdHandler<PayItemDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // The header of the screen for one month: totals per component and type, and the payroll period of the month (locked or not).
        group.MapGet("/summary", async (int? year, int? month, IPayItemSummaryHandler handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(year, month, cancellationToken)).ToOk())
            .RequireAuthorization(view);
    }

    /// <summary>
    /// The attendance bonus: its rules (one for every company, one per company that has its own; only a company's own rule can be
    /// deleted) and the generator that turns a month's attendance into pay items. The generator answers with salary figures, so its
    /// handler also requires payroll:Approve (403 otherwise); save false only shows what would happen.
    /// </summary>
    private static void MapAttendanceBonus(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/bonus-policies").WithTags(Tag);
        group.MapGet("/", async (IAttendanceBonusPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.ListAsync(cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.View));
        group.MapPost("/", async (AttendanceBonusPolicyRequest request, IAttendanceBonusPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.CreateAsync(request, cancellationToken)).ToCreated(dto => $"/api/bonus-policies/{dto.Id}"))
            .RequireAuthorization(Module.PolicyName(Permission.Create));
        group.MapPut("/{id:int}", async (int id, AttendanceBonusPolicyRequest request, IAttendanceBonusPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.UpdateAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IAttendanceBonusPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.DeleteAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));

        app.MapPost(
                "/api/pay-items/generate-attendance-bonus",
                async ([FromBody] AttendanceBonusGenerateRequest? body, IAttendanceBonusGenerator generator, CancellationToken cancellationToken) =>
                    (await generator.GenerateAsync(body?.Year ?? 0, body?.Month ?? 0, body?.Save ?? false, cancellationToken)).ToOk())
            .WithTags(Tag)
            .RequireAuthorization(Module.PolicyName(Permission.Create));
    }

    /// <summary>
    /// The absence deduction rules (one for every company, one per company that has its own; only a company's own rule can be
    /// deleted). Payroll processing applies them; the rules hold no salary figures.
    /// </summary>
    private static void MapAbsenceDeduction(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/absence-policies").WithTags(Tag);
        group.MapGet("/", async (IAbsenceDeductionPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.ListAsync(cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.View));
        group.MapPost("/", async (AbsenceDeductionPolicyRequest request, IAbsenceDeductionPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.CreateAsync(request, cancellationToken)).ToCreated(dto => $"/api/absence-policies/{dto.Id}"))
            .RequireAuthorization(Module.PolicyName(Permission.Create));
        group.MapPut("/{id:int}", async (int id, AbsenceDeductionPolicyRequest request, IAbsenceDeductionPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.UpdateAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IAbsenceDeductionPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.DeleteAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
    }

    /// <summary>
    /// The salary proration rules (one for every company, one per company that has its own; only a company's own rule can be
    /// deleted). Payroll processing applies them to a part month; the rules hold no salary figures.
    /// </summary>
    private static void MapProration(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/proration-policies").WithTags(Tag);
        group.MapGet("/", async (IProrationPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.ListAsync(cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.View));
        group.MapPost("/", async (ProrationPolicyRequest request, IProrationPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.CreateAsync(request, cancellationToken)).ToCreated(dto => $"/api/proration-policies/{dto.Id}"))
            .RequireAuthorization(Module.PolicyName(Permission.Create));
        group.MapPut("/{id:int}", async (int id, ProrationPolicyRequest request, IProrationPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.UpdateAsync(id, request, cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
        group.MapDelete("/{id:int}", async (int id, [FromBody] VersionedBody? body, IProrationPolicyHandler handler, CancellationToken cancellationToken) =>
            (await handler.DeleteAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));
    }

    /// <summary>
    /// Overtime policies are dated versions: a version a payslip used is never edited or deleted, only revised (a new version from a
    /// later date) or ended. The preview works out one entry and saves nothing.
    /// </summary>
    private static void MapOvertimePolicies(IEndpointRouteBuilder app)
    {
        var group = app.MapCrud<OvertimePolicyDto, OvertimePolicyCreateRequest, OvertimePolicyUpdateRequest, OvertimePolicyFilter>(
            "/api/overtime-policies",
            Tag,
            Module,
            ReadCreateUpdate);
        MapDeleteWithEdit<OvertimePolicyDto>(group);
        group
            .MapCommand<OvertimePolicyDto, OvertimePolicyReviseRequest, ReviseOvertimePolicyCommand>(
                "revise",
                Module,
                (id, body) => new ReviseOvertimePolicyCommand(id, body))
            .MapCommand<OvertimePolicyDto, EndOvertimePolicyBody, EndOvertimePolicyCommand>(
                "end",
                Module,
                (id, body) => new EndOvertimePolicyCommand(id, body?.RowVersion, body?.EffectiveTo));
        group.MapPost(
                "/preview",
                async ([FromBody] OvertimePreviewRequest? request, IOvertimePreviewHandler handler, CancellationToken cancellationToken) =>
                    (await handler.HandleAsync(request ?? new OvertimePreviewRequest(), cancellationToken)).ToOk())
            .RequireAuthorization(Module.PolicyName(Permission.View));
    }

    /// <summary>
    /// A run starts in Draft and moves only through commands, never through PUT. Preparing (create, change a draft, delete a
    /// draft, process) is payroll:Edit or Create; approving, marking paid and returning a processed run to draft are payroll:Approve,
    /// so the people who prepare a run cannot reverse an approval. Nobody approves a run they processed.
    /// </summary>
    private static void MapRuns(IEndpointRouteBuilder app)
    {
        var group = app.MapCrud<PayrollRunDto, PayrollRunCreateRequest, PayrollRunUpdateRequest, PayrollRunFilter>(
            "/api/payroll-runs",
            Tag,
            Module,
            ReadCreateUpdate);
        MapDeleteWithEdit<PayrollRunDto>(group);

        group
            .MapCommand<PayrollRunDto, ProcessPayrollRunCommand>("process", Module, Permission.Edit)
            .MapCommand<PayrollRunDto, ApprovePayrollRunCommand>("approve", Module, Permission.Approve)
            .MapCommand<PayrollRunDto, MarkPayrollRunPaidCommand>("mark-paid", Module, Permission.Approve)
            .MapCommand<PayrollRunDto, ReturnToDraftBody, ReturnPayrollRunToDraftCommand>(
                "return-to-draft",
                Module,
                (id, body) => new ReturnPayrollRunToDraftCommand(id, body?.RowVersion, body?.Reason),
                Permission.Approve);
    }

    /// <summary>
    /// Payslips are read only: processing a run makes them and returning the run to draft removes them. There is no "get all":
    /// a run's payslips and an employee's payslips are /query filtered by runId or employeeId.
    /// </summary>
    private static void MapPayslips(IEndpointRouteBuilder app)
    {
        var view = Module.PolicyName(Permission.View);
        var group = app.MapGroup("/api/payslips").WithTags(Tag);
        group.MapGet(
            "/query",
            async (
                [AsParameters] PageQuery page,
                [AsParameters] PayslipFilter filter,
                IQueryHandler<PayslipDto, PayslipFilter> handler,
                CancellationToken cancellationToken) =>
                (await handler.HandleAsync(page.ToRequest(filter), cancellationToken)).ToOk())
            .RequireAuthorization(view);
        group.MapGet("/{id:int}", async (int id, IGetByIdHandler<PayslipDto> handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // How each overtime entry of the payslip was worked out.
        group.MapGet("/{id:int}/overtime", async (int id, IPayslipOvertimeHandler handler, CancellationToken cancellationToken) =>
            (await handler.HandleAsync(id, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // Which payslips of a run their employees have opened in self-service.
        group.MapGet("/views", async (int runId, IPayslipViewsHandler handler, CancellationToken cancellationToken) =>
            (await handler.ForRunAsync(runId, cancellationToken)).ToOk())
            .RequireAuthorization(view);

        // Generated on request, never stored. ?ids=1,2,3 limits the ZIP to those payslips of the run.
        group.MapGet("/{id:int}/pdf", async (int id, IPayslipDocumentsHandler handler, CancellationToken cancellationToken) =>
            (await handler.PdfAsync(id, cancellationToken)).ToFile())
            .RequireAuthorization(view);
        group.MapGet("/zip", async (int runId, string? ids, IPayslipDocumentsHandler handler, CancellationToken cancellationToken) =>
            (await handler.ZipAsync(runId, ParseIds(ids), cancellationToken)).ToFile())
            .RequireAuthorization(view);

        // Full account numbers: payroll:View AND employees:ViewBank (both policies must pass; the handler checks the second again).
        group.MapGet("/bank-transfer", async (int runId, IPayslipDocumentsHandler handler, CancellationToken cancellationToken) =>
            (await handler.BankTransferAsync(runId, cancellationToken)).ToFile())
            .RequireAuthorization(view)
            .RequireAuthorization(PermissionModule.Employees.PolicyName(Permission.ViewBank));
    }

    /// <summary>"1,2,3" → [1, 2, 3]; anything that is not a positive number is skipped. Null when there are none.</summary>
    private static int[]? ParseIds(string? ids)
    {
        var parsed = (ids ?? string.Empty)
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(part => int.TryParse(part, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var id) ? id : 0)
            .Where(id => id > 0)
            .Distinct()
            .ToArray();
        return parsed.Length == 0 ? null : parsed;
    }

    /// <summary>
    /// <c>DELETE {group}/{id}</c> with body <c>{ "rowVersion": "..." }</c>, authorized by payroll:Edit (the module has no Delete).
    /// The shared CRUD mapping would ask for a payroll:Delete policy that does not exist.
    /// </summary>
    private static void MapDeleteWithEdit<TDto>(RouteGroupBuilder group) =>
        group.MapDelete(
            "/{id:int}",
            async (int id, [FromBody] VersionedBody? body, IDeleteHandler<TDto> handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(id, body?.RowVersion, cancellationToken)).ToNoContent())
            .RequireAuthorization(Module.PolicyName(Permission.Edit));

    /// <summary>Body of end: <c>{ "effectiveTo": "yyyy-MM-dd", "rowVersion": "..." }</c>.</summary>
    private sealed record EndOvertimePolicyBody(DateOnly? EffectiveTo, string? RowVersion);

    /// <summary>Body of return-to-draft: <c>{ "rowVersion": "...", "reason": "..." }</c>. The reason is optional.</summary>
    private sealed record ReturnToDraftBody(string? RowVersion, string? Reason);
}
