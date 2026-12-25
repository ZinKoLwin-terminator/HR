using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.Application.Payroll.Absences;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// The absence deduction through payroll processing and the rule handler. Today is Monday 2026-11-09; October 2026 has 22 weekdays and
/// the seeded employee (basic 1000, no shift) follows the business week, so a fixed divisor of 30 makes an absent day cost 33.33. The
/// absent days are those of the attendance bonus count. All figures and people are fictional.
/// </summary>
public sealed class AbsenceDeductionTests : IDisposable
{
    private static readonly DateOnly October = new(2026, 10, 1);
    private static readonly ShiftRules Rules = new(new(9, 0), new(18, 0), 60, 15, false);

    private readonly TestHost host = new();
    private PayrollSeed seed = null!;

    public void Dispose() => host.Dispose();

    private IAbsenceDeductionPolicyHandler Policies => host.Get<IAbsenceDeductionPolicyHandler>();

    private static AbsenceDeductionPolicyRequest Rule(
        int? companyId = null,
        bool active = true,
        DateOnly? from = null,
        string method = "FixedDays",
        int? days = 30,
        string? rowVersion = null) => new(companyId, active, from ?? October, method, days, rowVersion);

    private async Task SeedAsync(AbsenceDeductionPolicyRequest? rule = null)
    {
        seed = await host.SeedPayrollAsync();
        if (rule is not null)
        {
            ResultAssert.Succeeded(await Policies.CreateAsync(rule, default));
        }
    }

    /// <summary>A record with a check-in and a check-out on every weekday of October from <paramref name="fromDay"/>, except <paramref name="except"/>.</summary>
    private void WorkedOctober(int employeeId, int fromDay = 1, params int[] except)
    {
        for (var date = October.AddDays(fromDay - 1); date.Month == 10; date = date.AddDays(1))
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

    private async Task<(PayrollRunDto Run, IReadOnlyList<PayslipDto> Payslips)> ProcessAsync(int month = 10)
    {
        var run = await host.ProcessedAsync(await host.CreateRunAsync(month: month));
        return (run, ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: run.Id))).Items);
    }

    private async Task<PayslipDto> OnlyPayslipAsync(int month = 10) => Assert.Single((await ProcessAsync(month)).Payslips);

    private static PayLineDto? Absence(PayslipDto payslip) => payslip.Deductions.SingleOrDefault(line => line.Code == "ABS");

    // ---- Processing ----

    [Fact]
    public async Task Absent_days_are_deducted_at_the_basic_over_the_divisor_after_the_other_deductions()
    {
        await SeedAsync(Rule());
        WorkedOctober(seed.Employee.Id, except: [14, 15]);

        var payslip = await OnlyPayslipAsync();

        var line = Absence(payslip)!;
        Assert.Equal(("Absence", 66.67m, "2 day(s) × 33.33"), (line.Name, line.Amount, line.Basis));
        Assert.Equal(["TAX", "SOCIAL", "ABS"], payslip.Deductions.Select(deduction => deduction.Code));
        Assert.Equal(payslip.GrossSalary - payslip.TotalDeductions, payslip.NetSalary);
    }

    [Fact]
    public async Task Working_days_or_calendar_days_can_be_the_divisor()
    {
        await SeedAsync(Rule(method: "WorkingDays", days: null));
        WorkedOctober(seed.Employee.Id, except: [14]);

        var line = Absence(await OnlyPayslipAsync())!;

        Assert.Equal((45.45m, "1 day(s) × 45.45"), (line.Amount, line.Basis)); // 1000 / 22 working days
    }

    [Fact]
    public async Task Without_a_rule_nothing_is_deducted()
    {
        await SeedAsync();

        var payslip = await OnlyPayslipAsync(); // 22 absent days

        Assert.Null(Absence(payslip));
        Assert.Equal(["TAX", "SOCIAL"], payslip.Deductions.Select(line => line.Code));
    }

    [Fact]
    public async Task Months_before_the_rule_starts_deduct_nothing()
    {
        await SeedAsync(Rule(from: new DateOnly(2026, 11, 1)));

        Assert.Null(Absence(await OnlyPayslipAsync()));
    }

    [Fact]
    public async Task The_company_rule_wins_over_the_rule_for_every_company_even_when_it_is_off()
    {
        await SeedAsync(Rule());
        ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id, active: false), default));
        WorkedOctober(seed.Employee.Id, except: [14]);

        Assert.Null(Absence(await OnlyPayslipAsync()));
    }

    [Fact]
    public async Task Approved_leave_paid_or_unpaid_is_never_an_absence_and_a_half_day_without_a_check_in_is_half_one()
    {
        await SeedAsync(Rule());
        var types = host.Get<ICreateHandler<LeaveTypeCreateRequest, LeaveTypeDto>>();
        var paid = ResultAssert.Succeeded(await types.HandleAsync(LeaveFixtures.NewType("CASUAL", "Casual leave"), default));
        var unpaid = ResultAssert.Succeeded(await types.HandleAsync(LeaveFixtures.NewType("UNPAID", "Unpaid leave") with { IsPaid = false }, default));
        WorkedOctober(seed.Employee.Id, except: [14, 15, 16]);
        host.AddLeave(seed.Employee.Id, paid.Id, new DateOnly(2026, 10, 14), new DateOnly(2026, 10, 14));
        host.AddLeave(seed.Employee.Id, unpaid.Id, new DateOnly(2026, 10, 15), new DateOnly(2026, 10, 15));
        host.AddLeave(seed.Employee.Id, paid.Id, new DateOnly(2026, 10, 16), new DateOnly(2026, 10, 16), halfDay: true);

        var payslip = await OnlyPayslipAsync();

        Assert.Equal(1m, payslip.UnpaidLeaveDays);
        Assert.Single(payslip.Deductions, line => line.Code == "UL");
        Assert.Equal((16.67m, "0.5 day(s) × 33.33"), (Absence(payslip)!.Amount, Absence(payslip)!.Basis));
    }

    [Fact]
    public async Task Days_before_joining_are_not_absences()
    {
        await SeedAsync(Rule());
        WorkedOctober(seed.Employee.Id);
        var joiner = await host.CreatePayrollEmployeeAsync(seed.Org, "noor.test@example.test", joined: new DateOnly(2026, 10, 15), accountNumber: "2234567890");
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(joiner.Id, seed.Structure.Id, from: new DateOnly(2026, 10, 15)));
        WorkedOctober(joiner.Id, fromDay: 15);

        var (_, payslips) = await ProcessAsync();

        Assert.All(payslips, payslip => Assert.Null(Absence(payslip)));
        Assert.Equal(2, payslips.Count);
    }

    [Fact]
    public async Task An_absence_a_pending_request_touches_is_still_deducted_with_a_warning()
    {
        await SeedAsync(Rule());
        WorkedOctober(seed.Employee.Id, except: [20]);
        host.AddLeave(seed.Employee.Id, 1, new DateOnly(2026, 10, 20), new DateOnly(2026, 10, 20), approved: false);

        var (run, payslips) = await ProcessAsync();

        Assert.Equal(33.33m, Absence(Assert.Single(payslips))!.Amount);
        Assert.Contains($"{seed.Employee.EmployeeCode}: absence on 2026-10-20 has a pending request.", run.Warnings);
    }

    [Fact]
    public async Task A_month_that_is_not_over_counts_absences_up_to_yesterday_and_says_so()
    {
        await SeedAsync(Rule(from: new DateOnly(2026, 11, 1)));

        var (run, payslips) = await ProcessAsync(month: 11);

        // Nothing is counted after yesterday (Sunday 8 November): 2–6 November are absent.
        Assert.Equal("5 day(s) × 33.33", Absence(Assert.Single(payslips))!.Basis);
        Assert.Contains("November 2026 is not over: absences are counted up to 2026-11-08 only.", run.Warnings);
    }

    // ---- Missing check-outs ----

    private void CheckedInOnly(int employeeId, DateOnly date)
    {
        var record = AttendanceRecord.Open(employeeId, date, null, AttendanceStatus.Absent);
        Assert.True(record.Punch(PunchKind.CheckIn, new TimeOnly(9, 0), Rules, null).IsSuccess);
        host.Repository<AttendanceRecord>().Add(record);
    }

    [Fact]
    public async Task A_check_in_without_a_check_out_is_paid_as_worked_with_a_warning()
    {
        await SeedAsync(Rule());
        WorkedOctober(seed.Employee.Id, except: [14, 15]);
        CheckedInOnly(seed.Employee.Id, new DateOnly(2026, 10, 15));
        CheckedInOnly(seed.Employee.Id, new DateOnly(2026, 10, 14));

        var (run, payslips) = await ProcessAsync();

        Assert.Null(Absence(Assert.Single(payslips)));
        Assert.Contains(
            $"{seed.Employee.EmployeeCode}: no check-out on 2026-10-14, 2026-10-15. Paid as worked; check the attendance before approving.",
            run.Warnings);
    }

    [Fact]
    public async Task The_missing_check_out_warning_needs_no_absence_rule_and_leaves_out_today_and_other_months()
    {
        await SeedAsync();
        CheckedInOnly(seed.Employee.Id, new DateOnly(2026, 10, 30));
        CheckedInOnly(seed.Employee.Id, new DateOnly(2026, 11, 6));
        CheckedInOnly(seed.Employee.Id, new DateOnly(2026, 11, 9)); // today

        var (run, _) = await ProcessAsync(month: 11);

        var warning = Assert.Single(run.Warnings, text => text.Contains("no check-out", StringComparison.Ordinal));
        Assert.StartsWith($"{seed.Employee.EmployeeCode}: no check-out on 2026-11-06. ", warning, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Complete_days_give_no_missing_check_out_warning()
    {
        await SeedAsync();
        WorkedOctober(seed.Employee.Id);

        var (run, _) = await ProcessAsync();

        Assert.DoesNotContain(run.Warnings, text => text.Contains("no check-out", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_whole_month_without_check_outs_names_ten_dates_and_counts_the_rest()
    {
        await SeedAsync();
        for (var day = 0; day < 31; day++)
        {
            CheckedInOnly(seed.Employee.Id, October.AddDays(day));
        }

        var (run, _) = await ProcessAsync();

        // The whole sentence: a warning is cut at the 400 characters of its column.
        var warning = Assert.Single(run.Warnings, text => text.Contains("no check-out", StringComparison.Ordinal));
        Assert.EndsWith("2026-10-10 and 21 more day(s). Paid as worked; check the attendance before approving.", warning, StringComparison.Ordinal);
    }

    // ---- Rules ----

    [Fact]
    public async Task A_rule_is_created_listed_changed_and_only_a_company_rule_can_be_deleted()
    {
        await SeedAsync(Rule());
        var everyone = Assert.Single(ResultAssert.Succeeded(await Policies.ListAsync(default)));
        Assert.Equal((null, true, October, "FixedDays", (int?)30), (everyone.CompanyId, everyone.IsActive, everyone.EffectiveFrom, everyone.DivisorMethod, everyone.DivisorDays));

        var changed = ResultAssert.Succeeded(await Policies.UpdateAsync(everyone.Id, Rule(method: "CalendarDays", days: 30, rowVersion: Requests.Version(everyone.RowVersion)), default));
        Assert.Equal(("CalendarDays", (int?)null), (changed.DivisorMethod, changed.DivisorDays));

        var own = ResultAssert.Succeeded(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id), default));
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(companyId: seed.Org.Company.Id), default), "companyId", "An absence deduction rule already exists for this scope.");

        ResultAssert.Failed(await Policies.DeleteAsync(changed.Id, Requests.Version(changed.RowVersion), default), ErrorType.Conflict);
        Assert.True((await Policies.DeleteAsync(own.Id, Requests.Version(own.RowVersion), default)).IsSuccess);
        Assert.Single(ResultAssert.Succeeded(await Policies.ListAsync(default)));
        Assert.Equal("Absence deduction rule \"company #" + seed.Org.Company.Id + " (active)\" deleted", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_bad_rule_is_refused()
    {
        await SeedAsync();

        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(method: "Monthly"), default), "divisorMethod");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(days: 0), default), "divisorDays");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(from: new DateOnly(2026, 10, 2)), default), "effectiveFrom");
        ResultAssert.FailedOnField(await Policies.CreateAsync(Rule(companyId: 999), default), "companyId", "Company #999 was not found.");
        Assert.Empty(host.Repository<AbsenceDeductionPolicy>().Items);
    }
}
