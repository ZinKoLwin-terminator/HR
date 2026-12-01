using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Payroll.Overtime;

/// <summary>
/// Which policy applies to an employee on a date: of those in force whose group fits, the most specific one (company 4 points,
/// job grade 2, employment type 1), used as a whole. Fields of several policies are never mixed.
/// </summary>
public static class OvertimePolicyResolver
{
    /// <summary>Null only when no policy for everyone is in force on the date.</summary>
    public static OvertimePolicy? Resolve(
        IEnumerable<OvertimePolicy> policies,
        int companyId,
        int jobGradeId,
        EmploymentType employmentType,
        DateOnly date) =>
        policies
            .Where(policy => policy.IsInForce(date)
                && (policy.CompanyId is null || policy.CompanyId == companyId)
                && (policy.JobGradeId is null || policy.JobGradeId == jobGradeId)
                && (policy.EmploymentType is null || policy.EmploymentType == employmentType))
            .OrderByDescending(Points)
            .ThenByDescending(policy => policy.EffectiveFrom)
            .FirstOrDefault();

    public static OvertimePolicy? Resolve(IEnumerable<OvertimePolicy> policies, Employee employee, DateOnly date) =>
        Resolve(policies, employee.CompanyId, employee.JobGradeId, employee.EmploymentType, date);

    private static int Points(OvertimePolicy policy) =>
        (policy.CompanyId is null ? 0 : 4) + (policy.JobGradeId is null ? 0 : 2) + (policy.EmploymentType is null ? 0 : 1);
}
