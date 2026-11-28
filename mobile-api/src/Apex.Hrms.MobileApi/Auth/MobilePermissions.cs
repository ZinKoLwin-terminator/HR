using Apex.Hrms.Domain.Common;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.MobileApi.Http;

namespace Apex.Hrms.MobileApi.Auth;

/// <summary>
/// Requires a <c>module:Action</c> grant of the caller's role, read live, before the endpoint runs (and so before a request body is
/// read): 403 in the envelope otherwise. The same grants the web API asks for the same action.
/// </summary>
internal static class MobilePermissions
{
    public const string NotPermitted = "You do not have permission to perform this action.";

    public static TBuilder RequireMobilePermission<TBuilder>(this TBuilder builder, string moduleKey, string action)
        where TBuilder : IEndpointConventionBuilder =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var gate = context.HttpContext.RequestServices.GetRequiredService<IMobilePermissionGate>();
            return await gate.HasAsync(moduleKey, action, context.HttpContext.RequestAborted)
                ? await next(context)
                : MobileResults.Error(AppError.Forbidden(NotPermitted));
        });
}
