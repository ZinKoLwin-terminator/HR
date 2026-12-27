# APEX HRMS — future to-do list

Last updated: 2026-11-18. State: every module has an API and API-mode screens, merged on
`integrate/all-features` (latest `787482c`). The KPI and performance module (API, screens, E2E) is on `feature/api-kpi`
with its schema on the database branch `feature/schema-kpi`. Nothing here is merged to `main` yet.

> **မြန်မာလို အကျဉ်း:** Module အားလုံး ပြီးပါပြီ။ ဒီစာရင်းမှာ (၁) သင် ကိုယ်တိုင် လုပ်ရမယ့်အရာ၊
> (၂) မပြည့်စုံသေးတဲ့ feature များ၊ (၃) security နဲ့ production မတိုင်မီ လိုအပ်ချက်များ၊ (၄) test၊
> (၅) technical debt၊ (၆) document တို့ကို ဦးစားပေးအလိုက် စီထားပါတယ်။ ✅ ကို အမှန်ခြစ်ပြီး ပြီးကြောင်း မှတ်ပါ။

Priority: **P1** = before real use, **P2** = next features, **P3** = nice to have. Items added on
2026-11-13 carry a proposed priority; confirm it when you pick the item up.

---

## 1. Your actions (only you can do these)

- [ ] **P1** Create the first administrator if none exists:
      `cd api` → `dotnet run --project src/Apex.Hrms.Api -- bootstrap-admin --email <you> --name "<name>"`
- [ ] **P1** Tick in **Settings → Permissions** (an existing database does not get new starter grants):
  - [ ] Department Manager → Employees → View
  - [ ] HR Officer → Payroll → Approve
  - [ ] Employee → Attendance → Create
- [x] **P1** Schema for the do-not-rehire list published to the local database by you (database branch
      `feature/schema-blacklist`: blacklist table, candidate national ID, application override columns,
      permissions `ViewBlacklist` and `EditBlacklist`).
- [ ] **P2** Archive or delete the old GitHub repo `HR-DBPJ` and the folder `D:\New folder\HR DBPJ`: the project now
      lives in `HR DBPJ/` in this repo, with its whole history (every schema branch included).
- [ ] **P1** Decide when to merge `integrate/all-features` into `main` in the app repo. **Merging to `main` deploys the
      live demo (GitHub Pages).** Review the diff and CI first.
- [ ] **P1** KPI schema: review the SqlPackage script of the database branch `feature/schema-kpi`, then publish it to the
      local database yourself (never production). The KPI starter grants are added only by the publish that inserts the
      `kpi-setup` and `kpi` modules; if they already exist, tick the grants in Settings > Permissions
      (`docs/DEPLOYMENT.md`, section 4).
- [ ] **P2** KPI database hardening I4 and I5 (grant tightening suggested by the KPI database review): awaiting your
      approval. Permission and schema changes need a human decision (CLAUDE.md, safety rule 7).
- [ ] **P1** Decide when to merge `feature/api-kpi` (and `feature/schema-kpi` in the database repo). Merging to `main`
      deploys the live demo.
- [ ] **P3** Decide what to do with the untracked `docs/E2E-FORM-EXAMPLE-DATA.md` (commit or delete).
- [ ] **P3** Remove old git worktrees under `.claude/worktrees/` once their branches are merged
      (`git worktree list`, then `git worktree remove <path>`).

---

## 2. Features not complete yet

### Excel
- [x] **P2** Import/export in API mode for the other modules (API done): organization (`companies`, `branches`,
      `departments`, `sections`, `positions`, `job-grades`), `shift-assignments` and `salary-assignments` import and
      export; `leave-applications`, `leave-balances` and `attendance-records` export only.
- [x] **P2** Excel buttons for the 11 new modules (organization screens, salary and shift assignments, leave
      applications and balances, attendance records), gated by the catalog and `excel:*`; demo-build modules too.
- [ ] **P3** Demo build: the mock Excel modules export every row (no own/team scoping) and the mock catalog marks all
      modules importable; only the `excel:*` keys gate the buttons there. The API enforces both.
- [ ] **P3** Demo seed: some salary assignments lie outside their employee's grade band, so re-importing an exported
      salary sheet unchanged reports band errors for those rows.
- [ ] **P3** Run the Excel buttons against the real API (only compiled so far) and add XLS rows to Playwright.
- [ ] **P3** Background export (202 + download later) for exports above the row limit (today a 400 with a message).
- [ ] **P3** `ExportRequest.layout` ("template" layout): the API accepts it; the UI model has no field for it.

### Printing
- [x] **P2** Print current view and print all matching rows (up to 1000) on the CRUD lists (browser print only).
- [x] **P2** Payslip print (masked account only), and print all payslips of a payroll run (one per page).
- [x] **P2** Profile print: sections follow `employees:ViewSensitive` and `employees:ViewBank`.
- [x] **P2** Letters: employment certificate, experience letter (needs an exit date), leave approval letter (needs an
      Approved leave application and `leave:View`). Print is disabled until the reference and signatory are typed.
- [ ] **P2** Check the printed output on a real printer and as PDF (PRN-13 in `docs/E2E-TEST-SCENARIOS.md`): not run.
- [ ] **P3** Print buttons on the non-CRUD lists: Employee list, attendance, leave balances, payslip list.

### Do-not-rehire list
- [x] **P2** Add a former employee (exit date required), lift with a reason, keep the history; one entry in force per
      employee; reason required, at most 500 characters.
- [x] **P2** Permissions `employees:ViewBlacklist` and `employees:EditBlacklist` (HR Administrator only in the seed).
      The reason is shown only in the list's details and in the profile section.
- [x] **P2** Recruitment flag "Matches do-not-rehire list — contact HR" (email, phone or national ID match with an entry
      in force). National ID is write-only.
- [x] **P2** Hire gate: selecting a matching candidate needs an HR Administrator's override with a reason (at most 300
      characters). Anyone else is refused (403 for an override).
- [ ] **P2** Confirm that "Selected" is the hiring decision the gate applies to (the default chosen in this update;
      not confirmed by you).
- [ ] **P3** Mock build: the two permissions are not enforced (demo limitation; the API enforces them).

### Recruitment
- [x] **P2** Row-level scoping: `recruitment:Edit` sees everything; other callers see the openings they manage and their
      applications, interviews and candidates. Out of scope is 404.
- [x] **P2** Minimal employee lookup for the pickers (`GET /api/employees/lookup`, current employees, no personal fields).
- [ ] **P3** The hiring-manager picker loads the first 200 current employees (`MANAGER_PICKER_SIZE`). A former
      interviewer is not in that list, so the interview list shows "—" for them.

### Settings
- [x] **P2** Apply general settings in the other screens: date format, currency, time zone ("today") and organization
      name now drive record dates, amounts, the sidebar, footer, print header and letters (`AppSettingsService`).
- [ ] **P2** Public display-settings endpoint (organization name, date format, currency, time zone) for every
      signed-in user. Today `GET /api/general-settings` needs `settings:View`, so other users see the defaults.
- [ ] **P3** Fiscal year start is stored but unused (leave balance years and payroll years come from server data).
- [ ] **P3** Fixed en-GB dates in letters, document expiry text and import history; calendar headers keep their own
      patterns.
- [ ] **P2** Email notifications and weekly digest settings: server side, not implemented.

### Employees and self-service
- [x] **P2** Employee self-service payslips: **My Payslips** (`/my/payslips`) shows the caller's own payslips of Approved
      and Paid runs. No `payroll:View` is needed.
- [ ] **P3** Store document files (today only metadata: type, title, file name, dates). Needs file storage, virus
      scanning, size and type limits, and access checks.
- [ ] **P3** Manager scope covers **direct reports only** (not indirect reports). Revisit if needed.

### Resignation with a notice period (planned 2026-12-27, not started)
Today an exit takes effect at once, even with a future exit date: the employee cannot sign in or punch and leaves the
lists. Until this is built, HR keeps the employee Active and records the exit after the last working day.

Design: the employment status does not change during the notice (a "Leaving <date>" badge shows it), and
`hr.Employee.ExitDate` stays empty until the last working day has passed, because sign-in, announcements, KPI and
grievances treat any exit date as "has left". An immediate exit and Terminated keep the current exit command.
Pending → Completed (after the last working day) or Withdrawn.

Phase 1 (HR records it):
- [ ] **P2** Schema (needs approval; publish before the API): `hr.EmployeeResignation` with employee, submitted on, last
      working date, reason, status, row version, audit and history columns; at most one Pending row per employee.
- [ ] **P2** API: record, change the date, withdraw, read. `employees:Edit`; the reason needs `employees:ViewSensitive`. The last
      working date is today or later; nobody records their own. A direct exit closes the Pending row.
- [ ] **P2** Background job, as `ShiftAssignmentActivator`: completes due resignations with the logic of
      `ExitEmployeeHandler` (account off, sessions ended, scheduled shifts cancelled), split out so both use it. The last
      active HR Administrator is not exited: the row stays Pending and HR is notified.
- [ ] **P2** Payroll uses the Pending last working date for salary, overtime, fines and attendance bonus; otherwise a run
      before that day pays the full month. After a withdrawal, a Draft run is processed again.
- [ ] **P2** Web and mock: actions on the profile's Employment tab, list badge, dashboard "leaving within 30 days"; the
      employee form points here when Resigned is chosen with a future date.
- [ ] **P2** Tests: unit, integration, UI, and one real-world story from the resignation to the final payslip.

Watch for: an overnight last shift (do not end access before the shift ends); a leaver who manages others (warn); leave
after the last working date (warn, do not delete).

Phase 2:
- [ ] **P3** The employee submits in the mobile app, the manager approves, HR completes; exit checklist (assets, unused
      leave).

### Payroll
- [ ] **P1 before real payroll** Replace the demonstration rules with real, signed-off rules for the jurisdiction
      (tax, social security, rounding). Today the figures are demonstrations only. Overtime rates are configuration now
      (overtime policies), but the rates entered still need sign-off.
- [ ] **P2** Time off instead of overtime pay (comp-off leave): an approved entry can only be paid or not paid today
      (proposed priority; added 2026-12-01).
- [ ] **P3** Company-specific weekend: `Business:WeekendDays` is one setting for every company. It decides the working days
      of payroll (the `ActualWorkingDays` divisor) and the rest day of an employee without a shift (proposed priority).
- [x] **P3** Payment without a bank account: each employee has a salary payment method (`hr.Employee.PaymentMethod`,
      Bank or Cash; added 2026-12-15). Cash payslips carry no bank details and are left out of the bank transfer file; a
      Bank employee without a usable account is paid in cash with a run warning. See FEATURES.md, "Salary payment
      method". Cheque is not supported.
- [x] **P3** Salary assignment create is tier-checked first (a creator outside the tier gets 404 before any band or date
      rule), and nobody changes their own salary (409). Keep `payroll:Create` and `Edit` together with `payroll:Approve`
      in a custom role, so the creator can see what they made.
- [ ] **P3** Mock payroll warnings name the employee (code and name); the API names the employee by code only. Align
      the mock (proposed priority).

### Attendance and leave
- [ ] **P3** Edit a pending adjustment or overtime request (the API has no PUT; today: delete and create again).
- [ ] **P2** Who files an adjustment may also approve it: only the subject employee is refused. With bulk adjustment one
      HR user or manager can file and approve up to 200 days alone. Option: refuse when the decider created the request
      (`CreatedByUserId`); this also stops HR from filing and approving a single correction alone (decision needed).
- [ ] **P2** Adjustment approval is not blocked in a locked (approved or paid) payroll period, unlike overtime. Approving a
      request for a day without a record now also opens an attendance record there (proposed priority).
- [ ] **P3** The bulk adjustment picker lists the employees of the employees scope and current employees only; the API
      uses the attendance scope and accepts former employees for past days, so a mismatch refuses the whole request
      ("N of the selected employees were not found.") (proposed priority).
- [ ] **P2** Re-request after a rejected overtime entry: one entry per employee and date, whatever its status, so a Rejected
      entry blocks a corrected one (proposed priority).
- [ ] **P3** Overtime minutes of a punch on a rest day or holiday: the record shows none (status Present, "Worked on a
      weekend" or "Worked on a holiday"), although an overtime policy can pay such a day. Display only: pay comes from
      approved requests (proposed priority).
- [ ] **P3** A future exit date ends access immediately (product decision: keep or change to "on the exit date").
      Planned solution: "Resignation with a notice period" above.
- [x] **P2** Location check-in and check-out (geofencing): record whether the employee punched **Onsite** or
      **Offsite** (added 2026-11-28). Built in the API: see `docs/modules/geofence.md` (branch setting Off, Monitor or
      Enforce; the demo build never reads a position). The bullets below are the original proposal; the guide
      describes what was built.
  - **Office range:** HR defines each office site (latitude, longitude, allowed radius in metres) per branch, under
    Organization > Branches. Decide whether a branch can have more than one site.
  - **Punch:** the app sends the device position with each check-in and check-out (latitude, longitude, accuracy,
    mocked flag). The mobile app already reads these (`hr_employee_app/lib/core/services/location_service.dart`) and
    leaves the judgement to the server.
  - **Server decides:** distance to the nearest site of the employee's branch ≤ radius → Onsite, otherwise Offsite.
    Store the position, the distance and the result on the check-in and on the check-out. Never trust a result sent
    by the client.
  - **Offsite rule (product decision):** refuse the punch, allow it with a reason, or allow it and flag it for the
    manager. Exemptions for field staff or remote work (per employee, position or role).
  - **Screens:** show Onsite / Offsite on Attendance Records, the overview and the Excel export, with a filter.
  - **Web check-in:** the browser location API works only over HTTPS and is less accurate. Decide whether web punches
    without a location are still allowed.
  - **Approval needed:** schema change (new columns on `att.AttendanceRecord`, a table for office sites).
    Location is personal data: keep only the punch position, limit who can see it, set a retention period.
  - **Tell customers:** GPS can be faked (the mocked flag catches only some cases) and indoor accuracy can be poor,
    so pick the radius with that margin.
- [ ] **P2** Attendance fine rules: deduct a fine in payroll for late arrival, early leave or absence (proposed
      priority; added 2026-11-28). **Late arrival is built** (see `docs/modules/fines.md`: fine types, the attendance
      rule with tiers, staff fines, payroll deduction with a monthly limit). Early leave, absence, half day, a missing
      check-out and an Offsite punch are not fined yet. The bullets below are the original proposal.
  - **Rule setup (HR):** per company or per shift. Fine type: a fixed amount per occurrence, an amount per block of
    minutes (for example per 15 late minutes), or a share of the daily rate. Free occurrences per month before fines
    start, and a monthly cap per employee.
  - **What can be fined (product decision):** late minutes after grace, early-leave minutes, absence without approved
    leave, half day, a missing check-out, an Offsite punch (if location check-in is built).
  - **Calculation:** at payroll Process, from the period's attendance records after approved adjustments. One "Fine"
    deduction line per type on the payslip, with the count and the amount, so the employee can check it.
  - **Waive:** a manager or HR can waive one fine with a reason (logged). Nobody waives their own fine. Employees see
    their fines in self-service before payday.
  - **Order of events:** decide what happens when an adjustment or leave is approved after payroll is processed
    (today: Return to draft and process again). Related: there is no attendance lock after payroll yet.
  - **Approval needed:** schema change (fine rules, payslip fine lines). **Ask the consultant first** whether fines
    are allowed under the wage law that applies, and their limits; payroll rules need sign-off (see Payroll, P1).

### Shift rotation (Phase 2 and 3)
Phase 1 (rotation patterns, assigning a rotation with a cycle start, the shared resolver for the work schedule,
punches, overtime, late fines and the attendance bonus) is on `feature/shift-rotation`. See FEATURES.md, "Rotation
patterns". Proposed priorities:
- [ ] **P2** Per-day overrides (swap or cancel one day of a rotation for one employee) and **resume in phase**:
      after a fixed shift or a leave of absence, go back to the same rotation with the cycle continuing from the old
      cycle start. Today a new assignment with the old cycle start does the same by hand. Needs a schema decision.
- [ ] **P2** Leave and payroll working-day counts still use the business weekend (`Business:WeekendDays`), not the
      cycle: leave days of a rotating employee and the payroll `ActualWorkingDays` can differ from the schedule.
      Decide whether they follow the resolver (payroll rules are demonstrations; sign-off needed).
- [ ] **P2** The Check In / Out day-off note before the punch uses the employee's representative shift (the first
      working step), so on an Off step of a rotation it may say nothing, or on a working Sunday call the day off.
      The punch itself follows the cycle. Use the resolver for the note.
- [ ] **P2** Product decision: should the employee form and the Excel import keep a rotation? Today a changed Work
      shift there ends the rotation **today** with a fixed row, without a warning (an unchanged shift keeps it).
      Options: warn before saving, or leave rotations to Shift Assignment only.
- [ ] **P3** Excel import and export of rotations (the `shift-assignments` sheet has a shift code only, no pattern or
      cycle start, so a rotation cannot be imported).
- [ ] **P3** Labels in the Flutter employee app for rotations (for example the pattern name and cycle day) with
      Burmese strings. The app's schedule shows the mobile API cells, which already follow the cycle and show Off.
- [ ] **P3** The shift cards on Shift Assignment count a rotating employee under the representative shift. Consider
      a card for rotations.

### KPI and performance
- [x] **P2** KPI setup, assignments and plan, results with evidence, review and HR final review, dashboards, reports,
      Excel export and print (API, API-mode screens and the demo mock). Proposed priorities below.
- [ ] **P2** HR tier is tied to `kpi:Approve` **together with** `employees:Edit` (review finding L5), as for leave and
      attendance. Any role with both gets every scorecard, the HR dashboard and the HR final review. Decide whether KPI
      needs its own HR key instead.
- [ ] **P3** Report sort order options: the reports sort only by the API's whitelisted fields, and the ranking has a
      fixed order (rank, then employee code). Offer more sort choices if users ask.
- [ ] **P3** Demo build: the mock decides HR, manager and own from the session's role names, not from `kpi:Approve` and
      `employees:Edit`, and checks no `kpi-setup` or `kpi` permission.
- [x] **P3** Demo build aligned with the API: own-plan refusal (E2E KPI-35 now has Ye Yint Naing plan EMP002), review
      visibility for the scorecard's own employee, "was reviewed" activity wording, Returned scorecards in a Completed
      period, the period close check, Return clearing the review draft, the manager dashboard's 200-row list.
- [ ] **P3** Demo build: evidence files are held in memory and lost on reload (the help guide says so); no upload rate
      limit.

### Notifications
- [ ] **P2** Per-user read flag for broadcast notifications. Today one `IsRead` flag per row is shared by everyone, so
      reading a broadcast marks it read for all users. The schema proposal is in `api/README.md` (HTTP contract,
      dashboard, activity and notifications). Awaiting a decision (needs a schema change).

### Demo build (mock)
- [x] **P3** Sync the mock role permissions with the new seed (Department Manager `employees:View`, HR Officer
      `payroll:Approve`, Employee `attendance:Create`).

---

## 3. Security and production readiness

- [x] **P1** Security review of the team, payslip and recruitment scoping, with the fixes merged with it: dashboard
      figures need their own grants (payroll, recruitment, activity, birthdays); nobody changes their own salary (409);
      scope is checked before create (404); a session whose cookie and live account disagree is refused; a punch by an
      account with no employee needs the "All" tier; payroll warnings name the employee by code only; password reset
      throttle per caller as well as per target.
- [ ] **P1** Production hosting decision (not started: "Hosting: skip"). Then:
  - [ ] HTTPS, HSTS, secure cookies on the real domain.
  - [ ] `Hosting:ForwardedHeaders` with the real proxy IPs/networks (off by default).
  - [ ] `DataProtection:KeysPath` on a protected, shared, backed-up volume; consider certificate encryption of the keys.
  - [ ] Real SMTP (`Email:Smtp:*`) for password reset mail.
  - [ ] Connection string and secrets from a secret store, never from files in the repo.
  - [ ] Never connect Claude's environment to production.
- [x] **P1** Production settings guide: `docs/DEPLOYMENT.md` (host-neutral; environment variables, go-live checklist).
      `appsettings.Production.json` was not created (blocked by the repository's file permissions); its suggested
      content is in section 9 of the guide for a human to add, or set the same values as environment variables.
- [ ] **P1** Health endpoints (liveness, and readiness = database reachable); the API has none today.
- [ ] **P1** A production API-mode UI build (`api-production`: optimised, hashed, no source maps). The `api`
      configuration is a development build.
- [ ] **P2** Same-origin serving: the API has no static files or SPA fallback, so a reverse proxy serves the UI and
      forwards `/api` (the `__Host-` cookies need one origin).
- [ ] **P3** `Cors:AllowedOrigins`: the base file's `localhost:4200` stays at index 0 unless overridden.
- [ ] **P2** Multi-instance: the password reset throttle (per target and per caller), the sign-in rate limiter and the
      grant cache safety net are per instance (in memory). Use a shared store if several API instances run.
- [ ] **P2** Remember-me sessions: 30 days maximum (`Auth:RememberMeMaxDays`). Confirm the value.
- [ ] **P3** Audit/retention policy for activity logs and dev mail (`App_Data/dev-mail` holds reset tokens in development).
- [ ] **P1** KPI evidence files: virus and malware scanning of every upload (none today; the API checks type by content,
      size, count and name only), encryption at rest of the evidence folder and its backups, a retention and deletion
      policy for the evidence of employees who leave, and the proxy request-size limit (`api/README.md`, "Security note";
      `docs/DEPLOYMENT.md`, "KPI evidence folder").
- [ ] **P2** Multi-instance: the KPI evidence upload rate limiter is per instance too, and the evidence folder must be
      shared.
- [ ] **P1** Real HR data only after all of the above, plus a data protection review (PII, bank details, documents).

---

## 4. Testing

- [ ] **P2** Playwright coverage for API mode: all API scenarios in `docs/E2E-TEST-SCENARIOS.md` are **Manual** today
      (the Playwright suite runs the mock build only). Needs an API + test database in CI.
- [x] **P2** CI job for the .NET API: build with warnings as errors, and unit tests (`Category!=Integration`). Runs on every
      push and pull request. The SQL Server integration tests stay out of CI.
- [ ] **P2** Linux run of the API CI job not verified yet (the job targets `ubuntu-latest`).
- [x] **P1** Overtime policy integration tests (`OvertimePolicyTests`, `PayrollTests`) run against LocalDB on 2026-12-01: all passed.
- [x] **P2** Three integration tests fail on 2026-12-01 without the overtime policies too (base b26cc43): two `ShiftAssignmentTests`
      activator entries and `LeaveHttpTests.The_balance_endpoint_...`; likewise `HealthEndpointTests.Readiness_gives_up_...` in a
      full Api run. Fixed 2026-12-02, all test bugs: the activator entry names employees by code, which lacks the `TST-` prefix the
      query looked for; the balance test put its second application in the next year when run in late December; the health test
      timed the start-up of a fresh host as well as the readiness call.
- [x] **P1** API-mode end-to-end tests run against the local HR database on 2026-12-01 (read-only and write), with a new
      overtime policy flow (OTP-RS-01).
- [x] **P2** The API-mode KPI flows (`performance.flow.spec.ts`, KPI-RS-01 to 05) were rewritten for the redesigned Performance
      screens and passed twice in a row on the local HR database on 2026-12-02. An API started from a separate worktree has its own
      data protection keys (`App_Data/keys`) and rejects a session made by another checkout (401): run them from the main checkout.
- [x] **P2** Two app bugs kept as expected failures in the API-mode flows, fixed on `fix/emp-bank-org-chart` (2026-12-02): EMP-RS-02
      (the edit form accepts the masked bank account unchanged and keeps the stored number; a changed number is still checked)
      and ORG-RS-05 (the employee list now carries `managerId`, so the org chart has its reporting lines). The `test.fail`
      markers are removed; both flows passed in API mode on 2026-12-02.
- [ ] **P2** Integration tests share one database (`HR_IntegrationTests`): never run two suites at once; a failed test
      can leave `TST-` rows that block the next run (drop the database to recover). Consider a per-run database name.
- [ ] **P3** Known flaky end-to-end tests under load: shift management and the Excel import wizard (timeouts). Stabilise.
  - [x] Shift management: the edit focus race is fixed (attendance spec).
  - [ ] Excel import wizard timeouts (not covered by this merge).
- [ ] **P3** Missing tests noted by agents:
  - [x] Salary tab error banner (component test, `profile-salary-tab.component.spec.ts`).
  - [x] Savepoint rollback in joined transactions (`JoinedTransactionTests`, integration project).
  - [x] Cascade delete of documents with their employee (`EmployeeExtrasHttpTests`, integration project).
  - [ ] Payroll: two simultaneous processes of one period; approve during return-to-draft; a large run (thousands of payslips).
  - [ ] Forwarded headers over real HTTP (today: unit tests of the settings only).
- [ ] **P3** Playwright coverage for the new print paths (print all matching rows, PRN-02; print all payslips, PRN-05) and
      the letters' blocked states (PRN-08, PRN-09). Do-not-rehire screens (mock) have unit tests only.

---

## 5. Technical debt

- [ ] **P3** Initial bundle is ~1.21 MB against a 1.00 MB budget (warning in `npm run build`). Lazy-load more.
      The module help articles now load with the lazy help feature (the header imports only
      `module-guide-menu.ts`), which took it down from ~1.33 MB. What remains is mostly Angular,
      Material and CDK plus the eagerly provided mock services. The KPI module keeps its dashboards, reports and Excel
      exports in lazy chunks, but the initial bundle is still above the 1 MB warning budget (size after the KPI work
      not re-measured here).
- [ ] **P3** Split the large KPI files: `mock-services/kpi/scorecard-mock.service.ts` (~1,650 lines),
      `kpi-insight-mock.service.ts` (~1,000), and the components `my-scorecard.component.ts` (~860),
      `review-detail.component.ts` (~760), `plan-detail.component.ts` (~590), `bulk-assign-dialog.component.ts` (~520)
      and `kpi-reports.component.ts` (~440).
- [x] **P3** Mixed CRLF/LF line endings: `.gitattributes` added.
- [ ] **P3** Renormalize the existing files to the new line-ending rules, in its own commit.
- [x] **P3** Stale doc comment in `api/src/Apex.Hrms.Application/Security/CallerPermissions.cs` ("an approver"): no longer present.
- [x] **P3** Duplicate `App_Data/` rule in `api/.gitignore`: one rule left.
- [x] **P3** The Api test project takes 4–8 minutes: speed-up merged. The new time is not measured here.
- [ ] **P2** Error state on load failure (`ResourceValueError`): reading a failed `rxResource` value throws instead of
      showing the screen's error state. Fixed for the grievance screens; the same pattern remains in other modules and
      in the shared `CrudPageComponent` (which also affects the grievance Categories screen's error state). Proposed
      priority.
- [ ] **P3** Pin the CI actions by commit SHA (`.github/workflows/ci.yml` uses tags such as `actions/checkout@v4`).
      Proposed priority.

---

## 6. Documentation

- [ ] **P2** Module guides: `docs/modules/` has Organization, Payroll, Performance, Fines, Overtime policy, Check-in
      location (geofence), Announcements and Grievance. Add Employees, Leave, Attendance,
      Recruitment, Settings, Excel. Printing and the do-not-rehire list need a guide too (proposed).
- [ ] **P2** Keep `docs/E2E-TEST-SCENARIOS.md` updated with every behaviour change (470 scenarios as of 2026-11-18,
      including KPI-01 to KPI-47; shift rotation added ATT-88 to ATT-96; on 2026-12-16 background, profile photo,
      Leave dates, punch sources, period filters, proration and other December features added ORG-E26, EMP-E41 to
      EMP-E48, LV-E33 to LV-E35, ATT-102 to ATT-108 and PAY-77 to PAY-84).
- [x] **P2** KPI module guide: `docs/modules/performance.md`.
- [ ] **P3** Regenerate `docs/DATABASE-ER-DIAGRAM.md` from the `HR DBPJ` project: its totals are stale (for example the
      pay schema). The shift rotation tables were added by hand, and so were the employee background tables and
      `hr.Employee.PaymentMethod` (2026-12-16).
- [ ] **P3** Audit the in-app guides in `ui/src/app/core/constants` for any remaining "mock only" wording, and check the
      printing and Excel guides against the code.
- [ ] **P3** Host-specific deployment steps once hosting is decided (the host-neutral guide is `docs/DEPLOYMENT.md`).
