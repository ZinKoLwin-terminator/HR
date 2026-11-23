using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>
/// When an employee first opened one of their payslips in self-service (pay.PayslipView). Kept apart from the payslip,
/// which never changes once its run is approved. Only the first view is recorded; the row goes with the payslip.
/// </summary>
public sealed class PayslipView : Entity
{
    private PayslipView()
    {
    }

    public int PayslipId { get; private set; }

    public DateTime FirstViewedAtUtc { get; private set; }

    public static PayslipView First(int payslipId, DateTime nowUtc) => new()
    {
        PayslipId = payslipId,
        FirstViewedAtUtc = nowUtc,
    };
}
