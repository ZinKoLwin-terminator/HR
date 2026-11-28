using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Payslips;

/// <summary>When the employee first opened a payslip in self-service (web "My payslips" or the mobile app).</summary>
public sealed record PayslipViewDto(int PayslipId, DateTime FirstViewedAtUtc);

/// <summary>Which payslips of a run their employees have opened. Only payslips inside the caller's access scope are listed.</summary>
public interface IPayslipViewsHandler
{
    Task<Result<IReadOnlyList<PayslipViewDto>>> ForRunAsync(int runId, CancellationToken cancellationToken);
}

internal sealed class PayslipViewsHandler(IReadModel read, IAccessScope<Payslip> scope, ICurrentUser user) : IPayslipViewsHandler
{
    public async Task<Result<IReadOnlyList<PayslipViewDto>>> ForRunAsync(int runId, CancellationToken cancellationToken)
    {
        var visible = read.Query<Payslip>().Where(scope.PredicateFor(user)).Where(payslip => payslip.PayrollRunId == runId);
        var rows = await read.ToListAsync(
            from view in read.Query<PayslipView>()
            join payslip in visible on view.PayslipId equals payslip.Id
            orderby view.PayslipId
            select new PayslipViewDto(view.PayslipId, view.FirstViewedAtUtc),
            cancellationToken);
        return Result.Success<IReadOnlyList<PayslipViewDto>>(rows);
    }
}
