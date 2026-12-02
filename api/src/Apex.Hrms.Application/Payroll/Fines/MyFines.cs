using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Fines;

/// <summary>
/// A fine as its employee sees it. Mirrors MyFine in fine.models.ts. No decider, no codes and no row version: there is nothing to
/// change here. <c>decisionReason</c> is the reason of a waiver.
/// </summary>
public sealed record MyFineDto(
    int Id,
    string TypeName,
    DateOnly Date,
    decimal Amount,
    string Reason,
    int? LateMinutes,
    string RuleText,
    string State,
    decimal Deducted,
    decimal Remaining,
    string? DecisionReason);

/// <summary>What is waiting for a decision, what will still be deducted and what has been.</summary>
public sealed record MyFineTotalsDto(decimal Pending, decimal ToDeduct, decimal Deducted);

/// <summary>
/// Employee self-service fines (<c>/api/me/fines</c>): only the signed-in caller's own, without any fines permission. Rejected fines
/// are left out. Like My payslips, a payroll period counts only once it is Approved or Paid: what an unreleased one takes can still
/// change, so until then the fine is shown as Approved. A caller with no linked employee gets nothing.
/// </summary>
public interface IMyFinesHandler
{
    /// <summary>Newest first.</summary>
    Task<Result<PagedResult<MyFineDto>>> QueryAsync(int pageIndex, int pageSize, CancellationToken cancellationToken);

    Task<Result<MyFineTotalsDto>> TotalsAsync(CancellationToken cancellationToken);
}

internal sealed class MyFinesHandler(IReadModel read, ICurrentUser user) : IMyFinesHandler
{
    public async Task<Result<PagedResult<MyFineDto>>> QueryAsync(int pageIndex, int pageSize, CancellationToken cancellationToken)
    {
        var size = Paging.ClampPageSize(pageSize);
        if (user.EmployeeId is not { } own)
        {
            return Result.Success(new PagedResult<MyFineDto>([], 0, 0, size));
        }

        var rows = Rows(own);
        var total = await read.CountAsync(rows, cancellationToken);
        var index = Paging.ClampPageIndex(pageIndex, total, size);
        var page = await read.ToListAsync(
            rows.OrderByDescending(row => row.Fine.Date).ThenByDescending(row => row.Fine.Id).Skip(index * size).Take(size),
            cancellationToken);
        return Result.Success(new PagedResult<MyFineDto>([.. page.Select(ToDto)], total, index, size));
    }

    public async Task<Result<MyFineTotalsDto>> TotalsAsync(CancellationToken cancellationToken)
    {
        if (user.EmployeeId is not { } own)
        {
            return Result.Success(new MyFineTotalsDto(0m, 0m, 0m));
        }

        var rows = await read.ToListAsync(Rows(own), cancellationToken);
        return Result.Success(new MyFineTotalsDto(
            rows.Where(row => row.Fine.Status == FineStatus.Pending).Sum(row => row.Fine.Amount),
            rows.Where(row => row.Fine.Status == FineStatus.Approved).Sum(Remaining),
            rows.Sum(row => row.Deducted)));
    }

    private sealed class Row
    {
        public required Fine Fine { get; init; }

        public required string TypeName { get; init; }

        /// <summary>Taken and dropped by released (approved or paid) periods only.</summary>
        public decimal Deducted { get; init; }

        public decimal Dropped { get; init; }

        /// <summary>An approved period that is not paid yet holds a charge of the fine.</summary>
        public bool AwaitsPayment { get; init; }
    }

    private IQueryable<Row> Rows(int employeeId)
    {
        var released =
            from payslip in read.Query<Payslip>()
            join run in read.Query<PayrollRun>() on payslip.PayrollRunId equals run.Id
            where payslip.EmployeeId == employeeId
                && (run.Status == PayrollRunStatus.Approved || run.Status == PayrollRunStatus.Paid)
            select new { payslip.Id, run.Status };
        return
            from fine in read.Query<Fine>()
            where fine.EmployeeId == employeeId && fine.Status != FineStatus.Rejected
            join type in read.Query<FineType>() on fine.FineTypeId equals type.Id
            select new Row
            {
                Fine = fine,
                TypeName = type.Name,
                Deducted = fine.Charges.Where(charge => released.Any(item => item.Id == charge.PayslipId)).Sum(charge => charge.Amount),
                Dropped = fine.Charges.Where(charge => released.Any(item => item.Id == charge.PayslipId)).Sum(charge => charge.DroppedAmount),
                AwaitsPayment = fine.Charges.Any(charge =>
                    released.Any(item => item.Id == charge.PayslipId && item.Status == PayrollRunStatus.Approved)),
            };
    }

    private static decimal Remaining(Row row) => row.Fine.Amount - row.Deducted - row.Dropped;

    private static string StateOf(Row row) => row.Fine.Status != FineStatus.Approved
        ? FineStatusText.ToText(row.Fine.Status)
        : row.AwaitsPayment ? FineReadHandler.InPayroll
        : Remaining(row) <= 0 ? FineReadHandler.Deducted : FineStatusText.ToText(FineStatus.Approved);

    private static MyFineDto ToDto(Row row) => new(
        row.Fine.Id,
        row.TypeName,
        row.Fine.Date,
        row.Fine.Amount,
        row.Fine.Reason ?? string.Empty,
        row.Fine.LateMinutes,
        row.Fine.RuleText ?? string.Empty,
        StateOf(row),
        row.Deducted,
        row.Fine.Status == FineStatus.Waived ? 0m : Remaining(row),
        row.Fine.DecisionReason);
}
