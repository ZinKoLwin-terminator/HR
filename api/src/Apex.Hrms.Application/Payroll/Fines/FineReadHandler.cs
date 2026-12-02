using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Fines;

public interface IFineReadHandler
{
    Task<Result<PagedResult<FineDto>>> QueryAsync(PageRequest<FineFilter> request, CancellationToken cancellationToken);

    Task<Result<FineDto>> GetAsync(int id, CancellationToken cancellationToken);

    /// <summary>Counts and amounts per state. The state filter is ignored, so every chip shows its own total.</summary>
    Task<Result<IReadOnlyList<FineStateTotalDto>>> SummaryAsync(FineFilter filter, string? search, CancellationToken cancellationToken);

    /// <summary>One row per employee with fines (rejected and waived ones left out), the most still due first.</summary>
    Task<Result<IReadOnlyList<FineStaffRowDto>>> StaffAsync(FineFilter filter, string? search, CancellationToken cancellationToken);

    /// <summary>The attendance fines that stop a payroll run from being approved.</summary>
    Task<Result<IReadOnlyList<FineIssueDto>>> IssuesAsync(int runId, CancellationToken cancellationToken);
}

/// <summary>
/// Reads fines with the names a list shows. Fines are HR's to see: everybody with fines:View sees every employee's (the host checks it),
/// so there is no row scope here.
/// </summary>
internal sealed class FineReadHandler(
    IReadModel read,
    IRepository<PayrollRun> runs,
    FineIssueFinder issues) : IFineReadHandler
{
    public const string InPayroll = "In payroll";

    public const string Deducted = "Deducted";

    /// <summary>Every state, in the order lists show them.</summary>
    public static readonly IReadOnlyList<string> States = ["Pending", "Approved", InPayroll, Deducted, "Waived", "Rejected"];

    public async Task<Result<PagedResult<FineDto>>> QueryAsync(PageRequest<FineFilter> request, CancellationToken cancellationToken)
    {
        var filter = request.Filters ?? new FineFilter();
        if (Invalid(filter, request.Search) is { } invalid)
        {
            return Result.Failure<PagedResult<FineDto>>(invalid);
        }

        var rows = InState(Rows(filter, request.Search), filter.State);
        var descending = request.Sort is not { Direction: "asc" };
        var ordered = request.Sort?.Active switch
        {
            "employeeName" => descending
                ? rows.OrderByDescending(row => row.Employee.FirstName).ThenByDescending(row => row.Employee.LastName)
                : rows.OrderBy(row => row.Employee.FirstName).ThenBy(row => row.Employee.LastName),
            "amount" => descending ? rows.OrderByDescending(row => row.Fine.Amount) : rows.OrderBy(row => row.Fine.Amount),
            _ => descending ? rows.OrderByDescending(row => row.Fine.Date) : rows.OrderBy(row => row.Fine.Date),
        };

        var pageSize = Paging.ClampPageSize(request.PageSize);
        var total = await read.CountAsync(rows, cancellationToken);
        var pageIndex = Paging.ClampPageIndex(request.PageIndex, total, pageSize);
        var page = await read.ToListAsync(ordered.ThenBy(row => row.Fine.Id).Skip(pageIndex * pageSize).Take(pageSize), cancellationToken);
        return Result.Success(new PagedResult<FineDto>([.. page.Select(ToDto)], total, pageIndex, pageSize));
    }

    public async Task<Result<FineDto>> GetAsync(int id, CancellationToken cancellationToken)
    {
        var row = await read.FirstOrDefaultAsync(Rows(new FineFilter(), null).Where(item => item.Fine.Id == id), cancellationToken);
        return row is null ? Result.Failure<FineDto>(NotFoundError.For("Fine", id)) : Result.Success(ToDto(row));
    }

    public async Task<Result<IReadOnlyList<FineStateTotalDto>>> SummaryAsync(FineFilter filter, string? search, CancellationToken cancellationToken)
    {
        if (Invalid(filter, search) is { } invalid)
        {
            return Result.Failure<IReadOnlyList<FineStateTotalDto>>(invalid);
        }

        var rows = await read.ToListAsync(Rows(filter, search), cancellationToken);
        var byState = rows.ToLookup(StateOf);
        return Result.Success<IReadOnlyList<FineStateTotalDto>>(
            [.. States.Select(state => new FineStateTotalDto(state, byState[state].Count(), byState[state].Sum(row => row.Fine.Amount)))]);
    }

    public async Task<Result<IReadOnlyList<FineStaffRowDto>>> StaffAsync(FineFilter filter, string? search, CancellationToken cancellationToken)
    {
        if (Invalid(filter, search) is { } invalid)
        {
            return Result.Failure<IReadOnlyList<FineStaffRowDto>>(invalid);
        }

        var rows = await read.ToListAsync(
            Rows(filter, search).Where(row => row.Fine.Status == FineStatus.Pending || row.Fine.Status == FineStatus.Approved),
            cancellationToken);
        return Result.Success<IReadOnlyList<FineStaffRowDto>>(
        [
            .. rows.GroupBy(row => row.Employee.Id)
                .Select(group =>
                {
                    var first = group.First();
                    return new FineStaffRowDto(
                        group.Key,
                        first.Employee.EmployeeCode,
                        $"{first.Employee.FirstName} {first.Employee.LastName}",
                        first.DepartmentName,
                        group.Count(),
                        group.Count(row => row.Fine.Status == FineStatus.Pending),
                        group.Sum(row => row.Fine.Amount),
                        group.Sum(row => row.Charged),
                        group.Sum(Remaining));
                })
                .OrderByDescending(row => row.Remaining)
                .ThenBy(row => row.EmployeeCode, StringComparer.Ordinal),
        ]);
    }

    public async Task<Result<IReadOnlyList<FineIssueDto>>> IssuesAsync(int runId, CancellationToken cancellationToken)
    {
        var run = await runs.FindAsync(runId, cancellationToken);
        return run is null
            ? Result.Failure<IReadOnlyList<FineIssueDto>>(NotFoundError.For("Payroll period", runId))
            : Result.Success(await issues.OfAsync(run, cancellationToken));
    }

    private sealed class Row
    {
        public required Fine Fine { get; init; }

        public required Employee Employee { get; init; }

        public required string DepartmentName { get; init; }

        public required string TypeCode { get; init; }

        public required string TypeName { get; init; }

        public decimal Charged { get; init; }

        public decimal Dropped { get; init; }

        /// <summary>A payroll period that is not paid yet holds a charge of the fine.</summary>
        public bool InOpenRun { get; init; }
    }

    private IQueryable<Row> Rows(FineFilter filter, string? search)
    {
        var fines = read.Query<Fine>();
        if (filter.EmployeeId is { } employeeId)
        {
            fines = fines.Where(fine => fine.EmployeeId == employeeId);
        }

        if (filter.FineTypeId is { } typeId)
        {
            fines = fines.Where(fine => fine.FineTypeId == typeId);
        }

        if (filter.DateFrom is { } from)
        {
            fines = fines.Where(fine => fine.Date >= from);
        }

        if (filter.DateTo is { } to)
        {
            fines = fines.Where(fine => fine.Date <= to);
        }

        var people = read.Query<Employee>();
        if (filter.CompanyId is { } companyId)
        {
            people = people.Where(employee => employee.CompanyId == companyId);
        }

        if (filter.DepartmentId is { } departmentId)
        {
            people = people.Where(employee => employee.DepartmentId == departmentId);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            people = people.Where(Predicates.ContainsAny<Employee>(search.Trim(), e => e.FirstName, e => e.LastName, e => e.EmployeeCode));
        }

        var unpaid =
            from payslip in read.Query<Payslip>()
            join run in read.Query<PayrollRun>() on payslip.PayrollRunId equals run.Id
            where run.Status != PayrollRunStatus.Paid
            select payslip.Id;
        return
            from fine in fines
            join employee in people on fine.EmployeeId equals employee.Id
            join department in read.Query<Department>() on employee.DepartmentId equals department.Id
            join type in read.Query<FineType>() on fine.FineTypeId equals type.Id
            select new Row
            {
                Fine = fine,
                Employee = employee,
                DepartmentName = department.Name,
                TypeCode = type.Code,
                TypeName = type.Name,
                Charged = fine.Charges.Sum(charge => charge.Amount),
                Dropped = fine.Charges.Sum(charge => charge.DroppedAmount),
                InOpenRun = fine.Charges.Any(charge => unpaid.Contains(charge.PayslipId)),
            };
    }

    private static IQueryable<Row> InState(IQueryable<Row> rows, string? state) => state switch
    {
        "Pending" => rows.Where(row => row.Fine.Status == FineStatus.Pending),
        "Waived" => rows.Where(row => row.Fine.Status == FineStatus.Waived),
        "Rejected" => rows.Where(row => row.Fine.Status == FineStatus.Rejected),
        InPayroll => rows.Where(row => row.Fine.Status == FineStatus.Approved && row.InOpenRun),
        Deducted => rows.Where(row => row.Fine.Status == FineStatus.Approved && !row.InOpenRun && row.Charged + row.Dropped >= row.Fine.Amount),
        "Approved" => rows.Where(row => row.Fine.Status == FineStatus.Approved && !row.InOpenRun && row.Charged + row.Dropped < row.Fine.Amount),
        _ => rows,
    };

    private static string StateOf(Row row) => row.Fine.Status != FineStatus.Approved
        ? FineStatusText.ToText(row.Fine.Status)
        : row.InOpenRun ? InPayroll : Remaining(row) <= 0 ? Deducted : "Approved";

    private static decimal Remaining(Row row) => row.Fine.Amount - row.Charged - row.Dropped;

    private static FineDto ToDto(Row row) => new(
        row.Fine.Id,
        row.Fine.EmployeeId,
        row.Employee.EmployeeCode,
        $"{row.Employee.FirstName} {row.Employee.LastName}",
        row.Employee.DepartmentId,
        row.DepartmentName,
        row.Fine.FineTypeId,
        row.TypeCode,
        row.TypeName,
        row.Fine.Date,
        row.Fine.Amount,
        row.Fine.Reason ?? string.Empty,
        row.Fine.LateMinutes,
        row.Fine.RuleText ?? string.Empty,
        StateOf(row),
        row.Charged,
        row.Dropped,
        Remaining(row),
        row.Fine.DecidedByName,
        row.Fine.DecidedOn,
        row.Fine.DecisionReason,
        row.Fine.RowVersion);

    private static AppError? Invalid(FineFilter filter, string? search)
    {
        if (search is { Length: > Paging.MaxSearchLength })
        {
            var message = $"Search must be at most {Paging.MaxSearchLength} characters.";
            return AppError.Validation(message, "search", message);
        }

        return string.IsNullOrEmpty(filter.State) || States.Contains(filter.State, StringComparer.Ordinal)
            ? null
            : AppError.Validation("Choose a listed state.", "state", "Choose a listed state.");
    }
}
