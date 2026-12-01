using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Payroll.Payslips;

/// <summary>
/// How one overtime entry of a payslip was worked out: one row per kind of day and tier, one per night premium, or a <c>None</c>
/// row. Salary data (personal data): only who may see the payslip receives it. DEMONSTRATION figures.
/// </summary>
public sealed record PayslipOvertimeDto(
    int OvertimeRecordId,
    string PolicyName,
    DateOnly Date,
    string Kind,
    string DayType,
    int ApprovedMinutes,
    int Minutes,
    string? RateType,
    decimal? RateValue,
    decimal? HourlyRate,
    decimal Amount,
    string? Note);

/// <summary>The overtime details of a payslip inside the caller's access scope (outside it the payslip does not exist).</summary>
public interface IPayslipOvertimeHandler
{
    Task<Result<IReadOnlyList<PayslipOvertimeDto>>> HandleAsync(int payslipId, CancellationToken cancellationToken);
}

/// <summary>Reads the overtime rows of a payslip the caller was already allowed to see.</summary>
internal sealed class PayslipOvertimeReader(IReadModel read)
{
    public async Task<IReadOnlyList<PayslipOvertimeDto>> ReadAsync(int payslipId, CancellationToken cancellationToken)
    {
        var rows = await read.ToListAsync(
            from row in read.Query<PayslipOvertime>()
            where row.PayslipId == payslipId
            join policy in read.Query<OvertimePolicy>() on row.OvertimePolicyId equals policy.Id
            orderby row.SortOrder
            select new { Row = row, PolicyName = policy.Name },
            cancellationToken);
        return
        [
            .. rows.Select(item => new PayslipOvertimeDto(
                item.Row.OvertimeRecordId,
                item.PolicyName,
                item.Row.Date,
                OvertimeRowKindText.ToText(item.Row.Kind),
                OvertimeDayTypeText.ToText(item.Row.DayType),
                item.Row.ApprovedMinutes,
                item.Row.Minutes,
                item.Row.RateType is { } rateType ? OvertimeRateTypeText.ToText(rateType) : null,
                item.Row.RateValue,
                item.Row.HourlyRate,
                item.Row.Amount,
                item.Row.Note)),
        ];
    }
}

internal sealed class PayslipOvertimeHandler(
    IRepository<Payslip> payslips,
    IAccessScope<Payslip> scope,
    ICurrentUser user,
    PayslipOvertimeReader reader) : IPayslipOvertimeHandler
{
    public async Task<Result<IReadOnlyList<PayslipOvertimeDto>>> HandleAsync(int payslipId, CancellationToken cancellationToken) =>
        await payslips.FindAsync(payslipId, scope.PredicateFor(user), cancellationToken) is null
            ? Result.Failure<IReadOnlyList<PayslipOvertimeDto>>(NotFoundError.For("Payslip", payslipId))
            : Result.Success(await reader.ReadAsync(payslipId, cancellationToken));
}
