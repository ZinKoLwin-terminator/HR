using Apex.Hrms.Infrastructure.Email;
using Apex.Hrms.Infrastructure.Evidence;
using Apex.Hrms.Infrastructure.Security;
using Apex.Hrms.Mobile.Application;
using Apex.Hrms.Mobile.Infrastructure;
using Apex.Hrms.MobileApi.Endpoints;
using Apex.Hrms.MobileApi.Hosting;

namespace Apex.Hrms.MobileApi;

/// <summary>
/// The host of the employee mobile app's API. A class in a namespace rather than top-level statements, so its name does not
/// clash with the web API's global <c>Program</c> where a test project references both.
/// </summary>
public sealed partial class Program
{
    private Program()
    {
    }

    public static async Task Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);

        MobileApiExtensions.EnsureHostFilteringIsConfigured(builder.Configuration, builder.Environment);

        // Clean Architecture: Mobile.Domain (session rules) <- Mobile.Application (use cases, ports; builds on the shared HRMS use
        // cases of api/src) <- Mobile.Infrastructure (EF, Identity, JWT and PDF adapters; the shared HRMS infrastructure) <- this
        // host (HTTP only). The shared file stores and grievance pseudonyms need the content root, so they are added here, with the
        // same configuration keys as the web API (Kpi:EvidenceFolder, Grievance:FileFolder, Announcement:FileFolder, Employee:PhotoFolder, Grievance:PseudonymKey): both hosts
        // must point at the same folders and use the same pseudonym key.
        builder.Services
            .AddMobileApplication()
            .AddMobileInfrastructure(builder.Configuration)
            // Password-reset mail (forgot-password): a file in App_Data/dev-mail in Development, Email:Smtp:* anywhere else. Without
            // this the shared default sender refuses every mail, so forgot-password would always answer 503.
            .AddEmailSender(builder.Configuration, builder.Environment.IsDevelopment(), builder.Environment.ContentRootPath)
            .AddEvidenceStorage(builder.Configuration, builder.Environment.ContentRootPath)
            .AddGrievanceFileStorage(builder.Configuration, builder.Environment.ContentRootPath)
            .AddAnnouncementFileStorage(builder.Configuration, builder.Environment.ContentRootPath)
            .AddEmployeePhotoStorage(builder.Configuration, builder.Environment.ContentRootPath)
            .AddCompanyLogoStorage(builder.Configuration, builder.Environment.ContentRootPath)
            .AddGrievancePseudonyms(builder.Configuration)
            .AddMobileApi(builder.Configuration);

        var app = builder.Build();

        app.UseMobileSwaggerUi();
        app.UseMobileApiPipeline();
        app.MapMobileOpenApi();
        app.MapMobileHealthEndpoints();
        app.MapMobileAuthEndpoints();
        app.MapMobileSelfServiceEndpoints();
        app.MapMobileGrievanceEndpoints();
        app.MapMobileAnnouncementEndpoints();
        app.MapMobilePerformanceEndpoints();
        app.MapMobileRequestEndpoints();
        app.MapMobileTeamEndpoints();

        await app.RunAsync();
    }
}
