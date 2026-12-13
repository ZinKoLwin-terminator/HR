using Microsoft.Net.Http.Headers;

namespace Apex.Hrms.Api.Http;

/// <summary>
/// Adds the headers every API response carries: no content sniffing, and no caching by browsers or proxies (the
/// responses hold personal HR data). Added when the response starts, so error responses get them too. The one exception is
/// an endpoint marked with <see cref="PrivateSessionCache"/>: its successful (200) answers may be kept by the browser only, for
/// about a session (<see cref="PrivateSessionCache.HeaderValue"/>); its errors are not cached either.
/// </summary>
internal sealed class ApiResponseHeadersMiddleware(RequestDelegate next)
{
    public Task InvokeAsync(HttpContext context)
    {
        context.Response.OnStarting(static state =>
        {
            var httpContext = (HttpContext)state;
            var headers = httpContext.Response.Headers;
            headers.XContentTypeOptions = "nosniff";
            headers[HeaderNames.CacheControl] =
                httpContext.Response.StatusCode == StatusCodes.Status200OK
                && httpContext.GetEndpoint()?.Metadata.GetMetadata<PrivateSessionCache>() is not null
                    ? PrivateSessionCache.HeaderValue
                    : "no-store";
            return Task.CompletedTask;
        }, context);

        return next(context);
    }
}

/// <summary>
/// Endpoint metadata: a successful answer may be kept by the signed-in browser (never by a shared cache) for 30 minutes, the
/// length of a session window, and not longer: it is personal data, and access to it can be lost. Meant for content whose address
/// changes when the content does (an employee photo's key is new on every upload), so a change is never hidden by the cache.
/// </summary>
internal sealed class PrivateSessionCache
{
    public const string HeaderValue = "private, max-age=1800";

    public static PrivateSessionCache Instance { get; } = new();

    private PrivateSessionCache()
    {
    }
}
