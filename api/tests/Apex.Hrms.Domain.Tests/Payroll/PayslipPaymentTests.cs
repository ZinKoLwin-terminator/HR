using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>
/// How a payslip is paid: Cash for a Cash employee; for a Bank employee, Bank when the account number can be masked, Cash with a warning
/// otherwise. Fictional figures and accounts.
/// </summary>
public sealed class PayslipPaymentTests
{
    private static readonly DateOnly Today = new(2026, 12, 6);

    private static Payslip Create(PayslipPayment payment)
    {
        var run = PayrollRun.Create(new PayrollRunDetails(2026, 11, null), Today).Value;
        var pay = PayCalculator.Calculate(new PayInput(1000m, [], run.StartDate, run.EndDate, new DateOnly(2020, 1, 1), null, 21, 0m, []))!;
        var snapshot = new PayslipSnapshot(7, "EMP-0007", "Test Person", 1, "Finance", "Clerk", "Test Company", payment.BankName, payment.AccountMasked);
        return Payslip.Create(run, snapshot, pay, 21, new PayrollAdjustments(0m), OvertimeResult.Empty, Today, DateTime.UtcNow, null);
    }

    [Fact]
    public void A_bank_employee_with_an_account_that_can_be_masked_is_paid_by_bank()
    {
        var payment = PayslipPayment.Of("EMP-0007", PaymentMethod.Bank, "Sample Bank", "1234567890");

        Assert.Equal(new PayslipPayment(PaymentMethod.Bank, "Sample Bank", "•••• 7890"), payment);

        var payslip = Create(payment);
        Assert.Equal(PaymentMethod.Bank, payslip.PaymentMethod);
        Assert.Equal("Sample Bank", payslip.BankName);
        Assert.Equal("•••• 7890", payslip.AccountMasked);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("", "1234567890")]
    [InlineData("  ", null)]
    public void A_bank_employee_without_a_bank_account_is_paid_in_cash_with_a_warning(string? bankName, string? accountNumber)
    {
        var payment = PayslipPayment.Of("EMP-0007", PaymentMethod.Bank, bankName, accountNumber);

        Assert.Equal(PaymentMethod.Cash, payment.Method);
        Assert.Null(payment.BankName);
        Assert.Null(payment.AccountMasked);
        Assert.Equal("EMP-0007: the payment method is Bank but there is no bank account; the payslip is marked Cash.", payment.Warning);
    }

    [Theory]
    [InlineData("Sample Bank", "1234567890")]
    [InlineData("Sample Bank", "12")]
    [InlineData(null, null)]
    public void A_cash_employee_is_paid_in_cash_without_a_warning_even_with_an_account(string? bankName, string? accountNumber)
    {
        var payment = PayslipPayment.Of("EMP-0007", PaymentMethod.Cash, bankName, accountNumber);

        Assert.Equal(PayslipPayment.Cash, payment);
        Assert.Null(payment.Warning);

        var payslip = Create(payment);
        Assert.Equal(PaymentMethod.Cash, payslip.PaymentMethod);
        Assert.Null(payslip.BankName);
        Assert.Null(payslip.AccountMasked);
    }

    [Theory]
    [InlineData("12")]
    [InlineData("12ab")]
    [InlineData(null)]
    public void An_account_number_that_cannot_be_masked_is_paid_in_cash_with_a_warning(string? accountNumber)
    {
        var payment = PayslipPayment.Of("EMP-0007", PaymentMethod.Bank, "Sample Bank", accountNumber);

        Assert.Equal(PaymentMethod.Cash, payment.Method);
        Assert.Null(payment.BankName);
        Assert.Null(payment.AccountMasked);
        Assert.Equal("EMP-0007: the bank account number is not usable; the payslip is marked Cash.", payment.Warning);
    }

    [Fact]
    public void A_cash_payslip_has_no_bank_fields_and_the_same_pay()
    {
        var cash = Create(PayslipPayment.Cash);
        var bank = Create(PayslipPayment.Of("EMP-0007", PaymentMethod.Bank, "Sample Bank", "1234567890"));

        Assert.Equal(PaymentMethod.Cash, cash.PaymentMethod);
        Assert.Null(cash.BankName);
        Assert.Null(cash.AccountMasked);
        Assert.Equal(bank.NetSalary, cash.NetSalary);
        Assert.Equal(bank.GrossSalary, cash.GrossSalary);
    }

    [Fact]
    public void A_snapshot_with_only_one_bank_field_is_paid_in_cash_and_keeps_neither()
    {
        var payslip = Create(new PayslipPayment(PaymentMethod.Bank, "Sample Bank", null));

        Assert.Equal(PaymentMethod.Cash, payslip.PaymentMethod);
        Assert.Null(payslip.BankName);
    }

    [Theory]
    [InlineData(PaymentMethod.Bank, "Bank")]
    [InlineData(PaymentMethod.Cash, "Cash")]
    public void The_payment_method_is_stored_as_text(PaymentMethod method, string text)
    {
        Assert.Equal(text, PaymentMethodText.ToText(method));
        Assert.Equal(method, PaymentMethodText.Parse(text));
    }
}
