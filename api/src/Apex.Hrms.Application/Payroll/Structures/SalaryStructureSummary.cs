using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Security;

namespace Apex.Hrms.Application.Payroll.Structures;

/// <summary>
/// Mirrors SalaryStructureSummary in payroll.models.ts: who is on a structure today, for the structure cards. No salary
/// figures. <c>employeeCount</c> counts the employees whose current assignment (the latest one effective today or earlier) is on
/// this structure and who have not left; <c>employeeIds</c> is the first <see cref="SalaryStructureSummaryHandler.SampleSize"/>
/// of them by id, for avatars. <c>modifiedBy</c> is the display name of the account that last saved the structure, or null
/// when unknown (a seeded row, a deleted account).
/// </summary>
public sealed record SalaryStructureSummaryDto(
    int StructureId,
    int EmployeeCount,
    IReadOnlyList<int> EmployeeIds,
    string? ModifiedBy);

public interface ISalaryStructureSummaryHandler
{
    /// <summary>One row per structure, active and inactive, by structure id; a structure nobody is on has a count of 0.</summary>
    Task<Result<IReadOnlyList<SalaryStructureSummaryDto>>> HandleAsync(CancellationToken cancellationToken);
}

/// <summary>
/// Counts only the assignments the caller may see (<see cref="IAccessScope{SalaryAssignment}"/>, the rule of the salary
/// lists), so a caller limited to their own salary sees at most themselves. Two untracked projections; the grouping is done
/// after them, over one row per employee.
/// </summary>
internal sealed class SalaryStructureSummaryHandler(
    IReadModel read,
    IAccessScope<SalaryAssignment> scope,
    ICurrentUser user,
    IClock clock) : ISalaryStructureSummaryHandler
{
    public const int SampleSize = 5;

    public async Task<Result<IReadOnlyList<SalaryStructureSummaryDto>>> HandleAsync(CancellationToken cancellationToken)
    {
        var today = clock.Today;
        var visible = read.Query<SalaryAssignment>().Where(scope.PredicateFor(user));
        var effective = visible.Where(a => a.EffectiveFrom <= today);

        // The current assignment of each employee: no other effective one is later (ties on the date go to the higher id).
        var current = await read.ToListAsync(
            effective
                .Where(a => !effective.Any(other =>
                    other.EmployeeId == a.EmployeeId
                    && (other.EffectiveFrom > a.EffectiveFrom || (other.EffectiveFrom == a.EffectiveFrom && other.Id > a.Id))))
                .Where(a => read.Query<Employee>().Any(e => e.Id == a.EmployeeId && (e.ExitDate == null || e.ExitDate >= today)))
                .Select(a => new { a.SalaryStructureId, a.EmployeeId }),
            cancellationToken);

        var structures = await read.ToListAsync(
            read.Query<SalaryStructure>()
                .OrderBy(s => s.Id)
                .Select(s => new
                {
                    s.Id,
                    ModifiedBy = read.Query<AppAccount>()
                        .Where(account => account.Id == s.ModifiedByUserId)
                        .Select(account => account.DisplayName)
                        .FirstOrDefault(),
                }),
            cancellationToken);

        var onStructure = current
            .GroupBy(row => row.SalaryStructureId)
            .ToDictionary(group => group.Key, group => group.Select(row => row.EmployeeId).Order().ToList());

        IReadOnlyList<SalaryStructureSummaryDto> rows =
        [
            .. structures.Select(s =>
            {
                var employees = onStructure.GetValueOrDefault(s.Id) ?? [];
                return new SalaryStructureSummaryDto(s.Id, employees.Count, [.. employees.Take(SampleSize)], s.ModifiedBy);
            }),
        ];
        return Result.Success(rows);
    }
}
