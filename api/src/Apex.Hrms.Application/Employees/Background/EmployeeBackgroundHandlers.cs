using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using FluentValidation;

namespace Apex.Hrms.Application.Employees.Background;

/// <summary>Reads the background rows of one employee from the four tables. The caller has already loaded the employee in scope.</summary>
internal sealed class EmployeeBackgroundStore(
    IRepository<EmployeeFamilyMember> family,
    IRepository<EmployeeWorkExperience> workExperience,
    IRepository<EmployeeQualification> qualifications,
    IRepository<EmployeeCheckInAllowance> checkInPermissions)
{
    public async Task<EmployeeBackgroundRows> ListAsync(int employeeId, CancellationToken cancellationToken) => new(
        await family.ListAsync(member => member.EmployeeId == employeeId, cancellationToken),
        await workExperience.ListAsync(job => job.EmployeeId == employeeId, cancellationToken),
        await qualifications.ListAsync(qualification => qualification.EmployeeId == employeeId, cancellationToken),
        await checkInPermissions.ListAsync(permission => permission.EmployeeId == employeeId, cancellationToken));

    /// <summary>The same rows, tracked, so a save writes the changes made to them.</summary>
    public async Task<EmployeeBackgroundRows> ListForChangeAsync(int employeeId, CancellationToken cancellationToken) => new(
        await family.ListForChangeAsync(member => member.EmployeeId == employeeId, cancellationToken),
        await workExperience.ListForChangeAsync(job => job.EmployeeId == employeeId, cancellationToken),
        await qualifications.ListForChangeAsync(qualification => qualification.EmployeeId == employeeId, cancellationToken),
        await checkInPermissions.ListForChangeAsync(permission => permission.EmployeeId == employeeId, cancellationToken));

    /// <summary>
    /// Stages the planned changes for the next save. The kept rows are tracked and already changed in place, so they need nothing
    /// more: the save writes them with the row version they were read with, under the lock.
    /// </summary>
    public void Stage(EmployeeBackgroundChanges changes)
    {
        Stage(family, changes.Added.Family, changes.Removed.Family);
        Stage(workExperience, changes.Added.WorkExperience, changes.Removed.WorkExperience);
        Stage(qualifications, changes.Added.Qualifications, changes.Removed.Qualifications);
        Stage(checkInPermissions, changes.Added.CheckInPermissions, changes.Removed.CheckInPermissions);
    }

    private static void Stage<TRow>(IRepository<TRow> repository, IReadOnlyList<TRow> added, IReadOnlyList<TRow> removed)
        where TRow : AuditedEntity
    {
        foreach (var row in removed)
        {
            repository.Remove(row);
        }

        foreach (var row in added)
        {
            repository.Add(row);
        }
    }
}

/// <summary>
/// GET /api/employees/{id}/background. Outside the caller's employee scope the employee does not exist (404). The four tables
/// are read under the same per-employee lock as a save, so a read never sees half of a save: its version token always names a
/// state that really existed (a mixed state could share the count and highest row version of a later one).
/// </summary>
internal sealed class EmployeeBackgroundGetHandler(
    EntityLoader<Employee> loader,
    EmployeeBackgroundStore store,
    IUnitOfWork unitOfWork) : IGetByIdHandler<EmployeeBackgroundDto>
{
    public async Task<Result<EmployeeBackgroundDto>> HandleAsync(int id, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(loaded.Error);
        }

        var begun = await unitOfWork.BeginTransactionAsync(EmployeeBackgroundUpdateHandler.LockFor(id), cancellationToken);
        if (begun.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(begun.Error);
        }

        await using var transaction = begun.Value;
        var rows = await store.ListAsync(id, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Result.Success(EmployeeBackgroundMapping.ToDto(id, rows));
    }
}

/// <summary>
/// PUT /api/employees/{id}/background: replaces the three lists in one transaction. Requests for the same employee run one
/// after the other (an application lock), so the version check and the writes see the same rows. Nobody changes their own
/// background (403), whatever their role. The activity entry names the employee by code and says nothing about the background.
/// Order: 404 outside the scope, 403 for the caller's own record, then 400, then 409.
/// </summary>
internal sealed class EmployeeBackgroundUpdateHandler(
    IValidator<EmployeeBackgroundUpdateRequest> validator,
    EntityLoader<Employee> loader,
    EmployeeBackgroundStore store,
    IRepository<Branch> branches,
    IClock clock,
    ICurrentUser user,
    EmployeeMapping mapper,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IUpdateHandler<EmployeeBackgroundUpdateRequest, EmployeeBackgroundDto>
{
    public async Task<Result<EmployeeBackgroundDto>> HandleAsync(int id, EmployeeBackgroundUpdateRequest request, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(loaded.Error);
        }

        var notOwn = EmployeeBackgroundAccess.EnsureNotOwn(user.EmployeeId, loaded.Value.Id);
        if (notOwn.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(notOwn.Error);
        }

        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(valid.Error);
        }

        // Every row rule is reported at once, before any lock is taken.
        var details = request.ToDetails();
        var today = clock.Today;
        var consistent = EmployeeBackgroundRules.Validate(details, today).ToResult();
        if (consistent.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(consistent.Error);
        }

        var branchesKnown = await CheckBranchesAsync(details, cancellationToken);
        if (branchesKnown.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(branchesKnown.Error);
        }

        var begun = await unitOfWork.BeginTransactionAsync(LockFor(id), cancellationToken);
        if (begun.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(begun.Error);
        }

        await using var transaction = begun.Value;
        var existing = await store.ListForChangeAsync(id, cancellationToken);
        var current = BackgroundVersion.Check(request.Version, existing);
        if (current.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(current.Error);
        }

        var planned = EmployeeBackgroundRules.Plan(id, existing, details, today);
        if (planned.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(planned.Error);
        }

        store.Stage(planned.Value);
        activity.Record(mapper.ActivityCategory, ActivityMessages.Updated(ActivityLabel, mapper.ActivitySubject(loaded.Value)));

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(saved.Error);
        }

        await transaction.CommitAsync(cancellationToken);
        return Result.Success(EmployeeBackgroundMapping.ToDto(id, planned.Value.After));
    }

    /// <summary>
    /// A check-in permission names a branch that exists, is active and has a location (without one nobody could be inside it).
    /// The branch may be of any company: it is where the employee is sent. Reported per row, like the other row rules.
    /// </summary>
    private async Task<Result> CheckBranchesAsync(EmployeeBackgroundDetails details, CancellationToken cancellationToken)
    {
        var violations = new Violations();
        var known = new Dictionary<int, Branch?>();
        for (var index = 0; index < details.CheckInPermissions.Count; index++)
        {
            if (details.CheckInPermissions[index].Details.BranchId is not { } branchId)
            {
                continue;
            }

            if (!known.TryGetValue(branchId, out var branch))
            {
                branch = await branches.FindAsync(branchId, cancellationToken);
                known[branchId] = branch;
            }

            var key = $"checkInPermissions.{index.ToString(CultureInfo.InvariantCulture)}.branchId";
            violations
                .AddIf(branch is null || branch.Status != RecordStatus.Active, key, "Choose an active branch.")
                .AddIf(
                    branch is { Status: RecordStatus.Active } && (branch.Latitude is null || branch.Longitude is null),
                    key,
                    "This branch has no location set. Set it on the branch first.");
        }

        return violations.ToResult();
    }

    /// <summary>The activity entry reads <c>Employee background "EMP-0007" updated</c>: the code only, never a name or a row.</summary>
    public const string ActivityLabel = "Employee background";

    /// <summary>Held by every read and save of one employee's background until its transaction ends.</summary>
    public static ApplicationLock LockFor(int employeeId) => new(
        string.Create(CultureInfo.InvariantCulture, $"employee-background-{employeeId}"),
        "Another change to this employee's background is in progress. Try again.");
}

/// <summary>Who may change a background, beyond the permission and the employee scope.</summary>
public static class EmployeeBackgroundAccess
{
    /// <summary>The refusal (403) of a change to the caller's own background.</summary>
    public const string OwnBackgroundMessage = "You cannot change your own family, work experience or qualifications.";

    /// <summary>
    /// Separation of duties: nobody, whatever their role (HR Administrator included), changes their own family, work experience
    /// or qualifications; another holder of employees:EditSensitive does it. Refused (Forbidden) when the caller's linked employee is
    /// <paramref name="employeeId"/>; a caller with no linked employee (the built-in administrator) is never refused for this.
    /// Reading one's own background stays allowed.
    /// </summary>
    public static Result EnsureNotOwn(int? callerEmployeeId, int employeeId) =>
        callerEmployeeId is { } caller && caller == employeeId
            ? Result.Failure(AppError.Forbidden(OwnBackgroundMessage))
            : Result.Success();
}
