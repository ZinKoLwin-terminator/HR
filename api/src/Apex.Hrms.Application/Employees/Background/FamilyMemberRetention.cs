using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Employees.Background;

/// <summary>
/// Removes the family members of employees who left long ago. Family members are people who are not employees, so their data is
/// kept only while it may still be needed: the work experience and qualifications of a former employee are kept.
/// </summary>
public interface IFamilyMemberRetention
{
    /// <summary>
    /// Removes at most one batch of the family members of employees who have left (status Resigned or Terminated) with an exit date
    /// before <paramref name="exitedBefore"/>, and returns how many went.
    /// </summary>
    Task<int> RemoveAsync(DateOnly exitedBefore, CancellationToken cancellationToken);
}

internal sealed class FamilyMemberRetention(
    IRepository<EmployeeFamilyMember> family,
    IReadModel read,
    IUnitOfWork unitOfWork) : IFamilyMemberRetention
{
    private const int BatchSize = 500;

    public async Task<int> RemoveAsync(DateOnly exitedBefore, CancellationToken cancellationToken)
    {
        // Both the exit date and a left status: reinstating clears the exit date, and the status makes sure a current employee's
        // family is never removed even if an exit date was left behind by some other route.
        var ids = await read.ToListAsync(
            read.Query<EmployeeFamilyMember>()
                .Where(member => read.Query<Employee>().Any(employee =>
                    employee.Id == member.EmployeeId
                    && employee.ExitDate != null
                    && employee.ExitDate < exitedBefore
                    && (employee.Status == EmploymentStatus.Resigned || employee.Status == EmploymentStatus.Terminated)))
                .OrderBy(member => member.Id)
                .Select(member => member.Id)
                .Take(BatchSize),
            cancellationToken);
        if (ids.Count == 0)
        {
            return 0;
        }

        var rows = await family.ListForChangeAsync(member => ids.Contains(member.Id), cancellationToken);
        foreach (var row in rows)
        {
            family.Remove(row);
        }

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? 0 : rows.Count;
    }
}
