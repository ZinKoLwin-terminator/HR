using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Tests.Employees;

/// <summary>
/// The background rules (family, work experience, qualifications) and the plan that replaces the stored lists. Field errors are
/// keyed by list, zero-based index and camelCase field, as the Angular form reads them. Today is 2026-11-09. All data is fictional.
/// </summary>
public sealed class EmployeeBackgroundTests
{
    private const int EmployeeId = 7;

    private static readonly DateOnly Today = new(2026, 11, 9);

    private static FamilyMemberDetails Member(
        string name = "Test Spouse",
        FamilyRelationship relationship = FamilyRelationship.Spouse,
        DateOnly? dateOfBirth = null,
        string? occupation = null,
        string? phone = null,
        bool dependent = false) => new(name, relationship, dateOfBirth, occupation, phone, dependent);

    private static WorkExperienceDetails Job(
        string company = "Example Trading Co",
        string title = "Clerk",
        DateOnly? start = null,
        DateOnly? end = null,
        string? responsibilities = null,
        string? reason = null) => new(company, title, start ?? new DateOnly(2015, 1, 1), end, responsibilities, reason);

    private static QualificationDetails Qualification(
        QualificationType type = QualificationType.Degree,
        string name = "B.Sc. (Test)",
        string institution = "Example University",
        string? field = null,
        int? year = 2012,
        string? grade = null) => new(type, name, institution, field, year, grade);

    private static EmployeeBackgroundDetails Background(
        IEnumerable<BackgroundRow<FamilyMemberDetails>>? family = null,
        IEnumerable<BackgroundRow<WorkExperienceDetails>>? jobs = null,
        IEnumerable<BackgroundRow<QualificationDetails>>? qualifications = null) =>
        new([.. family ?? []], [.. jobs ?? []], [.. qualifications ?? []]);

    private static BackgroundRow<T> New<T>(T details) => new(null, details);

    private static IReadOnlyDictionary<string, string[]> Errors(EmployeeBackgroundDetails details)
    {
        var result = EmployeeBackgroundRules.Validate(details, Today).ToResult();
        Assert.True(result.IsFailure, "Expected a failure.");
        return result.Error.FieldErrors!;
    }

    /// <summary>Saves a first background and gives every row an id, as the database would.</summary>
    private static EmployeeBackgroundRows Stored(EmployeeBackgroundDetails details)
    {
        var planned = EmployeeBackgroundRules.Plan(EmployeeId, EmployeeBackgroundRows.Empty, details, Today);
        Assert.True(planned.IsSuccess, planned.IsFailure ? planned.Error.Message : null);
        var id = 0;
        foreach (var row in planned.Value.Added.All)
        {
            typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(row, ++id);
        }

        return planned.Value.Added;
    }

    [Fact]
    public void A_valid_background_has_no_violations_and_texts_are_trimmed_with_blank_optionals_stored_as_null()
    {
        var details = Background(
            [New(Member("  Test Spouse  ", occupation: "  ", phone: " +95 9 555 0101 ", dependent: true))],
            [New(Job(" Example Trading Co ", " Clerk ", end: new DateOnly(2018, 6, 30), reason: " "))],
            [New(Qualification(name: " B.Sc. (Test) ", institution: " Example University ", grade: ""))]);

        Assert.False(EmployeeBackgroundRules.Validate(details, Today).Any);
        var stored = Stored(details);

        var member = Assert.Single(stored.Family);
        Assert.Equal(EmployeeId, member.EmployeeId);
        Assert.Equal("Test Spouse", member.Name);
        Assert.Null(member.Occupation);
        Assert.Equal("+95 9 555 0101", member.Phone);
        Assert.True(member.IsDependent);
        var job = Assert.Single(stored.WorkExperience);
        Assert.Equal("Example Trading Co", job.CompanyName);
        Assert.Equal("Clerk", job.JobTitle);
        Assert.Null(job.ReasonForLeaving);
        var qualification = Assert.Single(stored.Qualifications);
        Assert.Equal("B.Sc. (Test)", qualification.Name);
        Assert.Equal((short)2012, qualification.YearCompleted);
        Assert.Null(qualification.Grade);
    }

    [Fact]
    public void Family_rules_are_keyed_by_list_index_and_field()
    {
        var errors = Errors(Background(
        [
            New(Member()),
            New(Member(name: " ", dateOfBirth: Today.AddDays(1), occupation: new string('o', 81), phone: new string('1', 26))),
            New(Member(name: new string('n', 81), relationship: (FamilyRelationship)99)),
        ]));

        Assert.Equal(["Name is required."], errors["family.1.name"]);
        Assert.Equal(["Date of birth cannot be in the future."], errors["family.1.dateOfBirth"]);
        Assert.Contains("family.1.occupation", errors.Keys);
        Assert.Contains("family.1.phone", errors.Keys);
        Assert.Equal(["Name must be at most 80 characters."], errors["family.2.name"]);
        Assert.Contains("family.2.relationship", errors.Keys);
        Assert.DoesNotContain(errors.Keys, key => key.StartsWith("family.0.", StringComparison.Ordinal));
    }

    [Fact]
    public void Today_is_an_allowed_date_of_birth_start_and_end()
    {
        var details = Background(
            [New(Member(dateOfBirth: Today))],
            [New(Job(start: Today, end: Today))]);

        Assert.False(EmployeeBackgroundRules.Validate(details, Today).Any);
    }

    [Fact]
    public void Work_experience_needs_company_title_and_start_and_the_end_is_not_before_the_start_or_in_the_future()
    {
        var errors = Errors(Background(jobs:
        [
            New(new WorkExperienceDetails(" ", "", null, null, null, null)),
            New(Job(start: new DateOnly(2018, 1, 1), end: new DateOnly(2017, 12, 31))),
            New(Job(start: Today.AddDays(1), end: Today.AddDays(2))),
            New(Job(company: new string('c', 121), title: new string('t', 101), responsibilities: new string('r', 1001), reason: new string('l', 301))),
        ]));

        Assert.Equal(["Company name is required."], errors["workExperience.0.companyName"]);
        Assert.Equal(["Job title is required."], errors["workExperience.0.jobTitle"]);
        Assert.Equal(["Start date is required."], errors["workExperience.0.startDate"]);
        Assert.Equal(["End date cannot be before the start date."], errors["workExperience.1.endDate"]);
        Assert.Equal(["Start date cannot be in the future."], errors["workExperience.2.startDate"]);
        Assert.Equal(["End date cannot be in the future."], errors["workExperience.2.endDate"]);
        Assert.Contains("workExperience.3.companyName", errors.Keys);
        Assert.Contains("workExperience.3.jobTitle", errors.Keys);
        Assert.Contains("workExperience.3.responsibilities", errors.Keys);
        Assert.Contains("workExperience.3.reasonForLeaving", errors.Keys);
    }

    [Theory]
    [InlineData(1899)]
    [InlineData(2027)]
    public void The_year_completed_is_from_1900_to_the_current_year(int year)
    {
        var errors = Errors(Background(qualifications: [New(Qualification(year: year))]));

        Assert.Equal(["Enter a year from 1900 to 2026."], errors["qualifications.0.yearCompleted"]);
    }

    [Fact]
    public void Qualifications_need_name_and_institution_and_have_length_limits()
    {
        var errors = Errors(Background(qualifications:
        [
            New(Qualification(year: 1900)),
            New(Qualification(name: "", institution: " ", year: null)),
            New(Qualification(name: new string('n', 151), institution: new string('i', 151), field: new string('f', 101), grade: new string('g', 41), year: 2026)),
        ]));

        Assert.DoesNotContain(errors.Keys, key => key.StartsWith("qualifications.0.", StringComparison.Ordinal));
        Assert.Equal(["Qualification name is required."], errors["qualifications.1.name"]);
        Assert.Equal(["Institution is required."], errors["qualifications.1.institution"]);
        Assert.Contains("qualifications.2.name", errors.Keys);
        Assert.Contains("qualifications.2.institution", errors.Keys);
        Assert.Contains("qualifications.2.fieldOfStudy", errors.Keys);
        Assert.Contains("qualifications.2.grade", errors.Keys);
        Assert.DoesNotContain("qualifications.2.yearCompleted", errors.Keys);
    }

    [Fact]
    public void Each_list_holds_at_most_twenty_rows()
    {
        var twenty = Enumerable.Range(0, 20).Select(_ => New(Member())).ToList();
        Assert.False(EmployeeBackgroundRules.Validate(Background(twenty), Today).Any);

        var errors = Errors(Background(
            [.. twenty, New(Member())],
            Enumerable.Range(0, 21).Select(_ => New(Job())),
            Enumerable.Range(0, 21).Select(_ => New(Qualification()))));

        Assert.Equal(["Add at most 20 family members."], errors["family"]);
        Assert.Contains("workExperience", errors.Keys);
        Assert.Contains("qualifications", errors.Keys);
    }

    [Fact]
    public void A_plan_changes_listed_rows_in_place_adds_new_ones_and_removes_the_rest()
    {
        var stored = Stored(Background(
            [New(Member("Test Spouse")), New(Member("Test Child", FamilyRelationship.Child))],
            [New(Job())],
            [New(Qualification())]));
        var spouse = stored.Family[0];
        var child = stored.Family[1];

        var planned = EmployeeBackgroundRules.Plan(
            EmployeeId,
            stored,
            Background(
                [new BackgroundRow<FamilyMemberDetails>(spouse.Id, Member("Renamed Spouse", occupation: "Teacher")), New(Member("Test Mother", FamilyRelationship.Mother))],
                [],
                [new BackgroundRow<QualificationDetails>(stored.Qualifications[0].Id, Qualification(grade: "First class"))]),
            Today);

        Assert.True(planned.IsSuccess);
        var changes = planned.Value;
        Assert.Same(spouse, Assert.Single(changes.Kept.Family));
        Assert.Equal("Renamed Spouse", spouse.Name);
        Assert.Equal("Teacher", spouse.Occupation);
        Assert.Same(child, Assert.Single(changes.Removed.Family));
        Assert.Equal("Test Child", child.Name);
        var added = Assert.Single(changes.Added.Family);
        Assert.Equal((EmployeeId, "Test Mother", FamilyRelationship.Mother), (added.EmployeeId, added.Name, added.Relationship));
        Assert.Same(stored.WorkExperience[0], Assert.Single(changes.Removed.WorkExperience));
        Assert.Equal("First class", stored.Qualifications[0].Grade);
        Assert.Equal(2, changes.After.Family.Count);
        Assert.Empty(changes.After.WorkExperience);
        Assert.Single(changes.After.Qualifications);
    }

    [Fact]
    public void An_unknown_or_repeated_id_is_a_conflict_and_changes_nothing()
    {
        var stored = Stored(Background([New(Member("Test Spouse"))], [New(Job())]));
        var spouse = stored.Family[0];
        var job = stored.WorkExperience[0];

        var unknown = EmployeeBackgroundRules.Plan(
            EmployeeId,
            stored,
            Background(
                [new BackgroundRow<FamilyMemberDetails>(spouse.Id, Member("Changed"))],
                [new BackgroundRow<WorkExperienceDetails>(999, Job())]),
            Today);
        var repeated = EmployeeBackgroundRules.Plan(
            EmployeeId,
            stored,
            Background([new BackgroundRow<FamilyMemberDetails>(spouse.Id, Member("Changed")), new BackgroundRow<FamilyMemberDetails>(spouse.Id, Member("Again"))]),
            Today);
        // A family member's id is not a work experience id, even when the numbers match.
        var otherList = EmployeeBackgroundRules.Plan(
            EmployeeId,
            stored,
            Background(qualifications: [new BackgroundRow<QualificationDetails>(job.Id, Qualification())]),
            Today);

        foreach (var result in new[] { unknown, repeated, otherList })
        {
            Assert.True(result.IsFailure);
            Assert.Equal(ErrorType.Conflict, result.Error.Type);
        }

        Assert.Equal("Test Spouse", spouse.Name);
    }

    [Fact]
    public void An_invalid_plan_is_a_validation_failure_and_changes_nothing()
    {
        var stored = Stored(Background([New(Member("Test Spouse"))]));
        var spouse = stored.Family[0];

        var planned = EmployeeBackgroundRules.Plan(
            EmployeeId,
            stored,
            Background([new BackgroundRow<FamilyMemberDetails>(spouse.Id, Member(" "))]),
            Today);

        Assert.True(planned.IsFailure);
        Assert.Equal(ErrorType.Validation, planned.Error.Type);
        Assert.Contains("family.0.name", planned.Error.FieldErrors!.Keys);
        Assert.Equal("Test Spouse", spouse.Name);
    }

    [Fact]
    public void The_relationship_and_type_texts_match_the_database_checks()
    {
        Assert.Equal("Spouse, Child, Father, Mother, Sibling or Other", FamilyRelationshipText.Map.OneOf);
        Assert.Equal("Degree, Diploma, Certificate or Training", QualificationTypeText.Map.OneOf);
        Assert.False(FamilyRelationshipText.TryParse("spouse", out _));
    }

    private static CheckInPermissionDetails Permission(int? branch = 3, DateOnly? from = null, DateOnly? to = null, string? reason = null) =>
        new(branch, from ?? new DateOnly(2026, 11, 10), to ?? new DateOnly(2026, 11, 14), reason);

    private static EmployeeBackgroundDetails WithPermissions(params BackgroundRow<CheckInPermissionDetails>[] rows) =>
        new([], [], [], [.. rows]);

    [Fact]
    public void A_check_in_permission_for_a_future_period_at_a_branch_or_anywhere_is_valid()
    {
        var details = WithPermissions(New(Permission()), New(Permission(branch: null)), New(Permission(from: Today, to: Today)));

        Assert.True(EmployeeBackgroundRules.Validate(details, Today).ToResult().IsSuccess);
    }

    [Fact]
    public void A_check_in_permission_needs_both_dates_and_the_end_cannot_be_before_the_start()
    {
        var errors = Errors(WithPermissions(
            New(new CheckInPermissionDetails(3, null, null, null)),
            New(Permission(from: new DateOnly(2026, 11, 14), to: new DateOnly(2026, 11, 10))),
            New(Permission(branch: 0, reason: new string('x', EmployeeCheckInAllowance.ReasonMaxLength + 1)))));

        Assert.Equal("From date is required.", Assert.Single(errors["checkInPermissions.0.dateFrom"]));
        Assert.Equal("To date is required.", Assert.Single(errors["checkInPermissions.0.dateTo"]));
        Assert.Equal("To date cannot be before the from date.", Assert.Single(errors["checkInPermissions.1.dateTo"]));
        Assert.Contains("branch", Assert.Single(errors["checkInPermissions.2.branchId"]), StringComparison.OrdinalIgnoreCase);
        Assert.Contains("at most 200", Assert.Single(errors["checkInPermissions.2.reason"]), StringComparison.Ordinal);
    }

    [Fact]
    public void Check_in_permissions_are_limited_like_the_other_lists()
    {
        var rows = Enumerable.Range(0, EmployeeBackgroundRules.MaxRows + 1).Select(_ => New(Permission())).ToArray();

        Assert.Contains("check-in permissions", Assert.Single(Errors(WithPermissions(rows))["checkInPermissions"]), StringComparison.Ordinal);
    }

    [Fact]
    public void A_permission_covers_its_first_and_last_day_only()
    {
        var stored = Stored(WithPermissions(New(Permission(from: new DateOnly(2026, 11, 10), to: new DateOnly(2026, 11, 14)))));
        var permission = Assert.Single(stored.CheckInPermissions);

        Assert.False(permission.CoversDay(new DateOnly(2026, 11, 9)));
        Assert.True(permission.CoversDay(new DateOnly(2026, 11, 10)));
        Assert.True(permission.CoversDay(new DateOnly(2026, 11, 14)));
        Assert.False(permission.CoversDay(new DateOnly(2026, 11, 15)));
    }

    [Fact]
    public void The_plan_changes_adds_and_removes_permissions_like_the_other_lists()
    {
        var stored = Stored(WithPermissions(New(Permission(branch: 3)), New(Permission(branch: 4))));
        var first = stored.CheckInPermissions[0];
        var requested = WithPermissions(
            new BackgroundRow<CheckInPermissionDetails>(first.Id, Permission(branch: null, reason: "  Cover  ")),
            New(Permission(branch: 5)));

        var changes = EmployeeBackgroundRules.Plan(EmployeeId, stored, requested, Today).Value;

        Assert.Same(first, Assert.Single(changes.Kept.CheckInPermissions));
        Assert.Null(first.BranchId);
        Assert.Equal("Cover", first.Reason);
        Assert.Equal(5, Assert.Single(changes.Added.CheckInPermissions).BranchId);
        Assert.Equal(4, Assert.Single(changes.Removed.CheckInPermissions).BranchId);
    }

    [Fact]
    public void A_permission_id_that_is_not_stored_is_a_conflict()
    {
        var planned = EmployeeBackgroundRules.Plan(
            EmployeeId,
            EmployeeBackgroundRows.Empty,
            WithPermissions(new BackgroundRow<CheckInPermissionDetails>(99, Permission())),
            Today);

        Assert.True(planned.IsFailure);
        Assert.Equal(EmployeeBackgroundRules.UnknownRow, planned.Error);
    }
}
