using Apex.Hrms.Api.Authorization;
using Apex.Hrms.Api.Http;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.Organization.Branches;
using Apex.Hrms.Application.Organization.Companies;
using Apex.Hrms.Application.Organization.Companies.Logos;
using Apex.Hrms.Application.Organization.Departments;
using Apex.Hrms.Application.Organization.JobGrades;
using Apex.Hrms.Application.Organization.Positions;
using Apex.Hrms.Application.Organization.Sections;
using Microsoft.AspNetCore.Mvc;

namespace Apex.Hrms.Api.Endpoints;

internal static class OrganizationEndpoints
{
    private const string Tag = "Organization";

    private static readonly PermissionModule Module = PermissionModule.Organization;

    public static IEndpointRouteBuilder MapOrganizationEndpoints(this IEndpointRouteBuilder app)
    {
        var companies = app.MapCrud<CompanyDto, CompanyCreateRequest, CompanyUpdateRequest, CompanyFilter>("/api/companies", Tag, Module);
        companies.MapStatusCommands<CompanyDto>(Module);
        MapCompanyLogo(companies);
        app.MapCrud<BranchDto, BranchCreateRequest, BranchUpdateRequest, BranchFilter>("/api/branches", Tag, Module)
            .MapStatusCommands<BranchDto>(Module);
        app.MapCrud<DepartmentDto, DepartmentCreateRequest, DepartmentUpdateRequest, DepartmentFilter>("/api/departments", Tag, Module)
            .MapStatusCommands<DepartmentDto>(Module);
        app.MapCrud<SectionDto, SectionCreateRequest, SectionUpdateRequest, SectionFilter>("/api/sections", Tag, Module)
            .MapStatusCommands<SectionDto>(Module);
        app.MapCrud<JobGradeDto, JobGradeCreateRequest, JobGradeUpdateRequest, JobGradeFilter>("/api/job-grades", Tag, Module)
            .MapStatusCommands<JobGradeDto>(Module);
        app.MapCrud<PositionDto, PositionCreateRequest, PositionUpdateRequest, PositionFilter>("/api/positions", Tag, Module)
            .MapStatusCommands<PositionDto>(Module);

        // Names for dropdowns and table columns on every screen: ids, codes, names, parent ids, job grade level and status of
        // every record (inactive too), and nothing else. Non-personal reference data, so any signed-in user may read it: the
        // signed-in policy of /api/me/payslips. The session validator still ends the session of an account that can no longer sign in.
        app.MapGet(
            "/api/organization/lookup",
            async (IOrganizationLookupHandler handler, CancellationToken cancellationToken) =>
                (await handler.HandleAsync(cancellationToken)).ToOk())
            .WithTags(Tag)
            .RequireAuthorization(AuthorizationSetup.SignedInPolicy);
        return app;
    }

    /// <summary>
    /// The company logo. Upload and remove need the same permission as <c>PUT /api/companies/{id}</c> (organization:Edit). The upload is
    /// multipart: one file part <c>file</c> (PNG or JPEG by content, at most 1 MB) and the text part <c>rowVersion</c>; the company is
    /// checked before a byte of the body is read. The picture is served from the address stored in <c>logoUrl</c>, inline (it is an
    /// <c>img</c> source on the same origin); its key is new on every upload, so the browser may keep it for a session window.
    /// </summary>
    private static void MapCompanyLogo(RouteGroupBuilder group)
    {
        var edit = Module.PolicyName(Permission.Edit);

        group.MapPost(
            "/{id:int}/logo",
            async (int id, HttpRequest request, ICompanyLogoHandler handler, CancellationToken cancellationToken) =>
            {
                var allowed = await handler.PrecheckUploadAsync(id, cancellationToken);
                if (allowed.IsFailure)
                {
                    return Results.Problem(ApiProblems.From(allowed.Error));
                }

                var form = await EvidenceUploadReader.ReadFormAsync(request, extraField: null, UploadLimits.CompanyLogo, cancellationToken);
                return form.IsFailure
                    ? Results.Problem(ApiProblems.From(form.Error))
                    : (await handler.UploadAsync(id, form.Value.Upload, cancellationToken)).ToOk();
            })
            .WithTags(Tag)
            .RequireAuthorization(edit)
            .RequireRateLimiting(CompanyLogoUploadRateLimit.Policy);

        group.MapDelete("/{id:int}/logo", async (int id, [FromBody] VersionedBody? body, ICompanyLogoHandler handler, CancellationToken cancellationToken) =>
            (await handler.RemoveAsync(id, body?.RowVersion, cancellationToken)).ToOk())
            .WithTags(Tag)
            .RequireAuthorization(edit);

        // Any signed-in user may load it: it is the letterhead of printed profiles and letters, and the company name is on every screen.
        group.MapGet(
            "/{id:int}/logo/{key:regex(^(?-i)[0-9a-f]{{32}}$)}",
            async (int id, string key, ICompanyLogoHandler handler, CancellationToken cancellationToken) =>
            {
                var logo = await handler.OpenAsync(id, key, cancellationToken);
                return logo.IsSuccess
                    ? Results.File(logo.Value.Content, logo.Value.ContentType)
                    : Results.Problem(ApiProblems.From(logo.Error));
            })
            .WithTags(Tag)
            .RequireAuthorization(AuthorizationSetup.SignedInPolicy)
            .WithMetadata(PrivateSessionCache.Instance);
    }
}
