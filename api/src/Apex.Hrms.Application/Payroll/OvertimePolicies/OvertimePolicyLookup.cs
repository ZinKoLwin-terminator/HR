using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Payroll.OvertimePolicies;

/// <summary>
/// The overtime policy of one employee on one date, for attendance (request limits and punches). Null when no policy for
/// everyone is in force: attendance then falls back to the built-in 15 to 720 minutes and the 30 minute punch threshold.
/// </summary>
internal sealed class OvertimePolicyLookup(IRepository<OvertimePolicy> policies)
{
    public async Task<OvertimePolicy?> FindAsync(Employee employee, DateOnly date, CancellationToken cancellationToken)
    {
        var companyId = employee.CompanyId;
        var gradeId = employee.JobGradeId;
        var employmentType = employee.EmploymentType;
        var candidates = await policies.ListAsync(
            policy => policy.EffectiveFrom <= date
                && (policy.EffectiveTo == null || policy.EffectiveTo >= date)
                && (policy.CompanyId == null || policy.CompanyId == companyId)
                && (policy.JobGradeId == null || policy.JobGradeId == gradeId)
                && (policy.EmploymentType == null || policy.EmploymentType == employmentType),
            cancellationToken);
        return OvertimePolicyResolver.Resolve(candidates, employee, date);
    }

    /// <summary>The limits of an overtime request of the employee on the date.</summary>
    public async Task<OvertimeLimits> LimitsAsync(Employee employee, DateOnly date, CancellationToken cancellationToken) =>
        LimitsOf(await FindAsync(employee, date, cancellationToken));

    public static OvertimeLimits LimitsOf(OvertimePolicy? policy) =>
        policy is null ? OvertimeLimits.Default : OvertimeLimits.Of(policy.MinMinutes, policy.MaxMinutes);

    /// <summary>The rules of a shift with the punch threshold of the employee's policy of the date.</summary>
    public async Task<ShiftRules> RulesAsync(Shift shift, Employee employee, DateOnly date, CancellationToken cancellationToken) =>
        await FindAsync(employee, date, cancellationToken) is { } policy
            ? shift.Rules with { OvertimeThresholdMinutes = policy.PunchThresholdMinutes }
            : shift.Rules;
}
