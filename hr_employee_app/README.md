# HR Employee App

An HR mobile application for employees: attendance, leave, payslips, profile,
notifications and their own grievances. Flutter, Clean Architecture,
feature-first.

> **The app currently runs on local fixtures, not a backend.** No API
> contract was supplied, so `docs/api_contracts.md` proposes one and the app
> ships with `USE_MOCK_DATA=true`. Every screen that can show fixture data
> carries a visible **"Sample data"** banner, and `AppConfig` forces mock mode
> off for production builds. See [Mock mode](#mock-mode).

---

## Requirements

| Tool | Version |
|---|---|
| Flutter | 3.50.0 (stable) |
| Dart | 3.14.0 |
| Android | compileSdk per Flutter default, minSdk 23+ |
| iOS | 13.0+ |

Building an APK or an iOS app additionally needs the Android SDK + JDK 17, or
Xcode. Neither is required to run the analyzer or the test suite.

## Getting started

```bash
flutter pub get

# Freezed and json_serializable output is NOT committed - generate it first.
dart run build_runner build --delete-conflicting-outputs

flutter test
flutter run
```

If you change any file containing `part '*.freezed.dart'` or `part '*.g.dart'`,
re-run `build_runner`. While iterating, leave it watching:

```bash
dart run build_runner watch
```

## Running against the local API (one command)

```powershell
.\run-with-api.ps1                  # browser preview, http://127.0.0.1:5080
.\run-with-api.ps1 -Target emulator # Android emulator (reaches the PC as 10.0.2.2)
.\run-with-api.ps1 -Target phone    # real phone on the same Wi-Fi (API bound to 0.0.0.0)
```

The script starts `mobile-api` (Development profile, local SQL Server database
`HR`) when nothing answers on port 5000, then runs `flutter run` with
`USE_MOCK_DATA=false` and the right `API_BASE_URL`. Sign in with an employee
code and password from `customer-data/APEX user accounts.csv` (for example
`APEX-001`). Debug and profile Android builds allow plain `http` to the local
API; the release manifest does not.

## Running against an environment

No endpoint is hardcoded. Configuration comes from `--dart-define`, read once
in `lib/app/config/app_config.dart`.

```bash
# Fixtures, no backend needed (the default)
flutter run

# Local ASP.NET Core API (10.0.2.2 is the Android emulator's host alias)
flutter run \
  --dart-define=APP_ENV=development \
  --dart-define=USE_MOCK_DATA=false \
  --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1

# Staging
flutter run \
  --dart-define=APP_ENV=staging \
  --dart-define=USE_MOCK_DATA=false \
  --dart-define=API_BASE_URL=https://hr-api-staging.example.com/api/v1

# Production release
flutter build apk --release \
  --dart-define=APP_ENV=production \
  --dart-define=API_BASE_URL=https://hr-api.example.com/api/v1
```

| Define | Values | Default |
|---|---|---|
| `APP_ENV` | `development` · `staging` · `production` | `development` |
| `API_BASE_URL` | full API root | per-environment placeholder |
| `USE_MOCK_DATA` | `true` · `false` | `true` (forced to `false` in production) |

`AppConfig.validate()` runs at start-up and throws if a production build has
no `API_BASE_URL`, or if it is not HTTPS. A misconfigured release fails
immediately rather than at the first request.

## Mock mode

`USE_MOCK_DATA=true` swaps every `*RemoteDataSourceImpl` for a
`*MockDataSource` backed by `lib/shared/helpers/mock_fixtures.dart`. The
fixtures are a single shared store, so the screens agree with each other:
checking in on the dashboard changes the attendance screen, and applying for
leave changes the balance. Grievances are the one exception: they share no
records with other screens, so their fixtures live in the feature
(`lib/features/grievance/data/datasources/grievance_mock_store.dart`).

Mock sign-in accepts **`EMP-00421` / `Password1`**; anything else returns the
same validation error the API would, so the failure path is exercised too.

Three things keep this honest:

* every screen that can show fixtures renders `MockDataBanner`;
* `AppConfig` forces `useMockData` to `false` when `APP_ENV=production`;
* mock failures mirror real ones - a second check-in returns `409`, an
  overlapping leave request returns `422`.

To remove mock mode entirely once the API is live: delete
`lib/shared/helpers/mock_*.dart`, the `*MockDataSource` classes, and the
branch in each feature's `*RemoteDataSourceProvider`.

## Screens

`screenshots/` holds a PNG of all 21 screens, with an index in
`screenshots/README.md`. They are rendered from the running app rather than
mocked up:

```bash
flutter test test/screenshots --update-goldens --run-skipped
```

The harness drives the real `HrEmployeeApp` and the real router through every
route, substituting only what a headless renderer cannot provide — platform
storage, device info and the GPS. The "Sample data" banner in every shot is
part of the UI in mock mode, not an overlay added to the images.

## Device mockup (browser preview)

`web/mockup.html` shows the running app inside phone frames — one iPhone 15
by default, more on request. It is a plain page served next to the app, so it
does not depend on the Chrome DevTools device toolbar — which emulates one
device per tab and changes between Chrome releases.

```bash
flutter run -d chrome --web-port 5000
# then open http://localhost:5000/mockup.html in a second tab
```

In VS Code the task **flutter: employee app in phone mockup** (*Terminal → Run
Task…*, defined in the repository's `.vscode/tasks.json`) does both: it starts
`flutter run` and opens the mockup in your default browser once the dev server
answers.

**Keep the app tab that `flutter run` opened.** A debug build starts `main()`
only after the debugger has connected, and only a top-level tab can connect
it; a frame cannot. Without that tab the frames stay on the blue loading
screen. For the same reason, do not point `--web-launch-url` at the mockup:
the first load works, but frames reloaded later never start.

The page puts the frames on the left and a side panel on the right with the
controls (add a preset or a custom size, zoom, safe area, *Reload all*), the
dev server and frame status, the steps for seeing a code change, the keys, and
an activity log. Each frame is an `<iframe>` pointing at the app, so what you
see is the real build and the page never needs rebuilding when the app
changes. The layout is remembered per browser.

After a hot restart (`R` in the terminal), press **R** on the page — or
*Reload all* — to pull the new build into the frames; hot reload (`r`) reaches
only the app tab. Note that every frame shares one origin, so they also share
stored session state: signing in on one and reloading another signs that one
in too.

### What the browser build is for

It is a layout and interaction preview, not a shipping target. The three
things a browser genuinely cannot do are isolated behind conditional imports
(`lib/core/platform/`, `payslip_document_store_web.dart`) so the device code
is untouched:

| Behaviour | Device | Browser |
|---|---|---|
| `Platform.operatingSystem` | `android` / `ios` | `web` |
| Payslip PDF download + open | App-private storage, handed to a viewer | Declines with a message — an unencrypted payslip must not land in a shared computer's Downloads folder |

## Architecture

Clean Architecture, three layers per feature, dependencies pointing inwards.

```
presentation  ──▶  domain  ◀──  data
   widgets          entities      models
   controllers      use cases     data sources
   providers        repository    repository impls
                    contracts
```

`domain` depends on nothing but Dart. It defines the repository *interfaces*;
`data` implements them. That inversion is what lets a use case be unit-tested
with a fake and the data layer be swapped for fixtures without the domain
noticing.

### Data flow

```
Widget
  └─ watches a Riverpod controller          (AsyncNotifier / Notifier)
       └─ calls a use case                   (business rules)
            └─ calls a repository contract   (domain interface)
                 └─ repository impl          (data layer)
                      ├─ remote data source  → ApiClient → Dio
                      └─ local data source   → secure storage / prefs
```

Errors travel the opposite way, converting exactly twice:

```
DioException ──▶ AppException ──▶ Failure ──▶ UI state
             (data source)   (repository)  (controller)
```

`ErrorMapper` owns both hops. Exceptions never cross the repository boundary:
every repository method returns `Result<T>`, so a caller cannot forget that it
might fail. Controllers turn a `Failure` into `AsyncValue.error` by throwing it
(`Result.valueOrThrow`), which is the one place that conversion happens.

### Rules this codebase keeps

* a widget never calls an API, a repository or a data source;
* `domain/` imports no Flutter package;
* `core/` never imports `features/`;
* every endpoint lives in `ApiEndpoints`, never inline;
* every colour, radius and gap comes from the theme, never a literal.

### Notable decisions

| Decision | Why |
|---|---|
| `Result<T>` rather than exceptions | Failure is visible in the signature; callers cannot silently ignore it |
| A hand-rolled `Result` rather than a functional-programming package | One obvious way to express "succeeded or failed", no extra dependency |
| `SubmissionState` for forms rather than `AsyncValue` | A form has four states; *idle* is not "loaded with no data" |
| Login has its own controller, separate from the session | A failed sign-in must not flip the provider the router watches |
| `PaginatedListNotifier` base class | Four screens page identically; one concurrency guard, not four |
| Mock data sources behind a config flag | The UI could be built before the API existed, without faking success |
| Geofencing left to the server | A client-side check is bypassable, and reporting "verified" locally would be a lie |
| Salary amounts masked by default | Payslips get read in public |
| `material_ui` package | Flutter 3.50 moved Material out of the framework; `package:flutter/material.dart` is deprecated |

## Project layout

```
lib/
  main.dart                  entry point; resolves async deps, injects overrides
  app/                       app widget, router, theme, build config
  core/                      infrastructure shared by every feature
    network/                 Dio client, interceptors, endpoints
    errors/                  Failure, Result, ErrorMapper, RepositoryGuard
    storage/                 secure storage, preferences, token storage
    services/                location, file picker, push, device info
    widgets/                 the reusable component library
    providers/               DI roots and PaginatedListNotifier
  features/
    auth/ dashboard/ attendance/ leave/ payslip/ profile/ notifications/
    grievance/
      data/                  models, data sources, repository impls
      domain/                entities, repository contracts, use cases
      presentation/          providers, controllers, screens, widgets
  shared/                    cross-feature models, helpers, the tab shell

docs/api_contracts.md        the proposed API contract
test/                        unit, provider and widget tests
```

## Features

| Module | What it does |
|---|---|
| **Auth** | Sign in with employee ID or email, auto-login, forgot/reset/change password, silent token refresh, session-expiry handling |
| **Dashboard** | Profile headline, today's attendance with check-in/out, leave balances, quick actions, recent notifications - one aggregate request |
| **Attendance** | Check in/out with optional or mandatory location, monthly summary, paginated history, per-day detail |
| **Leave** | Balances, apply with attachments and upload progress, paginated requests with status filter, detail, withdraw |
| **Payslip** | Monthly list, full earnings/deductions breakdown, PDF download to app-private storage, masked amounts |
| **Fines** | The employee's own fines (read only), their totals, and a way to ask for a correction of a late day. Opened from Profile → My fines |
| **Profile** | Full employee record and the photo HR uploaded on the web (read only), self-editable contact and emergency contact, change password |
| **Notifications** | Inbox with unread filter, mark one/all read, deep links into leave, attendance and payslips |
| **Grievances** | The employee's own grievances only (HR's case screens stay on the web): list with status filter and unread dot, new/edit draft with category rules and an honest anonymity explanation, submit with a declaration, detail with status history (HR's reasons included), message thread and "Respond" when HR asks a question, delete a draft. Opened from Profile → My grievances. Written against the real API, see `docs/api_contracts.md` §10 |

## Security

* tokens live in `flutter_secure_storage` (Android Keystore / iOS Keychain),
  never in `SharedPreferences`;
* `AppLogger` redacts tokens, passwords, salary figures, national IDs and
  coordinates; `AuthTokens.toString()` and the payslip models withhold their
  own values so they cannot leak through interpolation;
* refresh is **single-flight** - ten simultaneous 401s produce one refresh -
  and a request is replayed at most once;
* a refresh that fails because the network is down does *not* sign the user
  out; only an explicit server rejection does;
* production builds must use HTTPS, enforced at start-up;
* sign-out clears tokens, the cached identity, downloaded payslip PDFs and the
  push token - a shared device keeps nothing;
* signing in drops everything the last person loaded from memory (`session_data.dart`); a
  new provider without `autoDispose` has to be listed there, and a test checks it
* payslip PDFs go to the app-private support directory, never to Documents or
  external storage;
* only foreground location is requested; `ACCESS_BACKGROUND_LOCATION` is
  deliberately absent.

## Testing

```bash
flutter test                      # everything
flutter test test/core            # one directory
flutter test --coverage
```

123 tests covering validators, the error-mapping contract, use cases
(including every branch of the attendance location policy), the auth
repository's token and session handling, the login controller's provider
wiring, the router's access-control policy, and the login screen as a widget.

`mocktail` is used rather than `mockito`, so tests need no code generation.

`test/app_router_test.dart` doubles as a compile check: the router imports
every screen, so a type error anywhere in the presentation layer fails there.
This matters because `analysis_options.yaml` excludes generated
`.freezed.dart` files from analysis, so `flutter analyze` alone would not
catch a problem inside one.

### End-to-end tests on the emulator

`integration_test/read_only_test.dart` runs the real app on an Android
emulator against the mobile API on the same PC, and compares each screen with
the server's own answer. It only opens and reads: a guard refuses every request
that could write, and any other server is refused.

One thing is still recorded. The server notes the first time an employee opens
a payslip (`pay.PayslipView`), and MOB-RO-06 opens the latest one, so payroll
sees it as viewed. Leave that test out where this matters.

```bash
flutter test integration_test/read_only_test.dart -d emulator-5554 --no-uninstall \
  --dart-define=APP_ENV=development --dart-define=USE_MOCK_DATA=false \
  --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1
```

- Start the mobile API on port 5000 and the emulator first.
- A session already saved on the emulator is used. Without one the test waits
  on the login screen for eight minutes while you sign in by hand. Never put a
  password in the command or the code.
- `--no-uninstall` keeps the session for the next run. The test build replaces
  the installed app; run `flutter run` afterwards to put the normal one back.
- "Connection closed before full header was received" while loading: Flutter read
  the address of an earlier run from the device log. Clear it with
  `adb logcat -c` and run again.
- `E2E: <path> rows=0` in the output means that screen had no data, so only its
  empty message was checked.
- One test: add `--name MOB-RO-06`.
- CI does not run these: they need the emulator, the API and its database.

`integration_test/normal_flow_test.dart` **writes**: it does an employee's
everyday work in the app and changes the local `HR` database. Back the database
up first, then add `--dart-define=HRMS_E2E_ALLOW_WRITES=1` to the command above;
without it every test fails before it sends anything.

| Test | What it does | What stays |
|---|---|---|
| MOB-NF-01 | Check in, second check-in refused, check out | Today's punches. Skipped on a day off |
| MOB-NF-02 | Leave request, overlap refused, withdraw | A cancelled request |
| MOB-NF-03, 04 | Attendance correction, overtime; the same day again refused | A pending `TST-` request each, unless the role may delete |
| MOB-NF-05 | Opens an unread notification | The notification is read |
| MOB-NF-06 | Changes the contact details and puts them back | Nothing |
| MOB-NF-07 | Grievance draft: save, edit, delete | Nothing |
| MOB-NF-08 | Submits a grievance and sends a message | The submitted `TST-` case |

`integration_test/team_flow_test.dart` (MOB-TM-01 to 06, also **writes**, same
define) covers a manager's decisions. Run the whole file and stay at the
emulator: an employee asks and signs out, then you sign in as that employee's
manager, and at the end as the employee again, each within fifteen minutes. The
manager approves one leave request and rejects another, a correction and
overtime. It decides only requests whose reason starts with `TST-`, and never
approves a correction or overtime, which would change attendance and pay. The
approved leave is cancelled at the end; the rejected requests stay.

`integration_test/sign_in_test.dart` (MOB-SI-01 to 06, same define) covers the
session: a restart without a sign-in, renewing an expired token, a dead session,
signing out, and a wrong sign-in (only on a code that does not exist, so no
account is locked). It signs the emulator out, so stay to sign in by hand once
at the end, within fifteen minutes. It changes sessions and nothing else.

`integration_test/announcement_kpi_test.dart` (MOB-AN-01, 02 and MOB-KP-01 to 03,
also **writes**, same define) reads and confirms announcements, enters KPI
results with evidence, submits them and shows the final result. HR's side is
made first, from `ui/`, with the web API and UI running
([docs/TESTING.md](../docs/TESTING.md)); sign in as HR in the browser it opens:

```powershell
$env:HRMS_E2E_ALLOW_WRITES = '1'
$env:HRMS_E2E_MOBILE_EMPLOYEE = 'EMP005'   # the employee signed in on the emulator
$env:HRMS_E2E_MOBILE_DATA = 'prepare'
npx playwright test -c playwright.api.config.ts --project=real-system-write mobile-data --headed
```

1. `prepare`, then the app test: MOB-KP-03 is skipped, nothing is final yet.
2. `$env:HRMS_E2E_MOBILE_DATA = 'finish'` and the same command: HR withdraws the
   announcements, approves the scorecard and closes its period.
3. The app test with `--name MOB-KP-03`: the final result and the feedback.

`prepare` also finishes an earlier run first, so from the second time on all
five tests have their data in one run. End with `finish`.

The employee needs a manager and a role with `kpi:Create`. Everything is named
`TST-MOB`; the withdrawn announcements and the closed period with its scorecard
stay. Opening an attachment in another app is not covered.

`integration_test/real_world_test.dart` (MOB-RW-01 to 07, also **writes**, same
define) follows three stories past the manager's yes. Run the whole file: an
employee asks, that employee's manager approves, and the employee reads the
outcome, so stay to sign in by hand as the manager and then as the employee.

| Story | What is followed | What stays |
|---|---|---|
| `leave` | Day asked for, approved, in the balance, the schedule and the team's leave; then given back | A cancelled request |
| `forgot` | Missing check-out asked for, approved, in the employee's day and the team's attendance | **The corrected attendance record** |
| `overtime` | An evening asked for and approved, 20:00 to 21:00 | **One approved hour of overtime** |

The last two cannot be undone in the app and count in the next payroll run, so
restore the backup if that matters. When no check-out is missing this month, a
complete day's check-out moves by one minute instead; the log says so. How
payroll pays the overtime is in `payday_test.dart`, below.

`integration_test/more_modules_test.dart` (MOB-MM-01 to 07, also **writes**,
same define) covers what the suites above leave out, for the employee signed in
on the emulator. Nobody has to stay for it.

| Test | What it does | What stays |
|---|---|---|
| MOB-MM-01 | Downloads the payslip PDF and hands it to a stand-in for the PDF app | The payslip counts as viewed |
| MOB-MM-02 | Half a day of leave with a file, then withdrawn | A cancelled `TST-` request |
| MOB-MM-03 | Marks every notification read | They are read. Skipped when none is unread |
| MOB-MM-04 | Dark mode and Burmese, and back | Nothing |
| MOB-MM-05 | The app lock, with a stand-in for the fingerprint question; takes a minute away from the app | Nothing |
| MOB-MM-06 | The rules of a new password; nothing is sent | Nothing |
| MOB-MM-07 | Forgot password, for an address nobody has | Nothing |

`integration_test/kpi_review_test.dart` (MOB-KR-01 to 05, also **writes**, same
define) is the manager's side of a scorecard: submitted, returned with a reason,
submitted again, approved with a rating, and read by the employee. Run
`prepare` first, as for the KPI tests above, then the whole file with the
employee signed in. Sign in by hand once, as that employee's manager, within
thirty minutes; the test then changes between the two sessions by itself. The
finished scorecard stays; end with `finish`, which closes its period.
MOB-KR-05 also runs alone (`--name MOB-KR-05`) and reads what an earlier run
finished.

`integration_test/kpi_reject_test.dart` (MOB-KJ-01 to 03, also **writes**) is the
other ending: the manager rejects the scorecard with a reason, and it is final
for both of them, on the screen and on the server. It runs the same way, but
needs a scorecard of its own: run `prepare` again before it. MOB-KJ-03 also runs
alone and reads what an earlier run rejected.

`integration_test/fines_test.dart` (MOB-FN-01 to 03) reads the employee's own
fines: this month, last month, chosen dates and all months, with what they add up
to; a rejected fine and one of somebody else never show. The app changes nothing
and nobody signs in by hand. HR's side is made first, from `ui/` with the
variables of the KPI tests above, but with
`$env:HRMS_E2E_MOBILE_FINES = 'prepare'` and `mobile-fines` as the file. End with
`'finish'`, which deletes the fines and their type again, and **before anybody
processes payroll**: that would deduct the approved ones. "In payroll" is in
`payday_test.dart`; "Deducted" needs a paid period, which is final, and is
covered by widget tests only.

`integration_test/payday_test.dart` (MOB-PD-01 to 05, also **writes**, same
define) follows overtime to the payslip. HR's payroll comes in between, so it is
three runs, with this month's payroll period in Draft and the months before it
paid:

1. The app test with `--name "MOB-PD-0[12]"`: the employee asks for an hour of
   overtime and the manager approves it. Stay to sign in by hand as the manager.
2. From `ui/`, with the variables of the KPI tests above but
   `$env:HRMS_E2E_MOBILE_PAYROLL = 'prepare'` and `mobile-payroll` as the file: HR
   gives a fine of 5,000 and processes the period, and a second person approves it.
   **Every employee of the local database then sees that payslip.**
3. The app test with `--name "MOB-PD-0[345]"`: the payslip adds up and its PDF
   opens (in a stand-in), the approved overtime is paid at the default policy's
   rate and a waiting request is not, and the fine is "In payroll".

End with `'finish'`: the period is a draft again and the fine is deleted. The
period is never marked as paid. **The approved hour of overtime stays** and counts
in the next payroll run, so restore the backup if that matters.

`integration_test/leaver_test.dart` (MOB-LV-01) has the app open while HR records
that the employee resigned: the open page stays until the next request, which
ends on the login screen, and the right password no longer signs in. Start it
from Git Bash, with the emulator running and port 5000 free:

```bash
tool/run-leaver-test.sh
```

It needs no backup and no sign-in by hand. The script makes a fictional employee
in `HR_IntegrationTests`, runs the mobile API on that database, installs the app
under a package name of its own and removes all of it at the end; the `HR`
database and the app on the emulator stay as they are. It needs LocalDB and the
Debug build of `HR DBPJ`, like the API integration tests, and shares their
database: never run them at the same time.

`integration_test/sandwich_leave_test.dart` (MOB-SW-01) follows leave around a
weekend: the employee asks for a Friday and then for the Monday after it and is
warned that both may become unpaid, the manager sees it before approving, the
request then shows the unpaid day, and after HR keeps it paid the reason. Each of
these parts is read in English and in Burmese. It runs
the same way, under the same conditions and without touching `HR`:

```bash
tool/run-sandwich-test.sh
```

`integration_test/leave_cutoff_test.dart` (MOB-CO-01) follows the apply cutoff of a
leave type on the real clock: with "7 days before the shift starts" the next
working day is refused and the message names the deadline, HR changes the cutoff to
"until the shift starts" while the form is open and the same form is accepted, and
a working day whose shift has already started is refused. The form names the
deadline before anything is sent, and a refused request leaves nothing behind. Same conditions again:

```bash
tool/run-cutoff-test.sh
```

If your own mobile API holds port 5000, leave it running and give the script
another port: `HRMS_E2E_PORT=5010 tool/run-cutoff-test.sh`.

The three scripts also run on a phone with USB debugging: give its serial from
`adb devices`, as in `tool/run-cutoff-test.sh <serial>`, and leave it unlocked. The
phone reaches the API through the cable, its screen stays on until the end, and its
own app is not touched. `HRMS_E2E_32BIT=1` installs a 32-bit app instead, when the
64-bit engine (190 MB) is not on this PC yet. The pictures show the whole screen, notifications included.
`HRMS_E2E_VIDEO=1` films the app as well (`video-1.mp4` ... beside the pictures).

## Code quality

```bash
dart format lib test
flutter analyze
dart fix --apply
```

`flutter analyze` is currently clean: **0 errors, 0 warnings, 0 infos**.

## Connecting the real API

1. Agree `docs/api_contracts.md` with the backend team and answer the open
   questions in §9.
2. Adjust the models under `features/*/data/models/` to match the agreed
   shapes, then re-run `build_runner`.
3. Run with `--dart-define=USE_MOCK_DATA=false` and a real `API_BASE_URL`.
4. Delete the mock data sources and `lib/shared/helpers/mock_*.dart`.

## Wiring up push notifications

The architecture is ready; no provider is chosen (contract question 6).
`PushNotificationService` is the interface and `NoopPushNotificationService`
is what ships. To enable push:

1. add the provider package, e.g. `firebase_messaging`;
2. implement `PushNotificationService` against it;
3. swap the implementation in `pushNotificationServiceProvider` - the only
   line that changes;
4. `AuthController.registerForPushNotifications()` is already called after
   sign-in and already clears the token on sign-out.

## Known gaps

* **No backend.** The contract is a proposal; mock mode is on by default.
* **Leave attachments cannot be downloaded** from the detail screen. The
  contract exposes `downloadUrl` but the endpoint is unconfirmed, and an
  action that might fail is worse than one that is plainly absent.
* **The Myanmar translation is partial.** Menus, requests, schedule, team and
  check-in problems are translated (`lib/core/l10n/strings_my.dart`); other
  screens, dates and server messages stay in English.
* **Leave files are names only**: the API has no storage for them yet.
* **No push.** No provider is chosen (contract question 6).
* **Offline is read-only**: the dashboard, attendance, leave balances, schedule
  and holidays last seen. A check-in always needs the server.
* **Launcher icons and the logo are placeholders.** `AppLogo` draws the mark
  in code; point it at an asset when branding is supplied.
* **Android/iOS builds are unverified.** The toolchains are not installed on
  the machine this was developed on; the analyzer and the full test suite
  both pass.
