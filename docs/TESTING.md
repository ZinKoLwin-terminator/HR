# Testing

## Commands

| Command                                   | Purpose                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| `npm run test:ci`                         | All unit tests once (Vitest, jsdom)                                                 |
| `npm test`                                | Unit tests in watch mode                                                            |
| `npm run e2e`                             | Playwright, desktop (1440×900) and mobile (Pixel 7) projects; starts the dev server |
| `npx playwright test e2e/payroll.spec.ts` | One e2e file                                                                        |
| `npx playwright show-report`              | Open the HTML report after a run                                                    |
| `npm run lint` / `npm run build`          | Lint and production build (type errors fail the build)                              |

Run all npm commands from `ui/`. First time only: `npx playwright install chromium`.

E2E tests start their own dev server with `ng serve --configuration e2e` on port **4300**. That
configuration swaps `src/app/mock-data-options.ts` for `mock-data-options.e2e.ts`, so tests always run
on the **sample data without persistence**, whatever the app itself uses (`npm start` loads the same sample data but keeps
changes in the browser). A normal `npm start` on port 4200 is never reused
by the tests. If a server is already running on 4300 it is reused locally.

Locally Playwright uses at most 3 workers: more overload the dev server on Windows (blank pages,
`ERR_ADDRESS_IN_USE`). Tests that depend on today's date must not assume yesterday was a working day;
the attendance dashboard test opens the latest earlier day with somebody scheduled from its 14-day chart.

## What is covered

**Unit tests (Vitest)** — pure logic and the mock-service rules:

- Calculations: payroll, leave balances, attendance derivation, dates, query helpers, validators.
- Data-service behaviour per module (`*-data.spec.ts`): validation, uniqueness, reference protection,
  workflows (leave, payroll processing, recruitment pipeline, interviews, roles/users/permissions).
- Mock-data integrity (references, totals to the cent).
- Component tests for Organization, Employees, Attendance, Leave and Dashboard screens.

**End-to-end tests (Playwright)** — user flows per module (`ui/e2e/*.spec.ts`), including validation
messages, destructive confirmations, workflows (payroll process → approve → paid, pipeline moves,
role/permission editing), unsaved-changes prompts and a mobile check per module.

**Quality sweep** (`ui/e2e/quality.spec.ts`) — visits every sidebar screen on desktop and mobile and
checks: no console/runtime errors, exactly one `h1`, every visible button/link has an accessible
name, every form field is labelled, images have alt text, no horizontal page scroll, page language set.

**Fines, announcements and check-in location** — where their tests live (rules:
[modules/fines.md](modules/fines.md), [modules/announcements.md](modules/announcements.md),
[modules/geofence.md](modules/geofence.md)):

| Layer                                     | Fines                                                                                                         | Announcements                                                      | Check-in location                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| UI unit (Vitest)                          | `core/utilities/fines.spec.ts`, `features/fines/fines-data.spec.ts`, `api-services/payroll/fine-http.spec.ts` | `features/announcements/announcements-data.spec.ts`                | `features/attendance/check-in/check-in.component.spec.ts` (sends a position only where the branch checks it; no web check-in under Enforce) |
| E2E (Playwright, mock)                    | `ui/e2e/fines.spec.ts`: rule, types, generate, add, bulk approve, waive, My Fines, payroll deduction          | None                                                               | None (the mock never reads a position)                                                                                                      |
| E2E (Playwright, real system)             | `ui/e2e-api/fines.flow.spec.ts` (FIN-RS-01 to 06)                                                             | `ui/e2e-api/announcements.flow.spec.ts` (ANN-RS-01 to 05)          | `ui/e2e-api/attendance.flow.spec.ts` (ATT-RS-13 to 15)                                                                                      |
| API domain (xUnit)                        | `Apex.Hrms.Domain.Tests/Payroll/LateFineTests.cs`                                                             |                                                                    | `Apex.Hrms.Domain.Tests/Attendance/GeofenceTests.cs`                                                                                        |
| API application (xUnit)                   | `Apex.Hrms.Application.Tests/Payroll/FineHandlerTests.cs`                                                     | `Apex.Hrms.Application.Tests/Announcements/AnnouncementTests.cs`   | `Apex.Hrms.Application.Tests/Attendance/PunchGeofenceTests.cs`                                                                              |
| API mapping (xUnit)                       |                                                                                                               | `Apex.Hrms.Infrastructure.Tests/AnnouncementSchemaMappingTests.cs` |                                                                                                                                             |
| API integration (xUnit, local SQL Server) | `Apex.Hrms.IntegrationTests/FineTests.cs`                                                                     | `Apex.Hrms.IntegrationTests/AnnouncementTests.cs`                  | `Apex.Hrms.IntegrationTests/PunchLocationTests.cs`                                                                                          |
| Mobile API (xUnit)                        |                                                                                                               |                                                                    | `mobile-api/tests/Apex.Hrms.MobileApi.Tests/MobilePunchLocationTests.cs`                                                                    |

The API test projects are under `api/tests/`; `dotnet test Apex.Hrms.slnx` runs them (the integration tests need a local
SQL Server).

**Excel import/export** — unit tests build real `.xlsx` files with ExcelJS (valid, corrupt, renamed,
macro/link markers, formulas, wrong types, duplicates, limits), read generated templates, exports and
reports back, and check sheet names, headers, types, formats, drop-downs, the frozen header, formula
neutralising and sensitive-column handling (`excel-engine.spec.ts`, `excel-coercion.spec.ts`,
`modules/employee-excel.spec.ts`). A wizard component test walks every step, and Playwright
(`ui/e2e/excel.spec.ts`) uploads and downloads real files in the browser and parses the downloads.

## Writing e2e tests — gotchas learned

- `page.goto` **reloads the app and resets all in-memory data**. Navigate inside the app (sidebar
  links) when a test needs earlier changes to persist.
- Material `mat-select`: the floating label can sit over the centre; the helpers click the arrow end
  (see `openSelect` in the specs), then wait for the listbox to close.
- Destructive confirmations use role `alertdialog`; other dialogs use `dialog`.
- While a dialog is open the page behind it is `aria-hidden`; wait for it to close before asserting.
- Compare money to the cent in unit tests (floating-point sums).
- Google Fonts requests are aborted by `ui/e2e/fixtures.ts`, so icon fonts do not render in screenshots
  (icon names appear as text). This does not affect the app with network access.

## Normal-flow tests (`ui/e2e/normal-flow/`)

One spec per business flow of [BUSINESS-FLOW-LEARNING-GUIDE.md](BUSINESS-FLOW-LEARNING-GUIDE.md)
(`01-organization-employees` … `10-announcements`, the guide's Flow 1–10). Each is one long test that
walks the **happy path only**, in the guide's order and with the guide's people (it signs out and in
as the next person, e.g. Su Myat Noe processes payroll and May Thu Kyaw approves it). Every guide
step is a `test.step`, so the HTML report and the video read as the flow. Negative checks stay in the
module specs. They are for learning a flow by watching it, and they also catch a broken happy path.

The specs in `ui/e2e/normal-flow/` run on the mock data (port 4300, nothing saved), so a flow can go all the way (approve, pay,
close) and every run starts from the same sample data. They have their own config,
`playwright.normal-flow.config.ts`; `npm run e2e` and CI leave the folder out.

```powershell
cd ui
npm run e2e:normal-flow                          # all flows
npm run e2e:normal-flow -- 04-payroll --headed   # one flow, watch it
$env:HRMS_E2E_SLOWMO = '500'                     # slower actions, for watching
$env:HRMS_E2E_REPORT_ROOT = 'D:\HR-test-reports' # report outside the repo
```

Every run gets its own folder `<root>\normal-flow\<date_time>\{report,results}` (root defaults to
`ui/test-reports`, git-ignored); videos and screenshots are always kept.

The same ten flows also exist for the **real system** in `ui/e2e-api/normal-flow/` (project
`normal-flow` of `playwright.api.config.ts`, see the next section). They write to the local database,
so they differ from the mock versions:

- They need `HRMS_E2E_ALLOW_WRITES=1` and a backup, like the flow specs.
- HR's steps use the saved session. Every other person of a flow (payroll approver, manager,
  recruiter, employee) is a throwaway account that the test gives to a current employee without an
  account, with the guide's starter role and a generated password, and deletes at the end. The names
  in the video therefore differ from the guide. Each person's window has its own video in the report.
- Records are marked with `RUN_ID` and removed where the app allows it; changed settings are restored.
- A payroll period is never marked Paid: the flow stops at Approved and returns December 2026 to Draft.

```powershell
cd ui
$env:HRMS_E2E_ALLOW_WRITES = '1'; $env:HRMS_E2E_MODULE = 'normal-flow'
node node_modules/@playwright/test/cli.js test -c playwright.api.config.ts --project=normal-flow
```

## Real-system E2E tests (UI → API → local database)

The tests above run on mock data. A second Playwright suite in `ui/e2e-api/` drives the **real
system**: the UI in API mode, the .NET API and a local SQL Server database. Its config is
`ui/playwright.api.config.ts`. It starts no server, is not part of CI, and refuses any URL other than
`localhost` / `127.0.0.1`.

| Project             | Files                                  | Changes data | Runs when                           |
| ------------------- | -------------------------------------- | ------------ | ----------------------------------- |
| `setup`             | `auth.setup.ts`                        | No           | Before the other projects           |
| `real-system`       | `real-system.spec.ts`                  | No           | Always                              |
| `real-system-write` | `*.flow.spec.ts` (one file per module) | **Yes**      | Only with `HRMS_E2E_ALLOW_WRITES=1` |
| `normal-flow`       | `normal-flow/NN-*.spec.ts`             | **Yes**      | Only with `HRMS_E2E_ALLOW_WRITES=1` |

- `real-system` opens every route of the sidebar (`core/constants/navigation.ts`), the employee
  profile tabs and the empty add-employee form, and fails on any API response ≥ 400 or browser error.
- The flow specs walk business flows end to end (hire, leave approval, payroll run, grievance case …),
  including the rules that must refuse bad input. Each test marks its records with `RUN_ID` and cleans
  up after itself where the app allows it. Known app bugs are marked `test.fail(...)` with an
  `APP BUG` comment; remove the marker once the bug is fixed.

- `mobile-data.flow.spec.ts` is not a test of the web: it makes and finishes HR's data for the employee app's
  emulator tests, and is skipped unless `HRMS_E2E_MOBILE_DATA` is set (see `hr_employee_app/README.md`,
  "End-to-end tests on the emulator").
- `mobile-fines.flow.spec.ts` does the same for the fines of that employee, with `HRMS_E2E_MOBILE_FINES`.
- `mobile-payroll.flow.spec.ts` processes and approves this month's payroll for the payday tests, and returns it to
  Draft, with `HRMS_E2E_MOBILE_PAYROLL`. It never marks a period as paid.

**Before a run**

1. The database is published from `HR DBPJ/` and seeded ([LOCAL-DEV-SETUP.md](LOCAL-DEV-SETUP.md)),
   and the API's `ConnectionStrings:Hrms` points at **that** database. A database with an older schema
   makes every sign-in fail with HTTP 500 (for example `Invalid column name 'ExternalSubject'` in the
   API log) while `/health/ready` still reports Healthy.
2. API on port 5045, UI with `ng serve --configuration api --port 4201`.
3. For `real-system-write`: back up the `HR` database yourself first. The project hook blocks database
   clients for Claude Code.

**Running** (from `ui/`): see [REAL-SYSTEM-TEST-PROMPTS.md](REAL-SYSTEM-TEST-PROMPTS.md) for the
commands and ready-made Claude Code prompts. The first run signs in by hand in the headed browser (or
with `HRMS_E2E_EMAIL` / `HRMS_E2E_PASSWORD`); the session is kept in `ui/playwright/.auth/`
(git-ignored) and reused while the API accepts it. `HRMS_E2E_SLOWMO=300` slows a headed run down to
watch it. Each run keeps its own folder per module, and nothing from earlier runs is deleted:
`<root>/<module>/<run>/report/` (HTML report) and `<root>/<module>/<run>/results/` (screenshots, video,
trace, `error-context.md` per failed test). `<root>` is `HRMS_E2E_REPORT_ROOT` (e.g.
`D:\HR-test-reports`, outside the repository), else `ui/test-reports/api` (git-ignored). `<module>` is
`HRMS_E2E_MODULE`, else taken from the one spec file on the command line (`employees.flow.spec.ts` →
`employees`, `real-system.spec.ts` → `read-only`), `sign-in` for the setup project, `all` otherwise.
`<run>` is the start time plus `HRMS_E2E_RUN_NAME` when set (e.g. `2026-12-17_14-05-09_prompt2-final`).
Delete old run folders by hand.

**Gotchas learned**

- The tests in one flow file run in order: when the first one fails, the rest are reported as "did
  not run". Fix the first failure and run the file again.
- Selectors follow the screens. When a screen is redesigned, update `ui/e2e-api/` together with
  `ui/e2e/`: the mock suite runs in CI, the real-system suite does not, so it falls behind silently.
  The updated mock specs are the best reference for the new markup.
- Slow-motion runs need more time than the 90 s test timeout; long flows call `test.slow()`.
- Overtime: the API and the mock run the same golden cases, `docs/test-data/overtime-golden.json`. Change the rules in
  `docs/modules/overtime-policy.md`, the golden file and both engines together.
- Do not rely on today's date (a period for this month, "3 days ago"): early in a month or near a weekend it breaks.
- Google Fonts are aborted here too, so screenshots show icon names as text.

## Known gaps

Be aware of these before relying on the test suite as proof of quality:

- The real-system suite (`ui/e2e-api/`) is not run in CI; run it by hand before a release.
- Announcements and the check-in location check have no mock Playwright test. The location check cannot be tested in the
  demo build at all (it never reads a position); the real-system flows in `ui/e2e-api/` (see
  [REAL-SYSTEM-TEST-FLOWS.md](REAL-SYSTEM-TEST-FLOWS.md)) and the API and mobile API tests cover it. Its refusal and
  punch branches (ATT-RS-13, ATT-RS-14) run only on a day the signed-in user has not checked in and out yet.

- Excel files are tested up to 5,000 rows only; there is no concurrency or memory testing of large imports.
- No component-level unit tests for Payroll, Recruitment and Settings screens (they have data-service
  unit tests and e2e coverage only).
- The accessibility checks are **automated and partial**; a manual review with a screen reader and
  colour-contrast tooling has not been done.
- Dark mode was spot-checked, not reviewed screen by screen.
- The printable payslip has print styles but has not been checked in a real print preview.
- The quality sweep does not verify that lists contain data.
- Mobile e2e coverage is one layout check per module, not every flow.
- No performance profiling beyond the build bundle budget (initial bundle ≈ 913 kB at time of writing).
