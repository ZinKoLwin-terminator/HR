using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

// The caller's own fines by the rules of the web self-service (IMyFinesHandler): no rejected ones, and a payroll period counts only
// once it is released. The shared handler takes the employee from the caller, never from the request.

internal sealed class GetMyFinesHandler(MobileSelf self, IMyFinesHandler fines) : IUseCase<GetMyFinesQuery, MobilePage<MyFineDto>>
{
    public async Task<Result<MobilePage<MyFineDto>>> HandleAsync(GetMyFinesQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobilePage<MyFineDto>>(own.Error);
        }

        var page = await fines.QueryAsync(request.Page.PageNumber - 1, request.Page.PageSize, cancellationToken);
        return page.IsFailure
            ? Result.Failure<MobilePage<MyFineDto>>(page.Error)
            : Result.Success(MobilePage.Of(page.Value.Items, page.Value.PageIndex + 1, request.Page.PageSize, page.Value.Total));
    }
}

internal sealed class GetMyFineTotalsHandler(MobileSelf self, IMyFinesHandler fines, MobilePayslipReader payslips)
    : IUseCase<GetMyFineTotalsQuery, MobileFineTotalsDto>
{
    public async Task<Result<MobileFineTotalsDto>> HandleAsync(GetMyFineTotalsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileFineTotalsDto>(own.Error);
        }

        var totals = await fines.TotalsAsync(cancellationToken);
        return totals.IsFailure
            ? Result.Failure<MobileFineTotalsDto>(totals.Error)
            : Result.Success(new MobileFineTotalsDto(
                totals.Value.Pending,
                totals.Value.ToDeduct,
                totals.Value.Deducted,
                await payslips.CurrencyAsync(cancellationToken)));
    }
}
