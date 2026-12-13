using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Items;

/// <summary>What processing a payroll run adds from the pay items: every item of the run's month, by employee.</summary>
internal sealed class DuePayItems(IRepository<PayItem> items)
{
    public async Task<ILookup<int, PayItem>> LoadAsync(int year, int month, CancellationToken cancellationToken) =>
        (await items.ListAsync(item => item.Year == year && item.Month == month, cancellationToken)).ToLookup(item => item.EmployeeId);
}
