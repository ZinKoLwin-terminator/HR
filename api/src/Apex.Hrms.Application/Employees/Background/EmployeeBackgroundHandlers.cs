using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using FluentValidation;

namespace Apex.Hrms.Application.Employees.Background;

/// <summary>Reads the background rows of one employee from the three tables. The caller has already loaded the employee in scope.</summary>
internal sealed class EmployeeBackgroundStore(
    IRepository<EmployeeFamilyMember> family,
    IRepository<EmployeeWorkExperience> workExperience,
    IRepository<EmployeeQualification> qualifications)
{
    public async Task<EmployeeBackgroundRows> ListAsync(int employeeId, CancellationToken cancellationToken) => new(
        await family.ListAsync(member => member.EmployeeId == employeeId, cancellationToken),
        await workExperience.ListAsync(job => job.EmployeeId == employeeId, cancellationToken),
        await qualifications.ListAsync(qualification => qualification.EmployeeId == employeeId, cancellationToken));

    /// <summary>The same rows, tracked, so a save writes the changes made to them.</summary>
    public async Task<EmployeeBackgroundRows> ListForChangeAsync(int employeeId, CancellationToken cancellationToken) => new(
        await family.ListForChangeAsync(member => member.EmployeeId == employeeId, cancellationToken),
        await workExperience.ListForChangeAsync(job => job.EmployeeId == employeeId, cancellationToken),
        await qualifications.ListForChangeAsync(qualification => qualification.EmployeeId == employeeId, cancellationToken));

    /// <summary>
    /// Stages the planned changes for the next save. Each kept row is also checked against the row version it was read with,
    /// so a change that slipped in since is a Conflict rather than lost.
    /// </summary>
    public void Stage(EmployeeBackgroundChanges changes)
    {
        Stage(family, changes.Added.Family, changes.Removed.Family, changes.Kept.Family);
        Stage(workExperience, changes.Added.WorkExperience, changes.Removed.WorkExperience, changes.Kept.WorkExperience);
        Stage(qualifications, changes.Added.Qualifications, changes.Removed.Qualifications, changes.Kept.Qualifications);
    }

    private static void Stage<TRow>(IRepository<TRow> repository, IReadOnlyList<TRow> added, IReadOnlyList<TRow> removed, IReadOnlyList<TRow> kept)
        where TRow : AuditedEntity
    {
        foreach (var row in removed)
        {
            repository.Remove(row);
        }

        foreach (var row in kept)
        {
            repository.ExpectRowVersion(row, row.RowVersion);
        }

        foreach (var row in added)
        {
            repository.Add(row);
        }
    }
}

/// <summary>GET /api/employees/{id}/background. Outside the caller's employee scope the employee does not exist (404).</summary>
internal sealed class EmployeeBackgroundGetHandler(
    EntityLoader<Employee> loader,
    EmployeeBackgroundStore store) : IGetByIdHandler<EmployeeBackgroundDto>
{
    public async Task<Result<EmployeeBackgroundDto>> HandleAsync(int id, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(loaded.Error);
        }

        var rows = await store.ListAsync(id, cancellationToken);
        return Result.Success(EmployeeBackgroundMapping.ToDto(id, rows));
    }
}

/// <summary>
/// PUT /api/employees/{id}/background: replaces the three lists in one transaction. Requests for the same employee run one
/// after the other (an application lock), so the version check and the writes see the same rows. The activity entry names the
/// employee by code and says nothing about the background.
/// </summary>
internal sealed class EmployeeBackgroundUpdateHandler(
    IValidator<EmployeeBackgroundUpdateRequest> validator,
    EntityLoader<Employee> loader,
    EmployeeBackgroundStore store,
    IClock clock,
    EmployeeMapping mapper,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IUpdateHandler<EmployeeBackgroundUpdateRequest, EmployeeBackgroundDto>
{
    public async Task<Result<EmployeeBackgroundDto>> HandleAsync(int id, EmployeeBackgroundUpdateRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(valid.Error);
        }

        var loaded = await loader.LoadAsync(id, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(loaded.Error);
        }

        // Every row rule is reported at once, before any lock is taken.
        var details = request.ToDetails();
        var today = clock.Today;
        var consistent = EmployeeBackgroundRules.Validate(details, today).ToResult();
        if (consistent.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(consistent.Error);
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
        activity.Record(mapper.ActivityCategory, ActivityMessages.Updated(mapper.Label, mapper.ActivitySubject(loaded.Value)));

        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<EmployeeBackgroundDto>(saved.Error);
        }

        await transaction.CommitAsync(cancellationToken);
        return Result.Success(EmployeeBackgroundMapping.ToDto(id, planned.Value.After));
    }

    public static ApplicationLock LockFor(int employeeId) => new(
        string.Create(CultureInfo.InvariantCulture, $"employee-background-{employeeId}"),
        "Another change to this employee's background is in progress. Try again.");
}
