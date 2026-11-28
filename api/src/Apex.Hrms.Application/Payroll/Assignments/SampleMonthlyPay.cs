using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Assignments;

/// <summary>A full month of pay at one basic salary on one structure, and the structure's components in display order.</summary>
internal sealed record MonthlyPay(PayResult Pay, IReadOnlyList<SalaryComponent> Components);

/// <summary>
/// DEMONSTRATION figures for a full month at a basic salary on a structure, worked out with the sample pay rules: no
/// proration, overtime or unpaid leave. Shared by the employee salary summary and the salary preview so both agree.
/// </summary>
internal sealed class SampleMonthlyPay(
    IRepository<SalaryComponent> components,
    IRepository<Holiday> holidays,
    IBusinessWeek week)
{
    /// <param name="month">Any day of the month to work out; its holidays count for the employee's company.</param>
    public async Task<MonthlyPay> CalculateAsync(
        decimal basicSalary,
        SalaryStructure structure,
        int companyId,
        DateOnly month,
        CancellationToken cancellationToken)
    {
        var componentIds = structure.ComponentIds;
        var byId = (await components.ListAsync(c => componentIds.Contains(c.Id), cancellationToken))
            .ToDictionary(c => c.Id);
        var structureComponents = componentIds.Select(id => byId.GetValueOrDefault(id)).OfType<SalaryComponent>().ToList();

        var periodStart = new DateOnly(month.Year, month.Month, 1);
        var periodEnd = periodStart.AddMonths(1).AddDays(-1);
        // Only holidays that apply to the employee's company (for every company or for theirs) leave the working days.
        var holidayDates = (await holidays.ListAsync(
                Holiday.AppliesTo(companyId).And(h => h.Date >= periodStart && h.Date <= periodEnd),
                cancellationToken))
            .Select(h => h.Date)
            .ToHashSet();

        var pay = PayCalculator.Calculate(new PayInput(
            basicSalary,
            structureComponents,
            periodStart,
            periodEnd,
            new DateOnly(1900, 1, 1),
            ExitDate: null,
            WorkingDays.Count(periodStart, periodEnd, week.WeekendDays, holidayDates),
            UnpaidLeaveDays: 0,
            OvertimeMinutes: 0))!;
        return new MonthlyPay(pay, structureComponents);
    }
}
