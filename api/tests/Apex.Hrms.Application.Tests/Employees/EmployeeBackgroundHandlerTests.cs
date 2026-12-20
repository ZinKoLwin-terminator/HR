using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.Background;
using Apex.Hrms.Application.Organization.Branches;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Tests.Employees;

/// <summary>
/// GET and PUT /api/employees/{id}/background through the real handlers: the employee scope, the one version token over the
/// three lists, the list replacement (change in place, add, remove), the error keys the Angular form reads and the per-employee
/// lock. The fake clock says today is 2026-11-09. All data is fictional.
/// </summary>
public sealed class EmployeeBackgroundHandlerTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private static FamilyMemberRequest Member(
        string? name = "Test Spouse",
        string? relationship = "Spouse",
        int? id = null,
        string? phone = null,
        DateOnly? dateOfBirth = null,
        bool? dependent = null) => new(id, name, relationship, dateOfBirth, Occupation: null, phone, dependent);

    private static WorkExperienceRequest Job(
        string? company = "Example Trading Co",
        DateOnly? start = null,
        DateOnly? end = null,
        int? id = null) => new(id, company, "Clerk", start ?? new DateOnly(2015, 1, 1), end, Responsibilities: null, ReasonForLeaving: null);

    private static QualificationRequest Qualification(
        string? type = "Degree",
        string? name = "B.Sc. (Test)",
        int? year = 2012,
        int? id = null) => new(id, type, name, "Example University", FieldOfStudy: null, year, Grade: null);

    private static EmployeeBackgroundUpdateRequest Request(
        IReadOnlyList<FamilyMemberRequest?>? family = null,
        IReadOnlyList<WorkExperienceRequest?>? jobs = null,
        IReadOnlyList<QualificationRequest?>? qualifications = null,
        string? version = null) => new(family, jobs, qualifications, version);

    private Task<Result<EmployeeBackgroundDto>> Get(int employeeId) =>
        host.Get<IGetByIdHandler<EmployeeBackgroundDto>>().HandleAsync(employeeId, default);

    private Task<Result<EmployeeBackgroundDto>> Put(int employeeId, EmployeeBackgroundUpdateRequest request) =>
        host.Get<IUpdateHandler<EmployeeBackgroundUpdateRequest, EmployeeBackgroundDto>>().HandleAsync(employeeId, request, default);

    private async Task<EmployeeDto> EmployeeAsync(string email = "mia.hartley@example.test") =>
        await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(await OrgAsync(), email: email));

    private OrgSeed? org;

    private async Task<OrgSeed> OrgAsync() => org ??= await host.SeedOrgAsync();

    [Fact]
    public async Task An_employee_without_background_has_empty_lists_and_no_version()
    {
        var employee = await EmployeeAsync();

        var background = ResultAssert.Succeeded(await Get(employee.Id));

        Assert.Equal(employee.Id, background.EmployeeId);
        Assert.Empty(background.Family);
        Assert.Empty(background.WorkExperience);
        Assert.Empty(background.Qualifications);
        Assert.Null(background.Version);
    }

    [Fact]
    public async Task The_first_save_needs_no_version_and_returns_the_rows_in_profile_order_with_a_version()
    {
        var employee = await EmployeeAsync();

        var saved = ResultAssert.Succeeded(await Put(employee.Id, Request(
            [Member("Test Spouse", dependent: true), Member("Test Child", "Child", dateOfBirth: new DateOnly(2015, 3, 2))],
            [Job("Older Co", new DateOnly(2010, 1, 1), new DateOnly(2012, 1, 1)), Job("Newer Co", new DateOnly(2016, 1, 1)), Job("Same Start Co", new DateOnly(2010, 1, 1), new DateOnly(2011, 1, 1))],
            [Qualification(name: "No year", year: null), Qualification(name: "Old", year: 2005), Qualification("Training", "Recent", 2020)])));

        Assert.Equal(["Test Spouse", "Test Child"], saved.Family.Select(member => member.Name));
        Assert.Equal("Child", saved.Family[1].Relationship);
        Assert.True(saved.Family[0].IsDependent);
        Assert.False(saved.Family[1].IsDependent);
        Assert.Equal(new DateOnly(2015, 3, 2), saved.Family[1].DateOfBirth);
        Assert.Equal(["Newer Co", "Older Co", "Same Start Co"], saved.WorkExperience.Select(job => job.CompanyName));
        Assert.Equal(["Recent", "Old", "No year"], saved.Qualifications.Select(qualification => qualification.Name));
        Assert.Equal("Training", saved.Qualifications[0].Type);
        Assert.All(saved.Family, member => Assert.True(member.Id > 0));
        Assert.NotNull(saved.Version);
        Assert.Equal(16, saved.Version.Length);

        var read = ResultAssert.Succeeded(await Get(employee.Id));
        Assert.Equal(saved.Version, read.Version);
        Assert.Equal(saved.Family.Select(member => member.Id), read.Family.Select(member => member.Id));
        Assert.Equal(saved.WorkExperience.Select(job => job.Id), read.WorkExperience.Select(job => job.Id));
    }

    [Fact]
    public async Task The_activity_entry_names_the_employee_by_code_and_nothing_of_the_background()
    {
        var employee = await EmployeeAsync();

        ResultAssert.Succeeded(await Put(employee.Id, Request([Member("Test Spouse", phone: "+95 9 555 0199")], [Job("Example Trading Co")])));

        Assert.Equal($"Employee background \"{employee.EmployeeCode}\" updated", host.ActivityLog.LastMessage);
        Assert.Equal("employee", host.ActivityLog.Entries[^1].Category);
        Assert.DoesNotContain(host.ActivityLog.Messages, message => message.Contains("Spouse", StringComparison.Ordinal) || message.Contains("Example", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_save_changes_listed_rows_in_place_adds_new_rows_removes_the_rest_and_moves_the_version()
    {
        var employee = await EmployeeAsync();
        var first = ResultAssert.Succeeded(await Put(employee.Id, Request(
            [Member("Test Spouse"), Member("Test Child", "Child")],
            [Job()],
            [Qualification()])));
        var spouse = first.Family[0];

        var second = ResultAssert.Succeeded(await Put(employee.Id, Request(
            [Member("Renamed Spouse", id: spouse.Id), Member("Test Mother", "Mother")],
            jobs: null,
            [Qualification(name: "Changed", id: first.Qualifications[0].Id)],
            first.Version)));

        Assert.Equal(spouse.Id, second.Family[0].Id);
        Assert.Equal("Renamed Spouse", second.Family[0].Name);
        Assert.Equal("Test Mother", second.Family[1].Name);
        Assert.DoesNotContain(second.Family, member => member.Id == first.Family[1].Id);
        Assert.Empty(second.WorkExperience);
        Assert.Equal(first.Qualifications[0].Id, second.Qualifications[0].Id);
        Assert.Equal("Changed", second.Qualifications[0].Name);
        Assert.NotEqual(first.Version, second.Version);
        Assert.Equal(2, host.Repository<EmployeeFamilyMember>().Items.Count);
        Assert.Empty(host.Repository<EmployeeWorkExperience>().Items);
        Assert.Equal(second.Version, ResultAssert.Succeeded(await Get(employee.Id)).Version);
    }

    [Fact]
    public async Task Removing_a_row_alone_moves_the_version_and_removing_every_row_clears_it()
    {
        var employee = await EmployeeAsync();
        var first = ResultAssert.Succeeded(await Put(employee.Id, Request([Member("Test Spouse"), Member("Test Child", "Child")])));

        var fewer = ResultAssert.Succeeded(await Put(employee.Id, Request([Member("Test Spouse", id: first.Family[0].Id)], version: first.Version)));
        var none = ResultAssert.Succeeded(await Put(employee.Id, Request(version: fewer.Version)));

        Assert.NotEqual(first.Version, fewer.Version);
        Assert.Null(none.Version);
        Assert.Empty(host.Repository<EmployeeFamilyMember>().Items);
    }

    [Fact]
    public async Task A_stale_missing_or_unexpected_version_is_a_conflict_and_a_malformed_one_a_field_error()
    {
        var employee = await EmployeeAsync();
        var first = ResultAssert.Succeeded(await Put(employee.Id, Request([Member()])));
        // The second save also adds a row: the in-memory fake gives new row versions only to added rows, while SQL Server also
        // stamps a row changed in place, so a row added is what moves the token in both.
        var second = ResultAssert.Succeeded(await Put(employee.Id, Request([Member("Changed", id: first.Family[0].Id), Member("Test Child", "Child")], version: first.Version)));

        ResultAssert.Failed(await Put(employee.Id, Request([Member()], version: first.Version)), ErrorType.Conflict);
        ResultAssert.Failed(await Put(employee.Id, Request([Member()], version: null)), ErrorType.Conflict);
        ResultAssert.FailedOnField(await Put(employee.Id, Request([Member()], version: "not-a-token")), "version");
        ResultAssert.FailedOnField(await Put(employee.Id, Request([Member()], version: Convert.ToBase64String(new byte[8]))), "version");

        // A well-formed token for an employee who has no rows yet is not current either.
        var other = await EmployeeAsync("bo.test@example.test");
        ResultAssert.Failed(await Put(other.Id, Request([Member()], version: second.Version)), ErrorType.Conflict);
        Assert.Equal(["Changed", "Test Child"], host.Repository<EmployeeFamilyMember>().Items.Select(member => member.Name));
    }

    [Fact]
    public async Task An_id_that_is_not_a_row_of_this_employee_and_list_is_a_conflict()
    {
        var employee = await EmployeeAsync();
        var other = await EmployeeAsync("bo.test@example.test");
        var theirs = ResultAssert.Succeeded(await Put(other.Id, Request([Member("Their Spouse")])));
        var mine = ResultAssert.Succeeded(await Put(employee.Id, Request([Member("My Spouse")], [Job()])));

        ResultAssert.Failed(await Put(employee.Id, Request([Member("Taken", id: theirs.Family[0].Id)], version: mine.Version)), ErrorType.Conflict);
        ResultAssert.Failed(await Put(employee.Id, Request([Member("Ghost", id: 9999)], version: mine.Version)), ErrorType.Conflict);
        ResultAssert.Failed(await Put(employee.Id, Request(jobs: [Job(id: mine.Family[0].Id)], version: mine.Version)), ErrorType.Conflict);

        Assert.Equal("Their Spouse", host.Repository<EmployeeFamilyMember>().Items.Single(member => member.EmployeeId == other.Id).Name);
        Assert.Equal("My Spouse", host.Repository<EmployeeFamilyMember>().Items.Single(member => member.EmployeeId == employee.Id).Name);
    }

    [Fact]
    public async Task Row_errors_are_keyed_by_list_zero_based_index_and_camel_case_field()
    {
        var employee = await EmployeeAsync();
        var saves = host.UnitOfWork.SaveCount;

        var rules = await Put(employee.Id, Request(
            [Member(), Member(name: " ")],
            [Job(start: new DateOnly(2018, 1, 1), end: new DateOnly(2017, 1, 1))],
            [Qualification(year: 2027)]));
        var shape = await Put(employee.Id, Request(
            [Member(), Member(phone: "call me"), Member(relationship: "Cousin"), Member(relationship: " ")],
            qualifications: [Qualification(type: "PhD")]));

        var ruleErrors = ResultAssert.Failed(rules, ErrorType.Validation).FieldErrors!;
        Assert.Equal(["family.1.name", "qualifications.0.yearCompleted", "workExperience.0.endDate"], ruleErrors.Keys.Order(StringComparer.Ordinal));
        Assert.Equal(["End date cannot be before the start date."], ruleErrors["workExperience.0.endDate"]);
        var shapeErrors = ResultAssert.Failed(shape, ErrorType.Validation).FieldErrors!;
        Assert.Equal(["family.1.phone", "family.2.relationship", "family.3.relationship", "qualifications.0.type"], shapeErrors.Keys.Order(StringComparer.Ordinal));
        Assert.Equal(["Enter a valid phone number."], shapeErrors["family.1.phone"]);
        Assert.Equal(["Relationship must be Spouse, Child, Father, Mother, Sibling or Other."], shapeErrors["family.2.relationship"]);
        Assert.Equal(["Relationship is required."], shapeErrors["family.3.relationship"]);
        Assert.Empty(host.Repository<EmployeeFamilyMember>().Items);
        Assert.Equal(saves, host.UnitOfWork.SaveCount);
    }

    [Fact]
    public async Task A_list_of_more_than_twenty_rows_is_refused()
    {
        var employee = await EmployeeAsync();

        var tooMany = await Put(employee.Id, Request([.. Enumerable.Range(0, 21).Select(_ => Member())]));

        Assert.Equal(["Add at most 20 family members."], ResultAssert.FailedOnField(tooMany, "family").FieldErrors!["family"]);
    }

    [Fact]
    public async Task A_list_over_the_limit_gets_only_its_list_error_and_its_rows_are_not_checked()
    {
        var employee = await EmployeeAsync();
        IReadOnlyList<FamilyMemberRequest?> emptyFamily = [.. Enumerable.Range(0, 25).Select(_ => new FamilyMemberRequest(null, null, null, null, null, null, null))];
        IReadOnlyList<QualificationRequest?> nullQualifications = [.. Enumerable.Range(0, 25).Select(_ => (QualificationRequest?)null)];

        var result = await Put(employee.Id, Request(emptyFamily, [Job(), null], nullQualifications));

        // The work experience list is within the limit, so its rows are still checked.
        var errors = ResultAssert.Failed(result, ErrorType.Validation).FieldErrors!;
        Assert.Equal(["family", "qualifications", "workExperience.1"], errors.Keys.Order(StringComparer.Ordinal));
        Assert.Equal(["Add at most 20 qualifications."], errors["qualifications"]);
    }

    [Fact]
    public async Task A_null_row_is_refused_and_the_rows_after_it_are_still_checked()
    {
        var employee = await EmployeeAsync();

        var nullRow = await Put(employee.Id, Request([Member(), null, Member(phone: "call me")]));

        Assert.Equal(["family.1", "family.2.phone"], ResultAssert.FailedOnField(nullRow, "family.1").FieldErrors!.Keys.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task A_read_holds_the_lock_of_its_employee_so_it_never_sees_half_of_a_save()
    {
        var employee = await EmployeeAsync();
        var name = $"employee-background-{employee.Id}";
        var commits = host.UnitOfWork.Commits;

        ResultAssert.Succeeded(await Get(employee.Id));
        Assert.Equal(name, host.UnitOfWork.TransactionLocks[^1]);
        Assert.Equal(commits + 1, host.UnitOfWork.Commits);

        host.UnitOfWork.HeldElsewhere.Add(name);
        ResultAssert.Failed(await Get(employee.Id), ErrorType.Conflict, "Another change to this employee's background is in progress. Try again.");

        // Outside the scope the lock is never asked for: the 404 comes first.
        var locks = host.UnitOfWork.TransactionLocks.Count;
        ResultAssert.Failed(await Get(9999), ErrorType.NotFound);
        Assert.Equal(locks, host.UnitOfWork.TransactionLocks.Count);
    }

    [Fact]
    public async Task Lists_of_exactly_twenty_rows_are_accepted()
    {
        var employee = await EmployeeAsync();
        var twenty = await Put(employee.Id, Request([.. Enumerable.Range(0, 20).Select(_ => Member())]));

        Assert.Equal(20, ResultAssert.Succeeded(twenty).Family.Count);
    }

    [Fact]
    public async Task A_missing_employee_is_not_found_for_both_reading_and_saving()
    {
        ResultAssert.Failed(await Get(9999), ErrorType.NotFound);
        ResultAssert.Failed(await Put(9999, Request([Member()])), ErrorType.NotFound);
    }

    [Fact]
    public async Task Outside_the_employee_scope_the_background_does_not_exist()
    {
        var manager = await EmployeeAsync("maya@example.test");
        var report = await EmployeeAsync("ria@example.test");
        var stranger = await EmployeeAsync("nora@example.test");
        ResultAssert.Succeeded(await Put(stranger.Id, Request([Member()])));

        host.User.EmployeeId = manager.Id;
        host.Team.Set([report.Id]);
        host.Permissions.Only("employees:ViewSensitive", "employees:EditSensitive");

        ResultAssert.Failed(await Get(stranger.Id), ErrorType.NotFound);
        ResultAssert.Failed(await Put(stranger.Id, Request(version: null)), ErrorType.NotFound);
        ResultAssert.Succeeded(await Get(report.Id));
        ResultAssert.Succeeded(await Get(manager.Id));
        Assert.Single(host.Repository<EmployeeFamilyMember>().Items);
    }

    [Fact]
    public async Task A_save_holds_the_lock_of_its_employee_and_a_busy_lock_is_a_conflict()
    {
        var employee = await EmployeeAsync();
        var name = $"employee-background-{employee.Id}";
        var commits = host.UnitOfWork.Commits;

        var saved = ResultAssert.Succeeded(await Put(employee.Id, Request([Member()])));
        Assert.Equal(name, host.UnitOfWork.TransactionLocks[^1]);
        Assert.Equal(commits + 1, host.UnitOfWork.Commits);

        host.UnitOfWork.HeldElsewhere.Add(name);
        var busy = await Put(employee.Id, Request(version: saved.Version));

        ResultAssert.Failed(busy, ErrorType.Conflict, "Another change to this employee's background is in progress. Try again.");
        Assert.Single(host.Repository<EmployeeFamilyMember>().Items);
    }

    [Fact]
    public async Task A_conflict_while_saving_is_returned_and_nothing_is_committed()
    {
        var employee = await EmployeeAsync();
        var (commits, rollBacks) = (host.UnitOfWork.Commits, host.UnitOfWork.RollBacks);
        host.UnitOfWork.FailNextSaveWith = RowVersionToken.Stale;

        ResultAssert.Failed(await Put(employee.Id, Request([Member()])), ErrorType.Conflict);
        Assert.Equal(commits, host.UnitOfWork.Commits);
        Assert.Equal(rollBacks + 1, host.UnitOfWork.RollBacks);
    }

    [Fact]
    public void The_version_token_is_the_highest_row_version_and_the_row_count()
    {
        Assert.Null(BackgroundVersion.Of(EmployeeBackgroundRows.Empty));
        Assert.True(BackgroundVersion.Check(null, EmployeeBackgroundRows.Empty).IsSuccess);
        Assert.True(BackgroundVersion.Check("  ", EmployeeBackgroundRows.Empty).IsSuccess);
        Assert.False(BackgroundVersion.IsWellFormed(null));
        Assert.False(BackgroundVersion.IsWellFormed(Convert.ToBase64String(new byte[8])));
        Assert.True(BackgroundVersion.IsWellFormed(Convert.ToBase64String(new byte[12])));
    }

    // ---- Nobody changes their own background ----

    [Fact]
    public async Task Changing_ones_own_background_is_forbidden_for_every_role_and_writes_nothing()
    {
        var employee = await EmployeeAsync();
        host.User.EmployeeId = employee.Id;
        var (saves, locks) = (host.UnitOfWork.SaveCount, host.UnitOfWork.TransactionLocks.Count);

        // The test host grants every permission: an HR Administrator linked to this employee.
        var own = await Put(employee.Id, Request([Member()]));
        var invalidOwn = await Put(employee.Id, Request([Member(name: " ")], version: "not-a-token"));

        ResultAssert.Failed(own, ErrorType.Forbidden, EmployeeBackgroundAccess.OwnBackgroundMessage);
        Assert.Equal("You cannot change your own family, work experience or qualifications.", own.Error.Message);
        ResultAssert.Failed(invalidOwn, ErrorType.Forbidden);
        Assert.Empty(host.Repository<EmployeeFamilyMember>().Items);
        Assert.Equal((saves, locks), (host.UnitOfWork.SaveCount, host.UnitOfWork.TransactionLocks.Count));

        // Reading it stays allowed.
        Assert.Empty(ResultAssert.Succeeded(await Get(employee.Id)).Family);
    }

    [Fact]
    public async Task A_linked_caller_changes_another_employees_background_and_an_unlinked_caller_any()
    {
        var caller = await EmployeeAsync("maya@example.test");
        var other = await EmployeeAsync("ria@example.test");

        host.User.EmployeeId = caller.Id;
        ResultAssert.Succeeded(await Put(other.Id, Request([Member("Test Spouse")])));

        // The built-in administrator has no employee: never refused for this.
        host.User.EmployeeId = null;
        ResultAssert.Succeeded(await Put(caller.Id, Request([Member("Test Spouse")])));
        Assert.Equal(2, host.Repository<EmployeeFamilyMember>().Items.Count);
    }

    [Fact]
    public async Task Outside_the_scope_ones_own_rule_does_not_matter_the_record_is_not_found()
    {
        ResultAssert.Failed(await Put(9999, Request([Member()])), ErrorType.NotFound);
        host.User.EmployeeId = 9999;
        ResultAssert.Failed(await Put(9999, Request([Member()])), ErrorType.NotFound);
    }

    // ---- Family members of former employees ----

    private async Task<EmployeeDto> ExitAsync(EmployeeDto employee, DateOnly exitDate, string status = "Resigned") =>
        ResultAssert.Succeeded(await host.Command<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(employee.Id, Requests.Version(employee.RowVersion), exitDate, status)));

    [Fact]
    public async Task Family_members_of_employees_who_left_before_the_cutoff_are_removed_and_nothing_else()
    {
        // Today is 2026-11-09; with 365 days the cutoff is 2025-11-09 (exit dates before it are past the period).
        var cutoff = new DateOnly(2025, 11, 9);
        var longGone = await EmployeeAsync("gone@example.test");
        var onTheCutoff = await EmployeeAsync("edge@example.test");
        var reinstated = await EmployeeAsync("back@example.test");
        var current = await EmployeeAsync("here@example.test");
        foreach (var employee in new[] { longGone, onTheCutoff, reinstated, current })
        {
            ResultAssert.Succeeded(await Put(employee.Id, Request([Member("Test Spouse"), Member("Test Child", "Child")], [Job()], [Qualification()])));
        }

        await ExitAsync(longGone, cutoff.AddDays(-1), "Terminated");
        await ExitAsync(onTheCutoff, cutoff);
        var left = await ExitAsync(reinstated, new DateOnly(2025, 1, 31));
        ResultAssert.Succeeded(await host.Command<ReinstateEmployeeCommand, EmployeeDto>(
            new ReinstateEmployeeCommand(reinstated.Id, Requests.Version(left.RowVersion), "Active")));

        var retention = host.Get<IFamilyMemberRetention>();
        var removed = await retention.RemoveAsync(cutoff, default);
        var again = await retention.RemoveAsync(cutoff, default);

        Assert.Equal(2, removed);
        Assert.Equal(0, again);
        Assert.DoesNotContain(host.Repository<EmployeeFamilyMember>().Items, member => member.EmployeeId == longGone.Id);
        Assert.Equal(6, host.Repository<EmployeeFamilyMember>().Items.Count);
        Assert.Equal(4, host.Repository<EmployeeWorkExperience>().Items.Count);
        Assert.Equal(4, host.Repository<EmployeeQualification>().Items.Count);
    }

    private static CheckInPermissionRequest Permission(int? branchId, int? id = null, DateOnly? from = null, DateOnly? to = null) =>
        new(id, branchId, from ?? new DateOnly(2026, 11, 10), to ?? new DateOnly(2026, 11, 14), "Cover at the other branch");

    private static EmployeeBackgroundUpdateRequest PermissionsRequest(string? version, params CheckInPermissionRequest?[] rows) =>
        new(null, null, null, version, rows);

    /// <summary>Gives the seeded branch a location, as a branch needs before an employee can be sent there.</summary>
    private async Task GiveBranchALocationAsync(OrgSeed seed)
    {
        var branch = await host.Repository<Branch>().FindAsync(seed.Branch.Id, default);
        ResultAssert.Succeeded(await host.Get<IUpdateHandler<BranchUpdateRequest, BranchDto>>().HandleAsync(
            branch!.Id,
            Requests.BranchUpdate(branch.RowVersion, seed.Company.Id, branch.Code) with { GeofenceMode = "Monitor", Latitude = 16.91m, Longitude = 96.08m },
            default));
    }

    [Fact]
    public async Task Check_in_permissions_are_saved_with_the_background_and_changed_like_the_other_lists()
    {
        var employee = await EmployeeAsync();
        await GiveBranchALocationAsync(await OrgAsync());
        var branchId = (await OrgAsync()).Branch.Id;

        var first = ResultAssert.Succeeded(await Put(employee.Id, PermissionsRequest(null, Permission(branchId), Permission(null, from: new DateOnly(2026, 12, 1), to: new DateOnly(2026, 12, 3)))));

        // Newest period first; no branch is any place.
        Assert.Equal([new DateOnly(2026, 12, 1), new DateOnly(2026, 11, 10)], first.CheckInPermissions!.Select(row => row.DateFrom));
        Assert.Null(first.CheckInPermissions![0].BranchId);
        Assert.Equal(branchId, first.CheckInPermissions[1].BranchId);
        Assert.NotNull(first.Version);
        Assert.Equal(first.CheckInPermissions!.Select(row => row.Id), ResultAssert.Succeeded(await Get(employee.Id)).CheckInPermissions!.Select(row => row.Id));

        var keep = first.CheckInPermissions[1];
        var second = ResultAssert.Succeeded(await Put(employee.Id, PermissionsRequest(first.Version, Permission(branchId, id: keep.Id, to: new DateOnly(2026, 11, 20)))));

        var only = Assert.Single(second.CheckInPermissions!);
        Assert.Equal((keep.Id, new DateOnly(2026, 11, 20)), (only.Id, only.DateTo));
        Assert.NotEqual(first.Version, second.Version);
    }

    [Fact]
    public async Task A_check_in_permission_for_an_unknown_branch_or_one_without_a_location_is_refused_on_that_row()
    {
        var employee = await EmployeeAsync();
        var seed = await OrgAsync();

        // The seeded branch has no location yet.
        ResultAssert.FailedOnField(await Put(employee.Id, PermissionsRequest(null, Permission(seed.Branch.Id))), "checkInPermissions.0.branchId");
        ResultAssert.FailedOnField(await Put(employee.Id, PermissionsRequest(null, Permission(null), Permission(987_654))), "checkInPermissions.1.branchId");

        // Any place needs no branch, so it is fine without a location anywhere.
        ResultAssert.Succeeded(await Put(employee.Id, PermissionsRequest(null, Permission(null))));
    }

    [Fact]
    public async Task Nobody_changes_their_own_check_in_permissions()
    {
        var employee = await EmployeeAsync();
        host.User.EmployeeId = employee.Id;

        ResultAssert.Failed(await Put(employee.Id, PermissionsRequest(null, Permission(null))), ErrorType.Forbidden);
    }
}
