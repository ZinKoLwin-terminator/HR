using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Settings;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>
/// The caller's own payslips of released runs (Approved or Paid), never of a run whose figures can still change: the same rule as
/// the web self-service (<see cref="IMyPayslipsHandler"/>). Anyone else's payslip is "not found".
/// </summary>
internal sealed class MobilePayslipReader(IReadModel read, IMyPayslipsHandler payslips)
{
    public const string DefaultCurrency = "MMK";

    public async Task<MobilePage<MobilePayslipSummaryDto>> PageAsync(int employeeId, MobilePageRequest page, int? year, CancellationToken cancellationToken)
    {
        var rows = Released(employeeId);
        if (year is { } wanted)
        {
            rows = rows.Where(row => row.Year == wanted);
        }

        var total = await read.CountAsync(rows, cancellationToken);
        var items = await read.ToListAsync(
            rows.OrderByDescending(row => row.Year).ThenByDescending(row => row.Month).ThenByDescending(row => row.Id).Skip(page.Skip).Take(page.PageSize),
            cancellationToken);
        var currency = await CurrencyAsync(cancellationToken);
        return MobilePage.Of(
            [.. items.Select(row => new MobilePayslipSummaryDto(MobileIds.Text(row.Id), row.Year, row.Month, row.PeriodName, row.PayDate, row.NetSalary, currency, true))],
            page.PageNumber,
            page.PageSize,
            total);
    }

    /// <summary>The payslip with its lines and its run, or null when it is not one of the caller's released payslips.</summary>
    public async Task<(PayslipDto Payslip, PayslipRow Run, string Currency)?> DetailAsync(int employeeId, string? id, CancellationToken cancellationToken)
    {
        if (!MobileIds.TryParse(id, out var payslipId)
            || await read.FirstOrDefaultAsync(Released(employeeId).Where(row => row.Id == payslipId), cancellationToken) is not { } run)
        {
            return null;
        }

        var payslip = await payslips.GetAsync(payslipId, cancellationToken);
        return payslip.IsFailure ? null : (payslip.Value, run, await CurrencyAsync(cancellationToken));
    }

    private IQueryable<PayslipRow> Released(int employeeId) =>
        from payslip in read.Query<Payslip>()
        where payslip.EmployeeId == employeeId
        join run in read.Query<PayrollRun>() on payslip.PayrollRunId equals run.Id
        where run.Status == PayrollRunStatus.Approved || run.Status == PayrollRunStatus.Paid
        select new PayslipRow
        {
            Id = payslip.Id,
            Year = run.Year,
            Month = run.Month,
            PeriodName = run.PeriodName,
            PayDate = run.PayDate,
            NetSalary = payslip.NetSalary,
        };

    public async Task<string> CurrencyAsync(CancellationToken cancellationToken) =>
        await read.FirstOrDefaultAsync(
            read.Query<GeneralSettings>().OrderBy(settings => settings.Id).Select(settings => settings.CurrencyCode),
            cancellationToken) is { Length: > 0 } code
            ? code
            : DefaultCurrency;
}

/// <summary>A released payslip with the period of its run.</summary>
internal sealed class PayslipRow
{
    public int Id { get; init; }

    public int Year { get; init; }

    public int Month { get; init; }

    public string PeriodName { get; init; } = string.Empty;

    public DateOnly PayDate { get; init; }

    public decimal NetSalary { get; init; }
}

internal static class PayslipShapes
{
    public const string BasicCode = "BASIC";

    public static IReadOnlyList<MobilePayslipLineDto> Lines(IReadOnlyList<PayLineDto> lines) =>
        [.. lines.Select(line => new MobilePayslipLineDto(line.Code, line.Name, line.Amount, line.Basis ?? string.Empty))];

    /// <summary>
    /// The earnings with the basic salary as their first line (the HRMS keeps it apart), so the lines add up to the gross. A part
    /// month says the days paid as the basic was prorated ("Prorated, 4 of 30 days" on a 30-day fixed month), as the HRMS payslip does; a salary changed in
    /// the month says the days of each salary.
    /// </summary>
    public static IReadOnlyList<MobilePayslipLineDto> Earnings(PayslipDto payslip) =>
        payslip.Earnings.Any(line => string.Equals(line.Code, BasicCode, StringComparison.OrdinalIgnoreCase)) || payslip.BasicSalary == 0
            ? Lines(payslip.Earnings)
            : [
                new MobilePayslipLineDto(
                    BasicCode,
                    "Basic salary",
                    payslip.BasicSalary,
                    payslip.BasicNote is { } note ? note : payslip.PaidDays < payslip.PaidDaysOf ? $"Prorated, {payslip.PaidDays} of {payslip.PaidDaysOf} days" : "Monthly"),
                .. Lines(payslip.Earnings),
            ];

    public static MobilePayslipDetailDto Detail(PayslipDto payslip, PayslipRow run, string currency) => new(
        MobileIds.Text(payslip.Id),
        run.Year,
        run.Month,
        run.PeriodName,
        run.PayDate,
        currency,
        payslip.PaidDays,
        payslip.UnpaidLeaveDays,
        payslip.BasicSalary,
        payslip.GrossSalary,
        payslip.TotalDeductions,
        payslip.NetSalary,
        Earnings(payslip),
        Lines(payslip.Deductions),
        true,
        payslip.PaidDaysOf,
        payslip.OvertimeMinutes,
        IsCash(payslip) ? "Cash" : "Bank",
        IsCash(payslip) ? null : payslip.BankName,
        IsCash(payslip) ? null : payslip.AccountMasked,
        payslip.PositionTitle,
        payslip.DepartmentName,
        payslip.PayslipNumber,
        payslip.CompanyName,
        payslip.SalaryStructureName);

    /// <summary>Cash, or no usable bank account: the same rule as the web payslip and the PDF.</summary>
    private static bool IsCash(PayslipDto payslip) =>
        string.Equals(payslip.PaymentMethod, "Cash", StringComparison.OrdinalIgnoreCase)
        || string.IsNullOrWhiteSpace(payslip.BankName)
        || string.IsNullOrWhiteSpace(payslip.AccountMasked);
}

internal sealed class GetPayslipsHandler(MobileSelf self, MobilePayslipReader reader) : IUseCase<GetPayslipsQuery, MobilePage<MobilePayslipSummaryDto>>
{
    public async Task<Result<MobilePage<MobilePayslipSummaryDto>>> HandleAsync(GetPayslipsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        return own.IsFailure
            ? Result.Failure<MobilePage<MobilePayslipSummaryDto>>(own.Error)
            : Result.Success(await reader.PageAsync(own.Value, request.Page, request.Year, cancellationToken));
    }
}

internal sealed class GetPayslipHandler(MobileSelf self, MobilePayslipReader reader) : IUseCase<GetPayslipQuery, MobilePayslipDetailDto>
{
    public async Task<Result<MobilePayslipDetailDto>> HandleAsync(GetPayslipQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobilePayslipDetailDto>(own.Error);
        }

        return await reader.DetailAsync(own.Value, request.Id, cancellationToken) is { } found
            ? Result.Success(PayslipShapes.Detail(found.Payslip, found.Run, found.Currency))
            : Result.Failure<MobilePayslipDetailDto>(MobileIds.NotFound("payslip"));
    }
}

/// <summary>The payslip as a PDF, rendered on request and never stored.</summary>
internal sealed class GetPayslipPdfHandler(MobileSelf self, MobilePayslipReader reader, IPayslipDocumentRenderer renderer) : IUseCase<GetPayslipPdfQuery, PayslipDocument>
{
    public async Task<Result<PayslipDocument>> HandleAsync(GetPayslipPdfQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<PayslipDocument>(own.Error);
        }

        if (await reader.DetailAsync(own.Value, request.Id, cancellationToken) is not { } found)
        {
            return Result.Failure<PayslipDocument>(MobileIds.NotFound("payslip"));
        }

        var (payslip, run, currency) = found;
        var content = renderer.RenderPdf(PayslipDocuments.Model(
            payslip,
            run.PeriodName,
            run.PayDate,
            currency,
            "Demonstration figures, not a statutory payslip. Generated by the Apex HRMS employee app."));
        return Result.Success(new PayslipDocument($"payslip-{run.Year:D4}-{run.Month:D2}.pdf", content));
    }
}
