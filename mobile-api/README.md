# Apex HRMS Mobile API

The API of the employee mobile app (`hr_employee_app`). A host of its own, next to the web API in `api/`, sharing its
database and its HRMS Domain, Application and Infrastructure layers. The contract is
`hr_employee_app/docs/api_contracts.md` (§1 to §8 and §10).

## Structure (Clean Architecture)

Dependencies point inwards only; `tests/Apex.Hrms.Mobile.UnitTests/Architecture` enforces it.

| Project | Layer | Holds |
| --- | --- | --- |
| `src/Apex.Hrms.Mobile.Domain` | Domain | `MobileSession`: refresh windows, rotation, reuse detection, security stamp. Plain C#. |
| `src/Apex.Hrms.Mobile.Application` | Application | Auth use cases (`Auth/`: login, refresh, logout, me, change password, `MobileAccessValidator`) and self-service use cases (`SelfService/`: dashboard, attendance, leave, payslips, profile, notifications) returning `Result<T>` / `AppError`, and the ports they need (`IMobileSessionStore`, `IMobileEmployeeDirectory`, `IIdentityGateway`, `ITokenIssuer`, `IPayslipDocumentRenderer`). The self-service use cases call the shared HRMS use cases (punch, leave create/submit/cancel, balances, my payslips, notifications) and read through the shared `IReadModel`, always for the caller's own employee. |
| `src/Apex.Hrms.Mobile.Infrastructure` | Infrastructure | `MobileDbContext` (only the columns used), `EfMobileSessionStore`, `EfMobileEmployeeDirectory`, `IdentityGateway` (ASP.NET Core Identity), `JwtTokenIssuer`, `MobileTokenSettings`, `SimplePdfPayslipRenderer`; registers the shared HRMS infrastructure (`AddInfrastructure`). |
| `src/Apex.Hrms.MobileApi` | Presentation / host | `/api/v1/*` endpoints, the `{ success, message, data, errors, traceId }` envelope, bearer authentication, the per-endpoint grant check (`RequireMobilePermission`), rate limit, health probes. |
| `../api/src/*` | Shared | `Result`, `AppError`, `IAccountDirectory`, `SecurityPolicy`, Identity, and every HRMS use case and adapter (`AddApplication`, `AddInfrastructure`, the file stores and grievance pseudonyms). |

## Endpoints

### Auth (§2)

| Method and path | Auth | Answer |
| --- | --- | --- |
| `POST /api/v1/auth/login` `{ userName, password, deviceId, deviceName }` | anonymous, rate limited | tokens + user. `userName` is the employee code or the work email. |
| `POST /api/v1/auth/refresh` `{ refreshToken, deviceId }` | anonymous, rate limited | new tokens (the refresh token is rotated) |
| `POST /api/v1/auth/logout` | bearer | 204; the device's session ends at once |
| `GET /api/v1/auth/me` | bearer | user, role and permissions |
| `POST /api/v1/auth/change-password` `{ currentPassword, newPassword }` | bearer, rate limited | 204; every other device and web session ends |
| `GET /health/live`, `GET /health/ready` | anonymous | `Healthy` / `Unhealthy` |

### Employee self-service (§3 to §8)

Every endpoint here needs a valid access token and acts for **the caller's own employee only** (a manager's direct reports
are under [Team](#team-13)): no request carries an employee id. The host never fills the shared `CallerPermissions`, so the shared row scopes (`SelfService`) also put every caller in the
"own records" tier, whatever the role may see on the web. Writes need the grant the web API asks for, read live from the role.

| Method and path | Grant | Answer |
| --- | --- | --- |
| `GET /api/v1/dashboard/summary` | | profile headline, today's attendance, this year's balances, the 5 newest notifications, unread count |
| `GET /api/v1/attendance/today` | | today's record (or yesterday's open night shift), or `data: null` |
| `GET /api/v1/attendance/location-policy` | attendance:Create | `{ policy: disabled\|optional\|required, maxAccuracyMeters, sites: [{ name, radiusMeters }] }` of the caller's branch |
| `POST /api/v1/attendance/check-in`, `/check-out` | attendance:Create | the record, by the HRMS punch rules (server time, once a day, 409 on a repeat, none on approved leave; `location` checked where the branch asks for it, 400 with the reason when refused) |
| `GET /api/v1/attendance/history?pageNumber&pageSize&fromDate&toDate` | | a page of records, newest first |
| `GET /api/v1/attendance/summary?year&month` | | the month in figures |
| `GET /api/v1/attendance/{id}` | | one record |
| `GET /api/v1/leave/types` | | active types (a gender-limited type only for that gender) |
| `GET /api/v1/leave/balances?year` | | the HRMS balances |
| `POST /api/v1/leave/requests` (multipart or JSON) | leave:Create | 201 with the request, created **and submitted** in one step; a refused submit removes the draft again |
| `GET /api/v1/leave/requests?pageNumber&pageSize&status` | | a page of requests (drafts left out) |
| `GET /api/v1/leave/requests/{id}` | | one request, with the unpaid days of the sandwich rule |
| `GET /api/v1/leave/unpaid-days?leaveTypeId&startDate&endDate&dayPortion` | | the days that may become unpaid because of a request that is not sent yet |
| `GET /api/v1/leave/apply-deadline?leaveTypeId&startDate&endDate&dayPortion` | | until when a request that is not sent yet may be sent (apply cutoff of the leave type) |
| `POST /api/v1/leave/requests/{id}/cancel` | leave:Create | the request, by the HRMS cancel rule |
| `GET /api/v1/payslips?pageNumber&pageSize&year` | | a page of payslips of Approved or Paid runs |
| `GET /api/v1/payslips/{id}` | | one payslip with its lines (basic salary as the first earning) |
| `GET /api/v1/payslips/{id}/pdf` | | `application/pdf`, rendered on request and never stored |
| `GET /api/v1/fines?pageNumber&pageSize` | | a page of the caller's fines, newest first, by the rules of the web's My Fines (no rejected ones) |
| `GET /api/v1/fines/totals` | | `{ pending, toDeduct, deducted, currencyCode }` |
| `GET /api/v1/announcements?pageNumber&pageSize&onlyUnread` | | a page of the announcements for the caller, pinned first, then newest (`body` empty) |
| `GET /api/v1/announcements/unread-count` | | `{ count }` |
| `GET /api/v1/announcements/{id}` | | one announcement with its text and files |
| `POST /api/v1/announcements/{id}/read`, `/acknowledge` | | 204; records the first read, or the confirmation it asks for |
| `GET /api/v1/announcements/files/{fileId}` | | the file (PDF, PNG or JPEG) |
| `GET /api/v1/employees/me` | | the caller's employee record |
| `PUT /api/v1/employees/me/contact` | | the record; changes mobile number and address |
| `PUT /api/v1/employees/me/emergency-contact` | | the record; changes name, relationship and phone |
| `GET /api/v1/employees/me/photo/{key}` | | the caller's own photo (see [Profile photo](#profile-photo)) |
| `POST /api/v1/employees/me/photo` | | always 422: the photo is managed by HR |
| `GET /api/v1/notifications?pageNumber&pageSize&onlyUnread` | | a page of the caller's notifications and the broadcasts |
| `GET /api/v1/notifications/unread-count` | | `{ count }` |
| `POST /api/v1/notifications/{id}/read`, `POST /api/v1/notifications/read-all` | | 204 |

### Profile photo

HR uploads the photo on the web; the HRMS stores it in `Employee:PhotoFolder` and keeps the web API's address
`/api/employees/{id}/photo/{key}` in `hr.Employee.PhotoUrl`, which the app cannot load (it is cookie protected). So
`profilePhotoUrl` in the login/refresh and `GET /auth/me` user, `GET /employees/me` and the dashboard headline is mapped in one
place (`MobilePhotoUrl`):

- the caller's own managed address → `/api/v1/employees/me/photo/{key}` (an absolute path; the app adds the host and its bearer token);
- an absolute `https://` or `http://` address that HR set before uploads existed → unchanged (trimmed);
- anything else (blank, another employee's managed address, a bare relative path) → `null`.

These DTOs only ever describe the caller; no team view carries a photo.

`GET /api/v1/employees/me/photo/{key}` serves only the caller's own current photo, through the shared photo use case
(`IEmployeePhotoHandler.OpenAsync`) for the signed-in employee. The key must be exactly 32 lower-case hex characters (any other
form is no route: 404). 404 (envelope, `Cache-Control: no-store`) when the key is not the caller's current photo, or the stored
file is missing, larger than 1 MB or not a PNG/JPEG picture (logged as a warning with the employee id only). 200: the bytes
inline (no `Content-Disposition`), `Content-Type: image/png` or `image/jpeg` from the bytes, `X-Content-Type-Options: nosniff`
and `Cache-Control: private, max-age=1800` (the key is new on every upload; only this 200 is cacheable, by the endpoint
metadata `MobilePrivateCache`). No rate limit, like the other downloads.

### Requests, roster and documents (§12)

| Method and path | Grant | Answer |
| --- | --- | --- |
| `GET`, `POST /api/v1/attendance-adjustments` | POST attendance:Create | the caller's attendance corrections |
| `GET`, `POST /api/v1/overtime` | POST attendance:Create | the caller's overtime requests |
| `DELETE /api/v1/attendance-adjustments/{id}`, `/api/v1/overtime/{id}` | attendance:Delete | 204, while pending |
| `GET /api/v1/holidays?year`, `GET /api/v1/schedule?weekStart` | | the year's holidays; the week's roster |
| `GET /api/v1/employees/me/documents` | | what HR registered (no file is stored) |

### Team (§13)

The one part that reaches other people's records. `MobileTeam` gives the shared scopes `{module}:Approve` and the caller's
direct reports, and nothing else of the role: HR's wider reach stays on the web, and nobody decides their own request.

| Method and path | Grant | Answer |
| --- | --- | --- |
| `GET /api/v1/team/summary` | | what the caller may do and how much waits |
| `GET /api/v1/team/requests/{kind}`, `POST .../{id}/approve\|reject` | leave:Approve or attendance:Approve | requests waiting; 204 |
| `GET /api/v1/team/requests/leave/{id}/unpaid-days` | leave:Approve | the days that become unpaid when the request is approved now |
| `GET /api/v1/team/attendance?date` | attendance:Approve | who came in |
| `GET /api/v1/team/leave?from&to` | leave:Approve | submitted, approved, rejected and cancelled leave, at most 62 days |
| `GET /api/v1/team/reviews[/{id}]`, `POST .../{id}/{step}`, `GET .../attachments/{id}` | kpi:Approve | the manager stage of a KPI review |

### Grievances (§10)

`/api/v1/grievances/options`, `/my` (GET, POST), `/my/{id}` (GET, PUT, DELETE), `/my/{id}/submit`, `/my/{id}/messages` and
`/my/{id}/seen` run the web API's self-service grievance use cases (`IMyGrievanceService`) with the same bodies and answers,
inside the envelope. Reads need grievance:View, writes grievance:Create. Attachments are not on mobile yet.

### What the HRMS does not keep

The contract asks for a few things the database has no column for. They are accepted and dropped, never faked: the punch
remark (its location is kept for HR staff only, see `api/README.md`) and `Idempotency-Key` (a retried check-in answers 409 "Already checked in at ..."); `contactDuringLeave`;
leave attachment files (only their names are kept, in `DocumentName`, as on the web); which half of a half day (read back as
`HalfDay`); the emergency contact's alternate number and address; the blood group; the time a notification was read. The app
edits the address as one text and the HRMS keeps it in parts: a changed text becomes line 1, and the city and country stay.

Sessions are rows of the existing `auth.UserToken` table (`LoginProvider = 'hrms-mobile'`, `Name` = device id). Only
SHA-256 hashes of refresh tokens are stored. No schema change was needed.

### Performance

`/api/v1/performance/...` (`MobilePerformanceEndpoints`): the caller's own KPI scorecards, through the shared KPI use cases
(results, evidence, submit); see `hr_employee_app/docs/api_contracts.md` §11. The evidence upload reader is the web API's own
source file, linked into this host. `Kpi:EvidenceUploadsPerMinute` (10) limits uploads per account; the counters are per host,
so the web API's do not count here.

## Run

```bash
cd mobile-api
dotnet build Apex.Hrms.MobileApi.slnx    # zero warnings required
dotnet test Apex.Hrms.MobileApi.slnx --filter "Category!=Integration"   # no database needed
dotnet run --project src/Apex.Hrms.MobileApi   # http://localhost:5000, Development
```

Point the app at it with `--dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1 --dart-define=USE_MOCK_DATA=false`
(Android emulator). The employee signs in with an account linked to their employee record (`sec.AppUser.EmployeeId`).

### Integration tests

`tests/Apex.Hrms.MobileApi.IntegrationTests` calls the real host over HTTP against the throwaway LocalDB database
`HR_IntegrationTests` (never `HR`: the host refuses to start on any other database). The fixture, the seeding helpers and the cleanup
are the web API's own files, linked. Each test makes its own `TST-` rows and deletes them; the fixture fails the run when one is left.

```bash
dotnet build "../HR DBPJ/HR DBPJ.sqlproj"     # first: the fixture deploys this dacpac to HR_IntegrationTests
dotnet test tests/Apex.Hrms.MobileApi.IntegrationTests -c Release
```

They are skipped where there is no LocalDB or no dacpac (Linux, CI). Do not run them together with
`api/tests/Apex.Hrms.IntegrationTests`: both use the same database. `-c Release` keeps them clear of a running Debug host.

## Configuration

| Key | Notes |
| --- | --- |
| `ConnectionStrings:Hrms` | The same database as the web API. |
| `MobileAuth:SigningKey` | **Required.** At least 32 random bytes in Base64. Development has a labelled development-only key; anywhere else set it with user-secrets or `MobileAuth__SigningKey`. The host does not start without it. |
| `MobileAuth:AccessTokenMinutes` / `RefreshTokenDays` / `SessionMaxDays` | 15 / 30 / 90 by default. |
| `MobileAuth:RateLimit:PermitsPerMinute` | Per client IP for login, refresh and change-password; 20 by default. |
| `Business:TimeZone`, `Business:WeekendDays` | As in the web API (punch times, today, working days); the two hosts must agree. |
| `Grievance:PseudonymKey` | **Required.** The web API's key, the very same one, or anonymous grievances lose their submitter. Development has the labelled development value, accepted only with a local database; anywhere else set it with user-secrets or `Grievance__PseudonymKey`. |
| `Grievance:FileFolder`, `Kpi:EvidenceFolder`, `Announcement:FileFolder`, `Employee:PhotoFolder` | The web API's folders. The mobile API reads the employee photo folder to serve the caller's own photo (`GET /api/v1/employees/me/photo/{key}`); it never writes to it. |
| `Hosting:ForwardedHeaders` | As in the web API; enable behind a load balancer or every caller shares one rate-limit bucket. |
| `AllowedHosts` | Exact host names outside Development; wildcards refuse to start. |

## Not done yet

- CI builds and tests this solution without a database: the integration tests are skipped there.
- Forgot/reset password, device (push) registration, grievance attachments and profile photo upload (HR uploads it on the web).
- CORS is on in Development only, for the Flutter web preview (`Cors:AllowedOrigins`, port 5080 of this machine); a deployed
  web build would need it outside Development too.
