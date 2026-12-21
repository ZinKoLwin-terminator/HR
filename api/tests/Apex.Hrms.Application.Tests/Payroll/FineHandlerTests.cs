using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// The fine module through the real handlers. Today is Monday 2026-11-09. The employee has a basic of 1000, gross 1150, other
/// deductions 80.5 and 21 working days in November; half of gross leaves 494.5 for fines. The figures are fictional.
/// </summary>
public sealed class FineHandlerTests : IDisposable
{
    private static readonly DateOnly Monday = new(2026, 11, 9);
    private static readonly ShiftRules Rules = new(new(9, 0), new(18, 0), 60, 15, false);

    private readonly TestHost host = new();
    private FineTypeDto uniform = null!;
    private FineType late = null!;

    public void Dispose() => host.Dispose();

    private IFineHandler Fines => host.Get<IFineHandler>();

    private static FinePolicyRequest Rule(string mode = "On", int free = 0, decimal cap = 50m, DateOnly? from = null, int? companyId = null, string? rowVersion = null) => new(
        companyId,
        mode,
        from ?? PayrollFixtures.November,
        free,
        cap,
        [new FinePolicyTierDto(1, "Fixed", 10m), new FinePolicyTierDto(31, "Fixed", 30m)],
        rowVersion);

    /// <summary>The attendance type (as the database seeds it, with an approval), a manual type, and the payroll seed.</summary>
    private async Task<PayrollSeed> SeedAsync(bool carryOver = false, string? approval = "LD-1")
    {
        late = FineType.Create(new FineTypeDetails("LATE", "Late fine", null, false, approval, approval is null ? null : Monday, null), RecordStatus.Active, FineKind.Attendance).Value;
        host.Repository<FineType>().Add(late);
        uniform = ResultAssert.Succeeded(await host.Get<ICreateHandler<FineTypeCreateRequest, FineTypeDto>>().HandleAsync(
            new FineTypeCreateRequest("UNIFORM", "Uniform", 20m, carryOver, "LD-2", Monday, null, "Active"), default));
        return await host.SeedPayrollAsync();
    }

    private async Task<AttendanceRecord> AddLateAsync(int employeeId, DateOnly date, int minute = 20, int hour = 9)
    {
        var shift = host.Repository<Shift>().Items.Count == 0 ? (await host.CreateShiftAsync()).Id : host.Repository<Shift>().Items[0].Id;
        var record = AttendanceRecord.Open(employeeId, date, shift, AttendanceStatus.Absent);
        Assert.True(record.Punch(PunchKind.CheckIn, new TimeOnly(hour, minute), Rules, null).IsSuccess);
        Assert.True(record.Punch(PunchKind.CheckOut, new TimeOnly(18, 0), Rules, null).IsSuccess);
        host.Repository<AttendanceRecord>().Add(record);
        return record;
    }

    private async Task AddRule(FinePolicyRequest? request = null) =>
        ResultAssert.Succeeded(await host.Get<IFinePolicyHandler>().CreateAsync(request ?? Rule(), default));

    private async Task<FineGenerationDto> Generate(bool save = true) =>
        ResultAssert.Succeeded(await host.Get<IFineGenerator>().GenerateAsync(2026, 11, save, default));

    private async Task<FineDto> AddFine(int employeeId, decimal amount, DateOnly? date = null, bool approve = true)
    {
        var fine = ResultAssert.Succeeded(await Fines.CreateAsync(new FineRequest(employeeId, uniform.Id, date ?? Monday, amount, "No uniform"), default));
        if (approve)
        {
            Assert.Equal(1, ResultAssert.Succeeded(await Fines.ApproveAsync([fine.Id], default)).Approved);
        }

        return fine;
    }

    private async Task<FineDto> Get(int id) => ResultAssert.Succeeded(await host.Get<IFineReadHandler>().GetAsync(id, default));

    private async Task<IReadOnlyList<FineDto>> All() => ResultAssert.Succeeded(
        await host.Get<IFineReadHandler>().QueryAsync(new PageRequest<FineFilter>(0, 200, new SortState("date", "asc"), null, new FineFilter()), default)).Items;

    private async Task<PayslipDto> PayslipAsync(int runId) =>
        Assert.Single(ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: runId))).Items);

    // ---- Generating attendance fines ----

    [Fact]
    public async Task Generating_shows_first_then_makes_pending_fines_and_never_doubles_them()
    {
        var seed = await SeedAsync();
        await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule();

        Assert.Equal("New", Assert.Single((await Generate(save: false)).Rows).Action);
        Assert.Empty(host.Repository<Fine>().Items);

        await Generate();
        var fine = Assert.Single(await All());
        Assert.Equal(("Pending", 10m, 20, "1–30 min: 10", "LATE"), (fine.State, fine.Amount, fine.LateMinutes, fine.RuleText, fine.TypeCode));
        Assert.Equal("Unchanged", Assert.Single((await Generate()).Rows).Action);
        Assert.Single(await All());
    }

    [Fact]
    public async Task Daily_pay_is_that_of_the_salary_in_force_on_the_late_day()
    {
        var seed = await SeedAsync();
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(seed.Employee.Id, seed.Structure.Id, 2000m, new DateOnly(2026, 11, 5)));
        await AddLateAsync(seed.Employee.Id, new DateOnly(2026, 11, 4));
        await AddLateAsync(seed.Employee.Id, new DateOnly(2026, 11, 5));
        await AddRule(Rule() with { Tiers = [new FinePolicyTierDto(1, "PercentOfDailyRate", 50m)] });

        await Generate();

        Assert.Equal([23.81m, 47.62m], (await All()).Select(fine => fine.Amount)); // half of 1000 / 21, half of 2000 / 21
    }

    [Fact]
    public async Task A_preview_rule_shows_fines_and_makes_none_and_off_shows_nothing()
    {
        var seed = await SeedAsync();
        await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule(Rule("Preview"));
        await AddRule(Rule("Off", companyId: seed.Org.Company.Id));
        Assert.Empty((await Generate()).Rows); // the company's own rule wins

        var own = ResultAssert.Succeeded(await host.Get<IFinePolicyHandler>().ListAsync(default))[^1];
        Assert.True((await host.Get<IFinePolicyHandler>().DeleteAsync(own.Id, Requests.Version(own.RowVersion), default)).IsSuccess);
        Assert.Equal("Preview", Assert.Single((await Generate()).Rows).Action);
        Assert.Empty(await All());
    }

    [Fact]
    public async Task Free_days_go_to_the_earliest_days_and_a_waived_day_uses_none()
    {
        var seed = await SeedAsync();
        await AddLateAsync(seed.Employee.Id, Monday.AddDays(-5)); // Wednesday
        await AddLateAsync(seed.Employee.Id, Monday.AddDays(-4));
        await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule(Rule(free: 1));

        Assert.Equal(["Free", "New", "New"], (await Generate()).Rows.Select(row => row.Action));
        var first = (await All())[0];
        ResultAssert.Succeeded(await Fines.WaiveAsync(first.Id, Requests.Version(first.RowVersion), "Flood", default));
        Assert.Equal(["Free", "Unchanged", "Unchanged"], (await Generate()).Rows.Select(row => row.Action));
    }

    [Fact]
    public async Task Pending_fines_follow_the_attendance_and_decided_ones_are_only_reported()
    {
        var seed = await SeedAsync();
        var record = await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule();
        await Generate();
        Assert.True(record.ApplyAdjustment(new TimeOnly(9, 40), null, null, Rules, "ADJ-1").IsSuccess);
        Assert.Equal("Updated", Assert.Single((await Generate()).Rows).Action);
        var fine = Assert.Single(await All());
        Assert.Equal((30m, 40), (fine.Amount, fine.LateMinutes));

        ResultAssert.Succeeded(await Fines.ApproveAsync([fine.Id], default));
        Excuse(record);
        Assert.Equal("Differs", Assert.Single((await Generate()).Rows).Action);
        Assert.Equal("Approved", (await Get(fine.Id)).State);

        ResultAssert.Succeeded(await Fines.ReopenAsync(fine.Id, Requests.Version((await Get(fine.Id)).RowVersion), default));
        Assert.Equal("Removed", Assert.Single((await Generate()).Rows).Action);
        Assert.Empty(await All());
    }

    [Fact]
    public async Task Leave_days_and_days_before_the_rule_are_not_fined()
    {
        var seed = await SeedAsync();
        await AddLateAsync(seed.Employee.Id, Monday);
        await AddLateAsync(seed.Employee.Id, Monday.AddDays(-3));
        await AddLateAsync(seed.Employee.Id, Monday.AddDays(-4));
        host.AddLeave(seed.Employee.Id, 1, Monday, Monday);
        host.AddLeave(seed.Employee.Id, 1, Monday.AddDays(-3), Monday.AddDays(-3), halfDay: true);
        await AddRule(Rule(from: Monday.AddDays(-3)));

        var generated = await Generate();

        Assert.Empty(generated.Rows);
        Assert.Contains("does not say which half", Assert.Single(generated.Notes), StringComparison.Ordinal);
    }

    // ---- Entering and deciding ----

    [Fact]
    public async Task One_person_may_enter_and_approve_but_never_their_own()
    {
        var seed = await SeedAsync();
        var fine = await AddFine(seed.Employee.Id, 20m);
        Assert.Equal(("Approved", "Test User"), ((await Get(fine.Id)).State, (await Get(fine.Id)).DecidedBy));

        var other = await AddFine(seed.Employee.Id, 5m, approve: false);
        host.User.EmployeeId = seed.Employee.Id;
        ResultAssert.Failed(await Fines.CreateAsync(new FineRequest(seed.Employee.Id, uniform.Id, Monday, 1m, "Mine"), default), ErrorType.Conflict);
        ResultAssert.Failed(await Fines.WaiveAsync(other.Id, Requests.Version(other.RowVersion), "Please", default), ErrorType.Conflict);
        var bulk = ResultAssert.Succeeded(await Fines.ApproveAsync([other.Id], default));
        Assert.Equal((0, "Your own fine."), (bulk.Approved, Assert.Single(bulk.Skipped).Reason));
    }

    [Fact]
    public async Task Bulk_approval_leaves_out_disputed_days_and_decided_fines_and_says_why()
    {
        var seed = await SeedAsync();
        var record = await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule();
        await Generate();
        var disputed = Assert.Single(await All());
        host.Repository<AttendanceAdjustment>().Add(AttendanceAdjustment.Create(
            new AttendanceAdjustmentDetails(seed.Employee.Id, Monday, null, null, AttendanceStatus.Present, "Was at a client"), record, false, Monday).Value);
        var done = await AddFine(seed.Employee.Id, 5m);
        var open = await AddFine(seed.Employee.Id, 6m, approve: false);

        var result = ResultAssert.Succeeded(await Fines.ApproveAsync([disputed.Id, done.Id, open.Id], default));

        Assert.Equal(1, result.Approved);
        Assert.Equal([disputed.Id, done.Id], result.Skipped.Select(item => item.Id).Order());
    }

    [Fact]
    public async Task Bad_fines_are_refused_and_decisions_need_a_reason()
    {
        var seed = await SeedAsync();
        ResultAssert.FailedOnField(await Fines.CreateAsync(new FineRequest(seed.Employee.Id, late.Id, Monday, 5m, "x"), default), "fineTypeId");
        ResultAssert.FailedOnField(await Fines.CreateAsync(new FineRequest(seed.Employee.Id, uniform.Id, Monday.AddDays(1), 5m, "x"), default), "date");
        ResultAssert.FailedOnField(await Fines.CreateAsync(new FineRequest(seed.Employee.Id, uniform.Id, Monday, 0m, "x"), default), "amount");
        ResultAssert.FailedOnField(await Fines.CreateAsync(new FineRequest(seed.Employee.Id, uniform.Id, Monday, 5m, " "), default), "reason");
        ResultAssert.FailedOnField(await Fines.CreateAsync(new FineRequest(999, uniform.Id, Monday, 5m, "x"), default), "employeeId");
        var fine = await AddFine(seed.Employee.Id, 5m, approve: false);
        ResultAssert.FailedOnField(await Fines.RejectAsync(fine.Id, Requests.Version(fine.RowVersion), " ", default), "reason");
        ResultAssert.Failed(await Fines.RejectAsync(fine.Id, null, "x", default), ErrorType.Validation);
        ResultAssert.Succeeded(await Fines.RejectAsync(fine.Id, Requests.Version(fine.RowVersion), "Mistake", default));
        Assert.Equal(("Rejected", "Mistake"), ((await Get(fine.Id)).State, (await Get(fine.Id)).DecisionReason));
    }

    [Fact]
    public async Task The_attendance_type_stays_and_a_used_type_cannot_be_deleted()
    {
        var seed = await SeedAsync();
        await AddFine(seed.Employee.Id, 5m);
        var delete = host.Get<IDeleteHandler<FineTypeDto>>();

        ResultAssert.Failed(await delete.HandleAsync(late.Id, Requests.Version(late.RowVersion), default), ErrorType.Conflict);
        ResultAssert.Failed(await delete.HandleAsync(uniform.Id, Requests.Version(uniform.RowVersion), default), ErrorType.Conflict);
    }

    // ---- Payroll ----

    [Fact]
    public async Task Payroll_takes_approved_fines_only_one_line_per_type_and_gives_them_back_with_the_draft()
    {
        var seed = await SeedAsync();
        await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule();
        await Generate();
        var attendance = Assert.Single(await All());
        ResultAssert.Succeeded(await Fines.ApproveAsync([attendance.Id], default));
        await AddFine(seed.Employee.Id, 20m);
        var second = await AddFine(seed.Employee.Id, 25m);
        await AddFine(seed.Employee.Id, 99m, approve: false);

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        var payslip = await PayslipAsync(run.Id);
        Assert.Equal([("FINE-LATE", 10m, "1 fine(s)"), ("FINE-UNIFORM", 45m, "2 fine(s)")], payslip.Deductions.Skip(2).Select(line => (line.Code, line.Amount, line.Basis)));
        Assert.Equal((135.5m, 1014.5m), (payslip.TotalDeductions, payslip.NetSalary));
        Assert.Equal((135.5m, 1014.5m), (run.TotalDeductions, run.TotalNet));
        Assert.Contains("1 fine(s) of this period are still pending", Assert.Single(run.Warnings), StringComparison.Ordinal);
        Assert.Equal(("In payroll", 25m), ((await Get(second.Id)).State, (await Get(second.Id)).Charged));
        ResultAssert.Failed(await Fines.WaiveAsync(second.Id, Requests.Version((await Get(second.Id)).RowVersion), "Too late", default), ErrorType.Conflict);

        ResultAssert.Succeeded(await host.ReturnToDraft(run));
        Assert.Equal("Approved", (await Get(second.Id)).State);
        ResultAssert.Succeeded(await Fines.WaiveAsync(second.Id, Requests.Version((await Get(second.Id)).RowVersion), "Agreed", default));
    }

    [Fact]
    public async Task A_type_without_an_approval_is_not_deducted_and_the_run_says_so()
    {
        var seed = await SeedAsync(approval: null);
        await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule();
        await Generate();
        ResultAssert.Succeeded(await Fines.ApproveAsync([Assert.Single(await All()).Id], default));

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(80.5m, (await PayslipAsync(run.Id)).TotalDeductions);
        Assert.Contains("type LATE were not deducted", Assert.Single(run.Warnings), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(true, "Approved", 350)]
    [InlineData(false, "Deducted", 0)]
    public async Task What_the_limit_leaves_over_is_carried_or_dropped_by_type(bool carryOver, string stateWhenPaid, decimal remaining)
    {
        var seed = await SeedAsync(carryOver);
        await AddRule(Rule(cap: 10m)); // 100 of the basic of 1000
        var fine = await AddFine(seed.Employee.Id, 450m);

        var run = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(180.5m, (await PayslipAsync(run.Id)).TotalDeductions);
        Assert.Equal((100m, remaining), ((await Get(fine.Id)).Charged, (await Get(fine.Id)).Remaining));
        host.User.UserId = 77;
        var approved = ResultAssert.Succeeded(await host.Approve(run));
        ResultAssert.Succeeded(await host.MarkPaid(approved));
        Assert.Equal(stateWhenPaid, (await Get(fine.Id)).State);
    }

    [Fact]
    public async Task Fines_may_pass_half_of_gross_but_never_take_net_pay_below_zero()
    {
        var seed = await SeedAsync();
        await AddFine(seed.Employee.Id, 900m);
        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        Assert.Equal(980.5m, (await PayslipAsync(run.Id)).TotalDeductions); // above half of 1150: no longer a limit
        Assert.Contains(run.Warnings, warning => warning.Contains("more than half of the gross pay", StringComparison.Ordinal));

        var draft = ResultAssert.Succeeded(await host.ReturnToDraft(run));
        await AddFine(seed.Employee.Id, 900m);
        var again = await host.ProcessedAsync(draft);
        Assert.Equal(1150m, (await PayslipAsync(again.Id)).TotalDeductions); // all of gross, net 0
    }

    [Fact]
    public async Task Changed_or_disputed_attendance_blocks_approving_the_run()
    {
        var seed = await SeedAsync();
        var record = await AddLateAsync(seed.Employee.Id, Monday);
        await AddRule();
        await Generate();
        ResultAssert.Succeeded(await Fines.ApproveAsync([Assert.Single(await All()).Id], default));
        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        host.User.UserId = 77;

        host.Repository<AttendanceAdjustment>().Add(AttendanceAdjustment.Create(
            new AttendanceAdjustmentDetails(seed.Employee.Id, Monday, null, null, AttendanceStatus.Present, "Was at a client"), record, false, Monday).Value);
        Assert.Equal("Pending", Assert.Single(ResultAssert.Succeeded(await host.Get<IFineReadHandler>().IssuesAsync(run.Id, default))).Kind);
        Assert.Contains("is undecided", ResultAssert.Failed(await host.Approve(run), ErrorType.Conflict).Message, StringComparison.Ordinal);

        Excuse(record);
        Assert.Contains("changed after the fine", ResultAssert.Failed(await host.Approve(run), ErrorType.Conflict).Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Staff_totals_and_state_totals_agree_with_the_list()
    {
        var seed = await SeedAsync();
        await AddFine(seed.Employee.Id, 20m);
        await AddFine(seed.Employee.Id, 30m, approve: false);
        var reader = host.Get<IFineReadHandler>();

        var staff = Assert.Single(ResultAssert.Succeeded(await reader.StaffAsync(new FineFilter(), null, default)));
        Assert.Equal((2, 1, 50m, 50m), (staff.Count, staff.Pending, staff.Amount, staff.Remaining));
        var totals = ResultAssert.Succeeded(await reader.SummaryAsync(new FineFilter(State: "Pending"), null, default));
        Assert.Equal([("Pending", 30m), ("Approved", 20m)], totals.Where(total => total.Count > 0).Select(total => (total.State, total.Amount)));
        ResultAssert.FailedOnField(await reader.SummaryAsync(new FineFilter(State: "Sometimes"), null, default), "state");
    }

    [Fact]
    public async Task There_is_one_rule_per_scope_and_the_shared_one_stays()
    {
        await AddRule(Rule("Off"));
        var handler = host.Get<IFinePolicyHandler>();
        var shared = Assert.Single(ResultAssert.Succeeded(await handler.ListAsync(default)));

        ResultAssert.FailedOnField(await handler.CreateAsync(Rule("Off"), default), "companyId");
        ResultAssert.FailedOnField(await handler.CreateAsync(Rule("Off", companyId: 999), default), "companyId");
        ResultAssert.Failed(await handler.DeleteAsync(shared.Id, Requests.Version(shared.RowVersion), default), ErrorType.Conflict);
        ResultAssert.Failed(await handler.UpdateAsync(shared.Id, Rule("Sometimes", rowVersion: Requests.Version(shared.RowVersion)), default), ErrorType.Validation);
        ResultAssert.Failed(await handler.UpdateAsync(shared.Id, Rule(), default), ErrorType.Validation); // no row version
    }

    // ---- My fines ----

    private async Task<IReadOnlyList<MyFineDto>> MineAsync() =>
        ResultAssert.Succeeded(await host.Get<IMyFinesHandler>().QueryAsync(0, 50, default)).Items;

    [Fact]
    public async Task Employees_see_only_their_own_fines_and_no_rejected_ones()
    {
        var seed = await SeedAsync();
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        await AddFine(other.Id, 70m);
        await AddFine(seed.Employee.Id, 20m);
        await AddFine(seed.Employee.Id, 30m, Monday.AddDays(-1), approve: false);
        var rejected = await AddFine(seed.Employee.Id, 40m, approve: false);
        ResultAssert.Succeeded(await Fines.RejectAsync(rejected.Id, Requests.Version(rejected.RowVersion), "Mistake", default));

        Assert.Empty(await MineAsync()); // the account has no linked employee
        host.User.EmployeeId = seed.Employee.Id;

        Assert.Equal([("Approved", 20m), ("Pending", 30m)], (await MineAsync()).Select(fine => (fine.State, fine.Amount)));
        Assert.Equal(new MyFineTotalsDto(30m, 20m, 0m), ResultAssert.Succeeded(await host.Get<IMyFinesHandler>().TotalsAsync(default)));
    }

    [Fact]
    public async Task What_an_unapproved_period_takes_is_not_shown_to_the_employee_yet()
    {
        var seed = await SeedAsync(carryOver: true);
        await AddRule(Rule(cap: 10m)); // 100 of the basic of 1000
        await AddFine(seed.Employee.Id, 250m);
        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        var administrator = host.User.EmployeeId;

        async Task<(string State, decimal Deducted, decimal Remaining)> Mine()
        {
            host.User.EmployeeId = seed.Employee.Id;
            var fine = Assert.Single(await MineAsync());
            host.User.EmployeeId = administrator;
            return (fine.State, fine.Deducted, fine.Remaining);
        }

        Assert.Equal(("Approved", 0m, 250m), await Mine());
        host.User.UserId = 77;
        var approved = ResultAssert.Succeeded(await host.Approve(run));
        Assert.Equal(("In payroll", 100m, 150m), await Mine());
        ResultAssert.Succeeded(await host.MarkPaid(approved));
        Assert.Equal(("Approved", 100m, 150m), await Mine()); // the rest is carried over
    }

    // ---- The attendance rules behind the fines ----

    [Fact]
    public async Task A_check_in_after_midnight_belongs_to_the_night_before_and_leaves_the_next_night_free()
    {
        var night = await host.CreateShiftAsync(AttendanceFixtures.NewShift("NIGHT", "Night", new TimeOnly(22, 0), new TimeOnly(6, 0), 45, 10, [0, 1, 2, 3, 4, 5, 6], night: true));
        var seed = await host.SeedPayrollOrgAsync();
        var employee = await host.CreateWorkerAsync(seed, "night.test@example.test", night.Id);
        host.User.EmployeeId = employee.Id;

        var lateRecord = await host.PunchAsync(employee.Id, "CheckIn", 0, 30);
        Assert.Equal((Monday.AddDays(-1), "Late", 150), (lateRecord.Date, lateRecord.Status, lateRecord.LateMinutes));
        Assert.Equal(lateRecord.Id, (await host.PunchAsync(employee.Id, "CheckOut", 6, 0)).Id);
        var tonight = await host.PunchAsync(employee.Id, "CheckIn", 22, 0);
        Assert.Equal((Monday, "Present"), (tonight.Date, tonight.Status));
    }

    [Fact]
    public async Task On_a_rotation_a_working_sunday_is_fined_and_a_day_off_of_the_cycle_is_not()
    {
        var seed = await SeedAsync();
        var shift = await host.CreateShiftAsync(); // Monday to Friday; the rotation ignores its weekdays
        var pattern = ResultAssert.Succeeded(await host.Get<ICreateHandler<Apex.Hrms.Application.Attendance.Rotations.RotationPatternCreateRequest, Apex.Hrms.Application.Attendance.Rotations.RotationPatternDto>>()
            .HandleAsync(new("4ON2OFF", "Four on, two off", "#3f6fd8", "Active", [new(shift.Id, 4), new(null, 2)]), default));
        ResultAssert.Succeeded(await host.Get<Apex.Hrms.Application.Employees.ShiftAssignments.IShiftAssignmentHandler>().HandleAsync(
            new([seed.Employee.Id], null, Monday, pattern.Id, Monday), default));
        await AddLateAsync(seed.Employee.Id, Monday.AddDays(4)); // Friday: a day off of the cycle
        await AddLateAsync(seed.Employee.Id, Monday.AddDays(5)); // Saturday: a day off of the cycle
        await AddLateAsync(seed.Employee.Id, Monday.AddDays(6)); // Sunday: a working day of the cycle
        await AddRule();
        host.Clock.Today = Monday.AddDays(7); // fines are generated up to today

        var row = Assert.Single((await Generate(save: false)).Rows);

        Assert.Equal((Monday.AddDays(6), 20, "New"), (row.Date, row.LateMinutes, row.Action));
    }

    [Fact]
    public async Task An_adjustment_to_present_on_a_day_off_or_half_day_leave_clears_late_minutes()
    {
        var seed = await SeedAsync();
        var record = await AddLateAsync(seed.Employee.Id, Monday, 20, 13);
        Assert.Equal(260, record.LateMinutes);
        record.Rederive(Rules, HalfDayPeriod.Morning);
        Assert.Equal(0, record.LateMinutes);

        Excuse(record);
        Assert.Equal((AttendanceStatus.Present, 0), (record.Status, record.LateMinutes));
        Assert.True(record.ApplyAdjustment(new TimeOnly(11, 0), null, null, Rules, "ADJ-2", AttendanceStatus.Holiday).IsSuccess);
        Assert.Equal((AttendanceStatus.Present, 0), (record.Status, record.LateMinutes));
    }

    private static void Excuse(AttendanceRecord record) =>
        Assert.True(record.ApplyAdjustment(null, null, AttendanceStatus.Present, Rules, "ADJ-1").IsSuccess);
}
