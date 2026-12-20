using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.Background;
using Apex.Hrms.Application.Organization.Branches;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Tests.Attendance;

/// <summary>The location check of punches. 0.001 degree of latitude is about 111 m; the positions are fictional.</summary>
public sealed class PunchGeofenceTests : IDisposable
{
    private const decimal Latitude = 16.91m;
    private const decimal Longitude = 96.08m;

    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private IReadOnlyList<PunchLocation> Log => host.Repository<PunchLocation>().Items;

    private static PunchPosition At(double metresNorth, double? accuracy = 10, bool mocked = false) =>
        new((double)Latitude + (metresNorth / 111_195), (double)Longitude, accuracy, mocked);

    private Task<Result<AttendanceRecordDto>> Punch(
        int employeeId, PunchPosition? position, PunchChannel channel = PunchChannel.Mobile, string kind = "CheckIn", PunchPlace? place = null) =>
        host.Get<IPunchHandler>().HandleAsync(new PunchRequest(employeeId, kind, position, place), channel, default);

    /// <summary>An employee whose branch has the mode (150 m), signed in.</summary>
    private async Task<(OrgSeed Org, EmployeeDto Employee)> SeedAsync(string mode)
    {
        var org = await host.SeedOrgAsync();
        await SetAsync(org.Branch.Id, org.Company.Id, mode, Latitude);
        var shift = await host.CreateShiftAsync();
        var employee = await host.CreateWorkerAsync(org, "mia@example.test", shift.Id);
        host.User.EmployeeId = employee.Id;
        return (org, employee);
    }

    private async Task SetAsync(int branchId, int companyId, string mode, decimal latitude)
    {
        var branch = await host.Repository<Branch>().FindAsync(branchId, default);
        ResultAssert.Succeeded(await host.Get<IUpdateHandler<BranchUpdateRequest, BranchDto>>().HandleAsync(
            branchId,
            Requests.BranchUpdate(branch!.RowVersion, companyId, branch.Code) with { GeofenceMode = mode, Latitude = latitude, Longitude = Longitude },
            default));
    }

    [Fact]
    public async Task Off_checks_nothing_and_keeps_no_position()
    {
        var (_, employee) = await SeedAsync("Off");

        ResultAssert.Succeeded(await Punch(employee.Id, At(90_000, mocked: true)));

        Assert.Empty(Log);
    }

    [Fact]
    public async Task Enforce_accepts_a_check_in_inside_the_radius_and_records_the_mobile_source()
    {
        var (org, employee) = await SeedAsync("Enforce");

        var record = ResultAssert.Succeeded(await Punch(employee.Id, At(140)));

        Assert.Equal("Mobile", record.CheckInSource);
        var row = Assert.Single(Log);
        Assert.Equal(PunchLocationVerdict.Inside, row.Verdict);
        Assert.True(row.Accepted);
        Assert.Equal(org.Branch.Id, row.BranchId);
        Assert.InRange(row.DistanceMeters!.Value, 139, 141);
    }

    [Fact]
    public async Task Enforce_refuses_a_check_in_outside_and_logs_the_attempt_without_a_record()
    {
        var (_, employee) = await SeedAsync("Enforce");

        var error = ResultAssert.Failed(await Punch(employee.Id, At(340)), ErrorType.Validation);

        Assert.Contains("340 m", error.Message, StringComparison.Ordinal);
        Assert.Contains("within 150 m", error.Message, StringComparison.Ordinal);
        Assert.Empty(host.Repository<AttendanceRecord>().Items);
        var row = Assert.Single(Log);
        Assert.Equal(PunchLocationVerdict.Outside, row.Verdict);
        Assert.False(row.Accepted);

        // Moving inside afterwards works.
        ResultAssert.Succeeded(await Punch(employee.Id, At(20)));
    }

    public static TheoryData<PunchPosition?, PunchLocationVerdict> Unusable => new()
    {
        { null, PunchLocationVerdict.NoLocation },
        { At(0, mocked: true), PunchLocationVerdict.MockLocation },
        { At(0, accuracy: 101), PunchLocationVerdict.LowAccuracy },
        { At(0, accuracy: 0), PunchLocationVerdict.LowAccuracy },
        { At(0, accuracy: null), PunchLocationVerdict.LowAccuracy },
    };

    [Theory]
    [MemberData(nameof(Unusable))]
    public async Task Enforce_refuses_a_position_it_cannot_trust(PunchPosition? position, PunchLocationVerdict verdict)
    {
        var (_, employee) = await SeedAsync("Enforce");

        ResultAssert.Failed(await Punch(employee.Id, position), ErrorType.Validation);

        Assert.Equal(verdict, Assert.Single(Log).Verdict);
    }

    [Theory]
    [MemberData(nameof(Unusable))]
    public async Task Monitor_accepts_everything_and_logs_it(PunchPosition? position, PunchLocationVerdict verdict)
    {
        var (_, employee) = await SeedAsync("Monitor");

        ResultAssert.Succeeded(await Punch(employee.Id, position, PunchChannel.Web));

        var row = Assert.Single(Log);
        Assert.Equal(verdict, row.Verdict);
        Assert.True(row.Accepted);
    }

    [Fact]
    public async Task Enforce_refuses_a_check_in_from_the_web_wherever_it_says_it_is()
    {
        var (_, employee) = await SeedAsync("Enforce");

        ResultAssert.Failed(
            await host.Get<IPunchHandler>().HandleAsync(new PunchRequest(employee.Id, "CheckIn", At(0)), default),
            ErrorType.Validation,
            "Check-in at your branch needs the mobile app.");

        Assert.Equal(PunchLocationVerdict.WebNotAllowed, Assert.Single(Log).Verdict);
    }

    [Fact]
    public async Task A_check_out_is_never_refused()
    {
        var (_, employee) = await SeedAsync("Enforce");
        ResultAssert.Succeeded(await Punch(employee.Id, At(0)));
        host.Clock.TimeNow = new TimeOnly(18, 0);

        ResultAssert.Succeeded(await Punch(employee.Id, At(5000), PunchChannel.Web, "CheckOut"));

        Assert.Equal(PunchLocationVerdict.Outside, Log[1].Verdict);
        Assert.True(Log[1].Accepted);
    }

    [Fact]
    public async Task Another_checked_site_of_the_company_is_allowed_and_an_unchecked_one_is_not()
    {
        var (org, employee) = await SeedAsync("Enforce");
        var other = await host.CreateBranchAsync(org.Company.Id, "MDY");
        await SetAsync(other.Id, org.Company.Id, "Off", Latitude + 1);
        ResultAssert.Failed(await Punch(employee.Id, At(111_195)), ErrorType.Validation);

        await SetAsync(other.Id, org.Company.Id, "Enforce", Latitude + 1);
        ResultAssert.Succeeded(await Punch(employee.Id, At(111_195)));

        Assert.Equal(other.Id, Log[^1].BranchId);
    }

    [Fact]
    public async Task A_site_of_another_company_is_not_allowed()
    {
        var (_, employee) = await SeedAsync("Enforce");
        var company = await host.CreateCompanyAsync("OTH", "Other Holdings");
        var other = await host.CreateBranchAsync(company.Id, "MDY");
        await SetAsync(other.Id, company.Id, "Enforce", Latitude + 1);

        ResultAssert.Failed(await Punch(employee.Id, At(111_195)), ErrorType.Validation);
    }

    [Fact]
    public async Task A_second_check_in_is_a_conflict_not_a_location_problem()
    {
        var (_, employee) = await SeedAsync("Enforce");
        ResultAssert.Succeeded(await Punch(employee.Id, At(0)));

        ResultAssert.Failed(await Punch(employee.Id, At(5000)), ErrorType.Conflict);

        Assert.Single(Log);
    }

    [Fact]
    public async Task The_administrator_punching_for_somebody_is_not_checked()
    {
        var (_, employee) = await SeedAsync("Enforce");
        host.User.EmployeeId = null;

        ResultAssert.Succeeded(await Punch(employee.Id, null, PunchChannel.Web));

        Assert.Empty(Log);
    }

    [Theory]
    [InlineData(null, 96.0)]
    [InlineData(91.0, 96.0)]
    [InlineData(16.0, 181.0)]
    [InlineData(double.NaN, 96.0)]
    public async Task A_position_that_does_not_exist_is_invalid(double? latitude, double? longitude)
    {
        var (_, employee) = await SeedAsync("Enforce");

        ResultAssert.FailedOnField(await Punch(employee.Id, new PunchPosition(latitude, longitude, 10)), "location");
    }

    [Theory]
    [InlineData("Off", true)]
    [InlineData("Monitor", true)]
    [InlineData("Enforce", false)]
    public async Task The_policy_tells_the_mode_of_the_callers_branch(string mode, bool web)
    {
        var (org, _) = await SeedAsync(mode);

        var policy = ResultAssert.Succeeded(await host.Get<IPunchLocationPolicyHandler>().HandleAsync(default));

        Assert.Equal((mode, web, 100), (policy.Mode, policy.WebCheckInAllowed, policy.MaxAccuracyMeters));
        Assert.Equal(mode == "Off" ? [] : [new PunchSiteDto(org.Branch.Name, 150)], policy.Sites);
    }

    [Fact]
    public async Task The_log_is_for_hr_staff_only_and_can_be_filtered()
    {
        var (_, employee) = await SeedAsync("Enforce");
        await Punch(employee.Id, At(340));
        await Punch(employee.Id, At(0));
        var query = host.Get<IQueryHandler<PunchLocationDto, PunchLocationFilter>>();

        var all = ResultAssert.Succeeded(await query.HandleAsync(new(0, 10, null, "", new PunchLocationFilter()), default));
        Assert.Equal(["Inside", "Outside"], all.Items.Select(row => row.Verdict));
        var refused = ResultAssert.Succeeded(await query.HandleAsync(new(0, 10, null, employee.EmployeeCode, new PunchLocationFilter(Accepted: false)), default));
        Assert.Equal("Outside", Assert.Single(refused.Items).Verdict);
        Assert.Empty(ResultAssert.Succeeded(await query.HandleAsync(new(0, 10, null, null, new PunchLocationFilter(DateTo: AttendanceFixtures.Monday.AddDays(-1))), default)).Items);
        ResultAssert.FailedOnField(await query.HandleAsync(new(0, 10, null, null, new PunchLocationFilter(Verdict: "Nowhere")), default), "verdict");

        // A manager: Approve without employees:Edit.
        host.Permissions.Only("attendance:View", "attendance:Approve");
        ResultAssert.Failed(await query.HandleAsync(new(0, 10, null, null, new PunchLocationFilter()), default), ErrorType.Forbidden);
    }

    private void AllowAnyLocation(int employeeId) =>
        host.Repository<Domain.Employees.Employee>().Items.Single(employee => employee.Id == employeeId).ChangeAllowAnyLocation(true);

    [Fact]
    public async Task An_employee_who_may_check_in_anywhere_is_accepted_outside_the_branch_and_the_position_is_logged()
    {
        var (_, employee) = await SeedAsync("Enforce");
        AllowAnyLocation(employee.Id);

        ResultAssert.Succeeded(await Punch(employee.Id, At(5_000)));

        var row = Assert.Single(Log);
        Assert.Equal(PunchLocationVerdict.Outside, row.Verdict);
        Assert.True(row.Accepted);
    }

    [Fact]
    public async Task An_employee_who_may_check_in_anywhere_is_accepted_without_a_position_and_from_the_web()
    {
        var (_, employee) = await SeedAsync("Enforce");
        AllowAnyLocation(employee.Id);

        ResultAssert.Succeeded(await Punch(employee.Id, null, PunchChannel.Web));

        var row = Assert.Single(Log);
        Assert.Equal(PunchLocationVerdict.NoLocation, row.Verdict);
        Assert.True(row.Accepted);
    }

    [Fact]
    public async Task The_policy_of_an_employee_who_may_check_in_anywhere_is_monitor_not_enforce()
    {
        var (_, employee) = await SeedAsync("Enforce");
        AllowAnyLocation(employee.Id);

        var policy = ResultAssert.Succeeded(await host.Get<IPunchLocationPolicyHandler>().HandleAsync(default));

        Assert.Equal("Monitor", policy.Mode);
        Assert.True(policy.WebCheckInAllowed);
    }

    [Fact]
    public async Task Another_employee_of_the_same_branch_is_still_held_to_the_branch()
    {
        var (org, anywhere) = await SeedAsync("Enforce");
        AllowAnyLocation(anywhere.Id);
        var other = await host.CreateWorkerAsync(org, "noah@example.test", anywhere.ShiftId);
        host.User.EmployeeId = other.Id;

        ResultAssert.Failed(await Punch(other.Id, At(5_000)), ErrorType.Validation);
    }

    /// <summary>Gives the employee a permission through the real background handler (the fake clock says today is 2026-11-09).</summary>
    private async Task GrantAsync(int employeeId, int? branchId, DateOnly from, DateOnly to)
    {
        host.User.EmployeeId = null;
        ResultAssert.Succeeded(await host.Get<IUpdateHandler<EmployeeBackgroundUpdateRequest, EmployeeBackgroundDto>>().HandleAsync(
            employeeId,
            new EmployeeBackgroundUpdateRequest(null, null, null, null, [new CheckInPermissionRequest(null, branchId, from, to, null)]),
            default));
        host.User.EmployeeId = employeeId;
    }

    private DateOnly Today => host.Clock.Today;

    [Fact]
    public async Task A_permission_for_any_place_lets_the_employee_check_in_outside_only_on_its_days()
    {
        var (_, employee) = await SeedAsync("Enforce");
        await GrantAsync(employee.Id, null, Today.AddDays(1), Today.AddDays(3));

        // Not yet in the period: the branch rule holds.
        ResultAssert.Failed(await Punch(employee.Id, At(5_000)), ErrorType.Validation);

        host.Clock.Today = host.Clock.Today.AddDays(1);
        ResultAssert.Succeeded(await Punch(employee.Id, At(5_000)));
        Assert.Equal(PunchLocationVerdict.Outside, Log[^1].Verdict);
        Assert.True(Log[^1].Accepted);
    }

    [Fact]
    public async Task A_permission_for_a_branch_makes_it_a_site_on_its_days_even_of_another_company()
    {
        var (_, employee) = await SeedAsync("Enforce");
        var otherCompany = await host.CreateCompanyAsync("OTH", "Other Group");
        var away = await host.CreateBranchAsync(otherCompany.Id, "FAR");
        await SetAsync(away.Id, otherCompany.Id, "Monitor", Latitude + 0.5m);
        var there = new PunchPosition((double)(Latitude + 0.5m), (double)Longitude, 10, false);

        // A branch of another company is no site by itself.
        ResultAssert.Failed(await Punch(employee.Id, there), ErrorType.Validation);

        await GrantAsync(employee.Id, away.Id, Today, Today);
        ResultAssert.Succeeded(await Punch(employee.Id, there));

        Assert.Equal((PunchLocationVerdict.Inside, away.Id), (Log[^1].Verdict, Log[^1].BranchId));
    }

    [Fact]
    public async Task A_permission_that_has_ended_no_longer_applies()
    {
        var (_, employee) = await SeedAsync("Enforce");
        await GrantAsync(employee.Id, null, Today, Today);

        host.Clock.Today = host.Clock.Today.AddDays(1);

        ResultAssert.Failed(await Punch(employee.Id, At(5_000)), ErrorType.Validation);
    }

    [Fact]
    public async Task The_policy_is_monitor_on_the_days_of_a_permission_for_any_place_and_enforce_otherwise()
    {
        var (_, employee) = await SeedAsync("Enforce");
        await GrantAsync(employee.Id, null, Today.AddDays(1), Today.AddDays(1));
        var policy = host.Get<IPunchLocationPolicyHandler>();

        Assert.Equal("Enforce", ResultAssert.Succeeded(await policy.HandleAsync(default)).Mode);

        host.Clock.Today = host.Clock.Today.AddDays(1);

        Assert.Equal("Monitor", ResultAssert.Succeeded(await policy.HandleAsync(default)).Mode);
    }

    private async Task<IReadOnlyList<PunchPlaceDto>> PlacesAsync() =>
        ResultAssert.Succeeded(await host.Get<IPunchLocationPolicyHandler>().HandleAsync(default)).Places ?? [];

    private async Task<(BranchDto Away, PunchPosition There)> AwayBranchAsync(OrgSeed org)
    {
        var away = await host.CreateBranchAsync(org.Company.Id, "FAR");
        await SetAsync(away.Id, org.Company.Id, "Monitor", Latitude + 0.5m);
        return (away, new PunchPosition((double)(Latitude + 0.5m), (double)Longitude, 10, false));
    }

    [Fact]
    public async Task There_is_nothing_to_choose_without_a_permission_today()
    {
        var (_, employee) = await SeedAsync("Enforce");

        Assert.Empty(await PlacesAsync());

        // A permission for another day does not count.
        await GrantAsync(employee.Id, null, Today.AddDays(1), Today.AddDays(1));
        Assert.Empty(await PlacesAsync());
    }

    [Fact]
    public async Task The_places_are_the_own_branch_then_the_permitted_branches_then_any_place()
    {
        var (org, employee) = await SeedAsync("Enforce");
        var (away, _) = await AwayBranchAsync(org);
        await GrantAsync(employee.Id, away.Id, Today, Today);
        AllowAnyLocation(employee.Id);

        var places = await PlacesAsync();

        Assert.Equal(3, places.Count);
        Assert.Equal((org.Branch.Id, false), (places[0].BranchId, places[0].AnyPlace));
        Assert.Equal((away.Id, false), (places[1].BranchId, places[1].AnyPlace));
        Assert.Equal((null, true), (places[2].BranchId, places[2].AnyPlace));
    }

    [Fact]
    public async Task A_permission_for_any_place_alone_offers_the_own_branch_and_any_place()
    {
        var (org, employee) = await SeedAsync("Enforce");
        await GrantAsync(employee.Id, null, Today, Today);

        var places = await PlacesAsync();

        Assert.Equal([(int?)org.Branch.Id, null], places.Select(place => place.BranchId));
        Assert.True(places[1].AnyPlace);
    }

    [Fact]
    public async Task Nothing_is_offered_where_the_check_of_the_own_branch_is_off()
    {
        var (_, employee) = await SeedAsync("Off");
        AllowAnyLocation(employee.Id);

        Assert.Empty(await PlacesAsync());
    }

    [Fact]
    public async Task Choosing_the_own_branch_holds_the_employee_to_it_even_with_a_permission_for_any_place()
    {
        var (org, employee) = await SeedAsync("Enforce");
        await GrantAsync(employee.Id, null, Today, Today);

        ResultAssert.Failed(await Punch(employee.Id, At(5_000), place: new PunchPlace(org.Branch.Id)), ErrorType.Validation);
        Assert.False(Log[^1].Accepted);

        ResultAssert.Succeeded(await Punch(employee.Id, At(10), place: new PunchPlace(org.Branch.Id)));
        Assert.Equal((PunchLocationVerdict.Inside, org.Branch.Id), (Log[^1].Verdict, Log[^1].BranchId));
    }

    [Fact]
    public async Task Choosing_any_place_accepts_the_check_in_and_logs_the_position()
    {
        var (_, employee) = await SeedAsync("Enforce");
        await GrantAsync(employee.Id, null, Today, Today);

        ResultAssert.Succeeded(await Punch(employee.Id, At(5_000), place: new PunchPlace(AnyPlace: true)));

        Assert.Equal(PunchLocationVerdict.Outside, Log[^1].Verdict);
        Assert.True(Log[^1].Accepted);
    }

    [Fact]
    public async Task Choosing_any_place_without_the_permission_is_refused()
    {
        var (_, employee) = await SeedAsync("Enforce");

        ResultAssert.Failed(await Punch(employee.Id, At(10), place: new PunchPlace(AnyPlace: true)), ErrorType.Validation);

        Assert.False(Log[^1].Accepted);
    }

    [Fact]
    public async Task Choosing_a_permitted_branch_judges_the_position_against_that_branch_only()
    {
        var (org, employee) = await SeedAsync("Enforce");
        var (away, there) = await AwayBranchAsync(org);
        await GrantAsync(employee.Id, away.Id, Today, Today);

        // Inside the own branch but the chosen one is the other: refused.
        ResultAssert.Failed(await Punch(employee.Id, At(10), place: new PunchPlace(away.Id)), ErrorType.Validation);

        ResultAssert.Succeeded(await Punch(employee.Id, there, place: new PunchPlace(away.Id)));
        Assert.Equal((PunchLocationVerdict.Inside, away.Id), (Log[^1].Verdict, Log[^1].BranchId));
    }

    [Fact]
    public async Task Choosing_a_branch_that_is_not_permitted_today_is_refused()
    {
        var (org, employee) = await SeedAsync("Enforce");
        var (away, there) = await AwayBranchAsync(org);
        await GrantAsync(employee.Id, away.Id, Today.AddDays(1), Today.AddDays(1));

        ResultAssert.Failed(await Punch(employee.Id, there, place: new PunchPlace(away.Id)), ErrorType.Validation);
        ResultAssert.Failed(await Punch(employee.Id, there, place: new PunchPlace(9_999)), ErrorType.Validation);
    }

    [Fact]
    public async Task A_check_out_ignores_the_place()
    {
        var (_, employee) = await SeedAsync("Enforce");
        ResultAssert.Succeeded(await Punch(employee.Id, At(10)));
        host.Clock.TimeNow = new TimeOnly(18, 0);

        ResultAssert.Succeeded(await Punch(employee.Id, At(5_000), kind: "CheckOut", place: new PunchPlace(AnyPlace: true)));
    }

    [Fact]
    public async Task Without_a_place_the_usual_rule_holds()
    {
        var (_, employee) = await SeedAsync("Enforce");
        await GrantAsync(employee.Id, null, Today, Today);

        ResultAssert.Succeeded(await Punch(employee.Id, At(5_000)));
    }

    [Fact]
    public async Task Old_rows_are_removed()
    {
        var (_, employee) = await SeedAsync("Monitor");
        await Punch(employee.Id, At(0));
        var retention = host.Get<IPunchLocationRetention>();

        Assert.Equal(0, await retention.RemoveAsync(host.Clock.UtcNow.UtcDateTime, default));
        Assert.Equal(1, await retention.RemoveAsync(host.Clock.UtcNow.UtcDateTime.AddSeconds(1), default));
        Assert.Empty(Log);
    }
}
