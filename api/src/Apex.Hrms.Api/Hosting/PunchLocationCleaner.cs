using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Infrastructure.Persistence;

namespace Apex.Hrms.Api.Hosting;

/// <summary>
/// Removes punch locations past the retention period (<c>PunchLocations:RetentionDays</c>, default 90), shortly after startup
/// and then daily, in batches with a scope each. A failure is logged and the next run tries again. Registered by the web host
/// only; set <c>PunchLocations:CleanerEnabled</c> to false to switch it off.
/// </summary>
internal sealed partial class PunchLocationCleaner(
    IServiceScopeFactory scopes,
    IClock clock,
    TimeProvider time,
    IConfiguration configuration,
    ILogger<PunchLocationCleaner> logger) : BackgroundService
{
    public const string EnabledKey = "PunchLocations:CleanerEnabled";

    public const string RetentionDaysKey = "PunchLocations:RetentionDays";

    private const int DefaultRetentionDays = 90;

    private static readonly TimeSpan StartupDelay = TimeSpan.FromMinutes(1);

    private static readonly TimeSpan Interval = TimeSpan.FromDays(1);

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
            var days = Math.Max(1, configuration.GetValue(RetentionDaysKey, DefaultRetentionDays));
            var before = clock.UtcNow.UtcDateTime.AddDays(-days);
            var total = 0;
            int removed;
            do
            {
                await using var scope = scopes.CreateAsyncScope();
                removed = await scope.ServiceProvider.GetRequiredService<IPunchLocationRetention>().RemoveAsync(before, cancellationToken);
                total += removed;
            }
            while (removed > 0);

            if (total > 0)
            {
                LogRemoved(total);
            }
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

    [LoggerMessage(Level = LogLevel.Information, Message = "Removed {Count} punch location(s) past the retention period.")]
    private partial void LogRemoved(int count);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Removing old punch locations failed; the next run tries again. Type: {ExceptionType}. SQL error number: {SqlErrorNumber}.")]
    private partial void LogFailed(string exceptionType, int? sqlErrorNumber);
}
