using System.Threading.Channels;
using Apex.Hrms.Api.Hosting;
using Apex.Hrms.Application.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Api.Tests;

/// <summary>
/// The shift-assignment activator without a database: the port that applies due moves is a fake, time is a manual
/// <see cref="TimeProvider"/> whose timers fire only when the test says so, and the business clock is UTC+6:30 (Asia/Yangon,
/// the default business time zone). Covers the schedule (startup delay, next business midnight, the 15-minute safety net),
/// that a failing run is logged without its message and never stops the loop, and that the host stops cleanly.
/// </summary>
public sealed class ShiftAssignmentActivatorTests
{
    private static readonly TimeSpan Yangon = new(6, 30, 0);

    /// <summary>14:30 on Monday 2026-11-09 in Yangon.</summary>
    private static readonly DateTimeOffset Afternoon = new(2026, 11, 9, 8, 0, 0, TimeSpan.Zero);

    private static (ShiftAssignmentActivator Activator, FakeDue Due, CapturingLogger Logs) Arrange(BusinessClock clock, ManualTime time)
    {
        var due = new FakeDue();
        var logs = new CapturingLogger();
        var scopes = new ServiceCollection()
            .AddScoped<IDueShiftAssignments>(_ => due)
            .BuildServiceProvider()
            .GetRequiredService<IServiceScopeFactory>();
        return (new ShiftAssignmentActivator(scopes, clock, time, logs), due, logs);
    }

    // ---- When it runs next ----

    [Fact]
    public void In_the_afternoon_the_safety_net_comes_first()
    {
        Assert.Equal(ShiftAssignmentActivator.SafetyInterval, ShiftAssignmentActivator.NextDelay(new BusinessClock(Afternoon)));
    }

    [Fact]
    public void Shortly_before_business_midnight_it_wakes_just_after_it()
    {
        // 23:55 in Yangon = 17:25 UTC; business midnight is 17:30 UTC.
        var clock = new BusinessClock(new DateTimeOffset(2026, 11, 9, 17, 25, 0, TimeSpan.Zero));

        Assert.Equal(TimeSpan.FromMinutes(5) + ShiftAssignmentActivator.MidnightMargin, ShiftAssignmentActivator.NextDelay(clock));
    }

    [Fact]
    public void Midnight_is_the_business_time_zone_midnight_not_utc_midnight()
    {
        // 23:50 UTC is already 06:20 on Tuesday in Yangon: the next business midnight is a day away, so the safety net applies.
        var clock = new BusinessClock(new DateTimeOffset(2026, 11, 9, 23, 50, 0, TimeSpan.Zero));

        Assert.Equal(new DateOnly(2026, 11, 10), clock.Today);
        Assert.Equal(ShiftAssignmentActivator.SafetyInterval, ShiftAssignmentActivator.NextDelay(clock));
    }

    [Fact]
    public void Just_after_business_midnight_it_waits_for_the_next_one_or_the_safety_net()
    {
        var clock = new BusinessClock(new DateTimeOffset(2026, 11, 9, 17, 30, 1, TimeSpan.Zero));

        Assert.Equal(new DateOnly(2026, 11, 10), clock.Today);
        Assert.Equal(ShiftAssignmentActivator.SafetyInterval, ShiftAssignmentActivator.NextDelay(clock));
    }

    [Fact]
    public void A_business_date_that_lags_behind_the_instant_never_gives_a_negative_or_zero_wait()
    {
        // The date still says Monday although Monday's midnight has passed: wait the margin, not a negative time.
        var clock = new BusinessClock(new DateTimeOffset(2026, 11, 9, 17, 45, 0, TimeSpan.Zero)) { FixedToday = new DateOnly(2026, 11, 9) };

        Assert.Equal(ShiftAssignmentActivator.MidnightMargin, ShiftAssignmentActivator.NextDelay(clock));
    }

    // ---- One run ----

    [Fact]
    public async Task A_run_applies_with_the_business_date_and_the_utc_instant_and_logs_the_count()
    {
        var clock = new BusinessClock(Afternoon);
        var (activator, due, logs) = Arrange(clock, new ManualTime(Afternoon));
        due.Next.Enqueue(() => 3);

        await activator.RunOnceAsync(CancellationToken.None);

        Assert.Equal((new DateOnly(2026, 11, 9), Afternoon), Assert.Single(due.Calls));
        var entry = Assert.Single(logs.Entries);
        Assert.Equal(LogLevel.Information, entry.Level);
        Assert.Equal("Applied 3 scheduled shift assignment(s).", entry.Message);
    }

    [Fact]
    public async Task A_run_that_applies_nothing_logs_nothing()
    {
        var (activator, due, logs) = Arrange(new BusinessClock(Afternoon), new ManualTime(Afternoon));
        due.Next.Enqueue(() => 0);

        await activator.RunOnceAsync(CancellationToken.None);

        Assert.Single(due.Calls);
        Assert.Empty(logs.Entries);
    }

    [Fact]
    public async Task A_failing_run_is_logged_as_a_warning_with_the_exception_types_but_never_the_message()
    {
        var (activator, due, logs) = Arrange(new BusinessClock(Afternoon), new ManualTime(Afternoon));
        due.Next.Enqueue(() => throw new InvalidOperationException("TST- EMP012 Mia Hartley", new TimeoutException("TST- inner detail")));

        await activator.RunOnceAsync(CancellationToken.None);

        var entry = Assert.Single(logs.Entries);
        Assert.Equal(LogLevel.Warning, entry.Level);
        Assert.Contains("InvalidOperationException > TimeoutException", entry.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("TST-", entry.Message, StringComparison.Ordinal);
        Assert.Null(entry.Exception);
    }

    [Fact]
    public async Task A_run_cancelled_because_the_host_stops_is_not_reported_as_a_failure()
    {
        var (activator, due, logs) = Arrange(new BusinessClock(Afternoon), new ManualTime(Afternoon));
        using var stopping = new CancellationTokenSource();
        await stopping.CancelAsync();
        due.Next.Enqueue(() => throw new OperationCanceledException(stopping.Token));

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => activator.RunOnceAsync(stopping.Token));

        Assert.Empty(logs.Entries);
    }

    // ---- The loop ----

    [Fact]
    public async Task The_loop_waits_for_startup_keeps_running_after_a_failure_and_stops_cleanly()
    {
        var clock = new BusinessClock(Afternoon);
        var time = new ManualTime(Afternoon);
        var (activator, due, logs) = Arrange(clock, time);
        due.Next.Enqueue(() => throw new InvalidOperationException("TST- first run fails"));
        due.Next.Enqueue(() => 2);

        await activator.StartAsync(CancellationToken.None);

        var startup = await time.NextTimerAsync();
        Assert.Equal(ShiftAssignmentActivator.StartupDelay, startup.DueTime);
        Assert.Empty(due.Calls);

        startup.Fire();
        var afterFailure = await time.NextTimerAsync();
        Assert.Single(due.Calls);
        Assert.Equal(ShiftAssignmentActivator.NextDelay(clock), afterFailure.DueTime);
        Assert.Equal(LogLevel.Warning, Assert.Single(logs.Entries).Level);

        clock.UtcNow = new DateTimeOffset(2026, 11, 9, 17, 25, 0, TimeSpan.Zero);
        afterFailure.Fire();
        var nearMidnight = await time.NextTimerAsync();
        Assert.Equal(2, due.Calls.Count);
        Assert.Equal(TimeSpan.FromMinutes(5) + ShiftAssignmentActivator.MidnightMargin, nearMidnight.DueTime);
        Assert.Equal("Applied 2 scheduled shift assignment(s).", logs.Entries[^1].Message);

        await activator.StopAsync(CancellationToken.None);

        Assert.NotNull(activator.ExecuteTask);
        Assert.True(activator.ExecuteTask.IsCompletedSuccessfully);
        Assert.Equal(2, due.Calls.Count);
    }

    [Fact]
    public async Task Stopping_during_the_startup_delay_runs_nothing()
    {
        var time = new ManualTime(Afternoon);
        var (activator, due, _) = Arrange(new BusinessClock(Afternoon), time);

        await activator.StartAsync(CancellationToken.None);
        await time.NextTimerAsync();
        await activator.StopAsync(CancellationToken.None);

        Assert.True(activator.ExecuteTask!.IsCompletedSuccessfully);
        Assert.Empty(due.Calls);
    }

    /// <summary>A business clock for a zone at UTC+6:30. <see cref="FixedToday"/> pins the date to test a lagging date.</summary>
    private sealed class BusinessClock(DateTimeOffset utcNow) : IClock
    {
        public DateTimeOffset UtcNow { get; set; } = utcNow;

        public DateOnly? FixedToday { get; init; }

        public DateOnly Today => FixedToday ?? DateOnly.FromDateTime(UtcNow.UtcDateTime + Yangon);

        public TimeOnly TimeNow => TimeOnly.FromDateTime(UtcNow.UtcDateTime + Yangon);

        public DateTime StartOfDayUtc(DateOnly day) => DateTime.SpecifyKind(day.ToDateTime(TimeOnly.MinValue) - Yangon, DateTimeKind.Utc);
    }

    /// <summary>Hands out the result of each queued call and records what it was asked.</summary>
    private sealed class FakeDue : IDueShiftAssignments
    {
        public Queue<Func<int>> Next { get; } = new();

        public List<(DateOnly Today, DateTimeOffset Now)> Calls { get; } = [];

        public Task<int> ApplyAsync(DateOnly today, DateTimeOffset now, CancellationToken cancellationToken)
        {
            Calls.Add((today, now));
            return Task.FromResult(Next.Dequeue()());
        }
    }

    /// <summary>Time whose timers fire only through <see cref="ManualTimer.Fire"/>; each armed timer is handed to the test.</summary>
    private sealed class ManualTime(DateTimeOffset now) : TimeProvider
    {
        private readonly Channel<ManualTimer> armed = Channel.CreateUnbounded<ManualTimer>();

        public override DateTimeOffset GetUtcNow() => now;

        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            var timer = new ManualTimer(callback, state, this);
            timer.Change(dueTime, period);
            return timer;
        }

        public async Task<ManualTimer> NextTimerAsync() =>
            await armed.Reader.ReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(10));

        public void Armed(ManualTimer timer) => armed.Writer.TryWrite(timer);
    }

    private sealed class ManualTimer(TimerCallback callback, object? state, ManualTime owner) : ITimer
    {
        public TimeSpan DueTime { get; private set; } = Timeout.InfiniteTimeSpan;

        public bool Change(TimeSpan dueTime, TimeSpan period)
        {
            var wasArmed = DueTime != Timeout.InfiniteTimeSpan;
            DueTime = dueTime;
            if (!wasArmed && dueTime != Timeout.InfiniteTimeSpan)
            {
                owner.Armed(this);
            }

            return true;
        }

        public void Fire() => callback(state);

        public void Dispose()
        {
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private sealed class CapturingLogger : ILogger<ShiftAssignmentActivator>
    {
        private readonly List<(LogLevel Level, string Message, Exception? Exception)> entries = [];

        public IReadOnlyList<(LogLevel Level, string Message, Exception? Exception)> Entries
        {
            get
            {
                lock (entries)
                {
                    return [.. entries];
                }
            }
        }

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            lock (entries)
            {
                entries.Add((logLevel, formatter(state, exception), exception));
            }
        }
    }
}
