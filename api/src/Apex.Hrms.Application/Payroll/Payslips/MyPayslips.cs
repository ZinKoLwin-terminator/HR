using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Payslips;

/// <summary>
/// Employee self-service payslips (<c>/api/me/payslips</c>): only the signed-in caller's own payslips, and only those of
/// runs that are Approved or Paid (never a Draft or Pending Approval run, whose figures can still change). The caller needs
/// no payroll permission; a caller with no linked employee gets an empty page and a 404 on any id. The shape is the usual
/// <see cref="PayslipDto"/> (masked bank account only). Opening a payslip records its first view (pay.PayslipView), so payroll
/// can see who has opened theirs; the web and the mobile app both read through <see cref="GetAsync"/>.
/// </summary>
public interface IMyPayslipsHandler
{
    Task<Result<PagedResult<PayslipDto>>> QueryAsync(int pageIndex, int pageSize, CancellationToken cancellationToken);

    Task<Result<PayslipDto>> GetAsync(int id, CancellationToken cancellationToken);

    /// <summary>The overtime details of one of the caller's own payslips of an Approved or Paid run; anything else is not found.</summary>
    Task<Result<IReadOnlyList<PayslipOvertimeDto>>> OvertimeAsync(int id, CancellationToken cancellationToken);
}

internal sealed class MyPayslipsHandler(
    IRepository<Payslip> payslips,
    IRepository<PayrollRun> runs,
    IRepository<PayslipView> views,
    IUnitOfWork unitOfWork,
    IClock clock,
    ICurrentUser user,
    PayslipOvertimeReader overtime,
    PayslipMapping mapper) : IMyPayslipsHandler
{
    public async Task<Result<PagedResult<PayslipDto>>> QueryAsync(int pageIndex, int pageSize, CancellationToken cancellationToken)
    {
        var size = Paging.ClampPageSize(pageSize);
        if (user.EmployeeId is not { } own)
        {
            return Result.Success(new PagedResult<PayslipDto>([], 0, 0, size));
        }

        var runIds = await ReleasedRunIdsAsync(cancellationToken);
        var page = await payslips.QueryAsync(
            new EntityQuery<Payslip>(
                payslip => payslip.EmployeeId == own && runIds.Contains(payslip.PayrollRunId),
                new SortCriterion<Payslip>(payslip => payslip.PayrollRunId, true),
                Math.Max(0, pageIndex),
                size),
            cancellationToken);
        return Result.Success(page.Map(mapper.ToDto));
    }

    public async Task<Result<PayslipDto>> GetAsync(int id, CancellationToken cancellationToken)
    {
        if (await FindOwnAsync(id, cancellationToken) is not { } payslip)
        {
            return Result.Failure<PayslipDto>(NotFoundError.For("Payslip", id));
        }

        await RecordFirstViewAsync(payslip.Id, cancellationToken);
        return Result.Success(mapper.ToDto(payslip));
    }

    public async Task<Result<IReadOnlyList<PayslipOvertimeDto>>> OvertimeAsync(int id, CancellationToken cancellationToken) =>
        await FindOwnAsync(id, cancellationToken) is null
            ? Result.Failure<IReadOnlyList<PayslipOvertimeDto>>(NotFoundError.For("Payslip", id))
            : Result.Success(await overtime.ReadAsync(id, cancellationToken));

    /// <summary>The caller's own payslip of a released run, or null.</summary>
    private async Task<Payslip?> FindOwnAsync(int id, CancellationToken cancellationToken)
    {
        if (user.EmployeeId is not { } own)
        {
            return null;
        }

        var runIds = await ReleasedRunIdsAsync(cancellationToken);
        return await payslips.FindAsync(
            id,
            candidate => candidate.EmployeeId == own && runIds.Contains(candidate.PayrollRunId),
            cancellationToken);
    }

    /// <summary>
    /// Keeps the first time only. Two first views at once both pass the check; the unique key turns the second into a
    /// conflict, which is ignored: the view is recorded either way, and reading the payslip must not fail because of it.
    /// </summary>
    private async Task RecordFirstViewAsync(int payslipId, CancellationToken cancellationToken)
    {
        if (await views.AnyAsync(view => view.PayslipId == payslipId, cancellationToken))
        {
            return;
        }

        views.Add(PayslipView.First(payslipId, clock.UtcNow.UtcDateTime));
        _ = await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    private async Task<int[]> ReleasedRunIdsAsync(CancellationToken cancellationToken) =>
        [.. (await runs.ListAsync(run => run.Status == PayrollRunStatus.Approved || run.Status == PayrollRunStatus.Paid, cancellationToken))
            .Select(run => run.Id)];
}
