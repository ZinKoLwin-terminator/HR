using Microsoft.OpenApi;

namespace Apex.Hrms.MobileApi.Hosting;

/// <summary>
/// The OpenAPI document (<c>/api/v1/openapi/v1.json</c>) and Swagger UI (<c>/api/v1/swagger</c>), under <c>/api/v1</c> so the reverse
/// proxy that serves the API serves them too. Always on in Development; elsewhere only when <c>OpenApi:Enabled</c> is
/// <see langword="true"/> (UAT; default off, because the document lists every route and field). Both are anonymous, but every call made
/// from Swagger UI still needs an access token: sign in with <c>POST /api/v1/auth/login</c>, then paste the access token into
/// "Authorize".
/// </summary>
internal static class MobileApiDocumentation
{
    public const string EnabledKey = "OpenApi:Enabled";
    public const string DocumentPattern = "/api/v1/openapi/{documentName}.json";
    public const string DocumentPath = "/api/v1/openapi/v1.json";
    public const string SwaggerRoutePrefix = "api/v1/swagger";
    private const string BearerScheme = "Bearer";

    public static bool IsEnabled(IConfiguration configuration, IHostEnvironment environment) =>
        environment.IsDevelopment() || configuration.GetValue<bool>(EnabledKey);

    /// <summary>The document, with the bearer token as the security scheme so Swagger UI can send it.</summary>
    public static IServiceCollection AddMobileApiDocumentation(this IServiceCollection services) =>
        services.AddOpenApi(options => options.AddDocumentTransformer((document, _, _) =>
        {
            document.Info.Title = "APEX HRMS mobile API";
            document.Components ??= new OpenApiComponents();
            document.Components.SecuritySchemes ??= new Dictionary<string, IOpenApiSecurityScheme>();
            document.Components.SecuritySchemes[BearerScheme] = new OpenApiSecurityScheme
            {
                Type = SecuritySchemeType.Http,
                Scheme = "bearer",
                BearerFormat = "JWT",
                Description = "The accessToken of POST /api/v1/auth/login.",
            };
            document.Security = [new OpenApiSecurityRequirement { [new OpenApiSecuritySchemeReference(BearerScheme, document)] = [] }];
            return Task.CompletedTask;
        }));

    /// <summary>
    /// Serves the Swagger UI files. Runs before the API pipeline: the UI is static files with no endpoint, and the deny-by-default
    /// authorization fallback would otherwise refuse them.
    /// </summary>
    public static WebApplication UseMobileSwaggerUi(this WebApplication app)
    {
        if (IsEnabled(app.Configuration, app.Environment))
        {
            app.UseSwaggerUI(options =>
            {
                options.RoutePrefix = SwaggerRoutePrefix;
                options.SwaggerEndpoint(DocumentPath, "APEX HRMS mobile API v1");
                options.DocumentTitle = "APEX HRMS mobile API";
            });
        }

        return app;
    }

    /// <summary>Maps the OpenAPI document as an anonymous endpoint when enabled.</summary>
    public static WebApplication MapMobileOpenApi(this WebApplication app)
    {
        if (IsEnabled(app.Configuration, app.Environment))
        {
            app.MapOpenApi(DocumentPattern).AllowAnonymous();
        }

        return app;
    }
}
