using System.Globalization;
using System.IO.Compression;
using System.Text;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Settings;

namespace Apex.Hrms.Application.Payroll.Payslips;

/// <summary>One earning or deduction as printed: label, how it was worked out (may be empty) and amount.</summary>
public sealed record PayslipDocumentLine(string Label, string Basis, decimal Amount);

/// <summary>
/// What a payslip document shows. DEMONSTRATION figures, not statutory calculations; the bank account is masked. A Cash payslip
/// (<see cref="PaymentMethod"/> "Cash") has no bank name and no account: the document shows "Payment: Cash" instead.
/// </summary>
public sealed record PayslipDocumentModel(
    string CompanyName,
    string? CompanyAddress,
    string PayslipNumber,
    string EmployeeCode,
    string EmployeeName,
    string DepartmentName,
    string PositionTitle,
    string? SalaryStructureName,
    string PeriodLabel,
    DateOnly PayDate,
    string CurrencyCode,
    string? BankName,
    string? AccountMasked,
    int PaidDays,
    int PaidDaysOf,
    decimal UnpaidLeaveDays,
    IReadOnlyList<PayslipDocumentLine> Earnings,
    IReadOnlyList<PayslipDocumentLine> Deductions,
    decimal GrossEarnings,
    decimal TotalDeductions,
    decimal NetPay,
    string Footer,
    string PaymentMethod = "Bank")
{
    /// <summary>True for a Cash payslip, or one with no bank details to show.</summary>
    public bool IsCash =>
        string.Equals(PaymentMethod, "Cash", StringComparison.OrdinalIgnoreCase)
        || string.IsNullOrWhiteSpace(BankName)
        || string.IsNullOrWhiteSpace(AccountMasked);
}

/// <summary>Renders a payslip as a PDF. Implemented by the infrastructure; shared by the HRMS API and the mobile API.</summary>
public interface IPayslipDocumentRenderer
{
    byte[] RenderPdf(PayslipDocumentModel payslip);
}

/// <summary>A generated download: a payslip PDF or a ZIP of several. Rendered on request and never stored.</summary>
public sealed record PayslipFile(string FileName, string ContentType, byte[] Content);

public static class PayslipDocuments
{
    public const string BasicCode = PayrollRules.BasicCode;
    public const string DefaultCurrency = "MMK";

    /// <summary>Most payslips one ZIP may hold (a run larger than this is downloaded in parts by selecting payslips).</summary>
    public const int MaxPerArchive = 1000;

    /// <summary>
    /// The document of a payslip. The basic salary is the first earning (the HRMS keeps it apart), so the lines add up to the gross.
    /// A part month says the days paid as the basic was prorated: "Prorated, 4 of 30 days" on a 30-day fixed month, not the calendar
    /// days employed. A salary changed in the month says the days of each salary.
    /// </summary>
    public static PayslipDocumentModel Model(PayslipDto payslip, string periodLabel, DateOnly payDate, string currency, string footer)
    {
        IReadOnlyList<PayslipDocumentLine> Lines(IReadOnlyList<PayLineDto> lines) =>
            [.. lines.Select(line => new PayslipDocumentLine(line.Name, line.Basis, line.Amount))];

        var earnings = payslip.Earnings.Any(line => string.Equals(line.Code, BasicCode, StringComparison.OrdinalIgnoreCase)) || payslip.BasicSalary == 0
            ? Lines(payslip.Earnings)
            : [
                new PayslipDocumentLine(
                    "Basic salary",
                    payslip.BasicNote is { } note ? note : payslip.PaidDays < payslip.PaidDaysOf ? $"Prorated, {payslip.PaidDays} of {payslip.PaidDaysOf} days" : "Monthly",
                    payslip.BasicSalary),
                .. Lines(payslip.Earnings),
            ];
        return new PayslipDocumentModel(
            payslip.CompanyName,
            payslip.CompanyAddress,
            payslip.PayslipNumber,
            payslip.EmployeeCode,
            payslip.EmployeeName,
            payslip.DepartmentName,
            payslip.PositionTitle,
            payslip.SalaryStructureName,
            periodLabel,
            payDate,
            currency,
            payslip.BankName,
            payslip.AccountMasked,
            payslip.PaidDays,
            payslip.PaidDaysOf,
            payslip.UnpaidLeaveDays,
            earnings,
            Lines(payslip.Deductions),
            payslip.GrossSalary,
            payslip.TotalDeductions,
            payslip.NetSalary,
            footer,
            payslip.PaymentMethod);
    }

    /// <summary>"payslip-2026-11-EMP001.pdf": only the period and the code, which are safe in a file name.</summary>
    public static string FileName(int year, int month, string employeeCode) =>
        $"payslip-{year:D4}-{month:D2}-{Safe(employeeCode)}.pdf";

    private static string Safe(string text) =>
        new([.. text.Select(character => char.IsAsciiLetterOrDigit(character) || character == '-' ? character : '_')]);
}

/// <summary>Payslip downloads for payroll users: one PDF, or a ZIP of a run's payslips (all, or the ones chosen).</summary>
public interface IPayslipDocumentsHandler
{
    Task<Result<PayslipFile>> PdfAsync(int id, CancellationToken cancellationToken);

    Task<Result<PayslipFile>> ZipAsync(int runId, IReadOnlyCollection<int>? payslipIds, CancellationToken cancellationToken);

    /// <summary>
    /// The bank transfer file of a run: one CSV row per Bank payslip, with the employee's FULL account number (read from the employee's bank
    /// account, not from the payslip, which keeps the last four digits only). Needs employees:ViewBank as well as the payroll permission the
    /// caller reached it with; without it the call fails as forbidden. Generated on request, never stored.
    /// </summary>
    Task<Result<PayslipFile>> BankTransferAsync(int runId, CancellationToken cancellationToken);
}

/// <summary>
/// Reads payslips inside the caller's access scope (outside it a payslip does not exist), like the payslip list. Payslips of
/// every status can be downloaded, as they can be printed; the document says the figures are a demonstration.
/// </summary>
internal sealed class PayslipDocumentsHandler(
    IRepository<Payslip> payslips,
    IRepository<PayrollRun> runs,
    IAccessScope<Payslip> scope,
    ICurrentUser user,
    IReadModel read,
    PayslipMapping mapper,
    IPayslipDocumentRenderer renderer,
    ICallerPermissions permissions) : IPayslipDocumentsHandler
{
    private const string Footer = "Demonstration figures, not a statutory payslip. Generated by Apex HRMS payroll.";

    public async Task<Result<PayslipFile>> PdfAsync(int id, CancellationToken cancellationToken)
    {
        var payslip = await payslips.FindAsync(id, scope.PredicateFor(user), cancellationToken);
        if (payslip is null || await runs.FindAsync(payslip.PayrollRunId, cancellationToken) is not { } run)
        {
            return Result.Failure<PayslipFile>(NotFoundError.For("Payslip", id));
        }

        var currency = await CurrencyAsync(cancellationToken);
        return Result.Success(new PayslipFile(
            PayslipDocuments.FileName(run.Year, run.Month, payslip.EmployeeCode),
            "application/pdf",
            Render(payslip, run, currency)));
    }

    public async Task<Result<PayslipFile>> ZipAsync(int runId, IReadOnlyCollection<int>? payslipIds, CancellationToken cancellationToken)
    {
        if (payslipIds is { Count: > PayslipDocuments.MaxPerArchive })
        {
            return Result.Failure<PayslipFile>(AppError.Validation(
                $"Choose at most {PayslipDocuments.MaxPerArchive} payslips.", "ids", "Choose fewer payslips."));
        }

        if (await runs.FindAsync(runId, cancellationToken) is not { } run)
        {
            return Result.Failure<PayslipFile>(NotFoundError.For("Payroll run", runId));
        }

        var wanted = payslipIds is { Count: > 0 } ? payslipIds.ToArray() : null;
        var filter = Predicates.And(
            scope.PredicateFor(user),
            wanted is null
                ? payslip => payslip.PayrollRunId == runId
                : payslip => payslip.PayrollRunId == runId && wanted.Contains(payslip.Id));
        var found = await payslips.ListAsync(filter, cancellationToken);
        if (found.Count == 0)
        {
            return Result.Failure<PayslipFile>(NotFoundError.For("Payslip", runId));
        }

        if (wanted is null && found.Count > PayslipDocuments.MaxPerArchive)
        {
            return Result.Failure<PayslipFile>(AppError.Validation(
                $"This period has more than {PayslipDocuments.MaxPerArchive} payslips. Select the ones to download.", "ids", "Select payslips."));
        }

        var currency = await CurrencyAsync(cancellationToken);
        using var output = new MemoryStream();
        using (var archive = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var payslip in found.OrderBy(payslip => payslip.EmployeeCode, StringComparer.Ordinal))
            {
                var entry = archive.CreateEntry(PayslipDocuments.FileName(run.Year, run.Month, payslip.EmployeeCode), CompressionLevel.Optimal);
                await using var stream = await entry.OpenAsync(cancellationToken);
                await stream.WriteAsync(Render(payslip, run, currency), cancellationToken);
            }
        }

        return Result.Success(new PayslipFile($"payslips-{run.Year:D4}-{run.Month:D2}.zip", "application/zip", output.ToArray()));
    }

    public async Task<Result<PayslipFile>> BankTransferAsync(int runId, CancellationToken cancellationToken)
    {
        if (!permissions.Has(EmployeePermissions.ModuleKey, EmployeePermissions.ViewBank))
        {
            return Result.Failure<PayslipFile>(AppError.Forbidden("You need permission to view bank accounts to download the bank transfer file."));
        }

        if (await runs.FindAsync(runId, cancellationToken) is not { } run)
        {
            return Result.Failure<PayslipFile>(NotFoundError.For("Payroll run", runId));
        }

        var bank = (await payslips.ListAsync(Predicates.And(scope.PredicateFor(user), payslip => payslip.PayrollRunId == runId), cancellationToken))
            .Where(payslip => payslip.PaymentMethod == PaymentMethod.Bank)
            .OrderBy(payslip => payslip.EmployeeCode, StringComparer.Ordinal)
            .ToList();
        var ids = bank.Select(payslip => payslip.EmployeeId).Distinct().ToList();
        var accounts = await read.ToListAsync(
            read.Query<Employee>()
                .Where(employee => ids.Contains(employee.Id) && employee.BankAccount != null)
                .Select(employee => new { employee.Id, employee.BankAccount!.BankName, employee.BankAccount.AccountNumber }),
            cancellationToken);
        var byEmployee = accounts.ToDictionary(account => account.Id);

        List<string[]> rows = [["Employee code", "Employee", "Bank", "Account number", "Net pay", "Pay date"]];
        foreach (var payslip in bank)
        {
            if (!byEmployee.TryGetValue(payslip.EmployeeId, out var account))
            {
                continue; // no account on file any more: there is nowhere to pay into
            }

            rows.Add([
                payslip.EmployeeCode,
                payslip.EmployeeName,
                account.BankName,
                account.AccountNumber,
                payslip.NetSalary.ToString("0.00", CultureInfo.InvariantCulture),
                run.PayDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ]);
        }

        var csv = "\uFEFF" + string.Join("\r\n", rows.Select(row => string.Join(',', row.Select(Quote)))) + "\r\n";
        return Result.Success(new PayslipFile(
            $"bank-transfer-{run.Year:D4}-{run.Month:D2}.csv",
            "text/csv",
            new UTF8Encoding(false).GetBytes(csv)));
    }

    /// <summary>A CSV field in quotes; a leading = + - @ is defused so a spreadsheet does not run it as a formula.</summary>
    private static string Quote(string value)
    {
        var text = value.Length > 0 && "=+-@\t\r".Contains(value[0], StringComparison.Ordinal) && !decimal.TryParse(value, NumberStyles.Any, CultureInfo.InvariantCulture, out _)
            ? "'" + value
            : value;
        return "\"" + text.Replace("\"", "\"\"", StringComparison.Ordinal) + "\"";
    }

    private byte[] Render(Payslip payslip, PayrollRun run, string currency) =>
        renderer.RenderPdf(PayslipDocuments.Model(mapper.ToDto(payslip), run.PeriodName, run.PayDate, currency, Footer));

    private async Task<string> CurrencyAsync(CancellationToken cancellationToken) =>
        await read.FirstOrDefaultAsync(
            read.Query<GeneralSettings>().OrderBy(settings => settings.Id).Select(settings => settings.CurrencyCode),
            cancellationToken) is { Length: > 0 } code
            ? code
            : PayslipDocuments.DefaultCurrency;
}
