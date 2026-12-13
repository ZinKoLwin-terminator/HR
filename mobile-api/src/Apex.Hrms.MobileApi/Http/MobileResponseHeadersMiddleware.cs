using Microsoft.Net.Http.Headers;

namespace Apex.Hrms.MobileApi.Http;

/// <summary>
/// Adds the headers every response carries: no content sniffing, and no caching anywhere (the responses hold tokens and
/// personal HR data). Added when the response starts, so error responses get them too. The one exception is an endpoint marked
/// with <see cref="MobilePrivateCache"/>: its successful (200) answers may be kept by the app only, for about a session
/// (<see cref="MobilePrivateCache.HeaderValue"/>); its errors are not cached either.
/// </summary>
internal sealed class MobileResponseHeadersMiddleware(RequestDelegate next)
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
                && httpContext.GetEndpoint()?.Metadata.GetMetadata<MobilePrivateCache>() is not null
                    ? MobilePrivateCache.HeaderValue
                    : "no-store";
            return Task.CompletedTask;
        }, context);

        return next(context);
    }
}

/// <summary>
/// Endpoint metadata: a successful answer may be kept by the signed-in client (never by a shared cache) for 30 minutes, and not
/// longer: it is personal data, and access to it can be lost. Meant for content whose address changes when the content does (an
/// employee photo's key is new on every upload), so a change is never hidden by the cache. The web API's <c>PrivateSessionCache</c>
/// has the same value.
/// </summary>
internal sealed class MobilePrivateCache
{
    public const string HeaderValue = "private, max-age=1800";

    public static MobilePrivateCache Instance { get; } = new();

    private MobilePrivateCache()
    {
    }
}
