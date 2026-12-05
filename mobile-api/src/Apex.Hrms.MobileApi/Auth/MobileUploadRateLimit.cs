using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace Apex.Hrms.MobileApi.Auth;

/// <summary>
/// The limit of evidence uploads, as in the web API: each account may start so many a minute (<see cref="PermitsPerMinuteKey"/>, the
/// web API's key; 10 by default), whatever the answer, so a client cannot keep the server reading 10 MB bodies in a loop.
/// </summary>
internal static class MobileUploadRateLimit
{
    public const string Policy = "mobile-evidence-upload";

    public const string PermitsPerMinuteKey = "Kpi:EvidenceUploadsPerMinute";

    private const int DefaultPermitsPerMinute = 10;

    public static void Add(RateLimiterOptions options, IConfiguration configuration)
    {
        var permits = int.TryParse(configuration[PermitsPerMinuteKey], NumberStyles.None, CultureInfo.InvariantCulture, out var configured) && configured > 0
            ? configured
            : DefaultPermitsPerMinute;
        options.AddPolicy(Policy, httpContext => RateLimitPartition.GetFixedWindowLimiter(
            MobileClaims.Read(httpContext.User) is { } caller
                ? "account:" + caller.AccountId.ToString(CultureInfo.InvariantCulture)
                : "ip:" + (httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown"),
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = permits,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
            }));
    }
}
