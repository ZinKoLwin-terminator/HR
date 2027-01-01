using System.Text.Json;
using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Common;
using static Apex.Hrms.Application.Tests.Fakes.AttendanceFixtures;
using static Apex.Hrms.Application.Tests.Fakes.OvertimeFixtures;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>
/// What the overtime policy decides in attendance (docs/modules/overtime-policy.md, section 11): the limits of a request, the shift it
/// may not overlap and the punch threshold. Today is Monday 2026-11-09 in the fake clock.
/// </summary>
public sealed class OvertimeRequestRuleTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private Task<Result<OvertimeLimitsDto>> Limits(int employeeId, DateOnly? date = null) =>
        host.Get<IOvertimeLimitsHandler>().HandleAsync(employeeId, date ?? Monday, default);

    // ---- Limits ----

    [Fact]
    public async Task A_request_must_be_inside_the_limits_of_the_policy_of_its_date()
    {
        var org = await host.SeedOrgAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test");
        await host.CreatePolicyAsync(NewPolicy(org.Company.Id) with { MinMinutes = 30, MaxMinutes = 240, EffectiveFrom = new DateOnly(2026, 11, 8) });

        var tooShort = ResultAssert.FailedOnField(
            await host.CreateOvertime(employee.Id, At(18, 0), At(18, 29)), "endTime", "Overtime must be between 30 and 240 minutes.");
        Assert.Equal(["Duration must be between 30 and 240 minutes."], tooShort.FieldErrors!["endTime"]);
        ResultAssert.FailedOnField(await host.CreateOvertime(employee.Id, At(18, 0), At(22, 1)), "endTime");
        ResultAssert.Succeeded(await host.CreateOvertime(employee.Id, At(18, 0), At(22, 0)));

        // Before the policy the default one applies, with the wording it always had.
        var wide = ResultAssert.FailedOnField(
            await host.CreateOvertime(employee.Id, At(18, 0), At(18, 14), new DateOnly(2026, 11, 6)), "endTime", "Overtime must be between 15 minutes and 12 hours.");
        Assert.Equal(["Duration must be between 15 minutes and 12 hours."], wide.FieldErrors!["endTime"]);
        ResultAssert.Succeeded(await host.CreateOvertime(employee.Id, At(18, 0), At(18, 15), new DateOnly(2026, 11, 6)));
    }

    [Fact]
    public async Task Without_any_policy_the_built_in_limits_apply()
    {
        var org = await host.SeedOrgAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test");
        host.RemoveEveryPolicy();

        ResultAssert.FailedOnField(await host.CreateOvertime(employee.Id, At(18, 0), At(18, 14)), "endTime", "Overtime must be between 15 minutes and 12 hours.");
        ResultAssert.Succeeded(await host.CreateOvertime(employee.Id, At(18, 0), At(18, 15)));
        Assert.Equal(new OvertimeLimitsDto(15, 720, true, true, true, 15), ResultAssert.Succeeded(await Limits(employee.Id)));
    }

    [Fact]
    public async Task Someone_who_is_not_eligible_may_still_file()
    {
        var org = await host.SeedOrgAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test");
        await host.CreatePolicyAsync(NewPolicy(org.Company.Id) with { IsEligible = false, MinMinutes = 60, MaxMinutes = 120 });

        Assert.Equal(new OvertimeLimitsDto(60, 120, false, true, true, 60), ResultAssert.Succeeded(await Limits(employee.Id)));
        ResultAssert.Succeeded(await host.CreateOvertime(employee.Id, At(18, 0), At(19, 0)));
    }

    [Theory]
    [InlineData(15, 45, 45)]
    [InlineData(60, 45, 60)] // never below the shortest request
    public async Task The_limits_carry_when_to_offer_a_request(int minMinutes, int promptMinutes, int expected)
    {
        var org = await host.SeedOrgAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test");
        await host.CreatePolicyAsync(NewPolicy(org.Company.Id) with
        {
            MinMinutes = minMinutes,
            PromptAfterCheckOut = false,
            ShowMissingRequest = true,
            PromptMinMinutes = promptMinutes,
        });

        Assert.Equal(new OvertimeLimitsDto(minMinutes, 720, true, false, true, expected), ResultAssert.Succeeded(await Limits(employee.Id)));
    }

    [Fact]
    public async Task The_limits_say_nothing_about_the_salary_limit_or_any_rate()
    {
        var org = await host.SeedOrgAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test");
        await host.CreatePolicyAsync(NewPolicy(org.Company.Id) with { MaxBasicSalary = 0.01m });

        var limits = ResultAssert.Succeeded(await Limits(employee.Id));

        Assert.True(limits.IsEligible);
        Assert.Equal(
            ["IsEligible", "MaxMinutes", "MinMinutes", "PromptAfterCheckOut", "PromptMinMinutes", "ShowMissingRequest"],
            JsonSerializer.SerializeToElement(limits).EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task The_limits_are_scoped_like_filing_a_request()
    {
        var org = await host.SeedOrgAsync();
        var own = await host.CreateWorkerAsync(org, "ada.test@example.test");
        var report = await host.CreateWorkerAsync(org, "ben.test@example.test");
        var stranger = await host.CreateWorkerAsync(org, "cho.test@example.test");
        host.User.EmployeeId = own.Id;

        host.Permissions.Only("attendance:View", "attendance:Create");
        ResultAssert.Succeeded(await Limits(own.Id));
        ResultAssert.Failed(await Limits(report.Id), ErrorType.Forbidden);
        ResultAssert.Failed(await Limits(9999), ErrorType.Forbidden); // says nothing about who exists

        host.Permissions.Only("attendance:View", "attendance:Approve");
        host.Team.Set([report.Id]);
        ResultAssert.Succeeded(await Limits(report.Id));
        ResultAssert.Failed(await Limits(stranger.Id), ErrorType.Forbidden);

        host.Permissions.Only("attendance:View", "attendance:Approve", "employees:Edit");
        ResultAssert.Succeeded(await Limits(stranger.Id));
        ResultAssert.Failed(await Limits(9999), ErrorType.NotFound);
    }

    [Fact]
    public async Task A_request_without_a_date_is_a_validation_error_on_the_date()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test", shift.Id);

        var overtime = ResultAssert.FailedOnField(await host.CreateOvertime(employee.Id, At(18, 0), At(19, 0), default(DateOnly)), "date", "Date is required.");
        Assert.Equal(["Date is required."], overtime.FieldErrors!["date"]);
        var adjustment = ResultAssert.FailedOnField(await host.CreateAdjustment(employee.Id, default(DateOnly), At(9, 0)), "date", "Date is required.");
        Assert.Equal(["Date is required."], adjustment.FieldErrors!["date"]);

        // The earliest date a request can have: the shift of the day before is looked at without an overflow.
        ResultAssert.Succeeded(await host.CreateOvertime(employee.Id, At(18, 0), At(19, 0), new DateOnly(1, 1, 2)));
    }

    // ---- Shift overlap ----

    [Theory]
    [InlineData(17, 59, 19, 0, false)]
    [InlineData(18, 0, 19, 0, true)]
    [InlineData(7, 0, 9, 0, true)]
    [InlineData(7, 0, 9, 1, false)]
    [InlineData(12, 0, 12, 30, false)] // the break is part of the shift
    [InlineData(22, 0, 6, 0, true)]
    [InlineData(22, 0, 9, 30, false)] // into the shift of the next morning
    public async Task A_request_does_not_overlap_the_shift(int startHour, int startMinute, int endHour, int endMinute, bool allowed)
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test", shift.Id);

        var result = await host.CreateOvertime(employee.Id, At(startHour, startMinute), At(endHour, endMinute));

        Assert.Equal(allowed, result.IsSuccess);
        if (!allowed)
        {
            ResultAssert.FailedOnField(result, "startTime", "Overtime cannot overlap the shift (09:00 to 18:00).");
        }
    }

    [Fact]
    public async Task A_night_shift_of_the_day_before_counts_until_it_ends()
    {
        var org = await host.SeedOrgAsync();
        var night = await host.CreateShiftAsync(NewShift("NGT", "Night", At(22, 0), At(6, 0), workDays: [0, 1, 2, 3, 4], night: true));
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test", night.Id);

        ResultAssert.FailedOnField(await host.CreateOvertime(employee.Id, At(5, 30), At(7, 0)), "startTime", "Overtime cannot overlap the shift (22:00 to 06:00).");
        ResultAssert.Succeeded(await host.CreateOvertime(employee.Id, At(6, 0), At(8, 0)));
    }

    [Fact]
    public async Task Rest_days_holidays_and_days_without_a_shift_are_free()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var worker = await host.CreateWorkerAsync(org, "ada.test@example.test", shift.Id);
        var noShift = await host.CreateWorkerAsync(org, "ben.test@example.test");
        host.AddHoliday(new DateOnly(2026, 11, 6), "Festival");

        ResultAssert.Succeeded(await host.CreateOvertime(worker.Id, At(9, 0), At(17, 0), new DateOnly(2026, 11, 8))); // Sunday
        ResultAssert.Succeeded(await host.CreateOvertime(worker.Id, At(9, 0), At(17, 0), new DateOnly(2026, 11, 6))); // holiday
        ResultAssert.Succeeded(await host.CreateOvertime(noShift.Id, At(9, 0), At(17, 0)));
    }

    [Fact]
    public async Task The_shift_in_force_on_the_date_counts_not_the_current_one()
    {
        var org = await host.SeedOrgAsync();
        var morning = await host.CreateShiftAsync();
        var evening = await host.CreateShiftAsync(NewShift("EVE", "Evening", At(14, 0), At(22, 0)));
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test");
        foreach (var (date, shift) in new[] { (new DateOnly(2026, 11, 2), morning), (Monday, evening) })
        {
            host.Clock.Today = date;
            ResultAssert.Succeeded(await host.Get<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest([employee.Id], shift.Id, date), default));
        }

        ResultAssert.FailedOnField(await host.CreateOvertime(employee.Id, At(18, 0), At(20, 0)), "startTime", "Overtime cannot overlap the shift (14:00 to 22:00).");
        ResultAssert.Succeeded(await host.CreateOvertime(employee.Id, At(18, 0), At(20, 0), new DateOnly(2026, 11, 5)));
    }

    // ---- Punch threshold ----

    [Theory]
    [InlineData(null, 30, 0)]
    [InlineData(null, 31, 31)]
    [InlineData(0, 1, 1)]
    [InlineData(60, 60, 0)]
    [InlineData(60, 61, 61)]
    public async Task The_overtime_of_a_punch_starts_after_the_threshold_of_the_policy(int? threshold, int minutesAfter, int expected)
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test", shift.Id);
        if (threshold is { } minutes)
        {
            await host.CreatePolicyAsync(NewPolicy(org.Company.Id) with { PunchThresholdMinutes = minutes });
        }
        else
        {
            host.RemoveEveryPolicy(); // the built-in 30 minutes
        }

        await host.PunchAsync(employee.Id, "CheckIn", 9, 0);
        host.Clock.TimeNow = At(18, 0).AddMinutes(minutesAfter);
        var record = ResultAssert.Succeeded(await host.Punch(employee.Id, "CheckOut"));

        Assert.Equal(expected, record.OvertimeMinutes);
    }

    [Fact]
    public async Task An_approved_adjustment_uses_the_threshold_of_the_policy_of_its_date()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "ada.test@example.test", shift.Id);
        await host.CreatePolicyAsync(NewPolicy(org.Company.Id) with { PunchThresholdMinutes = 90 });
        await host.PunchAsync(employee.Id, "CheckIn", 9, 0);
        var adjustment = await host.CreateAdjustmentAsync(employee.Id, checkOut: At(19, 30));

        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));

        var record = host.Repository<Apex.Hrms.Domain.Attendance.AttendanceRecord>().Items.Single();
        Assert.Equal(0, record.OvertimeMinutes);
    }
}
