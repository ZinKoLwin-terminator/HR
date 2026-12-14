using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees.Background;
using Apex.Hrms.Infrastructure.Persistence;

namespace Apex.Hrms.Api.Hosting;

/// <summary>
/// Removes the family members of employees who have left (Resigned or Terminated) once their exit date is more than the retention
/// period (<c>EmployeeBackground:FamilyRetentionDaysAfterExit</c>, default 365 days) before today in the business time zone, shortly
/// after startup and then daily, in batches with a scope each. Work experience and qualifications are kept. Only counts are logged.
/// A failure is logged and the next run tries again. Registered by the web host only; set
/// <c>EmployeeBackground:FamilyCleanerEnabled</c> to false to switch it off.
/// </summary>
internal sealed partial class FamilyMemberCleaner(
    IServiceScopeFactory scopes,
    IClock clock,
    TimeProvider time,
    IConfiguration configuration,
    ILogger<FamilyMemberCleaner> logger) : BackgroundService
{
    public const string EnabledKey = "EmployeeBackground:FamilyCleanerEnabled";

    public const string RetentionDaysKey = "EmployeeBackground:FamilyRetentionDaysAfterExit";

    public const int DefaultRetentionDays = 365;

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

    /// <summary>Exit dates before this day are past the retention period: today minus the configured days (at least 1).</summary>
    internal DateOnly ExitedBefore()
    {
        var days = Math.Max(1, configuration.GetValue(RetentionDaysKey, DefaultRetentionDays));
        return clock.Today.AddDays(-days);
    }

    internal async Task RunOnceAsync(CancellationToken cancellationToken)
    {
        try
        {
            var before = ExitedBefore();
            var total = 0;
            int removed;
            do
            {
                await using var scope = scopes.CreateAsyncScope();
                removed = await scope.ServiceProvider.GetRequiredService<IFamilyMemberRetention>().RemoveAsync(before, cancellationToken);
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

    [LoggerMessage(Level = LogLevel.Information, Message = "Removed {Count} family member(s) of former employees past the retention period.")]
    private partial void LogRemoved(int count);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Removing family members of former employees failed; the next run tries again. Type: {ExceptionType}. SQL error number: {SqlErrorNumber}.")]
    private partial void LogFailed(string exceptionType, int? sqlErrorNumber);
}
