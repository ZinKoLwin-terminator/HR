using Apex.Hrms.Api.Hosting;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees.Background;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Api.Tests;

/// <summary>
/// The family-member retention without a database: the port that removes a batch is a fake. Covers the cutoff (today in the
/// business time zone minus the configured days, default 365), that batches run until one removes nothing, that only the count is
/// logged, and that a failure is logged without its message.
/// </summary>
public sealed class FamilyMemberCleanerTests
{
    private static readonly DateOnly Today = new(2026, 11, 9);

    private static (FamilyMemberCleaner Cleaner, FakeRetention Retention, CapturingLogger Logs) Arrange(string? retentionDays = null)
    {
        var retention = new FakeRetention();
        var logs = new CapturingLogger();
        var scopes = new ServiceCollection()
            .AddScoped<IFamilyMemberRetention>(_ => retention)
            .BuildServiceProvider()
            .GetRequiredService<IServiceScopeFactory>();
        var settings = new Dictionary<string, string?>();
        if (retentionDays is not null)
        {
            settings[FamilyMemberCleaner.RetentionDaysKey] = retentionDays;
        }

        var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        return (new FamilyMemberCleaner(scopes, new FixedClock(), TimeProvider.System, configuration, logs), retention, logs);
    }

    [Fact]
    public void The_keys_and_the_default_period_are_stable()
    {
        Assert.Equal("EmployeeBackground:FamilyCleanerEnabled", FamilyMemberCleaner.EnabledKey);
        Assert.Equal("EmployeeBackground:FamilyRetentionDaysAfterExit", FamilyMemberCleaner.RetentionDaysKey);
        Assert.Equal(365, FamilyMemberCleaner.DefaultRetentionDays);
    }

    [Theory]
    [InlineData(null, 2025, 11, 9)]
    [InlineData("30", 2026, 10, 10)]
    [InlineData("0", 2026, 11, 8)]
    [InlineData("-5", 2026, 11, 8)]
    public void The_cutoff_is_today_in_the_business_time_zone_minus_the_period_of_at_least_one_day(string? days, int year, int month, int day)
    {
        var (cleaner, _, _) = Arrange(days);

        Assert.Equal(new DateOnly(year, month, day), cleaner.ExitedBefore());
    }

    [Fact]
    public async Task A_run_removes_batches_until_none_is_left_and_logs_only_the_count()
    {
        var (cleaner, retention, logs) = Arrange();
        retention.Next.Enqueue(() => 500);
        retention.Next.Enqueue(() => 12);
        retention.Next.Enqueue(() => 0);

        await cleaner.RunOnceAsync(CancellationToken.None);

        Assert.Equal([new DateOnly(2025, 11, 9), new DateOnly(2025, 11, 9), new DateOnly(2025, 11, 9)], retention.Calls);
        var entry = Assert.Single(logs.Entries);
        Assert.Equal(LogLevel.Information, entry.Level);
        Assert.Equal("Removed 512 family member(s) of former employees past the retention period.", entry.Message);
    }

    [Fact]
    public async Task A_run_that_removes_nothing_logs_nothing()
    {
        var (cleaner, retention, logs) = Arrange();
        retention.Next.Enqueue(() => 0);

        await cleaner.RunOnceAsync(CancellationToken.None);

        Assert.Single(retention.Calls);
        Assert.Empty(logs.Entries);
    }

    [Fact]
    public async Task A_failing_run_is_logged_as_a_warning_with_the_exception_type_but_never_the_message()
    {
        var (cleaner, retention, logs) = Arrange();
        retention.Next.Enqueue(() => throw new InvalidOperationException("TST- Test Spouse EMP012"));

        await cleaner.RunOnceAsync(CancellationToken.None);

        var entry = Assert.Single(logs.Entries);
        Assert.Equal(LogLevel.Warning, entry.Level);
        Assert.Contains("InvalidOperationException", entry.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("TST-", entry.Message, StringComparison.Ordinal);
        Assert.Null(entry.Exception);
    }

    private sealed class FixedClock : IClock
    {
        public DateTimeOffset UtcNow => new(2026, 11, 9, 8, 0, 0, TimeSpan.Zero);

        public DateOnly Today => FamilyMemberCleanerTests.Today;

        public TimeOnly TimeNow => new(14, 30);

        public DateTime StartOfDayUtc(DateOnly day) => DateTime.SpecifyKind(day.ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc);
    }

    private sealed class FakeRetention : IFamilyMemberRetention
    {
        public Queue<Func<int>> Next { get; } = new();

        public List<DateOnly> Calls { get; } = [];

        public Task<int> RemoveAsync(DateOnly exitedBefore, CancellationToken cancellationToken)
        {
            Calls.Add(exitedBefore);
            return Task.FromResult(Next.Dequeue()());
        }
    }

    private sealed record LogEntry(LogLevel Level, string Message, Exception? Exception);

    private sealed class CapturingLogger : ILogger<FamilyMemberCleaner>
    {
        public List<LogEntry> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            Entries.Add(new LogEntry(logLevel, formatter(state, exception), exception));
    }
}
