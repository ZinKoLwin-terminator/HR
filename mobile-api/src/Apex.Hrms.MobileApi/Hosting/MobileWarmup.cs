using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Mobile.Application.Abstractions;

namespace Apex.Hrms.MobileApi.Hosting;

/// <summary>
/// Pays the first-request cost before the first phone asks: the database connection, the compiled EF queries of sign-in and
/// the attendance screen, and the password hasher. Without it the first sign-in after every restart took about 2.5 s and the
/// first attendance screen a second more, on top of a database health check that timed out at 5 s.
/// After that it touches the database every few minutes, so the pooled connections (dropped after a few idle minutes) and
/// SQL Server's cache stay warm for the employee who opens the app after a quiet spell.
/// Best effort: a failure is logged and never stops the host.
/// </summary>
internal sealed partial class MobileWarmup(IServiceScopeFactory scopes, ILogger<MobileWarmup> logger) : BackgroundService
{
    private static readonly TimeSpan KeepAliveEvery = TimeSpan.FromMinutes(3);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Let the host finish starting (and the health check go first) rather than compete with it.
        await Task.Yield();

        var started = TimeProvider.System.GetTimestamp();
        await RunAsync(full: true, stoppingToken);
        var milliseconds = (long)TimeProvider.System.GetElapsedTime(started).TotalMilliseconds;
        LogWarmedUp(logger, milliseconds);

        using var timer = new PeriodicTimer(KeepAliveEvery);
        while (await WaitAsync(timer, stoppingToken))
        {
            await RunAsync(full: false, stoppingToken);
        }
    }

    private static async Task<bool> WaitAsync(PeriodicTimer timer, CancellationToken cancellationToken)
    {
        try
        {
            return await timer.WaitForNextTickAsync(cancellationToken);
        }
        catch (OperationCanceledException)
        {
            return false;
        }
    }

    private async Task RunAsync(bool full, CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var services = scope.ServiceProvider;
            var read = services.GetRequiredService<IReadModel>();

            // The attendance screen: today, history and summary read these two tables the same way.
            var records = read.Query<AttendanceRecord>().Where(record => record.EmployeeId == 0);
            await read.CountAsync(records, cancellationToken);
            await read.CountAsync(read.Query<Employee>().Where(employee => employee.Id == 0), cancellationToken);
            if (!full)
            {
                return;
            }

            // Sign-in and refresh: employee code and e-mail lookup, the session row, the password hash.
            await services.GetRequiredService<IMobileEmployeeDirectory>().FindIdentityUserIdByEmployeeCodeAsync("-warmup-", cancellationToken);
            await services.GetRequiredService<IMobileSessionStore>().FindAsync("-warmup-", "-warmup-", cancellationToken);
            var identity = services.GetRequiredService<IIdentityGateway>();
            await identity.FindUserIdByEmailAsync("warmup@invalid.example", cancellationToken);
            await identity.CheckPasswordAsync("-warmup-", "-warmup-", cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
        }
        catch (Exception exception)
        {
            LogWarmupFailed(logger, exception);
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Mobile API warmed up in {Milliseconds} ms.")]
    private static partial void LogWarmedUp(ILogger logger, long milliseconds);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Mobile API warmup or keep-alive query failed; will try again.")]
    private static partial void LogWarmupFailed(ILogger logger, Exception exception);
}
