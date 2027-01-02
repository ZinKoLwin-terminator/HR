using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Mobile.Application.Auth;

/// <summary>
/// Remembers where this signed-in device takes push notifications. The device is the session's, not one the body names,
/// so a caller can only register their own phone.
/// </summary>
internal sealed class RegisterPushDeviceHandler(IPushDeviceStore devices) : IUseCase<RegisterPushDeviceCommand, Done>
{
    public const int TokenMaxLength = 512;

    public async Task<Result<Done>> HandleAsync(RegisterPushDeviceCommand request, CancellationToken cancellationToken)
    {
        var platform = request.Platform?.Trim().ToLowerInvariant();
        var token = request.PushToken?.Trim();
        var fieldErrors = new Dictionary<string, string[]>();
        if (platform is not ("android" or "ios"))
        {
            fieldErrors["platform"] = ["The platform must be android or ios."];
        }

        if (string.IsNullOrEmpty(token) || token.Length > TokenMaxLength)
        {
            fieldErrors["pushToken"] = [$"A push token of at most {TokenMaxLength} characters is required."];
        }

        if (fieldErrors.Count > 0)
        {
            return Result.Failure<Done>(AppError.Validation("The device was not registered.", fieldErrors));
        }

        await devices.RegisterAsync(request.Caller.AccountId, request.Caller.DeviceId, platform!, token!, cancellationToken);
        return Result.Success(Done.Value);
    }
}
