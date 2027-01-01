# Mock data and mock services

## Mock data (`ui/src/app/mock-data`)

All sample data is centralized here; no screen contains business data.

| Folder          | Contents                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------- |
| `organization/` | 2 companies, branches, 11 departments, sections, positions, job grades (with salary bands)         |
| `employees/`    | 60 fictional employees (one CEO with no manager), documents, employment history, and the background (family members, work experience, qualifications) of employees 1 to 10 (`background.mock.ts`; none in empty-data mode) |
| `attendance/`   | Shifts, holidays, generated attendance records, overtime, adjustments, schedules, two rotation patterns (`rotation-patterns.mock.ts`: `7A7B` "Two-week day/evening", Warehouse Morning × 7 then Warehouse Evening × 7; `4ON2OFF` "Four on, two off", Support Rotational × 4 then Off × 2; both Active and not in use; none in empty-data mode) |
| `leave/`        | Leave types, policies, applications                                                                |
| `payroll/`      | Salary components/structures/assignments, two overtime policies (`overtime-policies.mock.ts`: `Default` for everyone from 2000-01-01, seeded in empty-data mode too, and the ended `Contract staff 2020` at 1,500 per hour), six paid payroll periods + one draft, generated payslips with their overtime details, two components used only as monthly pay items (`DIFF-PLUS` earning, `DIFF-MINUS` deduction, in no structure) and four fictional pay items in the current draft month (`pay-items.mock.ts`; none in empty-data mode), the `ATT-BONUS` earning component and one fictional attendance bonus rule for every company (`attendance-bonus.mock.ts`: active from last month, 0 days 60,000, 0.5–1 day 30,000, 1.5+ nothing, grade G9 excluded; none in empty-data mode), one fictional absence deduction rule for every company (`absence-deduction.mock.ts`: from next month, basic ÷ 30 per absent day, so the periods already in the demo keep their figures), and one fictional salary proration rule for every company (`proration.mock.ts`: from next month, a part month on a fixed 30-day month, so the periods already in the demo keep their figures) |
| `recruitment/`  | 8 job openings, 22 candidates, 22 applications, 14 interviews                                      |
| `settings/`     | 7 roles, permission grants, 11 users, general settings                                             |
| `activity/`     | Activity feed and notifications                                                                    |
| `kpi/`          | 11 KPI categories, 8 KPI templates, 5 rating bands, 3 evaluation periods (last quarter Closed, this quarter Active, next half-year Draft), sample scorecards from Planning to Finalized and Rejected (`scorecards.mock.ts`, scored with the same calculator as the mock services) |
| `grievance/`    | The 10 default grievance categories (Salary and Compensation Issues does not allow anonymity; seeded in empty-data mode too), 18 sample cases across most statuses (6 anonymous, drafts, three overdue, an escalated Critical case, a pending proposal, an archived Closed case) and their submitter links (`grievance-cases.mock.ts`) |

Rules for sample data:

- It is **fictional** (`@example.com` / `.example` addresses, invented companies and people).
- **Deterministic**: `mock-random.ts` provides seeded helpers, so the same seed gives the same value.
  Dates are generated **relative to today** (e.g. "paid periods = the previous six months"), so the data
  always looks current.
- Records link by numeric id and are checked by `mock-data.integrity.spec.ts` (valid references,
  unique ids, payroll totals matching payslips to the cent, leave vs attendance consistency).
- Seed arrays are cloned into each mock service on creation; editing the app never mutates the seed.

## Mock services (`ui/src/app/mock-services`)

### Base class: `InMemoryCrudService<T, TList, TFilter>`

- State lives in a signal (`store`); `records` exposes a read-only view for **other mock services only**
  (joins and lookups) — screens must use the contracts.
- Every call is asynchronous (`mockResponse`: simulated latency from `APP_CONFIG.mockLatencyMs`,
  currently 250 ms) and returns **deep clones**, so callers cannot mutate the store.
- `query` applies free-text search (`searchFields`), equality filters (`matchesFilters`, overridable
  for ranges), sorting and paging.
- Hooks for rules: `prepare` (derive/normalize before validation), `validate`, `beforeDelete`,
  `describe` (messages and activity log), plus helpers `ensureUnique`, `ensureNotReferenced`,
  `validationError`, `conflictError`.
- Create/update/delete write to the activity feed (`ActivityMockService`).

### Registration

`provideMockDataServices()` (`provide-mock-data-services.ts`) binds every abstract contract to its mock
singleton. It is the **only** place that names mock classes for the app. A few bindings are lazy, so their code stays
out of the initial bundle: `KpiInsightDataService` (bound through `lazyDataService`, loaded on first call), the four
grievance contracts (the same way, with the `GRIEVANCE_*_METHODS` lists) and the KPI and grievance Excel export modules
(`LAZY_EXCEL_MODULES`).

### Mock services with workflows or special behaviour

| Service                                   | Behaviour beyond CRUD                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| `LeaveApplicationMockService`             | Submit/decide workflow, day counting, overlap and balance checks                       |
| `Overtime` / `AttendanceAdjustment` mocks | Pending → approved/rejected. Overtime: limits of the overtime policy of the date (`limits`), no overlap with a shift the employee works |
| `ShiftAssignmentMockService`              | Effective-dated shift timeline (fixed shifts and rotations): assign now or schedule, Since / next move, applying due moves, the day-by-day resolver for the other mocks (see below) |
| `RotationPatternMockService`              | Rotation patterns with the API's rules and messages; `inUse` and `cycleDays` worked out on every read; steps of a pattern in use fixed, delete refused (see below) |
| `EmployeeBackgroundMockService`           | Family members, work experience and qualifications of one employee: `get`, `save` (replaces the three lists), `removeForEmployee` (see below) |
| `EmployeeMockService`                     | Payment method as the API (`core/utilities/payment-method.ts`): left out on create → Bank, on update → unchanged; anything but Bank / Cash → `paymentMethod` "Choose Bank or Cash."; a partial bank account (some of bank name, holder, number) is refused, no account at all is accepted for either method. Records saved in the browser before the method existed get Bank (with an account) or Cash on load |
| `PayrollRunMockService`                   | `process`, `approve`, `markPaid`, `returnToDraft`; builds payslips with `calculatePay`, overtime with `overtimeForRun` (see below); the payment method with `payslipPayment` (`payroll-calc.ts`, as the API) from the employee's `paymentMethod`: Cash gives a Cash payslip (no bank fields, no warning, even with an account on file); Bank without bank details gives a Cash payslip and a warning naming the employee by code; an unmaskable number gives Cash and a warning; and the run notes how many are Cash |
| `OvertimePolicyMockService`               | Versions per group: create, update, `revise`, `end`, delete, `preview` (see below)     |
| `OvertimeContextMockService`              | Not a contract: policy, shift and kind of day of an employee's date, for the other mocks |
| `PayslipMockService`                      | Read-only; replaced/removed by payroll processing; `overtime` (details of one payslip) |
| `PayItemMockService`                      | Monthly pay items: one per employee, month and component; active component (an update may keep a component deactivated later); employed in the month; locked once the month's period is past Draft; never your own; the employee of an item cannot change; amounts never in the activity feed; `summary` (totals per component, period status). `PayrollRunMockService.process` puts the items on the payslip (`payItemLines`), warns when deductions pass half of gross or net is negative, and about items of employees without a payslip. `generateAttendanceBonus(year, month, save)`: the API's generator (rules in `core/utilities/attendance-bonus.ts`); saved items are `source` `AttendanceBonus`, any HR save makes an item `Manual`. The working days of the count follow the shift timeline day by day through `ShiftAssignmentMockService.scheduledDay` (rotations included), as the API does |
| `AbsenceDeductionPolicyMockService`       | Absence deduction rules: one per scope, an existing company, a known divisor method (days 1–31 only for `FixedDays`, dropped otherwise; `absencePolicyErrors`); the rule for every company cannot be deleted. `PayrollRunMockService.process` deducts the absent days of `PayItemMockService.bonusDays` (the attendance bonus count) as the `ABS` line (`absenceLine` in `payroll-calc.ts`) when a rule applies, with the same warnings as the API |
| `SandwichLeaveRuleMockService`            | Sandwich leave rules: one per scope, an existing company, `exemptFromDays` 3–60 or empty (`sandwichRuleErrors`); the rule for every company cannot be deleted and is off at first (`sandwich-leave-rules.mock.ts`). `LeaveApplicationMockService` stores the unpaid days on approve and cancel (`core/utilities/sandwich-leave.ts`), and payroll deducts them and warns as the API |
| `ProrationPolicyMockService`              | Salary proration rules: one per scope, an existing company, a known method (days 28–31 only for `FixedDays`, dropped otherwise; `prorationPolicyErrors`); the rule for every company cannot be deleted. `PayrollRunMockService.process` passes `basisFor(companyId, month)` to `calculatePay` (`proration`), which prorates the basic and Fixed components on the fixed month (`core/utilities/proration.ts`) |
| `AttendanceBonusPolicyMockService`        | Attendance bonus rules: one per scope (every company or one company), active earning component, existing job grades, valid tiers (`bonusPolicyErrors`); the rule for every company cannot be deleted |
| `Salary*MockService`                      | Band, effective-date and reference rules                                               |
| `JobOpeningMockService`                   | `changeStatus`; auto Filled/reopen                                                     |
| `ApplicationMockService`                  | `moveStage` with transition and selection rules                                        |
| `InterviewMockService`                    | Double-booking, completion rules; advances the application stage                       |
| `UserMockService` / `RoleMockService`     | Self-protection, built-in role rules                                                   |
| `RolePermissionMockService`               | Matrix validation; administrator role locked                                           |
| `GeneralSettingsMockService`              | Field validation                                                                       |
| `KpiCategory` / `KpiTemplate` / `RatingBand` mocks | Uniqueness, template rule consistency (`KpiRule`), delete protection, activate/deactivate |
| `EvaluationPeriodMockService`             | `activate`, `complete`, `close`; no overlap per company and type; edits by status      |
| `ScorecardMockService`                    | Assignment and bulk assignment, plan, results, submit, review, evidence (see below)    |
| `KpiInsightMockService`                   | KPI dashboards, reports and the rows of the three KPI exports (read only)              |
| `GrievanceCategoryMockService`            | Category CRUD with `grievance-management` checks; a used category cannot be deleted    |
| `MyGrievanceMockService`                  | The submitter's drafts, submission, messages and response, Shared files, unread badge  |
| `GrievanceCaseMockService`                | Case-team lists per tier, trimmed detail, every command, triage, notes, files, corrective actions, access log, HR intake (`recordForEmployee`) (see below) |
| `GrievanceInsightMockService`             | Grievance dashboards, report, summary and the `grievance-cases` export rows (read only) |
| `NotificationMockService`                 | Seeded notifications for everyone; `add()` (for other mocks only) addresses one per recipient user |

Mock services reference each other through `inject` (or a lazy `Injector.get` where two services need
each other, to avoid circular construction).

### Shift assignment timeline

Contract `ShiftAssignmentDataService` (`core/services/data/attendance-data.services.ts`, one method `assign`), bound to
`ShiftAssignmentMockService` (`mock-services/attendance/shift-assignment-mock.service.ts`) or to the HTTP adapter
`ShiftAssignmentHttpService` (`POST /api/employees/shift-assignments`). Shared rules in `core/utilities/shift-assignment.ts`
(200 employees, 365 days ahead, a cycle start at most 366 days before the start date, `assignmentTarget`,
`isUnchangedShiftAssignment`, `shiftStartError`, `rotationAnchorError`) and the day-by-day resolver in
`core/utilities/shift-rotation.ts` (`resolveScheduledDay`, the same rules and golden cases as the API's `ShiftSchedule`).

- **Store:** timeline rows `{ id, employeeId, shiftId, rotationPatternId, rotationAnchorDate, effectiveFrom, appliedOn }`
  (`appliedOn` null = scheduled), persisted under the key `shift_assignments` when browser persistence is on. A row is
  Fixed (`shiftId`), Rotation (`rotationPatternId` and `rotationAnchorDate`, no `shiftId`) or Removed (neither). Rows saved
  before rotations existed have no rotation fields and read as Fixed or Removed. There is no seed: an employee without rows
  has been on the current shift since joining, so Since falls back to the joining date. The first move of such an
  employee who has a shift (today's or a scheduled one) first writes that shift as an applied row from the joining date,
  as the API does, so the days before the move keep it instead of falling back to the new current shift.
- **Rules it repeats** (the API's, with the API's field messages): all or nothing; 1 to 200 employees, none unknown or
  exited; exactly one of an active shift and an active rotation pattern ("Choose a shift or a rotation."); a start date
  from today to a year ahead; a cycle start only with a rotation, defaulting to the start date, on or before it and at
  most 366 days earlier; Assigned, Scheduled or Skipped as the API decides, comparing the whole target (kind, shift,
  pattern and cycle start); several scheduled moves per employee, one per date, a new assignment
  replacing only the one of its own date; `cancelScheduled` deletes one of them; a second change on the same day rewrites today's row. A rotation sets the employee's `shiftId` to the pattern's first working shift (the
  representative shift) when the row is applied.
- **The resolver for the other mocks:** `scheduledDay(employee, date, context?)` gives the employee's shift and whether
  the day is a working day, from every row of the employee (applied and scheduled); `scheduleContext()` builds the lookups
  once per operation. Used by `WorkScheduleMockService` (an Off step is the cell "Off"), punches and `dayOffOf` in
  `AttendanceRecordMockService` (an Off step is Weekend; a night shift after midnight is resolved for yesterday), the
  overtime policy mock (kind of day and shift overlap) and `PayItemMockService.bonusDays` (attendance bonus and absence
  deduction), through `dayRulesFor` (a working step works on every weekday, an Off step on none).
- **Imitating the activator:** the API applies due moves with a background job. The mock applies them on read instead:
  `EmployeeMockService.applyDueShifts()` runs before every employee-service call, every `filterNow` and every assignment,
  marks the due rows applied and copies their shifts (for a rotation, the representative shift) to the employees.
- **Other mocks:** `EmployeeMockService` adds `shiftSince`, `nextShiftId`, `nextShiftFrom`, `rotationPatternId`,
  `rotationAnchorDate`, `nextRotationPatternId`, `nextRotationAnchorDate` and `scheduledShifts` to the list items, filters `withoutShift`,
  records a row when an employee is created with a shift (from the joining date, or today for a future joiner) or the
  shift changes on the form or by an Excel import (a fixed row today, ending a rotation; scheduled moves stay), removes the rows with the employee, and snapshots them with the employees for all-or-nothing imports.
  `ShiftMockService` refuses to delete a shift that any row or any rotation pattern step names.
- **Leavers, as in the API:** the due move of an employee who has left (Resigned or Terminated) is deleted, never applied,
  and an exit deletes the employee's scheduled moves, so a leaver keeps their shift.
- **Activity text, as in the API:** one entry per assignment, `Shift "<name>" assigned to EMP001, EMP002 from today` or
  `Rotation "<pattern name>" assigned to … from 2027-01-04` (ten codes, then "and N more"; the cycle start is not shown).
- **Differences from the API:** the `employeeIds` error shows either "not found" or "has left", not both, and the attendance overview mock counts stored records only (it does
  not ask the resolver who was scheduled).

### Rotation patterns

Contract `RotationPatternDataService` (`core/services/data/attendance-data.services.ts`, the CRUD contract), bound to
`RotationPatternMockService` (`mock-services/attendance/rotation-pattern-mock.service.ts`) or to the HTTP adapter
`RotationPatternHttpService` (`/api/rotation-patterns`; a status-only update calls `activate` or `deactivate`, and the PUT
body never carries `status`, `cycleDays` or `inUse`).

- **Store:** an `InMemoryCrudService` seeded with `MOCK_ROTATION_PATTERNS` (`mock-data/attendance/rotation-patterns.mock.ts`,
  fictional `7A7B` and `4ON2OFF`), persisted under the key `rotation_patterns` when browser persistence is on. Empty-data
  mode starts with no patterns. Steps are stored as `{ sequence, shiftId, days }`; the sequence is rewritten from the array
  order on every save. `cycleDays` and `inUse` are worked out on every read, never trusted from the caller.
- **Rules it repeats** (`ROTATION_PATTERN_LIMITS` and `ROTATION_STEP_MESSAGES` in `core/utilities/shift-rotation.ts`,
  `ROTATION_PATTERN_MESSAGES`; the API's wording): code required, at most 20 characters, upper-case letters, digits and
  dashes, unique; name required, at most 60; colour `#rrggbb`; at least one working step; each step 1 to 90 days; at most
  366 steps and 366 days; every step shift existing and Active (checked only when the steps change, so a pattern whose
  shift was deactivated later can still be renamed). It checks in the API's stages, each returning every field message
  it found: the request shape (code, name, step count), then the record (colour and one `steps` message, in the order of
  `RotationPattern.Validate`, shared with the form through `rotationStepsError`), then the in-use conflict on an update,
  then the code's uniqueness and the active shifts.
- **In use:** a pattern is in use while any timeline row of `ShiftAssignmentMockService` names it
  (`countForPattern`). Changing its steps is a Conflict ("The steps of a rotation pattern in use cannot change. Copy the
  pattern instead."); deleting it is a Conflict ("This rotation pattern is in use and cannot be deleted. Deactivate it
  instead."). Name, colour and status still change. `countForShift` lets `ShiftMockService` refuse to delete a shift a
  step uses.
- **Differences from the API:** the code uniqueness check ignores case (codes are upper-case anyway), and the activity
  text names the pattern as `7A7B · Two-week day/evening`. The mock enforces no permission: the page hides its buttons
  without `attendance:Edit` or `attendance:Delete`, and only the API refuses the call.

### Employee background

Contract `EmployeeBackgroundDataService` (`core/services/data/employee-background-data.service.ts`, `get(employeeId)` and
`save(employeeId, background)`), bound to `EmployeeBackgroundMockService`
(`mock-services/employees/employee-background-mock.service.ts`) or to the HTTP adapter `EmployeeBackgroundHttpService`
(`GET` and `PUT /api/employees/{id}/background`). Models in `core/models/employee-background.models.ts`; shared rules in
`core/utilities/employee-background.ts` (`normalizeBackground`, `validateBackground`, the twin of the API's
`EmployeeBackgroundRules`, with errors keyed `family.0.name`).

- **Seed:** `mock-data/employees/background.mock.ts` gives employees 1 to 10 up to three family members, up to two earlier
  jobs and one or two qualifications each. Every person, company and school is invented ("Sample Spouse One", "Example
  Trading Co.", "Sample State University"), and the phone numbers are placeholder zeros (`+95 9 000 000 101`). The other
  50 employees start with no background. Empty-data mode starts with none.
- **Store:** one entry per employee `{ employeeId, family, workExperience, qualifications, revision }`, persisted under the key
  `employee_background` when browser persistence is on (a new key, so `STORAGE_PREFIX` was not changed).
- **Rules it repeats:** each list is replaced as a whole (rows with an `id` are kept and changed, rows without one get the
  next free id of that list, rows left out are deleted); the field rules and the 20-row limit of `validateBackground`
  (`Validation`, every field error at once); `NotFound` for an unknown employee; one opaque `version` for the three lists,
  `null` only while the employee has no rows, otherwise a stale one is a `Conflict`; an `id` that is not one of the
  employee's rows of that list, or is sent twice, is a `Conflict`; saving the signed-in user's own background is a
  `Forbidden` ("You cannot change your own family, work experience or qualifications.", `isOwnBackground`), as the API
  refuses it for every role. The activity feed records `Employee background "<code>" updated` (the code only, like the API).
- **Other mocks:** `EmployeeMockService.delete` calls `removeForEmployee`, like the API's cascade delete.
- **Differences from the API:** no permission or scope is checked (a browser simulation: it protects nothing; the own-record
  refusal only imitates the screen's behaviour); the API's daily purge of family members 365 days after an exit has no mock
  counterpart; rows come back
  in the order they were saved, where the API sorts them (family by id, work experience newest start first, qualifications
  newest year first); there is no lock against simultaneous saves; the version is not the API's row-version token; some
  messages differ (`"Name cannot exceed 80 characters."` where the API says `"... must be at most 80 characters."`).

### Overtime policies

Contract `OvertimePolicyDataService` (`core/services/data/overtime-policy-data.service.ts`), bound to
`OvertimePolicyMockService` (`mock-services/payroll/overtime-policy-mock.service.ts`) or to `OvertimePolicyHttpService`.
Rules: [modules/overtime-policy.md](modules/overtime-policy.md). Sample rules only.

- **Calculation:** `core/utilities/overtime-calc.ts` (one employee's overtime), `overtime-run.ts` (which entries a run pays,
  late approvals, warnings) and `overtime-policy-rules.ts` (field rules, shared with the form). `overtime-calc.spec.ts` runs
  the golden cases the API tests run, `docs/test-data/overtime-golden.json`. With the API on, the server calculates.
- **Store:** persisted under `overtime_policies` when browser persistence is on. The payslips keep their overtime details, so
  the mock knows which policy is in use (`lastOvertimeDateOf`) and which entries another run already handled.
- **Other mocks:** attendance punches and adjustments use the policy's punch threshold; company, job grade and salary
  component deletes are refused while a policy uses them.
- **Differences from the API:** a payslip saved in the browser before overtime policies existed has no details, so entries of
  its period are never late; there is no lock against simultaneous changes; no permission is checked; whoever set a policy can
  approve a run that used it (the API refuses).

### KPI and performance (demo only)

Contracts: `core/services/data/kpi-data.services.ts` (`KpiCategoryDataService`, `KpiTemplateDataService`,
`RatingBandDataService`, `EvaluationPeriodDataService`, `ScorecardDataService`, `KpiInsightDataService`), models in
`core/models/kpi.models.ts` and `kpi-insight.models.ts`. Mocks in `mock-services/kpi/`, seed in `mock-data/kpi/`, and
the demo calculator and figures in `core/utilities/kpi-calculation.ts`, `kpi-figures.ts` and `kpi-evidence.ts`. The
HTTP adapters for the same contracts are in `api-services/kpi/` (see [API-INTEGRATION-PLAN.md](API-INTEGRATION-PLAN.md)).

- **Calculation:** the mock scores with a mirror of the API's `KpiCalculator` and is unit-tested against the shared
  golden cases (`docs/test-data/kpi-calculation-cases.json`, and `kpi-scorecard-cases.json` through
  `core/utilities/kpi-scorecard-cases.spec.ts`), the same files the API tests run. Official scores come from the API
  only.
- **Who is acting:** HR, manager and own come from the simulated session's **role names** (HR Administrator and HR
  Officer: every scorecard; Department Manager: own, direct reports and the scorecards naming them reviewer; anyone
  else: own). The API uses `kpi:Approve` with `employees:Edit` instead. The mock checks no `kpi-setup` or `kpi`
  permission. Nothing here is access control.
- **Rules it repeats:** the workflow and its messages; nobody plans their own scorecard (409 on assign, item update and
  delete, scorecard delete and finalize-plan; bulk assignment skips the caller; an account with no linked employee is
  never refused); nobody reviews their own scorecard; the HR final review not by the approver; the period rules (a
  Returned scorecard may still be changed and resubmitted while the period is Completed, a Draft one needs Active; close
  is refused while a scorecard is in review or returned; the review queue lists only Active and Completed periods);
  Return clears the review draft; weights of exactly 100%; evidence type by content, 10 MB and 5 files per KPI; the
  review visibility rule for the scorecard's own employee (`core/utilities/kpi-review-visibility.ts`, a mirror of the
  API's `ReviewVisibility`, used by the scorecard detail and the employee dashboard feedback); the activity wording
  (every review decision reads `Scorecard of {code} for "{period}" was reviewed`); the manager dashboard's list of at
  most 200 scorecards by employee code, with `employeeCount` and `employeesTruncated`.
- **Differences from the API:** HR, manager and own come from role names (above); `rowVersion` is a counter; Office
  files are recognised by their entry names, not by full ZIP checks; there is no upload rate limit and no virus scan.
- **Evidence:** the bytes are kept **in memory** (a `Blob` cannot be stored in browser storage) and are lost on reload;
  the attachment metadata persists with the scorecards when browser persistence is on.

### Grievances (demo only)

Contracts: `core/services/data/grievance-data.services.ts` (`GrievanceCategoryDataService`, `MyGrievanceDataService`,
`GrievanceCaseDataService`, `GrievanceInsightDataService`), models in `core/models/grievance.models.ts` and
`grievance-insight.models.ts`, the state machine in `core/utilities/grievance-workflow.ts`. Mocks in
`mock-services/grievance/`, seed in `mock-data/grievance/`. The HTTP adapters for the same contracts are in
`api-services/grievance/`. Everything below is a **browser simulation**: it shows how the API behaves and protects
nothing, including anonymity.

- **Store** (`grievance-mock-store.ts`): the case records, the submitter links (the mock `grv.CaseSubmitter`) and the
  access log, persisted under `grievance_cases`, `grievance_submitters` and `grievance_audit` when browser persistence
  is on. The submitter link is private to the store: the services ask it questions ("is this the caller's case?", "who
  is notified?") and never copy it onto a returned object. Anonymous cases are linked by `grievanceDemoPseudonym`, a
  fixed-key FNV-1a hash that is **not secret** (anyone can recompute it from the bundle); the API uses HMACSHA256 with a
  secret key.
- **Who is acting** (`grievance-mock-access.ts`): the tiers come from the simulated session's role grants in Settings >
  Permissions (`grievance`, `grievance-investigation`, `grievance-management`, `grievance-review`), plus an active
  assignment for investigators and the escalation or proposal rules for reviewers. Every tier leaves out a case the
  caller submitted or is the subject of. Nothing outside these mocks honours the grants.
- **Rules it repeats:** the API's order of checks (permission 403, body 400, row version 400, scope 404, actor 403,
  stale 409, status 409); the state machine and each step's rules (`grievance-case-domain.ts`, run against the shared
  golden file `docs/test-data/grievance-transition-cases.json` by `grievance-case-domain.spec.ts`); redaction by tier in
  one place (`grievance-mock-redaction.ts`, the API's `GrievanceRedaction`); anonymity fixed when the draft is first
  saved; case-team files on open cases only; reopen ending every active assignment; 5 open drafts; file type by content, 10 MB, 10 submitter and 20 case-team files per case, the 100 MB daily submitter
  quota (in memory); the access log (submitter reads and drafts not logged, submitter actions without a user id);
  figures identical for every viewer (`grievance-metrics.ts`).
- **HR intake** (`GrievanceCaseMockService.recordForEmployee`, `grievance-management:Create`): the API's rules and
  messages (current employee other than the caller, active category and department, submission lengths, incident date,
  channel, declaration); creates a Submitted named case linked to that employee (`linkSubmitter`), one Submit history
  row by the HR user with the "Recorded by HR on behalf of the employee (received …)." reason, the access-log detail
  `intake:Draft>Submitted`, and the notifications "a grievance was recorded by HR" (management) and "HR recorded a
  grievance for you" (the employee). `MyGrievanceMockService.options` also accepts `grievance-management:Create`, and
  `employeeOptions` management Edit or Create.
- **Notifications per recipient:** the grievance mocks call `NotificationMockService.add()` (an internal method, not on
  the contract) with one recipient user id per notification; the recipient is kept in a private map
  (`notification_recipients`) and only that user's list shows it. The titles, texts, events and recipients are the
  API's (see [FEATURES.md](FEATURES.md), "Access log and notifications"). Never to the subject employee or an anonymous
  submitter; a case-team event leaves out the acting user, an event the submitter caused does not.
- **Differences from the API:** `rowVersion` is a counter; files are held in memory and lost on reload (sample PDFs are
  served for the seeded attachments); no metadata removal from anonymous uploads; no upload rate limit; no virus scan.
- **Seed data and empty mode:** the 18 sample cases load only with the full sample data (unit tests and the E2E build);
  with `emptyData` on, the grievance categories are still seeded and the case list starts empty.
- **Browsers with saved data:** a browser that saved role permissions before this module keeps those grants, so the
  grievance menu entries and screens can be missing for its roles. Use **Settings > General > Reset data** to reload
  the seeded roles, grants and categories.

## Adding sample data or a new entity

1. Add the model to `core/models/<domain>.models.ts`.
2. Add an abstract contract in `core/services/data/<domain>-data.services.ts`.
3. Add seed data under `mock-data/<domain>/` (relative dates, deterministic helpers).
4. Implement a mock service extending `InMemoryCrudService` with its rules.
5. Bind it in `provideMockDataServices()`.
6. Build the screen as a `CrudPageConfig` (or a custom component) injecting **only the contract**.
7. Add unit tests for the rules and an e2e test for the main flow.
