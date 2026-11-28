using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Infrastructure.Persistence;

namespace Apex.Hrms.Api.Hosting;

/// <summary>
/// Applies scheduled shift moves when they fall due (<see cref="IDueShiftAssignments"/>): shortly after startup, at every
/// business midnight (<see cref="IClock.StartOfDayUtc"/> of tomorrow) and every 15 minutes as a safety net, so a missed
/// midnight (the server was down, the clock jumped) is caught up soon. Each run uses a scope of its own. A failure is logged
/// and the next run tries again: the activator never stops the host, and a host without a reachable database (the API tests)
/// only logs. Registered by the web host only; set <c>ShiftAssignments:ActivatorEnabled</c> to false to switch it off.
/// </summary>
internal sealed partial class ShiftAssignmentActivator(
    IServiceScopeFactory scopes,
    IClock clock,
    TimeProvider time,
    ILogger<ShiftAssignmentActivator> logger) : BackgroundService
{
    public const string EnabledKey = "ShiftAssignments:ActivatorEnabled";

    /// <summary>Lets the host finish starting (and a test host finish its work) before the first run.</summary>
    internal static readonly TimeSpan StartupDelay = TimeSpan.FromSeconds(10);

    internal static readonly TimeSpan SafetyInterval = TimeSpan.FromMinutes(15);

    /// <summary>Wakes a little after midnight so the business date has certainly moved on.</summary>
    internal static readonly TimeSpan MidnightMargin = TimeSpan.FromSeconds(5);

    /// <summary>How long to wait before the next run: until just after the next business midnight, at most the safety interval.</summary>
    internal static TimeSpan NextDelay(IClock clock)
    {
        var untilMidnight = clock.StartOfDayUtc(clock.Today.AddDays(1)) + MidnightMargin - clock.UtcNow.UtcDateTime;
        if (untilMidnight < MidnightMargin)
        {
            untilMidnight = MidnightMargin;
        }

        return untilMidnight < SafetyInterval ? untilMidnight : SafetyInterval;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(StartupDelay, time, stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                await RunOnceAsync(stoppingToken);
                await Task.Delay(NextDelay(clock), time, stoppingToken);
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
            var applied = await scope.ServiceProvider.GetRequiredService<IDueShiftAssignments>()
                .ApplyAsync(clock.Today, clock.UtcNow, cancellationToken);
            if (applied > 0)
            {
                LogApplied(applied);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            // Never the message: it can carry data. The type chain and the SQL error number are enough to diagnose.
            LogFailed(
                string.Join(" > ", Chain(exception).Select(inner => inner.GetType().Name)),
                DatabaseDiagnostics.SqlErrorNumber(exception));
        }
    }

    private static IEnumerable<Exception> Chain(Exception exception)
    {
        for (var current = exception; current is not null; current = current.InnerException)
        {
            yield return current;
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Applied {Count} scheduled shift assignment(s).")]
    private partial void LogApplied(int count);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Applying the scheduled shift assignments failed; the next run tries again. Types: {ExceptionTypes}. SQL error number: {SqlErrorNumber}.")]
    private partial void LogFailed(string exceptionTypes, int? sqlErrorNumber);
}
