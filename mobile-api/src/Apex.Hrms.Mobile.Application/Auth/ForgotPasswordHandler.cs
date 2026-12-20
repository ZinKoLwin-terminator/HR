using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.Settings;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Mobile.Application.Abstractions;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Mobile.Application.Auth;

/// <summary>
/// Mails a password reset link, the same mail the web "Forgot password" sends (the link opens the web reset page). The answer
/// is the same for a known and an unknown address, so it cannot be used to find out who has an account. It fails closed, for
/// every address alike, when the server has no email configured.
/// </summary>
internal sealed partial class ForgotPasswordHandler(
    IIdentityGateway identity,
    IAccountDirectory accounts,
    IAccountLogins logins,
    IEmailSender email,
    ILogger<ForgotPasswordHandler> logger) : IUseCase<ForgotPasswordCommand, Done>
{
    public async Task<Result<Done>> HandleAsync(ForgotPasswordCommand request, CancellationToken cancellationToken)
    {
        try
        {
            email.EnsureAvailable();
        }
        catch (EmailNotConfiguredException)
        {
            LogEmailNotConfigured();
            return Result.Failure<Done>(AppError.Unavailable(MobileAuthMessages.ResetUnavailable));
        }

        if (string.IsNullOrWhiteSpace(request.Email))
        {
            return Result.Failure<Done>(AppError.Validation(MobileAuthMessages.EnterEmail, "email", MobileAuthMessages.EnterEmail));
        }

        var userId = await identity.FindUserIdByEmailAsync(request.Email.Trim(), cancellationToken);
        if (userId is not null)
        {
            var account = await accounts.FindByExternalSubjectAsync(userId, includePermissions: false, cancellationToken);
            if (account is { CanSignIn: true })
            {
                try
                {
                    await logins.SendPasswordResetAsync(userId, cancellationToken);
                }
#pragma warning disable CA1031 // The answer must not depend on whether the account exists, so a send failure is logged, not surfaced.
                catch (Exception exception) when (exception is not OperationCanceledException)
                {
                    LogSendFailed(exception.GetType().Name);
                }
#pragma warning restore CA1031
            }
        }

        return Result.Success(Done.Value);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Mobile password reset requested but email is not configured.")]
    private partial void LogEmailNotConfigured();

    [LoggerMessage(Level = LogLevel.Warning, Message = "Mobile password reset mail could not be sent: {Reason}.")]
    private partial void LogSendFailed(string reason);
}
