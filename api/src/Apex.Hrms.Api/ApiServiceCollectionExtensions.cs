using Apex.Hrms.Application.Notifications;
using System.Diagnostics;
using Apex.Hrms.Api.Auth;
using Apex.Hrms.Api.Authorization;
using Apex.Hrms.Api.Hosting;
using Apex.Hrms.Api.Http;
using Microsoft.AspNetCore.Http.Features;

namespace Apex.Hrms.Api;

internal static class ApiServiceCollectionExtensions
{
    public const string CorsPolicyName = "Frontend";

    public static IServiceCollection AddApi(this IServiceCollection services, IConfiguration configuration, IHostEnvironment environment)
    {
        services.AddOpenApi();
        services.ConfigureHttpJsonOptions(options =>
        {
            options.SerializerOptions.Converters.Add(new TimeOnlyJsonConverter());

            // The Excel import contract names strategies, modes and statuses as text (ImportStrategy "InsertOnly" ...).
            options.SerializerOptions.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter());
        });
        services.AddHrmsAuthentication(configuration, environment.IsDevelopment());
        services.AddHrmsAuthorization();

        // Make malformed requests flow through the exception handler so they get the same problem shape.
        services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);
        services.AddExceptionHandler<ApiExceptionHandler>();
        services.AddProblemDetails(options => options.CustomizeProblemDetails = context =>
        {
            var problem = context.ProblemDetails;
            problem.Extensions.TryAdd(ApiProblems.CodeKey, ApiProblems.TypeFor(problem.Status ?? context.HttpContext.Response.StatusCode).ToString());
            problem.Extensions[ApiProblems.TraceIdKey] = Activity.Current?.Id ?? context.HttpContext.TraceIdentifier;
        });

        var origins = configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        services.AddCors(options => options.AddPolicy(
            CorsPolicyName,
            policy => policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod()));

        // Applies scheduled shift moves when they fall due. The web host only: the command line host never starts it.
        if (configuration.GetValue(ShiftAssignmentActivator.EnabledKey, true))
        {
            services.AddHostedService<ShiftAssignmentActivator>();
        }

        // Publishes scheduled announcements. The web host only, too.
        if (configuration.GetValue(AnnouncementPublisher.EnabledKey, true))
        {
            services.AddHostedService<AnnouncementPublisher>();
        }

        // Sends notifications to phones. The web host only, and only when a Firebase service account key is configured.
        if (configuration[PushNotificationWorker.CredentialsFileKey] is { Length: > 0 } credentialsFile)
        {
            services.AddSingleton<IPushSender>(_ => FcmPushSender.FromFile(credentialsFile));
            services.AddSingleton(new PushSettings(configuration.GetValue(PushNotificationWorker.HideContentKey, false)));
            services.AddScoped<PushDispatcher>();
            services.AddHostedService<PushNotificationWorker>();
        }

        // Removes punch locations past the retention period. The web host only, too.
        if (configuration.GetValue(PunchLocationCleaner.EnabledKey, true))
        {
            services.AddHostedService<PunchLocationCleaner>();
        }

        // Removes the family members of employees who left more than the retention period ago. The web host only, too.
        if (configuration.GetValue(FamilyMemberCleaner.EnabledKey, true))
        {
            services.AddHostedService<FamilyMemberCleaner>();
        }

        return services;
    }
}
