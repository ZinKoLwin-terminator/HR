# HR Employee App — API Contracts

> **STATUS: IMPLEMENTED by the mobile API** (`mobile-api/` in this repository; see
> `mobile-api/README.md`), under `/api/v1`: §2 to §8 and the grievances of §10.
> This document began as a proposal by the Flutter team; the notes marked
> **Implemented** below record where the API differs from it. Not implemented:
> forgot/reset password (§2), `POST /devices/register` (§8), profile photo upload
> (§7, always 422: the photo is managed by HR) and grievance attachments (§10).
>
> The app still ships with `AppConfig.useMockData == true` by default, which serves
> local fixtures and displays a permanent **"MOCK DATA"** banner. Run it against the
> API with `--dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1
> --dart-define=USE_MOCK_DATA=false`.
>
> **Implemented, for every endpoint of §3 to §8:** the caller acts only for their own
> employee record. Ids are the HRMS's integer keys, sent as text. Writes need the grant
> the web API asks for (attendance:Create to punch, leave:Create to apply or cancel,
> grievance:Create for grievances), else `403`. Business-rule refusals come from the
> HRMS rules and are `400` (with `errors`) or `409` (with `message`), rarely `422`.

---

## 1. Conventions

| Topic | Decision |
|---|---|
| Base URL | `{scheme}://{host}/api/{version}` — e.g. `https://hr-api.example.com/api/v1` |
| Version | Path segment `v1` |
| Auth | `Authorization: Bearer {accessToken}` on every endpoint except the public auth ones |
| Content type | `application/json; charset=utf-8`, except file upload (`multipart/form-data`) and PDF download (`application/pdf`) |
| Casing | JSON uses **camelCase** (ASP.NET Core default `JsonSerializerOptions`) |
| Dates | ISO-8601 UTC, e.g. `2026-03-14T09:02:11Z`. Date-only fields use `yyyy-MM-dd` |
| Money | `decimal` serialized as a JSON **number**, 2 dp. Currency sent separately as ISO-4217 code |
| IDs | `string` (GUID) — avoids int/long overflow issues in JS-adjacent tooling |
| Idempotency | Check-in/check-out accept an `Idempotency-Key` header; replaying returns the original result |

### 1.1 Success envelope

Every JSON endpoint returns this envelope:

```json
{
  "success": true,
  "message": null,
  "data": {},
  "errors": null,
  "traceId": "0HMV9K2L3N4P5"
}
```

### 1.2 Error envelope

```json
{
  "success": false,
  "message": "Validation failed.",
  "data": null,
  "errors": {
    "password": ["Password must be at least 8 characters."],
    "employeeId": ["Employee not found."]
  },
  "traceId": "0HMV9K2L3N4P5"
}
```

`errors` is a `Dictionary<string, string[]>` keyed by field name. For non-field errors
the key is `"_"`.

### 1.3 Paginated payload

`data` for list endpoints:

```json
{
  "items": [],
  "pageNumber": 1,
  "pageSize": 20,
  "totalCount": 134,
  "totalPages": 7,
  "hasNextPage": true,
  "hasPreviousPage": false
}
```

Query params: `?pageNumber=1&pageSize=20`. `pageNumber` is **1-based**.

### 1.4 HTTP status codes

| Code | Meaning | App behaviour |
|---|---|---|
| 200 | OK | parse `data` |
| 201 | Created | parse `data` |
| 204 | No content | success, no body |
| 400 | Validation / bad request | surface `errors` against form fields |
| 401 | Access token expired or invalid | attempt **one** silent refresh, then retry; on second 401 force logout |
| 403 | Authenticated but not permitted | show "not permitted" message, do **not** log out |
| 404 | Not found | show empty/not-found state |
| 409 | Conflict (e.g. already checked in) | show `message` |
| 422 | Business rule violation (e.g. insufficient leave balance) | show `message` |
| 429 | Rate limited | show retry-after message |
| 5xx | Server error | generic "something went wrong", log `traceId` |

---

## 2. Authentication

> **IMPLEMENTED** by the mobile API in `mobile-api/` (see `mobile-api/README.md`): login, refresh (rotated, with reuse
> detection), logout, `GET /auth/me` and change-password, in this envelope. Differences from the proposal below:
> a refused sign-in or refresh is `401` with one generic message (never which part was wrong); `userId` is the
> `sec.AppUser` id and `employeeId` the employee code, both as text; `mustChangePassword` is always `false`;
> logout takes the session from the access token and ignores the body. Forgot/reset password are not on the mobile
> API yet (use the web app).

### POST `/auth/login` — public

```json
{
  "userName": "EMP-00421",
  "password": "********",
  "deviceId": "a1b2c3d4-...",
  "deviceName": "Pixel 8 / Android 15"
}
```

`userName` accepts **either** the employee ID or the work email.

Response `data`:

```json
{
  "accessToken": "eyJhbGciOi...",
  "refreshToken": "9f2c1b7e-...",
  "accessTokenExpiresAt": "2026-03-14T10:02:11Z",
  "refreshTokenExpiresAt": "2026-04-13T09:02:11Z",
  "tokenType": "Bearer",
  "user": {
    "userId": "6f1d-...",
    "employeeId": "EMP-00421",
    "fullName": "Aye Chan Moe",
    "email": "aye.chan@example.com",
    "department": "Finance",
    "designation": "Senior Accountant",
    "profilePhotoUrl": "https://cdn.example.com/p/6f1d.jpg",
    "mustChangePassword": false
  }
}
```

### POST `/auth/refresh` — public (the refresh token is itself the credential)

```json
{ "refreshToken": "9f2c1b7e-...", "deviceId": "a1b2c3d4-..." }
```

Response `data`: same token payload as login.

> **Rotation:** the server MUST issue a new refresh token and invalidate the old one.
> A reused refresh token MUST return 401 and revoke the whole token family.

### POST `/auth/logout`

```json
{ "refreshToken": "9f2c1b7e-..." }
```

Returns `204`. The server revokes the refresh-token family. The client clears secure
storage regardless of the response.

### POST `/auth/forgot-password` — public

```json
{ "email": "aye.chan@example.com" }
```

Returns `200` **always**, even for unknown emails (prevents account enumeration).

### POST `/auth/reset-password` — public

```json
{ "email": "...", "token": "emailed-token", "newPassword": "********" }
```

### POST `/auth/change-password` — authenticated

```json
{ "currentPassword": "********", "newPassword": "********" }
```

Returns `204`. The server revokes all other refresh tokens for the user.

---

## 3. Dashboard

### GET `/dashboard/summary`

```json
{
  "profile": {
    "employeeId": "EMP-00421",
    "fullName": "Aye Chan Moe",
    "department": "Finance",
    "designation": "Senior Accountant",
    "profilePhotoUrl": "https://cdn.example.com/p/6f1d.jpg"
  },
  "todayAttendance": {
    "attendanceDate": "2026-03-14",
    "status": "Present",
    "checkInAt": "2026-03-14T09:02:11Z",
    "checkOutAt": null,
    "isLateArrival": true,
    "isEarlyDeparture": false,
    "workedMinutes": 184
  },
  "leaveBalances": [
    {
      "leaveTypeId": "lt-1",
      "leaveTypeName": "Annual Leave",
      "entitledDays": 14,
      "usedDays": 5,
      "pendingDays": 1,
      "remainingDays": 8,
      "colorHex": "#2563EB"
    }
  ],
  "recentNotifications": [
    {
      "id": "n-1",
      "title": "Leave approved",
      "body": "Your 2-day annual leave was approved.",
      "type": "LeaveApproval",
      "createdAt": "2026-03-13T04:11:00Z",
      "isRead": false
    }
  ],
  "unreadNotificationCount": 3
}
```

`todayAttendance` is `null` when the employee has not checked in today.

---

## 4. Attendance

> **Implemented**, through the HRMS punch rules: the server stamps the date and time
> (`capturedAt` is ignored), one check-in a day (`409` "Already checked in at 09:02."),
> a check-out only after it, no punch on approved leave. The `location` is
> checked where the employee's branch asks for it (its location check is Monitor or Enforce)
> and dropped elsewhere; checks are kept for HR staff only, so a record never carries
> `checkInLocation` / `checkOutLocation`. The remark and `Idempotency-Key` are accepted and
> dropped. A late day is `Present`
> with `isLateArrival`; a weekend is `WeeklyOff`. `workedMinutes` is null until the
> check-out. `/attendance/today` also returns yesterday's still-open night shift.
> Summary: `totalWorkingDays` are the month's days that are neither weekend nor holiday;
> `presentDays` counts present, late and half days.

### Enums

`attendanceStatus`: `Present` · `Absent` · `OnLeave` · `Holiday` · `WeeklyOff` · `HalfDay`

### GET `/attendance/location-policy`

Response `data`: `{ "policy": "disabled" | "optional" | "required", "maxAccuracyMeters": 100,
"sites": [{ "name": "Yangon Logistics Hub", "radiusMeters": 150 }],
"places": [{ "branchId": 1, "name": "Yangon HQ", "anyPlace": false }, { "branchId": 7, "name": "Mandalay", "anyPlace": false }, { "branchId": null, "name": "Any place", "anyPlace": true }] }`, for the branch of the
signed-in employee. `sites` are the places a check-in is accepted at, without coordinates. `required` (Enforce) is about check-ins: a check-out is always accepted.

`places` is what the employee chooses between **before a check-in** today: the own branch first, then the branches a
check-in permission names for today, then "Any place" (`anyPlace: true`, no branch) where they may check in from anywhere.
It is empty when there is nothing to choose (only the own branch, or the check is off). The app then asks nothing; with
two or more places it shows a box ("Where are you checking in?") and sends the choice with the check-in. The list depends
on today's date, so the app asks the server again at each check-in.

### GET `/attendance/today`

Response `data`: an `AttendanceRecord` (shape below) or `null`.

### POST `/attendance/check-in`

```json
{
  "capturedAt": "2026-03-14T09:02:11Z",
  "location": {
    "latitude": 16.8409,
    "longitude": 96.1735,
    "accuracyMeters": 12.4,
    "address": "Yangon HQ, Kyauktada",
    "isMocked": false
  },
  "deviceId": "a1b2c3d4-...",
  "remark": null,
  "place": { "branchId": 7 }
}
```

`place` is sent only when the employee chose one (see `places` above): `{ "branchId": 7 }` for a branch (their own or
one permitted for today) or `{ "anyPlace": true }`. Left out, the usual branch rule applies. The server refuses a place
that is not allowed today (`400`), judges the position against the chosen branch only, and never refuses a check-in
made at "Any place" for its position (it is logged). A check-out ignores `place`.

`location` is **nullable** — when the tenant has not enabled geofencing, or the user
declined the permission and the tenant allows that, the client sends `null`.

> **The server, not the client, decides whether a location is acceptable.**
> The client never evaluates a geofence and never reports "verified". If the location
> falls outside the allowed radius, is simulated (`isMocked`), is missing or is less precise
> than 100 m, the server returns `400` with a message, and the app shows that message
> verbatim.

Response `data`: the created `AttendanceRecord`. `409` if already checked in today.

### POST `/attendance/check-out`

Same request body. `409` if not checked in, or already checked out.

### GET `/attendance/history?pageNumber=1&pageSize=20&fromDate=2026-03-01&toDate=2026-03-31`

Paginated `AttendanceRecord`.

### GET `/attendance/{id}`

Single `AttendanceRecord`.

**`AttendanceRecord`**

```json
{
  "id": "att-9001",
  "attendanceDate": "2026-03-14",
  "status": "Present",
  "checkInAt": "2026-03-14T09:02:11Z",
  "checkOutAt": "2026-03-14T18:10:44Z",
  "checkInLocation": {
    "latitude": 16.8409,
    "longitude": 96.1735,
    "accuracyMeters": 12.4,
    "address": "Yangon HQ",
    "isMocked": false
  },
  "checkOutLocation": null,
  "shiftStartAt": "2026-03-14T09:00:00Z",
  "shiftEndAt": "2026-03-14T18:00:00Z",
  "isLateArrival": true,
  "lateByMinutes": 2,
  "isEarlyDeparture": false,
  "earlyByMinutes": 0,
  "workedMinutes": 548,
  "overtimeMinutes": 10,
  "remark": null
}
```

### GET `/attendance/summary?year=2026&month=3`

```json
{
  "year": 2026,
  "month": 3,
  "totalWorkingDays": 21,
  "presentDays": 18,
  "absentDays": 1,
  "leaveDays": 2,
  "holidayDays": 0,
  "lateArrivals": 3,
  "earlyDepartures": 1,
  "totalWorkedMinutes": 9120,
  "totalOvertimeMinutes": 240
}
```

---

## 5. Leave

> **Implemented.** `POST /leave/requests` (multipart, or the same fields as JSON) creates
> **and submits** the request in one step through the HRMS rules (overlap, supporting
> document, balance); `201`. Only the attachments' **names** are kept (in the HRMS's
> `DocumentName`, as on the web), so an attachment has `sizeBytes: 0` and no
> `downloadUrl`. `contactDuringLeave` is not stored. The HRMS keeps which half a half day
> is: `FirstHalf` is stored as the morning and `SecondHalf` as the afternoon, and both read
> back as sent. Older half days saved without their half read back as `dayPortion:
> "HalfDay"` (the app shows "Half day"). Lists leave out drafts made on the web. Cancel follows the HRMS rule: a
> pending request, or approved leave that has not started. A request also carries
> `applicationNo` (for example `LV-2026-0013`).

### Enums

`leaveStatus`: `Pending` · `Approved` · `Rejected` · `Cancelled`
`leaveDayPortion`: `FullDay` · `FirstHalf` · `SecondHalf`

### GET `/leave/types`

```json
[
  {
    "id": "lt-1",
    "name": "Annual Leave",
    "code": "AL",
    "requiresAttachment": false,
    "maxConsecutiveDays": 14,
    "colorHex": "#2563EB",
    "isActive": true
  }
]
```

### GET `/leave/balances?year=2026`

```json
[
  {
    "leaveTypeId": "lt-1",
    "leaveTypeName": "Annual Leave",
    "year": 2026,
    "entitledDays": 14,
    "usedDays": 5,
    "pendingDays": 1,
    "remainingDays": 8,
    "colorHex": "#2563EB"
  }
]
```

Day counts are `decimal` to allow half-days (e.g. `0.5`).

### POST `/leave/requests` — `multipart/form-data`

| Part | Type | Notes |
|---|---|---|
| `leaveTypeId` | text | required |
| `startDate` | text `yyyy-MM-dd` | required |
| `endDate` | text `yyyy-MM-dd` | required, `>= startDate` |
| `dayPortion` | text enum | required |
| `reason` | text | required, 10–500 chars |
| `contactDuringLeave` | text | optional |
| `attachments` | file[] | optional, max 5 files, max 5 MB each, `pdf jpg jpeg png` |

`422` when the balance is insufficient or the dates overlap an existing request.
Response `data`: the created `LeaveRequest`.

### GET `/leave/requests?pageNumber=1&pageSize=20&status=Pending`

Paginated `LeaveRequest`. `status` is optional.

### GET `/leave/requests/{id}`

Single `LeaveRequest`.

### GET `/leave/unpaid-days?leaveTypeId=1&startDate=2026-04-03&endDate=2026-04-06&dayPortion=FullDay`

The days that may become unpaid because of a request that is not sent yet (the HRMS "sandwich"
rule: leave on both sides of a holiday or weekend). The employee's undecided requests count too.
Empty while the rule is off, which is the default.

```json
[{ "date": "2026-04-03", "applicationNo": null, "monthClosed": false }]
```

`applicationNo` is set for a day of other leave of the employee. With `monthClosed` the day stays
paid, because the payroll of its month is finished.

### GET `/leave/apply-deadline?leaveTypeId=1&startDate=2026-04-03&endDate=2026-04-06&dayPortion=FullDay`

Until when a request that is not sent yet may be sent: the apply cutoff of the leave type, counted
from the shift of the first working day (from its second half for `SecondHalf`).

```json
{ "date": "2026-04-03", "time": "09:00", "isTooLate": false }
```

`date` and `time` are the workplace's, not the phone's, and both `null` when there is no cutoff.
POST `/leave/requests` checks the same rule and refuses a late request with `400` on `startDate`.

### POST `/leave/requests/{id}/cancel`

Returns the updated `LeaveRequest`. Allowed only while the status is `Pending`.

**`LeaveRequest`**

```json
{
  "id": "lr-5501",
  "leaveTypeId": "lt-1",
  "leaveTypeName": "Annual Leave",
  "colorHex": "#2563EB",
  "startDate": "2026-04-02",
  "endDate": "2026-04-03",
  "dayPortion": "FullDay",
  "totalDays": 2,
  "reason": "Family matters out of town.",
  "contactDuringLeave": "+95 9 123 456 789",
  "status": "Pending",
  "appliedAt": "2026-03-14T03:20:00Z",
  "decidedAt": null,
  "approverName": null,
  "decisionRemark": null,
  "attachments": [
    {
      "id": "at-1",
      "fileName": "medical.pdf",
      "contentType": "application/pdf",
      "sizeBytes": 148221,
      "downloadUrl": "https://.../leave/attachments/at-1"
    }
  ],
  "unpaidDays": [{ "date": "2026-04-03", "outcome": "Unpaid", "reason": null }]
}
```

`unpaidDays` is empty until the leave is approved. `outcome`: `Unpaid` (payroll deducts it) ·
`Waived` (an approver kept it paid, with the `reason`) · `MonthClosed` (paid, its payroll was
finished). Waiving is done on the web.

---

## 6. Payslip

> **Sensitive.** Payslip endpoints MUST be served over HTTPS with
> `Cache-Control: no-store`. The app never writes payslip JSON to disk and stores the
> downloaded PDF only in the app-private directory.

> **Implemented.** Only payslips of Approved or Paid payroll runs (as on the web's
> self-service). The currency is the organisation's (General settings). Basic salary is
> the first earnings line. `paidDays` are the days employed in the period, `lopDays` the
> unpaid leave days. The PDF is a one-page document rendered on request (never stored);
> text outside Latin-1 is shown as "?". Every response carries `Cache-Control: no-store`.

### GET `/payslips?pageNumber=1&pageSize=12&year=2026`

Paginated `PayslipSummary`:

```json
{
  "id": "ps-2026-03",
  "year": 2026,
  "month": 3,
  "periodLabel": "March 2026",
  "payDate": "2026-03-28",
  "netPay": 1842500.0,
  "currencyCode": "MMK",
  "isPdfAvailable": true
}
```

### GET `/payslips/{id}`

```json
{
  "id": "ps-2026-03",
  "year": 2026,
  "month": 3,
  "periodLabel": "March 2026",
  "payDate": "2026-03-28",
  "currencyCode": "MMK",
  "paidDays": 31,
  "lopDays": 0,
  "basicSalary": 1500000.0,
  "grossEarnings": 2050000.0,
  "totalDeductions": 207500.0,
  "netPay": 1842500.0,
  "earnings": [{ "code": "BASIC", "label": "Basic Salary", "amount": 1500000.0, "basis": "Monthly" }],
  "deductions": [{ "code": "SSB", "label": "Social Security", "amount": 6000.0, "basis": "" }],
  "isPdfAvailable": true,
  "periodDays": 31,
  "overtimeMinutes": 90,
  "paymentMethod": "Bank",
  "bankName": "KBZ",
  "accountMasked": "•••• 4821",
  "positionTitle": "Supervisor",
  "departmentName": "Operations",
  "payslipNumber": "PS-000123",
  "companyName": "Example Co",
  "salaryStructureName": "Standard"
}
```

The fields after `isPdfAvailable` and each line's `basis` match the web payslip. All are optional for
the app (missing = hidden). A Cash payslip has `paymentMethod: "Cash"` and null `bankName`/`accountMasked`.

`paidDays` of `periodDays` are the days the basic salary was paid for, as it was prorated:
- **Calendar days:** the days employed out of the days in the month.
- **Fixed month (a company proration rule):** the rule's paid days out of its fixed days. For example, someone who joined on
  27 March was employed 5 of 31 days and is paid 4 of 30 on a 30-day month.

The BASIC line's `basis` says the same thing: `"Prorated, 4 of 30 days"`, or `"Monthly"` for a full month. `paidDays` below
`periodDays` means a part month. A whole 31-day month on a 30-day rule is `30` of `30`, which is not a part month. Payslips
processed before the API stored the days paid give the days employed of the month instead.

### GET `/payslips/{id}/pdf`

Returns `application/pdf` bytes (**not** the JSON envelope).
Header: `Content-Disposition: attachment; filename="payslip-2026-03.pdf"`.

---

## 7. Employee profile

> **Implemented**, except the photo upload (always `422` "Your profile photo is managed
> by HR. Ask HR to change it."). The photo itself is served by `GET /employees/me/photo/{key}`
> (see `profilePhotoUrl` below). Both `PUT`s answer the updated profile. `bloodGroup` is
> not kept (always null); `workLocation` is the branch; `confirmationDate` is the end of
> probation. The emergency contact keeps name, relationship (an unknown one is stored as
> Other) and phone. The server still accepts `alternateNumber` and `address` from older
> app versions but does not store them and answers null; the app no longer asks for them.
> The relationships are Spouse, Father, Mother, Sibling, Child, Friend and Other. The HRMS keeps the
> address in parts: a changed address text becomes line 1, and the city and country stay.

### GET `/employees/me`

```json
{
  "userId": "6f1d-...",
  "employeeId": "EMP-00421",
  "fullName": "Aye Chan Moe",
  "email": "aye.chan@example.com",
  "mobileNumber": "+95 9 123 456 789",
  "profilePhotoUrl": "https://cdn.example.com/p/6f1d.jpg",
  "dateOfBirth": "1994-07-21",
  "gender": "Female",
  "nationalId": "12/ABC(N)123456",
  "maritalStatus": "Single",
  "bloodGroup": "O+",
  "address": "No. 24, Bo Aung Kyaw St, Yangon",
  "department": "Finance",
  "designation": "Senior Accountant",
  "employmentType": "Permanent",
  "reportingManagerName": "U Myint Soe",
  "workLocation": "Yangon HQ",
  "dateOfJoining": "2021-02-01",
  "confirmationDate": "2021-08-01",
  "emergencyContact": {
    "name": "Daw Khin Mar",
    "relationship": "Mother",
    "mobileNumber": "+95 9 987 654 321"
  }
}
```

### PUT `/employees/me/contact`

```json
{ "mobileNumber": "+95 9 ...", "address": "..." }
```

Only self-editable fields. Employment data is HR-controlled and read-only in the app.

### PUT `/employees/me/emergency-contact`

```json
{
  "name": "...",
  "relationship": "...",
  "mobileNumber": "..."
}
```

### `profilePhotoUrl`

The same rule in the login/refresh user, `GET /auth/me`, `GET /employees/me` and the dashboard headline:

- `null`: no photo, the app shows initials.
- `/api/v1/employees/me/photo/{key}`: a photo HR uploaded on the web. It needs the bearer
  token, so the app fetches it through its authenticated client (`ProtectedPhotoLoader`),
  never with a plain image loader. `{key}` is 32 lower-case hex characters and changes on
  every new upload.
- An absolute `https://` (or `http://`) URL: an older address HR typed in; loaded as is.

### GET `/employees/me/photo/{key}`

The caller's own photo, with `Authorization: Bearer <access token>`.

- `200`: the bytes, `Content-Type: image/png` or `image/jpeg`, `Cache-Control: private, max-age=1800`.
- `404` (error envelope, not cached): the key is not the caller's current photo, or the file is missing or broken.
- `401`: no or invalid token.

The app keeps the bytes in memory for the session only, keyed by the path, and clears them
on sign-in and sign-out. Any failure shows initials.

### POST `/employees/me/photo`

Always `422` "Your profile photo is managed by HR. Ask HR to change it." (HR uploads the
photo on the web). The app's upload code below is kept for a later version:
`multipart/form-data`, part `file`, max 2 MB, `jpg|jpeg|png`.
Response `data`: `{ "profilePhotoUrl": "https://..." }`

---

## 8. Notifications

> **Implemented.** The caller sees their own notifications and the broadcasts; the HRMS has one
> read flag per row, so reading a broadcast marks it read for everyone, and `readAt` is
> always null. The HRMS keeps no type: it is worked out from the wording, route and icon
> (`General` otherwise). `deepLink` is set only for something the app can open, for
> example `hrapp://grievance/12` for the employee's own grievance.

### Enums

`notificationType`: `Announcement` · `LeaveApproval` · `LeaveRejection` · `Attendance` · `Payslip` · `General`

### GET `/notifications?pageNumber=1&pageSize=20&onlyUnread=false`

Paginated:

```json
{
  "id": "n-1",
  "title": "Leave approved",
  "body": "Your annual leave for 2-3 Apr was approved by U Myint Soe.",
  "type": "LeaveApproval",
  "isRead": false,
  "createdAt": "2026-03-13T04:11:00Z",
  "readAt": null,
  "deepLink": "hrapp://leave/lr-5501",
  "imageUrl": null
}
```

### GET `/notifications/unread-count`

```json
{ "count": 3 }
```

### POST `/notifications/{id}/read`

Returns `204`.

### POST `/notifications/read-all`

Returns `204`.

### POST `/devices/register` — push registration

```json
{
  "deviceId": "a1b2c3d4-...",
  "platform": "Android",
  "pushToken": "fcm-token",
  "appVersion": "1.0.0"
}
```

Returns `204`. Called whenever somebody is signed in and when Firebase rotates the token.
`platform` is `android` or `ios` (any case). The device is the access token's, so `deviceId`
and `appVersion` are ignored. Logout forgets the device. The push carries `title`, `body`,
`notificationId` and, when the app can open it, `deepLink`.

---

## 9. Open questions for the backend team

1. Is the envelope in §1.1 acceptable, or does the API return bare objects?
2. Are refresh tokens rotated, and is reuse-detection implemented?
3. Answered: geofencing is server-side, per branch (§4).
4. Is `GET /payslips/{id}/pdf` a direct stream or a short-lived pre-signed URL?
5. What is the maximum page size the API will honour?
6. Answered: FCM (APNs through it). Earlier question: which push provider — FCM, APNs direct, or Azure Notification Hubs?
7. Is multi-tenancy in play (does the client need to send a tenant header)?

---

## 10. Grievances — self-service (REAL API, not a proposal)

> **Also on the mobile API** under `/api/v1/grievances` with the same paths, bodies,
> answers and rules (the same use cases), inside the §1.1 envelope, which
> `GrievanceRemoteDataSourceImpl` unwraps; so `API_BASE_URL=…/api/v1` serves grievances
> too. Errors there use the §1.2 envelope (`message`), not problem details.

Unlike the original proposal of §2–§8, this section describes an API that exists:
`api/src/Apex.Hrms.Api/Endpoints/GrievanceEndpoints.cs` (`MapSelf`), DTOs in
`Apex.Hrms.Application/Grievances/GrievanceModels.cs`, rules in
`Apex.Hrms.Domain/Grievances/GrievanceCase.cs` and
`Apex.Hrms.Application/Grievances/MyGrievanceService.cs`. Only the employee's
own grievances are on mobile; HR's case-team endpoints are not used.

It departs from §1 in three ways, absorbed by
`GrievanceRemoteDataSourceImpl` (no shared code changed):

| Topic | §1 proposal | Grievance API |
|---|---|---|
| Root | `/api/v1` | `/api` (so `API_BASE_URL` must point at `…/api` for these calls) |
| Body | `{ success, data }` envelope | bare object (an envelope is still unwrapped if present) |
| Page | `pageNumber` 1-based; `items, totalCount, totalPages…` | `pageIndex` **0-based**, `pageSize`, `search`; `{ items, total, pageIndex, pageSize }` |
| IDs | string GUID | `int` |
| Errors | `{ message, errors }` | RFC 7807 problem details: `title` generic, human text in `detail`, `errors` per field, `code` |

Enums are their exact texts. Dates are `yyyy-MM-dd`; `…AtUtc` are UTC instants;
`rowVersion` is base64 and every write sends the one last read (stale → `409`
"The record was changed or deleted by someone else. Reload it and try again.").

### Endpoints (paths relative to `/api`)

| Method & path | Body | Answer |
|---|---|---|
| GET `/grievances/options` | — | `{ categories: [{ id, code, name, description, allowsAnonymous, defaultTargetDays }], departments: [{ id, name }] }` (active only) |
| GET `/grievances/my?pageIndex=0&pageSize=20&status=Draft&search=…` | — | page of `MyGrievanceDto` |
| GET `/grievances/my/{id}` | — | `MyGrievanceDetailDto` |
| POST `/grievances/my` (201) | `{ categoryId, subject, description, incidentDate, location, involvedPersonText, involvedDepartmentId, isAnonymous }` | `MyGrievanceDetailDto` (a Draft) |
| PUT `/grievances/my/{id}` | same + `rowVersion` | `MyGrievanceDetailDto` |
| DELETE `/grievances/my/{id}` (204) | `{ rowVersion }` | — |
| POST `/grievances/my/{id}/submit` | `{ rowVersion, declarationAccepted }` | `MyGrievanceDetailDto` (now `Submitted`, with `caseNo`) |
| POST `/grievances/my/{id}/messages` | `{ rowVersion, body, inReplyToId }` | `MyGrievanceDetailDto` |
| POST `/grievances/my/{id}/seen` (204) | — | clears `hasUnreadUpdate` |
| GET `/grievances/my/dashboard`, POST `/grievances/my/{id}/attachments`, GET `/grievances/my/attachments/{id}` | | **not used on mobile yet** |

**`MyGrievanceDto`**: `id, caseNo (null for a draft), categoryId, categoryName,
subject, status, isAnonymous, createdAtUtc, submittedAtUtc,
targetResolutionDate, lastUpdateAtUtc, hasUnreadUpdate, rowVersion`.

**`MyGrievanceDetailDto`**: the above plus `description, incidentDate, location,
involvedPersonText, involvedDepartmentId, involvedDepartmentName,
declarationAcceptedAtUtc, acknowledgedAtUtc, resolvedAtUtc, closedAtUtc,
rejectionReason` (Rejected only), `resolutionSummary` (Resolved/Closed and
shared by HR only), `timeline[] { fromStatus, toStatus, action, actor, reason,
occurredAtUtc }`, `messages[] { id, direction (FromSubmitter|ToSubmitter), kind
(Message|InfoRequest|InfoResponse), body, actor, inReplyToId, createdAtUtc }`,
`attachments[] { id, fileName, contentType, sizeBytes, uploadedBy,
uploadedAtUtc }`. `actor` is "You", "HR team" or "System", never a name.

**Statuses**: `Draft` · `Submitted` · `Acknowledged` · `UnderReview` ·
`Assigned` · `UnderInvestigation` · `AwaitingEmployeeResponse` ·
`ResolutionProposed` · `Resolved` · `Closed` · `Rejected` · `Reopened`.

### Rules (checked in the app first, with the API's wording; the server decides)

* **Draft**: category required ("Choose a category."), subject required and
  ≤ 200 ("Subject is required."), description ≤ 4000, location and person
  involved ≤ 200, incident date not after today ("The incident date cannot be
  in the future."), active category ("Choose an active category."), active
  department ("Choose an active department.").
* **At most 5 open drafts**: "You already have 5 unfinished drafts. Submit or
  delete one before you start another."
* **Submit**: subject 5–200, description 20–4000 ("The description must be 20
  to 4000 characters."), declaration ("Confirm the declaration to submit the
  grievance."); a draft only (`409` otherwise).
* **Anonymity**: only where the category allows it ("This category cannot be
  raised anonymously."), and fixed once the draft exists ("Start a new draft to
  change how you report.").
* **Edit / delete**: drafts only (`409` "The case is Submitted; only a draft
  can be changed or deleted.").
* **Messages**: 1–4000 characters; not on a Draft or a Closed case. While the
  status is `AwaitingEmployeeResponse` the message **is the response**: the
  row version is checked, it is stored as `InfoResponse` (in reply to the
  latest information request) and the case returns to the status it had
  before HR asked. Otherwise it is a plain message and the row version does
  not change.
* **Recorded by HR**: HR can record a grievance on the employee's behalf
  (`POST /grievances/cases`). The employee sees a normal submitted case whose
  first history entry has `actor: "HR team"` and a reason such as "Recorded by
  HR on behalf of the employee (received by phone)."; the detail screen shows
  history reasons for that reason.

---

## 11. Performance — the employee's own KPIs

> **Implemented** (`MobilePerformanceEndpoints`) with the use cases, rules and DTOs of the web's
> My KPIs (`api/README.md`, "HTTP contract (KPI ...)"), in the envelope of §1. Reads need
> `kpi:View`, writes `kpi:Create`. A manager's review is §13. Another employee's scorecard, or one HR
> is still planning, is `404`.

| Method and path | Body | `data` |
|---|---|---|
| GET `/performance/scorecards?pageNumber&pageSize` | | page of `ScorecardDto`, newest period first |
| GET `/performance/scorecards/{id}` | | `{ scorecard: ScorecardDetailDto, canEdit }` |
| PUT `/performance/scorecards/{id}/results` | `{ rowVersion, employeeComment, items: [{ id, actualValue, employeeComment }] }` | as above |
| POST `/performance/scorecards/{id}/submit` | `{ rowVersion }` | as above, scored by the server |
| POST `/performance/scorecard-items/{itemId}/attachments` (201) | multipart: `rowVersion`, one `file` | `{ attachment, scorecardRowVersion }` |
| DELETE `/performance/attachments/{id}` | `{ rowVersion }` | `{ scorecardRowVersion }` |
| GET `/performance/attachments/{id}` | | the file itself |

- `canEdit`: the scorecard is Draft or Returned, its period accepts it and the role may write. It
  only tells the app what to offer; every write checks again.
- `rowVersion` is one token for the whole scorecard: use the one of the latest answer, evidence
  answers included. A stale one is `409`. A `null` `actualValue` clears the result.
- Validation errors name a KPI as `items[i].field`, `i` being its place in the scorecard.
- Evidence: PDF, PNG, JPEG, .docx or .xlsx by content, 10 MB, 5 per KPI, 10 uploads a minute
  (`429`).
- Scores before a save are the app's preview (`KpiCalculator`, held to
  `docs/test-data/kpi-calculation-cases.json`); the server's replace them.

---

## 12. Requests, roster, holidays and documents

> **Implemented** (`MobileRequestEndpoints`), the caller's own only. Dates are `yyyy-MM-dd`, times
> `HH:mm:ss`.

| Method and path | Body | `data` |
|---|---|---|
| GET `/attendance-adjustments?pageNumber&pageSize` | | page of `{ id, date, requestedCheckIn, requestedCheckOut, reason, status, decidedBy, remarks }` |
| POST `/attendance-adjustments` (201) | `{ date, requestedCheckIn, requestedCheckOut, reason }` | the request; needs `attendance:Create` |
| GET `/overtime?pageNumber&pageSize` | | page of `{ id, date, startTime, endTime, reason, status, ... }` |
| GET `/overtime/limits?date` | | `{ minMinutes, maxMinutes, isEligible, promptAfterCheckOut, showMissingRequest, promptMinMinutes }` of the caller's overtime policy of the date (today when left out) |
| POST `/overtime` (201) | `{ date, startTime, endTime, reason }` | the request; needs `attendance:Create` |
| DELETE `/attendance-adjustments/{id}`, `/overtime/{id}` | `{ rowVersion }` | needs `attendance:Delete`, which the Employee role does not have, so the app does not offer it |
| GET `/holidays?year` | | `[{ date, name, type }]` |
| GET `/schedule?weekStart` | | `{ weekStart, days: [{ date, kind, label, shiftId }], shifts }`; `kind` is Shift, Off, Holiday, Leave or NoShift |
| GET `/employees/me/documents` | | `[{ type, title, fileName, uploadedOn, expiryDate }]`; HR registers the details, no file is stored |

Files of a grievance: POST `/grievances/my/{id}/attachments` (multipart `rowVersion`, one `file`;
the limits of §11) and GET `/grievances/my/attachments/{id}`.

---

## 13. Team — a manager's direct reports

> **Implemented** (`MobileTeamEndpoints`). Only direct reports, never the caller's own records, and
> only with the module's `Approve` grant; an HR role sees no more here than any other manager.

| Method and path | Body | `data` |
|---|---|---|
| GET `/team/summary` | | `{ directReports, canApproveLeave, canApproveAttendance, canReviewKpi, pendingLeave, pendingAdjustments, pendingOvertime, pendingReviews }` |
| GET `/team/requests/{leave\|adjustment\|overtime}` | | `[{ kind, id, employeeName, employeeCode, title, detail, startDate, endDate, reason, requestedOn, rowVersion }]` |
| GET `/team/requests/leave/{id}/unpaid-days` | | the days that become unpaid when the request is approved now, as in `/leave/unpaid-days` (§5) |
| POST `/team/requests/{kind}/{id}/{approve\|reject}` | `{ rowVersion, remarks }` | 204; `remarks` is required to reject |
| GET `/team/attendance?date` | | `[{ employeeId, employeeName, employeeCode, status, checkIn, checkOut, lateMinutes }]` |
| GET `/team/leave?from&to` | | submitted, approved, rejected and cancelled leave, at most 62 days; with `unpaidDays` (§5) |
| GET `/team/reviews?pageNumber&pageSize` | | page of `ScorecardDto` waiting for the caller |
| GET `/team/reviews/{id}` | | `ScorecardDetailDto` |
| POST `/team/reviews/{id}/{save\|start\|approve\|return\|reject}` | `{ rowVersion, comment, managerRating, managerComment }` | `ScorecardDetailDto`; `comment` is required to return or reject |
| GET `/team/reviews/attachments/{id}` | | the evidence file |

---

## 14. Fines — the employee's own

> **Implemented** (`MobileSelfServiceEndpoints`), read only, no grant needed. The rules of the web's
> My Fines: rejected fines are not sent, and what a payroll period takes counts once it is approved.

| Method and path | `data` |
|---|---|
| GET `/fines?pageNumber&pageSize` | page of `{ id, typeName, date, amount, reason, lateMinutes, ruleText, state, deducted, remaining, decisionReason }`, newest first; `state` is Pending, Approved, In payroll, Deducted or Waived |
| GET `/fines/totals` | `{ pending, toDeduct, deducted, currencyCode }` |

## 15. Announcements — the ones for the employee

> **Implemented** (`MobileAnnouncementEndpoints`), no grant needed. The same rules as the web's
> `/api/me/announcements`: published, not expired, and for everybody or for the caller's company,
> branch, department or the caller. Anything else is `404`. Publishing sends a notification whose
> `deepLink` is `hrapp://announcement/{id}`.

| Method and path | `data` |
|---|---|
| GET `/announcements?pageNumber&pageSize&onlyUnread` | page of `{ id, title, summary, body, category, priority, isPinned, requiresAck, publishedAt, publishedBy, readAt, acknowledgedAt, files }`, pinned first then newest; `body` is empty in the list |
| GET `/announcements/unread-count` | `{ count }` |
| GET `/announcements/{id}` | one announcement with its `body` (plain text) |
| POST `/announcements/{id}/read` | `204`; records the first read (idempotent) |
| POST `/announcements/{id}/acknowledge` | `204`; only when `requiresAck` (otherwise `409`) |
| GET `/announcements/files/{fileId}` | the file itself (PDF, PNG or JPEG), not enveloped |

`category`: General · Policy · Event · Holiday · Safety. `priority`: Normal · Important · Urgent.
A file is `{ id, fileName, contentType, sizeBytes, isCover }`; the cover is a picture shown on top.
