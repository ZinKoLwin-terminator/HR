# Excel import and export

A reusable import/export capability shared by all modules. **Status:** the shared foundation and these
modules are implemented: employees, companies, branches, departments, job grades, positions, leave
balances, shift assignments, salary assignments, monthly pay items (`pay-items`), the export-only KPI report modules and the export-only grievance case
module (`grievance-cases`, branches `feature/grievance` and `feature/api-grievance`).

> Two builds. The **demo build** (default, GitHub Pages) reads and writes spreadsheets **in the browser**
> behind the data-service contracts; the browser is **not a security boundary** and enforces nothing.
> The **API build** (`npm run start:api`) sends files to the .NET API (`api/`, the `*ExcelModule*` classes),
> which enforces the limits, content checks, permissions and audit (see
> [API-INTEGRATION-PLAN.md](API-INTEGRATION-PLAN.md)).

## What users can do

- **Import Data** (Data Exchange → Import Data, or the Import button on a list): pick a module, download the
  template, upload a `.xlsx` file, check the column mapping, review a row-by-row preview, confirm, see the
  result. A downloadable **validation report** lists every problem (row, field, original value, error,
  suggested correction). Nothing is silently skipped.
- **Import History** (Data Exchange → Import History): every batch with who, when, mode, outcome and the
  recorded problems.
- **Export** (Export button on a list): export the records matching the current search and filters (server-side,
  not just the visible page), all records, or selected records, optionally within a date range, choosing columns.
  Personal and financial columns are off unless explicitly included. Every export is recorded in the activity feed.

## Import workflow

1. **Template** — module + strategy (_Insert only_, _Update only_, _Insert or update_). The template has an
   Instructions sheet, a header-only data sheet (required headers dark blue, optional grey), a Field guide
   (type, allowed values, description, example), drop-down lists, data checks, a hidden Lists sheet and
   module reference sheets (for Employees: _Organization codes_, _Grade and shift codes_).
2. **Upload** — drag and drop or browse; shows file name and size; replace or remove.
3. **Columns** — headers are matched ignoring case, spacing and punctuation (and aliases). If the file follows the
   template nothing needs mapping. Otherwise missing required fields, unknown columns and two headers
   mapping to one field are shown and can be corrected.
4. **Review** — summary cards (total, ready, invalid, duplicate, warning) and a filterable preview table.
5. **Confirm** — _All or nothing_ (any failure rolls everything back; unavailable while rows have problems) or
   _Import valid rows only_. The expected inserts/updates/skips are shown first.
6. **Result** — inserted, updated, skipped, failed; report download; link to history.

### Validation

| Level    | Checks                                                                                                                                                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File     | `.xlsx` only; ZIP signature (renamed files are refused); size, row and worksheet limits; empty workbook or sheet; missing or duplicate headers; macros and external links refused; corrupted workbook                                                          |
| Column   | required, length, pattern, type (whole/decimal with precision, date `yyyy-MM-dd` / `dd MMM yyyy` / Excel dates, time, boolean), allowed values (with "did you mean…"), email, phone. **Formulas are never evaluated** — a formula cell is reported as an error |
| Business | the module's **own data-service rules** run through a dry run (`InMemoryCrudService.dryRun`), so the import cannot be looser than the screens                                                                                                                  |
| Strategy | insert-only rejects existing records, update-only rejects unknown ones; duplicate matching keys inside the file are flagged                                                                                                                                    |

Default limits (`APP_CONFIG.excel`): 5 MB, 5,000 rows, 5 worksheets, 50,000 export rows.

### Matching keys

Employees: **Employee Code** (case-insensitive, unique across the app). Names are never used for matching.
On update, a blank cell **keeps the current value**; required columns must still be filled on every row.

### Transactions

Validation never changes data. _All or nothing_ takes a snapshot, applies the rows and restores the snapshot if
any row fails while saving (including related history entries). _Partial_ keeps the rows that succeed and
lists the rest. A batch can be executed **once**; if data changed between validation and import (for example
another import created the same record) the affected rows fail and are reported.

## Export workflow

Formatted workbook: sheet names, bold headers, frozen header row, filters, column widths, date format
`yyyy-mm-dd`, number formats, typed cells. Text that could run as a formula (starts with `=`, `+`, `-`, `@`, tab or CR)
is prefixed with an apostrophe; ordinary numbers and phone numbers are left alone. Employees export extra
sheets: _Department Summary_ and _Branch Summary_.

## Architecture

```
core/models/excel.models.ts               types shared by UI, contracts and mocks
core/services/data/excel-data.services.ts contracts: catalog, import (template/inspect/validate/execute/history/report), export
shared/components/excel/*                 wizard, upload, mapping, summary, preview, result, export dialog + service
features/data-exchange/*                  Import Data and Import History screens
mock-services/excel/
  excel-file.service.ts                   the ONLY place that uses the spreadsheet library (ExcelJS, lazy-loaded)
  excel-coercion.ts                       header matching, cell conversion and checks, formula neutralising (pure)
  excel-import.mock.service.ts            generic engine: inspect, validate, execute, history, error report
  excel-export.mock.service.ts            catalog + export
  excel-module.ts                         what a module plugs in (definition + adapters, EXCEL_MODULES token)
  modules/employee-excel.module.ts        Employees definition, import/export adapters, reference sheets
```

A module contributes: an `ExcelModuleInfo` (columns, matching key, labels), an import adapter
(`findExisting`, `toModel` resolving business codes to ids, `dryRun`, `apply`, `snapshot`) and an export adapter
(`rows`, optional `extraSheets`). Register it with `{ provide: EXCEL_MODULES, multi: true, useFactory: … }`
in `provideMockDataServices()`. Then add `excel: { moduleCode }` to the list's `CrudPageConfig` (or buttons on a custom list).

### Library choice

ExcelJS 4.4 (MIT): reads and writes, supports drop-down validation, styles, freeze panes and filters.
Built as a lazy chunk (≈ 944 kB raw / 218 kB gzip) loaded only on first use. **Known costs:** the package has not
had a release since Dec 2024, and `npm audit` reports 9 _moderate_ findings in its dependency tree
(`archiver`/`glob`/`minimatch`, and a `uuid` buffer advisory). They are build-time/transitive and are not part of the browser
bundle (`exceljs.min.js` is prebuilt); ExcelJS calls `uuidv4()` without a buffer. Re-check before production
use; the wrapper (`excel-file.service.ts`) makes the library replaceable.

## Employee rules now enforced by the service

So that the form and the import behave the same, these rules moved from the form into
`EmployeeMockService.validate`: age ≥ 18, dates (probation/exit not before joining, exit date for
Resigned/Terminated), and a consistent organization assignment (company → branch → department → section/position all
existing and matching; inactive units refused when newly assigned; manager and shift must exist).
History entries (Joined, Promotion, Transfer…) are recorded for every way of saving.

**Payment Method column (both builds).** The Employees module has a **Payment Method** column (`Bank` or `Cash`, not
sensitive, so it is in the export without the personal columns). A blank cell keeps the current method of an existing
employee; for a new employee it is Bank when a Bank Name is given, otherwise Cash. The bank columns (Bank Name, Bank Branch,
Bank Account Holder, Account Number) stay sensitive and are no longer required as such: the account the employee ends up with
(the row's cells, else the stored ones) must be complete when the method is Bank ("<column> is required when the payment
method is Bank.") and, for Cash, whenever the row gives any bank cell ("<column> is required when bank details are given.").
API: importing needs `employees:Create`, `Edit`, `EditSensitive` and `EditBank`; exporting the bank columns needs
`employees:ViewSensitive` and `ViewBank`. A row is saved through the same employee update handler as the form, so the API's
payment rules (nobody changes their own method or bank account) apply to it too. The demo build's import does not check the
own-record rule (only the form's path does).

## Shift assignments and the shift timeline (API and demo build)

The `shift-assignments` module (columns Employee Code and Shift Code) sets an employee's shift through the employee
update rules, in both builds. Since shifts became effective-dated (`api/README.md`, "Shift assignments (effective-dated)"):

- A row that changes the shift applies it **today** and **silently cancels** a move scheduled on the Shift assignment
  screen; the preview does not warn. A row with the employee's current shift changes nothing and keeps the scheduled move.
  The same holds for the shift column of the Employees import.
- **Rotations** (shift rotation, phase 1): a row that changes the shift of an employee on a rotation ends the rotation
  today (a fixed row from today), with no warning, as the employee form does. A row with the employee's representative
  shift (the shift of the pattern's first working step, which `Employee.ShiftId` holds) changes nothing and the rotation
  goes on. A rotation cannot be imported or exported; the export shows the representative shift.
- There is no "Starts on" column yet, so a later start date can only be set on the screen. The export has no Since or Next
  columns. Both are planned together for the API and demo modules.
- API: a row that changes the shift of an employee who has left is refused on Shift Code ("The shift of an employee who has
  left cannot be changed."). An Employees row that sets Resigned or Terminated runs the exit, which cancels the scheduled
  move.
- Permissions differ (API): the import needs `attendance:Edit`, `attendance:Approve` and `employees:Edit`; the screen's
  `POST /api/employees/shift-assignments` needs only `employees:Edit`, the same as editing the employee.

## KPI export modules (API and demo build)

The .NET API (`api/`, branch `feature/api-kpi`) adds three **export-only** modules for the KPI and performance data
(`api/src/Apex.Hrms.Application/Performance/Insights/KpiExcelModules.cs`: `KpiScorecardExcelModule`, `KpiRankingExcelModule`,
`KpiTargetVsActualExcelModule`). They are in the catalog that `GET /api/excel/modules` returns (`canImport` false, so there is no
template and no import): scorecards change only through the planning and review workflow, never by upload. The exact contract is in
`api/README.md`, sections "HTTP contract (KPI dashboards, reports and export)" and "HTTP contract (Excel import and export)".

**The demo build includes them too.** `ui/src/app/mock-services/excel/modules/kpi-excel.modules.ts` mirrors the same three
definitions (same codes, labels, sheet names and columns; export date filter "Period dates") and is registered in
`provideMockDataServices()` through `LAZY_EXCEL_MODULES`, so the definitions and the KPI insight mock that builds the rows load
only on first use. In the demo the rows come from `KpiInsightMockService.exportRows`, over the scorecards the simulated session
may see (scope by role name, see [MOCK-DATA-AND-SERVICES.md](MOCK-DATA-AND-SERVICES.md)); with the API the server builds them.

**Where the Export button is** (Performance > Reports, `kpi-report-definitions.ts`): Summary by period, Employee performance
history and Department performance export `kpi-scorecards`; Ranking exports `kpi-ranking`; Target vs actual exports
`kpi-target-vs-actual`; KPI achievement has no export. The export dialog takes the report's current filters. E2E: KPI-43 in
`docs/E2E-TEST-SCENARIOS.md` (ranking export of the filtered rows).

| Module code            | Sheet / label        | Columns                                                                                                                                               |
| ---------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kpi-scorecards`       | KPI scorecards       | Employee Code, Employee Name, Department, Period, Status, KPIs, Total Weight, Overall Score, Rating, Reviewer, Plan Finalized On, Submitted On, Submission Due, Finalized On |
| `kpi-ranking`          | KPI ranking          | Rank, Employee Code, Employee Name, Department, Period, Overall Score, Rating (Finalized scorecards only; equal scores share a rank: 1, 1, 3)          |
| `kpi-target-vs-actual` | KPI target vs actual | Employee Code, Employee Name, Department, Period, Status, KPI Code, KPI, Category, Unit, Target, Actual, Achievement %, Weight, Weighted Score         |

- **Permissions:** the export route needs `excel:Export`, and each module needs `kpi:View` on top, checked by name like every other module.
  In the demo build only the `excel:*` keys hide the button; nothing is enforced.
- **Rows:** the same rows as the KPI reports for the caller: their own scorecards, their team's (direct reports and the scorecards they
  review), or everyone's for HR (`kpi:Approve` with `employees:Edit`).
- **Filters:** `filters` takes the report filter names (`companyId`, `branchId`, `departmentId`, `positionId`, `employeeId`, `categoryId`,
  `periodId`, `status`, `periodType`, `year`); `search` matches the employee code or name; `dateFrom`/`dateTo` keep the periods that
  overlap the range; `selected` exports take scorecard ids.
- **Limits:** the usual export row limit applies (50,000 rows; a larger export is refused with a message to narrow the filters).
- **Privacy:** never a comment (employee, manager or HR), a manager rating or an evidence file. Only the employee code and name identify a person.
- PDF stays the browser's print of the report screens.

## Grievance case export (API and demo build)

One **export-only** module, `grievance-cases` (API: `GrievanceCasesExcelModule` in
`api/src/Apex.Hrms.Application/Grievances/Insights/GrievanceExcelModule.cs`; demo build:
`ui/src/app/mock-services/excel/modules/grievance-excel.modules.ts`, registered through `LAZY_EXCEL_MODULES` so the
definition and the grievance insight mock load on first use). There is no template and no import: cases change only
through the grievance workflow. The Export button is on Grievances > Reports and takes the report's current filters;
the export's own date range filters the **submission date** ("Submission dates").

| Module code | Sheet / label | Columns |
| --- | --- | --- |
| `grievance-cases` | Grievance cases | Case No, Category, Status, Priority, Department ("Not disclosed" for an anonymous case), Submitted, Target, Resolved, Days, Overdue, Lead Investigator, Escalated |

- **Permissions:** the export route needs `excel:Export`, and the module needs `grievance-management:View` on top. In the
  demo build the grievance mock checks the simulated session's `grievance-management:View` grant; nothing is enforced.
- **Rows:** the case report's rows: every non-draft case (archived included) except the cases whose subject employee is
  the caller; the caller's own submissions stay (rows never show a submitter). `filtered` uses the report filters and
  the case-number search; `all` ignores them; `selected` takes case ids. Newest submission first. The usual export row
  limit applies.
- **Values:** Status and Priority are the codes (for example `UnderReview`); Overdue (`isOverdue`) and Escalated
  (`isEscalated`) are booleans, shown as Yes/No in the file; the lead is `leadInvestigator`.
- **Privacy:** never the subject, the description, notes, messages or the submitter. Only case numbers identify a case.
- **Audit:** every export writes one `Export` entry (module and row count, no case) to the grievance access log
  (`grv.AuditLog`), and **no** line to the company-wide activity feed.
- The demo mirror has the same code, sheet, column keys, headers and value types as the API module.
- PDF is the browser's print of the report page.

## Monthly pay items (API)

One module, `pay-items` (API: `PayItemExcelModule` in `api/src/Apex.Hrms.Application/Payroll/PayItemExcelModule.cs`).

| Column | Type | Notes |
| --- | --- | --- |
| Employee Code | text | required, part of the key |
| Year | whole number | required, 1900 to 2100, part of the key |
| Month | whole number | required, 1 to 12, part of the key |
| Component Code | text | required, an active salary component, part of the key; its type (earning or deduction) gives the sign |
| Amount | decimal (2 places) | required, above 0; **sensitive**: masked in previews and stored issues |
| Note | text | optional, at most 200 characters, never printed on the payslip; blank keeps the current note on update |

- **Matching key:** Employee Code + Year + Month + Component Code. An employee has one item per component and month.
- **Rules:** rows go through the API's pay item handlers, so the active component, the employment dates, the uniqueness and the
  lock of a month whose payroll period is past draft apply, with the API's messages.
- **Permissions:** import needs `payroll:View`, `Create`, `Edit` and `Approve`; export `payroll:View` and `Approve` (as salary assignments).
- **Export:** Employee Code, Employee Name, Year, Month, Component Code, Component, Type, Amount, Note; the list's filters
  (`year`, `month`, `employeeId`, `componentId`, `departmentId`) and search apply; the date range picks months by their first day.
- **Template:** a reference sheet lists the active component codes with their type.
- Amounts never reach the activity feed.

## Not done yet / limitations

- Organization, Attendance, Leave and Payroll import/export (planned phases 4–7). **Payroll import scope is still to be agreed.**
- No background jobs or progress for very large files (everything runs in the browser; limits keep it small).
- Zip-bomb protection is limited to the compressed file-size cap; a server must also limit the uncompressed size.
- No permission checks (the permission matrix is only a simulation); exports are not restricted per role. The KPI exports
  are the exception in the demo: they follow the KPI mock's scope, which is decided by the simulated session's role names,
  not by permissions. The grievance export checks the simulated session's `grievance-management:View` grant, which is
  equally a simulation.
- Import history and uploads are kept in memory and cleared on reload (a server would persist batches and keep files in temporary storage).
