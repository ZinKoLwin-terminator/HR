using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Infrastructure.Persistence;

namespace Apex.Hrms.Api.Hosting;

/// <summary>
/// Pushes new notifications to phones (<see cref="PushDispatcher"/>) every few seconds, whichever API wrote them. Each run
/// uses a scope of its own; a failure is logged and the next run tries again. Switched on by
/// <c>Push:CredentialsFile</c>, the path of a Firebase service account key; <c>Push:HideContent</c> sends a general text.
/// </summary>
internal sealed partial class PushNotificationWorker(
    IServiceScopeFactory scopes,
    IClock clock,
    TimeProvider time,
    ILogger<PushNotificationWorker> logger) : BackgroundService
{
    public const string CredentialsFileKey = "Push:CredentialsFile";

    public const string HideContentKey = "Push:HideContent";

    private static readonly TimeSpan Interval = TimeSpan.FromSeconds(15);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                await Task.Delay(Interval, time, stoppingToken);
                await RunOnceAsync(stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // The host is stopping.
        }
    }

    internal async Task RunOnceAsync(CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<PushDispatcher>().RunAsync(clock.UtcNow, cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            // Never the message: it can carry data.
            LogFailed(exception.GetType().Name, DatabaseDiagnostics.SqlErrorNumber(exception));
        }
    }

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Pushing notifications failed; the next run tries again. Type: {ExceptionType}. SQL error number: {SqlErrorNumber}.")]
    private partial void LogFailed(string exceptionType, int? sqlErrorNumber);
}
