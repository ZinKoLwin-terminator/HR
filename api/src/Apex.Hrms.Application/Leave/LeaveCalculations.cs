using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Leave;

/// <summary>
/// Counts an employee's working days: weekends (configuration) and the holidays in att.Holiday that apply to the employee's
/// company (those for every company and those for that company) are left out.
/// </summary>
internal sealed class WorkingDayCalculator(IBusinessWeek week, IRepository<Holiday> holidays, IRepository<Employee> employees)
{
    /// <summary>Working days from <paramref name="from"/> to <paramref name="to"/> (inclusive) for employees of <paramref name="companyId"/>.</summary>
    public async Task<int> CountAsync(int companyId, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        if (to < from)
        {
            return 0;
        }

        var inRange = await holidays.ListAsync(
            Holiday.AppliesTo(companyId).And(holiday => holiday.Date >= from && holiday.Date <= to),
            cancellationToken);
        return WorkingDays.Count(from, to, week.WeekendDays, inRange.Select(holiday => holiday.Date).ToHashSet());
    }

    /// <summary>
    /// Working days of the applicant <paramref name="employeeId"/>, whose company decides which company holidays count.
    /// An unknown employee (rejected by the leave rules afterwards) gets only the holidays for every company.
    /// </summary>
    public async Task<int> CountForEmployeeAsync(int employeeId, DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        var employee = employeeId > 0 ? await employees.FindAsync(employeeId, cancellationToken) : null;
        return await CountAsync(employee?.CompanyId ?? 0, from, to, cancellationToken);
    }
}

/// <summary>
/// Works out an employee's leave balances for a year. Nothing is stored: entitlement comes from the policies and the
/// leave type (see <see cref="LeaveEntitlement"/>), taken and pending days from the leave applications. The entitlement
/// is measured as of today for the current year and as of 31 December for any other year. Types that carry forward add
/// what was left from the years since the employee joined (see <see cref="LeaveBalances"/>).
/// </summary>
internal sealed class LeaveBalanceService(
    IRepository<LeaveType> types,
    IRepository<LeavePolicy> policies,
    IRepository<LeaveApplication> applications,
    IClock clock)
{
    public const int FirstYear = 2000;
    public const int LastYear = 2100;

    public async Task<IReadOnlyList<LeaveBalanceLine>> ForEmployeeAsync(
        Employee employee,
        int year,
        CancellationToken cancellationToken) =>
        (await ForEmployeesAsync([employee], year, cancellationToken))[employee.Id];

    /// <summary>The balances of each employee, by employee id. Three reads, however many employees there are.</summary>
    public async Task<IReadOnlyDictionary<int, IReadOnlyList<LeaveBalanceLine>>> ForEmployeesAsync(
        IReadOnlyCollection<Employee> employees,
        int year,
        CancellationToken cancellationToken)
    {
        if (employees.Count == 0)
        {
            return new Dictionary<int, IReadOnlyList<LeaveBalanceLine>>();
        }

        var ids = employees.Select(employee => employee.Id).ToArray();
        var from = new DateOnly(employees.Min(employee => FirstCarryYear(employee, year)), 1, 1);
        var to = new DateOnly(year, 12, 31);
        var allTypes = await types.ListAsync(Predicates.Always<LeaveType>(), cancellationToken);
        var allPolicies = await policies.ListAsync(policy => policy.Status == RecordStatus.Active, cancellationToken);
        var leave = (await applications.ListAsync(
                application => ids.Contains(application.EmployeeId) && application.StartDate >= from && application.StartDate <= to,
                cancellationToken))
            .ToLookup(application => application.EmployeeId);

        var today = clock.Today;
        var asOf = year == today.Year ? today : to;
        return employees.ToDictionary(
            employee => employee.Id,
            employee =>
            {
                var profile = new EntitlementProfile(employee.JobGradeId, employee.EmploymentType, employee.JoiningDate);
                return LeaveBalances.Compute(
                    allTypes,
                    leave[employee.Id],
                    employee.Gender,
                    year,
                    type => LeaveEntitlement.Resolve(type, allPolicies, profile, asOf),
                    (type, earlier) => LeaveEntitlement.Resolve(type, allPolicies, profile, new DateOnly(earlier, 12, 31)),
                    FirstCarryYear(employee, year));
            });
    }

    /// <summary>Carry forward starts in the year the employee joined, so earlier years' leave is read as well.</summary>
    private static int FirstCarryYear(Employee employee, int year) => Math.Clamp(employee.JoiningDate.Year, FirstYear, year);
}
