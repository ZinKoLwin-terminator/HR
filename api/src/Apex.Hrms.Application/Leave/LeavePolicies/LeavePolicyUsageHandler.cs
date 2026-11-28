using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Leave.LeavePolicies;

/// <summary>How many current employees a policy decides leave for today. Mirrors LeavePolicyUsage in leave.models.ts.</summary>
public sealed record LeavePolicyUsageDto(int LeavePolicyId, int Employees);

/// <summary>
/// <c>GET /api/leave-policies/usage</c>: for every policy, the employees it decides leave for today (see
/// <see cref="LeaveEntitlement.DecidingPolicy"/>). Counts only, never names; only employees the caller may see count.
/// </summary>
public interface ILeavePolicyUsageHandler
{
    Task<Result<IReadOnlyList<LeavePolicyUsageDto>>> HandleAsync(CancellationToken cancellationToken);
}

internal sealed class LeavePolicyUsageHandler(
    IRepository<LeavePolicy> policies,
    IRepository<LeaveType> types,
    IRepository<Employee> employees,
    IAccessScope<Employee> scope,
    ICurrentUser user,
    IClock clock) : ILeavePolicyUsageHandler
{
    public async Task<Result<IReadOnlyList<LeavePolicyUsageDto>>> HandleAsync(CancellationToken cancellationToken)
    {
        var allPolicies = await policies.ListAsync(Predicates.Always<LeavePolicy>(), cancellationToken);
        var active = allPolicies.Where(policy => policy.Status == RecordStatus.Active).ToList();
        var counts = allPolicies.ToDictionary(policy => policy.Id, _ => 0);
        if (active.Count > 0)
        {
            // Types decide eligibility by gender: a women-only type is never decided for a man.
            var typeIds = active.Select(policy => policy.LeaveTypeId).Distinct().ToList();
            var eligibleGender = (await types.ListAsync(type => typeIds.Contains(type.Id), cancellationToken))
                .ToDictionary(type => type.Id, type => type.EligibleGender);
            var current = await employees.ListAsync(
                scope.PredicateFor(user)
                    .And(employee => employee.Status != EmploymentStatus.Resigned && employee.Status != EmploymentStatus.Terminated),
                cancellationToken);

            var today = clock.Today;
            foreach (var employee in current)
            {
                var profile = new EntitlementProfile(employee.JobGradeId, employee.EmploymentType, employee.JoiningDate);
                foreach (var typeId in typeIds)
                {
                    if (eligibleGender.GetValueOrDefault(typeId) is { } gender && gender != employee.Gender)
                    {
                        continue;
                    }

                    if (LeaveEntitlement.DecidingPolicy(typeId, active, profile, today) is { } deciding)
                    {
                        counts[deciding.Id]++;
                    }
                }
            }
        }

        return Result.Success<IReadOnlyList<LeavePolicyUsageDto>>([
            .. counts.OrderBy(pair => pair.Key).Select(pair => new LeavePolicyUsageDto(pair.Key, pair.Value)),
        ]);
    }
}
