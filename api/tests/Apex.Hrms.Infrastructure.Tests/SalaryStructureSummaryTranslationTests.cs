using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.Structures;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>
/// The salary structure summary (<c>GET /api/salary-structures/summary</c>) runs its real queries through the EF read model and
/// is translated to SQL text, never executed: the "current assignment" rule and the editor's name must run in SQL (the
/// Application tests run the same LINQ in memory, which would hide a query EF Core cannot translate), and no salary figure may
/// be read. No connection is opened.
/// </summary>
public sealed class SalaryStructureSummaryTranslationTests : IDisposable
{
    private readonly HrmsDbContext context = new(
        new DbContextOptionsBuilder<HrmsDbContext>()
            .UseSqlServer("Server=.;Database=HR;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
            .Options);

    public void Dispose() => context.Dispose();

    private async Task<List<string>> StatementsAsync(bool approver)
    {
        var capture = new SqlCapture(new EfReadModel(context));
        using var provider = new ServiceCollection()
            .AddApplication()
            .AddSingleton<IReadModel>(capture)
            .AddSingleton<ICurrentUser>(new Caller())
            .AddSingleton<IClock>(new FixedClock())
            .AddSingleton<ICallerPermissions>(new Permissions(approver))
            .AddSingleton<ICallerTeam>(new NoTeam())
            .BuildServiceProvider();
        using var scope = provider.CreateScope();
        await scope.ServiceProvider.GetRequiredService<ISalaryStructureSummaryHandler>().HandleAsync(default);
        return capture.Statements;
    }

    [Fact]
    public async Task The_summary_is_two_statements_that_never_read_a_salary_amount()
    {
        var statements = await StatementsAsync(approver: true);

        Assert.Equal(2, statements.Count);
        Assert.Contains("[pay].[SalaryAssignment]", statements[0], StringComparison.Ordinal);
        Assert.Contains("NOT EXISTS", statements[0], StringComparison.Ordinal);
        Assert.Contains("[hr].[Employee]", statements[0], StringComparison.Ordinal);
        Assert.Contains("[pay].[SalaryStructure]", statements[1], StringComparison.Ordinal);
        Assert.Contains("[sec].[AppUser]", statements[1], StringComparison.Ordinal);
        Assert.All(statements, sql => Assert.DoesNotContain("BasicSalary", sql, StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_caller_without_payroll_approve_is_limited_to_their_own_assignment_in_SQL()
    {
        var statements = await StatementsAsync(approver: false);

        // The caller's own employee id (7) becomes the only id the assignments are filtered to; the approver's SQL has no such id.
        Assert.Contains("@ids1 int = 7", statements[0], StringComparison.Ordinal);
        Assert.DoesNotContain("@ids", (await StatementsAsync(approver: true))[0], StringComparison.Ordinal);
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

    private sealed class Permissions(bool approver) : ICallerPermissions
    {
        public bool Has(string moduleKey, string action) => approver || action != "Approve";
    }

    private sealed class NoTeam : ICallerTeam
    {
        public IReadOnlyList<int> DirectReportIds => [];
    }

    private sealed class SqlCapture(IReadModel inner) : IReadModel
    {
        public List<string> Statements { get; } = [];

        public IQueryable<TEntity> Query<TEntity>()
            where TEntity : Entity =>
            inner.Query<TEntity>();

        public Task<List<T>> ToListAsync<T>(IQueryable<T> query, CancellationToken cancellationToken)
        {
            Statements.Add(query.ToQueryString());
            return Task.FromResult(new List<T>());
        }

        public Task<int> CountAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<T?> FirstOrDefaultAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => throw new NotSupportedException();
    }
}
