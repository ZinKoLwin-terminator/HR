using Apex.Hrms.Application.Settings;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Security;

namespace Apex.Hrms.Mobile.Application.Auth;

/// <summary>
/// Asks an administrator to set a new password, without an email server: the request (employee code or phone number) is recorded
/// by the shared intake of the web API with the Mobile channel. The answer is the same for every outcome, so it cannot be used to
/// find out who has an account. Only a blank or over-long value is refused.
/// </summary>
internal sealed class RequestPasswordResetHandler(IPasswordResetRequestIntake intake)
    : IUseCase<RequestPasswordResetCommand, MobilePasswordResetRequestedDto>
{
    public async Task<Result<MobilePasswordResetRequestedDto>> HandleAsync(RequestPasswordResetCommand request, CancellationToken cancellationToken)
    {
        var recorded = await intake.RequestAsync(request.Identifier, PasswordResetChannel.Mobile, cancellationToken);
        return recorded.IsFailure
            ? Result.Failure<MobilePasswordResetRequestedDto>(recorded.Error)
            : Result.Success(new MobilePasswordResetRequestedDto(MobileAuthMessages.PasswordResetRequested));
    }
}
