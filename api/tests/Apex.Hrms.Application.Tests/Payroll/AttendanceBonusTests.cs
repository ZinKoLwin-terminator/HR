using Apex.Hrms.Application.Payroll.Bonuses;
using Apex.Hrms.Application.Payroll.Components;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// The attendance bonus rules and generator through the real handlers. Today is Monday 2026-11-09; October 2026 has 22 weekdays and
/// the seeded employee has no shift, so the business week (Monday to Friday) decides. The rule pays 100000 for 0 days, 50000 up to
/// 1 day and nothing from 1.5 days. All figures and people are fictional.
/// </summary>
public sealed class AttendanceBonusTests : IDisposable
{
    private static readonly DateOnly October = new(2026, 10, 1);
    private static readonly ShiftRules Rules = new(new(9, 0), new(18, 0), 60, 15, false);

    private readonly TestHost host = new();
    private PayrollSeed seed = null!;
    private SalaryComponentDto bonus = null!;

    public void Dispose() => host.Dispose();

    private IAttendanceBonusPolicyHandler Policies => host.Get<IAttendanceBonusPolicyHandler>();

    private async Task SeedAsync(bool withRule = true)
    {
        seed = await host.SeedPayrollAsync();
        bonus = await host.CreateComponentAsync(PayrollFixtures.NewComponent("ATTBONUS", "Attendance bonus", "Earning", "Fixed", 1m));
        if (withRule)
        {
            ResultAssert.Succeeded(await Policies.CreateAsync(Rule(), default));
        }
    }

    private AttendanceBonusPolicyRequest Rule(int? companyId = null, int? componentId = null, int[]? excluded = null, DateOnly? from = null, string? rowVersion = null) => new(
        companyId,
        true,
        from ?? October,
        componentId ?? bonus.Id,
        [new(0m, 100_000m), new(0.5m, 50_000m), new(1.5m, 0m)],
        excluded ?? [],
        rowVersion);

    private Task<Result<AttendanceBonusGenerationDto>> Generate(bool save = true, int year = 2026, int month = 10) =>
        host.Get<IAttendanceBonusGenerator>().GenerateAsync(year, month, save, default);

    private async Task<AttendanceBonusRowDto> GenerateRowAsync(bool save = true) =>
        Assert.Single(ResultAssert.Succeeded(await Generate(save)).Rows);

    /// <summary>A record with a check-in and a check-out on every weekday of October except <paramref name="except"/>.</summary>
    private void WorkedAllOctober(int employeeId, params int[] except)
    {
        for (var date = October; date.Month == 10; date = date.AddDays(1))
        {
            if (date.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday || except.Contains(date.Day))
            {
                continue;
            }

            var record = AttendanceRecord.Open(employeeId, date, null, AttendanceStatus.Absent);
            Assert.True(record.Punch(PunchKind.CheckIn, new TimeOnly(9, 0), Rules, null).IsSuccess);
            Assert.True(record.Punch(PunchKind.CheckOut, new TimeOnly(18, 0), Rules, null).IsSuccess);
            host.Repository<AttendanceRecord>().Add(record);
        }
    }

    private void Forget(params int[] days) =>
        host.Repository<AttendanceRecord>().Items
            .Where(record => record.Date.Month == 10 && days.Contains(record.Date.Day))
            .ToList()
            .ForEach(record => host.Repository<AttendanceRecord>().Remove(record));

    private PayItem Item() => Assert.Single(host.Repository<PayItem>().Items);

    // ---- Generating ----

    [Fact]
    public async Task A_preview_saves_nothing_then_saving_makes_one_generated_item_and_never_doubles_it()
    {
        await SeedAsync();
        WorkedAllOctober(seed.Employee.Id);

        var preview = await GenerateRowAsync(save: false);
        Assert.Equal((seed.Employee.EmployeeCode, 0m, 100_000m, "New", false), (preview.Code, preview.Count, preview.Amount, preview.Action, preview.Disputed));
        Assert.Empty(host.Repository<PayItem>().Items);

        var saved = ResultAssert.Succeeded(await Generate());
        Assert.True(saved.Saved);
        Assert.False(saved.Provisional);
        var item = Item();
        Assert.Equal((PayItemSource.AttendanceBonus, 0m, 100_000m, bonus.Id, 2026, 10, "Attendance bonus: 0 day(s)"), (item.Source, item.CountedDays, item.Amount, item.SalaryComponentId, item.Year, item.Month, item.Note));
        Assert.Equal("Attendance bonus of October 2026 generated (1 changed)", host.ActivityLog.LastMessage);
        Assert.DoesNotContain(host.ActivityLog.Messages, message => message.Contains("100000", StringComparison.Ordinal));

        Assert.Equal("Unchanged", (await GenerateRowAsync()).Action);
        Assert.Single(host.Repository<PayItem>().Items);
    }

    [Fact]
    public async Task A_changed_count_updates_the_item_and_a_count_without_a_bonus_removes_it()
    {
        await SeedAsync();
        WorkedAllOctober(seed.Employee.Id);
        await Generate();

        Forget(14);
        var updated = await GenerateRowAsync();
        Assert.Equal((0m, 1m, 1m, 50_000m, "Updated"), (updated.Leave, updated.Absent, updated.Count, updated.Amount, updated.Action));
        Assert.Equal((50_000m, 1m), (Item().Amount, Item().CountedDays));

        Forget(15);
        var removed = await GenerateRowAsync();
        Assert.Equal((2m, 0m, "Removed"), (removed.Count, removed.Amount, removed.Action));
        Assert.Empty(host.Repository<PayItem>().Items);
    }

    [Fact]
    public async Task Approved_leave_counts_and_a_pending_leave_request_on_an_absent_day_is_disputed()
    {
        await SeedAsync();
        WorkedAllOctober(seed.Employee.Id, 14, 20);
        host.AddLeave(seed.Employee.Id, 1, new DateOnly(2026, 10, 14), new DateOnly(2026, 10, 14), halfDay: true);
        host.AddLeave(seed.Employee.Id, 1, new DateOnly(2026, 10, 20), new DateOnly(2026, 10, 20), approved: false);

        var row = await GenerateRowAsync(save: false);

        Assert.Equal((0.5m, 1.5m, 2m, 0m, true), (row.Leave, row.Absent, row.Count, row.Amount, row.Disputed));
        Assert.Contains(ResultAssert.Succeeded(await Generate(save: false)).Notes, note => note.StartsWith($"{seed.Employee.EmployeeCode}: ", StringComparison.Ordinal));
    }

    [Fact]
    public async Task An_item_hr_changed_is_kept_and_never_touched_again()
    {
        await SeedAsync();
        WorkedAllOctober(seed.Employee.Id);
        await Generate();
        var dto = ResultAssert.Succeeded(await host.Get<IGetByIdHandler<PayItemDto>>().HandleAsync(Item().Id, default));
        Assert.Equal(("AttendanceBonus", (decimal?)0m), (dto.Source, dto.CountedDays));

        var changed = ResultAssert.Succeeded(await host.Get<IUpdateHandler<PayItemUpdateRequest, PayItemDto>>().HandleAsync(
            dto.Id,
            new PayItemUpdateRequest(dto.EmployeeId, 2026, 10, dto.ComponentId, 90_000m, "Agreed", Requests.Version(dto.RowVersion)),
            default));
        Assert.Equal(("Manual", (decimal?)null), (changed.Source, changed.CountedDays));

        Forget(14, 15);
        Assert.Equal("KeptManual", (await GenerateRowAsync()).Action);
        Assert.Equal((90_000m, PayItemSource.Manual), (Item().Amount, Item().Source));
    }

    [Fact]
    public async Task An_excluded_job_grade_gets_no_bonus_and_loses_a_generated_item()
    {
        await SeedAsync();
        WorkedAllOctober(seed.Employee.Id);
        await Generate();
        var rule = Assert.Single(ResultAssert.Succeeded(await Policies.ListAsync(default)));

        ResultAssert.Succeeded(await Policies.UpdateAsync(rule.Id, Rule(excluded: [seed.Org.Grade.Id], rowVersion: Requests.Version(rule.RowVersion)), default));

        var row = await GenerateRowAsync();
        Assert.Equal(("Excluded", 0m), (row.Action, row.Amount));
        Assert.Empty(host.Repository<PayItem>().Items);
    }

    [Fact]
    public async Task The_callers_own_item_is_left_alone()
    {
        await SeedAsync();
        WorkedAllOctober(seed.Employee.Id);
        host.User.EmployeeId = seed.Employee.Id;

        Assert.Equal("Own", (await GenerateRowAsync()).Action);
        Assert.Empty(host.Repository<PayItem>().Items);
    }

    [Fact]
    public async Task Generating_needs_payroll_approve()
    {
        await SeedAsync();
        host.Permissions.Only("payroll:View", "payroll:Create", "payroll:Edit");

        ResultAssert.Failed(await Generate(), ErrorType.Forbidden, "Generating the attendance bonus needs the payroll Approve permission.");
    }

    [Fact]
    public async Task A_future_month_is_refused_and_the_current_month_is_provisional()
    {
        await SeedAsync();

        ResultAssert.FailedOnField(await Generate(month: 12), "month");
        var current = ResultAssert.Succeeded(await Generate(save: false, month: 11));
        Assert.True(current.Provisional);

        // Nothing is counted after yesterday (Sunday 8 November): 2–6 November are absent, nothing later.
        Assert.Equal(5m, Assert.Single(current.Rows).Absent);
    }

    [Fact]
    public async Task Saving_is_refused_while_the_month_is_locked_and_the_preview_says_so()
    {
        await SeedAsync();
        WorkedAllOctober(seed.Employee.Id);
        await host.ProcessedAsync(await host.CreateRunAsync(month: 10));

        var saved = await Generate();
        var preview = ResultAssert.Succeeded(await Generate(save: false));

        ResultAssert.Failed(saved, ErrorType.Conflict, "Pay items of October 2026 are locked (Pending Approval). Return the period to draft first.");
        Assert.Contains("Pay items of October 2026 are locked (Pending Approval). Return the period to draft first.", preview.Notes);
        Assert.Empty(host.Repository<PayItem>().Items);
    }

    [Fact]
    public async Task Without_a_rule_in_force_nobody_is_covered()
    {
        await SeedAsync(withRule: false);
        ResultAssert.Succeeded(await Policies.CreateAsync(Rule(from: new DateOnly(2026, 11, 1)), default));

        var result = ResultAssert.Succeeded(await Generate());

        Assert.Empty(result.Rows);
        Assert.Contains("No active attendance bonus rule covers anyone in October 2026.", result.Notes);
    }

    // ---- Rules ----

    [Fact]
    public async Task A_rule_is_created_listed_changed_and_only_a_company_rule_can_be_deleted()
    {
        await SeedAsync();
        var everyone = Assert.Single(ResultAssert.Succeeded(await Policies.ListAsync(default)));
        Assert.Equal((null, true, October, bonus.Id), (everyone.CompanyId, everyone.IsActive, everyone.EffectiveFrom, everyone.SalaryComponentId));
        Assert.Equal([0m, 0.5m, 1.5m], everyone.Tiers.Select(tier => tier.FromDays));

        var own = ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id), default));
        var twice = await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id), default);
        ResultAssert.FailedOnField(twice, "companyId", "An attendance bonus rule already exists for this scope.");

        ResultAssert.Failed(await Policies.DeleteAsync(everyone.Id, Requests.Version(everyone.RowVersion), default), ErrorType.Conflict);
        Assert.True((await Policies.DeleteAsync(own.Id, Requests.Version(own.RowVersion), default)).IsSuccess);
        Assert.Single(ResultAssert.Succeeded(await Policies.ListAsync(default)));
        Assert.Equal("Attendance bonus rule \"company #" + seed.Org.Company.Id + " (active)\" deleted", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_rule_needs_an_active_earning_component_and_existing_job_grades()
    {
        await SeedAsync(withRule: false);
        var inactive = await host.CreateComponentAsync(PayrollFixtures.NewComponent("OLDBONUS", "Old bonus", "Earning", "Fixed", 1m, status: "Inactive"));

        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(componentId: seed.Tax.Id), default), "salaryComponentId", "The bonus is paid in an earning component.");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(componentId: inactive.Id), default), "salaryComponentId");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(componentId: 999), default), "salaryComponentId");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(excluded: [999]), default), "excludedJobGradeIds", "Job grade #999 was not found.");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(from: new DateOnly(2026, 10, 2)), default), "effectiveFrom");
        Assert.Empty(host.Repository<AttendanceBonusPolicy>().Items);
    }

    [Fact]
    public async Task A_job_grade_or_component_a_rule_uses_cannot_be_deleted()
    {
        await SeedAsync(withRule: false);
        ResultAssert.Succeeded(await Policies.CreateAsync(Rule(excluded: [seed.Org.Grade.Id]), default));

        var component = await host.Get<IDeleteHandler<SalaryComponentDto>>().HandleAsync(bonus.Id, Requests.Version(bonus.RowVersion), default);

        Assert.Contains("attendance bonus rule", ResultAssert.Failed(component, ErrorType.Conflict).Message, StringComparison.Ordinal);
    }
}
