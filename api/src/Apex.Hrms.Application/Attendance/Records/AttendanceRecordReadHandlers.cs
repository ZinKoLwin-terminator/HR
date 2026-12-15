using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;

namespace Apex.Hrms.Application.Attendance.Records;

/// <summary>Adds the employee, department, branch and shift names to attendance records (the list shape of the frontend).</summary>
internal sealed class AttendanceListItemBuilder(
    IRepository<Employee> employees,
    IRepository<Department> departments,
    IRepository<Branch> branches,
    IRepository<Shift> shifts)
{
    public async Task<IReadOnlyList<AttendanceListItemDto>> BuildAsync(
        IReadOnlyList<AttendanceRecord> records,
        CancellationToken cancellationToken)
    {
        if (records.Count == 0)
        {
            return [];
        }

        var employeeIds = records.Select(record => record.EmployeeId).Distinct().ToList();
        var people = (await employees.ListAsync(employee => employeeIds.Contains(employee.Id), cancellationToken))
            .ToDictionary(employee => employee.Id);
        var departmentNames = (await departments.ListAsync(Predicates.Always<Department>(), cancellationToken))
            .ToDictionary(department => department.Id, department => department.Name);
        var branchNames = (await branches.ListAsync(Predicates.Always<Branch>(), cancellationToken))
            .ToDictionary(branch => branch.Id, branch => branch.Name);
        var shiftById = (await shifts.ListAsync(Predicates.Always<Shift>(), cancellationToken))
            .ToDictionary(shift => shift.Id);

        return [.. records.Select(record =>
        {
            people.TryGetValue(record.EmployeeId, out var employee);
            var shift = record.ShiftId is { } shiftId ? shiftById.GetValueOrDefault(shiftId) : null;
            return new AttendanceListItemDto(
                record.Id,
                record.EmployeeId,
                record.Date,
                record.ShiftId,
                record.CheckIn,
                record.CheckOut,
                record.WorkedMinutes,
                record.LateMinutes,
                record.EarlyLeaveMinutes,
                record.OvertimeMinutes,
                AttendanceStatusText.ToText(record.Status),
                AttendanceSourceText.ToText(record.CheckInSource),
                AttendanceSourceText.ToText(record.CheckOutSource),
                record.IsAdjusted,
                record.Remarks ?? string.Empty,
                record.RowVersion,
                employee?.EmployeeCode ?? "-",
                employee is null ? $"Employee #{record.EmployeeId}" : $"{employee.FirstName} {employee.LastName}",
                employee?.DepartmentId ?? 0,
                employee is not null && departmentNames.TryGetValue(employee.DepartmentId, out var department) ? department : "-",
                employee?.BranchId ?? 0,
                employee is not null && branchNames.TryGetValue(employee.BranchId, out var branch) ? branch : "-",
                shift?.Name ?? "-",
                shift?.StartTime,
                shift?.EndTime,
                shift?.GraceMinutes ?? 0);
        })];
    }
}

internal static class AttendanceRecordQuerySpecification
{
    public static IReadOnlyDictionary<string, Expression<Func<AttendanceRecord, object>>> SortKeys { get; } =
        new Dictionary<string, Expression<Func<AttendanceRecord, object>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["id"] = r => r.Id,
            ["date"] = r => r.Date,
            ["employeeId"] = r => r.EmployeeId,
            ["checkIn"] = r => r.CheckIn ?? TimeOnly.MinValue,
            ["checkOut"] = r => r.CheckOut ?? TimeOnly.MinValue,
            ["workedMinutes"] = r => r.WorkedMinutes,
            ["lateMinutes"] = r => r.LateMinutes,
            ["earlyLeaveMinutes"] = r => r.EarlyLeaveMinutes,
            ["overtimeMinutes"] = r => r.OvertimeMinutes,
            ["status"] = r => r.Status,
        };

    /// <summary>The filters that look at the record itself. The employee, department and branch filters are handled by the caller.</summary>
    public static Expression<Func<AttendanceRecord, bool>> RecordFilter(AttendanceFilter filter)
    {
        var predicate = Predicates.Always<AttendanceRecord>()
            .And(filter.EmployeeId is { } employeeId ? r => r.EmployeeId == employeeId : Predicates.Always<AttendanceRecord>())
            .And(filter.DateFrom is { } from ? r => r.Date >= from : Predicates.Always<AttendanceRecord>())
            .And(filter.DateTo is { } to ? r => r.Date <= to : Predicates.Always<AttendanceRecord>())
            .And(StatusFilter(filter.Status))
            .And(SourceFilter(filter.Source));
        if (filter.LateOnly == true)
        {
            predicate = predicate.And(r => r.LateMinutes > 0);
        }

        if (filter.EarlyOnly == true)
        {
            predicate = predicate.And(r => r.EarlyLeaveMinutes > 0);
        }

        if (filter.OvertimeOnly == true)
        {
            predicate = predicate.And(r => r.OvertimeMinutes > 0);
        }

        if (filter.MinLateMinutes is { } minLate && minLate > 0)
        {
            predicate = predicate.And(r => r.LateMinutes >= minLate);
        }

        if (filter.MinEarlyMinutes is { } minEarly && minEarly > 0)
        {
            predicate = predicate.And(r => r.EarlyLeaveMinutes >= minEarly);
        }

        if (filter.WorkingDaysOnly == true)
        {
            predicate = predicate.And(r => r.Status != AttendanceStatus.Weekend && r.Status != AttendanceStatus.Holiday);
        }

        return predicate;
    }

    private static Expression<Func<AttendanceRecord, bool>> StatusFilter(string? text)
    {
        if (!FilterPredicates.IsSet(text))
        {
            return Predicates.Always<AttendanceRecord>();
        }

        return AttendanceStatusText.TryParse(text, out var status)
            ? r => r.Status == status
            : Predicates.Never<AttendanceRecord>();
    }

    /// <summary>Records whose check-in or check-out was made through the source; an unknown source matches nothing.</summary>
    private static Expression<Func<AttendanceRecord, bool>> SourceFilter(string? text)
    {
        if (!FilterPredicates.IsSet(text))
        {
            return Predicates.Always<AttendanceRecord>();
        }

        return AttendanceSourceText.TryParse(text, out var source)
            ? r => r.CheckInSource == source || r.CheckOutSource == source
            : Predicates.Never<AttendanceRecord>();
    }
}

/// <summary>
/// Which attendance records a list request selects: the caller's access scope (<see cref="IAccessScope{TEntity}"/>), the
/// filters on the record itself (<see cref="AttendanceRecordQuerySpecification.RecordFilter"/>) and the employee-level
/// filters (department, branch, search by name or code), which are turned into the ids of the matching employees first.
/// Shared by the list and its summary so both select the same records.
/// </summary>
internal sealed class AttendanceRecordSelection(
    IRepository<Employee> employees,
    IAccessScope<AttendanceRecord> scope,
    ICurrentUser user)
{
    /// <summary>The predicate, or a validation failure when the search is too long or a minimum is negative.</summary>
    public async Task<Result<Expression<Func<AttendanceRecord, bool>>>> PredicateAsync(
        AttendanceFilter filter,
        string? search,
        CancellationToken cancellationToken)
    {
        var invalid = Validate(filter, search);
        if (invalid is not null)
        {
            return Result.Failure<Expression<Func<AttendanceRecord, bool>>>(invalid);
        }

        var predicate = scope.PredicateFor(user).And(AttendanceRecordQuerySpecification.RecordFilter(filter));
        var employeeCriteria = EmployeeCriteria(filter, search);
        if (employeeCriteria is not null)
        {
            var matching = await employees.ListAsync(employeeCriteria, cancellationToken);
            var ids = matching.Select(employee => employee.Id).ToList();
            predicate = predicate.And(record => ids.Contains(record.EmployeeId));
        }

        return Result.Success(predicate);
    }

    private static AppError? Validate(AttendanceFilter filter, string? search)
    {
        if (search is { Length: > Paging.MaxSearchLength })
        {
            return AppError.Validation(
                $"Search must be at most {Paging.MaxSearchLength} characters.",
                "search",
                $"Search must be at most {Paging.MaxSearchLength} characters.");
        }

        if (filter.MinLateMinutes is < 0)
        {
            return AppError.Validation("The minimum late minutes must not be negative.", "minLateMinutes", "Must not be negative.");
        }

        if (filter.MinEarlyMinutes is < 0)
        {
            return AppError.Validation("The minimum early-leave minutes must not be negative.", "minEarlyMinutes", "Must not be negative.");
        }

        return null;
    }

    private static Expression<Func<Employee, bool>>? EmployeeCriteria(AttendanceFilter filter, string? search)
    {
        Expression<Func<Employee, bool>>? criteria = null;
        if (filter.CompanyId is { } companyId)
        {
            criteria = employee => employee.CompanyId == companyId;
        }

        if (filter.DepartmentId is { } departmentId)
        {
            Expression<Func<Employee, bool>> byDepartment = employee => employee.DepartmentId == departmentId;
            criteria = criteria is null ? byDepartment : criteria.And(byDepartment);
        }

        if (filter.BranchId is { } branchId)
        {
            Expression<Func<Employee, bool>> byBranch = employee => employee.BranchId == branchId;
            criteria = criteria is null ? byBranch : criteria.And(byBranch);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            var bySearch = Predicates.ContainsAny<Employee>(term, employee => employee.FirstName, employee => employee.LastName, employee => employee.EmployeeCode);
            criteria = criteria is null ? bySearch : criteria.And(bySearch);
        }

        return criteria;
    }
}

/// <summary>The list of attendance records, a page at a time. <see cref="AttendanceRecordSelection"/> selects the records.</summary>
internal sealed class AttendanceRecordQueryHandler(
    IRepository<AttendanceRecord> records,
    AttendanceRecordSelection selection,
    AttendanceListItemBuilder builder) : IQueryHandler<AttendanceListItemDto, AttendanceFilter>
{
    public async Task<Result<PagedResult<AttendanceListItemDto>>> HandleAsync(
        PageRequest<AttendanceFilter> request,
        CancellationToken cancellationToken)
    {
        SortCriterion<AttendanceRecord>? sort = null;
        if (request.Sort is { Active: { Length: > 0 } active, Direction: { Length: > 0 } direction })
        {
            if (!AttendanceRecordQuerySpecification.SortKeys.TryGetValue(active, out var key))
            {
                return Result.Failure<PagedResult<AttendanceListItemDto>>(
                    AppError.Validation($"Cannot sort by \"{active}\".", "sort", "Choose a sortable field."));
            }

            sort = new SortCriterion<AttendanceRecord>(key, string.Equals(direction, "desc", StringComparison.OrdinalIgnoreCase));
        }

        var predicate = await selection.PredicateAsync(request.Filters, request.Search, cancellationToken);
        if (predicate.IsFailure)
        {
            return Result.Failure<PagedResult<AttendanceListItemDto>>(predicate.Error);
        }

        var page = await records.QueryAsync(
            new EntityQuery<AttendanceRecord>(
                predicate.Value,
                sort,
                Math.Max(0, request.PageIndex),
                Paging.ClampPageSize(request.PageSize)),
            cancellationToken);
        var items = await builder.BuildAsync(page.Items, cancellationToken);
        return Result.Success(new PagedResult<AttendanceListItemDto>(items, page.Total, page.PageIndex, page.PageSize));
    }
}

/// <summary><c>GET /api/attendance-records/summary</c>: the counts of the attendance list's cards and status chips.</summary>
public interface IAttendanceRecordSummaryHandler
{
    Task<Result<AttendanceRecordSummaryDto>> HandleAsync(string? search, AttendanceFilter filter, CancellationToken cancellationToken);
}

/// <summary>
/// Counts the records the list would show for the search and the employee, department, branch, date-range and
/// <c>workingDaysOnly</c> filters, in the caller's access scope. The status, late / early / overtime only and minimum-minutes
/// filters are ignored: each chip and card counts its own records whichever one is selected. A filter window holds one
/// record per employee and day at most, so the records are listed (all of them, no page limit) and counted here.
/// </summary>
internal sealed class AttendanceRecordSummaryHandler(
    IRepository<AttendanceRecord> records,
    AttendanceRecordSelection selection) : IAttendanceRecordSummaryHandler
{
    public async Task<Result<AttendanceRecordSummaryDto>> HandleAsync(
        string? search,
        AttendanceFilter filter,
        CancellationToken cancellationToken)
    {
        var counted = (filter ?? new AttendanceFilter()) with
        {
            Status = null,
            LateOnly = null,
            EarlyOnly = null,
            OvertimeOnly = null,
            MinLateMinutes = null,
            MinEarlyMinutes = null,
        };
        var predicate = await selection.PredicateAsync(counted, search, cancellationToken);
        if (predicate.IsFailure)
        {
            return Result.Failure<AttendanceRecordSummaryDto>(predicate.Error);
        }

        var rows = await records.ListAsync(predicate.Value, cancellationToken);
        var byStatus = rows.GroupBy(record => record.Status).ToDictionary(group => group.Key, group => group.Count());
        var statusCounts = Enum.GetValues<AttendanceStatus>()
            .Where(byStatus.ContainsKey)
            .Select(status => new AttendanceStatusCountDto(AttendanceStatusText.ToText(status), byStatus[status]))
            .ToList();
        var late = rows.Where(record => record.LateMinutes > 0).ToList();
        var early = rows.Where(record => record.EarlyLeaveMinutes > 0).ToList();
        return Result.Success(new AttendanceRecordSummaryDto(
            rows.Count,
            statusCounts,
            late.Count,
            late.Select(record => record.EmployeeId).Distinct().Count(),
            early.Count,
            early.Select(record => record.EmployeeId).Distinct().Count()));
    }
}

internal sealed class AttendanceRecordGetHandler(
    EntityLoader<AttendanceRecord> loader,
    AttendanceListItemBuilder builder) : IGetByIdHandler<AttendanceListItemDto>
{
    public async Task<Result<AttendanceListItemDto>> HandleAsync(int id, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<AttendanceListItemDto>(loaded.Error);
        }

        var items = await builder.BuildAsync([loaded.Value], cancellationToken);
        return Result.Success(items[0]);
    }
}
