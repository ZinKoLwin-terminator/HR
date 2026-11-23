using Apex.Hrms.Application.Attendance.Holidays;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Leave.Calendar;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using static Apex.Hrms.Application.Tests.Fakes.AttendanceFixtures;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>
/// Holidays for one company: the save rules (a known company, per-company clashes on a date), the company filter of the list,
/// and the consumers that must leave another company's holiday out (work schedule, punches, working days, leave calendar).
/// Today is Monday 2026-11-09 in the fake clock.
/// </summary>
public sealed class HolidayCompanyScopeTests : IDisposable
{
    private static readonly DateOnly Day = new(2026, 11, 20);

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    /// <summary>Company A (the seeded organization) and company B with its own branch, department and position.</summary>
    private async Task<(OrgSeed A, OrgSeed B)> SeedTwoCompaniesAsync()
    {
        var a = await host.SeedOrgAsync();
        var company = await host.CreateCompanyAsync("OTH", "Other Company");
        var branch = await host.CreateBranchAsync(company.Id, "OTH-YGN");
        var department = await host.CreateDepartmentAsync(company.Id, branch.Id, "OTH-ENG");
        var position = await host.CreatePositionAsync(department.Id, a.Grade.Id, "OTH-DEV");
        return (a, new OrgSeed(company, branch, department, position, a.Grade));
    }

    private Task<Result<HolidayDto>> CompanyHoliday(DateOnly date, string name, int? companyId) =>
        host.CreateHoliday(date, name, "Company", companyId);

    // ---- Save rules ----

    [Fact]
    public async Task Company_holidays_of_different_companies_may_share_a_date()
    {
        var (a, b) = await SeedTwoCompaniesAsync();

        var forA = ResultAssert.Succeeded(await CompanyHoliday(Day, "Founders Day", a.Company.Id));
        var forB = ResultAssert.Succeeded(await CompanyHoliday(Day, "Staff Day", b.Company.Id));

        Assert.Equal(a.Company.Id, forA.CompanyId);
        Assert.Equal(b.Company.Id, forB.CompanyId);
    }

    [Fact]
    public async Task Two_holidays_for_the_same_company_on_a_date_clash()
    {
        var (a, _) = await SeedTwoCompaniesAsync();
        ResultAssert.Succeeded(await CompanyHoliday(Day, "Founders Day", a.Company.Id));

        var again = await CompanyHoliday(Day, "Second", a.Company.Id);

        var error = ResultAssert.FailedOnField(again, "date");
        Assert.Equal("A holiday for this company already exists on 2026-11-20.", error.Message);
    }

    [Fact]
    public async Task A_public_holiday_blocks_every_company_on_its_date()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        await host.CreateHolidayAsync(Day, "Water Festival");

        var forA = await CompanyHoliday(Day, "Founders Day", a.Company.Id);
        var forB = await CompanyHoliday(Day, "Staff Day", b.Company.Id);
        var forAll = await CompanyHoliday(Day, "Year-End", null);

        Assert.Equal("Water Festival on 2026-11-20 already applies to every company.", ResultAssert.FailedOnField(forA, "date").Message);
        ResultAssert.FailedOnField(forB, "date");
        ResultAssert.FailedOnField(forAll, "date");
    }

    [Fact]
    public async Task A_holiday_for_every_company_needs_a_date_without_company_holidays()
    {
        var (a, _) = await SeedTwoCompaniesAsync();
        ResultAssert.Succeeded(await CompanyHoliday(Day, "Founders Day", a.Company.Id));

        var forAll = await CompanyHoliday(Day, "Year-End", null);
        var publicHoliday = await host.CreateHoliday(Day, "Water Festival");

        Assert.Equal("A holiday for this company already exists on 2026-11-20.", ResultAssert.FailedOnField(forAll, "date").Message);
        ResultAssert.FailedOnField(publicHoliday, "date");
    }

    [Fact]
    public async Task A_company_holiday_may_be_updated_on_its_own_date()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        var forA = ResultAssert.Succeeded(await CompanyHoliday(Day, "Founders Day", a.Company.Id));
        ResultAssert.Succeeded(await CompanyHoliday(Day, "Staff Day", b.Company.Id));
        var update = host.Get<IUpdateHandler<HolidayUpdateRequest, HolidayDto>>();

        var renamed = await update.HandleAsync(
            forA.Id, new HolidayUpdateRequest(Day, "Renamed", "Company", Requests.Version(forA.RowVersion), a.Company.Id), default);
        var movedToB = await update.HandleAsync(
            forA.Id, new HolidayUpdateRequest(Day, "Renamed", "Company", Requests.Version(ResultAssert.Succeeded(renamed).RowVersion), b.Company.Id), default);

        Assert.Equal("Renamed", renamed.Value.Name);
        Assert.Equal("A holiday for this company already exists on 2026-11-20.", ResultAssert.FailedOnField(movedToB, "date").Message);
    }

    [Fact]
    public async Task An_update_without_a_date_is_refused_instead_of_moving_the_holiday_to_year_one()
    {
        var (a, _) = await SeedTwoCompaniesAsync();
        var forA = ResultAssert.Succeeded(await CompanyHoliday(Day, "Founders Day", a.Company.Id));
        var update = host.Get<IUpdateHandler<HolidayUpdateRequest, HolidayDto>>();

        // A JSON body without "date" binds to default(DateOnly).
        var result = await update.HandleAsync(
            forA.Id, new HolidayUpdateRequest(default, "Founders Day", "Company", Requests.Version(forA.RowVersion), a.Company.Id), default);

        ResultAssert.FailedOnField(result, "date");
    }

    [Fact]
    public async Task A_company_holiday_needs_an_existing_company()
    {
        var result = await CompanyHoliday(Day, "Founders Day", 999);

        var error = ResultAssert.FailedOnField(result, "companyId");
        Assert.Equal(["Company not found."], error.FieldErrors!["companyId"]);
    }

    [Fact]
    public async Task A_public_holiday_cannot_name_a_company()
    {
        var (a, _) = await SeedTwoCompaniesAsync();

        var result = await host.CreateHoliday(Day, "Water Festival", "Public", a.Company.Id);

        var error = ResultAssert.FailedOnField(result, "companyId");
        Assert.Equal(["A public holiday applies to every company."], error.FieldErrors!["companyId"]);
    }

    [Fact]
    public async Task The_holiday_list_filtered_by_company_holds_its_holidays_and_those_for_every_company()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        await host.CreateHolidayAsync(Day.AddDays(-1), "Water Festival");
        ResultAssert.Succeeded(await CompanyHoliday(Day, "Founders Day", a.Company.Id));
        ResultAssert.Succeeded(await CompanyHoliday(Day, "Staff Day", b.Company.Id));
        var query = host.Get<IQueryHandler<HolidayDto, HolidayFilter>>();

        var forA = ResultAssert.Succeeded(await query.HandleAsync(
            new PageRequest<HolidayFilter>(0, 50, null, null, new HolidayFilter(CompanyId: a.Company.Id)), default));
        var all = ResultAssert.Succeeded(await query.HandleAsync(
            new PageRequest<HolidayFilter>(0, 50, null, null, new HolidayFilter()), default));

        Assert.Equal(["Founders Day", "Water Festival"], forA.Items.Select(h => h.Name).Order());
        Assert.Equal(3, all.Items.Count);
    }

    // ---- Consumers ----

    [Fact]
    public async Task The_work_schedule_marks_a_company_holiday_only_for_that_companys_employees()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        var shift = await host.CreateShiftAsync();
        var mia = await host.CreateWorkerAsync(a, "mia@example.test", shift.Id);
        var noel = await host.CreateWorkerAsync(b, "noel@example.test", shift.Id);
        var wednesday = Monday.AddDays(2);
        ResultAssert.Succeeded(await CompanyHoliday(wednesday, "Founders Day", a.Company.Id));
        ResultAssert.Succeeded(await CompanyHoliday(wednesday, "Staff Day", b.Company.Id));
        ResultAssert.Succeeded(await CompanyHoliday(wednesday.AddDays(1), "Retreat", b.Company.Id));
        var handler = host.Get<IWorkScheduleHandler>();

        var week = ResultAssert.Succeeded(await handler.HandleAsync(new WorkScheduleRequest(Monday), default));
        var onlyA = ResultAssert.Succeeded(await handler.HandleAsync(new WorkScheduleRequest(Monday, CompanyId: a.Company.Id), default));

        var miaRow = Assert.Single(week.Rows, row => row.EmployeeId == mia.Id);
        var noelRow = Assert.Single(week.Rows, row => row.EmployeeId == noel.Id);
        Assert.Equal(new ScheduleCellDto(wednesday, "Holiday", "Founders Day", shift.Id), miaRow.Cells[2]);
        Assert.Equal(new ScheduleCellDto(wednesday, "Holiday", "Staff Day", shift.Id), noelRow.Cells[2]);
        Assert.Equal("Shift", miaRow.Cells[3].Kind);
        Assert.Equal(new ScheduleCellDto(wednesday.AddDays(1), "Holiday", "Retreat", shift.Id), noelRow.Cells[3]);
        Assert.Equal(["Founders Day", "Staff Day", "Retreat"], week.Holidays.Select(h => h.Name));
        Assert.Equal(["Founders Day"], onlyA.Holidays.Select(h => h.Name));
    }

    [Fact]
    public async Task A_punch_on_another_companys_holiday_is_an_ordinary_working_day()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        var shift = await host.CreateShiftAsync();
        var mia = await host.CreateWorkerAsync(a, "mia@example.test", shift.Id);
        var noel = await host.CreateWorkerAsync(b, "noel@example.test", shift.Id);
        ResultAssert.Succeeded(await CompanyHoliday(Monday, "Staff Day", b.Company.Id));

        var miaRecord = ResultAssert.Succeeded(await host.Punch(mia.Id, "CheckIn"));
        var noelRecord = ResultAssert.Succeeded(await host.Punch(noel.Id, "CheckIn"));

        // Working on a holiday that applies is recorded as Present with a "Worked on a holiday" remark.
        Assert.DoesNotContain("holiday", miaRecord.Remarks, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Worked on a holiday", noelRecord.Remarks, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Another_companys_holiday_does_not_shorten_leave()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        var mia = await host.CreateLeaveEmployeeAsync(a, "mia@example.test");
        var noel = await host.CreateLeaveEmployeeAsync(b, "noel@example.test");
        var type = await host.CreateTypeAsync(LeaveFixtures.NewType());
        var monday = LeaveFixtures.Monday;
        host.AddHoliday(monday.AddDays(2), "Staff Day", b.Company.Id);

        var miaLeave = await host.CreateApplicationAsync(LeaveFixtures.NewApplication(mia.Id, type.Id, monday, monday.AddDays(4)));
        var noelLeave = await host.CreateApplicationAsync(LeaveFixtures.NewApplication(noel.Id, type.Id, monday, monday.AddDays(4)));

        Assert.Equal(5m, miaLeave.Days);
        Assert.Equal(4m, noelLeave.Days);
    }

    [Fact]
    public async Task The_leave_calendar_names_every_holiday_of_a_day_or_the_departments_company_only()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        var day = LeaveFixtures.Monday.AddDays(2);
        host.AddHoliday(day, "Staff Day", b.Company.Id);
        host.AddHoliday(day, "Founders Day", a.Company.Id);
        var range = new LeaveCalendarRequest(LeaveFixtures.Monday, LeaveFixtures.Monday.AddDays(6));

        var everyone = ResultAssert.Succeeded(await host.Calendar(range));
        var departmentA = ResultAssert.Succeeded(await host.Calendar(range with { DepartmentId = a.Department.Id }));

        Assert.Equal("Founders Day, Staff Day", everyone.Days.Single(d => d.Date == day).Holiday);
        Assert.Equal("Founders Day", departmentA.Days.Single(d => d.Date == day).Holiday);
    }

    [Fact]
    public async Task The_attendance_overview_leaves_another_companys_holiday_as_a_working_day()
    {
        var (a, b) = await SeedTwoCompaniesAsync();
        var shift = await host.CreateShiftAsync();
        await host.CreateWorkerAsync(a, "mia@example.test", shift.Id);
        await host.CreateWorkerAsync(b, "noel@example.test", shift.Id);
        ResultAssert.Succeeded(await CompanyHoliday(Monday, "Staff Day", b.Company.Id));

        var overview = ResultAssert.Succeeded(await host.Get<IAttendanceOverviewHandler>().HandleAsync(Monday, null, default));

        Assert.Equal(1, overview.Summary.Scheduled);
    }
}
