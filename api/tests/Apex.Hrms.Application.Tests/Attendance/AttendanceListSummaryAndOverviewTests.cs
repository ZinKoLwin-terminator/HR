using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using static Apex.Hrms.Application.Tests.Fakes.AttendanceFixtures;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>
/// The attendance list's shift fields and minimum / working-day filters, its summary (cards and status chips), and the
/// overview's exception fields, on-leave list and calendar-day trend. Today is Monday 2026-11-09 in the fake clock.
/// </summary>
public sealed class AttendanceListSummaryAndOverviewTests : IDisposable
{
    private static readonly ShiftRules General = new(At(9, 0), At(18, 0), 60, 15, false);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<(OrgSeed Org, ShiftDto Shift)> SeedAsync()
    {
        var org = await host.SeedOrgAsync();
        var shift = await host.CreateShiftAsync();
        return (org, shift);
    }

    private Task<EmployeeDto> WorkerAsync(OrgSeed org, ShiftDto shift, string first, string email) =>
        host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, email: email) with { ShiftId = shift.Id, FirstName = first });

    /// <summary>Adds a record built with the domain methods: opened with <paramref name="status"/>, then punched at the given times.</summary>
    private AttendanceRecord AddRecord(
        int employeeId,
        int shiftId,
        DateOnly date,
        AttendanceStatus status = AttendanceStatus.Absent,
        TimeOnly? checkIn = null,
        TimeOnly? checkOut = null)
    {
        var record = AttendanceRecord.Open(employeeId, date, shiftId, status);
        if (checkIn is { } arrival)
        {
            Assert.True(record.Punch(PunchKind.CheckIn, arrival, General, null).IsSuccess);
        }

        if (checkOut is { } departure)
        {
            Assert.True(record.Punch(PunchKind.CheckOut, departure, General, null).IsSuccess);
        }

        host.Repository<AttendanceRecord>().Add(record);
        return record;
    }

    private Task<Result<PagedResult<AttendanceListItemDto>>> List(AttendanceFilter filter, string? search = null) =>
        host.Get<IQueryHandler<AttendanceListItemDto, AttendanceFilter>>()
            .HandleAsync(new PageRequest<AttendanceFilter>(0, 50, null, search, filter), default);

    private Task<Result<AttendanceRecordSummaryDto>> Summary(AttendanceFilter filter, string? search = null) =>
        host.Get<IAttendanceRecordSummaryHandler>().HandleAsync(search, filter, default);

    // ---- List ----

    [Fact]
    public async Task A_list_item_carries_the_start_end_and_grace_of_its_shift()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        await host.PunchAsync(mia.Id, "CheckIn", 9, 20);
        var noShift = AttendanceRecord.Open(mia.Id, Monday.AddDays(-7), null, AttendanceStatus.Absent);
        host.Repository<AttendanceRecord>().Add(noShift);

        var items = ResultAssert.Succeeded(await List(new AttendanceFilter())).Items;

        var withShift = Assert.Single(items, item => item.Date == Monday);
        Assert.Equal(At(9, 0), withShift.ShiftStart);
        Assert.Equal(At(18, 0), withShift.ShiftEnd);
        Assert.Equal(15, withShift.GraceMinutes);
        var without = Assert.Single(items, item => item.Id == noShift.Id);
        Assert.Null(without.ShiftStart);
        Assert.Null(without.ShiftEnd);
        Assert.Equal(0, without.GraceMinutes);
        Assert.Equal("-", without.ShiftName);
    }

    [Fact]
    public async Task The_list_filters_by_minimum_late_and_early_minutes()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        var slightlyLate = AddRecord(mia.Id, shift.Id, Monday.AddDays(-3), checkIn: At(9, 20), checkOut: At(17, 50));
        var veryLate = AddRecord(mia.Id, shift.Id, Monday.AddDays(-4), checkIn: At(9, 40), checkOut: At(17, 30));
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-5), checkIn: At(9, 0), checkOut: At(18, 0));
        Assert.Equal((20, 10), (slightlyLate.LateMinutes, slightlyLate.EarlyLeaveMinutes));
        Assert.Equal((40, 30), (veryLate.LateMinutes, veryLate.EarlyLeaveMinutes));

        var late30 = ResultAssert.Succeeded(await List(new AttendanceFilter(MinLateMinutes: 30)));
        var late20 = ResultAssert.Succeeded(await List(new AttendanceFilter(MinLateMinutes: 20)));
        var early15 = ResultAssert.Succeeded(await List(new AttendanceFilter(MinEarlyMinutes: 15)));
        var noMinimum = ResultAssert.Succeeded(await List(new AttendanceFilter(MinLateMinutes: 0, MinEarlyMinutes: 0)));

        Assert.Equal(veryLate.Id, Assert.Single(late30.Items).Id);
        Assert.Equal(2, late20.Total);
        Assert.Equal(veryLate.Id, Assert.Single(early15.Items).Id);
        Assert.Equal(3, noMinimum.Total);
    }

    [Fact]
    public async Task The_list_and_the_summary_filter_by_the_employees_company()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        var record = AddRecord(mia.Id, shift.Id, Monday.AddDays(-3), checkIn: At(9, 0));

        var own = ResultAssert.Succeeded(await List(new AttendanceFilter(CompanyId: org.Company.Id)));
        var other = ResultAssert.Succeeded(await List(new AttendanceFilter(CompanyId: org.Company.Id + 1000)));
        var otherSummary = ResultAssert.Succeeded(await Summary(new AttendanceFilter(CompanyId: org.Company.Id + 1000)));

        Assert.Equal(record.Id, Assert.Single(own.Items).Id);
        Assert.Equal(0, other.Total);
        Assert.Equal(0, otherSummary.Total);
    }

    [Fact]
    public async Task The_list_and_the_summary_filter_by_the_source_of_either_time()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        var mobileOut = AttendanceRecord.Open(mia.Id, Monday.AddDays(-3), shift.Id, AttendanceStatus.Absent);
        mobileOut.Punch(PunchKind.CheckIn, At(9, 0), General, null, AttendanceSource.Fingerprint);
        mobileOut.Punch(PunchKind.CheckOut, At(18, 0), General, null, AttendanceSource.Mobile);
        host.Repository<AttendanceRecord>().Add(mobileOut);
        var webOnly = AddRecord(mia.Id, shift.Id, Monday.AddDays(-4), checkIn: At(9, 0), checkOut: At(18, 0));
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-5));

        var mobile = ResultAssert.Succeeded(await List(new AttendanceFilter(Source: "Mobile")));
        var fingerprint = ResultAssert.Succeeded(await List(new AttendanceFilter(Source: "Fingerprint")));
        var web = ResultAssert.Succeeded(await List(new AttendanceFilter(Source: "Web")));
        var unknown = ResultAssert.Succeeded(await List(new AttendanceFilter(Source: "Biometric")));
        var all = ResultAssert.Succeeded(await List(new AttendanceFilter(Source: " ")));
        var mobileSummary = ResultAssert.Succeeded(await Summary(new AttendanceFilter(Source: "Mobile")));

        var item = Assert.Single(mobile.Items);
        Assert.Equal(mobileOut.Id, item.Id);
        Assert.Equal(("Fingerprint", "Mobile", false), (item.CheckInSource, item.CheckOutSource, item.IsAdjusted));
        Assert.Equal(mobileOut.Id, Assert.Single(fingerprint.Items).Id);
        Assert.Equal(webOnly.Id, Assert.Single(web.Items).Id);
        Assert.Equal(0, unknown.Total);
        Assert.Equal(3, all.Total);
        Assert.Equal(1, mobileSummary.Total);
    }

    [Fact]
    public async Task A_negative_minimum_is_refused_on_its_field()
    {
        ResultAssert.FailedOnField(await List(new AttendanceFilter(MinLateMinutes: -1)), "minLateMinutes");
        ResultAssert.FailedOnField(await List(new AttendanceFilter(MinEarlyMinutes: -5)), "minEarlyMinutes");
    }

    [Fact]
    public async Task Working_days_only_leaves_out_weekend_and_holiday_records()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-1), AttendanceStatus.Weekend);
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-3), AttendanceStatus.Holiday);
        var worked = AddRecord(mia.Id, shift.Id, Monday.AddDays(-4), checkIn: At(9, 0));
        var absent = AddRecord(mia.Id, shift.Id, Monday.AddDays(-5));

        var working = ResultAssert.Succeeded(await List(new AttendanceFilter(WorkingDaysOnly: true)));
        var all = ResultAssert.Succeeded(await List(new AttendanceFilter(WorkingDaysOnly: false)));

        Assert.Equal([worked.Id, absent.Id], working.Items.Select(item => item.Id).Order());
        Assert.Equal(4, all.Total);
    }

    // ---- Summary ----

    [Fact]
    public async Task The_summary_counts_statuses_in_enum_order_and_distinct_late_and_early_people()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        var ben = await WorkerAsync(org, shift, "Ben", "ben@example.test");
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-1), AttendanceStatus.Weekend);
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-3), checkIn: At(9, 30), checkOut: At(17, 40));  // late 30, early 20
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-4), checkIn: At(9, 45));                        // late 45
        AddRecord(ben.Id, shift.Id, Monday.AddDays(-3), checkIn: At(9, 0), checkOut: At(17, 0));    // present, early 60
        AddRecord(ben.Id, shift.Id, Monday.AddDays(-4), checkIn: At(9, 0), checkOut: At(12, 0));    // half day
        AddRecord(ben.Id, shift.Id, Monday.AddDays(-5));                                            // absent

        var summary = ResultAssert.Succeeded(await Summary(new AttendanceFilter()));

        Assert.Equal(6, summary.Total);
        Assert.Equal(
            [new("Present", 1), new("Absent", 1), new("Late", 2), new("Half Day", 1), new("Weekend", 1)],
            summary.StatusCounts);
        Assert.Equal(2, summary.Late);
        Assert.Equal(1, summary.LatePeople);
        Assert.Equal(2, summary.Early);
        Assert.Equal(2, summary.EarlyPeople);
    }

    [Fact]
    public async Task The_summary_ignores_the_status_and_minute_filters_but_keeps_the_others()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        var ben = await WorkerAsync(org, shift, "Ben", "ben@example.test");
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-1), AttendanceStatus.Holiday);
        AddRecord(mia.Id, shift.Id, Monday.AddDays(-3), checkIn: At(9, 30));
        AddRecord(ben.Id, shift.Id, Monday.AddDays(-3), checkIn: At(9, 0));
        AddRecord(ben.Id, shift.Id, Monday.AddDays(-10), checkIn: At(9, 0));

        var ignored = ResultAssert.Succeeded(await Summary(new AttendanceFilter(
            Status: "Late", LateOnly: true, EarlyOnly: true, OvertimeOnly: true, MinLateMinutes: 100, MinEarlyMinutes: -3)));
        var working = ResultAssert.Succeeded(await Summary(new AttendanceFilter(WorkingDaysOnly: true)));
        var window = ResultAssert.Succeeded(await Summary(new AttendanceFilter(DateFrom: Monday.AddDays(-5), DateTo: Monday)));
        var oneEmployee = ResultAssert.Succeeded(await Summary(new AttendanceFilter(EmployeeId: ben.Id)));
        var searched = ResultAssert.Succeeded(await Summary(new AttendanceFilter(), search: "Ben"));
        var otherDepartment = ResultAssert.Succeeded(await Summary(new AttendanceFilter(DepartmentId: org.Department.Id + 100)));

        Assert.Equal(4, ignored.Total);
        Assert.Equal(1, ignored.Late);
        Assert.Equal(3, working.Total);
        Assert.DoesNotContain(working.StatusCounts, count => count.Status == "Holiday");
        Assert.Equal(3, window.Total);
        Assert.Equal(2, oneEmployee.Total);
        Assert.Equal(2, searched.Total);
        Assert.Equal(0, otherDepartment.Total);
        Assert.Empty(otherDepartment.StatusCounts);
    }

    [Fact]
    public async Task The_summary_refuses_a_search_that_is_too_long()
    {
        var result = await Summary(new AttendanceFilter(), search: new string('x', Paging.MaxSearchLength + 1));

        ResultAssert.FailedOnField(result, "search");
    }

    // ---- Overview ----

    private Task<Result<AttendanceOverviewDto>> Overview(DateOnly date) =>
        host.Get<IAttendanceOverviewHandler>().HandleAsync(date, null, default);

    [Fact]
    public async Task Late_and_absent_entries_carry_the_check_in_late_minutes_and_shift_times()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        var ben = await WorkerAsync(org, shift, "Ben", "ben@example.test");
        await host.PunchAsync(mia.Id, "CheckIn", 9, 27);

        var overview = ResultAssert.Succeeded(await Overview(Monday));

        var late = Assert.Single(overview.Late);
        Assert.Equal(mia.Id, late.EmployeeId);
        Assert.Equal(At(9, 27), late.CheckIn);
        Assert.Equal(27, late.LateMinutes);
        Assert.Equal(At(9, 0), late.ShiftStart);
        Assert.Equal(At(18, 0), late.ShiftEnd);
        Assert.Equal("Checked in 09:27 · 27 min late", late.Detail);
        var absent = Assert.Single(overview.Absent);
        Assert.Equal(ben.Id, absent.EmployeeId);
        Assert.Null(absent.CheckIn);
        Assert.Equal(0, absent.LateMinutes);
        Assert.Equal(At(9, 0), absent.ShiftStart);
        Assert.Equal(At(18, 0), absent.ShiftEnd);
        Assert.Equal("No check-in recorded", absent.Detail);
    }

    [Fact]
    public async Task The_on_leave_list_has_leave_first_then_half_days_by_name()
    {
        var (org, shift) = await SeedAsync();
        var zoe = await WorkerAsync(org, shift, "Zoe", "zoe@example.test");
        var amy = await WorkerAsync(org, shift, "Amy", "amy@example.test");
        var kim = await WorkerAsync(org, shift, "Kim", "kim@example.test");
        var dan = await WorkerAsync(org, shift, "Dan", "dan@example.test");
        var eve = await WorkerAsync(org, shift, "Eve", "eve@example.test");
        await WorkerAsync(org, shift, "Max", "max@example.test");
        var type = await host.CreateTypeAsync();
        host.AddLeave(zoe.Id, type.Id, Monday, Monday);
        AddRecord(amy.Id, shift.Id, Monday, AttendanceStatus.OnLeave);
        AddRecord(kim.Id, shift.Id, Monday, checkIn: At(9, 1), checkOut: At(13, 21));
        await host.PunchAsync(dan.Id, "CheckIn", 9, 0);
        var adjustment = await host.CreateAdjustmentAsync(dan.Id, status: "Half Day");
        ResultAssert.Succeeded(await host.ApproveAdjustment(adjustment));
        await host.PunchAsync(eve.Id, "CheckIn", 9, 0);

        var overview = ResultAssert.Succeeded(await Overview(Monday));

        Assert.Equal(
            [
                ("Amy", "Leave", "On leave"),
                ("Zoe", "Leave", "Annual Leave"),
                ("Dan", "HalfDay", $"Adjusted (ADJ-{adjustment.Id:0000})"),
                ("Kim", "HalfDay", "In 09:01 · out 13:21"),
            ],
            overview.OnLeave.Select(entry => (entry.Name.Split(' ')[0], entry.Kind, entry.Detail)));
        Assert.All(overview.OnLeave, entry => Assert.Equal(org.Department.Name, entry.Department));
        Assert.Equal(2, overview.Summary.OnLeave);
        Assert.Equal(2, overview.Summary.HalfDay);
    }

    [Fact]
    public async Task The_trend_is_the_fourteen_calendar_days_up_to_the_date_with_half_days_apart()
    {
        var (org, shift) = await SeedAsync();
        var mia = await WorkerAsync(org, shift, "Mia", "mia@example.test");
        var ben = await WorkerAsync(org, shift, "Ben", "ben@example.test");
        var friday = Monday.AddDays(-3);
        AddRecord(mia.Id, shift.Id, friday, checkIn: At(9, 0), checkOut: At(12, 0));
        AddRecord(ben.Id, shift.Id, friday, checkIn: At(9, 0), checkOut: At(18, 0));
        await host.PunchAsync(mia.Id, "CheckIn", 9, 40);

        var trend = ResultAssert.Succeeded(await Overview(Monday)).Trend;

        Assert.Equal(14, trend.Count);
        Assert.Equal(Enumerable.Range(0, 14).Select(offset => Monday.AddDays(offset - 13)), trend.Select(day => day.Date));
        Assert.All(
            trend.Where(day => day.Date.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday),
            day => Assert.Equal((0, 0, 0, 0, 0, 0), (day.Scheduled, day.Present, day.Late, day.HalfDay, day.Absent, day.OnLeave)));
        var fridayRow = Assert.Single(trend, day => day.Date == friday);
        Assert.Equal((2, 1, 0, 1, 0, 0), (fridayRow.Scheduled, fridayRow.Present, fridayRow.Late, fridayRow.HalfDay, fridayRow.Absent, fridayRow.OnLeave));
        var today = trend[^1];
        Assert.Equal((2, 0, 1, 0, 1, 0), (today.Scheduled, today.Present, today.Late, today.HalfDay, today.Absent, today.OnLeave));
        Assert.All(trend, day => Assert.Equal(day.Scheduled, day.Present + day.Late + day.HalfDay + day.Absent + day.OnLeave));
    }
}
