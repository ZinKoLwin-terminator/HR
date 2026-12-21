using Apex.Hrms.Application.Leave.LeaveTypes;
using Apex.Hrms.Application.Payroll.Absences;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// A raise inside a processed month: basic 1000 until 15 October 2026 and 1500 from the 16th (22 weekdays, today is 9 November).
/// Everything of a day is paid at the salary of that day. All figures and people are fictional.
/// </summary>
public sealed class SalaryChangeTests : IDisposable
{
    private static readonly DateOnly October = new(2026, 10, 1);
    private static readonly ShiftRules Rules = new(new(9, 0), new(18, 0), 60, 15, false);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private static DateOnly Day(int day) => new(2026, 10, day);

    private async Task<PayrollSeed> RaisedAsync()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreateAssignmentAsync(PayrollFixtures.NewAssignment(seed.Employee.Id, seed.Structure.Id, 1500m, Day(16)));
        return seed;
    }

    private async Task<PayslipDto> OctoberPayslipAsync()
    {
        var run = await host.ProcessedAsync(await host.CreateRunAsync(month: 10));
        return Assert.Single(ResultAssert.Succeeded(await host.Payslips(new PayslipFilter(RunId: run.Id))).Items);
    }

    /// <summary>A record with both punches on every weekday of October except <paramref name="except"/>.</summary>
    private void Worked(int employeeId, params int[] except)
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

    [Fact]
    public async Task The_payslip_splits_the_basic_and_says_how_without_a_line_for_it()
    {
        await RaisedAsync();

        var payslip = await OctoberPayslipAsync();

        Assert.Equal(1258.06m, payslip.BasicSalary); // 1000 × 15/31 + 1500 × 16/31
        Assert.Equal("15/31 days × 1000 + 16/31 days × 1500", payslip.BasicNote);
        Assert.Equal([("HOUSING", 125.81m), ("TRANSPORT", 50m)], payslip.Earnings.Select(line => (line.Code, line.Amount)));
        Assert.Equal(1433.87m, payslip.GrossSalary);

        // The note is kept with the payslip: a later change of the assignment does not alter it.
        var stored = host.Repository<Payslip>().Items.Single().Lines.Single(line => line.SortOrder == 0);
        Assert.Equal(("BASIC", 0m, payslip.BasicNote), (stored.Code, stored.Amount, stored.Basis));

        // The document (PDF, ZIP) has it on the basic line, once.
        var document = PayslipDocuments.Model(payslip, "October 2026", new DateOnly(2026, 11, 5), "MMK", "Sample");
        Assert.Equal(new PayslipDocumentLine("Basic salary", payslip.BasicNote!, 1258.06m), document.Earnings[0]);
        Assert.Equal(["Basic salary", "Housing", "Transport"], document.Earnings.Select(line => line.Label));
    }

    [Fact]
    public async Task One_salary_has_no_note()
    {
        await host.SeedPayrollAsync();

        var payslip = await OctoberPayslipAsync();

        Assert.Equal((1000m, null), (payslip.BasicSalary, payslip.BasicNote));
        Assert.DoesNotContain(host.Repository<Payslip>().Items.Single().Lines, line => line.SortOrder == 0);
    }

    [Fact]
    public async Task Overtime_is_paid_at_the_salary_of_its_own_day()
    {
        var seed = await RaisedAsync();
        host.AddApprovedOvertime(seed.Employee.Id, Day(13), new TimeOnly(18, 0), new TimeOnly(20, 0));
        host.AddApprovedOvertime(seed.Employee.Id, Day(16), new TimeOnly(18, 0), new TimeOnly(20, 0));

        var payslip = await OctoberPayslipAsync();

        Assert.Equal(
            [new PayLineDto("OT", "Overtime pay", 17.05m, "2 h × 5.68 × 1.5"), new PayLineDto("OT", "Overtime pay", 25.57m, "2 h × 8.52 × 1.5")],
            payslip.Earnings.Where(line => line.Code == "OT"));
    }

    [Fact]
    public async Task Unpaid_leave_and_absences_are_deducted_at_the_salary_of_their_own_days()
    {
        var seed = await RaisedAsync();
        ResultAssert.Succeeded(await host.Get<IAbsenceDeductionPolicyHandler>().CreateAsync(
            new AbsenceDeductionPolicyRequest(null, true, October, "FixedDays", 30), default));
        var types = host.Get<ICreateHandler<LeaveTypeCreateRequest, LeaveTypeDto>>();
        var unpaid = ResultAssert.Succeeded(await types.HandleAsync(LeaveFixtures.NewType("UNPAID", "Unpaid leave") with { IsPaid = false }, default));
        host.AddLeave(seed.Employee.Id, unpaid.Id, Day(15), Day(19)); // Thursday to Monday over the raise: 1 day, then 2
        host.AddLeave(seed.Employee.Id, unpaid.Id, Day(28), Day(28), halfDay: true);
        Worked(seed.Employee.Id, except: [14, 15, 16, 19, 21, 22, 28]);

        var payslip = await OctoberPayslipAsync();

        Assert.Equal(3.5m, payslip.UnpaidLeaveDays);
        Assert.Equal(
            [
                ("UL", 45.45m, "1 day(s) × 45.45"),
                ("UL", 170.45m, "2.5 day(s) × 68.18"),
                ("ABS", 33.33m, "1 day(s) × 33.33"),
                ("ABS", 125m, "2.5 day(s) × 50"), // the 21st, the 22nd and the other half of the 28th
            ],
            payslip.Deductions.Where(line => line.Code is "UL" or "ABS").Select(line => (line.Code, line.Amount, line.Basis)));
    }
}
