using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Bonuses;

public interface IAttendanceBonusGenerator
{
    /// <summary>Works the attendance bonus of a month out; with <paramref name="save"/> it also makes the pay items.</summary>
    Task<Result<AttendanceBonusGenerationDto>> GenerateAsync(int year, int month, bool save, CancellationToken cancellationToken);
}

/// <summary>
/// Makes the attendance bonus of a month as pay items (Source AttendanceBonus) of the rule's component. Covered: every employee
/// employed on some day of the month whose company has an active rule in force for the month (the company's own rule wins over the
/// one for every company). Running it again never doubles an item: the generated item of an employee is brought up to date, or
/// removed when there is no bonus any more (or the job grade is excluded). An item HR entered or changed (Manual) is never touched,
/// and the caller's own item is left alone. The current month is provisional: attendance counts up to yesterday.
/// Bonuses are salary figures: generating needs payroll:Approve, and the activity entry never names an amount. Saving needs the month
/// to be open (no payroll run past draft) and runs under the overtime lock, like every pay item change.
/// </summary>
internal sealed class AttendanceBonusGenerator(
    IRepository<PayItem> items,
    IRepository<AttendanceBonusPolicy> policies,
    IRepository<Employee> employees,
    IRepository<SalaryComponent> components,
    AttendanceBonusCollector collector,
    PayItemRules rules,
    IClock clock,
    ICurrentUser user,
    ICallerPermissions permissions,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IAttendanceBonusGenerator
{
    public const string ApproveNeeded = "Generating the attendance bonus needs the payroll Approve permission.";

    public async Task<Result<AttendanceBonusGenerationDto>> GenerateAsync(int year, int month, bool save, CancellationToken cancellationToken)
    {
        if (user is not { IsAuthenticated: true, UserId: not null })
        {
            return Result.Failure<AttendanceBonusGenerationDto>(AppError.Unauthorized("Sign in to generate the attendance bonus."));
        }

        if (!permissions.Has("payroll", "Approve"))
        {
            return Result.Failure<AttendanceBonusGenerationDto>(AppError.Forbidden(ApproveNeeded));
        }

        if (year is < PayItem.MinYear or > PayItem.MaxYear || month is < 1 or > 12 || PayrollRun.StartOf(year, month) > clock.Today)
        {
            return Result.Failure<AttendanceBonusGenerationDto>(AppError.Validation(
                "Choose the current or an earlier month.", "month", "Choose the current or an earlier month."));
        }

        if (!save)
        {
            return await WorkOutAsync(year, month, save: false, cancellationToken);
        }

        return await OvertimeLock.RunAsync(
            unitOfWork,
            async () =>
            {
                var open = await rules.CheckMonthOpenAsync(year, month, cancellationToken);
                return open.IsFailure
                    ? Result.Failure<AttendanceBonusGenerationDto>(open.Error)
                    : await WorkOutAsync(year, month, save: true, cancellationToken);
            },
            cancellationToken);
    }

    private async Task<Result<AttendanceBonusGenerationDto>> WorkOutAsync(int year, int month, bool save, CancellationToken cancellationToken)
    {
        var start = PayrollRun.StartOf(year, month);
        var monthEnd = start.AddMonths(1).AddDays(-1);
        var yesterday = clock.Today.AddDays(-1);
        var provisional = monthEnd >= clock.Today;
        var lastCounted = provisional ? yesterday : monthEnd;
        var notes = new List<string>();
        if (provisional)
        {
            notes.Add(string.Create(
                CultureInfo.InvariantCulture,
                $"{PayrollRun.NameOf(start)} is not over: attendance counts up to {lastCounted:yyyy-MM-dd}; later days count only approved leave."));
        }

        if (!save && await rules.CheckMonthOpenAsync(year, month, cancellationToken) is { IsFailure: true } locked)
        {
            notes.Add(locked.Error.Message);
        }

        var rulesInForce = (await policies.ListAsync(Predicates.Always<AttendanceBonusPolicy>(), cancellationToken)).ToList();
        var componentIds = rulesInForce.Where(policy => policy.AppliesTo(start)).Select(policy => policy.SalaryComponentId).Distinct().ToArray();
        var usable = (await components.ListAsync(component => componentIds.Contains(component.Id), cancellationToken))
            .Where(component => component.IsActive && component.Type == ComponentType.Earning)
            .Select(component => component.Id)
            .ToHashSet();
        foreach (var unusable in componentIds.Where(id => !usable.Contains(id)))
        {
            notes.Add($"Salary component #{unusable.ToString(CultureInfo.InvariantCulture)} of an attendance bonus rule is not an active earning: its employees were left out.");
        }

        var staff = await employees.ListAsync(
            employee => employee.JoiningDate <= monthEnd && (employee.ExitDate == null || employee.ExitDate >= start),
            cancellationToken);
        var covered = staff
            .Select(employee => (Employee: employee, Policy: AttendanceBonusPolicy.For(rulesInForce, employee.CompanyId)))
            .Where(pair => pair.Policy is not null && pair.Policy.AppliesTo(start) && usable.Contains(pair.Policy.SalaryComponentId))
            .OrderBy(pair => pair.Employee.EmployeeCode, StringComparer.Ordinal)
            .ToList();
        if (covered.Count == 0)
        {
            notes.Add($"No active attendance bonus rule covers anyone in {PayrollRun.NameOf(start)}.");
            return Result.Success(new AttendanceBonusGenerationDto(save, provisional, [], notes));
        }

        var existing = (await items.ListForChangeAsync(
                item => item.Year == year && item.Month == month && componentIds.Contains(item.SalaryComponentId),
                cancellationToken))
            .ToDictionary(item => (item.EmployeeId, item.SalaryComponentId));
        var days = await collector.LoadAsync(start, lastCounted, cancellationToken);
        var rows = new List<AttendanceBonusRowDto>();
        var changed = 0;
        foreach (var (employee, policy) in covered)
        {
            var count = days.CountOf(employee);
            if (count.Total > 0)
            {
                notes.Add($"{employee.EmployeeCode}: {string.Join("; ", count.Notes)}");
            }

            var item = existing.GetValueOrDefault((employee.Id, policy!.SalaryComponentId));
            var excluded = policy.Excludes(employee.JobGradeId);
            var amount = excluded ? 0m : policy.AmountFor(count.Total);
            var action = ActionOf(employee, item, excluded, amount, count.Total);
            if (save)
            {
                changed += Apply(action, item, employee, policy, year, month, amount, count.Total);
            }

            rows.Add(new AttendanceBonusRowDto(
                employee.Id,
                employee.EmployeeCode,
                $"{employee.FirstName} {employee.LastName}",
                count.Leave,
                count.Absent,
                count.NotEmployed,
                count.Total,
                amount,
                action,
                days.IsDisputed(employee.Id, count)));
        }

        if (save && changed > 0)
        {
            activity.Record(
                ActivityCategories.Payroll,
                $"Attendance bonus of {PayrollRun.NameOf(start)} generated ({changed.ToString(CultureInfo.InvariantCulture)} changed)");
            var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<AttendanceBonusGenerationDto>(saved.Error);
            }
        }

        return Result.Success(new AttendanceBonusGenerationDto(save, provisional, rows, notes));
    }

    private string ActionOf(Employee employee, PayItem? item, bool excluded, decimal amount, decimal count)
    {
        if (user.EmployeeId == employee.Id)
        {
            return "Own";
        }

        if (item is { IsGenerated: false })
        {
            return "KeptManual";
        }

        if (excluded)
        {
            return "Excluded";
        }

        if (item is null)
        {
            return amount > 0 ? "New" : "Unchanged";
        }

        if (amount <= 0)
        {
            return "Removed";
        }

        return item.Amount == amount && item.CountedDays == count ? "Unchanged" : "Updated";
    }

    private int Apply(string action, PayItem? item, Employee employee, AttendanceBonusPolicy policy, int year, int month, decimal amount, decimal count)
    {
        switch (action)
        {
            case "New":
                var created = PayItem.Generated(employee.Id, year, month, policy.SalaryComponentId, amount, count);
                if (created.IsFailure)
                {
                    return 0;
                }

                items.Add(created.Value);
                return 1;
            case "Updated":
                return item!.RefreshGenerated(amount, count).IsSuccess ? 1 : 0;
            case "Removed":
                items.Remove(item!);
                return 1;
            case "Excluded" when item is { IsGenerated: true }:
                items.Remove(item);
                return 1;
            default:
                return 0;
        }
    }
}
