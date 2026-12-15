using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Excel;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Excel;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Application.Tests.Excel;

/// <summary>
/// The employee import goes through the real create and update handlers (in-memory fakes underneath): a row is accepted
/// only when the API would accept it, and the messages are the API's.
/// </summary>
public sealed class EmployeeExcelImportTests : IDisposable
{
    private readonly FakeFileStorage storage = new();
    private readonly FakeWorkbookReader reader = new();
    private readonly TestHost host;
    private OrgSeed org = null!;

    public EmployeeExcelImportTests() =>
        host = new TestHost(services =>
        {
            services.AddSingleton<IFileStorage>(storage);
            services.AddSingleton<IWorkbookReader>(reader);
            services.AddSingleton<IWorkbookWriter>(new FakeWorkbookWriter());
            services.AddSingleton<IImportBatchStore>(new FakeBatchStore());
            services.AddSingleton<IBatchTransactionFactory>(new FakeTransactions());
            services.AddSingleton<IActivityMute>(new NoMute());
        });

    public void Dispose() => host.Dispose();

    private IExcelImportService Imports => host.Get<IExcelImportService>();

    private static string[] Headers => [.. Columns.Select(c => c.Header)];

    private static IReadOnlyList<ExcelColumn> Columns =>
        Info.Columns;

    private static ExcelModuleInfo Info { get; } = GetInfo();

    private static ExcelModuleInfo GetInfo()
    {
        using var catalogHost = new TestHost();
        return catalogHost.Get<IExcelCatalogService>().GetModules().Value.Modules.Single(m => m.Code == "employees");
    }

    /// <summary>One valid row (fictional person) with the organization of the seeded records; <paramref name="changes"/> override single columns by key.</summary>
    private string?[] Row(string code, params (string Key, string? Value)[] changes)
    {
        var values = new Dictionary<string, string?>
        {
            ["employeeCode"] = code, ["firstName"] = "Mia", ["lastName"] = "Hartley", ["gender"] = "Female",
            ["dateOfBirth"] = "1992-04-18", ["maritalStatus"] = "Single", ["nationality"] = "Myanmar", ["nationalId"] = "NRC-" + code,
            ["workEmail"] = code.ToLowerInvariant() + "@example.test", ["phone"] = "+95 9 123 456 789",
            ["addressLine1"] = "12 Park Road", ["city"] = "Yangon", ["country"] = "Myanmar",
            ["emergencyName"] = "John Hartley", ["emergencyRelationship"] = "Spouse", ["emergencyPhone"] = "+95 9 987 654 321",
            ["employmentType"] = "Full-time", ["employmentStatus"] = "Active", ["joiningDate"] = "2024-03-01",
            ["companyCode"] = org.Company.Code, ["branchCode"] = org.Branch.Code, ["departmentCode"] = org.Department.Code,
            ["positionCode"] = org.Position.Code, ["bankName"] = "Sample Bank", ["bankAccountName"] = "Mia Hartley",
            ["bankAccountNumber"] = "1234567890",
        };
        foreach (var (key, value) in changes)
        {
            values[key] = value;
        }

        return [.. Info.Columns.Select(c => values.GetValueOrDefault(c.Key))];
    }

    private async Task<ImportPreviewDto> ValidateAsync(ImportStrategy strategy, params string?[][] rows)
    {
        org = org ?? await host.SeedOrgAsync();
        reader.Next = Result(rows);
        var inspected = await Imports.InspectAsync("employees", "employees.xlsx", ExcelTestFiles.Package(), default);
        Assert.True(inspected.IsSuccess, inspected.IsFailure ? inspected.Error.Message : null);
        var preview = await Imports.ValidateAsync("employees", new ImportValidateRequest(inspected.Value.UploadId, strategy, null), default);
        Assert.True(preview.IsSuccess, preview.IsFailure ? preview.Error.Message : null);
        return preview.Value;
    }

    private static Domain.Common.Result<ParsedSheet> Result(string?[][] rows) =>
        Domain.Common.Result.Success(ExcelTestFiles.Sheet(Headers, rows));

    private async Task<ImportPreviewDto> ValidateWithOrgAsync(ImportStrategy strategy, Func<string?[][]> rows)
    {
        org = await host.SeedOrgAsync();
        return await ValidateAsync(strategy, rows());
    }

    [Fact]
    public async Task Valid_rows_are_accepted_exactly_when_the_api_would_create_the_employee()
    {
        var preview = await ValidateWithOrgAsync(ImportStrategy.InsertOnly, () => [Row("EMP061"), Row("EMP062", ("gender", "Unknown"))]);

        Assert.Equal(ImportRowStatus.Valid, preview.Rows[0].Status);
        Assert.Equal(ImportRowAction.Insert, preview.Rows[0].Action);
        Assert.Equal(ImportRowStatus.Invalid, preview.Rows[1].Status);
        Assert.Contains("\"Unknown\" is not an allowed value", preview.Rows[1].Issues[0].Message);
    }

    [Fact]
    public async Task The_importer_applies_the_rules_of_the_api_and_reports_them_against_the_right_column()
    {
        var preview = await ValidateWithOrgAsync(
            ImportStrategy.InsertOnly,
            () =>
            [
                Row("EMP061", ("dateOfBirth", "2015-01-01")),
                Row("EMP065"),
                Row("EMP062", ("workEmail", "emp065@example.test")),
                Row("EMP063", ("employmentStatus", "Resigned"), ("exitDate", "2026-01-01")),
                Row("EMP064", ("probationEndDate", "2023-01-01")),
            ]);

        // Row 2 is created by the dry run, so row 3 collides with its work email through the uniqueness rule of the API.
        Assert.Contains("at least 16", preview.Rows[0].Issues.Single().Message, StringComparison.OrdinalIgnoreCase);
        Assert.Equal("Date of Birth", preview.Rows[0].Issues.Single().Field);
        Assert.Equal("Work Email", preview.Rows[2].Issues.Single().Field);
        Assert.Equal(ImportRowStatus.Valid, preview.Rows[1].Status);
        Assert.Equal("Employment Status", preview.Rows[3].Issues.Single().Field);
        Assert.Equal(ImportRowStatus.Invalid, preview.Rows[4].Status);
    }

    [Fact]
    public async Task References_are_codes_and_a_missing_one_is_reported_on_its_row_in_the_mock_wording()
    {
        var preview = await ValidateWithOrgAsync(
            ImportStrategy.InsertOnly,
            () =>
            [
                Row("EMP061", ("companyCode", "NOPE")),
                Row("EMP062", ("departmentCode", "NOPE")),
                Row("EMP063", ("managerCode", "EMP999")),
                Row("EMP064", ("shiftCode", "NOPE")),
            ]);

        Assert.Equal("Company \"NOPE\" does not exist.", preview.Rows[0].Issues.Single().Message);
        Assert.Equal($"Department \"NOPE\" does not exist in branch {org.Branch.Name}.", preview.Rows[1].Issues.Single().Message);
        Assert.Equal("Manager \"EMP999\" does not exist.", preview.Rows[2].Issues.Single().Message);
        Assert.Equal("Shift \"NOPE\" does not exist.", preview.Rows[3].Issues.Single().Message);
    }

    [Fact]
    public void The_payment_method_column_is_optional_and_the_bank_columns_are_no_longer_required()
    {
        var method = Columns.Single(c => c.Key == "paymentMethod");

        Assert.Equal("Payment Method", method.Header);
        Assert.False(method.Required);
        Assert.False(method.Sensitive);
        Assert.Equal(["Bank", "Cash"], method.Allowed);
        Assert.All(
            Columns.Where(c => c.Key is "bankName" or "bankAccountName" or "bankAccountNumber"),
            column => Assert.False(column.Required));
        Assert.Contains(Info.ExportColumns!, c => c.Key == "paymentMethod" && !c.Sensitive);
    }

    [Fact]
    public async Task A_bank_row_needs_the_three_bank_columns_and_a_cash_row_needs_none()
    {
        var preview = await ValidateWithOrgAsync(
            ImportStrategy.InsertOnly,
            () =>
            [
                Row("EMP061", ("paymentMethod", "Bank"), ("bankName", null), ("bankAccountNumber", null)),
                Row("EMP062", ("paymentMethod", "Cash"), ("bankName", null), ("bankAccountName", null), ("bankAccountNumber", null)),
                Row("EMP063", ("bankName", null), ("bankAccountName", null), ("bankAccountNumber", null)),
                Row("EMP064"),
            ]);

        Assert.Equal(ImportRowStatus.Invalid, preview.Rows[0].Status);
        Assert.Equal(
            [("Bank Name", "Bank Name is required when the payment method is Bank."), ("Bank Account Number", "Bank Account Number is required when the payment method is Bank.")],
            preview.Rows[0].Issues.Select(issue => (issue.Field, issue.Message)));
        Assert.Equal(ImportRowStatus.Valid, preview.Rows[1].Status);
        Assert.Equal(ImportRowStatus.Valid, preview.Rows[2].Status);
        Assert.Equal(ImportRowStatus.Valid, preview.Rows[3].Status);

        // The dry run went through the real handlers: a blank method is Cash without a bank name and Bank with one; the failed row created nothing.
        var employees = host.Repository<Employee>().Items.ToDictionary(employee => employee.EmployeeCode);
        Assert.DoesNotContain("EMP061", employees.Keys);
        Assert.Equal(Domain.Payroll.PaymentMethod.Cash, employees["EMP062"].PaymentMethod);
        Assert.Null(employees["EMP062"].BankAccount);
        Assert.Equal(Domain.Payroll.PaymentMethod.Cash, employees["EMP063"].PaymentMethod);
        Assert.Null(employees["EMP063"].BankAccount);
        Assert.Equal(Domain.Payroll.PaymentMethod.Bank, employees["EMP064"].PaymentMethod);
        Assert.NotNull(employees["EMP064"].BankAccount);
    }

    [Fact]
    public async Task Bank_details_on_a_cash_row_are_saved_and_must_be_complete()
    {
        var preview = await ValidateWithOrgAsync(
            ImportStrategy.InsertOnly,
            () =>
            [
                Row("EMP061", ("paymentMethod", "Cash")),
                Row("EMP062", ("paymentMethod", "Cash"), ("bankName", null), ("bankAccountName", null)),
            ]);

        Assert.Equal(ImportRowStatus.Valid, preview.Rows[0].Status);
        var cash = host.Repository<Employee>().Items.Single(employee => employee.EmployeeCode == "EMP061");
        Assert.Equal(Domain.Payroll.PaymentMethod.Cash, cash.PaymentMethod);
        Assert.NotNull(cash.BankAccount);

        Assert.Equal(ImportRowStatus.Invalid, preview.Rows[1].Status);
        Assert.Equal(
            ["Bank Name is required when bank details are given.", "Bank Account Holder is required when bank details are given."],
            preview.Rows[1].Issues.Select(issue => issue.Message));
    }

    [Fact]
    public async Task An_update_row_keeps_the_method_when_blank_and_checks_the_bank_details_the_employee_ends_up_with()
    {
        org = await host.SeedOrgAsync();
        var withAccount = await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, "EMP058", "emp058@example.test"));
        ResultAssert.Succeeded(await host.Get<IUpdateHandler<BankAccountUpdateRequest, BankAccountDto>>()
            .HandleAsync(withAccount.Id, EmployeeFixtures.Bank(), default));
        await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, "EMP059", "emp059@example.test") with { PaymentMethod = "Cash" });
        await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, "EMP060", "emp060@example.test") with { PaymentMethod = "Cash" });
        string?[] NoBank(string code, params (string Key, string? Value)[] changes) =>
            Row(code, [("bankName", null), ("bankAccountName", null), ("bankAccountNumber", null), .. changes]);

        var preview = await ValidateAsync(
            ImportStrategy.UpdateOnly,
            NoBank("EMP058", ("paymentMethod", "Cash")),
            NoBank("EMP059", ("firstName", "Maya")),
            NoBank("EMP060", ("paymentMethod", "Bank")));

        // EMP058 has an account, so Cash keeps it; EMP059 stays Cash without one; EMP060 would be Bank without an account.
        Assert.Equal(ImportRowStatus.Valid, preview.Rows[0].Status);
        Assert.Equal(ImportRowStatus.Valid, preview.Rows[1].Status);
        Assert.Equal(ImportRowStatus.Invalid, preview.Rows[2].Status);
        Assert.Equal(3, preview.Rows[2].Issues.Count);
        Assert.All(preview.Rows[2].Issues, issue => Assert.EndsWith("is required when the payment method is Bank.", issue.Message, StringComparison.Ordinal));
        var employees = host.Repository<Employee>().Items.ToDictionary(employee => employee.EmployeeCode);
        Assert.Equal(Domain.Payroll.PaymentMethod.Cash, employees["EMP058"].PaymentMethod);
        Assert.NotNull(employees["EMP058"].BankAccount);
        Assert.Equal(Domain.Payroll.PaymentMethod.Cash, employees["EMP059"].PaymentMethod);
        Assert.Equal("Maya", employees["EMP059"].FirstName);
        Assert.Equal(Domain.Payroll.PaymentMethod.Cash, employees["EMP060"].PaymentMethod);
    }

    [Fact]
    public async Task An_import_cannot_change_the_importers_own_payment_method_or_bank_account()
    {
        org = await host.SeedOrgAsync();
        var own = await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, "EMP058", "emp058@example.test"));
        ResultAssert.Succeeded(await host.Get<IUpdateHandler<BankAccountUpdateRequest, BankAccountDto>>()
            .HandleAsync(own.Id, EmployeeFixtures.Bank(), default));
        var other = await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, "EMP059", "emp059@example.test") with { PaymentMethod = "Cash" });
        host.User.EmployeeId = own.Id;
        string?[] NoBank(string code, params (string Key, string? Value)[] changes) =>
            Row(code, [("bankName", null), ("bankAccountName", null), ("bankAccountNumber", null), .. changes]);

        var methodPreview = await ValidateAsync(ImportStrategy.UpdateOnly, NoBank("EMP058", ("paymentMethod", "Cash")), NoBank("EMP059", ("paymentMethod", "Cash")));

        Assert.Equal(ImportRowStatus.Invalid, methodPreview.Rows[0].Status);
        Assert.Equal(["You cannot change your own payment method."], methodPreview.Rows[0].Issues.Select(issue => issue.Message));

        // The current method on one's own row, and another employee's row, are fine.
        Assert.Equal(ImportRowStatus.Valid, methodPreview.Rows[1].Status);

        var bankPreview = await ValidateAsync(
            ImportStrategy.UpdateOnly,
            Row("EMP058", ("paymentMethod", "Bank"), ("bankAccountNumber", "5566778899")));

        Assert.Equal(ImportRowStatus.Invalid, bankPreview.Rows[0].Status);
        Assert.Equal(["You cannot change your own bank account."], bankPreview.Rows[0].Issues.Select(issue => issue.Message));
        var stored = host.Repository<Employee>().Items.Single(employee => employee.Id == own.Id);
        Assert.Equal(Domain.Payroll.PaymentMethod.Bank, stored.PaymentMethod);
        Assert.Equal("1234567890", stored.BankAccount!.AccountNumber);
        Assert.Equal(Domain.Payroll.PaymentMethod.Cash, host.Repository<Employee>().Items.Single(employee => employee.Id == other.Id).PaymentMethod);
    }

    [Fact]
    public async Task Sensitive_values_are_masked_in_the_preview()
    {
        var preview = await ValidateWithOrgAsync(ImportStrategy.InsertOnly, () => [Row("EMP061")]);

        Assert.Equal("••••", preview.Rows[0].Values["nationalId"]);
        Assert.Equal("••••", preview.Rows[0].Values["bankAccountNumber"]);
        Assert.Equal("Mia", preview.Rows[0].Values["firstName"]);
    }

    [Fact]
    public async Task Update_only_skips_unknown_codes_and_the_update_goes_through_the_update_handlers()
    {
        org = await host.SeedOrgAsync();
        var existing = await host.Get<ICreateHandler<EmployeeCreateRequest, EmployeeDto>>()
            .HandleAsync(EmployeeFixtures.NewEmployee(org, "EMP060"), default);
        Assert.True(existing.IsSuccess, existing.IsFailure ? existing.Error.Message : null);

        var preview = await ValidateAsync(
            ImportStrategy.UpdateOnly,
            Row("EMP060", ("firstName", "Maya")),
            Row("EMP999"));

        Assert.Equal(ImportRowAction.Update, preview.Rows[0].Action);
        Assert.Equal(ImportRowStatus.Valid, preview.Rows[0].Status);
        Assert.Equal(ImportRowStatus.Invalid, preview.Rows[1].Status);
        Assert.Contains("cannot be updated", preview.Rows[1].Issues.Single().Message, StringComparison.Ordinal);
    }
}
