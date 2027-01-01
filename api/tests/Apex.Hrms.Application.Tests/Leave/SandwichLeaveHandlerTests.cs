using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Leave;

/// <summary>
/// The sandwich rule through the leave commands. Today is Monday 2026-11-09; the weekend used here is 21 and 22 November, between
/// Friday 20 and Monday 23.
/// </summary>
public sealed class SandwichLeaveHandlerTests : IDisposable
{
    private static readonly DateOnly Friday = new(2026, 11, 20);
    private static readonly DateOnly Monday = new(2026, 11, 23);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<(EmployeeDto Employee, LeaveTypeDto Type)> SeedAsync(bool covered = true, bool ruleOn = true, decimal days = 15m)
    {
        var org = await host.SeedOrgAsync();
        var employee = await host.CreateLeaveEmployeeAsync(org, "sandwich@example.test");
        var type = await host.CreateTypeAsync(LeaveFixtures.NewType(days: days) with { SandwichRule = covered });
        ResultAssert.Succeeded(await CreateRule(new SandwichLeaveRuleRequest(null, ruleOn, ruleOn, 5, new DateOnly(2026, 1, 1))));
        return (employee, type);
    }

    private Task<Result<SandwichLeaveRuleDto>> CreateRule(SandwichLeaveRuleRequest request) =>
        host.Get<ISandwichLeaveRuleHandler>().CreateAsync(request, default);

    private async Task<LeaveApplicationDto> ApprovedAsync(int employeeId, int typeId, DateOnly start, DateOnly? end = null, bool halfDay = false) =>
        ResultAssert.Succeeded(await host.Approve(await host.SubmittedAsync(LeaveFixtures.NewApplication(employeeId, typeId, start, end, halfDay))));

    private async Task<LeaveApplicationDto> ReloadAsync(LeaveApplicationDto application) =>
        ResultAssert.Succeeded(await host.GetApplication(application.Id));

    private Task<Result<LeaveApplicationDto>> Waive(LeaveApplicationDto application, string? reason = "Funeral", params DateOnly[] dates) =>
        host.Command<WaiveUnpaidDaysCommand, LeaveApplicationDto>(
            new WaiveUnpaidDaysCommand(application.Id, Requests.Version(application.RowVersion), dates.Length == 0 ? null : dates, reason));

    private async Task<decimal> TakenAsync(int employeeId) =>
        ResultAssert.Succeeded(await host.Balances(employeeId)).Single().Taken;

    private static (DateOnly, string)[] DaysOf(LeaveApplicationDto application) =>
        [.. application.UnpaidDays.Select(day => (day.Date, day.Outcome))];

    private async Task CloseNovemberAsync()
    {
        var run = await host.CreateRunAsync();
        typeof(PayrollRun).GetProperty(nameof(PayrollRun.Status))!.SetValue(
            host.Repository<PayrollRun>().Items.Single(item => item.Id == run.Id), PayrollRunStatus.Approved);
    }

    [Fact]
    public async Task Approving_the_second_side_makes_both_requests_unpaid_and_they_leave_the_balance()
    {
        var (employee, type) = await SeedAsync();

        var first = await ApprovedAsync(employee.Id, type.Id, Friday);
        Assert.Empty(first.UnpaidDays);
        var second = await ApprovedAsync(employee.Id, type.Id, Monday);

        Assert.Equal([(Monday, "Unpaid")], DaysOf(second));
        var reloaded = await ReloadAsync(first);
        Assert.Equal([(Friday, "Unpaid")], DaysOf(reloaded));
        Assert.NotEqual(first.RowVersion, reloaded.RowVersion);
        Assert.Equal(0m, await TakenAsync(employee.Id));
    }

    [Fact]
    public async Task Cancelling_one_side_makes_the_other_paid_again()
    {
        var (employee, type) = await SeedAsync();
        var first = await ApprovedAsync(employee.Id, type.Id, Friday);
        var second = await ApprovedAsync(employee.Id, type.Id, Monday);

        var cancelled = ResultAssert.Succeeded(await host.Cancel(second));

        Assert.Empty(cancelled.UnpaidDays);
        Assert.Empty((await ReloadAsync(first)).UnpaidDays);
        Assert.Equal(1m, await TakenAsync(employee.Id));
    }

    [Fact]
    public async Task Cancelling_part_of_long_leave_brings_the_rule_back()
    {
        var (employee, type) = await SeedAsync();
        var first = await ApprovedAsync(employee.Id, type.Id, Friday.AddDays(-1), Friday);
        var second = await ApprovedAsync(employee.Id, type.Id, Monday);
        var third = await ApprovedAsync(employee.Id, type.Id, Monday.AddDays(1), Monday.AddDays(2));

        // Thursday to Wednesday: 5 working days in a row.
        Assert.Empty((await ReloadAsync(first)).UnpaidDays);
        Assert.Empty((await ReloadAsync(second)).UnpaidDays);

        ResultAssert.Succeeded(await host.Cancel(third));

        Assert.Equal([(Friday, "Unpaid")], DaysOf(await ReloadAsync(first)));
        Assert.Equal([(Monday, "Unpaid")], DaysOf(await ReloadAsync(second)));
    }

    [Fact]
    public async Task Without_the_switch_of_the_rule_or_of_the_type_leave_stays_paid()
    {
        var (employee, type) = await SeedAsync(ruleOn: false);
        Assert.Empty((await ApprovedAsync(employee.Id, type.Id, Friday, Monday)).UnpaidDays);

        using var other = new SandwichLeaveHandlerTests();
        var (colleague, medical) = await other.SeedAsync(covered: false);
        Assert.Empty((await other.ApprovedAsync(colleague.Id, medical.Id, Friday, Monday)).UnpaidDays);
    }

    [Fact]
    public async Task A_half_day_and_work_on_the_weekend_keep_leave_paid()
    {
        var (employee, type) = await SeedAsync();
        await ApprovedAsync(employee.Id, type.Id, Friday, halfDay: true);
        Assert.Empty((await ApprovedAsync(employee.Id, type.Id, Monday)).UnpaidDays);

        var record = (AttendanceRecord)Activator.CreateInstance(typeof(AttendanceRecord), nonPublic: true)!;
        void Set(string name, object value) => typeof(AttendanceRecord).GetProperty(name)!.SetValue(record, value);
        Set(nameof(AttendanceRecord.EmployeeId), employee.Id);
        Set(nameof(AttendanceRecord.Date), new DateOnly(2026, 11, 28));
        Set(nameof(AttendanceRecord.CheckIn), new TimeOnly(9, 0));
        host.Repository<AttendanceRecord>().Add(record);
        Assert.Empty((await ApprovedAsync(employee.Id, type.Id, new DateOnly(2026, 11, 27), new DateOnly(2026, 11, 30))).UnpaidDays);
    }

    [Fact]
    public async Task A_day_of_a_finished_payroll_month_stays_paid_and_is_not_changed_later()
    {
        var (employee, type) = await SeedAsync();
        var first = await ApprovedAsync(employee.Id, type.Id, Friday);
        await CloseNovemberAsync();

        var second = await ApprovedAsync(employee.Id, type.Id, Monday);

        Assert.Equal([(Monday, "MonthClosed")], DaysOf(second));
        Assert.Equal([(Friday, "MonthClosed")], DaysOf(await ReloadAsync(first)));
        Assert.Equal(2m, await TakenAsync(employee.Id));
        ResultAssert.Failed(await Waive(second), ErrorType.Validation);
    }

    [Fact]
    public async Task An_unpaid_day_of_a_month_finished_since_stays_unpaid()
    {
        var (employee, type) = await SeedAsync();
        var first = await ApprovedAsync(employee.Id, type.Id, Friday);
        var second = await ApprovedAsync(employee.Id, type.Id, Monday);
        await CloseNovemberAsync();

        ResultAssert.Failed(await Waive(second), ErrorType.Conflict);
        ResultAssert.Succeeded(await host.Cancel(second));

        Assert.Equal([(Friday, "Unpaid")], DaysOf(await ReloadAsync(first)));
    }

    [Fact]
    public async Task Waiving_keeps_the_day_paid_with_its_reason_and_survives_the_next_approval()
    {
        var (employee, type) = await SeedAsync();
        var leave = await ApprovedAsync(employee.Id, type.Id, Friday, Monday);

        var waived = ResultAssert.Succeeded(await Waive(leave, "Funeral", Friday));

        Assert.Equal([(Friday, "Waived"), (Monday, "Unpaid")], DaysOf(waived));
        Assert.Equal(("Funeral", (DateOnly?)host.Clock.Today), (waived.UnpaidDays[0].Reason, waived.UnpaidDays[0].WaivedOn));
        Assert.NotEqual(leave.RowVersion, waived.RowVersion);
        Assert.Equal(1m, await TakenAsync(employee.Id));

        await ApprovedAsync(employee.Id, type.Id, Monday.AddDays(1));
        Assert.Equal([(Friday, "Waived"), (Monday, "Unpaid")], DaysOf(await ReloadAsync(leave)));
    }

    [Fact]
    public async Task Waiving_needs_a_reason_an_unpaid_date_another_person_and_balance()
    {
        var (employee, type) = await SeedAsync(days: 3m);
        var leave = await ApprovedAsync(employee.Id, type.Id, Friday, Monday);

        Assert.Equal(["reason"], ResultAssert.Failed(await Waive(leave, " "), ErrorType.Validation).FieldErrors!.Keys);
        Assert.Equal(["dates"], ResultAssert.Failed(await Waive(leave, "Funeral", Friday.AddDays(-1)), ErrorType.Validation).FieldErrors!.Keys);
        host.User.EmployeeId = employee.Id;
        ResultAssert.Failed(await Waive(leave), ErrorType.Conflict);
        host.User.EmployeeId = null;

        // The 3 days of the year are free again, and other leave takes 2 of them.
        await ApprovedAsync(employee.Id, type.Id, new DateOnly(2026, 12, 8), new DateOnly(2026, 12, 9));
        ResultAssert.Failed(await Waive(leave), ErrorType.Conflict);
        Assert.Equal([(Friday, "Unpaid"), (Monday, "Unpaid")], DaysOf(await ReloadAsync(leave)));
        ResultAssert.Succeeded(await Waive(await ReloadAsync(leave), "Funeral", Friday));
    }

    [Fact]
    public async Task The_form_sees_possible_days_and_the_approver_only_what_approving_now_does()
    {
        var (employee, type) = await SeedAsync();
        var first = await host.SubmittedAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Friday));
        var preview = host.Get<IUnpaidLeavePreviewHandler>();

        var form = ResultAssert.Succeeded(await preview.ForRequestAsync(new UnpaidLeavePreviewRequest(employee.Id, type.Id, Monday, Monday), default));
        Assert.Equal([(Friday, first.ApplicationNo), (Monday, null)], form.Select(day => (day.Date, day.ApplicationNo)));

        var second = await host.SubmittedAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Monday));
        Assert.Empty(ResultAssert.Succeeded(await preview.ForApplicationAsync(second.Id, default)));
        ResultAssert.Succeeded(await host.Approve(first));
        Assert.Equal(2, ResultAssert.Succeeded(await preview.ForApplicationAsync(second.Id, default)).Count);

        // Nothing is stored by looking.
        Assert.Empty((await ReloadAsync(first)).UnpaidDays);
    }

    [Fact]
    public async Task The_preview_needs_a_range_of_at_most_a_year_and_access_to_the_employee()
    {
        var (employee, type) = await SeedAsync();
        var preview = host.Get<IUnpaidLeavePreviewHandler>();

        var missing = await preview.ForRequestAsync(new UnpaidLeavePreviewRequest(employee.Id, type.Id, null, null), default);
        var tooLong = await preview.ForRequestAsync(new UnpaidLeavePreviewRequest(employee.Id, type.Id, Friday, Friday.AddYears(50)), default);
        host.Permissions.Only("leave:View", "leave:Create");
        host.User.EmployeeId = employee.Id + 1;
        var foreign = await preview.ForRequestAsync(new UnpaidLeavePreviewRequest(employee.Id, type.Id, Friday, Friday), default);

        Assert.Equal(["startDate", "endDate"], missing.Error.FieldErrors!.Keys);
        Assert.Equal(["endDate"], tooLong.Error.FieldErrors!.Keys);
        ResultAssert.Failed(foreign, ErrorType.Forbidden);
    }

    [Fact]
    public async Task Leave_commands_of_an_employee_run_one_at_a_time()
    {
        var (employee, type) = await SeedAsync();
        var submitted = await host.SubmittedAsync(LeaveFixtures.NewApplication(employee.Id, type.Id, Friday));
        host.UnitOfWork.HeldElsewhere.Add($"leave-{employee.Id}");

        ResultAssert.Failed(await host.Approve(submitted), ErrorType.Conflict);

        Assert.Equal("Submitted", (await ReloadAsync(submitted)).Status);
    }

    [Fact]
    public async Task A_company_has_one_rule_and_only_its_own_rule_can_be_deleted()
    {
        var company = await host.CreateCompanyAsync();
        var from = new DateOnly(2026, 1, 1);
        var handler = host.Get<ISandwichLeaveRuleHandler>();
        var shared = ResultAssert.Succeeded(await CreateRule(new SandwichLeaveRuleRequest(null, null, null, null, from)));
        var own = ResultAssert.Succeeded(await CreateRule(new SandwichLeaveRuleRequest(company.Id, true, false, 5, from)));

        Assert.Equal((false, false, null), (shared.HolidayEnabled, shared.WeekendEnabled, shared.ExemptFromDays));
        Assert.Equal(["companyId"], (await CreateRule(new SandwichLeaveRuleRequest(company.Id, true, true, 5, from))).Error.FieldErrors!.Keys);
        Assert.Equal(["companyId"], (await CreateRule(new SandwichLeaveRuleRequest(company.Id + 99, true, true, 5, from))).Error.FieldErrors!.Keys);
        Assert.Equal(["effectiveFrom", "exemptFromDays"], (await CreateRule(new SandwichLeaveRuleRequest(null, true, true, 2, null))).Error.FieldErrors!.Keys);

        var changed = ResultAssert.Succeeded(await handler.UpdateAsync(
            own.Id, new SandwichLeaveRuleRequest(null, true, true, null, from, Requests.Version(own.RowVersion)), default));
        Assert.Equal((company.Id, true), (changed.CompanyId, changed.WeekendEnabled));
        ResultAssert.Failed(await handler.DeleteAsync(own.Id, Requests.Version(own.RowVersion), default), ErrorType.Conflict);
        ResultAssert.Failed(await handler.DeleteAsync(shared.Id, Requests.Version(shared.RowVersion), default), ErrorType.Conflict);
        Assert.True((await handler.DeleteAsync(own.Id, Requests.Version(changed.RowVersion), default)).IsSuccess);
        Assert.Equal(shared.Id, Assert.Single(ResultAssert.Succeeded(await handler.ListAsync(default))).Id);
    }
}
