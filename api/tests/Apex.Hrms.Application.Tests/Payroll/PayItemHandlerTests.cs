using Apex.Hrms.Application.Payroll.Components;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// Monthly pay items through the real handlers. Today is Monday 2026-11-09. The seeded employee has a basic of 1000, Housing 100 and
/// Transport 50 (gross 1150) and Tax 5% and Social 2% of gross. BONUS is an earning component and ADVANCE a deduction one; their
/// own values are never used. All figures and people are fictional.
/// </summary>
public sealed class PayItemHandlerTests : IDisposable
{
    private const string OwnItems = "You cannot change your own pay items.";

    private readonly TestHost host = new();
    private PayrollSeed seed = null!;
    private SalaryComponentDto bonus = null!;
    private SalaryComponentDto advance = null!;

    public void Dispose() => host.Dispose();

    private async Task SeedAsync()
    {
        seed = await host.SeedPayrollAsync();
        bonus = await host.CreateComponentAsync(PayrollFixtures.NewComponent("BONUS", "Bonus", "Earning", "Fixed", 1m));
        advance = await host.CreateComponentAsync(PayrollFixtures.NewComponent("ADVANCE", "Advance recovery", "Deduction", "Fixed", 1m));
    }

    private static PayItemCreateRequest NewItem(int employeeId, int componentId, decimal amount = 200m, int month = 11, string? note = "Project bonus", int year = 2026) =>
        new(employeeId, year, month, componentId, amount, note);

    private static PayItemUpdateRequest UpdateOf(PayItemDto item, decimal? amount = null, int? month = null, int? componentId = null, int? employeeId = null) =>
        new(employeeId ?? item.EmployeeId, item.Year, month ?? item.Month, componentId ?? item.ComponentId, amount ?? item.Amount, item.Note, Requests.Version(item.RowVersion));

    private Task<Result<PayItemDto>> Create(PayItemCreateRequest request) =>
        host.Get<ICreateHandler<PayItemCreateRequest, PayItemDto>>().HandleAsync(request, default);

    private async Task<PayItemDto> CreateAsync(PayItemCreateRequest request) => ResultAssert.Succeeded(await Create(request));

    private Task<Result<PayItemDto>> Update(PayItemDto item, PayItemUpdateRequest request) =>
        host.Get<IUpdateHandler<PayItemUpdateRequest, PayItemDto>>().HandleAsync(item.Id, request, default);

    private Task<Result> Delete(PayItemDto item) =>
        host.Get<IDeleteHandler<PayItemDto>>().HandleAsync(item.Id, Requests.Version(item.RowVersion), default);

    private async Task<PayItemDto> GetAsync(int id) => ResultAssert.Succeeded(await host.Get<IGetByIdHandler<PayItemDto>>().HandleAsync(id, default));

    private async Task<PagedResult<PayItemDto>> QueryAsync(PayItemFilter? filter = null, string? search = null, SortState? sort = null) =>
        ResultAssert.Succeeded(await host.Get<IQueryHandler<PayItemDto, PayItemFilter>>()
            .HandleAsync(new PageRequest<PayItemFilter>(0, 50, sort, search, filter ?? new PayItemFilter()), default));

    private async Task<PayslipDto> PayslipAsync(int runId, int employeeId) =>
        ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: runId, EmployeeId: employeeId))).Items.Single();

    /// <summary>Processes the November run and moves it on to <paramref name="status"/>; the approver is another user.</summary>
    private async Task<PayrollRunDto> RunInAsync(string status)
    {
        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        if (status == "Pending Approval")
        {
            return run;
        }

        host.User.UserId = 77;
        run = ResultAssert.Succeeded(await host.Approve(run));
        return status == "Paid" ? ResultAssert.Succeeded(await host.MarkPaid(run)) : run;
    }

    [Fact]
    public async Task An_item_is_created_with_the_names_and_type_of_its_component_and_the_activity_never_names_the_amount()
    {
        await SeedAsync();

        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id, 1234.5m));

        Assert.Equal(
            (seed.Employee.Id, seed.Employee.EmployeeCode, "Mia Hartley", seed.Org.Department.Id, 2026, 11, bonus.Id, "BONUS", "Bonus", "Earning", 1234.5m, "Project bonus", false),
            (item.EmployeeId, item.EmployeeCode, item.EmployeeName, item.DepartmentId, item.Year, item.Month, item.ComponentId, item.ComponentCode, item.ComponentName, item.ComponentType, item.Amount, item.Note, item.Locked));
        Assert.NotEmpty(item.RowVersion);
        Assert.Equal($"Pay item \"{seed.Employee.EmployeeCode} 2026-11 BONUS\" created", host.ActivityLog.LastMessage);
        Assert.DoesNotContain(host.ActivityLog.Messages, message => message.Contains("1234", StringComparison.Ordinal) || message.Contains("Project", StringComparison.Ordinal));
    }

    [Fact]
    public async Task An_employee_has_one_item_per_component_and_month()
    {
        await SeedAsync();
        await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));

        var twice = await Create(NewItem(seed.Employee.Id, bonus.Id, 50m));
        var otherMonth = await Create(NewItem(seed.Employee.Id, bonus.Id, 50m, month: 10));
        var otherComponent = await Create(NewItem(seed.Employee.Id, advance.Id, 50m));

        Assert.Equal("This employee already has an item of this component in that month.", ResultAssert.FailedOnField(twice, "componentId").Message);
        Assert.True(otherMonth.IsSuccess);
        Assert.True(otherComponent.IsSuccess);
    }

    [Fact]
    public async Task The_component_must_be_active_and_the_employee_employed_in_the_month()
    {
        await SeedAsync();
        var inactive = await host.CreateComponentAsync(PayrollFixtures.NewComponent("OLD", "Old bonus", "Earning", "Fixed", 1m, status: "Inactive"));
        var joiner = await host.CreatePayrollEmployeeAsync(seed.Org, "noah.test@example.test", joined: new DateOnly(2026, 12, 1));

        var oldComponent = await Create(NewItem(seed.Employee.Id, inactive.Id));
        var missing = await Create(NewItem(seed.Employee.Id, 999));
        var beforeJoining = await Create(NewItem(joiner.Id, bonus.Id));
        var afterJoining = await Create(NewItem(joiner.Id, bonus.Id, month: 12));

        ResultAssert.FailedOnField(oldComponent, "componentId");
        ResultAssert.FailedOnField(missing, "componentId");
        Assert.Equal("The employee is not employed in that month.", ResultAssert.FailedOnField(beforeJoining, "month").Message);
        Assert.True(afterJoining.IsSuccess);
    }

    [Theory]
    [InlineData("0", "amount")]
    [InlineData("10.555", "amount")]
    [InlineData("1000000000.01", "amount")]
    public async Task Bad_amounts_are_refused(string amount, string field)
    {
        await SeedAsync();

        var result = await Create(NewItem(seed.Employee.Id, bonus.Id, decimal.Parse(amount, System.Globalization.CultureInfo.InvariantCulture)));

        ResultAssert.FailedOnField(result, field);
    }

    [Fact]
    public async Task A_note_longer_than_200_characters_and_a_month_out_of_range_are_refused()
    {
        await SeedAsync();

        ResultAssert.FailedOnField(await Create(NewItem(seed.Employee.Id, bonus.Id, note: new string('n', 201))), "note");
        ResultAssert.FailedOnField(await Create(NewItem(seed.Employee.Id, bonus.Id, month: 13)), "month");
    }

    [Theory]
    [InlineData("Pending Approval")]
    [InlineData("Approved")]
    [InlineData("Paid")]
    public async Task Items_of_a_month_whose_run_is_past_draft_cannot_be_added_changed_or_removed(string status)
    {
        await SeedAsync();
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));
        await RunInAsync(status);
        var message = $"Pay items of November 2026 are locked ({status}). Return the period to draft first.";

        Assert.Equal(message, ResultAssert.Failed(await Create(NewItem(seed.Employee.Id, advance.Id)), ErrorType.Conflict).Message);
        Assert.Equal(message, ResultAssert.Failed(await Update(item, UpdateOf(await GetAsync(item.Id), amount: 300m)), ErrorType.Conflict).Message);
        Assert.Equal(message, ResultAssert.Failed(await Delete(await GetAsync(item.Id)), ErrorType.Conflict).Message);
        Assert.True((await GetAsync(item.Id)).Locked);

        // Other months stay open.
        Assert.True((await Create(NewItem(seed.Employee.Id, bonus.Id, month: 10))).IsSuccess);
    }

    [Fact]
    public async Task An_item_cannot_be_moved_out_of_a_locked_month()
    {
        await SeedAsync();
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));
        await RunInAsync("Pending Approval");

        var moved = await Update(item, UpdateOf(await GetAsync(item.Id), month: 10));

        Assert.Contains("November 2026 are locked", ResultAssert.Failed(moved, ErrorType.Conflict).Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_draft_run_does_not_lock_its_month()
    {
        await SeedAsync();
        await host.CreateRunAsync();

        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));

        Assert.False(item.Locked);
    }

    [Fact]
    public async Task Nobody_adds_changes_or_removes_their_own_items_even_with_payroll_approve()
    {
        await SeedAsync();
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));
        host.User.EmployeeId = seed.Employee.Id;

        Assert.Equal(OwnItems, ResultAssert.Failed(await Create(NewItem(seed.Employee.Id, advance.Id)), ErrorType.Conflict).Message);
        Assert.Equal(OwnItems, ResultAssert.Failed(await Update(item, UpdateOf(item, amount: 999m)), ErrorType.Conflict).Message);
        Assert.Equal(OwnItems, ResultAssert.Failed(await Delete(item), ErrorType.Conflict).Message);
    }

    [Fact]
    public async Task A_caller_without_payroll_approve_sees_only_their_own_items_and_cannot_touch_anyone_elses()
    {
        await SeedAsync();
        var officer = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));
        var own = await CreateAsync(NewItem(officer.Id, bonus.Id, 75m));
        host.User.EmployeeId = officer.Id;
        host.Permissions.Only("payroll:View", "payroll:Create", "payroll:Edit");

        // Each would otherwise answer with a rule (duplicate, bad month): the caller learns nothing.
        ResultAssert.Failed(await Create(NewItem(seed.Employee.Id, bonus.Id)), ErrorType.NotFound);
        ResultAssert.Failed(await Create(NewItem(seed.Employee.Id, bonus.Id, month: 13)), ErrorType.NotFound);
        ResultAssert.Failed(await Update(item, UpdateOf(item, amount: 1m)), ErrorType.NotFound);
        ResultAssert.Failed(await Delete(item), ErrorType.NotFound);
        ResultAssert.Failed(await host.Get<IGetByIdHandler<PayItemDto>>().HandleAsync(item.Id, default), ErrorType.NotFound);
        Assert.Equal([own.Id], (await QueryAsync()).Items.Select(row => row.Id));
        Assert.Equal(1, ResultAssert.Succeeded(await host.Get<IPayItemSummaryHandler>().HandleAsync(2026, 11, default)).Count);
    }

    [Fact]
    public async Task The_employee_of_an_item_cannot_change_but_the_month_component_and_amount_can()
    {
        await SeedAsync();
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));

        var moved = await Update(item, UpdateOf(item, employeeId: other.Id));
        var changed = ResultAssert.Succeeded(await Update(item, UpdateOf(item, amount: 300m, month: 10, componentId: advance.Id)));

        Assert.Equal("The employee of a pay item cannot be changed.", ResultAssert.FailedOnField(moved, "employeeId").Message);
        Assert.Equal((10, "ADVANCE", "Deduction", 300m), (changed.Month, changed.ComponentCode, changed.ComponentType, changed.Amount));
        Assert.Equal($"Pay item \"{seed.Employee.EmployeeCode} 2026-10 ADVANCE\" updated", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task An_item_keeps_a_component_deactivated_after_it_was_entered_but_cannot_switch_to_one()
    {
        await SeedAsync();
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));
        var old = await host.CreateComponentAsync(PayrollFixtures.NewComponent("OLD", "Old bonus", "Earning", "Fixed", 1m, status: "Inactive"));
        ResultAssert.Succeeded(await host.Command<DeactivateCommand, SalaryComponentDto>(new DeactivateCommand(bonus.Id, Requests.Version(bonus.RowVersion))));

        var kept = ResultAssert.Succeeded(await Update(item, UpdateOf(item, amount: 250m)));
        var switched = await Update(kept, UpdateOf(kept, componentId: old.Id));

        Assert.Equal(250m, kept.Amount);
        ResultAssert.FailedOnField(switched, "componentId");
    }

    [Fact]
    public async Task Updates_and_deletes_need_the_current_row_version()
    {
        await SeedAsync();
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));
        ResultAssert.Succeeded(await Update(item, UpdateOf(item, amount: 300m)));

        ResultAssert.Failed(await Update(item, UpdateOf(item, amount: 400m)), ErrorType.Conflict);
        ResultAssert.Failed(await Delete(item), ErrorType.Conflict);
        Assert.True((await Delete(await GetAsync(item.Id))).IsSuccess);
        Assert.Empty((await QueryAsync()).Items);
        Assert.Equal($"Pay item \"{seed.Employee.EmployeeCode} 2026-11 BONUS\" deleted", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task The_list_filters_by_month_component_employee_and_department_and_searches_the_employee()
    {
        await SeedAsync();
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        var a = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));
        var b = await CreateAsync(NewItem(seed.Employee.Id, advance.Id, 40m));
        var c = await CreateAsync(NewItem(other.Id, bonus.Id, 60m, month: 10));

        Assert.Equal([a.Id, b.Id], (await QueryAsync(new PayItemFilter(Year: 2026, Month: 11), sort: new SortState("componentCode", "desc"))).Items.Select(row => row.Id));
        Assert.Equal([a.Id, c.Id], (await QueryAsync(new PayItemFilter(ComponentId: bonus.Id), sort: new SortState("amount", "desc"))).Items.Select(row => row.Id).Order());
        Assert.Equal([a.Id, b.Id, c.Id], (await QueryAsync(sort: new SortState("employeeId", "asc"))).Items.Select(row => row.Id));
        Assert.Equal([c.Id], (await QueryAsync(new PayItemFilter(EmployeeId: other.Id))).Items.Select(row => row.Id));
        Assert.Equal(3, (await QueryAsync(new PayItemFilter(DepartmentId: seed.Org.Department.Id))).Total);
        Assert.Empty((await QueryAsync(new PayItemFilter(DepartmentId: seed.Org.Department.Id + 100))).Items);
        Assert.Equal(3, (await QueryAsync(search: "Hartley")).Total);
        Assert.Equal([c.Id], (await QueryAsync(search: other.EmployeeCode)).Items.Select(row => row.Id));

        var badSort = await host.Get<IQueryHandler<PayItemDto, PayItemFilter>>()
            .HandleAsync(new PageRequest<PayItemFilter>(0, 50, new SortState("note", "asc"), null, new PayItemFilter()), default);
        ResultAssert.FailedOnField(badSort, "sort");
    }

    [Fact]
    public async Task The_summary_totals_a_month_by_component_and_says_whether_it_is_locked()
    {
        await SeedAsync();
        await CreateAsync(NewItem(seed.Employee.Id, bonus.Id, 200m));
        await CreateAsync(NewItem(seed.Employee.Id, advance.Id, 50m));
        await CreateAsync(NewItem(seed.Employee.Id, bonus.Id, 999m, month: 10));
        var summary = host.Get<IPayItemSummaryHandler>();

        var open = ResultAssert.Succeeded(await summary.HandleAsync(2026, 11, default));
        var run = await RunInAsync("Pending Approval");
        var locked = ResultAssert.Succeeded(await summary.HandleAsync(2026, 11, default));

        Assert.Equal((2, 200m, 50m, (int?)null, (string?)null, false), (open.Count, open.TotalEarnings, open.TotalDeductions, open.RunId, open.RunStatus, open.Locked));
        Assert.Equal([("BONUS", "Earning", 1, 200m), ("ADVANCE", "Deduction", 1, 50m)], open.Components.Select(total => (total.ComponentCode, total.ComponentType, total.Count, total.Amount)));
        Assert.Equal(((int?)run.Id, "Pending Approval", true), (locked.RunId, locked.RunStatus, locked.Locked));
        ResultAssert.FailedOnField(await summary.HandleAsync(null, 11, default), "year");
        ResultAssert.FailedOnField(await summary.HandleAsync(2026, 0, default), "month");
    }

    [Fact]
    public async Task Processing_adds_earning_items_before_gross_and_deduction_items_at_the_end()
    {
        await SeedAsync();
        await CreateAsync(NewItem(seed.Employee.Id, bonus.Id, 200m));
        await CreateAsync(NewItem(seed.Employee.Id, advance.Id, 100m, note: "Salary advance"));

        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        var payslip = await PayslipAsync(run.Id, seed.Employee.Id);

        Assert.Equal([("HOUSING", 100m), ("TRANSPORT", 50m), ("BONUS", 200m)], payslip.Earnings.Select(line => (line.Code, line.Amount)));
        Assert.Equal(1350m, payslip.GrossSalary);
        Assert.Equal([("TAX", 67.5m), ("SOCIAL", 27m), ("ADVANCE", 100m)], payslip.Deductions.Select(line => (line.Code, line.Amount)));
        Assert.Equal((194.5m, 1155.5m), (payslip.TotalDeductions, payslip.NetSalary));
        Assert.Equal(("Bonus", "Monthly item"), (payslip.Earnings[2].Name, payslip.Earnings[2].Basis));
        Assert.DoesNotContain(payslip.Deductions, line => line.Basis.Contains("advance", StringComparison.OrdinalIgnoreCase) && line.Code != "ADVANCE");
        Assert.Empty(run.Warnings);
    }

    [Fact]
    public async Task Items_of_other_months_are_not_paid()
    {
        await SeedAsync();
        await CreateAsync(NewItem(seed.Employee.Id, bonus.Id, 200m, month: 10));

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(1150m, (await PayslipAsync(run.Id, seed.Employee.Id)).GrossSalary);
    }

    [Fact]
    public async Task Items_of_an_employee_who_gets_no_payslip_are_reported()
    {
        await SeedAsync();
        var unpaid = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        await CreateAsync(NewItem(unpaid.Id, bonus.Id, 200m));
        await CreateAsync(NewItem(unpaid.Id, advance.Id, 20m));

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Contains($"{unpaid.EmployeeCode} has no salary assignment and was skipped.", run.Warnings);
        Assert.Contains($"{unpaid.EmployeeCode} has 2 pay item(s) this month but no payslip: the items were not paid.", run.Warnings);
    }

    [Fact]
    public async Task Heavy_deductions_and_a_negative_net_are_warned_about_but_never_blocked()
    {
        await SeedAsync();
        var second = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(second.Id, seed.Structure.Id));
        await CreateAsync(NewItem(seed.Employee.Id, advance.Id, 600m)); // 680.5 of 1150: more than half
        await CreateAsync(NewItem(second.Id, advance.Id, 1500m)); // 1580.5 of 1150: net -430.5

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal("Pending Approval", run.Status);
        Assert.Contains($"{seed.Employee.EmployeeCode} has deductions of more than half of the gross pay. Check the pay items before approving.", run.Warnings);
        Assert.Contains($"{second.EmployeeCode} has a negative net pay: the deductions are more than the gross pay. Check the pay items before approving.", run.Warnings);
        Assert.Equal(-430.5m, (await PayslipAsync(run.Id, second.Id)).NetSalary);
        Assert.DoesNotContain(run.Warnings, warning => warning.Contains("1500", StringComparison.Ordinal) || warning.Contains("430", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Item_deductions_leave_less_room_for_fines()
    {
        await SeedAsync();
        await CreateAsync(NewItem(seed.Employee.Id, advance.Id, 400m));
        var type = ResultAssert.Succeeded(await host.Get<ICreateHandler<Apex.Hrms.Application.Payroll.Fines.FineTypeCreateRequest, Apex.Hrms.Application.Payroll.Fines.FineTypeDto>>().HandleAsync(
            new Apex.Hrms.Application.Payroll.Fines.FineTypeCreateRequest("UNIFORM", "Uniform", 20m, false, "LD-2", new DateOnly(2026, 11, 9), null, "Active"), default));
        var fine = ResultAssert.Succeeded(await host.Get<Apex.Hrms.Application.Payroll.Fines.IFineHandler>().CreateAsync(
            new Apex.Hrms.Application.Payroll.Fines.FineRequest(seed.Employee.Id, type.Id, new DateOnly(2026, 11, 9), 900m, "Lost uniform"), default));
        ResultAssert.Succeeded(await host.Get<Apex.Hrms.Application.Payroll.Fines.IFineHandler>().ApproveAsync([fine.Id], default));

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        // Gross (1150) less Tax, Social and the item (480.5) leaves 669.5 for the fine: net pay ends at 0.
        var payslip = await PayslipAsync(run.Id, seed.Employee.Id);
        Assert.Equal(669.5m, payslip.Deductions.Single(line => line.Code == "FINE-UNIFORM").Amount);
        Assert.Equal(1150m, payslip.TotalDeductions);
    }

    [Fact]
    public async Task A_run_returned_to_draft_opens_the_month_and_processing_again_takes_the_new_amounts()
    {
        await SeedAsync();
        var item = await CreateAsync(NewItem(seed.Employee.Id, bonus.Id, 200m));
        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        var draft = ResultAssert.Succeeded(await host.ReturnToDraft(run));
        Assert.False((await GetAsync(item.Id)).Locked);
        ResultAssert.Succeeded(await Update(item, UpdateOf(await GetAsync(item.Id), amount: 500m)));
        var again = await host.ProcessedAsync(draft);

        Assert.Equal("Pending Approval", again.Status);
        Assert.Equal(1650m, (await PayslipAsync(again.Id, seed.Employee.Id)).GrossSalary);
        Assert.True((await GetAsync(item.Id)).Locked);
    }

    [Fact]
    public async Task A_component_with_items_cannot_be_deleted()
    {
        await SeedAsync();
        await CreateAsync(NewItem(seed.Employee.Id, bonus.Id));

        var component = await host.Get<IDeleteHandler<SalaryComponentDto>>().HandleAsync(bonus.Id, Requests.Version(bonus.RowVersion), default);

        Assert.Contains("pay item(s)", ResultAssert.Failed(component, ErrorType.Conflict).Message, StringComparison.Ordinal);
    }
}
