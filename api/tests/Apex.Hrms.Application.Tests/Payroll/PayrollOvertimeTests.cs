using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using static Apex.Hrms.Application.Tests.Fakes.OvertimeFixtures;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// Overtime in payroll runs through the real handlers (docs/modules/overtime-policy.md, section 8). Today is Monday 2026-11-09 at 09:00
/// in the fake clock, so payslips are made at that moment. The figures are fictional.
/// </summary>
public sealed class PayrollOvertimeTests : IDisposable
{
    private static readonly TimeOnly Six = new(18, 0);
    private static readonly DateOnly Nov3 = new(2026, 11, 3);
    private static readonly DateOnly Oct20 = new(2026, 10, 20);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private OvertimeRecord Overtime(int employeeId, DateOnly date, int minutes = 120, DateTime? approvedAt = null, TimeOnly? start = null, DateOnly? decidedOn = null) =>
        host.AddApprovedOvertime(employeeId, date, start ?? Six, (start ?? Six).AddMinutes(minutes), approvedAt, decidedOn);

    private async Task<PayslipDto> PayslipAsync(int runId, int employeeId) =>
        Assert.Single(ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: runId, EmployeeId: employeeId))).Items);

    private async Task<IReadOnlyList<PayslipOvertimeDto>> RowsAsync(int payslipId) =>
        ResultAssert.Succeeded(await host.PayslipOvertime(payslipId));

    private static PayLineDto[] OvertimeLines(PayslipDto payslip) => [.. payslip.Earnings.Where(line => line.Code == "OT")];

    private async Task<PayrollRunDto> ApprovedAsync(PayrollRunDto processed)
    {
        host.User.UserId = 2;
        var approved = ResultAssert.Succeeded(await host.Approve(processed));
        host.User.UserId = 1;
        return approved;
    }

    private async Task<PayrollRunDto> ReloadAsync(PayrollRunDto run) => ResultAssert.Succeeded(await host.GetRun(run.Id));

    /// <summary>October processed and approved at 09:00, then an entry of 20 October approved at 10:00.</summary>
    private async Task<(PayrollSeed Seed, PayrollRunDto October, OvertimeRecord Late)> LateEntryAsync(string lateApproval, DateOnly? decidedOn = null)
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { LateApproval = lateApproval });
        var october = await ApprovedAsync(await host.ProcessedAsync(await host.CreateRunAsync(2026, 10)));
        var late = Overtime(seed.Employee.Id, Oct20, approvedAt: new DateTime(2026, 11, 9, 10, 0, 0, DateTimeKind.Utc), decidedOn: decidedOn ?? new DateOnly(2026, 11, 9));
        return (seed, october, late);
    }

    // ---- What a period pays ----

    [Fact]
    public async Task Only_approved_entries_of_the_period_are_paid_and_the_payslip_holds_how()
    {
        var seed = await host.SeedPayrollAsync();
        var paid = Overtime(seed.Employee.Id, Nov3);
        Overtime(seed.Employee.Id, new DateOnly(2026, 10, 30)); // another period
        Overtime(seed.Employee.Id, new DateOnly(2026, 12, 1));
        ResultAssert.Succeeded(await host.CreateOvertime(seed.Employee.Id, Six, Six.AddHours(3), new DateOnly(2026, 11, 4))); // pending
        var run = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(run);

        var payslip = await PayslipAsync(run.Id, seed.Employee.Id);
        Assert.Equal(120, payslip.OvertimeMinutes);
        Assert.Equal([new PayLineDto("OT", "Overtime pay", 17.86m, "2 h × 5.95 × 1.5")], OvertimeLines(payslip)); // 1000 / (21 x 8) x 2 x 1.5
        Assert.Equal("OT", payslip.Earnings[^1].Code);
        var row = Assert.Single(await RowsAsync(payslip.Id));
        Assert.Equal(
            new PayslipOvertimeDto(paid.Id, "Default", Nov3, "Overtime", "Normal", 120, 120, "Multiplier", 1.5m, 5.9524m, 17.8571m, null),
            row);
        Assert.Empty(processed.Warnings);
        var stored = Assert.Single(host.Repository<Payslip>().Items.Single().Overtime);
        Assert.Equal((1, 1), (stored.SortOrder, stored.EntryRow));
    }

    [Fact]
    public async Task Two_companies_with_different_policies_are_paid_in_one_run()
    {
        var seed = await host.SeedPayrollAsync();
        var company = await host.CreateCompanyAsync("OTH", "Other Company");
        var branch = await host.CreateBranchAsync(company.Id, "MDY");
        var department = await host.CreateDepartmentAsync(company.Id, branch.Id, "OPS");
        var position = await host.CreatePositionAsync(department.Id, seed.Org.Grade.Id, "OPR");
        var other = await host.CreatePayrollEmployeeAsync(new OrgSeed(company, branch, department, position, seed.Org.Grade), "other.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(other.Id, seed.Structure.Id));
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id, "X") with
        {
            DivisorMethod = "FixedDays",
            DivisorValue = 25m,
            Rates = [.. Rates(value: 2m).Where(rate => rate.DayType != "Normal"), new OvertimeRateDto("Normal", 0, 60, "Multiplier", 1.5m), new OvertimeRateDto("Normal", 60, null, "Multiplier", 2m)],
        });
        await host.CreatePolicyAsync(NewPolicy(company.Id, "C") with { DivisorMethod = null, Rates = Rates("FixedPerHour", 1700m) });
        Overtime(seed.Employee.Id, Nov3);
        Overtime(other.Id, Nov3, 150);
        var run = await host.CreateRunAsync();

        await host.ProcessedAsync(run);

        Assert.Equal(
            [new PayLineDto("OT", "Overtime – Normal day", 7.5m, "1 h × 5 × 1.5"), new PayLineDto("OT", "Overtime – Normal day", 10m, "1 h × 5 × 2")],
            OvertimeLines(await PayslipAsync(run.Id, seed.Employee.Id)));
        Assert.Equal([new PayLineDto("OT", "Overtime pay", 4250m, "2.5 h × 1700")], OvertimeLines(await PayslipAsync(run.Id, other.Id)));
    }

    [Fact]
    public async Task A_more_specific_group_overrides_the_company_as_a_whole()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id, "Company") with { DailyCapMinutes = 60, Rates = Rates(value: 3m) });
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id, "Grade") with { JobGradeId = seed.Org.Grade.Id, Rates = Rates(value: 2m) });
        Overtime(seed.Employee.Id, Nov3);
        var run = await host.CreateRunAsync();

        await host.ProcessedAsync(run);

        var payslip = await PayslipAsync(run.Id, seed.Employee.Id);
        Assert.Equal(120, payslip.OvertimeMinutes); // the cap of the company policy is not mixed in
        Assert.Equal("Grade", Assert.Single(await RowsAsync(payslip.Id)).PolicyName);
    }

    [Fact]
    public async Task The_policy_of_the_date_of_the_entry_is_used_after_a_revision()
    {
        var seed = await host.SeedPayrollAsync();
        var policy = await host.DefaultPolicyAsync();
        ResultAssert.Succeeded(await host.RevisePolicy(policy.Id, RevisionOf(policy, new DateOnly(2026, 11, 5))));
        Overtime(seed.Employee.Id, new DateOnly(2026, 11, 4));
        Overtime(seed.Employee.Id, new DateOnly(2026, 11, 5));
        var run = await host.CreateRunAsync();

        await host.ProcessedAsync(run);

        Assert.Equal(
            ["Default", "Revised overtime"],
            (await RowsAsync((await PayslipAsync(run.Id, seed.Employee.Id)).Id)).Select(row => row.PolicyName));
    }

    [Fact]
    public async Task Someone_above_the_salary_limit_gets_a_none_row_and_no_warning_that_would_reveal_the_salary()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { MaxBasicSalary = 999.99m });
        Overtime(seed.Employee.Id, Nov3);
        var run = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(run);

        Assert.Empty(processed.Warnings);
        var row = Assert.Single(await RowsAsync((await PayslipAsync(run.Id, seed.Employee.Id)).Id));
        Assert.Equal(("None", "Basic salary is above the policy limit."), (row.Kind, row.Note));
    }

    [Fact]
    public async Task Someone_who_is_not_eligible_gets_a_none_row_and_a_warning_without_amounts()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { IsEligible = false });
        Overtime(seed.Employee.Id, Nov3);
        Overtime(seed.Employee.Id, Nov3.AddDays(1), 30);
        var run = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(run);

        Assert.Equal([$"{seed.Employee.EmployeeCode}: 150 approved overtime minutes were not paid (not eligible)."], processed.Warnings);
        var payslip = await PayslipAsync(run.Id, seed.Employee.Id);
        Assert.Equal(0, payslip.OvertimeMinutes);
        Assert.Empty(OvertimeLines(payslip));
        Assert.Equal(["None", "None"], (await RowsAsync(payslip.Id)).Select(row => row.Kind));
        Assert.Equal(1150m, payslip.GrossSalary);
    }

    [Fact]
    public async Task Entries_outside_the_employment_dates_are_left_out_with_a_warning()
    {
        var seed = await host.SeedPayrollAsync();
        var joiner = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test", joined: new DateOnly(2026, 11, 5));
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(joiner.Id, seed.Structure.Id, from: new DateOnly(2026, 11, 5)));
        var left = await host.CreatePayrollEmployeeAsync(seed.Org, "left.test@example.test");
        ResultAssert.Succeeded(await host.Command<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(left.Id, Requests.Version(left.RowVersion), new DateOnly(2026, 10, 31), "Resigned")));
        Overtime(joiner.Id, Nov3);
        Overtime(joiner.Id, new DateOnly(2026, 11, 6));
        Overtime(left.Id, Nov3);
        var run = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(run);

        Assert.Equal(
            [
                $"{joiner.EmployeeCode}: 1 overtime entries outside the employment dates were left out.",
                $"{left.EmployeeCode}: 1 overtime entries outside the employment dates were left out.",
            ],
            processed.Warnings);
        Assert.Equal(120, (await PayslipAsync(run.Id, joiner.Id)).OvertimeMinutes);
    }

    [Fact]
    public async Task Entries_left_out_are_mentioned_for_people_skipped_without_a_salary_and_for_people_paid_in_cash()
    {
        var seed = await host.SeedPayrollAsync();
        var noSalary = await host.CreatePayrollEmployeeAsync(seed.Org, "nosalary.test@example.test", joined: new DateOnly(2026, 11, 5));
        var noBank = await host.CreatePayrollEmployeeAsync(seed.Org, "nobank.test@example.test", joined: new DateOnly(2026, 11, 5), withBank: false, paymentMethod: "Cash");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(noBank.Id, seed.Structure.Id, from: new DateOnly(2026, 11, 5)));
        Overtime(noSalary.Id, Nov3);
        Overtime(noBank.Id, Nov3);

        var processed = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal(
            [
                $"{noSalary.EmployeeCode} has no salary assignment and was skipped.",
                $"{noSalary.EmployeeCode}: 1 overtime entries outside the employment dates were left out.",
                $"{noBank.EmployeeCode}: 1 overtime entries outside the employment dates were left out.",
                "1 payslip is paid in cash (payment method Cash, or no usable bank account).",
            ],
            processed.Warnings);
    }

    [Fact]
    public async Task Punches_decide_the_minutes_when_the_policy_says_so()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { MinutesSource = "LowerOfApprovedAndActual" });
        Overtime(seed.Employee.Id, Nov3, 180);
        Overtime(seed.Employee.Id, Nov3.AddDays(1));
        Overtime(seed.Employee.Id, Nov3.AddDays(2), start: new TimeOnly(0, 30)); // inside the night shift of the day before
        AddPunches(seed.Employee.Id, Nov3, new TimeOnly(9, 0), new TimeOnly(20, 15));
        AddPunches(seed.Employee.Id, Nov3.AddDays(1), new TimeOnly(22, 0), new TimeOnly(2, 0));
        var run = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(run);

        Assert.Equal([$"{seed.Employee.EmployeeCode}: 1 overtime entries have no matching punches and were not paid."], processed.Warnings);
        var payslip = await PayslipAsync(run.Id, seed.Employee.Id);
        Assert.Equal(135 + 90, payslip.OvertimeMinutes);
        Assert.Equal(
            [(135, "Reduced to the punched time."), (0, "No matching punches."), (90, "Reduced to the punched time.")],
            (await RowsAsync(payslip.Id)).Select(row => (row.Minutes, row.Note!)));
    }

    private void AddPunches(int employeeId, DateOnly date, TimeOnly checkIn, TimeOnly checkOut)
    {
        var record = AttendanceRecord.Open(employeeId, date, null, AttendanceStatus.Present);
        var shift = new ShiftRules(new TimeOnly(9, 0), new TimeOnly(18, 0), 60, 15, false);
        Assert.True(record.ApplyAdjustment(checkIn, checkOut, null, shift, "ADJ-0001").IsSuccess);
        host.Repository<AttendanceRecord>().Add(record);
    }

    [Fact]
    public async Task A_rest_day_follows_the_shift_in_force_on_the_date_and_a_holiday_wins()
    {
        var seed = await host.SeedPayrollAsync();
        var weekdays = await host.CreateShiftAsync(AttendanceFixtures.NewShift("WKD", "Weekdays", workDays: [1, 2, 3, 4, 5]));
        var sundays = await host.CreateShiftAsync(AttendanceFixtures.NewShift("SUN", "Sunday to Thursday", workDays: [0, 1, 2, 3, 4]));
        foreach (var (date, shift) in new[] { (new DateOnly(2026, 11, 1), weekdays), (new DateOnly(2026, 11, 5), sundays) })
        {
            host.Clock.Today = date;
            ResultAssert.Succeeded(await host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([seed.Employee.Id], shift.Id, date), default));
        }

        host.Clock.Today = new DateOnly(2026, 11, 9);
        host.AddHoliday(new DateOnly(2026, 11, 2), "Public");
        host.AddHoliday(new DateOnly(2026, 11, 3), "Company", seed.Org.Company.Id);
        host.AddHoliday(new DateOnly(2026, 11, 4), "Another company", seed.Org.Company.Id + 100);
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with
        {
            Rates = [new("Normal", 0, null, "Multiplier", 1m), new("RestDay", 0, null, "Multiplier", 2m), new("PublicHoliday", 0, null, "Multiplier", 3m), new("CompanyHoliday", 0, null, "Multiplier", 2.5m)],
        });
        foreach (var day in new[] { 1, 2, 3, 4, 6, 8 })
        {
            Overtime(seed.Employee.Id, new DateOnly(2026, 11, day), 60);
        }

        var run = await host.CreateRunAsync();
        await host.ProcessedAsync(run);

        // Sunday the 1st is off under the first shift; Friday the 6th is off and Sunday the 8th worked under the second.
        Assert.Equal(
            ["RestDay", "PublicHoliday", "CompanyHoliday", "Normal", "RestDay", "Normal"],
            (await RowsAsync((await PayslipAsync(run.Id, seed.Employee.Id)).Id)).Select(row => row.DayType));
    }

    [Fact]
    public async Task A_cap_counts_what_earlier_payslips_paid_in_the_week_but_not_their_night_premium()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with
        {
            WeeklyCapMinutes = 180,
            NightStart = new TimeOnly(19, 0),
            NightEnd = new TimeOnly(5, 0),
            NightRateType = "Multiplier",
            NightRateValue = 0.5m,
        });
        Overtime(seed.Employee.Id, new DateOnly(2026, 10, 29)); // Thursday, 60 minutes of it at night
        var october = await host.CreateRunAsync(2026, 10);
        await ApprovedAsync(await host.ProcessedAsync(october));
        Overtime(seed.Employee.Id, new DateOnly(2026, 11, 1)); // Sunday of the same week
        Overtime(seed.Employee.Id, new DateOnly(2026, 11, 2)); // Monday, the next week
        var november = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(november);

        Assert.Equal([$"{seed.Employee.EmployeeCode}: 60 approved overtime minutes over a cap were not paid."], processed.Warnings);
        var payslip = await PayslipAsync(november.Id, seed.Employee.Id);
        Assert.Equal(60 + 120, payslip.OvertimeMinutes);
        Assert.Equal([1, 1, 2], host.Repository<Payslip>().Items.Single(item => item.Id == payslip.Id).Overtime.Select(row => (int)row.EntryRow));
        Assert.Equal(["Over the weekly cap.", null, null], (await RowsAsync(payslip.Id)).Select(row => row.Note));
    }

    [Fact]
    public async Task A_month_without_working_days_has_no_hourly_rate()
    {
        var seed = await host.SeedPayrollAsync();
        host.Week.Days.UnionWith(Enum.GetValues<DayOfWeek>());
        Overtime(seed.Employee.Id, Nov3);
        var run = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(run);

        Assert.Equal([$"{seed.Employee.EmployeeCode}: overtime has no hourly rate because the month has no working days."], processed.Warnings);
        Assert.Equal("The month has no working days.", Assert.Single(await RowsAsync((await PayslipAsync(run.Id, seed.Employee.Id)).Id)).Note);
    }

    [Fact]
    public async Task Without_a_policy_for_everyone_processing_is_a_conflict()
    {
        await host.SeedPayrollAsync();
        host.RemoveEveryPolicy();
        var run = await host.CreateRunAsync();

        ResultAssert.Failed(await host.Process(run), ErrorType.Conflict, "There is no overtime policy for everyone. Add one first.");
        Assert.Empty(host.Repository<Payslip>().Items);
    }

    [Fact]
    public async Task An_entry_before_the_first_policy_for_everyone_is_a_conflict_that_names_the_date()
    {
        var seed = await host.SeedPayrollAsync();
        host.RemoveEveryPolicy();
        await host.CreatePolicyAsync(NewPolicy(null) with { EffectiveFrom = new DateOnly(2026, 11, 10) });
        Overtime(seed.Employee.Id, Nov3);

        var error = ResultAssert.Failed(await host.Process(await host.CreateRunAsync()), ErrorType.Conflict);

        Assert.Equal("No overtime policy for everyone is in force on 2026-11-03. Add one first.", error.Message);
    }

    [Fact]
    public async Task Pay_the_table_cannot_hold_is_a_conflict_instead_of_a_database_error()
    {
        var seed = await host.SeedPayrollAsync();
        var fixedComponent = await host.CreateComponentAsync(PayrollFixtures.NewComponent("BIG", "Big", "Earning", "Fixed", 1_000_000_000_000_000m));
        var structure = await host.CreateStructureAsync(PayrollFixtures.NewStructure("BIGS", "Big structure", fixedComponent.Id));
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(seed.Employee.Id, structure.Id, from: new DateOnly(2026, 11, 1)));
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { BaseType = "BasicPlusComponents", ComponentIds = [fixedComponent.Id], HoursPerDay = 0.01m, Rates = Rates(value: 100m) });
        Overtime(seed.Employee.Id, Nov3);

        var error = ResultAssert.Failed(await host.Process(await host.CreateRunAsync()), ErrorType.Conflict);

        Assert.Equal($"{seed.Employee.EmployeeCode}: the overtime pay is too large to store. Check the overtime policy.", error.Message);
    }

    // ---- Late approvals ----

    [Fact]
    public async Task A_late_approval_is_paid_in_the_next_period_at_the_values_of_its_own_month()
    {
        var (seed, october, late) = await LateEntryAsync("NextPeriod");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(seed.Employee.Id, seed.Structure.Id, 2000m, new DateOnly(2026, 11, 1)));
        Overtime(seed.Employee.Id, Nov3);
        var november = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(november);

        Assert.Equal([$"{seed.Employee.EmployeeCode}: 1 overtime entries of earlier periods are paid in this run."], processed.Warnings);
        var payslip = await PayslipAsync(november.Id, seed.Employee.Id);
        Assert.Equal(240, payslip.OvertimeMinutes);

        // October: 1000 over 22 working days; November: 2000 over 21.
        Assert.Equal(
            [new PayLineDto("OT", "Overtime pay", 17.05m, "2 h × 5.68 × 1.5"), new PayLineDto("OT", "Overtime pay", 35.71m, "2 h × 11.9 × 1.5")],
            OvertimeLines(payslip));
        Assert.Equal([late.Id], (await RowsAsync(payslip.Id)).Where(row => row.Date == Oct20).Select(row => row.OvertimeRecordId));
        Assert.Empty(OvertimeLines(await PayslipAsync(october.Id, seed.Employee.Id)));
    }

    [Fact]
    public async Task An_excluded_late_approval_is_not_paid_and_mentioned()
    {
        var (seed, _, _) = await LateEntryAsync("Exclude");
        var november = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(november);

        Assert.Equal([$"{seed.Employee.EmployeeCode}: 1 overtime entries approved after their period was processed were not paid."], processed.Warnings);
        Assert.Empty(await RowsAsync((await PayslipAsync(november.Id, seed.Employee.Id)).Id));
    }

    [Fact]
    public async Task A_late_approval_decided_before_the_earlier_run_was_processed_is_not_mentioned()
    {
        // October was processed on 9 November.
        await LateEntryAsync("Exclude", decidedOn: new DateOnly(2026, 11, 8));

        Assert.Empty((await host.ProcessedAsync(await host.CreateRunAsync())).Warnings);
    }

    /// <summary>June processed on 25 June; the entry of 10 June approved on 28 June; July processed on 25 July and August on 25 August.</summary>
    private async Task<(string Code, PayrollRunDto July, PayrollRunDto August)> MentionedOnceAsync(Func<PayrollSeed, Task>? beforeJuly = null)
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { EffectiveFrom = new DateOnly(2020, 1, 1) });
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "stays.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(other.Id, seed.Structure.Id));

        async Task<PayrollRunDto> RunAsync(int month)
        {
            host.Clock.Today = new DateOnly(2026, month, 25);
            return await ApprovedAsync(await host.ProcessedAsync(await host.CreateRunAsync(2026, month)));
        }

        await RunAsync(6);
        Overtime(
            seed.Employee.Id,
            new DateOnly(2026, 6, 10),
            approvedAt: new DateTime(2026, 6, 28, 10, 0, 0, DateTimeKind.Utc),
            decidedOn: new DateOnly(2026, 6, 28));
        host.Clock.Today = new DateOnly(2026, 6, 28);
        if (beforeJuly is not null)
        {
            await beforeJuly(seed);
        }

        return (seed.Employee.EmployeeCode, await RunAsync(7), await RunAsync(8));
    }

    private async Task LeaveAsync(EmployeeDto employee, DateOnly exit)
    {
        var current = ResultAssert.Succeeded(await host.GetEmployee(employee.Id));
        ResultAssert.Succeeded(await host.Command<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(current.Id, Requests.Version(current.RowVersion), exit, "Resigned")));
    }

    [Fact]
    public async Task An_excluded_late_approval_decided_before_the_next_period_began_is_mentioned_by_the_next_run_only()
    {
        var (code, july, august) = await MentionedOnceAsync();

        Assert.Equal([$"{code}: 1 overtime entries approved after their period was processed were not paid."], july.Warnings);
        Assert.Empty(august.Warnings);
    }

    [Fact]
    public async Task A_leavers_late_approval_is_mentioned_by_the_next_run_only()
    {
        var (code, july, august) = await MentionedOnceAsync(seed => LeaveAsync(seed.Employee, new DateOnly(2026, 6, 20)));

        Assert.Equal([$"{code}: 1 overtime entries approved after their period was processed were not paid."], july.Warnings);
        Assert.Empty(august.Warnings);
    }

    [Fact]
    public async Task A_late_approval_outside_the_employment_is_mentioned_by_the_next_run_only()
    {
        var (code, july, august) = await MentionedOnceAsync(seed => LeaveAsync(seed.Employee, new DateOnly(2026, 6, 5)));

        Assert.Equal([$"{code}: 1 overtime entries outside the employment dates were left out."], july.Warnings);
        Assert.Empty(august.Warnings);
    }

    [Fact]
    public async Task What_is_not_late_is_not_paid_late()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { LateApproval = "NextPeriod" });
        var before = new DateTime(2026, 11, 9, 8, 0, 0, DateTimeKind.Utc);
        var after = new DateTime(2026, 11, 9, 10, 0, 0, DateTimeKind.Utc);
        var onTime = Overtime(seed.Employee.Id, Oct20, approvedAt: before);
        await ApprovedAsync(await host.ProcessedAsync(await host.CreateRunAsync(2026, 10)));
        Overtime(seed.Employee.Id, new DateOnly(2026, 9, 15), approvedAt: after); // no payslip for September
        Overtime(seed.Employee.Id, new DateOnly(2025, 10, 31), approvedAt: after); // more than 12 months back
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "nopay.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(other.Id, seed.Structure.Id, from: new DateOnly(2026, 11, 1)));
        Overtime(other.Id, Oct20, approvedAt: after); // had no payslip in October
        var november = await host.CreateRunAsync();

        var processed = await host.ProcessedAsync(november);

        Assert.Empty(processed.Warnings);
        Assert.Empty(OvertimeLines(await PayslipAsync(november.Id, seed.Employee.Id)));
        Assert.Empty(OvertimeLines(await PayslipAsync(november.Id, other.Id)));
        Assert.Equal(1, host.Repository<Payslip>().Items.SelectMany(payslip => payslip.Overtime).Count(row => row.OvertimeRecordId == onTime.Id));
    }

    [Fact]
    public async Task A_late_approval_of_someone_who_left_before_the_period_is_mentioned()
    {
        var (seed, _, _) = await LateEntryAsync("NextPeriod");
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "stays.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(other.Id, seed.Structure.Id));
        var current = ResultAssert.Succeeded(await host.GetEmployee(seed.Employee.Id));
        ResultAssert.Succeeded(await host.Command<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(current.Id, Requests.Version(current.RowVersion), new DateOnly(2026, 10, 31), "Resigned")));

        var processed = await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal([$"{seed.Employee.EmployeeCode}: 1 overtime entries approved after their period was processed were not paid."], processed.Warnings);
    }

    // ---- One payslip per entry ----

    [Fact]
    public async Task A_run_does_not_return_to_draft_while_a_later_run_holds_its_overtime()
    {
        var (seed, october, late) = await LateEntryAsync("NextPeriod");
        var november = await host.ProcessedAsync(await host.CreateRunAsync());

        ResultAssert.Failed(
            await host.ReturnToDraft(await ReloadAsync(october)),
            ErrorType.Conflict,
            "November 2026 holds overtime of October 2026. Return November 2026 to draft first.");
        Assert.Equal("Approved", (await ReloadAsync(october)).Status);

        // November first, then October: the entry goes back to its own month and November does not pay it again.
        ResultAssert.Succeeded(await host.ReturnToDraft(november));
        var draft = ResultAssert.Succeeded(await host.ReturnToDraft(await ReloadAsync(october)));
        await ApprovedAsync(await host.ProcessedAsync(draft));
        await host.ProcessedAsync(await ReloadAsync(november));

        Assert.Equal([late.Id], (await RowsAsync((await PayslipAsync(october.Id, seed.Employee.Id)).Id)).Select(row => row.OvertimeRecordId));
        Assert.Empty(await RowsAsync((await PayslipAsync(november.Id, seed.Employee.Id)).Id));
    }

    [Fact]
    public async Task A_paid_later_run_keeps_the_earlier_one_from_returning_at_all()
    {
        var (_, october, _) = await LateEntryAsync("NextPeriod");
        var november = await ApprovedAsync(await host.ProcessedAsync(await host.CreateRunAsync()));
        ResultAssert.Succeeded(await host.MarkPaid(november));

        ResultAssert.Failed(
            await host.ReturnToDraft(await ReloadAsync(october)),
            ErrorType.Conflict,
            "November 2026 is paid and holds overtime of October 2026, so October 2026 cannot return to draft any more.");
    }

    [Fact]
    public async Task A_later_run_without_overtime_of_the_period_does_not_stand_in_the_way()
    {
        var (_, october, _) = await LateEntryAsync("Exclude");
        await host.ProcessedAsync(await host.CreateRunAsync());

        Assert.Equal("Draft", ResultAssert.Succeeded(await host.ReturnToDraft(await ReloadAsync(october))).Status);
    }

    [Fact]
    public async Task Returning_to_draft_and_processing_again_pays_a_late_entry_once()
    {
        var (seed, _, late) = await LateEntryAsync("NextPeriod");
        var november = await host.ProcessedAsync(await host.CreateRunAsync());

        var again = await host.ProcessedAsync(ResultAssert.Succeeded(await host.ReturnToDraft(november)));

        Assert.All(again.Warnings, warning => Assert.EndsWith("1 overtime entries of earlier periods are paid in this run.", warning, StringComparison.Ordinal));
        Assert.Equal(120, (await PayslipAsync(november.Id, seed.Employee.Id)).OvertimeMinutes);
        Assert.Equal(1, host.Repository<Payslip>().Items.SelectMany(payslip => payslip.Overtime).Count(row => row.OvertimeRecordId == late.Id));
    }

    [Fact]
    public async Task An_entry_on_a_payslip_of_another_run_is_not_paid_again_in_its_own_period()
    {
        var (seed, october, late) = await LateEntryAsync("NextPeriod");
        await host.ProcessedAsync(await host.CreateRunAsync());

        // Whatever brought October back to draft (the API refuses it), processing it again must not pay the entry twice.
        host.Repository<Payslip>().Remove(host.Repository<Payslip>().Items.Single(payslip => payslip.PayrollRunId == october.Id));
        Assert.True(host.Repository<PayrollRun>().Items.Single(run => run.Id == october.Id).ReturnToDraft().IsSuccess);
        await host.ProcessedAsync(await ReloadAsync(october));

        Assert.Equal(0, (await PayslipAsync(october.Id, seed.Employee.Id)).OvertimeMinutes);
        Assert.Equal(1, host.Repository<Payslip>().Items.SelectMany(payslip => payslip.Overtime).Count(row => row.OvertimeRecordId == late.Id));
    }

    [Fact]
    public async Task A_payslip_holds_only_entries_of_its_own_employee()
    {
        var seed = await host.SeedPayrollAsync();
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(other.Id, seed.Structure.Id));
        Overtime(seed.Employee.Id, Nov3);
        Overtime(other.Id, Nov3, 60);
        Overtime(other.Id, Nov3.AddDays(1), 60);
        await host.ProcessedAsync(await host.CreateRunAsync());

        var owner = host.Repository<OvertimeRecord>().Items.ToDictionary(record => record.Id, record => record.EmployeeId);
        Assert.All(host.Repository<Payslip>().Items, payslip => Assert.All(payslip.Overtime, row => Assert.Equal(payslip.EmployeeId, owner[row.OvertimeRecordId])));
        Assert.Equal([1, 2], host.Repository<Payslip>().Items.Select(payslip => payslip.Overtime.Count));
    }

    // ---- One at a time ----

    [Fact]
    public async Task Processing_returning_and_deciding_run_under_the_overtime_lock()
    {
        var seed = await host.SeedPayrollAsync();
        var request = ResultAssert.Succeeded(await host.CreateOvertime(seed.Employee.Id, Six, Six.AddHours(1), new DateOnly(2026, 11, 4)));
        var run = await host.CreateRunAsync();
        Assert.DoesNotContain(LockName, host.UnitOfWork.TransactionLocks);

        ResultAssert.Succeeded(await host.ApproveOvertime(request));
        var processed = await host.ProcessedAsync(run);
        var draft = ResultAssert.Succeeded(await host.ReturnToDraft(processed));
        Assert.Equal([LockName, LockName, LockName], host.UnitOfWork.TransactionLocks);
        Assert.Equal(3, host.UnitOfWork.Commits);

        var another = ResultAssert.Succeeded(await host.CreateOvertime(seed.Employee.Id, Six, Six.AddHours(1), new DateOnly(2026, 11, 5)));
        host.UnitOfWork.HeldElsewhere.Add(LockName);
        ResultAssert.Failed(await host.Process(draft), ErrorType.Conflict);
        ResultAssert.Failed(await host.ReturnToDraft(draft), ErrorType.Conflict);
        ResultAssert.Failed(await host.ApproveOvertime(another), ErrorType.Conflict);
        ResultAssert.Failed(await host.RejectOvertime(another), ErrorType.Conflict);
        Assert.Equal("Draft", (await ReloadAsync(draft)).Status);
    }

    [Fact]
    public async Task What_another_request_approved_before_the_lock_was_granted_is_paid()
    {
        var seed = await host.SeedPayrollAsync();
        var run = await host.CreateRunAsync();
        host.UnitOfWork.OnBeginTransaction = _ => Overtime(seed.Employee.Id, Nov3);

        await host.ProcessedAsync(run);

        Assert.Equal(120, (await PayslipAsync(run.Id, seed.Employee.Id)).OvertimeMinutes);
    }

    // ---- Separation of duties ----

    private const string PolicyAuthor = "You set an overtime policy this payroll uses, so someone else must approve it.";

    /// <summary>Who the database says created and last changed the policy (the audit interceptor writes it there).</summary>
    private void SetAuthors(int policyId, int? createdBy, int? modifiedBy)
    {
        var policy = host.Repository<OvertimePolicy>().Items.Single(item => item.Id == policyId);
        typeof(AuditedEntity).GetProperty(nameof(AuditedEntity.CreatedByUserId))!.SetValue(policy, createdBy);
        typeof(AuditedEntity).GetProperty(nameof(AuditedEntity.ModifiedByUserId))!.SetValue(policy, modifiedBy);
    }

    private Task<Result<PayrollRunDto>> ApproveAsAsync(int userId, PayrollRunDto run)
    {
        host.User.UserId = userId;
        return host.Approve(run);
    }

    /// <summary>A run processed by user 1 whose only overtime entry is under a policy of the company.</summary>
    private async Task<(OvertimePolicyDto Policy, PayrollRunDto Run)> RunWithPolicyAsync(bool isEligible = true)
    {
        var seed = await host.SeedPayrollAsync();
        var policy = await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id) with { IsEligible = isEligible });
        Overtime(seed.Employee.Id, Nov3);
        return (policy, await host.ProcessedAsync(await host.CreateRunAsync()));
    }

    [Theory]
    [InlineData(2, 9)]
    [InlineData(9, 2)]
    [InlineData(2, 2)]
    public async Task Whoever_created_or_last_changed_a_used_policy_does_not_approve_the_run(int createdBy, int modifiedBy)
    {
        var (policy, run) = await RunWithPolicyAsync();
        SetAuthors(policy.Id, createdBy, modifiedBy);

        ResultAssert.Failed(await ApproveAsAsync(2, run), ErrorType.Conflict, PolicyAuthor);

        var current = await ReloadAsync(run);
        Assert.Equal("Pending Approval", current.Status);
        Assert.Null(current.ApprovedBy);
        Assert.Equal("Approved", ResultAssert.Succeeded(await ApproveAsAsync(3, current)).Status);
    }

    [Fact]
    public async Task A_policy_under_which_an_entry_pays_nothing_counts_as_used()
    {
        var (policy, run) = await RunWithPolicyAsync(isEligible: false);
        Assert.Equal([OvertimeRowKind.None], host.Repository<Payslip>().Items.SelectMany(payslip => payslip.Overtime).Select(row => row.Kind));
        SetAuthors(policy.Id, 2, 2);

        ResultAssert.Failed(await ApproveAsAsync(2, run), ErrorType.Conflict, PolicyAuthor);
    }

    [Fact]
    public async Task The_seeded_policy_without_an_author_stops_nobody()
    {
        var seed = await host.SeedPayrollAsync();
        Overtime(seed.Employee.Id, Nov3);
        var run = await host.ProcessedAsync(await host.CreateRunAsync());
        SetAuthors((await host.DefaultPolicyAsync()).Id, null, null);

        Assert.Equal("Approved", ResultAssert.Succeeded(await ApproveAsAsync(2, run)).Status);
    }

    [Fact]
    public async Task A_policy_the_run_did_not_use_or_of_another_user_stops_nobody()
    {
        var (used, run) = await RunWithPolicyAsync();
        var unused = await host.CreatePolicyAsync(NewPolicy(null, "Interns") with { EmploymentType = "Intern" });
        SetAuthors(used.Id, 9, 9);
        SetAuthors(unused.Id, 2, 2);

        Assert.Equal("Approved", ResultAssert.Succeeded(await ApproveAsAsync(2, run)).Status);
    }

    [Fact]
    public async Task A_policy_only_another_run_used_stops_nobody()
    {
        var (seed, october, _) = await LateEntryAsync("Exclude");
        Assert.Equal("Approved", october.Status);
        var policy = (await host.PoliciesAsync()).Single(item => item.CompanyId == seed.Org.Company.Id);
        var november = await host.ProcessedAsync(await host.CreateRunAsync()); // the late entry is not on its payslips
        SetAuthors(policy.Id, 2, 2);

        Assert.Equal("Approved", ResultAssert.Succeeded(await ApproveAsAsync(2, november)).Status);
    }

    [Fact]
    public async Task The_status_and_the_processor_rule_come_first()
    {
        var (policy, run) = await RunWithPolicyAsync();
        SetAuthors(policy.Id, 1, 1);

        ResultAssert.Failed(
            await ApproveAsAsync(1, run),
            ErrorType.Conflict,
            "You processed this payroll period, so you cannot approve it. Another approver must do it.");

        var approved = ResultAssert.Succeeded(await ApproveAsAsync(3, await ReloadAsync(run)));
        ResultAssert.Failed(
            await ApproveAsAsync(1, approved),
            ErrorType.Conflict,
            "Only a period pending approval can be approved (this one is Approved).");
    }

    // ---- Who sees the details ----

    [Fact]
    public async Task The_overtime_details_follow_the_payslip_scope()
    {
        var seed = await host.SeedPayrollAsync();
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(other.Id, seed.Structure.Id));
        Overtime(seed.Employee.Id, Nov3);
        Overtime(other.Id, Nov3);
        var run = await host.CreateRunAsync();
        await host.ProcessedAsync(run);
        var own = await PayslipAsync(run.Id, seed.Employee.Id);
        var theirs = await PayslipAsync(run.Id, other.Id);
        host.User.EmployeeId = seed.Employee.Id;
        host.Permissions.Only("payroll:View", "employees:View", "employees:Edit");

        Assert.Single(await RowsAsync(own.Id));
        ResultAssert.Failed(await host.PayslipOvertime(theirs.Id), ErrorType.NotFound);
        ResultAssert.Failed(await host.PayslipOvertime(9999), ErrorType.NotFound);

        host.Permissions.Only("payroll:View", "payroll:Approve");
        Assert.Single(await RowsAsync(theirs.Id));
    }

    [Fact]
    public async Task An_employee_sees_the_details_of_their_own_released_payslips_only()
    {
        var seed = await host.SeedPayrollAsync();
        var other = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(other.Id, seed.Structure.Id));
        Overtime(seed.Employee.Id, Nov3);
        var run = await host.CreateRunAsync();
        var processed = await host.ProcessedAsync(run);
        var own = await PayslipAsync(run.Id, seed.Employee.Id);
        var theirs = await PayslipAsync(run.Id, other.Id);
        var mine = host.Get<IMyPayslipsHandler>();
        host.User.EmployeeId = seed.Employee.Id;

        ResultAssert.Failed(await mine.OvertimeAsync(own.Id, default), ErrorType.NotFound); // still pending approval
        await ApprovedAsync(processed);
        host.Permissions.Only("dashboard:View");

        Assert.Equal(120, Assert.Single(ResultAssert.Succeeded(await mine.OvertimeAsync(own.Id, default))).Minutes);
        ResultAssert.Failed(await mine.OvertimeAsync(theirs.Id, default), ErrorType.NotFound);
        host.User.EmployeeId = null;
        ResultAssert.Failed(await mine.OvertimeAsync(own.Id, default), ErrorType.NotFound);
    }
}
