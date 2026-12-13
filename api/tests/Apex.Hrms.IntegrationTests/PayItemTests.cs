using Apex.Hrms.Application;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// Monthly pay items against the real schema: the handlers' reads and writes through EF, the unique key, the checks, the history
/// table and the trigger that locks the items of an approved or paid month. Every item lives in the reserved test year. Fictional figures.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class PayItemTests : PayrollTestBase
{
    private Task<Result<PayItemDto>> CreateItemAsync(int employeeId, int componentId, decimal amount, int month = 1, string? note = "Project bonus") =>
        CreateAsync<PayItemCreateRequest, PayItemDto>(new PayItemCreateRequest(employeeId, Year, month, componentId, amount, note));

    private Task<Result<PayItemDto>> GetItemAsync(int id) =>
        InScopeAsync(sp => sp.GetRequiredService<IGetByIdHandler<PayItemDto>>().HandleAsync(id, default));

    private Task<Result<PagedResult<PayItemDto>>> ItemsAsync(PayItemFilter filter) =>
        Query<PayItemDto, PayItemFilter>(new PageRequest<PayItemFilter>(0, 100, null, null, filter));

    [IntegrationFact]
    public async Task An_item_is_stored_read_with_its_names_changed_and_deleted_and_its_history_is_kept()
    {
        var world = await SeedPayrollAsync();
        var bonus = await CreateComponentAsync("BON", "Bonus", "Earning", "Fixed", 1m);

        var created = Succeeded(await CreateItemAsync(world.Employee.Id, bonus.Id, 200m));
        var updated = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IUpdateHandler<PayItemUpdateRequest, PayItemDto>>().HandleAsync(
            created.Id,
            new PayItemUpdateRequest(world.Employee.Id, Year, 2, bonus.Id, 250.5m, null, Requests.Version(created.RowVersion)),
            default)));

        Assert.Equal((world.Employee.EmployeeCode, bonus.Code, "Earning", 200m, false), (created.EmployeeCode, created.ComponentCode, created.ComponentType, created.Amount, created.Locked));
        Assert.Equal((2, 250.5m, string.Empty), (updated.Month, updated.Amount, updated.Note));
        Assert.NotEqual(created.RowVersion, updated.RowVersion);
        Assert.Equal([created.Id], Succeeded(await ItemsAsync(new PayItemFilter(Year: Year, Month: 2, DepartmentId: world.DepartmentId))).Items.Select(item => item.Id));
        Assert.Equal(1, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.PayItemHistory WHERE Id = @id", ("@id", created.Id)));

        var deleted = await InScopeAsync(sp => sp.GetRequiredService<IDeleteHandler<PayItemDto>>().HandleAsync(created.Id, Requests.Version(updated.RowVersion), default));
        Assert.True(deleted.IsSuccess);
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.PayItem WHERE Id = @id", ("@id", created.Id)));
    }

    [IntegrationFact]
    public async Task The_database_keeps_one_item_per_component_and_month_and_refuses_bad_values()
    {
        var world = await SeedPayrollAsync();
        var bonus = await CreateComponentAsync("BON", "Bonus", "Earning", "Fixed", 1m);
        Succeeded(await CreateItemAsync(world.Employee.Id, bonus.Id, 200m));
        const string Insert = "INSERT INTO pay.PayItem (EmployeeId, [Year], [Month], SalaryComponentId, Amount) VALUES (@employee, @year, @month, @component, @amount)";
        (string, object?)[] Values(int month, decimal amount) => [("@employee", world.Employee.Id), ("@year", Year), ("@month", month), ("@component", bonus.Id), ("@amount", amount)];

        Assert.Equal(2627, await Sql.ErrorNumberOfAsync(Insert, Values(1, 50m)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(Insert, Values(2, 0m)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync(Insert, Values(13, 10m)));

        var twice = await CreateItemAsync(world.Employee.Id, bonus.Id, 50m);
        Assert.Equal(["componentId"], twice.Error.FieldErrors!.Keys);
    }

    [IntegrationFact]
    public async Task Processing_pays_the_items_and_an_approved_month_is_locked_by_the_api_and_the_trigger()
    {
        var world = await SeedPayrollAsync();
        var bonus = await CreateComponentAsync("BON", "Bonus", "Earning", "Fixed", 1m);
        var advance = await CreateComponentAsync("ADV", "Advance", "Deduction", "Fixed", 1m);
        var item = Succeeded(await CreateItemAsync(world.Employee.Id, bonus.Id, 200m));
        Succeeded(await CreateItemAsync(world.Employee.Id, advance.Id, 100m));

        var run = await ProcessedAsync(await CreateRunAsync(1));
        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items);
        Assert.Equal((1350m, 194.5m, 1155.5m), (payslip.GrossSalary, payslip.TotalDeductions, payslip.NetSalary));
        Assert.Equal([bonus.Code, advance.Code], [payslip.Earnings[^1].Code, payslip.Deductions[^1].Code]);

        // Pending approval: the API refuses, the trigger still lets a return to draft through.
        // A component the employee has no item of yet, so only the month check can refuse it.
        var allowance = await CreateComponentAsync("ALW", "Allowance", "Earning", "Fixed", 1m);
        var pending = await CreateItemAsync(world.Employee.Id, allowance.Id, 10m, month: 1);
        Assert.Equal(ErrorType.Conflict, pending.Error.Type);

        await ActAsSecondUserAsync();
        Succeeded(await ApproveAsync(run));
        var locked = await Assert.ThrowsAsync<SqlException>(() => Sql.ExecuteAsync("UPDATE pay.PayItem SET Amount = 1 WHERE Id = @id", ("@id", item.Id)));
        Assert.Equal(51007, locked.Number);
        Assert.Equal(51007, await Sql.ErrorNumberOfAsync(
            "INSERT INTO pay.PayItem (EmployeeId, [Year], [Month], SalaryComponentId, Amount) VALUES (@employee, @year, 1, @component, 5)",
            ("@employee", world.Employee.Id),
            ("@year", Year),
            ("@component", allowance.Id)));
        Assert.True(Succeeded(await GetItemAsync(item.Id)).Locked);

        // Another month stays open.
        Assert.True((await CreateItemAsync(world.Employee.Id, bonus.Id, 10m, month: 2)).IsSuccess);
    }

    [IntegrationFact]
    public async Task A_component_with_items_cannot_be_deleted()
    {
        var world = await SeedPayrollAsync();
        var bonus = await CreateComponentAsync("BON", "Bonus", "Earning", "Fixed", 1m);
        Succeeded(await CreateItemAsync(world.Employee.Id, bonus.Id, 200m));

        var deleted = await Delete<Apex.Hrms.Application.Payroll.Components.SalaryComponentDto>(bonus.Id, Requests.Version(bonus.RowVersion));

        Assert.Equal(ErrorType.Conflict, deleted.Error.Type);
    }
}
