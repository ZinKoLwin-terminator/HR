using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Application.Notifications;

/// <summary>The name the mobile sessions carry in auth.UserToken; the push dispatcher only sends to a signed-in device.</summary>
public static class MobileSessionTokens
{
    public const string LoginProvider = "hrms-mobile";
}

/// <summary>The phones that receive push notifications (app.PushDevice), one row per app install.</summary>
public interface IPushDeviceStore
{
    /// <summary>Gives the install and its token to this account; whoever held either before loses it. Saved at once.</summary>
    Task RegisterAsync(int userId, string deviceId, string platform, string token, CancellationToken cancellationToken);

    Task RemoveAsync(string deviceId, CancellationToken cancellationToken);
}

/// <summary>A notification the dispatcher has taken and must send.</summary>
public sealed record PendingPush(long NotificationId, int RecipientUserId, string Title, string Message, string? Link);

/// <summary>What one phone is sent.</summary>
public sealed record PushMessage(long NotificationId, string Title, string Body, string? DeepLink);

/// <summary>The notifications still to be pushed, and the phones of their recipients.</summary>
public interface IPushOutbox
{
    /// <summary>
    /// Takes up to <paramref name="limit"/> notifications created since <paramref name="since"/> that nobody has taken,
    /// oldest first. A row is taken once, also with two servers.
    /// </summary>
    Task<IReadOnlyList<PendingPush>> ClaimAsync(DateTimeOffset since, int limit, CancellationToken cancellationToken);

    /// <summary>The tokens of the account's phones that are still signed in.</summary>
    Task<IReadOnlyList<string>> TokensAsync(int userId, CancellationToken cancellationToken);

    /// <summary>Puts a taken notification back, to be tried again.</summary>
    Task ReleaseAsync(long notificationId, CancellationToken cancellationToken);

    Task RemoveTokenAsync(string token, CancellationToken cancellationToken);
}

public enum PushOutcome
{
    Sent,

    /// <summary>The token will never work again (the app was removed): forget it.</summary>
    InvalidToken,

    /// <summary>Not sent this time; worth another try.</summary>
    Failed,
}

public interface IPushSender
{
    Task<PushOutcome> SendAsync(string token, PushMessage message, CancellationToken cancellationToken);
}

/// <summary>Whether the text of a notification may leave for the push provider and show on a lock screen.</summary>
public sealed record PushSettings(bool HideContent);

/// <summary>
/// One run of the push queue. A notification goes back in the queue only when no phone received it and at least one attempt
/// failed, so nobody is told twice. Rows older than <see cref="MaxAge"/> are never sent: the in-app inbox still has them.
/// </summary>
public sealed partial class PushDispatcher(
    IPushOutbox outbox,
    IPushSender sender,
    PushSettings settings,
    ILogger<PushDispatcher> logger)
{
    public const int BatchSize = 100;

    public const string HiddenTitle = "Apex HRMS";

    public const string HiddenBody = "You have a new notification.";

    public static readonly TimeSpan MaxAge = TimeSpan.FromHours(24);

    /// <summary>The number of notifications that reached at least one phone.</summary>
    public async Task<int> RunAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var delivered = 0;
        foreach (var push in await outbox.ClaimAsync(now - MaxAge, BatchSize, cancellationToken))
        {
            var message = new PushMessage(
                push.NotificationId,
                settings.HideContent ? HiddenTitle : push.Title,
                settings.HideContent ? HiddenBody : push.Message,
                MobileDeepLinks.Of(push.Link));
            var sent = false;
            var failed = false;
            foreach (var token in await outbox.TokensAsync(push.RecipientUserId, cancellationToken))
            {
                switch (await sender.SendAsync(token, message, cancellationToken))
                {
                    case PushOutcome.Sent:
                        sent = true;
                        break;
                    case PushOutcome.InvalidToken:
                        await outbox.RemoveTokenAsync(token, cancellationToken);
                        break;
                    default:
                        failed = true;
                        break;
                }
            }

            if (sent)
            {
                delivered++;
            }
            else if (failed)
            {
                LogNotSent(push.NotificationId);
                await outbox.ReleaseAsync(push.NotificationId, cancellationToken);
            }
        }

        return delivered;
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Notification {NotificationId} was not pushed; it will be tried again.")]
    private partial void LogNotSent(long notificationId);
}
