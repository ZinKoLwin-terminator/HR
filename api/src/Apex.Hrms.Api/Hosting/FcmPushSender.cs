using System.Globalization;
using Apex.Hrms.Application.Notifications;
using FirebaseAdmin;
using FirebaseAdmin.Messaging;
using Google.Apis.Auth.OAuth2;

namespace Apex.Hrms.Api.Hosting;

/// <summary>Sends through Firebase Cloud Messaging, which reaches Android directly and iOS through APNs.</summary>
internal sealed class FcmPushSender(FirebaseMessaging messaging) : IPushSender
{
    private const string AppName = "hrms-push";

    public static FcmPushSender FromFile(string path)
    {
        var credential = GoogleCredential.FromFile(path);
        var app = FirebaseApp.GetInstance(AppName) ?? FirebaseApp.Create(new AppOptions { Credential = credential }, AppName);
        return new FcmPushSender(FirebaseMessaging.GetMessaging(app));
    }

    public async Task<PushOutcome> SendAsync(string token, PushMessage message, CancellationToken cancellationToken)
    {
        // The app reads title, body, notificationId and deepLink from the data; the notification block makes the system
        // show it while the app is closed.
        var data = new Dictionary<string, string>
        {
            ["title"] = message.Title,
            ["body"] = message.Body,
            ["notificationId"] = message.NotificationId.ToString(CultureInfo.InvariantCulture),
        };
        if (message.DeepLink is { } link)
        {
            data["deepLink"] = link;
        }

        try
        {
            await messaging.SendAsync(
                new Message
                {
                    Token = token,
                    Notification = new Notification { Title = message.Title, Body = message.Body },
                    Data = data,
                    Android = new AndroidConfig { Priority = Priority.High },
                    Apns = new ApnsConfig { Aps = new Aps { Sound = "default" } },
                },
                cancellationToken);
            return PushOutcome.Sent;
        }
        catch (FirebaseMessagingException exception)
        {
            return exception.MessagingErrorCode is MessagingErrorCode.Unregistered or MessagingErrorCode.SenderIdMismatch
                ? PushOutcome.InvalidToken
                : PushOutcome.Failed;
        }
    }
}
