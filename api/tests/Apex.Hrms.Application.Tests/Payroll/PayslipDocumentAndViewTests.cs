using System.IO.Compression;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>Payslip snapshots for the document header, payslip downloads (PDF and ZIP) and the record of first views.</summary>
public sealed class PayslipDocumentAndViewTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<(PayrollSeed Seed, PayrollRunDto Run, PayslipDto Payslip)> ProcessedAsync()
    {
        var seed = await host.SeedPayrollAsync();
        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        var payslip = ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: run.Id))).Items.Single();
        return (seed, run, payslip);
    }

    [Fact]
    public async Task Processing_copies_the_salary_structure_and_company_address_and_numbers_the_payslip()
    {
        var (seed, _, payslip) = await ProcessedAsync();

        Assert.Equal(seed.Structure.Name, payslip.SalaryStructureName);
        Assert.False(string.IsNullOrWhiteSpace(payslip.CompanyAddress));
        Assert.Equal($"PS-{payslip.Id:D6}", payslip.PayslipNumber);
    }

    [Fact]
    public async Task A_payslip_downloads_as_a_pdf_with_the_basic_salary_as_its_first_earning()
    {
        var (_, run, payslip) = await ProcessedAsync();

        var file = ResultAssert.Succeeded(await host.Get<IPayslipDocumentsHandler>().PdfAsync(payslip.Id, default));

        Assert.Equal("application/pdf", file.ContentType);
        Assert.Equal($"payslip-2026-11-{payslip.EmployeeCode}.pdf", file.FileName);
        var model = Assert.Single(host.PayslipRenderer.Rendered);
        Assert.Equal("Basic salary", model.Earnings[0].Label);
        Assert.Equal(payslip.GrossSalary, model.Earnings.Sum(line => line.Amount));
        Assert.Equal(run.PeriodName, model.PeriodLabel);
        Assert.Equal(payslip.AccountMasked, model.AccountMasked);
        ResultAssert.Failed(await host.Get<IPayslipDocumentsHandler>().PdfAsync(9999, default), ErrorType.NotFound);
    }

    [Fact]
    public async Task A_cash_payslip_downloads_as_a_pdf_with_no_bank_details()
    {
        var seed = await host.SeedPayrollAsync();
        var cashier = await host.CreatePayrollEmployeeAsync(seed.Org, "cash.test@example.test", withBank: false);
        ResultAssert.Succeeded(await host.CreateAssignment(PayrollFixtures.NewAssignment(cashier.Id, seed.Structure.Id)));
        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        var payslip = ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: run.Id, EmployeeId: cashier.Id))).Items.Single();

        ResultAssert.Succeeded(await host.Get<IPayslipDocumentsHandler>().PdfAsync(payslip.Id, default));

        var model = Assert.Single(host.PayslipRenderer.Rendered);
        Assert.Equal("Cash", model.PaymentMethod);
        Assert.True(model.IsCash);
        Assert.Null(model.BankName);
        Assert.Null(model.AccountMasked);
        Assert.Equal(payslip.NetSalary, model.NetPay);
    }

    [Fact]
    public async Task The_bank_transfer_file_has_the_full_account_number_and_leaves_out_cash_payslips()
    {
        var (seed, first, _) = await ProcessedAsync();
        var cashier = await host.CreatePayrollEmployeeAsync(seed.Org, "cash.bank.test@example.test", withBank: false);
        ResultAssert.Succeeded(await host.CreateAssignment(PayrollFixtures.NewAssignment(cashier.Id, seed.Structure.Id)));
        var run = await host.ProcessedAsync(ResultAssert.Succeeded(await host.ReturnToDraft(first)));

        var file = ResultAssert.Succeeded(await host.Get<IPayslipDocumentsHandler>().BankTransferAsync(run.Id, default));

        Assert.Equal("text/csv", file.ContentType);
        Assert.Equal("bank-transfer-2026-11.csv", file.FileName);
        var text = System.Text.Encoding.UTF8.GetString(file.Content);
        Assert.Contains("\"1234567890\"", text, StringComparison.Ordinal); // the whole number, not ****7890
        Assert.DoesNotContain("****", text, StringComparison.Ordinal);
        Assert.DoesNotContain(cashier.EmployeeCode, text, StringComparison.Ordinal);
        Assert.Equal(2, text.Split("\r\n", StringSplitOptions.RemoveEmptyEntries).Length); // header + the one bank payslip
        ResultAssert.Failed(await host.Get<IPayslipDocumentsHandler>().BankTransferAsync(9999, default), ErrorType.NotFound);
    }

    [Fact]
    public async Task The_bank_transfer_file_needs_the_bank_permission()
    {
        var (_, run, _) = await ProcessedAsync();
        host.Permissions.Only("payroll:View");

        ResultAssert.Failed(await host.Get<IPayslipDocumentsHandler>().BankTransferAsync(run.Id, default), ErrorType.Forbidden);
    }

    [Fact]
    public async Task A_run_downloads_as_a_zip_of_all_or_the_chosen_payslips()
    {
        var (seed, first, _) = await ProcessedAsync();
        var colleague = await host.CreatePayrollEmployeeAsync(seed.Org, "bea.test@example.test", accountNumber: "9999990000");
        ResultAssert.Succeeded(await host.CreateAssignment(PayrollFixtures.NewAssignment(colleague.Id, seed.Structure.Id)));
        var run = await host.ProcessedAsync(ResultAssert.Succeeded(await host.ReturnToDraft(first)));
        var payslips = ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: run.Id))).Items;
        Assert.Equal(2, payslips.Count);

        var all = ResultAssert.Succeeded(await host.Get<IPayslipDocumentsHandler>().ZipAsync(run.Id, null, default));
        Assert.Equal("application/zip", all.ContentType);
        Assert.Equal("payslips-2026-11.zip", all.FileName);
        Assert.Equal(2, EntriesOf(all).Count);

        var chosen = ResultAssert.Succeeded(await host.Get<IPayslipDocumentsHandler>().ZipAsync(run.Id, [payslips[1].Id], default));
        Assert.Equal([$"payslip-2026-11-{payslips[1].EmployeeCode}.pdf"], EntriesOf(chosen));

        ResultAssert.Failed(await host.Get<IPayslipDocumentsHandler>().ZipAsync(9999, null, default), ErrorType.NotFound);
        ResultAssert.Failed(await host.Get<IPayslipDocumentsHandler>().ZipAsync(run.Id, [123456], default), ErrorType.NotFound);
        ResultAssert.Failed(
            await host.Get<IPayslipDocumentsHandler>().ZipAsync(run.Id, [.. Enumerable.Range(1, PayslipDocuments.MaxPerArchive + 1)], default),
            ErrorType.Validation);
    }

    [Fact]
    public async Task Opening_my_payslip_records_the_first_view_once_and_payroll_sees_it()
    {
        var (seed, run, payslip) = await ProcessedAsync();
        host.User.UserId = 2;
        var approved = ResultAssert.Succeeded(await host.Approve(run));
        Assert.Empty(ResultAssert.Succeeded(await host.Get<IPayslipViewsHandler>().ForRunAsync(approved.Id, default)));

        host.User.EmployeeId = seed.Employee.Id;
        ResultAssert.Succeeded(await host.Get<IMyPayslipsHandler>().GetAsync(payslip.Id, default));
        var first = Assert.Single(ResultAssert.Succeeded(await host.Get<IPayslipViewsHandler>().ForRunAsync(approved.Id, default)));
        Assert.Equal(payslip.Id, first.PayslipId);

        host.Clock.TimeNow = host.Clock.TimeNow.AddHours(3);
        ResultAssert.Succeeded(await host.Get<IMyPayslipsHandler>().GetAsync(payslip.Id, default));
        var again = Assert.Single(ResultAssert.Succeeded(await host.Get<IPayslipViewsHandler>().ForRunAsync(approved.Id, default)));
        Assert.Equal(first.FirstViewedAtUtc, again.FirstViewedAtUtc);

        // Listing my payslips is not opening one; another run has no views.
        Assert.Single(((InMemoryRepository<PayslipView>)host.Get<IRepository<PayslipView>>()).Items);
        Assert.Empty(ResultAssert.Succeeded(await host.Get<IPayslipViewsHandler>().ForRunAsync(approved.Id + 1, default)));
    }

    private static List<string> EntriesOf(PayslipFile file)
    {
        using var archive = new ZipArchive(new MemoryStream(file.Content), ZipArchiveMode.Read);
        return [.. archive.Entries.Select(entry => entry.FullName)];
    }
}
