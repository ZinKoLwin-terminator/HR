using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Fines;

public interface IFineHandler
{
    Task<Result<FineDto>> CreateAsync(FineRequest request, CancellationToken cancellationToken);

    Task<Result<FineDto>> UpdateAsync(int id, FineRequest request, CancellationToken cancellationToken);

    Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken);

    /// <summary>Approves what can be approved (one or many) and says what was left out and why.</summary>
    Task<Result<FineApprovalDto>> ApproveAsync(IReadOnlyList<int>? ids, CancellationToken cancellationToken);

    Task<Result<FineDto>> RejectAsync(int id, string? rowVersion, string? reason, CancellationToken cancellationToken);

    Task<Result<FineDto>> WaiveAsync(int id, string? rowVersion, string? reason, CancellationToken cancellationToken);

    /// <summary>Takes a decision back, so an attendance fine can be brought up to date by generating again.</summary>
    Task<Result<FineDto>> ReopenAsync(int id, string? rowVersion, CancellationToken cancellationToken);
}

/// <summary>
/// Entering and deciding fines. One person may enter and approve a fine; nobody changes or decides their own. Messages of the
/// activity feed carry the employee code and the date, never an amount.
/// </summary>
internal sealed class FineHandler(
    IRepository<Fine> fines,
    IRepository<FineType> types,
    IRepository<Employee> employees,
    LateFineCollector collector,
    IFineReadHandler reader,
    ICurrentUser user,
    IClock clock,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IFineHandler
{
    public const int MaxBulk = 1000;

    private const string Label = "Fine";

    private static readonly AppError Own = AppError.Conflict("You cannot change or decide your own fines.");

    public async Task<Result<FineDto>> CreateAsync(FineRequest request, CancellationToken cancellationToken)
    {
        var employee = await employees.FindAsync(request.EmployeeId, cancellationToken);
        if (employee is null)
        {
            return Result.Failure<FineDto>(AppError.Validation("Choose an employee.", "employeeId", "Choose an employee."));
        }

        if (user.EmployeeId == employee.Id)
        {
            return Result.Failure<FineDto>(Own);
        }

        var type = await ManualTypeAsync(request.FineTypeId, mustBeActive: true, cancellationToken);
        if (type.IsFailure)
        {
            return Result.Failure<FineDto>(type.Error);
        }

        var created = Fine.Create(Details(request, employee.Id), clock.Today);
        if (created.IsFailure)
        {
            return Result.Failure<FineDto>(created.Error);
        }

        fines.Add(created.Value);
        activity.Record(ActivityCategories.Payroll, ActivityMessages.Created(Label, Subject(employee, created.Value)));
        return await SaveAsync(created.Value, cancellationToken);
    }

    public async Task<Result<FineDto>> UpdateAsync(int id, FineRequest request, CancellationToken cancellationToken)
    {
        var loaded = await LoadAsync(id, request.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<FineDto>(loaded.Error);
        }

        var (fine, employee) = loaded.Value;
        var type = await ManualTypeAsync(request.FineTypeId, mustBeActive: request.FineTypeId != fine.FineTypeId, cancellationToken);
        if (type.IsFailure)
        {
            return Result.Failure<FineDto>(type.Error);
        }

        var updated = fine.Update(Details(request, fine.EmployeeId), clock.Today);
        if (updated.IsFailure)
        {
            return Result.Failure<FineDto>(updated.Error);
        }

        activity.Record(ActivityCategories.Payroll, ActivityMessages.Updated(Label, Subject(employee, fine)));
        return await SaveAsync(fine, cancellationToken);
    }

    public async Task<Result> DeleteAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await LoadAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure(loaded.Error);
        }

        var (fine, employee) = loaded.Value;
        var allowed = fine.EnsureCanDelete();
        if (allowed.IsFailure)
        {
            return allowed;
        }

        fines.Remove(fine);
        activity.Record(ActivityCategories.Payroll, ActivityMessages.Deleted(Label, Subject(employee, fine)));
        return await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    public async Task<Result<FineApprovalDto>> ApproveAsync(IReadOnlyList<int>? ids, CancellationToken cancellationToken)
    {
        var actor = PayrollActors.ActorOf(user);
        if (actor.IsFailure)
        {
            return Result.Failure<FineApprovalDto>(actor.Error);
        }

        var wanted = (ids ?? []).Distinct().ToList();
        if (wanted.Count is 0 or > MaxBulk)
        {
            var message = $"Choose from 1 to {MaxBulk} fines.";
            return Result.Failure<FineApprovalDto>(AppError.Validation(message, "ids", message));
        }

        var chosen = await fines.ListForChangeAsync(fine => wanted.Contains(fine.Id), cancellationToken);
        if (chosen.Count == 0)
        {
            return Result.Failure<FineApprovalDto>(AppError.NotFound("These fines were not found."));
        }

        var employeeIds = chosen.Select(fine => fine.EmployeeId).Distinct().ToList();
        var people = (await employees.ListAsync(employee => employeeIds.Contains(employee.Id), cancellationToken)).ToDictionary(employee => employee.Id);
        var days = await collector.LoadAsync(chosen.Min(fine => fine.Date), chosen.Max(fine => fine.Date), cancellationToken);
        var skipped = new List<FineSkippedDto>();
        var approved = 0;
        foreach (var fine in chosen)
        {
            var problem = user.EmployeeId == fine.EmployeeId
                ? "Your own fine."
                : fine.IsFromAttendance && days.IsDisputed(fine.EmployeeId, fine.Date)
                    ? "An attendance adjustment of the day is undecided."
                    : null;
            if (problem is null)
            {
                var result = fine.Approve(actor.Value, clock.Today);
                problem = result.IsFailure ? result.Error.Message : null;
            }

            if (problem is null)
            {
                approved++;
            }
            else
            {
                skipped.Add(new FineSkippedDto(fine.Id, people[fine.EmployeeId].EmployeeCode, fine.Date, problem));
            }
        }

        if (approved > 0)
        {
            activity.Record(ActivityCategories.Payroll, $"{approved.ToString(CultureInfo.InvariantCulture)} fine(s) approved");
            var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<FineApprovalDto>(saved.Error);
            }
        }

        return Result.Success(new FineApprovalDto(approved, skipped));
    }

    public Task<Result<FineDto>> RejectAsync(int id, string? rowVersion, string? reason, CancellationToken cancellationToken) =>
        DecideAsync(id, rowVersion, "rejected", (fine, actor) => fine.Reject(reason, actor, clock.Today), cancellationToken);

    public Task<Result<FineDto>> WaiveAsync(int id, string? rowVersion, string? reason, CancellationToken cancellationToken) =>
        DecideAsync(id, rowVersion, "waived", (fine, actor) => fine.Waive(reason, actor, clock.Today), cancellationToken);

    public Task<Result<FineDto>> ReopenAsync(int id, string? rowVersion, CancellationToken cancellationToken) =>
        DecideAsync(id, rowVersion, "reopened", (fine, _) => fine.Reopen(), cancellationToken);

    private async Task<Result<FineDto>> DecideAsync(
        int id,
        string? rowVersion,
        string action,
        Func<Fine, PayrollActor, Result> decide,
        CancellationToken cancellationToken)
    {
        var actor = PayrollActors.ActorOf(user);
        if (actor.IsFailure)
        {
            return Result.Failure<FineDto>(actor.Error);
        }

        var loaded = await LoadAsync(id, rowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<FineDto>(loaded.Error);
        }

        var (fine, employee) = loaded.Value;
        var decided = decide(fine, actor.Value);
        if (decided.IsFailure)
        {
            return Result.Failure<FineDto>(decided.Error);
        }

        activity.Record(ActivityCategories.Payroll, $"Fine of {Subject(employee, fine)} {action}");
        return await SaveAsync(fine, cancellationToken);
    }

    private static FineDetails Details(FineRequest request, int employeeId) =>
        new(employeeId, request.FineTypeId, request.Date ?? default, request.Amount, request.Reason);

    private static string Subject(Employee employee, Fine fine) =>
        $"{employee.EmployeeCode} on {fine.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}";

    private async Task<Result<FineType>> ManualTypeAsync(int id, bool mustBeActive, CancellationToken cancellationToken)
    {
        var type = await types.FindAsync(id, cancellationToken);
        if (type is null || type.Kind != FineKind.Manual || (mustBeActive && !type.IsActive))
        {
            return Result.Failure<FineType>(AppError.Validation("Choose an active fine type.", "fineTypeId", "Choose an active fine type."));
        }

        return Result.Success(type);
    }

    private async Task<Result<(Fine Fine, Employee Employee)>> LoadAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<(Fine Fine, Employee Employee)>(expected.Error);
        }

        // With the scope overload, so the charges are loaded too (Find does not apply automatic includes).
        var fine = await fines.FindAsync(id, Predicates.Always<Fine>(), cancellationToken);
        var employee = fine is null ? null : await employees.FindAsync(fine.EmployeeId, cancellationToken);
        if (fine is null || employee is null)
        {
            return Result.Failure<(Fine Fine, Employee Employee)>(NotFoundError.For(Label, id));
        }

        if (!fine.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<(Fine Fine, Employee Employee)>(RowVersionToken.Stale);
        }

        if (user.EmployeeId == fine.EmployeeId)
        {
            return Result.Failure<(Fine Fine, Employee Employee)>(Own);
        }

        fines.ExpectRowVersion(fine, expected.Value);
        return Result.Success((fine, employee));
    }

    private async Task<Result<FineDto>> SaveAsync(Fine fine, CancellationToken cancellationToken)
    {
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure ? Result.Failure<FineDto>(saved.Error) : await reader.GetAsync(fine.Id, cancellationToken);
    }
}
