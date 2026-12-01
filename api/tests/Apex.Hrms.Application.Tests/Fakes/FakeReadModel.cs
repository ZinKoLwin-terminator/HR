using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Application.Tests.Fakes;

/// <summary>The read-model sources over the in-memory repositories: the Application layer's own LINQ runs against the lists.</summary>
internal sealed class FakeReadModel(IServiceProvider provider) : IReadModel
{
    private static readonly System.Reflection.PropertyInfo PayslipIdProperty = typeof(PayslipOvertime).GetProperty(nameof(PayslipOvertime.PayslipId))!;

    public IQueryable<TEntity> Query<TEntity>()
        where TEntity : Entity =>
        typeof(TEntity) == typeof(PayslipOvertime) ? (IQueryable<TEntity>)PayslipOvertimeRows().AsQueryable() : ((InMemoryRepository<TEntity>)provider.GetRequiredService<IRepository<TEntity>>()).Items.ToList().AsQueryable();

    /// <summary>The overtime rows live with their payslip and go with it, as the database cascade does.</summary>
    private List<PayslipOvertime> PayslipOvertimeRows()
    {
        var payslips = ((InMemoryRepository<Payslip>)provider.GetRequiredService<IRepository<Payslip>>()).Items;
        foreach (var payslip in payslips)
        {
            foreach (var row in payslip.Overtime)
            {
                PayslipIdProperty.SetValue(row, payslip.Id);
            }
        }

        return [.. payslips.SelectMany(payslip => payslip.Overtime)];
    }

    public Task<List<T>> ToListAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => Task.FromResult(query.ToList());

    public Task<int> CountAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => Task.FromResult(query.Count());

    public Task<T?> FirstOrDefaultAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => Task.FromResult(query.FirstOrDefault());
}
