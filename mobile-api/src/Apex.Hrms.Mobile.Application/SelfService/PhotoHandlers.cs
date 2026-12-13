using Apex.Hrms.Application.Employees.Photos;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>
/// The <c>profilePhotoUrl</c> the app is given for the caller's own photo, in one place for the login/me user, the profile and the
/// dashboard headline. The HRMS keeps an uploaded photo as the web API's cookie-protected address
/// (<c>/api/employees/{id}/photo/{key}</c>, see <see cref="EmployeePhotoUrl"/>), which the app cannot load; it gets the mobile
/// route that serves the same file to the signed-in employee (<see cref="MyPhotoPath"/> + key). An absolute http(s) address that HR
/// set before uploads existed is passed on unchanged (trimmed). Anything else (blank, another employee's managed address, a bare
/// relative path) is null. Only for the caller's own employee: a DTO that describes someone else must not use it.
/// </summary>
internal static class MobilePhotoUrl
{
    /// <summary>The mobile route of the caller's own photo, without the key (<c>GET /api/v1/employees/me/photo/{key}</c>).</summary>
    public const string MyPhotoPath = "/api/v1/employees/me/photo/";

    /// <summary>The app's address of <paramref name="photoUrl"/>, the stored photo of the caller's own employee <paramref name="ownEmployeeId"/>.</summary>
    public static string? ForSelf(int? ownEmployeeId, string? photoUrl)
    {
        if (ownEmployeeId is { } id && EmployeePhotoUrl.KeyOf(id, photoUrl) is { } key)
        {
            return MyPhotoPath + key;
        }

        var trimmed = photoUrl?.Trim();
        return IsExternal(trimmed) ? trimmed : null;
    }

    private static bool IsExternal(string? url) =>
        url is not null
        && (url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || url.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
        && Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp)
        && uri.Host.Length > 0;
}

/// <summary>
/// The caller's own profile photo under the key of the query (<c>GET /api/v1/employees/me/photo/{key}</c>): the shared photo use case
/// (<see cref="IEmployeePhotoHandler.OpenAsync"/>) for the signed-in employee only. 404 unless the key is the employee's current photo
/// and the stored file is a PNG or JPEG picture of at most 1 MB; the shared use case logs a missing or broken file with the employee id only.
/// </summary>
internal sealed class GetMyPhotoHandler(MobileSelf self, IEmployeePhotoHandler photos) : IUseCase<GetMyPhotoQuery, EmployeePhotoFile>
{
    public async Task<Result<EmployeePhotoFile>> HandleAsync(GetMyPhotoQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<EmployeePhotoFile>(own.Error);
        }

        return await photos.OpenAsync(own.Value, request.Key ?? string.Empty, cancellationToken);
    }
}
