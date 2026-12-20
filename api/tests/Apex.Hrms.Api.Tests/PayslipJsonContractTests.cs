using System.Text.Json;
using Apex.Hrms.Application.Payroll.Payslips;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Apex.Hrms.Api.Tests;

/// <summary>
/// The payslip as the API writes it (the API's own JSON options): <c>paymentMethod</c> is sent, and a Cash payslip sends null bank
/// fields, which payroll.models.ts reads as "no bank". Fictional figures; no database is used.
/// </summary>
public sealed class PayslipJsonContractTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    private static PayslipDto Payslip(string method, string? bankName, string? accountMasked) => new(
        1, 2, "November 2026", 3, "EMP-0003", "Test Person", 4, "Finance", "Clerk", "Test Company", bankName, accountMasked,
        1000m, [], [], 1000m, 0m, 1000m, 30, 30, 21, 0m, 0, new DateOnly(2026, 11, 30), "PS-000001", null, null, method, 30, 30);

    private JsonElement Write(PayslipDto payslip)
    {
        var options = factory.Services.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions;
        return JsonSerializer.SerializeToElement(payslip, options);
    }

    [Fact]
    public void A_cash_payslip_is_written_with_its_payment_method_and_null_bank_fields()
    {
        var json = Write(Payslip("Cash", null, null));

        Assert.Equal("Cash", json.GetProperty("paymentMethod").GetString());
        Assert.Equal(JsonValueKind.Null, json.GetProperty("bankName").ValueKind);
        Assert.Equal(JsonValueKind.Null, json.GetProperty("accountMasked").ValueKind);
        Assert.Equal(1000m, json.GetProperty("netSalary").GetDecimal());
    }

    [Fact]
    public void A_bank_payslip_is_written_with_its_bank_and_masked_account()
    {
        var json = Write(Payslip("Bank", "Sample Bank", "•••• 7890"));

        Assert.Equal("Bank", json.GetProperty("paymentMethod").GetString());
        Assert.Equal("Sample Bank", json.GetProperty("bankName").GetString());
        Assert.Equal("•••• 7890", json.GetProperty("accountMasked").GetString());
    }
}
