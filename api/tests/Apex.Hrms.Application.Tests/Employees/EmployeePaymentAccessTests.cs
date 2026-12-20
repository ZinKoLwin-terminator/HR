using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Employees;

/// <summary>
/// Who may redirect an employee's pay, through the real handlers: a different payment method needs employees:EditBank and is never
/// allowed on one's own record; nobody changes their own bank account; both are audited by employee code only; the masked account
/// number of the employee response is shown only to employees:ViewBank holders. All data is fictional.
/// </summary>
public sealed class EmployeePaymentAccessTests : IDisposable
{
    // An HR officer who sees every employee (employees:Edit) but holds no bank permission.
    private static readonly string[] OfficerWithoutBank = ["employees:View", "employees:Create", "employees:Edit", "employees:ViewSensitive", "employees:EditSensitive"];

    private readonly TestHost host = new();
    private OrgSeed? org;

    public void Dispose() => host.Dispose();

    private async Task<EmployeeDto> EmployeeAsync(string email, string? paymentMethod = null) =>
        await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org ??= await host.SeedOrgAsync(), email: email) with { PaymentMethod = paymentMethod });

    private Task<Result<BankAccountDto>> PutBank(int employeeId, BankAccountUpdateRequest request) =>
        host.Get<IUpdateHandler<BankAccountUpdateRequest, BankAccountDto>>().HandleAsync(employeeId, request, default);

    private PaymentMethod StoredMethod(int employeeId) =>
        host.Repository<Employee>().Items.Single(employee => employee.Id == employeeId).PaymentMethod;

    // ---- The payment method ----

    [Fact]
    public async Task An_unchanged_or_left_out_method_is_never_refused_even_without_the_bank_permission_or_on_ones_own_record()
    {
        var employee = await EmployeeAsync("mia@example.test", "Cash");
        host.Permissions.Only(OfficerWithoutBank);

        var same = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(employee) with { FirstName = "Maya", PaymentMethod = "Cash" }));
        var leftOut = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(same) with { FirstName = "Mia" }));

        // Own record: the UI sends the current method with every save.
        host.User.EmployeeId = employee.Id;
        var own = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(leftOut) with { LastName = "Testwell", PaymentMethod = " Cash " }));

        Assert.Equal("Cash", own.PaymentMethod);
        Assert.Equal("Testwell", own.LastName);
        Assert.DoesNotContain(host.ActivityLog.Messages, message => message.StartsWith("Payment method", StringComparison.Ordinal));
    }

    private bool StoredAnyLocation(int employeeId) =>
        host.Repository<Employee>().Items.Single(employee => employee.Id == employeeId).AllowAnyLocation;

    [Fact]
    public async Task The_check_in_place_is_changed_by_another_editor_audited_and_left_alone_when_not_sent()
    {
        var employee = await EmployeeAsync("mia@example.test");
        Assert.False(employee.AllowAnyLocation);
        host.Permissions.Only(OfficerWithoutBank);

        var wide = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(employee) with { AllowAnyLocation = true }));
        var kept = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(wide) with { FirstName = "Maya" }));
        var back = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(kept) with { AllowAnyLocation = false }));

        Assert.True(wide.AllowAnyLocation);
        Assert.True(kept.AllowAnyLocation);
        Assert.False(back.AllowAnyLocation);
        Assert.Contains(host.ActivityLog.Messages, message => message.Contains("may now check in from any place", StringComparison.Ordinal));
        Assert.Contains(host.ActivityLog.Messages, message => message.Contains("must check in at the branch again", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Nobody_changes_their_own_check_in_place_but_may_save_it_unchanged()
    {
        var employee = await EmployeeAsync("mia@example.test");
        host.Permissions.Only(OfficerWithoutBank);
        host.User.EmployeeId = employee.Id;

        var refused = await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(employee) with { AllowAnyLocation = true });
        var unchanged = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(employee) with { AllowAnyLocation = false }));

        ResultAssert.Failed(refused, ErrorType.Forbidden, "You cannot change your own check-in place.");
        Assert.False(StoredAnyLocation(employee.Id));
        Assert.False(unchanged.AllowAnyLocation);
    }

    [Fact]
    public async Task A_new_employee_may_start_with_any_place()
    {
        var created = await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org ??= await host.SeedOrgAsync(), "EMP070", "field@example.test") with { AllowAnyLocation = true });

        Assert.True(created.AllowAnyLocation);
        Assert.True(StoredAnyLocation(created.Id));
    }

    [Fact]
    public async Task A_different_method_without_EditBank_is_forbidden_and_nothing_is_saved()
    {
        var employee = await EmployeeAsync("mia@example.test");
        host.Permissions.Only(OfficerWithoutBank);
        var (saves, entries) = (host.UnitOfWork.SaveCount, host.ActivityLog.Entries.Count);

        var result = await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(employee) with { FirstName = "Maya", PaymentMethod = "Cash" });

        var error = ResultAssert.Failed(result, ErrorType.Forbidden, EmployeePaymentAccess.PaymentMethodNeedsBankMessage);
        Assert.Equal("Changing the payment method needs the bank account permission (employees:EditBank).", error.Message);
        Assert.Equal(PaymentMethod.Bank, StoredMethod(employee.Id));
        Assert.Equal("Mia", host.Repository<Employee>().Items.Single(e => e.Id == employee.Id).FirstName);
        Assert.Equal((saves, entries), (host.UnitOfWork.SaveCount, host.ActivityLog.Entries.Count));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Changing_ones_own_payment_method_is_forbidden_with_or_without_EditBank(bool holdsEditBank)
    {
        var employee = await EmployeeAsync("mia@example.test");
        host.User.EmployeeId = employee.Id;
        if (!holdsEditBank)
        {
            host.Permissions.Only(OfficerWithoutBank);
        }

        var saves = host.UnitOfWork.SaveCount;

        var result = await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(employee) with { PaymentMethod = "Cash" });

        var error = ResultAssert.Failed(result, ErrorType.Forbidden, EmployeePaymentAccess.OwnPaymentMethodMessage);
        Assert.Equal("You cannot change your own payment method.", error.Message);
        Assert.Equal(PaymentMethod.Bank, StoredMethod(employee.Id));
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
    }

    [Fact]
    public async Task A_bank_permission_holder_changes_another_employees_method_and_an_unlinked_caller_any_and_both_are_recorded()
    {
        var caller = await EmployeeAsync("maya@example.test");
        var other = await EmployeeAsync("ria@example.test");
        host.Permissions.Only([.. OfficerWithoutBank, "employees:ViewBank", "employees:EditBank"]);

        host.User.EmployeeId = caller.Id;
        var toCash = ResultAssert.Succeeded(await host.UpdateEmployee(other.Id, EmployeeFixtures.UpdateOf(other) with { PaymentMethod = "Cash" }));

        Assert.Equal("Cash", toCash.PaymentMethod);
        Assert.Equal(
            [$"Employee \"{other.EmployeeCode}\" updated", $"Payment method of \"{other.EmployeeCode}\" changed to Cash"],
            host.ActivityLog.Messages.TakeLast(2));
        Assert.All(host.ActivityLog.Entries.TakeLast(2), entry => Assert.Equal("employee", entry.Category));

        // The built-in administrator has no employee: never refused for "own record".
        host.User.EmployeeId = null;
        var back = ResultAssert.Succeeded(await host.UpdateEmployee(caller.Id, EmployeeFixtures.UpdateOf(caller) with { PaymentMethod = "Cash" }));
        Assert.Equal("Cash", back.PaymentMethod);
        Assert.Equal($"Payment method of \"{caller.EmployeeCode}\" changed to Cash", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task Creating_an_employee_with_any_method_needs_no_bank_permission()
    {
        org = await host.SeedOrgAsync();
        host.Permissions.Only(OfficerWithoutBank);

        var created = await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, "EMP090", "new.hire@example.test") with { PaymentMethod = "Cash" });

        Assert.Equal("Cash", created.PaymentMethod);
    }

    // ---- The bank account ----

    [Fact]
    public async Task Changing_ones_own_bank_account_is_forbidden_before_validation_and_writes_nothing()
    {
        var employee = await EmployeeAsync("mia@example.test");
        host.User.EmployeeId = employee.Id;
        var (saves, entries) = (host.UnitOfWork.SaveCount, host.ActivityLog.Entries.Count);

        var own = await PutBank(employee.Id, EmployeeFixtures.Bank());
        var invalidOwn = await PutBank(employee.Id, new BankAccountUpdateRequest(" ", null, " ", " ", "not-a-token"));

        var error = ResultAssert.Failed(own, ErrorType.Forbidden, EmployeePaymentAccess.OwnBankAccountMessage);
        Assert.Equal("You cannot change your own bank account.", error.Message);
        ResultAssert.Failed(invalidOwn, ErrorType.Forbidden, EmployeePaymentAccess.OwnBankAccountMessage);
        Assert.Empty(host.Repository<EmployeeBankAccount>().Items);
        Assert.Equal((saves, entries), (host.UnitOfWork.SaveCount, host.ActivityLog.Entries.Count));
    }

    [Fact]
    public async Task Outside_the_scope_the_bank_account_is_not_found_whatever_the_own_record_rule()
    {
        ResultAssert.Failed(await PutBank(9999, EmployeeFixtures.Bank()), ErrorType.NotFound);
        host.User.EmployeeId = 9999;
        ResultAssert.Failed(await PutBank(9999, EmployeeFixtures.Bank()), ErrorType.NotFound);
    }

    [Fact]
    public async Task Another_employees_bank_account_is_saved_and_recorded_by_code_only()
    {
        var caller = await EmployeeAsync("maya@example.test");
        var other = await EmployeeAsync("ria@example.test");
        host.User.EmployeeId = caller.Id;

        var saved = ResultAssert.Succeeded(await PutBank(other.Id, EmployeeFixtures.Bank("5566778899")));

        Assert.Equal("5566778899", saved.AccountNumber);
        Assert.Equal($"Bank account of \"{other.EmployeeCode}\" updated", host.ActivityLog.LastMessage);
        Assert.Equal("employee", host.ActivityLog.Entries[^1].Category);
        Assert.DoesNotContain(
            host.ActivityLog.Messages,
            message => message.Contains("5566778899", StringComparison.Ordinal) || message.Contains("Sample Bank", StringComparison.Ordinal) || message.Contains("8899", StringComparison.Ordinal));

        // The built-in administrator (no employee) may change any account.
        host.User.EmployeeId = null;
        ResultAssert.Succeeded(await PutBank(caller.Id, EmployeeFixtures.Bank()));
    }

    // ---- The masked account number ----

    [Fact]
    public async Task The_masked_account_number_is_shown_only_to_ViewBank_holders_in_every_employee_response()
    {
        var employee = await EmployeeAsync("mia@example.test");
        ResultAssert.Succeeded(await PutBank(employee.Id, EmployeeFixtures.Bank()));

        Assert.Equal("******7890", ResultAssert.Succeeded(await host.GetEmployee(employee.Id)).BankAccountMasked);

        host.Permissions.Only(OfficerWithoutBank);
        var read = ResultAssert.Succeeded(await host.GetEmployee(employee.Id));
        var updated = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(read) with { FirstName = "Maya" }));
        var status = ResultAssert.Succeeded(await host.Command<ChangeEmployeeStatusCommand, EmployeeDto>(
            new ChangeEmployeeStatusCommand(employee.Id, Requests.Version(updated.RowVersion), "On Leave")));

        Assert.Null(read.BankAccountMasked);
        Assert.Null(updated.BankAccountMasked);
        Assert.Null(status.BankAccountMasked);

        host.Permissions.Only([.. OfficerWithoutBank, "employees:ViewBank"]);
        Assert.Equal("******7890", ResultAssert.Succeeded(await host.GetEmployee(employee.Id)).BankAccountMasked);
    }
}
