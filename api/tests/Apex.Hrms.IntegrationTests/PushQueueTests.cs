using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The push queue against SQL Server: a new notification reaches the signed-in phones of its recipient once, and no phone
/// whose session is gone. Fictional data only.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class PushQueueTests : DatabaseTest
{
    private readonly List<(string Token, PushMessage Message)> sent = [];

    [IntegrationFact]
    public async Task A_new_notification_goes_once_to_the_signed_in_phone_only()
    {
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "phone"));
        var signedIn = $"{Tag}-in";
        await Sql.ExecuteAsync(
            """
            INSERT INTO auth.UserToken (UserId, LoginProvider, Name, Value)
            SELECT Id, 'hrms-mobile', @device,
                   'hash|{"securityStamp":"' + SecurityStamp + '","expiresAtUtc":"2100-01-01T00:00:00Z","absoluteExpiresAtUtc":"2100-01-01T00:00:00Z"}'
            FROM auth.[User] WHERE Id = @id;
            """,
            ("@device", signedIn),
            ("@id", account.AuthUserId));
        await Devices(store => store.RegisterAsync(account.AccountId, signedIn, "android", $"{Tag}-token-in", default));
        await Devices(store => store.RegisterAsync(account.AccountId, $"{Tag}-out", "android", $"{Tag}-token-out", default));
        await InScopeAsync(async sp =>
        {
            sp.GetRequiredService<INotificationWriter>()
                .Add([account.AccountId], new NotificationContent($"{Tag} Leave approved", "Your leave was approved.", "event_available", "/leave/7"));
            return await sp.GetRequiredService<IUnitOfWork>().SaveChangesAsync(default);
        });

        await RunAsync();
        await RunAsync();

        var mine = Assert.Single(sent, push => push.Token.StartsWith(Tag, StringComparison.Ordinal));
        Assert.Equal($"{Tag}-token-in", mine.Token);
        Assert.Equal("hrapp://leave/7", mine.Message.DeepLink);
    }

    private Task<int> RunAsync() => InScopeAsync(sp =>
        new PushDispatcher(
            sp.GetRequiredService<IPushOutbox>(),
            new RecordingSender(sent),
            new PushSettings(HideContent: false),
            NullLogger<PushDispatcher>.Instance)
        // The rows are stamped by the test clock, the queue is read from a day before it.
        .RunAsync(Time.GetUtcNow(), default));

    private Task<bool> Devices(Func<IPushDeviceStore, Task> action) => InScopeAsync(async sp =>
    {
        await action(sp.GetRequiredService<IPushDeviceStore>());
        return true;
    });

    private sealed class RecordingSender(List<(string, PushMessage)> sent) : IPushSender
    {
        public Task<PushOutcome> SendAsync(string token, PushMessage message, CancellationToken cancellationToken)
        {
            sent.Add((token, message));
            return Task.FromResult(PushOutcome.Sent);
        }
    }
}
