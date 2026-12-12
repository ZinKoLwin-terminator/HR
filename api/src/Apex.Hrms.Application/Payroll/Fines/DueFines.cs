using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Fines;

/// <summary>
/// What processing a payroll run deducts: approved fines up to the end of the period that still have something left, whose type
/// carries its approval. Staff (manual) fines have a monthly limit (the rule's cap on basic); attendance (late) fines do not count
/// toward it, and all fines together never take deductions past half of gross.
/// </summary>
internal sealed class DueFines(
    IRepository<Fine> fines,
    IRepository<FineType> types,
    IRepository<FinePolicy> policies)
{
    public async Task<DueFineSet> LoadAsync(DateOnly start, DateOnly end, CancellationToken cancellationToken)
    {
        var typeById = (await types.ListAsync(Predicates.Always<FineType>(), cancellationToken)).ToDictionary(type => type.Id);

        // Tracked: the charges that processing adds are saved with the payslips.
        var due = await fines.ListForChangeAsync(
            fine => fine.Status == FineStatus.Approved
                && fine.Date <= end
                && fine.Charges.Sum(charge => charge.Amount + charge.DroppedAmount) < fine.Amount,
            cancellationToken);
        var pending = (await fines.ListAsync(
            fine => fine.Status == FineStatus.Pending && fine.Date >= start && fine.Date <= end,
            cancellationToken)).Count;
        var rules = await policies.ListAsync(Predicates.Always<FinePolicy>(), cancellationToken);

        var warnings = new List<string>();
        if (pending > 0)
        {
            warnings.Add($"{pending.ToString(CultureInfo.InvariantCulture)} fine(s) of this period are still pending and were not deducted.");
        }

        foreach (var group in due.Where(fine => !Deductible(typeById[fine.FineTypeId])).GroupBy(fine => fine.FineTypeId))
        {
            warnings.Add($"{group.Count().ToString(CultureInfo.InvariantCulture)} approved fine(s) of type {typeById[group.Key].Code} were not deducted: the type has no approval number.");
        }

        return new DueFineSet(
            due.Where(fine => Deductible(typeById[fine.FineTypeId])).ToLookup(fine => fine.EmployeeId),
            typeById,
            rules,
            warnings);
    }

    private static bool Deductible(FineType type) => type.ApprovalReference is not null;
}

internal sealed class DueFineSet(
    ILookup<int, Fine> byEmployee,
    IReadOnlyDictionary<int, FineType> types,
    IReadOnlyList<FinePolicy> rules,
    IReadOnlyList<string> warnings)
{
    public IReadOnlyList<string> Warnings => warnings;

    /// <summary>The payslip lines and charges of the employee's due fines, within the limits of the month.</summary>
    public FineSettlement Settle(Employee employee, PayResult pay) => FineSettlement.Of(
        byEmployee[employee.Id],
        types,
        LateFineRules.Room(pay),
        LateFineRules.Limit(pay, FinePolicy.For(rules, employee.CompanyId)?.CapPercent));
}

/// <summary>
/// The attendance fines a run deducts that cannot be approved as they are: the day has an undecided adjustment request, or the
/// attendance changed after the fine was made.
/// </summary>
internal sealed class FineIssueFinder(
    IRepository<Payslip> payslips,
    IRepository<Fine> fines,
    IRepository<Employee> employees,
    LateFineCollector collector)
{
    public const string Pending = "Pending";

    public const string Changed = "Changed";

    public async Task<IReadOnlyList<FineIssueDto>> OfAsync(PayrollRun run, CancellationToken cancellationToken)
    {
        if (run.Status != PayrollRunStatus.PendingApproval)
        {
            return [];
        }

        var runId = run.Id;
        var payslipIds = (await payslips.ListAsync(payslip => payslip.PayrollRunId == runId && payslip.FineCharges.Any(), cancellationToken))
            .Select(payslip => payslip.Id)
            .ToList();
        var charged = payslipIds.Count == 0
            ? []
            : await fines.ListAsync(
                fine => fine.LateMinutes != null && fine.Charges.Any(charge => payslipIds.Contains(charge.PayslipId)),
                cancellationToken);
        if (charged.Count == 0)
        {
            return [];
        }

        var ids = charged.Select(fine => fine.EmployeeId).Distinct().ToList();
        var people = (await employees.ListAsync(employee => ids.Contains(employee.Id), cancellationToken)).ToDictionary(employee => employee.Id);
        var days = await collector.LoadAsync(charged.Min(fine => fine.Date), charged.Max(fine => fine.Date), cancellationToken);
        var issues = new List<FineIssueDto>();
        foreach (var fine in charged.OrderBy(fine => fine.Date).ThenBy(fine => fine.EmployeeId))
        {
            var employee = people[fine.EmployeeId];
            var now = days.Of(employee.Id, employee.CompanyId, fine.Date, fine.Date).Days;
            var kind = now.Count == 0 || now[0].LateMinutes != fine.LateMinutes
                ? Changed
                : days.IsDisputed(employee.Id, fine.Date) ? Pending : null;
            if (kind is not null)
            {
                issues.Add(new FineIssueDto(fine.Id, employee.EmployeeCode, $"{employee.FirstName} {employee.LastName}", fine.Date, kind));
            }
        }

        return issues;
    }

    public static AppError Refusal(IReadOnlyList<FineIssueDto> issues)
    {
        var first = issues[0];
        var date = first.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var problem = first.Kind == Pending
            ? $"The attendance adjustment of {first.EmployeeCode} on {date} is undecided."
            : $"The attendance of {first.EmployeeCode} on {date} changed after the fine was made.";
        return AppError.Conflict($"{problem} Return the period to draft, settle the fine and process again ({issues.Count.ToString(CultureInfo.InvariantCulture)} to settle).");
    }
}
