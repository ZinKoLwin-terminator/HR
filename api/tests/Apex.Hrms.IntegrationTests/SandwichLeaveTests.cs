using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.Balances;
using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The sandwich rule against the real schema: the unpaid days as children of the application, their history, the check constraints
/// and the routes. The rule belongs to the company of the test, so it reaches no other data. The leave is far in the future, in a
/// month without a payroll run or a holiday of the test company.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class SandwichLeaveTests : DatabaseTest
{
    private static readonly DateOnly Friday = NextFriday(40);
    private static readonly DateOnly Monday = Friday.AddDays(3);

    /// <summary>A Friday some weeks after the real today (the HTTP host uses the real clock).</summary>
    private static DateOnly NextFriday(int weeks)
    {
        var day = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(7 * weeks);
        while (day.DayOfWeek != DayOfWeek.Friday)
        {
            day = day.AddDays(1);
        }

        return day;
    }

    private async Task<(EmployeeDto Employee, LeaveTypeDto Type)> SeedAsync()
    {
        var org = await SeedOrganizationAsync();
        var employee = await SeedEmployeeAsync(org);
        var type = Succeeded(await Create(Requests.LeaveType() with { SandwichRule = true }));
        Succeeded(await InScopeAsync(sp => sp.GetRequiredService<ISandwichLeaveRuleHandler>().CreateAsync(
            new SandwichLeaveRuleRequest(org.Company.Id, true, true, 5, new DateOnly(2026, 1, 1)), default)));
        return (employee, type);
    }

    private async Task<LeaveApplicationDto> ApprovedAsync(int employeeId, int typeId, DateOnly start, DateOnly? end = null)
    {
        var submitted = await SeedSubmittedLeaveAsync(employeeId, typeId, start, end);
        return Succeeded(await Approve(submitted));
    }

    private Task<Result<LeaveApplicationDto>> Approve(LeaveApplicationDto application) =>
        RunCommand<ApproveLeaveCommand, LeaveApplicationDto>(new ApproveLeaveCommand(application.Id, Requests.Version(application.RowVersion), null));

    private async Task<LeaveApplicationDto> ReloadAsync(int id) => Succeeded(await Get<LeaveApplicationDto>(id));

    private static Task<int> RowsAsync(int applicationId, string table = "LeaveUnpaidDay") =>
        Sql.ScalarAsync<int>($"SELECT COUNT(*) FROM lve.{table} WHERE LeaveApplicationId = @id", ("@id", applicationId));

    [IntegrationFact]
    public async Task Both_sides_are_stored_and_removed_again_with_their_history()
    {
        var (employee, type) = await SeedAsync();

        var first = await ApprovedAsync(employee.Id, type.Id, Friday);
        var second = await ApprovedAsync(employee.Id, type.Id, Monday);

        var stored = await ReloadAsync(first.Id);
        Assert.Equal((Friday, "Unpaid"), (Assert.Single(stored.UnpaidDays).Date, stored.UnpaidDays[0].Outcome));
        Assert.NotEqual(first.RowVersion, stored.RowVersion);
        Assert.Equal(1, await RowsAsync(second.Id));
        Assert.Equal(TestAdministrator.AccountId, await Sql.ScalarAsync<int>("SELECT CreatedByUserId FROM lve.LeaveUnpaidDay WHERE LeaveApplicationId = @id", ("@id", first.Id)));
        var balances = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<ILeaveBalanceHandler>().HandleAsync(employee.Id, Friday.Year, default)));
        Assert.Equal(0m, balances.Single(line => line.LeaveTypeId == type.Id).Taken);

        Succeeded(await RunCommand<CancelLeaveCommand, LeaveApplicationDto>(new CancelLeaveCommand(second.Id, Requests.Version(second.RowVersion), null)));

        Assert.Empty((await ReloadAsync(first.Id)).UnpaidDays);
        Assert.Equal((0, 0), (await RowsAsync(first.Id), await RowsAsync(second.Id)));
        Assert.Equal(1, await RowsAsync(first.Id, "LeaveUnpaidDayHistory"));
    }

    [IntegrationFact]
    public async Task Two_requests_approved_at_the_same_time_see_each_other()
    {
        var (employee, type) = await SeedAsync();
        var first = await SeedSubmittedLeaveAsync(employee.Id, type.Id, Friday);
        var second = await SeedSubmittedLeaveAsync(employee.Id, type.Id, Monday);

        var results = await Task.WhenAll(Approve(first), Approve(second));

        Assert.All(results, result => Succeeded(result));
        Assert.Equal((1, 1), (await RowsAsync(first.Id), await RowsAsync(second.Id)));
    }

    [IntegrationFact]
    public async Task The_checks_of_the_tables_hold()
    {
        var (employee, type) = await SeedAsync();
        var leave = await ApprovedAsync(employee.Id, type.Id, Friday, Monday);

        Task<int?> ErrorOf(string sql) => Error(sql, leave.Id);

        Assert.Equal(547, await ErrorOf("UPDATE lve.LeaveUnpaidDay SET Outcome = 'Waived' WHERE LeaveApplicationId = @id"));
        Assert.Equal(547, await ErrorOf("UPDATE lve.LeaveUnpaidDay SET Outcome = 'Paid' WHERE LeaveApplicationId = @id"));
        Assert.Equal(547, await ErrorOf("UPDATE lve.LeaveUnpaidDay SET Reason = N'x' WHERE LeaveApplicationId = @id"));
        Assert.Equal(547, await Error("UPDATE lve.LeaveType SET IsPaid = 0 WHERE Id = @id", type.Id));
        Assert.Equal(547, await Error("UPDATE lve.SandwichLeaveRule SET ExemptFromDays = 2 WHERE CompanyId = @id", employee.CompanyId));
    }

    private static async Task<int?> Error(string sql, int id) => await Sql.ErrorNumberOfAsync(sql, ("@id", id));

    [IntegrationFact]
    public async Task The_routes_preview_waive_and_keep_the_rule_to_editors()
    {
        var (employee, type) = await SeedAsync();
        var first = await ApprovedAsync(employee.Id, type.Id, Friday);
        var second = await SeedSubmittedLeaveAsync(employee.Id, type.Id, Monday);
        using var factory = new ApiFactory();
        factory.EnsurePointsAtTestDatabase();
        using var client = factory.CreateBrowserClient(out _);
        await client.SignInAsync(TestAdministrator.Account);

        var form = await client.GetFromJsonAsync<JsonElement>(
            $"/api/leave-applications/unpaid-days?employeeId={employee.Id}&leaveTypeId={type.Id}&startDate={Monday:yyyy-MM-dd}&endDate={Monday:yyyy-MM-dd}&applicationId={second.Id}");
        var decision = await client.GetFromJsonAsync<JsonElement>($"/api/leave-applications/{second.Id}/unpaid-days");

        Assert.Equal([first.ApplicationNo, null], form.EnumerateArray().Select(day => day.GetProperty("applicationNo").GetString()));
        Assert.Equal(form.GetRawText(), decision.GetRawText());

        var approved = Succeeded(await Approve(second));
        var waived = await client.PostAsJsonAsync(
            $"/api/leave-applications/{second.Id}/waive-unpaid-days",
            new { rowVersion = Requests.Version(approved.RowVersion), dates = new[] { Monday }, reason = "Funeral" });
        Assert.Equal(HttpStatusCode.OK, waived.StatusCode);
        var day = (await waived.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("unpaidDays")[0];
        Assert.Equal(("Waived", "Funeral"), (day.GetProperty("outcome").GetString(), day.GetProperty("reason").GetString()));

        var rules = await client.GetFromJsonAsync<JsonElement>("/api/sandwich-leave-rules");
        Assert.Contains(rules.EnumerateArray(), rule => rule.GetProperty("companyId").ValueKind == JsonValueKind.Number && rule.GetProperty("companyId").GetInt32() == employee.CompanyId);
        var invalid = await client.PostAsJsonAsync("/api/sandwich-leave-rules", new { companyId = employee.CompanyId, exemptFromDays = 1 });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
    }
}
