using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Leave.Balances;

/// <summary>
/// One leave type's figures for an employee and year. Mirrors the LeaveBalance interface in leave.models.ts.
/// <c>entitled - taken - pending</c> is <c>available</c>, never below zero. <c>Entitled</c> includes <c>CarriedForward</c>,
/// the days that came over from earlier years (leave types with carry forward only).
/// </summary>
public sealed record LeaveBalanceDto(
    int LeaveTypeId,
    string Code,
    string Name,
    string Color,
    decimal Entitled,
    decimal Taken,
    decimal Pending,
    decimal Available,
    decimal CarriedForward = 0);

/// <summary>The balances of one employee in a list of several.</summary>
public sealed record EmployeeLeaveBalancesDto(int EmployeeId, IReadOnlyList<LeaveBalanceDto> Balances);

/// <summary><c>GET /api/leave/balances</c>, for one employee or several: balances worked out on request, never stored.</summary>
public interface ILeaveBalanceHandler
{
    /// <param name="employeeId">The employee.</param>
    /// <param name="year">The year; null means the current year of the business time zone.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    Task<Result<IReadOnlyList<LeaveBalanceDto>>> HandleAsync(int employeeId, int? year, CancellationToken cancellationToken);

    /// <summary>
    /// The same for a page of employees, in the order asked for. Like for one employee, an id the caller may not see is not found,
    /// and then nothing is returned.
    /// </summary>
    Task<Result<IReadOnlyList<EmployeeLeaveBalancesDto>>> ForEmployeesAsync(
        IReadOnlyCollection<int> employeeIds,
        int? year,
        CancellationToken cancellationToken);
}

internal sealed class LeaveBalanceHandler(
    IRepository<Employee> employees,
    IAccessScope<Employee> scope,
    ICurrentUser user,
    SelfService self,
    LeaveBalanceService balances,
    IClock clock) : ILeaveBalanceHandler
{
    /// <summary>The largest page of the employee list.</summary>
    public const int MaxEmployees = 200;

    public async Task<Result<IReadOnlyList<LeaveBalanceDto>>> HandleAsync(
        int employeeId,
        int? year,
        CancellationToken cancellationToken)
    {
        var found = await ForEmployeesAsync([employeeId], year, cancellationToken);
        return found.IsFailure
            ? Result.Failure<IReadOnlyList<LeaveBalanceDto>>(found.Error)
            : Result.Success(found.Value[0].Balances);
    }

    public async Task<Result<IReadOnlyList<EmployeeLeaveBalancesDto>>> ForEmployeesAsync(
        IReadOnlyCollection<int> employeeIds,
        int? year,
        CancellationToken cancellationToken)
    {
        var chosen = year ?? clock.Today.Year;
        if (chosen is < LeaveBalanceService.FirstYear or > LeaveBalanceService.LastYear)
        {
            var message = $"Year must be between {LeaveBalanceService.FirstYear} and {LeaveBalanceService.LastYear}.";
            return Result.Failure<IReadOnlyList<EmployeeLeaveBalancesDto>>(AppError.Validation(message, "year", message));
        }

        var ids = employeeIds.Distinct().ToArray();
        if (ids.Length is 0 or > MaxEmployees)
        {
            var message = $"Ask for 1 to {MaxEmployees} employees.";
            return Result.Failure<IReadOnlyList<EmployeeLeaveBalancesDto>>(AppError.Validation(message, "employeeIds", message));
        }

        // Another employee's balance is outside the caller's scope: it looks like a missing employee.
        var allowed = ids.Where(id => self.CanAccess("leave", id)).ToArray();
        var found = allowed.Length == 0
            ? []
            : await employees.ListAsync(
                scope.PredicateFor(user).And(employee => allowed.Contains(employee.Id)), cancellationToken);
        var foundIds = found.Select(employee => employee.Id).ToHashSet();
        if (ids.FirstOrDefault(id => !foundIds.Contains(id)) is var missing && foundIds.Count < ids.Length)
        {
            return Result.Failure<IReadOnlyList<EmployeeLeaveBalancesDto>>(NotFoundError.For("Employee", missing));
        }

        var lines = await balances.ForEmployeesAsync(found, chosen, cancellationToken);
        return Result.Success<IReadOnlyList<EmployeeLeaveBalancesDto>>(
            [.. ids.Select(id => new EmployeeLeaveBalancesDto(id, [.. lines[id].Select(ToDto)]))]);
    }

    private static LeaveBalanceDto ToDto(LeaveBalanceLine line) => new(
        line.LeaveTypeId,
        line.Code,
        line.Name,
        line.Color,
        line.Entitled,
        line.Taken,
        line.Pending,
        line.Available,
        line.CarriedForward);
}
