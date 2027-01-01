using System.Linq.Expressions;
using System.Reflection;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using DomainEntity = Apex.Hrms.Domain.Common.Entity;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using Apex.Hrms.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>
/// The overtime queries of payroll and of the policies run through the real EF model and are translated to SQL text, never executed:
/// the Application tests run the same LINQ in memory, which would hide a query EF Core cannot translate. No connection is opened.
/// </summary>
public sealed class OvertimeTranslationTests : IDisposable
{
    private static readonly string Version = Convert.ToBase64String(new byte[8]);

    private readonly HrmsDbContext context = new(
        new DbContextOptionsBuilder<HrmsDbContext>()
            .UseSqlServer("Server=.;Database=HR;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
            .Options);

    private readonly List<string> statements = [];
    private readonly Dictionary<Type, object> canned = [];
    private readonly ServiceProvider provider;

    public OvertimeTranslationTests()
    {
        canned[typeof(OvertimePolicy)] = OvertimePolicy.Create(new OvertimePolicyDetails(
            new OvertimeGroup(null, null, null),
            new DateOnly(2000, 1, 1),
            null,
            new OvertimePolicyTerms(
                "Default", true, null, OvertimeBaseType.Basic, [], OvertimeDivisorMethod.ActualWorkingDays, null, OvertimeHoursMethod.Fixed, 8m, OvertimeMinutesSource.Approved,
                15, 720, 0, OvertimeThresholdMode.CountAll, OvertimeRoundingMode.None, 1, null, null, null, false, null, null, null, null, OvertimeLateApproval.Exclude, 30, true, true, 15,
                [.. Enum.GetValues<OvertimeDayType>().Select(dayType => new OvertimeRateDetails(dayType, 0, null, OvertimeRateType.Multiplier, 1.5m))]))).Value;
        var date = new DateOnly(2026, 11, 3);
        canned[typeof(OvertimeRecord)] = OvertimeRecord.Create(new OvertimeDetails(5, date, new TimeOnly(18, 0), new TimeOnly(20, 0), "Month end close"), date).Value;
        var run = PayrollRun.Create(new PayrollRunDetails(2026, 11, null), new DateOnly(2026, 11, 9)).Value;
        typeof(AuditedEntity).GetProperty(nameof(AuditedEntity.RowVersion), BindingFlags.Instance | BindingFlags.Public)!.SetValue(run, new byte[8]);
        canned[typeof(PayrollRun)] = run;

        provider = new ServiceCollection()
            .AddApplication()
            .AddSingleton(context)
            .AddSingleton(statements)
            .AddSingleton(canned)
            .AddSingleton(typeof(IRepository<>), typeof(CapturingRepository<>))
            .AddSingleton<IReadModel>(new CapturingReadModel(new EfReadModel(context), statements))
            .AddSingleton<ICurrentUser>(new Caller())
            .AddSingleton<IClock>(new FixedClock())
            .AddSingleton<IBusinessWeek>(new Week())
            .AddSingleton<IUnitOfWork>(new NoSave())
            .AddSingleton<IActivityRecorder>(new NoActivity())
            .AddSingleton<IPayrollRunOutput>(new NoOutput())
            .AddSingleton<ICallerPermissions>(new EveryPermission())
            .AddSingleton<ICallerTeam>(new NoTeam())
            .BuildServiceProvider();
    }

    public void Dispose()
    {
        provider.Dispose();
        context.Dispose();
    }

    private T Get<T>()
        where T : notnull =>
        provider.CreateScope().ServiceProvider.GetRequiredService<T>();

    [Fact]
    public async Task Processing_loads_overtime_with_a_fixed_number_of_statements()
    {
        var result = await Get<ICommandHandler<ProcessPayrollRunCommand, PayrollRunDto>>().HandleAsync(new ProcessPayrollRunCommand(1, Version), default);

        Assert.Equal("There are no employees to pay in this period.", result.Error.Message); // nothing came back, so nobody is paid
        var late = Assert.Single(statements, sql => sql.Contains("NOT EXISTS", StringComparison.Ordinal) && sql.Contains("[pay].[PayslipOvertime]", StringComparison.Ordinal));
        Assert.Contains("[ModifiedAtUtc] > ", late, StringComparison.Ordinal);
        Assert.Contains("[pay].[PayrollRun]", late, StringComparison.Ordinal);
        var paidElsewhere = Assert.Single(statements, sql => sql.Contains("[pay].[PayslipOvertime]", StringComparison.Ordinal) && !sql.Contains("NOT EXISTS", StringComparison.Ordinal));
        Assert.Contains("FROM [att].[OvertimeRecord]", paidElsewhere, StringComparison.Ordinal);
        Assert.Contains("<> @", paidElsewhere, StringComparison.Ordinal);
        Assert.Single(statements, sql => sql.Contains("FROM [pay].[OvertimePolicy]", StringComparison.Ordinal));
        // Attendance is read once, for the open-check-out guard of the period; no policy counts punches for overtime.
        var attendance = Assert.Single(statements, sql => sql.Contains("FROM [att].[AttendanceRecord]", StringComparison.Ordinal));
        Assert.Contains("[CheckOut] IS NULL", attendance, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Returning_to_draft_looks_for_another_run_with_overtime_of_the_period()
    {
        var run = (PayrollRun)canned[typeof(PayrollRun)];
        Assert.True(run.Process(new PayrollActor(2, "Processor"), new PayrollTotals(1, 1m, 1m, 0m, 1m), [], new DateOnly(2026, 11, 9), DateTime.UnixEpoch).IsSuccess);

        var result = await Get<ICommandHandler<ReturnPayrollRunToDraftCommand, PayrollRunDto>>().HandleAsync(new ReturnPayrollRunToDraftCommand(1, Version, null), default);

        Assert.True(result.IsSuccess);
        var sql = Assert.Single(statements, sql => sql.Contains("[pay].[PayslipOvertime]", StringComparison.Ordinal));
        Assert.Contains("ORDER BY", sql, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Approving_looks_for_a_policy_of_the_run_the_approver_created_or_last_changed()
    {
        var run = (PayrollRun)canned[typeof(PayrollRun)];
        Assert.True(run.Process(new PayrollActor(2, "Processor"), new PayrollTotals(1, 1m, 1m, 0m, 1m), [], new DateOnly(2026, 11, 9), DateTime.UnixEpoch).IsSuccess);

        var result = await Get<ICommandHandler<ApprovePayrollRunCommand, PayrollRunDto>>().HandleAsync(new ApprovePayrollRunCommand(1, Version), default);

        Assert.True(result.IsSuccess);
        var sql = Assert.Single(statements, sql => sql.Contains("[pay].[PayslipOvertime]", StringComparison.Ordinal));
        Assert.Contains("[pay].[OvertimePolicy]", sql, StringComparison.Ordinal);
        Assert.Contains("[CreatedByUserId] = @", sql, StringComparison.Ordinal);
        Assert.Contains("[ModifiedByUserId] = @", sql, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Usage_details_and_the_policy_of_a_date_are_translated()
    {
        Assert.True((await Get<IGetAllHandler<OvertimePolicyDto>>().HandleAsync(default)).IsSuccess);
        Assert.Contains(statements, sql => sql.Contains("MAX([p].[Date])", StringComparison.Ordinal) && sql.Contains("GROUP BY", StringComparison.Ordinal));

        statements.Clear();
        foreach (var status in new[] { "Upcoming", "Current", "Ended" })
        {
            foreach (var sort in new[] { "name", "companyId", "jobGradeId", "employmentType", "effectiveFrom", "effectiveTo" })
            {
                var page = new PageRequest<OvertimePolicyFilter>(0, 10, new SortState(sort, "desc"), "x", new OvertimePolicyFilter(status, 1, 2, "Intern"));
                Assert.True((await Get<IQueryHandler<OvertimePolicyDto, OvertimePolicyFilter>>().HandleAsync(page, default)).IsSuccess);
            }
        }

        statements.Clear();
        await Get<IPayslipOvertimeHandler>().HandleAsync(1, default); // no payslip came back
        await Get<IOvertimeLimitsHandler>().HandleAsync(1, new DateOnly(2026, 11, 9), default); // no employee came back
        canned[typeof(Payslip)] = System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(Payslip));
        canned[typeof(Domain.Employees.Employee)] = System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(Domain.Employees.Employee));
        Assert.True((await Get<IPayslipOvertimeHandler>().HandleAsync(1, default)).IsSuccess);
        Assert.Contains(statements, sql => sql.Contains("[pay].[PayslipOvertime]", StringComparison.Ordinal) && sql.Contains("ORDER BY", StringComparison.Ordinal));
        Assert.True((await Get<IOvertimeLimitsHandler>().HandleAsync(1, new DateOnly(2026, 11, 9), default)).IsSuccess);
        Assert.Contains(statements, sql => sql.Contains("FROM [pay].[OvertimePolicy]", StringComparison.Ordinal) && sql.Contains("[EmploymentType] IS NULL", StringComparison.Ordinal));
    }

    // ---- The fakes: every query is translated, the canned record (if any) comes back ----

    private sealed class CapturingRepository<TEntity>(HrmsDbContext context, List<string> statements, Dictionary<Type, object> canned) : IRepository<TEntity>
        where TEntity : DomainEntity
    {
        private TEntity? Canned => canned.GetValueOrDefault(typeof(TEntity)) as TEntity;

        private IReadOnlyList<TEntity> Items => Canned is { } item ? [item] : [];

        public Task<TEntity?> FindAsync(int id, CancellationToken cancellationToken) => Task.FromResult(Canned);

        public Task<TEntity?> FindAsync(int id, Expression<Func<TEntity, bool>> scope, CancellationToken cancellationToken) => Task.FromResult(Canned);

        public Task<IReadOnlyList<TEntity>> ListAsync(Expression<Func<TEntity, bool>> scope, CancellationToken cancellationToken)
        {
            statements.Add(context.Set<TEntity>().AsNoTracking().Where(scope).ToQueryString());
            return Task.FromResult(typeof(TEntity) == typeof(PayrollRun) ? [] : Items);
        }

        public Task<IReadOnlyList<TEntity>> ListForChangeAsync(Expression<Func<TEntity, bool>> scope, CancellationToken cancellationToken) => ListAsync(scope, cancellationToken);

        public Task<PagedResult<TEntity>> QueryAsync(EntityQuery<TEntity> query, CancellationToken cancellationToken)
        {
            var filtered = context.Set<TEntity>().AsNoTracking().Where(query.Predicate);
            statements.Add((query.Sort is { } sort ? filtered.OrderByDescending(sort.Key) : filtered).ToQueryString());
            return Task.FromResult(new PagedResult<TEntity>(Items, Items.Count, 0, query.PageSize));
        }

        public Task<bool> AnyAsync(Expression<Func<TEntity, bool>> predicate, CancellationToken cancellationToken)
        {
            statements.Add(context.Set<TEntity>().Where(predicate).ToQueryString());
            return Task.FromResult(false);
        }

        public void Add(TEntity entity)
        {
        }

        public void Remove(TEntity entity)
        {
        }

        public void ExpectRowVersion(TEntity entity, byte[] rowVersion)
        {
        }

        public void MarkModified(TEntity entity)
        {
        }
    }

    private sealed class CapturingReadModel(IReadModel inner, List<string> statements) : IReadModel
    {
        public IQueryable<TEntity> Query<TEntity>()
            where TEntity : DomainEntity =>
            inner.Query<TEntity>();

        public Task<List<T>> ToListAsync<T>(IQueryable<T> query, CancellationToken cancellationToken)
        {
            statements.Add(query.ToQueryString());
            return Task.FromResult(new List<T>());
        }

        public Task<int> CountAsync<T>(IQueryable<T> query, CancellationToken cancellationToken)
        {
            statements.Add(query.ToQueryString());
            return Task.FromResult(0);
        }

        public Task<T?> FirstOrDefaultAsync<T>(IQueryable<T> query, CancellationToken cancellationToken)
        {
            statements.Add(query.ToQueryString());
            return Task.FromResult(default(T));
        }
    }

    private sealed class Caller : ICurrentUser
    {
        public int? UserId => 1;

        public int? EmployeeId => 7;

        public bool IsAuthenticated => true;

        public bool IsSystem => false;

        public string DisplayName => "Test Caller";
    }

    private sealed class FixedClock : IClock
    {
        public DateTimeOffset UtcNow => new(2026, 11, 9, 3, 0, 0, TimeSpan.Zero);

        public DateOnly Today => new(2026, 11, 9);

        public TimeOnly TimeNow => new(9, 30);
    }

    private sealed class Week : IBusinessWeek
    {
        public IReadOnlySet<DayOfWeek> WeekendDays { get; } = new HashSet<DayOfWeek> { DayOfWeek.Saturday, DayOfWeek.Sunday };
    }

    private sealed class NoSave : IUnitOfWork
    {
        public Task<Result> SaveChangesAsync(CancellationToken cancellationToken) => Task.FromResult(Result.Success());

        public Task<Result<IUnitOfWorkTransaction>> BeginTransactionAsync(ApplicationLock? exclusiveLock, CancellationToken cancellationToken) =>
            Task.FromResult(Result.Success<IUnitOfWorkTransaction>(new NoTransaction()));
    }

    private sealed class NoTransaction : IUnitOfWorkTransaction
    {
        public Task CommitAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private sealed class NoActivity : IActivityRecorder
    {
        public void Record(string category, string message)
        {
        }

        public void Record(string category, Func<string> message)
        {
        }
    }

    private sealed class NoOutput : IPayrollRunOutput
    {
        public Task<Result> SaveAndClearAsync(int runId, CancellationToken cancellationToken) => Task.FromResult(Result.Success());
    }

    private sealed class EveryPermission : ICallerPermissions
    {
        public bool Has(string moduleKey, string action) => true;
    }

    private sealed class NoTeam : ICallerTeam
    {
        public IReadOnlyList<int> DirectReportIds => [];
    }
}
