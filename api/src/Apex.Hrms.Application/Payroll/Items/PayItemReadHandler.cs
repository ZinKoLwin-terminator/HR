using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Items;

public interface IPayItemSummaryHandler
{
    /// <summary>The header of the screen for one month: totals per component and type, and the payroll run of the month.</summary>
    Task<Result<PayItemSummaryDto>> HandleAsync(int? year, int? month, CancellationToken cancellationToken);
}

/// <summary>
/// Reads pay items with the employee and component names a list shows, and whether the month is locked. Pay items carry salary
/// figures, so they follow the salary scope (<c>payroll:Approve</c> sees everyone's, anyone else only their own): the scope is
/// applied to the items before anything is joined. There is deliberately no "get all": items are only listed in pages.
/// </summary>
internal sealed class PayItemReadHandler(
    IReadModel read,
    IAccessScope<PayItem> scope,
    ICurrentUser user) : IQueryHandler<PayItemDto, PayItemFilter>, IGetByIdHandler<PayItemDto>, IPayItemSummaryHandler
{
    private static readonly HashSet<string> SortKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "id", "employeeId", "employeeCode", "employeeName", "period", "year", "month", "componentId", "componentCode", "componentType", "amount",
    };

    public async Task<Result<PagedResult<PayItemDto>>> HandleAsync(PageRequest<PayItemFilter> request, CancellationToken cancellationToken)
    {
        if (Invalid(request.Search) is { } invalid)
        {
            return Result.Failure<PagedResult<PayItemDto>>(invalid);
        }

        var sortKey = request.Sort is { Active.Length: > 0, Direction.Length: > 0 } sort ? sort.Active : null;
        if (sortKey is not null && !SortKeys.Contains(sortKey))
        {
            return Result.Failure<PagedResult<PayItemDto>>(
                AppError.Validation($"Cannot sort by \"{sortKey}\".", "sort", "Choose a sortable field."));
        }

        var rows = Rows(request.Filters ?? new PayItemFilter(), request.Search);
        var descending = string.Equals(request.Sort?.Direction, "desc", StringComparison.OrdinalIgnoreCase);
        var ordered = Order(rows, sortKey, descending);

        var pageSize = Paging.ClampPageSize(request.PageSize);
        var total = await read.CountAsync(rows, cancellationToken);
        var pageIndex = Paging.ClampPageIndex(request.PageIndex, total, pageSize);
        var page = await read.ToListAsync(ordered.ThenBy(row => row.Item.Id).Skip(pageIndex * pageSize).Take(pageSize), cancellationToken);
        return Result.Success(new PagedResult<PayItemDto>([.. page.Select(ToDto)], total, pageIndex, pageSize));
    }

    public async Task<Result<PayItemDto>> HandleAsync(int id, CancellationToken cancellationToken)
    {
        var row = await read.FirstOrDefaultAsync(Rows(new PayItemFilter(), null).Where(item => item.Item.Id == id), cancellationToken);
        return row is null ? Result.Failure<PayItemDto>(NotFoundError.For("Pay item", id)) : Result.Success(ToDto(row));
    }

    public async Task<Result<PayItemSummaryDto>> HandleAsync(int? year, int? month, CancellationToken cancellationToken)
    {
        var violations = new Violations()
            .AddIf(year is not (>= PayItem.MinYear and <= PayItem.MaxYear), "year", $"Enter a year from {PayItem.MinYear} to {PayItem.MaxYear}.")
            .AddIf(month is not (>= 1 and <= 12), "month", "Enter a month from 1 to 12.")
            .ToResult();
        if (violations.IsFailure)
        {
            return Result.Failure<PayItemSummaryDto>(violations.Error);
        }

        var y = year!.Value;
        var m = month!.Value;
        var rows = await read.ToListAsync(Rows(new PayItemFilter(Year: y, Month: m), null), cancellationToken);
        var run = await read.FirstOrDefaultAsync(read.Query<PayrollRun>().Where(r => r.Year == y && r.Month == m), cancellationToken);
        var components = rows
            .GroupBy(row => row.Component.Id)
            .Select(group =>
            {
                var component = group.First().Component;
                return new PayItemComponentTotalDto(
                    component.Id,
                    component.Code,
                    component.Name,
                    ComponentTypeText.ToText(component.Type),
                    group.Count(),
                    group.Sum(row => row.Item.Amount));
            })
            .OrderBy(total => total.ComponentType == "Earning" ? 0 : 1)
            .ThenBy(total => total.ComponentCode, StringComparer.Ordinal)
            .ToList();
        return Result.Success(new PayItemSummaryDto(
            y,
            m,
            run?.Id,
            run is null ? null : PayrollRunStatusText.ToText(run.Status),
            run is not null && run.Status != PayrollRunStatus.Draft,
            rows.Count,
            rows.Where(row => row.Component.Type == ComponentType.Earning).Sum(row => row.Item.Amount),
            rows.Where(row => row.Component.Type == ComponentType.Deduction).Sum(row => row.Item.Amount),
            components));
    }

    private sealed class Row
    {
        public required PayItem Item { get; init; }

        public required Employee Employee { get; init; }

        public required SalaryComponent Component { get; init; }

        /// <summary>A payroll run of the item's month exists that is not a draft.</summary>
        public bool Locked { get; init; }
    }

    private IQueryable<Row> Rows(PayItemFilter filter, string? search)
    {
        var items = read.Query<PayItem>().Where(scope.PredicateFor(user));
        if (filter.Year is { } year)
        {
            items = items.Where(item => item.Year == year);
        }

        if (filter.Month is { } month)
        {
            items = items.Where(item => item.Month == month);
        }

        if (filter.EmployeeId is { } employeeId)
        {
            items = items.Where(item => item.EmployeeId == employeeId);
        }

        if (filter.ComponentId is { } componentId)
        {
            items = items.Where(item => item.SalaryComponentId == componentId);
        }

        var people = read.Query<Employee>();
        if (filter.DepartmentId is { } departmentId)
        {
            people = people.Where(employee => employee.DepartmentId == departmentId);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            people = people.Where(Predicates.ContainsAny<Employee>(search.Trim(), e => e.FirstName, e => e.LastName, e => e.EmployeeCode));
        }

        var closedRuns = read.Query<PayrollRun>().Where(run => run.Status != PayrollRunStatus.Draft);
        return
            from item in items
            join employee in people on item.EmployeeId equals employee.Id
            join component in read.Query<SalaryComponent>() on item.SalaryComponentId equals component.Id
            select new Row
            {
                Item = item,
                Employee = employee,
                Component = component,
                Locked = closedRuns.Any(run => run.Year == item.Year && run.Month == item.Month),
            };
    }

    private static IOrderedQueryable<Row> Order(IQueryable<Row> rows, string? key, bool descending)
    {
        IOrderedQueryable<Row> By<TKey>(Expression<Func<Row, TKey>> selector) =>
            descending ? rows.OrderByDescending(selector) : rows.OrderBy(selector);

        IOrderedQueryable<Row> Period() => descending
            ? rows.OrderByDescending(row => row.Item.Year).ThenByDescending(row => row.Item.Month)
            : rows.OrderBy(row => row.Item.Year).ThenBy(row => row.Item.Month);

        return key?.ToUpperInvariant() switch
        {
            "ID" => By(row => row.Item.Id),
            "EMPLOYEEID" => By(row => row.Item.EmployeeId),
            "COMPONENTID" => By(row => row.Item.SalaryComponentId),
            "EMPLOYEECODE" => By(row => row.Employee.EmployeeCode),
            "EMPLOYEENAME" => descending
                ? rows.OrderByDescending(row => row.Employee.FirstName).ThenByDescending(row => row.Employee.LastName)
                : rows.OrderBy(row => row.Employee.FirstName).ThenBy(row => row.Employee.LastName),
            "PERIOD" or "YEAR" or "MONTH" => Period(),
            "COMPONENTCODE" => By(row => row.Component.Code),
            "COMPONENTTYPE" => By(row => row.Component.Type),
            "AMOUNT" => By(row => row.Item.Amount),

            // Newest month first, then by employee code and component code.
            _ => rows.OrderByDescending(row => row.Item.Year)
                .ThenByDescending(row => row.Item.Month)
                .ThenBy(row => row.Employee.EmployeeCode)
                .ThenBy(row => row.Component.Code),
        };
    }

    private static PayItemDto ToDto(Row row) => new(
        row.Item.Id,
        row.Item.EmployeeId,
        row.Employee.EmployeeCode,
        $"{row.Employee.FirstName} {row.Employee.LastName}",
        row.Employee.DepartmentId,
        row.Item.Year,
        row.Item.Month,
        row.Item.SalaryComponentId,
        row.Component.Code,
        row.Component.Name,
        ComponentTypeText.ToText(row.Component.Type),
        row.Item.Amount,
        row.Item.Note ?? string.Empty,
        row.Locked,
        PayItemSourceText.ToText(row.Item.Source),
        row.Item.CountedDays,
        row.Item.RowVersion);

    private static AppError? Invalid(string? search)
    {
        if (search is { Length: > Paging.MaxSearchLength })
        {
            var message = $"Search must be at most {Paging.MaxSearchLength} characters.";
            return AppError.Validation(message, "search", message);
        }

        return null;
    }
}
