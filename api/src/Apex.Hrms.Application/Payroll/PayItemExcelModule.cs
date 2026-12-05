using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Excel;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Excel;
using Apex.Hrms.Domain.Payroll;
using static Apex.Hrms.Application.Excel.ExcelModuleSupport;

namespace Apex.Hrms.Application.Payroll;

/// <summary>
/// Monthly pay items in Excel. They carry salary figures, so import and export both need <c>payroll:Approve</c> on top of the usual
/// payroll permissions, like salary assignments. Rows go through the create and update handlers of the API: the active component,
/// the employment dates, one item per employee, month and component, and the lock of a month whose payroll run is past draft are
/// enforced by them, not repeated here. The amounts are never written to the activity feed, and the Amount import column is masked
/// in previews and stored issues. A blank Note keeps the current note of an existing item. The figures are demonstration figures.
/// </summary>
internal sealed class PayItemExcelModule(
    IQueryHandler<PayItemDto, PayItemFilter> query,
    IGetByIdHandler<PayItemDto> get,
    ICreateHandler<PayItemCreateRequest, PayItemDto> create,
    IUpdateHandler<PayItemUpdateRequest, PayItemDto> update,
    IRepository<PayItem> items,
    IAccessScope<PayItem> itemScope,
    IRepository<SalaryComponent> components,
    IRepository<Employee> employees,
    IAccessScope<Employee> employeeScope,
    ICurrentUser user) : IExcelModule
{
    private static readonly IReadOnlyList<ExcelColumn> Columns =
    [
        Col("employeeCode", "Employee Code", "Code of the employee. Part of the key that matches an existing item.", "EMP061", c => c with
        {
            Required = true,
            MaxLength = 12,
            Uppercase = true,
            Pattern = Code,
            PatternMessage = "Employee Code must use capital letters, numbers and dashes only.",
            Aliases = ["Employee ID", "Emp Code"],
        }),
        Col("year", "Year", "Year of the pay month. Part of the matching key.", 2026, c => c with
        {
            Required = true,
            Type = ExcelColumnType.Integer,
            Min = PayItem.MinYear,
            Max = PayItem.MaxYear,
        }),
        Col("month", "Month", "Pay month, 1 to 12. Part of the matching key.", 3, c => c with
        {
            Required = true,
            Type = ExcelColumnType.Integer,
            Min = 1,
            Max = 12,
        }),
        Col("componentCode", "Component Code", "Code of an active salary component; its type (earning or deduction) gives the sign. Part of the matching key.", "BONUS", c => c with
        {
            Required = true,
            MaxLength = 20,
            Uppercase = true,
            Aliases = ["Salary Component Code"],
        }),
        Col("amount", "Amount", "Amount of the month (sample data), above 0. Always positive: the component type gives the sign.", 50000, c => c with
        {
            Required = true,
            Type = ExcelColumnType.Decimal,
            Min = 0,
            Max = PayItem.MaxAmount,
            Decimals = 2,
            Sensitive = true,
        }),
        Col("note", "Note", "Note for HR (optional, never printed on the payslip). Blank keeps the current note.", "Project bonus", c => c with { MaxLength = PayItem.NoteMaxLength }),
    ];

    private static readonly IReadOnlyList<ExcelColumn> ExportColumns =
    [
        Out("employeeCode", "Employee Code", width: 14),
        Out("employeeName", "Employee Name", width: 26),
        Out("year", "Year", ExcelColumnType.Integer),
        Out("month", "Month", ExcelColumnType.Integer),
        Out("componentCode", "Component Code", width: 16),
        Out("component", "Component", width: 24),
        Out("componentType", "Type"),
        Out("amount", "Amount", ExcelColumnType.Decimal),
        Out("note", "Note", width: 30),
    ];

    private static readonly Dictionary<string, string> FieldToColumn = new(StringComparer.OrdinalIgnoreCase)
    {
        ["employeeId"] = "employeeCode",
        ["componentId"] = "componentCode",
    };

    public static ExcelModuleInfo Definition { get; } = new(
        "pay-items",
        "Pay items",
        "Pay items",
        "Import and export monthly pay items (one-off earnings and deductions by employee, month and component). Needs payroll:Approve. An employee has one item per component and month, and a month whose payroll period is past draft is locked.",
        Columns,
        ExportColumns,
        ["employeeCode", "year", "month", "componentCode"],
        "Employee Code + Year + Month + Component Code",
        CanImport: true,
        CanExport: true,
        ExportDateLabel: "Month");

    public ExcelModuleInfo Info => Definition;

    public IReadOnlyList<string> ImportPolicies { get; } = ["payroll:View", "payroll:Create", "payroll:Edit", "payroll:Approve"];

    public IReadOnlyList<string> ExportPolicies { get; } = ["payroll:View", "payroll:Approve"];

    public IReadOnlyList<string> SensitiveExportPolicies { get; } = ["payroll:Approve"];

    public IExcelImportAdapter CreateImporter() => new Importer(create, update, get, items, itemScope, components, employees, employeeScope, user);

    public IReadOnlyList<ExportSheet> ExtraSheets(IReadOnlyList<IReadOnlyDictionary<string, object?>> rows) => [];

    public async Task<IReadOnlyList<ExportSheet>> ReferenceSheetsAsync(CancellationToken cancellationToken)
    {
        var rows = (await components.ListAsync(c => c.Status == RecordStatus.Active, cancellationToken)).OrderBy(c => c.Code, StringComparer.Ordinal)
            .Select(c => new Dictionary<string, object?> { ["code"] = c.Code, ["name"] = c.Name, ["type"] = ComponentTypeText.ToText(c.Type) });
        return
        [
            new ExportSheet(
                "Component codes",
                [Plain("code", "Component Code", 18), Plain("name", "Component", 30), Plain("type", "Type", 12)],
                ExcelRows.Of(rows)),
        ];
    }

    public async Task<Result<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> ExportRowsAsync(
        ExportRequest request,
        bool importLayout,
        int limit,
        CancellationToken cancellationToken)
    {
        var filter = ParseFilter<PayItemFilter>(request);
        if (filter.IsFailure)
        {
            return Result.Failure<IReadOnlyList<IReadOnlyDictionary<string, object?>>>(filter.Error);
        }

        // The list handler applies the salary scope (payroll:Approve sees everyone; the route policies already require it) and
        // already carries the employee and component names.
        var found = await CollectAsync(query, get, request, filter.Value, request.DateFrom is null && request.DateTo is null ? limit : int.MaxValue / 2, cancellationToken);
        if (found.IsFailure)
        {
            return Result.Failure<IReadOnlyList<IReadOnlyDictionary<string, object?>>>(found.Error);
        }

        // The date range picks months by their first day.
        var from = request.DateFrom is { } start ? new DateOnly(start.Year, start.Month, 1) : (DateOnly?)null;
        var selected = found.Value
            .Where(item => (from is null || new DateOnly(item.Year, item.Month, 1) >= from) && (request.DateTo is null || new DateOnly(item.Year, item.Month, 1) <= request.DateTo))
            .Take(limit + 1);
        return Result.Success(ExcelRows.Of(selected.Select(item => new Dictionary<string, object?>
        {
            ["employeeCode"] = item.EmployeeCode,
            ["employeeName"] = item.EmployeeName,
            ["year"] = item.Year,
            ["month"] = item.Month,
            ["componentCode"] = item.ComponentCode,
            ["component"] = item.ComponentName,
            ["componentType"] = item.ComponentType,
            ["amount"] = item.Amount,
            ["note"] = item.Note,
        })));
    }

    private sealed class Importer(
        ICreateHandler<PayItemCreateRequest, PayItemDto> create,
        IUpdateHandler<PayItemUpdateRequest, PayItemDto> update,
        IGetByIdHandler<PayItemDto> get,
        IRepository<PayItem> items,
        IAccessScope<PayItem> itemScope,
        IRepository<SalaryComponent> components,
        IRepository<Employee> employees,
        IAccessScope<Employee> employeeScope,
        ICurrentUser user) : IExcelImportAdapter
    {
        public Task PrepareAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public async Task<bool> ExistsAsync(ParsedRow row, CancellationToken cancellationToken) =>
            await FindItemAsync(row, cancellationToken) is not null;

        public async Task<IReadOnlyList<ImportIssueDto>> ApplyAsync(ParsedRow row, bool exists, CancellationToken cancellationToken)
        {
            var problems = new RowProblems(Columns, row);
            var employee = await FindEmployeeAsync(row, cancellationToken);
            if (employee is null)
            {
                problems.Add("employeeCode", $"Employee \"{row.Text("employeeCode")}\" does not exist.");
            }

            var component = await FindComponentAsync(row, cancellationToken);
            if (component is null)
            {
                problems.Add("componentCode", $"Salary component \"{row.Text("componentCode")}\" does not exist.");
            }

            if (employee is null || component is null)
            {
                return problems.Issues;
            }

            var year = (int)Number(row.Text("year"));
            var month = (int)Number(row.Text("month"));
            var amount = Number(row.Text("amount"));
            var failure = exists
                ? await UpdateAsync(row, employee, component, year, month, amount, cancellationToken)
                : await CreateAsync(row, employee, component, year, month, amount, cancellationToken);
            if (failure is not null)
            {
                problems.Issues.AddRange(ToIssues(failure, row, Columns, FieldToColumn, "employeeCode"));
            }

            return problems.Issues;
        }

        private async Task<AppError?> CreateAsync(ParsedRow row, Employee employee, SalaryComponent component, int year, int month, decimal amount, CancellationToken cancellationToken)
        {
            var created = await create.HandleAsync(
                new PayItemCreateRequest(employee.Id, year, month, component.Id, amount, Opt(row.Text("note"))),
                cancellationToken);
            return created.IsFailure ? created.Error : null;
        }

        private async Task<AppError?> UpdateAsync(ParsedRow row, Employee employee, SalaryComponent component, int year, int month, decimal amount, CancellationToken cancellationToken)
        {
            var existing = await FindItemAsync(row, cancellationToken);
            if (existing is null)
            {
                return AppError.NotFound("The record no longer exists.");
            }

            var current = await get.HandleAsync(existing.Id, cancellationToken);
            if (current.IsFailure)
            {
                return current.Error;
            }

            // A blank note keeps the current one.
            var note = row.Has("note") ? row.Text("note") : current.Value.Note;
            var updated = await update.HandleAsync(
                current.Value.Id,
                new PayItemUpdateRequest(employee.Id, year, month, component.Id, amount, Opt(note), Convert.ToBase64String(current.Value.RowVersion)),
                cancellationToken);
            return updated.IsFailure ? updated.Error : null;
        }

        private async Task<Employee?> FindEmployeeAsync(ParsedRow row, CancellationToken cancellationToken)
        {
            var code = row.Text("employeeCode").Trim().ToUpperInvariant();
            var matches = await employees.ListAsync(employeeScope.PredicateFor(user).And(e => e.EmployeeCode == code), cancellationToken);
            return matches.Count > 0 ? matches[0] : null;
        }

        private async Task<SalaryComponent?> FindComponentAsync(ParsedRow row, CancellationToken cancellationToken)
        {
            var code = row.Text("componentCode").Trim().ToUpperInvariant();
            var matches = await components.ListAsync(c => c.Code == code, cancellationToken);
            return matches.Count > 0 ? matches[0] : null;
        }

        private async Task<PayItem?> FindItemAsync(ParsedRow row, CancellationToken cancellationToken)
        {
            if (row.Text("year").Length == 0 || row.Text("month").Length == 0)
            {
                return null;
            }

            var employee = await FindEmployeeAsync(row, cancellationToken);
            var component = await FindComponentAsync(row, cancellationToken);
            if (employee is null || component is null)
            {
                return null;
            }

            var employeeId = employee.Id;
            var componentId = component.Id;
            var year = (int)Number(row.Text("year"));
            var month = (int)Number(row.Text("month"));
            var found = await items.ListAsync(
                itemScope.PredicateFor(user).And(i => i.EmployeeId == employeeId && i.Year == year && i.Month == month && i.SalaryComponentId == componentId),
                cancellationToken);
            return found.Count > 0 ? found[0] : null;
        }
    }
}
