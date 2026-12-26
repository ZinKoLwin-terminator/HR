using System.Net;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>Payslips and fines: only the caller's own, only once the run is released, with the figures payroll worked out.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobilePayTests : MobileApiTest
{
    private static readonly DateOnly Day = new(Year, 1, 12);

    [IntegrationFact]
    public async Task A_payslip_appears_when_the_run_is_approved_with_the_figures_of_payroll_and_a_pdf()
    {
        var world = await SeedPayrollAsync();
        var ada = await SignInAsync(world.Employee);
        var ben = await SignInAsync(await SeedSecondEmployeeAsync(world));
        var run = await ProcessedAsync(await CreateRunAsync());
        var payslips = Succeeded(await PayslipsOfAsync(run.Id)).Items;
        var stored = payslips.Single(item => item.EmployeeId == ada.Id);

        // Processed is not released: the figures can still change.
        Assert.Empty((await GetAsync(ada, "/payslips")).Rows());
        await RefusedAsync(ada.Client, HttpMethod.Get, $"/payslips/{stored.Id}", HttpStatusCode.NotFound);
        await RefusedAsync(ada.Client, HttpMethod.Get, $"/payslips/{stored.Id}/pdf", HttpStatusCode.NotFound);

        await ActAsSecondUserAsync();
        var approved = Succeeded(await ApproveAsync(run));
        await AssertPayslipAsync(ada, stored);
        Succeeded(await MarkPaidAsync(approved));
        await AssertPayslipAsync(ada, stored);

        Assert.Single((await GetAsync(ada, $"/payslips?year={Year}")).Rows());
        Assert.Empty((await GetAsync(ada, "/payslips?year=2026")).Rows());

        // Ben has his own and cannot reach Ada's.
        var bens = Assert.Single((await GetAsync(ben, "/payslips")).Rows());
        Assert.Equal($"{payslips.Single(item => item.EmployeeId == ben.Id).Id}", bens.Text("id"));
        await RefusedAsync(ben.Client, HttpMethod.Get, $"/payslips/{stored.Id}", HttpStatusCode.NotFound);
        await RefusedAsync(ben.Client, HttpMethod.Get, $"/payslips/{stored.Id}/pdf", HttpStatusCode.NotFound);

        // Opening it twice is one first view.
        Assert.Equal(1, await CountAsync("pay.PayslipView WHERE PayslipId = @id", stored.Id));
    }

    private static async Task AssertPayslipAsync(Person person, PayslipDto stored)
    {
        var row = Assert.Single((await GetAsync(person, "/payslips")).Rows());
        Assert.Equal(($"{stored.Id}", stored.NetSalary), (row.Text("id"), row.Number("netPay")));

        var detail = await GetAsync(person, $"/payslips/{stored.Id}");
        Assert.Equal(
            (stored.BasicSalary, stored.GrossSalary, stored.TotalDeductions, stored.NetSalary),
            (detail.Number("basicSalary"), detail.Number("grossEarnings"), detail.Number("totalDeductions"), detail.Number("netPay")));
        Assert.Equal((1000m, 1150m, 80.5m, 1069.5m), (stored.BasicSalary, stored.GrossSalary, stored.TotalDeductions, stored.NetSalary));
        Assert.Equal(detail.Number("grossEarnings"), detail.GetProperty("earnings").Rows().Sum(line => line.Number("amount")));
        Assert.Equal(detail.Number("totalDeductions"), detail.GetProperty("deductions").Rows().Sum(line => line.Number("amount")));
        Assert.DoesNotContain(AccountNumber, detail.ToString(), StringComparison.Ordinal);

        using var pdf = await SendAsync(person.Client, HttpMethod.Get, $"/payslips/{stored.Id}/pdf");
        Assert.Equal((HttpStatusCode.OK, "application/pdf"), (pdf.StatusCode, pdf.Content.Headers.ContentType?.MediaType));
        var content = await pdf.Content.ReadAsByteArrayAsync();
        Assert.True(content.Length > 1000);
        Assert.Equal("%PDF-"u8.ToArray(), content[..5]);
    }

    private Task<T> FinesAsync<T>(Func<IFineHandler, Task<T>> call) => InScopeAsync(sp => call(sp.GetRequiredService<IFineHandler>()));

    private async Task<FineDto> FineAsync(int employeeId, int typeId, decimal amount, bool approve)
    {
        var fine = Succeeded(await FinesAsync(handler => handler.CreateAsync(new FineRequest(employeeId, typeId, Day, amount, "No uniform"), default)));
        if (approve)
        {
            Assert.Equal(1, Succeeded(await FinesAsync(handler => handler.ApproveAsync([fine.Id], default))).Approved);
        }

        return fine;
    }

    [IntegrationFact]
    public async Task Fines_and_their_totals_follow_the_released_payroll()
    {
        var world = await SeedPayrollAsync();
        var type = Succeeded(await CreateAsync<FineTypeCreateRequest, FineTypeDto>(
            new FineTypeCreateRequest(Code("U"), Name("Uniform"), null, false, "LD-TEST", Day, null, "Active")));
        var ada = await SignInAsync(world.Employee);
        var ben = await SignInAsync(await SeedSecondEmployeeAsync(world));
        var approved = await FineAsync(ada.Id, type.Id, 100m, approve: true);
        await FineAsync(ada.Id, type.Id, 25m, approve: false);

        async Task<(decimal, decimal, decimal)> Totals(Person person)
        {
            var totals = await GetAsync(person, "/fines/totals");
            return (totals.Number("pending"), totals.Number("toDeduct"), totals.Number("deducted"));
        }

        async Task<string?> State() => (await GetAsync(ada, "/fines")).Rows().Single(row => row.Int("id") == approved.Id).Text("state");

        Assert.Equal(2, (await GetAsync(ada, "/fines")).Rows().Length);
        Assert.Equal((25m, 100m, 0m), await Totals(ada));

        // A processed run has taken the fine, but it can still change: the employee does not see it yet.
        var run = await ProcessedAsync(await CreateRunAsync());
        Assert.Equal("Approved", await State());
        Assert.Equal((25m, 100m, 0m), await Totals(ada));

        await ActAsSecondUserAsync();
        Succeeded(await MarkPaidAsync(Succeeded(await ApproveAsync(run))));
        Assert.Equal("Deducted", await State());
        Assert.Equal((25m, 0m, 100m), await Totals(ada));

        Assert.Empty((await GetAsync(ben, "/fines")).Rows());
        Assert.Equal((0m, 0m, 0m), await Totals(ben));
    }
}
