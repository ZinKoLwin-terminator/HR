# Check-in location (geofence): reference

Whether an employee checked in and out at a place of work. The API is the authority
(`api/src/Apex.Hrms.Application/Attendance/Records/PunchGeofence.cs`, `PunchHandler.cs`, `PunchLocationHandlers.cs`,
`api/src/Apex.Hrms.Domain/Organization/BranchGeofence.cs`, `api/src/Apex.Hrms.Domain/Attendance/PunchLocation.cs`).
**The demo build never reads a position** (section 10).

A position is personal data. It is read only where a branch turns the check on, shown only to HR staff and removed after
the retention period.

## 1. Settings per branch (`org.Branch`)

| Field | Rule |
| --- | --- |
| Location check (`GeofenceMode`) | `Off` (default): positions are not read. `Monitor`: positions are checked and logged; nobody is refused. `Enforce`: a check-in outside every allowed site is refused, and a check-in needs the mobile app |
| Latitude / Longitude | Decimal degrees, 6 decimals kept (about 0.1 m); -90 to 90 and -180 to 180. Both or neither; both required unless the check is Off (`Latitude is required.`). They may be kept while the check is Off |
| Allowed radius (metres) | 30 to 5,000, whole metres; default 150 (`Radius must be between 30 and 5000 metres.`) |

Branches are saved with `organization:Create` / `organization:Edit` (`/api/branches`). An update that sends no location
fields keeps the stored ones.

## 2. Which rule applies to a punch

The **employee's own branch** (`hr.Employee.BranchId`) decides:

- Own branch Off (or not found): nothing is checked, no position is kept, no log row is written.
- Own branch Monitor or Enforce: the position may be at any **site**: the own branch, or another **active** branch of the
  **same company** whose check is not Off. Sites without coordinates are ignored. A branch of another company is never a
  site.

**Check-in place per employee (`hr.Employee.AllowAnyLocation`).** HR can let one employee check in from any place (employee
form > Organization assignment > "Check-in place": "Branch rule" or "Any place"). Where the own branch is **Enforce**, such an
employee is judged as under **Monitor**: the position is still asked for and logged (verdict `Outside` etc., accepted), the web
check-in is allowed, and a check-in is never refused for the place. Where the branch is Monitor or Off nothing changes. The
setting is saved with the employment details (`employees:Edit`), is written to the activity feed, and nobody can change it on
their own record (403 `You cannot change your own check-in place.`). Every other employee of the branch keeps the branch rule.

**Check-in permissions per period (`hr.EmployeeCheckInAllowance`).** For a limited time, HR can say where one employee may
check in (employee form > "Check-in permissions" section, saved with the employee background; profile > Background tab). A row
is: branch (empty = any place), from date, to date (both days included), reason (optional, 200 characters), at most 20 rows.
On the days of a row (business date, `Asia/Yangon` unless configured):

- **Any place** (no branch): the employee is judged as under Monitor where the own branch is Enforce, exactly like
  `AllowAnyLocation` but only for those days.
- **A branch**: that branch becomes a site for the day, even when it belongs to another company or has its check off. It
  must be active and have a location (otherwise 400 on `checkInPermissions.N.branchId`). Other branches of the company that
  check locations stay sites as before.
- After the last day the rule of the branch applies again; nothing has to be switched off. The Location Log shows the
  position and the verdict as usual.

It needs `employees:ViewSensitive` to read and `employees:EditSensitive` to change (the same sub-resource as family, work
experience and qualifications: `GET/PUT /api/employees/{id}/background`, one `version` for all four lists), and nobody changes
their own (403). A branch that has permissions cannot be deleted. `PunchGeofence` reads the rows; nothing else does.

Not checked at all: a punch by an account without a linked employee for somebody else, and a check-in the day's record
cannot take anyway (already checked in), which is left to the attendance rules. A day of approved whole-day leave is
refused before the location is looked at.

## 3. How a position is judged

The site the position is inside of (the closest of those), otherwise the closest site. Distance is great-circle
(haversine). The verdict, in this order:

| Verdict | When |
| --- | --- |
| `Web not allowed` | Enforce, a check-in, from the web application |
| `No location` | No position was sent, or there is no site with coordinates |
| `Mock location` | The device flagged the position as simulated (the mobile app; a browser cannot tell) |
| `Low accuracy` | Accuracy unknown, 0, or worse than **100 m** |
| `Inside` / `Outside` | Distance to the site's coordinates within its radius, or not |

## 4. What happens

| | Monitor | Enforce |
| --- | --- | --- |
| Check-in, mobile | Accepted, logged | Accepted only when `Inside`; otherwise refused and the attempt is logged |
| Check-in, web | Accepted, logged | Refused (`Web not allowed`), logged |
| Check-out | Accepted, logged | Accepted, logged (a day is never left open) |

Refusal messages (Validation errors):

- `Check-in at your branch needs the mobile app.`
- `A simulated location cannot be used to check in. Turn it off and try again.`
- `Your location is not precise enough. Move to an open area and try again.`
- `You are about {n} m from {branch}. Check-in is allowed within {radius} m.`
- `Your location is needed to check in. Allow location access and try again.`

A refused attempt saves only its log row; the attendance record does not change. A position outside -90..90 / -180..180 is
refused before anything else (`The location is not valid.`). The channel (Web or Mobile) is set by the host that received
the punch, never by the request; a mobile punch records the source `Mobile` on the attendance record (`CheckInSource` for a
check-in, `CheckOutSource` for a check-out).

## 5. The location log (`att.PunchLocation`)

One row per checked punch attempt, accepted or refused: employee, kind (`CheckIn` / `CheckOut`), channel, time (UTC),
latitude and longitude (6 decimals), accuracy (whole metres, rounded up), closest site and distance (whole metres, empty
without a position), verdict, accepted.

- `GET /api/attendance/punch-locations/query`: needs `attendance:Approve`, and the handler then requires the **All**
  attendance tier (`attendance:Approve` with `employees:Edit`, i.e. HR staff); managers get 403 `Only HR staff can see
  punch locations.` Filters: `employeeId`, `verdict` (the texts above), `accepted`, `dateFrom` / `dateTo` (business dates,
  inclusive), `search` (name or code). Newest first.
- **Retention:** `PunchLocationCleaner` (web API only) removes rows older than `PunchLocations:RetentionDays` (default
  **90**) a minute after start and then daily, in batches of 500. `PunchLocations:CleanerEnabled = false` switches it
  off.
- The mobile API never returns positions: its attendance record leaves the location fields out.

## 6. Telling the client what to do

`GET /api/attendance/punch-location-policy` (`attendance:Create`) returns for the caller's own branch
`{ mode, webCheckInAllowed, maxAccuracyMeters, sites[{ name, radiusMeters }] }`. Sites are named only: where they are
stays on the server. An account without a linked employee always gets `Off`. The mobile API's
`GET /api/v1/attendance/location-policy` returns the same as `required` (Enforce), `optional` (Monitor) or `disabled`.

Both policies also return `places` (`{ branchId, name, anyPlace }`), the places the employee may choose for a check-in
today: the own branch, the branches today's check-in permissions name, and "Any place" (a permission without a branch or
`AllowAnyLocation`). It is empty when there is only the own branch or the check is off. The mobile app shows a box with
these places before a check-in and sends the choice as `place: { branchId } | { anyPlace: true }`.

How a check-in with a `place` is judged: a **branch** (the own one, or one named by today's permissions) is the only site
the position is judged against, and the own branch's mode holds there, even for an employee who may check in from anywhere;
**any place** needs a permission for any place today or `AllowAnyLocation`, is accepted wherever the position is and is
logged (Outside, NoLocation ...). A place the employee may not use today refuses the check-in (`You are not allowed to
check in at that place today. Choose another place.`) and logs the attempt. A check-out ignores `place`. Without a `place`
(older apps, the web) the rules above apply unchanged.

## 7. Punch API

| Route | Permission | Body |
| --- | --- | --- |
| `POST /api/attendance/punches` (web) | `attendance:Create` | `{ employeeId, kind, location?: { latitude, longitude, accuracyMeters, isMocked } }` |
| `POST /api/v1/attendance/check-in`, `/check-out` (mobile) | `attendance:Create` | `{ location?, place?: { branchId } or { anyPlace: true } }` (the server stamps the time) |

## 8. Screens

| Screen | Route | Permission | What it does |
| --- | --- | --- | --- |
| Branch form and detail | Organization > Branches, the company page's branch dialog | `organization:*` | Section "Attendance location": Location check, Allowed radius, Latitude, Longitude, and a map (MapLibre GL JS with OpenFreeMap vector tiles; "Satellite" switches to Esri World Imagery under the street labels; needs internet access). A search bar on the map finds places by name or address (Photon, OpenStreetMap data; suggestions after 3 characters; only the typed text and the map centre are sent, without the app's cookies); choosing a place, clicking the map or dragging the pin fills Latitude and Longitude (6 decimals). "Use my location" takes the browser's position; typed coordinates move the pin; the allowed radius is drawn as a circle; "Clear" empties both. Zoom buttons, fullscreen and a scale bar; Ctrl + scroll (two fingers on a phone) zooms, so the page still scrolls past the map. Without WebGL, or offline, the coordinate fields still work. The detail shows the mode and radius |
| Check In / Out | `/attendance/check-in` | `attendance:Create` to punch | Reads the policy. Off: the browser is never asked for a position. Monitor or Enforce: asks the browser (high accuracy, 10 s timeout); a refusal or timeout sends no position. Enforce: no web check-in button, with "Check-in at your branch needs the mobile app, because your location is checked."; check-out still works |
| Location Log | `/attendance/punch-locations` (sidebar Attendance > Report) | HR tier: `attendance:Approve` with `employees:Edit` (menu, route guard and API alike) | The log with Result and date filters; "Refused" beside refused attempts. "Kept for 90 days unless the server is set otherwise." |

## 9. Edge cases

- GPS is less exact indoors and under metal roofs; a radius of about 150 m suits most sites. In Enforce, an imprecise fix
  (worse than 100 m) is refused even when it would be inside.
- Turning a branch to Enforce stops web check-in for everyone whose own branch it is. Employees of an Off branch are not
  checked even when they punch at a checked site.
- An employee whose own branch is inactive but still has the check on is judged against it.
- The Location Log needs both keys. A manager (`attendance:Approve` without `employees:Edit`) does not see the menu
  item, and the API refuses them too ("Only HR staff can see punch locations.").

## 10. What the demo mock does differently

The mock's punch-location policy is always `Off` with web check-in allowed, so the browser is never asked for a position;
the location log is always empty (`punch-location-mock.service.ts`). Branch location settings can be edited and saved in
the demo but have no effect on punches.

Tests: [TESTING.md](../TESTING.md), "Fines, announcements and check-in location".
