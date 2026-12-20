using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Employees.Background;

// The employee's background: family members, earlier jobs and qualifications. Personal data, so it is a sub-resource of its
// own (GET needs employees:ViewSensitive, PUT employees:EditSensitive) and appears in no other response: not in EmployeeDto,
// the employee list, Excel, the activity feed or the mobile API. Mirrors employee-background.models.ts.

/// <summary>
/// <c>GET</c> and <c>PUT /api/employees/{id}/background</c>. Family by id, work experience newest start first, qualifications
/// newest year first (no year last). <see cref="Version"/> covers all four lists and is null while the employee has no rows.
/// </summary>
public sealed record EmployeeBackgroundDto(
    int EmployeeId,
    IReadOnlyList<FamilyMemberDto> Family,
    IReadOnlyList<WorkExperienceDto> WorkExperience,
    IReadOnlyList<QualificationDto> Qualifications,
    string? Version,
    IReadOnlyList<CheckInPermissionDto>? CheckInPermissions = null);

/// <summary><c>relationship</c> is Spouse, Child, Father, Mother, Sibling or Other.</summary>
public sealed record FamilyMemberDto(
    int Id,
    string Name,
    string Relationship,
    DateOnly? DateOfBirth,
    string? Occupation,
    string? Phone,
    bool IsDependent);

public sealed record WorkExperienceDto(
    int Id,
    string CompanyName,
    string JobTitle,
    DateOnly StartDate,
    DateOnly? EndDate,
    string? Responsibilities,
    string? ReasonForLeaving);

/// <summary><c>type</c> is Degree, Diploma, Certificate or Training.</summary>
public sealed record QualificationDto(
    int Id,
    string Type,
    string Name,
    string Institution,
    string? FieldOfStudy,
    int? YearCompleted,
    string? Grade);

/// <summary>
/// Where the employee may check in during a period (both days included). <c>branchId</c> null is any place. Newest period first.
/// </summary>
public sealed record CheckInPermissionDto(int Id, int? BranchId, DateOnly DateFrom, DateOnly DateTo, string? Reason);

/// <summary>
/// <c>PUT /api/employees/{id}/background</c>. Each list replaces the stored one (a missing list is an empty one): rows with an
/// <c>id</c> change that row, rows without one are added, stored rows left out are deleted, all in one transaction. An id that
/// is not a row of this employee and list is a Conflict, and so is a <c>version</c> that is not the current one (<c>null</c> is
/// only current while the employee has no rows).
/// </summary>
public sealed record EmployeeBackgroundUpdateRequest(
    IReadOnlyList<FamilyMemberRequest?>? Family,
    IReadOnlyList<WorkExperienceRequest?>? WorkExperience,
    IReadOnlyList<QualificationRequest?>? Qualifications,
    string? Version,
    IReadOnlyList<CheckInPermissionRequest?>? CheckInPermissions = null);

public sealed record FamilyMemberRequest(
    int? Id,
    string? Name,
    string? Relationship,
    DateOnly? DateOfBirth,
    string? Occupation,
    string? Phone,
    bool? IsDependent);

public sealed record WorkExperienceRequest(
    int? Id,
    string? CompanyName,
    string? JobTitle,
    DateOnly? StartDate,
    DateOnly? EndDate,
    string? Responsibilities,
    string? ReasonForLeaving);

public sealed record QualificationRequest(
    int? Id,
    string? Type,
    string? Name,
    string? Institution,
    string? FieldOfStudy,
    int? YearCompleted,
    string? Grade);

public sealed record CheckInPermissionRequest(int? Id, int? BranchId, DateOnly? DateFrom, DateOnly? DateTo, string? Reason);

internal static class EmployeeBackgroundMapping
{
    /// <summary>
    /// The request as domain details. Call it only after the request validator passed: every row is present and the
    /// relationship and type texts are known.
    /// </summary>
    public static EmployeeBackgroundDetails ToDetails(this EmployeeBackgroundUpdateRequest request) => new(
        [.. (request.Family ?? []).Select(row => new BackgroundRow<FamilyMemberDetails>(
            row!.Id,
            new FamilyMemberDetails(
                row.Name ?? string.Empty,
                FamilyRelationshipText.Parse(row.Relationship?.Trim()),
                row.DateOfBirth,
                row.Occupation,
                row.Phone,
                row.IsDependent ?? false)))],
        [.. (request.WorkExperience ?? []).Select(row => new BackgroundRow<WorkExperienceDetails>(
            row!.Id,
            new WorkExperienceDetails(
                row.CompanyName ?? string.Empty,
                row.JobTitle ?? string.Empty,
                row.StartDate,
                row.EndDate,
                row.Responsibilities,
                row.ReasonForLeaving)))],
        [.. (request.Qualifications ?? []).Select(row => new BackgroundRow<QualificationDetails>(
            row!.Id,
            new QualificationDetails(
                QualificationTypeText.Parse(row.Type?.Trim()),
                row.Name ?? string.Empty,
                row.Institution ?? string.Empty,
                row.FieldOfStudy,
                row.YearCompleted,
                row.Grade)))],
        [.. (request.CheckInPermissions ?? []).Select(row => new BackgroundRow<CheckInPermissionDetails>(
            row!.Id,
            new CheckInPermissionDetails(row.BranchId, row.DateFrom, row.DateTo, row.Reason)))]);

    /// <summary>The rows in the order the profile shows them, with the token that covers them all.</summary>
    public static EmployeeBackgroundDto ToDto(int employeeId, EmployeeBackgroundRows rows) => new(
        employeeId,
        [.. rows.Family.OrderBy(member => member.Id).Select(ToDto)],
        [.. rows.WorkExperience.OrderByDescending(job => job.StartDate).ThenBy(job => job.Id).Select(ToDto)],
        [.. rows.Qualifications
            .OrderBy(qualification => qualification.YearCompleted is null)
            .ThenByDescending(qualification => qualification.YearCompleted)
            .ThenBy(qualification => qualification.Id)
            .Select(ToDto)],
        BackgroundVersion.Of(rows),
        [.. rows.CheckInPermissions.OrderByDescending(permission => permission.DateFrom).ThenBy(permission => permission.Id).Select(ToDto)]);

    private static FamilyMemberDto ToDto(EmployeeFamilyMember member) => new(
        member.Id,
        member.Name,
        FamilyRelationshipText.ToText(member.Relationship),
        member.DateOfBirth,
        member.Occupation,
        member.Phone,
        member.IsDependent);

    private static WorkExperienceDto ToDto(EmployeeWorkExperience job) => new(
        job.Id,
        job.CompanyName,
        job.JobTitle,
        job.StartDate,
        job.EndDate,
        job.Responsibilities,
        job.ReasonForLeaving);

    private static CheckInPermissionDto ToDto(EmployeeCheckInAllowance permission) => new(
        permission.Id,
        permission.BranchId,
        permission.DateFrom,
        permission.DateTo,
        permission.Reason);

    private static QualificationDto ToDto(EmployeeQualification qualification) => new(
        qualification.Id,
        QualificationTypeText.ToText(qualification.Type),
        qualification.Name,
        qualification.Institution,
        qualification.FieldOfStudy,
        qualification.YearCompleted,
        qualification.Grade);
}
