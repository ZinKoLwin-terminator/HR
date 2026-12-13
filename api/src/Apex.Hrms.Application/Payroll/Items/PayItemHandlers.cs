using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;
using FluentValidation;

namespace Apex.Hrms.Application.Payroll.Items;

// Pay items have their own create, update and delete flows (like salary assignments): nobody changes their own items, a caller
// who may not see an employee's salary learns nothing about it, the activity entries name the employee, the month and the
// component by code (never the name, the amount or the note), and the items of a month whose payroll run is past draft are
// locked. Every change runs under the overtime lock, which processing and return-to-draft hold too, so an item cannot change
// in the middle of a calculation. Reads are in PayItemReadHandler.

internal static class PayItemMessages
{
    public const string OwnItems = "You cannot change your own pay items.";
}

internal sealed class PayItemCreateHandler(
    SelfService self,
    ICurrentUser user,
    IValidator<PayItemCreateRequest> validator,
    PayItemRules rules,
    IRepository<PayItem> repository,
    IGetByIdHandler<PayItemDto> reader,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    PayItemMapping mapper) : ICreateHandler<PayItemCreateRequest, PayItemDto>
{
    public async Task<Result<PayItemDto>> HandleAsync(PayItemCreateRequest request, CancellationToken cancellationToken)
    {
        // Before any rule that could answer about the employee: a creator who may not see the salary of that employee learns
        // nothing, then nobody enters their own items.
        if (!self.CanSeeSalaryOf(request.EmployeeId))
        {
            return Result.Failure<PayItemDto>(NotFoundError.For("Employee", request.EmployeeId));
        }

        if (user.EmployeeId == request.EmployeeId)
        {
            return Result.Failure<PayItemDto>(AppError.Conflict(PayItemMessages.OwnItems));
        }

        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<PayItemDto>(valid.Error);
        }

        var details = request.ToDetails();
        var consistent = PayItem.Validate(details);
        if (consistent.IsFailure)
        {
            return Result.Failure<PayItemDto>(consistent.Error);
        }

        var created = await OvertimeLock.RunAsync(unitOfWork, () => CreateAsync(details, cancellationToken), cancellationToken);
        return created.IsFailure ? Result.Failure<PayItemDto>(created.Error) : await reader.HandleAsync(created.Value.Id, cancellationToken);
    }

    private async Task<Result<PayItem>> CreateAsync(PayItemDetails details, CancellationToken cancellationToken)
    {
        var allowed = await rules.CheckAsync(details, excludedId: 0, cancellationToken);
        if (allowed.IsFailure)
        {
            return Result.Failure<PayItem>(allowed.Error);
        }

        var created = PayItem.Create(details);
        if (created.IsFailure)
        {
            return created;
        }

        repository.Add(created.Value);
        activity.Record(
            mapper.ActivityCategory,
            ActivityMessages.Created(mapper.Label, PayItemMapping.Subject(allowed.Value.Employee.EmployeeCode, details.Year, details.Month, allowed.Value.Component.Code)));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<PayItem>(saved.Error) : created;
    }
}

internal sealed class PayItemUpdateHandler(
    ICurrentUser user,
    IValidator<PayItemUpdateRequest> validator,
    EntityLoader<PayItem> loader,
    PayItemRules rules,
    IGetByIdHandler<PayItemDto> reader,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    PayItemMapping mapper) : IUpdateHandler<PayItemUpdateRequest, PayItemDto>
{
    public async Task<Result<PayItemDto>> HandleAsync(int id, PayItemUpdateRequest request, CancellationToken cancellationToken)
    {
        var valid = await validator.CheckAsync(request, cancellationToken);
        if (valid.IsFailure)
        {
            return Result.Failure<PayItemDto>(valid.Error);
        }

        var updated = await OvertimeLock.RunAsync(unitOfWork, () => UpdateAsync(id, request, cancellationToken), cancellationToken);
        return updated.IsFailure ? Result.Failure<PayItemDto>(updated.Error) : await reader.HandleAsync(id, cancellationToken);
    }

    private async Task<Result> UpdateAsync(int id, PayItemUpdateRequest request, CancellationToken cancellationToken)
    {
        // Inside the salary scope: an item of an employee whose salary the caller may not see is not found.
        var loaded = await loader.LoadForChangeAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return loaded;
        }

        var item = loaded.Value;
        if (user.EmployeeId == item.EmployeeId || user.EmployeeId == request.EmployeeId)
        {
            return Result.Failure(AppError.Conflict(PayItemMessages.OwnItems));
        }

        var details = request.ToDetails();
        var consistent = PayItem.Validate(details);
        if (consistent.IsSuccess)
        {
            consistent = item.EnsureSameEmployee(details.EmployeeId);
        }

        if (consistent.IsFailure)
        {
            return consistent;
        }

        // The month it leaves must be open too.
        var open = await rules.CheckMonthOpenAsync(item.Year, item.Month, cancellationToken);
        if (open.IsFailure)
        {
            return open;
        }

        var allowed = await rules.CheckAsync(details, item.Id, cancellationToken, keptComponentId: item.SalaryComponentId);
        if (allowed.IsFailure)
        {
            return allowed;
        }

        var changed = item.Update(details);
        if (changed.IsFailure)
        {
            return changed;
        }

        activity.Record(
            mapper.ActivityCategory,
            ActivityMessages.Updated(mapper.Label, PayItemMapping.Subject(allowed.Value.Employee.EmployeeCode, details.Year, details.Month, allowed.Value.Component.Code)));
        return await unitOfWork.SaveChangesAsync(cancellationToken);
    }
}

/// <summary>Deletes an item of an open month. The payroll permission to do this is Edit (the seed has no payroll Delete).</summary>
internal sealed class PayItemDeleteHandler(
    ICurrentUser user,
    EntityLoader<PayItem> loader,
    PayItemRules rules,
    IRepository<PayItem> repository,
    IRepository<Employee> employees,
    IRepository<SalaryComponent> components,
    PayItemMapping mapper,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IDeleteHandler<PayItemDto>
{
    public Task<Result> HandleAsync(int id, string? rowVersion, CancellationToken cancellationToken) =>
        OvertimeLock.RunAsync(unitOfWork, () => DeleteAsync(id, rowVersion, cancellationToken), cancellationToken);

    private async Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadForChangeAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return loaded;
        }

        var item = loaded.Value;
        if (user.EmployeeId == item.EmployeeId)
        {
            return Result.Failure(AppError.Conflict(PayItemMessages.OwnItems));
        }

        var open = await rules.CheckMonthOpenAsync(item.Year, item.Month, cancellationToken);
        if (open.IsFailure)
        {
            return open;
        }

        var employee = await employees.FindAsync(item.EmployeeId, cancellationToken);
        var component = await components.FindAsync(item.SalaryComponentId, cancellationToken);
        var subject = employee is null || component is null
            ? mapper.Describe(item)
            : PayItemMapping.Subject(employee.EmployeeCode, item.Year, item.Month, component.Code);
        activity.Record(mapper.ActivityCategory, ActivityMessages.Deleted(mapper.Label, subject));
        repository.Remove(item);
        return await unitOfWork.SaveChangesAsync(cancellationToken);
    }
}
