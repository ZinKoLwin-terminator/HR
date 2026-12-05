using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Excel;
using Apex.Hrms.Application.Payroll.Components;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Excel;
using Apex.Hrms.Domain.Payroll;
using static Apex.Hrms.Application.Tests.Excel.ExcelModuleHarness;

namespace Apex.Hrms.Application.Tests.Excel;

/// <summary>
/// Monthly pay items in Excel (module <c>pay-items</c>): the key is employee, year, month and component; rows go through the API's
/// handlers, so the active component, the employment dates, one item per component and month and the lock of the month apply.
/// Amounts are masked in previews and never reach the activity feed. The people and figures are fictional.
/// </summary>
public sealed class PayItemExcelTests : IDisposable
{
    private const string Module = "pay-items";

    private readonly ExcelModuleHarness excel = new();

    public void Dispose() => excel.Dispose();

    private TestHost Host => excel.Host;

    private async Task<(PayrollSeed Seed, SalaryComponentDto Bonus)> SeedAsync()
    {
        var seed = await Host.SeedPayrollAsync();
        var bonus = await Host.CreateComponentAsync(PayrollFixtures.NewComponent("BONUS", "Bonus", "Earning", "Fixed", 1m));
        await Host.CreateComponentAsync(PayrollFixtures.NewComponent("ADVANCE", "Advance recovery", "Deduction", "Fixed", 1m));
        return (seed, bonus);
    }

    private static IReadOnlyDictionary<string, string?> ItemRow(EmployeeDto employee, string month, string component, string amount, string? note = null, string year = "2026") =>
        Cells(("employeeCode", employee.EmployeeCode), ("year", year), ("month", month), ("componentCode", component), ("amount", amount), ("note", note));

    private Task<PayItemDto> AddAsync(int employeeId, int componentId, decimal amount, int month = 11, string? note = "Project bonus") =>
        Succeeded(Host.Get<ICreateHandler<PayItemCreateRequest, PayItemDto>>().HandleAsync(new PayItemCreateRequest(employeeId, 2026, month, componentId, amount, note), default));

    private static async Task<T> Succeeded<T>(Task<Domain.Common.Result<T>> pending) => ResultAssert.Succeeded(await pending);

    [Fact]
    public void The_module_matches_on_employee_year_month_and_component_and_masks_the_amount()
    {
        var info = excel.Info(Module);

        Assert.Equal(["employeeCode", "year", "month", "componentCode"], info.MatchKey);
        Assert.Equal(["employeeCode", "year", "month", "componentCode", "amount", "note"], info.Columns.Select(c => c.Key));
        Assert.True(info.Columns.Single(c => c.Key == "amount").Sensitive);
        Assert.Equal((ExcelColumnType.Integer, 1m, 12m), (info.Columns.Single(c => c.Key == "month").Type, info.Columns.Single(c => c.Key == "month").Min!.Value, info.Columns.Single(c => c.Key == "month").Max!.Value));
        Assert.Equal(2, info.Columns.Single(c => c.Key == "amount").Decimals);
        Assert.True(info.CanImport);
        Assert.True(info.CanExport);
    }

    [Fact]
    public void Policies_are_those_of_salary_assignments()
    {
        var modules = Host.Get<IEnumerable<IExcelModule>>().ToDictionary(m => m.Info.Code);

        Assert.Equal(modules["salary-assignments"].ImportPolicies, modules[Module].ImportPolicies);
        Assert.Equal(modules["salary-assignments"].ExportPolicies, modules[Module].ExportPolicies);
        Assert.Equal(["payroll:Approve"], modules[Module].SensitiveExportPolicies);

        Host.Permissions.Only("excel:View", "payroll:View");
        Assert.False(excel.Catalog.GetModules().Value.Modules.Single(m => m.Code == Module).CanExport);
    }

    [Fact]
    public async Task Rows_reuse_the_component_employment_and_one_per_month_rules_of_the_handlers()
    {
        var (seed, _) = await SeedAsync();
        var joiner = await Host.CreatePayrollEmployeeAsync(seed.Org, "noah.test@example.test", joined: new DateOnly(2026, 12, 1));

        var preview = await excel.ValidateAsync(
            Module,
            ImportStrategy.InsertOnly,
            ItemRow(seed.Employee, "11", "BONUS", "200"),
            ItemRow(seed.Employee, "11", "BONUS", "300"),
            ItemRow(seed.Employee, "11", "NOPE", "200"),
            ItemRow(joiner, "11", "ADVANCE", "50"),
            Cells(("employeeCode", "EMP999"), ("year", "2026"), ("month", "11"), ("componentCode", "BONUS"), ("amount", "200")));

        Assert.Equal(ImportRowStatus.Valid, preview.Rows[0].Status);
        Assert.Equal(ImportRowStatus.Duplicate, preview.Rows[1].Status);
        Assert.Equal("Salary component \"NOPE\" does not exist.", preview.Rows[2].Issues.Single().Message);
        Assert.Equal("Month", preview.Rows[3].Issues.Single().Field);
        Assert.Equal("Employee \"EMP999\" does not exist.", preview.Rows[4].Issues.Single().Message);
    }

    [Fact]
    public async Task An_existing_item_is_updated_and_a_blank_note_keeps_its_note()
    {
        var (seed, bonus) = await SeedAsync();
        await AddAsync(seed.Employee.Id, bonus.Id, 200m);

        var preview = await excel.ValidateAsync(Module, ImportStrategy.InsertOrUpdate, ItemRow(seed.Employee, "11", "bonus", "350"));
        await excel.ExecuteAsync(preview, ImportMode.Partial);

        Assert.Equal(ImportRowAction.Update, preview.Rows[0].Action);
        var item = Assert.Single(Host.Repository<PayItem>().Items);
        Assert.Equal((350m, "Project bonus"), (item.Amount, item.Note));
    }

    [Fact]
    public async Task Amounts_are_masked_in_the_preview_and_never_reach_the_activity_feed()
    {
        var (seed, _) = await SeedAsync();
        var preview = await excel.ValidateAsync(
            Module,
            ImportStrategy.InsertOrUpdate,
            ItemRow(seed.Employee, "11", "BONUS", "1777"),
            ItemRow(seed.Employee, "11", "ADVANCE", "9876", "Salary advance"));

        var result = await excel.ExecuteAsync(preview, ImportMode.Partial);

        Assert.Equal("••••", preview.Rows[0].Values["amount"]);
        Assert.Equal("••••", preview.Rows[1].Values["amount"]);
        Assert.Equal(2, result.Inserted + result.Updated);
        Assert.DoesNotContain(Host.ActivityLog.Messages, m => m.Contains("1777", StringComparison.Ordinal) || m.Contains("9876", StringComparison.Ordinal));
        Assert.Contains(Host.ActivityLog.Messages, m => m.StartsWith("Excel import of Pay items", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_locked_month_refuses_the_row()
    {
        var (seed, _) = await SeedAsync();
        await Host.ProcessedAsync(await Host.CreateRunAsync());

        var preview = await excel.ValidateAsync(Module, ImportStrategy.InsertOnly, ItemRow(seed.Employee, "11", "BONUS", "200"));

        Assert.Contains("locked (Pending Approval)", preview.Rows[0].Issues.Single().Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_export_writes_the_items_with_names_and_only_the_callers_own_without_payroll_approve()
    {
        var (seed, bonus) = await SeedAsync();
        var other = await Host.CreatePayrollEmployeeAsync(seed.Org, "bo.test@example.test");
        await AddAsync(seed.Employee.Id, bonus.Id, 200m);
        await AddAsync(other.Id, bonus.Id, 300m, month: 10);

        var all = await excel.ExportAsync(Module);
        var fromNovember = await excel.ExportAsync(Module, new ExportRequest(ExportScope.All, DateFrom: new DateOnly(2026, 11, 15)));
        Host.User.EmployeeId = seed.Employee.Id;
        Host.Permissions.Only("payroll:View");
        var own = await excel.ExportAsync(Module);

        Assert.Equal(2, all.Count);
        var first = all.Single(r => (string)r["employeeCode"]! == seed.Employee.EmployeeCode);
        Assert.Equal((2026, 11, "BONUS", "Bonus", "Earning", 200m, "Project bonus"), ((int)first["year"]!, (int)first["month"]!, (string)first["componentCode"]!, (string)first["component"]!, (string)first["componentType"]!, (decimal)first["amount"]!, (string)first["note"]!));
        Assert.Equal(11, (int)Assert.Single(fromNovember)["month"]!);
        Assert.Equal([seed.Employee.EmployeeCode], own.Select(r => (string)r["employeeCode"]!));
    }

    [Fact]
    public async Task The_template_lists_the_active_component_codes_with_their_type()
    {
        await SeedAsync();
        await Host.CreateComponentAsync(PayrollFixtures.NewComponent("OLD", "Old bonus", "Earning", "Fixed", 1m, status: "Inactive"));
        var module = Host.Get<IEnumerable<IExcelModule>>().Single(m => m.Info.Code == Module);

        var sheet = Assert.Single(await module.ReferenceSheetsAsync(default));

        Assert.Equal(
            [("ADVANCE", "Deduction"), ("BONUS", "Earning"), ("HOUSING", "Earning"), ("SOCIAL", "Deduction"), ("TAX", "Deduction"), ("TRANSPORT", "Earning")],
            sheet.Rows.Select(r => ((string)r["code"]!, (string)r["type"]!)));
    }
}
