using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Announcements;
using Apex.Hrms.Infrastructure.Persistence;

namespace Apex.Hrms.Api.Hosting;

/// <summary>
/// Publishes scheduled announcements when they fall due (<see cref="IDueAnnouncements"/>): shortly after startup and every minute. Each
/// run uses a scope of its own; a failure is logged and the next run tries again. Registered by the web host only (never the mobile
/// API); set <c>Announcement:PublisherEnabled</c> to false to switch it off.
/// </summary>
internal sealed partial class AnnouncementPublisher(
    IServiceScopeFactory scopes,
    IClock clock,
    TimeProvider time,
    ILogger<AnnouncementPublisher> logger) : BackgroundService
{
    public const string EnabledKey = "Announcement:PublisherEnabled";

    internal static readonly TimeSpan StartupDelay = TimeSpan.FromSeconds(10);

    internal static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(StartupDelay, time, stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                await RunOnceAsync(stoppingToken);
                await Task.Delay(Interval, time, stoppingToken);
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
            var published = await scope.ServiceProvider.GetRequiredService<IDueAnnouncements>().PublishAsync(clock.UtcNow, cancellationToken);
            if (published > 0)
            {
                LogPublished(published);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            // Never the message: it can carry data. The type and the SQL error number are enough to diagnose.
            LogFailed(exception.GetType().Name, DatabaseDiagnostics.SqlErrorNumber(exception));
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Published {Count} scheduled announcement(s).")]
    private partial void LogPublished(int count);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Publishing the scheduled announcements failed; the next run tries again. Type: {ExceptionType}. SQL error number: {SqlErrorNumber}.")]
    private partial void LogFailed(string exceptionType, int? sqlErrorNumber);
}
