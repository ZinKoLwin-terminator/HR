using System.Globalization;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Employees;

/// <summary>The editable fields of a family member. Personal data of someone who is not an employee: never log it.</summary>
public sealed record FamilyMemberDetails(
    string Name,
    FamilyRelationship Relationship,
    DateOnly? DateOfBirth,
    string? Occupation,
    string? Phone,
    bool IsDependent)
{
    public FamilyMemberDetails Normalized() => this with
    {
        Name = TextNormalization.Clean(Name),
        Occupation = TextNormalization.CleanOptional(Occupation),
        Phone = TextNormalization.CleanOptional(Phone),
    };
}

/// <summary>The editable fields of one earlier job. <see cref="EndDate"/> null means the job has no recorded end.</summary>
public sealed record WorkExperienceDetails(
    string CompanyName,
    string JobTitle,
    DateOnly? StartDate,
    DateOnly? EndDate,
    string? Responsibilities,
    string? ReasonForLeaving)
{
    public WorkExperienceDetails Normalized() => this with
    {
        CompanyName = TextNormalization.Clean(CompanyName),
        JobTitle = TextNormalization.Clean(JobTitle),
        Responsibilities = TextNormalization.CleanOptional(Responsibilities),
        ReasonForLeaving = TextNormalization.CleanOptional(ReasonForLeaving),
    };
}

/// <summary>The editable fields of a qualification (a degree, diploma, certificate or training).</summary>
public sealed record QualificationDetails(
    QualificationType Type,
    string Name,
    string Institution,
    string? FieldOfStudy,
    int? YearCompleted,
    string? Grade)
{
    public QualificationDetails Normalized() => this with
    {
        Name = TextNormalization.Clean(Name),
        Institution = TextNormalization.Clean(Institution),
        FieldOfStudy = TextNormalization.CleanOptional(FieldOfStudy),
        Grade = TextNormalization.CleanOptional(Grade),
    };
}

/// <summary>
/// The editable fields of a check-in permission: from <see cref="DateFrom"/> to <see cref="DateTo"/> (both days included) the
/// employee may check in at <see cref="BranchId"/>, or from any place when it is null.
/// </summary>
public sealed record CheckInPermissionDetails(int? BranchId, DateOnly? DateFrom, DateOnly? DateTo, string? Reason)
{
    public CheckInPermissionDetails Normalized() => this with { Reason = TextNormalization.CleanOptional(Reason) };
}

/// <summary>One row of a list as the client sent it: <see cref="Id"/> null is a new row, otherwise the stored row it changes.</summary>
public sealed record BackgroundRow<TDetails>(int? Id, TDetails Details);

/// <summary>
/// The whole background of one employee as it should be after a save. Each list replaces the stored one: rows with an id
/// are changed in place, rows without one are added, stored rows that are not listed are removed.
/// </summary>
public sealed record EmployeeBackgroundDetails(
    IReadOnlyList<BackgroundRow<FamilyMemberDetails>> Family,
    IReadOnlyList<BackgroundRow<WorkExperienceDetails>> WorkExperience,
    IReadOnlyList<BackgroundRow<QualificationDetails>> Qualifications,
    IReadOnlyList<BackgroundRow<CheckInPermissionDetails>> CheckInPermissions)
{
    public EmployeeBackgroundDetails(
        IReadOnlyList<BackgroundRow<FamilyMemberDetails>> family,
        IReadOnlyList<BackgroundRow<WorkExperienceDetails>> workExperience,
        IReadOnlyList<BackgroundRow<QualificationDetails>> qualifications)
        : this(family, workExperience, qualifications, [])
    {
    }

    public EmployeeBackgroundDetails Normalized() => new(
        [.. Family.Select(row => row with { Details = row.Details.Normalized() })],
        [.. WorkExperience.Select(row => row with { Details = row.Details.Normalized() })],
        [.. Qualifications.Select(row => row with { Details = row.Details.Normalized() })],
        [.. CheckInPermissions.Select(row => row with { Details = row.Details.Normalized() })]);
}

/// <summary>The stored background rows of one employee, or a part of them (what a save adds, removes or keeps).</summary>
public sealed record EmployeeBackgroundRows(
    IReadOnlyList<EmployeeFamilyMember> Family,
    IReadOnlyList<EmployeeWorkExperience> WorkExperience,
    IReadOnlyList<EmployeeQualification> Qualifications,
    IReadOnlyList<EmployeeCheckInAllowance> CheckInPermissions)
{
    public EmployeeBackgroundRows(
        IReadOnlyList<EmployeeFamilyMember> family,
        IReadOnlyList<EmployeeWorkExperience> workExperience,
        IReadOnlyList<EmployeeQualification> qualifications)
        : this(family, workExperience, qualifications, [])
    {
    }

    public static EmployeeBackgroundRows Empty { get; } = new([], [], [], []);

    public int Count => Family.Count + WorkExperience.Count + Qualifications.Count + CheckInPermissions.Count;

    /// <summary>Every row, whatever its list: what the concurrency token of the background is computed from.</summary>
    public IEnumerable<AuditedEntity> All => [.. Family, .. WorkExperience, .. Qualifications, .. CheckInPermissions];
}

/// <summary>What a save does: the rows to insert, the rows to delete, and the rows changed in place (already updated).</summary>
public sealed record EmployeeBackgroundChanges(
    EmployeeBackgroundRows Added,
    EmployeeBackgroundRows Removed,
    EmployeeBackgroundRows Kept)
{
    /// <summary>The rows the employee has after the save.</summary>
    public EmployeeBackgroundRows After => new(
        [.. Kept.Family, .. Added.Family],
        [.. Kept.WorkExperience, .. Added.WorkExperience],
        [.. Kept.Qualifications, .. Added.Qualifications],
        [.. Kept.CheckInPermissions, .. Added.CheckInPermissions]);
}

/// <summary>A family member of an employee (hr.EmployeeFamilyMember). "Dependent" is informational only: payroll does not read it.</summary>
public sealed class EmployeeFamilyMember : AuditedEntity
{
    public const int NameMaxLength = 80;
    public const int OccupationMaxLength = 80;
    public const int PhoneMaxLength = 25;

    private EmployeeFamilyMember()
    {
    }

    public int EmployeeId { get; private set; }

    public string Name { get; private set; } = string.Empty;

    public FamilyRelationship Relationship { get; private set; }

    public DateOnly? DateOfBirth { get; private set; }

    public string? Occupation { get; private set; }

    public string? Phone { get; private set; }

    public bool IsDependent { get; private set; }

    internal static EmployeeFamilyMember Create(int employeeId, FamilyMemberDetails details)
    {
        var member = new EmployeeFamilyMember { EmployeeId = employeeId };
        member.Apply(details);
        return member;
    }

    /// <summary>Copies normalized details that <see cref="EmployeeBackgroundRules.Validate"/> accepted.</summary>
    internal void Apply(FamilyMemberDetails details)
    {
        Name = details.Name;
        Relationship = details.Relationship;
        DateOfBirth = details.DateOfBirth;
        Occupation = details.Occupation;
        Phone = details.Phone;
        IsDependent = details.IsDependent;
    }
}

/// <summary>A job the employee held before (hr.EmployeeWorkExperience).</summary>
public sealed class EmployeeWorkExperience : AuditedEntity
{
    public const int CompanyNameMaxLength = 120;
    public const int JobTitleMaxLength = 100;
    public const int ResponsibilitiesMaxLength = 1000;
    public const int ReasonForLeavingMaxLength = 300;

    private EmployeeWorkExperience()
    {
    }

    public int EmployeeId { get; private set; }

    public string CompanyName { get; private set; } = string.Empty;

    public string JobTitle { get; private set; } = string.Empty;

    public DateOnly StartDate { get; private set; }

    public DateOnly? EndDate { get; private set; }

    public string? Responsibilities { get; private set; }

    public string? ReasonForLeaving { get; private set; }

    internal static EmployeeWorkExperience Create(int employeeId, WorkExperienceDetails details)
    {
        var experience = new EmployeeWorkExperience { EmployeeId = employeeId };
        experience.Apply(details);
        return experience;
    }

    /// <summary>Copies normalized details that <see cref="EmployeeBackgroundRules.Validate"/> accepted (so the start date is set).</summary>
    internal void Apply(WorkExperienceDetails details)
    {
        CompanyName = details.CompanyName;
        JobTitle = details.JobTitle;
        StartDate = details.StartDate!.Value;
        EndDate = details.EndDate;
        Responsibilities = details.Responsibilities;
        ReasonForLeaving = details.ReasonForLeaving;
    }
}

/// <summary>A qualification of the employee (hr.EmployeeQualification).</summary>
public sealed class EmployeeQualification : AuditedEntity
{
    public const int NameMaxLength = 150;
    public const int InstitutionMaxLength = 150;
    public const int FieldOfStudyMaxLength = 100;
    public const int GradeMaxLength = 40;

    /// <summary>The earliest year completed; the latest is the current year.</summary>
    public const int MinYearCompleted = 1900;

    private EmployeeQualification()
    {
    }

    public int EmployeeId { get; private set; }

    public QualificationType Type { get; private set; }

    public string Name { get; private set; } = string.Empty;

    public string Institution { get; private set; } = string.Empty;

    public string? FieldOfStudy { get; private set; }

    public short? YearCompleted { get; private set; }

    public string? Grade { get; private set; }

    internal static EmployeeQualification Create(int employeeId, QualificationDetails details)
    {
        var qualification = new EmployeeQualification { EmployeeId = employeeId };
        qualification.Apply(details);
        return qualification;
    }

    /// <summary>Copies normalized details that <see cref="EmployeeBackgroundRules.Validate"/> accepted (so the year fits a smallint).</summary>
    internal void Apply(QualificationDetails details)
    {
        Type = details.Type;
        Name = details.Name;
        Institution = details.Institution;
        FieldOfStudy = details.FieldOfStudy;
        YearCompleted = details.YearCompleted is { } year ? (short)year : null;
        Grade = details.Grade;
    }
}

/// <summary>
/// A permission to check in away from the rule of the employee's branch (hr.EmployeeCheckInAllowance): from
/// <see cref="DateFrom"/> to <see cref="DateTo"/> (both days included) at <see cref="BranchId"/>, or from any place when the
/// branch is null. It is only read by the location check of punches; it never changes the branch of the employee.
/// </summary>
public sealed class EmployeeCheckInAllowance : AuditedEntity
{
    public const int ReasonMaxLength = 200;

    private EmployeeCheckInAllowance()
    {
    }

    public int EmployeeId { get; private set; }

    /// <summary>The branch the employee may check in at; null is any place.</summary>
    public int? BranchId { get; private set; }

    public DateOnly DateFrom { get; private set; }

    public DateOnly DateTo { get; private set; }

    public string? Reason { get; private set; }

    /// <summary>True when <paramref name="day"/> lies in the period (both ends included).</summary>
    public bool CoversDay(DateOnly day) => day >= DateFrom && day <= DateTo;

    internal static EmployeeCheckInAllowance Create(int employeeId, CheckInPermissionDetails details)
    {
        var permission = new EmployeeCheckInAllowance { EmployeeId = employeeId };
        permission.Apply(details);
        return permission;
    }

    /// <summary>Copies normalized details that <see cref="EmployeeBackgroundRules.Validate"/> accepted (so both dates are set).</summary>
    internal void Apply(CheckInPermissionDetails details)
    {
        BranchId = details.BranchId;
        DateFrom = details.DateFrom!.Value;
        DateTo = details.DateTo!.Value;
        Reason = details.Reason;
    }
}

/// <summary>
/// The rules of an employee's background (family, work experience, qualifications, check-in permissions) and the plan that replaces the stored lists
/// with the requested ones. Field errors are keyed by list, zero-based index and field: <c>family.0.name</c>,
/// <c>workExperience.1.endDate</c>, <c>qualifications.2.yearCompleted</c>. The phone format is checked by the request validator.
/// </summary>
public static class EmployeeBackgroundRules
{
    /// <summary>The most rows each list may hold.</summary>
    public const int MaxRows = 20;

    /// <summary>The answer to an id that is not a stored row of this employee and list (deleted meanwhile, another employee's, or sent twice).</summary>
    public static readonly AppError UnknownRow = AppError.Conflict(
        "The employee's background was changed by someone else. Reload it and try again.");

    /// <summary>Checks every row of every list, without changing anything, and collects all violations.</summary>
    public static Violations Validate(EmployeeBackgroundDetails details, DateOnly today)
    {
        var normalized = details.Normalized();
        var violations = new Violations()
            .AddIf(normalized.Family.Count > MaxRows, "family", $"Add at most {MaxRows} family members.")
            .AddIf(normalized.WorkExperience.Count > MaxRows, "workExperience", $"Add at most {MaxRows} previous jobs.")
            .AddIf(normalized.Qualifications.Count > MaxRows, "qualifications", $"Add at most {MaxRows} qualifications.")
            .AddIf(normalized.CheckInPermissions.Count > MaxRows, "checkInPermissions", $"Add at most {MaxRows} check-in permissions.");

        for (var index = 0; index < normalized.Family.Count; index++)
        {
            ValidateFamilyMember(violations, Prefix("family", index), normalized.Family[index].Details, today);
        }

        for (var index = 0; index < normalized.WorkExperience.Count; index++)
        {
            ValidateWorkExperience(violations, Prefix("workExperience", index), normalized.WorkExperience[index].Details, today);
        }

        for (var index = 0; index < normalized.Qualifications.Count; index++)
        {
            ValidateQualification(violations, Prefix("qualifications", index), normalized.Qualifications[index].Details, today);
        }

        for (var index = 0; index < normalized.CheckInPermissions.Count; index++)
        {
            ValidateCheckInPermission(violations, Prefix("checkInPermissions", index), normalized.CheckInPermissions[index].Details);
        }

        return violations;
    }

    /// <summary>
    /// Works out how the stored rows become the requested ones and applies the in-place changes to the kept rows. Changes
    /// nothing when a rule is violated (Validation) or an id is not a stored row of this employee and list, or is sent twice
    /// (Conflict). The caller adds <see cref="EmployeeBackgroundChanges.Added"/> and removes <see cref="EmployeeBackgroundChanges.Removed"/>.
    /// </summary>
    public static Result<EmployeeBackgroundChanges> Plan(
        int employeeId,
        EmployeeBackgroundRows existing,
        EmployeeBackgroundDetails requested,
        DateOnly today)
    {
        var valid = Validate(requested, today).ToResult();
        if (valid.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundChanges>(valid.Error);
        }

        var normalized = requested.Normalized();
        var family = Match(existing.Family, normalized.Family);
        var experience = Match(existing.WorkExperience, normalized.WorkExperience);
        var qualifications = Match(existing.Qualifications, normalized.Qualifications);
        var permissions = Match(existing.CheckInPermissions, normalized.CheckInPermissions);
        if (family is null || experience is null || qualifications is null || permissions is null)
        {
            return Result.Failure<EmployeeBackgroundChanges>(UnknownRow);
        }

        // Every id is known: only now does anything change.
        var changes = new EmployeeBackgroundChanges(
            new EmployeeBackgroundRows(
                [.. family.Added.Select(details => EmployeeFamilyMember.Create(employeeId, details))],
                [.. experience.Added.Select(details => EmployeeWorkExperience.Create(employeeId, details))],
                [.. qualifications.Added.Select(details => EmployeeQualification.Create(employeeId, details))],
                [.. permissions.Added.Select(details => EmployeeCheckInAllowance.Create(employeeId, details))]),
            new EmployeeBackgroundRows(family.Removed, experience.Removed, qualifications.Removed, permissions.Removed),
            new EmployeeBackgroundRows(
                [.. family.Kept.Select(pair => pair.Row)],
                [.. experience.Kept.Select(pair => pair.Row)],
                [.. qualifications.Kept.Select(pair => pair.Row)],
                [.. permissions.Kept.Select(pair => pair.Row)]));
        family.Kept.ForEach(pair => pair.Row.Apply(pair.Details));
        experience.Kept.ForEach(pair => pair.Row.Apply(pair.Details));
        qualifications.Kept.ForEach(pair => pair.Row.Apply(pair.Details));
        permissions.Kept.ForEach(pair => pair.Row.Apply(pair.Details));
        return Result.Success(changes);
    }

    private static void ValidateFamilyMember(Violations violations, string prefix, FamilyMemberDetails member, DateOnly today) => violations
        .Require($"{prefix}.name", "Name", member.Name)
        .AddIf(member.Name.Length > EmployeeFamilyMember.NameMaxLength, $"{prefix}.name", TooLong("Name", EmployeeFamilyMember.NameMaxLength))
        .AddIf(!Enum.IsDefined(member.Relationship), $"{prefix}.relationship", $"Relationship must be {FamilyRelationshipText.Map.OneOf}.")
        .AddIf(member.DateOfBirth > today, $"{prefix}.dateOfBirth", "Date of birth cannot be in the future.")
        .AddIf(member.Occupation?.Length > EmployeeFamilyMember.OccupationMaxLength, $"{prefix}.occupation", TooLong("Occupation", EmployeeFamilyMember.OccupationMaxLength))
        .AddIf(member.Phone?.Length > EmployeeFamilyMember.PhoneMaxLength, $"{prefix}.phone", TooLong("Phone", EmployeeFamilyMember.PhoneMaxLength));

    private static void ValidateWorkExperience(Violations violations, string prefix, WorkExperienceDetails job, DateOnly today)
    {
        violations
            .Require($"{prefix}.companyName", "Company name", job.CompanyName)
            .AddIf(job.CompanyName.Length > EmployeeWorkExperience.CompanyNameMaxLength, $"{prefix}.companyName", TooLong("Company name", EmployeeWorkExperience.CompanyNameMaxLength))
            .Require($"{prefix}.jobTitle", "Job title", job.JobTitle)
            .AddIf(job.JobTitle.Length > EmployeeWorkExperience.JobTitleMaxLength, $"{prefix}.jobTitle", TooLong("Job title", EmployeeWorkExperience.JobTitleMaxLength))
            .AddIf(job.StartDate is null, $"{prefix}.startDate", "Start date is required.")
            .AddIf(job.StartDate > today, $"{prefix}.startDate", "Start date cannot be in the future.")
            .AddIf(job.Responsibilities?.Length > EmployeeWorkExperience.ResponsibilitiesMaxLength, $"{prefix}.responsibilities", TooLong("Responsibilities", EmployeeWorkExperience.ResponsibilitiesMaxLength))
            .AddIf(job.ReasonForLeaving?.Length > EmployeeWorkExperience.ReasonForLeavingMaxLength, $"{prefix}.reasonForLeaving", TooLong("Reason for leaving", EmployeeWorkExperience.ReasonForLeavingMaxLength));

        if (job.EndDate > today)
        {
            violations.Add($"{prefix}.endDate", "End date cannot be in the future.");
        }
        else if (job.EndDate < job.StartDate)
        {
            violations.Add($"{prefix}.endDate", "End date cannot be before the start date.");
        }
    }

    private static void ValidateQualification(Violations violations, string prefix, QualificationDetails qualification, DateOnly today) => violations
        .AddIf(!Enum.IsDefined(qualification.Type), $"{prefix}.type", $"Type must be {QualificationTypeText.Map.OneOf}.")
        .Require($"{prefix}.name", "Qualification name", qualification.Name)
        .AddIf(qualification.Name.Length > EmployeeQualification.NameMaxLength, $"{prefix}.name", TooLong("Qualification name", EmployeeQualification.NameMaxLength))
        .Require($"{prefix}.institution", "Institution", qualification.Institution)
        .AddIf(qualification.Institution.Length > EmployeeQualification.InstitutionMaxLength, $"{prefix}.institution", TooLong("Institution", EmployeeQualification.InstitutionMaxLength))
        .AddIf(qualification.FieldOfStudy?.Length > EmployeeQualification.FieldOfStudyMaxLength, $"{prefix}.fieldOfStudy", TooLong("Field of study", EmployeeQualification.FieldOfStudyMaxLength))
        .AddIf(
            qualification.YearCompleted is { } year && (year < EmployeeQualification.MinYearCompleted || year > today.Year),
            $"{prefix}.yearCompleted",
            $"Enter a year from {EmployeeQualification.MinYearCompleted} to {today.Year.ToString(CultureInfo.InvariantCulture)}.")
        .AddIf(qualification.Grade?.Length > EmployeeQualification.GradeMaxLength, $"{prefix}.grade", TooLong("Grade", EmployeeQualification.GradeMaxLength));

    private static void ValidateCheckInPermission(Violations violations, string prefix, CheckInPermissionDetails permission)
    {
        violations
            .AddIf(permission.BranchId is <= 0, $"{prefix}.branchId", "Choose a branch, or leave it empty for any place.")
            .AddIf(permission.DateFrom is null, $"{prefix}.dateFrom", "From date is required.")
            .AddIf(permission.DateTo is null, $"{prefix}.dateTo", "To date is required.")
            .AddIf(permission.Reason?.Length > EmployeeCheckInAllowance.ReasonMaxLength, $"{prefix}.reason", TooLong("Reason", EmployeeCheckInAllowance.ReasonMaxLength));

        // Only a pair of dates can be compared; the future is the point of a permission, so it is allowed.
        if (permission.DateFrom is { } from && permission.DateTo is { } to && to < from)
        {
            violations.Add($"{prefix}.dateTo", "To date cannot be before the from date.");
        }
    }

    private static string Prefix(string list, int index) => $"{list}.{index.ToString(CultureInfo.InvariantCulture)}";

    private static string TooLong(string label, int maxLength) => $"{label} must be at most {maxLength} characters.";

    /// <summary>Pairs requested rows with stored rows by id; null when an id is unknown or repeated.</summary>
    private static ListPlan<TRow, TDetails>? Match<TRow, TDetails>(IReadOnlyList<TRow> existing, IReadOnlyList<BackgroundRow<TDetails>> requested)
        where TRow : AuditedEntity
    {
        var byId = existing.ToDictionary(row => row.Id);
        var kept = new List<(TRow Row, TDetails Details)>();
        var added = new List<TDetails>();
        foreach (var row in requested)
        {
            if (row.Id is not { } id)
            {
                added.Add(row.Details);
            }
            else if (byId.Remove(id, out var stored))
            {
                kept.Add((stored, row.Details));
            }
            else
            {
                return null;
            }
        }

        return new ListPlan<TRow, TDetails>(kept, added, [.. existing.Where(row => byId.ContainsKey(row.Id))]);
    }

    private sealed record ListPlan<TRow, TDetails>(List<(TRow Row, TDetails Details)> Kept, List<TDetails> Added, List<TRow> Removed);
}
