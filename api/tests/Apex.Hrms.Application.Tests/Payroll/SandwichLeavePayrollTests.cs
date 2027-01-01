using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// The unpaid days of the sandwich rule on payslips: a basic of 1000 and 21 working days in November 2026, so a day costs 47.62. The
/// weekend is 21 and 22 November. Today is 9 November. Fictional figures.
/// </summary>
public sealed class SandwichLeavePayrollTests : IDisposable
{
    private static readonly DateOnly Friday = new(2026, 11, 20);
    private static readonly DateOnly Monday = new(2026, 11, 23);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<(PayrollSeed Seed, int TypeId)> SeedAsync()
    {
        var seed = await host.SeedPayrollAsync();
        var type = await host.CreateTypeAsync(LeaveFixtures.NewType() with { SandwichRule = true });
        ResultAssert.Succeeded(await host.Get<ISandwichLeaveRuleHandler>().CreateAsync(
            new SandwichLeaveRuleRequest(null, true, true, 5, new DateOnly(2026, 1, 1)), default));
        return (seed, type.Id);
    }

    private async Task<LeaveApplicationDto> ApprovedAsync(PayrollSeed seed, int typeId, DateOnly start, DateOnly? end = null) =>
        ResultAssert.Succeeded(await host.Approve(await host.SubmittedAsync(LeaveFixtures.NewApplication(seed.Employee.Id, typeId, start, end))));

    private async Task<PayslipDto> PayslipAsync(PayrollRunDto run) =>
        Assert.Single(ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: run.Id))).Items);

    /// <summary>October processed by one user and approved by another: November waits for it.</summary>
    private async Task<PayrollRunDto> FinishedOctoberAsync()
    {
        var run = await host.ProcessedAsync(await host.CreateRunAsync(month: 10));
        var processor = host.User.UserId;
        host.User.UserId = 77;
        run = ResultAssert.Succeeded(await host.Approve(run));
        host.User.UserId = processor;
        return run;
    }

    private Task<Result<LeaveApplicationDto>> Refresh(LeaveApplicationDto leave) =>
        host.Command<RefreshUnpaidDaysCommand, LeaveApplicationDto>(new RefreshUnpaidDaysCommand(leave.Id, Requests.Version(leave.RowVersion)));

    [Fact]
    public async Task The_unpaid_days_of_paid_leave_are_deducted_and_the_others_are_not()
    {
        var (seed, typeId) = await SeedAsync();
        await ApprovedAsync(seed, typeId, Friday.AddDays(-1), Monday);

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        var payslip = await PayslipAsync(run);
        Assert.Equal(2m, payslip.UnpaidLeaveDays);
        var line = payslip.Deductions.Single(deduction => deduction.Code == "UL");
        Assert.Equal((95.24m, "2 day(s) × 47.62"), (line.Amount, line.Basis));
        Assert.DoesNotContain(run.Warnings, warning => warning.Contains("sandwich", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_waived_day_is_paid_without_a_warning()
    {
        var (seed, typeId) = await SeedAsync();
        var leave = await ApprovedAsync(seed, typeId, Friday, Monday);
        ResultAssert.Succeeded(await host.Command<WaiveUnpaidDaysCommand, LeaveApplicationDto>(
            new WaiveUnpaidDaysCommand(leave.Id, Requests.Version(leave.RowVersion), [Friday], "Funeral")));

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(1m, (await PayslipAsync(run)).UnpaidLeaveDays);
        Assert.DoesNotContain(run.Warnings, warning => warning.Contains("sandwich", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Each_day_is_deducted_at_the_salary_of_that_day()
    {
        var (seed, typeId) = await SeedAsync();
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(seed.Employee.Id, seed.Structure.Id, 1500m, Monday));
        await ApprovedAsync(seed, typeId, Friday, Monday);

        var payslip = await PayslipAsync(await host.ProcessedAsync(await host.CreateRunAsync()));

        Assert.Equal(
            [("UL", 47.62m), ("UL", 71.43m)],
            payslip.Deductions.Where(line => line.Code == "UL").Select(line => (line.Code, line.Amount)));
    }

    [Fact]
    public async Task Each_month_deducts_its_own_day()
    {
        // Friday 30 October and Monday 2 November.
        var (seed, typeId) = await SeedAsync();
        host.AddLeave(seed.Employee.Id, typeId, new DateOnly(2026, 10, 30), new DateOnly(2026, 11, 2));
        var leave = host.Repository<LeaveApplication>().Items.Single();
        ResultAssert.Succeeded(await Refresh(ResultAssert.Succeeded(await host.GetApplication(leave.Id))));

        var october = await FinishedOctoberAsync();
        var november = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal((1m, 1m), ((await PayslipAsync(october)).UnpaidLeaveDays, (await PayslipAsync(november)).UnpaidLeaveDays));
        Assert.DoesNotContain(november.Warnings, warning => warning.Contains("sandwich", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_change_since_the_approval_warns_and_working_the_days_out_again_settles_it()
    {
        var (seed, typeId) = await SeedAsync();
        var leave = await ApprovedAsync(seed, typeId, Friday, Monday);
        host.AddHoliday(Monday, "Late holiday"); // the leave now ends at the days off, so it has one side only

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(2m, (await PayslipAsync(run)).UnpaidLeaveDays); // nothing changes by itself
        var warning = Assert.Single(run.Warnings, text => text.Contains("sandwich", StringComparison.Ordinal));
        Assert.Equal(
            $"{seed.Employee.EmployeeCode}: leave on 2026-11-20, 2026-11-23 is deducted as unpaid, but the sandwich rule no longer finds it. Work the unpaid days of the leave out again before approving.",
            warning);

        var draft = ResultAssert.Succeeded(await host.ReturnToDraft(run, "Check the leave"));
        Assert.Empty(ResultAssert.Succeeded(await Refresh(leave)).UnpaidDays);
        var again = await host.ProcessedAsync(draft);
        Assert.Equal(0m, (await PayslipAsync(again)).UnpaidLeaveDays);
    }

    [Fact]
    public async Task Leave_the_rule_finds_only_now_is_paid_with_a_warning()
    {
        var (seed, typeId) = await SeedAsync();
        host.AddLeave(seed.Employee.Id, typeId, Friday, Monday); // approved without the rule

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(0m, (await PayslipAsync(run)).UnpaidLeaveDays);
        Assert.Single(run.Warnings, text => text.Contains("is paid, but the sandwich rule finds it unpaid now", StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_next_run_tells_what_a_finished_month_could_not_follow()
    {
        var (seed, typeId) = await SeedAsync();
        var october = await FinishedOctoberAsync();
        host.AddLeave(seed.Employee.Id, typeId, new DateOnly(2026, 10, 30), new DateOnly(2026, 11, 2));
        var leave = host.Repository<LeaveApplication>().Items.Single();
        var refreshed = ResultAssert.Succeeded(await Refresh(ResultAssert.Succeeded(await host.GetApplication(leave.Id))));
        Assert.Equal(["MonthClosed", "Unpaid"], refreshed.UnpaidDays.Select(day => day.Outcome));

        var november = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(1m, (await PayslipAsync(november)).UnpaidLeaveDays);
        Assert.Single(november.Warnings, text => text.Contains("leave on 2026-10-30 stayed paid", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Working_the_days_out_again_is_for_approved_leave_of_somebody_else()
    {
        var (seed, typeId) = await SeedAsync();
        var submitted = await host.SubmittedAsync(LeaveFixtures.NewApplication(seed.Employee.Id, typeId, Friday));
        ResultAssert.Failed(await Refresh(submitted), ErrorType.Conflict);

        var approved = ResultAssert.Succeeded(await host.Approve(ResultAssert.Succeeded(await host.GetApplication(submitted.Id))));
        host.User.EmployeeId = seed.Employee.Id;
        ResultAssert.Failed(await Refresh(approved), ErrorType.Conflict);
    }
}
