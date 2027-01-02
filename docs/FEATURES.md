# Features and business rules

All rules below are enforced by the **mock services** (the contract-level behaviour a real API should
reproduce) and, where noted, by the UI. Everything is sample data.

## List pages

**Refresh.** Every list, dashboard, calendar and report page has a Refresh icon button (tooltip "Refresh"). On list
pages it is the first of the Export / Import / Print icons in the list toolbar; on dashboards and calendars it sits in
the page header. It reads the page's data again (the rows and the counts or totals shown with them) without reloading
the app, so search, filters, period, page, sort, selection and the open tab stay as they are. While the data loads the
icon turns and further clicks are ignored; the rows already shown stay on screen, and a failed refresh shows the usual
error banner with Try again. Forms, editors, policy settings pages, wizards and record detail pages have no Refresh
button (refreshing there could throw away what is being typed); the payroll period review page is the exception, as
its status is changed by other people.

Most list pages show their counts beside the title (the summary bar). Where a count matches a filter of the page it is
also a **filter shortcut**: choosing it applies the matching filter, choosing it again clears it, and
the chosen count is highlighted while its filter applies. Total clears that filter only; the search and the other filters
stay. On most pages the counts cover the whole list, so with a search the list can show fewer rows than the count.
The Filter drawer stays the main control and the two always agree. Counts that are not shortcuts stay plain text.

| Page                                                                                    | Shortcuts                                                                                     |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Leave applications                                                                      | Total applications (all), Waiting, Approved, Rejected                                         |
| Leave approvals                                                                         | Waiting opens the waiting list; Approved, Rejected, Cancelled open the history filtered to it |
| Attendance adjustments                                                                  | Total requests (all), Waiting                                                                 |
| Overtime                                                                                | Total entries (all), Waiting                                                                  |
| Staff fines                                                                             | Total fines (all), Pending, Approved, In payroll (they switch to the list view)               |
| Overtime policies                                                                       | Total policies (all), Current, Upcoming, Ended                                                |
| Shifts, Rotation patterns                                                               | Total (all), Active, Inactive                                                                 |
| Attendance records                                                                      | Total records (all), Present, Late, Absent; on Late & early: Late arrivals, Early departures  |
| Import history                                                                          | Total imports (all), Completed, With errors, Failed                                           |
| Payroll processing                                                                      | Total periods (all), Draft, Pending approval, Paid                                            |
| Salary structures                                                                       | Total structures (all), Active, Inactive (they switch to the cards)                           |
| Salary components                                                                       | Total components (all), Earnings, Deductions (the Type filter)                                |
| Employees                                                                               | Total employees (all), Active, On probation, Resigned                                         |
| Announcements                                                                           | Total announcements (all), Published, Scheduled, Drafts                                       |
| Evaluation periods                                                                      | Total periods (all), Active, Draft, Completed                                                 |
| KPI categories, KPI templates, Rating bands                                             | Total (all), Active, Inactive                                                                 |
| Leave types, Leave policies                                                             | Total (all), Active, Inactive                                                                 |
| Companies, Branches, Departments, Sections, Positions, Fine types, Grievance categories | Total (all), Active, Inactive                                                                 |

## Dashboard

KPI cards, charts (headcount growth, department split, attendance trend), pending leave requests,
upcoming events, the latest processed payroll summary and a recent-activity feed.

## Organization

Companies → Branches → Departments → Sections → Positions, plus Job Grades (with salary bands) and a
Reporting Structure view: a tree by employee (each employee's manager), by department (company →
department → section → people, most senior first) or by position (job grade → position → people), shown
as a flow chart (boxes joined by lines, top down, with zoom; people without reports are stacked in one
column) or as an indented list, with search, expand/collapse, full screen and "Export image" (a PNG of the
chart as it is open). Hierarchy is validated (a department belongs to a branch of its company,
etc.). Records that are referenced cannot be deleted — deactivate them instead.

## Employees

- **List** with search, filters, sorting and paging; **form** for add/edit with validation (phone,
  age, dates, uniqueness); **profile** with tabs (overview, employment, background, documents,
  history, attendance, leave, salary summary); **documents** library (file name only is stored).
- The profile **Salary** tab is calculated from the employee's current salary assignment.
- **Profile photo** (form section "Profile photo": PNG or JPG up to 1 MB; Change / Remove; without a photo the
  initials show). With the API the photo is uploaded as a file after the employee is saved
  (`POST /api/employees/{id}/photo`, multipart, `employees:Edit` and the caller's scope; removed with
  `DELETE /api/employees/{id}/photo`); the server checks the type by content, the size and at most 4096 × 4096 pixels,
  stores the file outside the database and keeps only its address in `PhotoUrl`. Activity: `Employee "EMP001" photo
changed` / `photo removed`. At most 10 uploads a minute per account (`Employee:PhotoUploadsPerMinute`). The demo build
  keeps the picture in browser storage. Field rules: [FORM-FIELD-REFERENCE.md](FORM-FIELD-REFERENCE.md).
- **Salary payment method** (Bank or Cash) per employee, in the form's **Salary payment** section (default Bank).
  Bank requires bank name, account holder and account number; Cash may leave them empty or keep an account on
  file (all three or none). Bank fields the role cannot see or change (`employees:ViewBank` / `EditBank`) are
  never required. The method is saved with the employee (`employees:Create` / `Edit`), is not personal data and
  shows on the profile overview and print with `employees:View`; the account itself still needs `ViewBank`.
  The employee Excel module has a Payment Method column (not sensitive); the bank columns are no longer required.
- **Who may change the salary payment** (API rules, 403): changing the method of an existing employee (a value
  different from the stored one) needs `employees:EditBank`, and nobody changes the method or the bank account of
  their own employee record, whatever the role ("You cannot change your own payment method." / "You cannot change
  your own bank account."). Sending the unchanged method is always accepted; creating takes any method. The form
  shows the method read-only in those cases, with the reason as its hint, and the bank fields read-only on one's
  own record; the mock mirrors the own-record rules (it has no permission list, so only they show there). The API
  records `Payment method of "EMPxxx" changed to Cash|Bank` and `Bank account of "EMPxxx" updated`. Without
  `employees:ViewBank` the record's masked account number is null, and the profile and print say nothing about
  whether an account exists. UX only in the browser; the server enforces.
- **Employee background** (family members, work experience, qualifications): three repeatable sections
  on the employee form (Family, Work experience, Qualifications, after the data sections and before
  Profile photo) and a read-only **Background** profile tab with one table per list, an empty state per
  list and an "Edit" link to the form for roles with `employees:Edit` and `employees:EditSensitive`.
  Each list holds at most 20 rows; field rules are in
  [FORM-FIELD-REFERENCE.md](FORM-FIELD-REFERENCE.md#employee-background) and the save flow in
  [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md#employee-background).
  - **Who can see it.** It is personal data, and family members are people who are not employees. With
    the API, reading needs `employees:ViewSensitive` and saving `employees:EditSensitive`, limited to
    the employees the role's `SelfService` scope reaches (own record, direct reports or everyone). It is
    left out of the employee list and detail responses, the Excel import and export, the activity text
    (`Employee background "EMP001" updated`, the code only), the mobile API and the `hrms_report`
    reporting login.
  - Nobody can change their own background, whatever the role (the API answers `403`; the form shows it
    read-only). Family members of employees who are Resigned or Terminated are deleted by a daily server job
    365 days after the exit date. Work experience and qualifications are kept.
  - Without `employees:ViewSensitive` the tab shows a locked "Not available" state and the form leaves
    the sections out; without `employees:EditSensitive` the form shows them read-only (editing) or not at
    all (adding). In the mock build this is screen behaviour only and protects nothing.
  - "Dependent" is for information only: payroll does not read it.
  - Work experience is listed newest start date first. With the API, qualifications are listed newest
    year first and family members in the order they were added; the mock keeps the order they were
    saved in.

## Attendance

Overview dashboard, check in/out (simulated in the demo build), records, late & early exceptions, shifts, rotation
patterns, shift assignment, work schedules (weekly grid), overtime requests and attendance adjustments with an
approval workflow. Daily status is derived from shift rules, holidays and approved leave.

**Check-in location (API only).** A branch can turn on a location check (`Off`, `Monitor` or `Enforce`) with its
coordinates and an allowed radius (30 to 5,000 metres). With `Monitor`, punches are checked against the employee's own
branch and the other checking branches of the same company and logged; with `Enforce`, a check-in outside every site is
refused and needs the mobile app. HR sees the **Location log** (`/attendance/punch-locations`); positions are removed after
the retention period. The demo build never reads a position. Reference: [modules/geofence.md](modules/geofence.md).

**Overtime requests.** One per employee and date, not in the future. How short or long a request may be comes from the
employee's overtime policy of that date (15 minutes to 12 hours in the Default policy; a policy can only be stricter), and it
may not overlap a shift the employee works on the day before, the date or the day after (only on a normal working day: no
holiday and no rest day). When the policy pays no overtime to the employee, the form says so and the request can still be
filed. The overtime minutes a check-out leaves on a record start after the policy's punch threshold (30 in the Default
policy); they are shown, never paid.

**Request overtime after a check-out.** When a check-out leaves overtime minutes on the record, Check in / out (and the
employee app) opens the overtime request filled in from the shift end to the check-out; the employee adds a reason and sends
it, or chooses **Not now**. A day whose overtime has no request yet keeps a **Request overtime** action in Recent attendance
and in the record details (in the app: an **OT not requested** chip in the history and a button on the day). Nothing is filed
on its own. Overtime after an overnight shift is dated the next day. The employee's overtime policy
of that date decides when it is offered, on the web and in the app alike (**Request reminders** in the policy form): ask right
after check-out (on), show the button (on), and from how much overtime (15 minutes). Nothing is offered when the policy pays
the employee no overtime or cannot be read.

**Attendance adjustments.** A request corrects one employee's day and is applied to the record when approved (each time
it sets gets the source Manual, and the record is marked adjusted). A day with no punch at all can be corrected too: the
request needs both times and may not fall on approved whole-day leave, and approval opens the day's record with the shift
in force on that date. **Today** the check-out may be left empty (someone who forgot to check in and is still at work):
once the request is approved, the check-out punch completes the day. A day that has a record needs no check-out either:
the form shows the check-out as optional and keeps the recorded one. HR and managers
(`attendance:Approve`) can file a **bulk adjustment**: one date and the same times for up to 200 employees (the check-out
may be left empty for today only). It creates one Pending request per employee, fills only the missing times, and lists
the employees it skipped and why (not employed, on leave, already pending, already complete, already checked in when no
check-out was given). Several pending requests can be approved or rejected at once from the list.

**Attendance records and Late & early.** Records lists the day records (today by default, days
off and holidays hidden) with a Period filter (Today, Last 7 / 14 / 30 days, This month, Last month, or
**Custom range**, which opens a From – To calendar; Late & early opens on the last 14 days and Clear
goes back to the default), department and search filters, status chips with counts, and
10 rows per page. Late & early has two summary cards (late arrivals / early departures, with the
number of people) that switch the view (`?view=early`), delay chips (15 min+, 30 min+, 1 hour+) and
a delay bar per row. A row opens the record dialog: the day on a timeline against the shift, late /
early / overtime minutes, the grace rule, and links to the employee's attendance history and to a
prefilled adjustment request.

**Check-in and check-out sources.** Each time on a record keeps how it was made: `Fingerprint`, `Face`, `Card`,
`Mobile`, `Web`, `Manual` (set by an approved adjustment) or `Import`. The check-in and check-out can differ (for
example a fingerprint in and a mobile out). A punch through the API is Web or Mobile. No device or import is connected
yet; the demo data has device sources. The records table shows the sources under the times (`Fingerprint → Mobile`), the
record dialog shows each one, a Source filter (in every view) keeps the records with either time from that source, and
the Excel export has a Check In Source and a Check Out Source column.

**Rotation patterns (shift rotation, phase 1).** A rotation pattern is a repeating cycle of steps, each a shift or
**Off** (days off) for a number of days, for example `7A7B` (a morning shift for 7 days, then an evening shift for 7
days; a 14-day cycle) or `4ON2OFF` (a shift for 4 days, then 2 days off; a 6-day cycle). Contract: `api/README.md`,
"Shift rotations".

- **Screen** (Attendance > Setup > Rotation Patterns, `/attendance/rotation-patterns`): search by code or name, status
  chips All / Active / Inactive, and a table with the steps as coloured chips (shift code or Off, and the days), the cycle
  length, the status and **In use** (a lock) or "Not used". The menu of a row offers Edit, Copy, Activate or Deactivate
  (`attendance:Edit`) and Delete (`attendance:Delete`; disabled while the pattern is in use). The buttons are hidden
  without the permission; only the API enforces it.
- **Form:** code (1 to 20 upper-case letters, digits and `-`, unique), name (at most 60), colour, Active, and the steps:
  1 to 366 steps, each a shift or Off for 1 to 90 days, at most 366 days in all, with at least one working step. Every
  step shift must be active. Steps can be added, removed and moved up or down. A **4-week preview** (Monday first) shows
  the cycle from a "Cycle starts" date chosen in the preview only; the outlined day is day 1 of the cycle.
- **In use** means that a shift assignment row (past, current or scheduled) names the pattern. Its steps are then locked
  ("Copy the pattern instead"): the form shows them read-only with a **Copy** button. Name, colour and status can still
  change. A pattern in use cannot be deleted: deactivate it. **Copy** opens a new pattern with the same steps, the code
  with `-2` (or the next free number) and the name with " (copy)".
- **What a rotation decides:** on a rotation the cycle alone decides the working days. A working step is a working day on
  any weekday (the shift's own working weekdays are ignored); an Off step is a day off, treated exactly like a weekly day
  off (calendar status Weekend). Holidays of the employee's company still win over a working step. On Work Schedules a
  holiday comes first, then approved leave, then the rotation's step.
- **Not in phase 1:** per-day overrides (swapping a single day), Excel import or export of rotations, and any change in
  the mobile app. The mobile API reuses the work schedule, so an Off step reaches the app as an "Off" day; the app's own
  labels are unchanged. See `docs/FUTURE-TODO.md`.

**Shift assignment (effective-dated).** Each employee has a shift timeline; the current shift is the one in force today.
A timeline row is a fixed shift, a rotation, or "no shift from this date". Contract: `api/README.md`, "Shift assignments
(effective-dated)" and "Shift rotations".

- **Screen** (Attendance > Shift assignment): cards for All employees, each active shift (with its count) and **No shift
  yet** (employees without a shift, highlighted when there are any); each card filters the list. Search, department and
  branch filters. Columns: Employee, Department · Branch, Current shift, **Since** (the day the current shift began, with
  "Moves to {shift} on {date}" under it when a move is scheduled; not sortable) and a Change / Assign menu on each row.
  An employee on a rotation shows the pattern (code and name, with a rotation icon) and "Rotation, cycle from {date}" in
  Current shift; a scheduled rotation shows "Moves to rotation {code · name} on {date} (cycle from {date})".
- **Bulk assign:** select employees (any pages), choose **Shift** or **Rotation**, then an active shift or an active
  rotation pattern (inactive ones are listed but disabled), and **Starts on** (default today, from today up to a year
  ahead). For a rotation, **Cycle starts** is the day the cycle's first step falls on: empty means the start date; it can
  be up to 366 days before the start date, never after it. Two teams on the same pattern with different cycle starts run
  in different phases. When every selected employee is already on (or scheduled for) the chosen pattern with one shared
  cycle start, **Cycle starts** is prefilled with it (moved by whole cycles to the latest valid day on or before the start
  date) and shows "Keeps the current cycle", so assigning the same pattern again keeps the phase and counts as skipped
  instead of restarting the cycle. Today applies at once; a later date schedules the move and the shift changes when that day begins
  in the organization's time zone. The bar previews the selection ("Now: 2 on Warehouse Morning, 1 on no shift · 2
  skipped, already on it") and the button counts only the employees that would change. More than 200 selected disables
  the button with a hint. A refused date or cycle start is shown under its field.
- **Row Change / Assign** always starts today and offers fixed shifts only. On a rotating employee every active shift
  can be chosen, including the rotation's first shift: it ends the rotation today.
- **Outcomes:** Assigned (from today), Scheduled (later date) or Skipped (already on the same target with nothing
  scheduled, or already moving to it on that date). "The same" compares the whole target: kind, shift, pattern and cycle
  start. All or nothing: one bad employee, shift, pattern or date refuses the whole request. The toast says, for example,
  "2 employees move to Warehouse Morning from 1 Dec 2026 · 1 skipped, already on it"; changed rows show "Updated".
- **Representative shift:** an employee on a rotation keeps one shift on the employee record (`Employee.ShiftId`): the
  shift of the pattern's first working step, set when the rotation row is applied. It is not "today's shift". The shift
  cards and their counts, the employee form and the Excel modules read it.
- **Several scheduled moves per employee**, one per date; each lasts until the next one starts. The Since column lists them
  all, and the × beside a move cancels just that one after a confirmation. A new assignment replaces only the move of its
  own date, so a change today (this screen, the employee form, an Excel import) keeps the later moves; the selection bar says
  "1 has a later move that stays". Giving the target that applies anyway from a move's own date cancels that move (this is how
  the moves of many employees are cancelled at once). Exiting an employee cancels all of them. Changing a shift and changing it back on the same day keeps the earlier Since date.
- **A rotation ends only when the next row starts.** There is no end date. A change on the employee form or by an Excel
  import that changes the shift ends a rotation **today** with a fixed row, without a warning; saving the form with the
  shift unchanged keeps the rotation.
- **Work Schedules** looks the shift up day by day from the timeline, so a scheduled move shows from its start date; a
  day with no shift shows "No shift" (no fallback to another shift); a rotation's Off step shows "Off".
- **Which screens follow the timeline:** in the API build, punches, the attendance overview, Work Schedules, overtime
  requests and payroll overtime, late fines and the attendance bonus (and so the absence deduction) work out each day
  from the timeline, rotations included. Attendance adjustments and leave on a day record keep the shift the record was
  opened with and only ask whether the day is a working day. In the demo build, punches, Work Schedules, overtime and the
  attendance bonus do the same; the attendance overview counts the stored records only.
- **Shift delete** is refused while any assignment, past, current or scheduled, or any rotation pattern step names the
  shift. Deactivate it instead.
- **Known limitations:** Excel import has no "Starts on" column (a row that changes the shift applies today and
  keeps the scheduled moves) and the export has no Since or Next columns; rotations cannot be imported or exported (the
  export shows a rotating employee's representative shift); a move applied late (the server was down at midnight) shows
  its intended start date as Since. In the API build the moves are applied by a background job shortly after business
  midnight; the demo build applies due moves whenever the employee data is read. Leave day counts and payroll working
  days still use the business weekend, not the rotation, and the day-off line on Check In / Out reads the representative
  shift's weekdays (`docs/FUTURE-TODO.md`).

## Leave

Leave types, policies (the most specific active policy for an employee's job grade, with minimum service and monthly accrual), balances, applications with
submit → approve/reject workflow, approvals queue and a team calendar. Balances are computed from
policy, accrual and approved leave; working days exclude weekends and holidays.

The applications list has a **Leave dates** filter (All dates, Today, This week, This month, Next
month, Last month, or **Custom range** on a calendar): an application shows when its dates overlap
the range (the same rule as the Excel export's dateFrom / dateTo). Users with
`leave:Approve` open on today's leave; everyone else, and a `?q=` link from the leave balances, opens
on all dates. All dates shows every application, undated drafts included, and an application saved
outside the range switches to All dates so it stays in view. The approvals queue has no date filter.

**Apply cutoff (web and mobile app).** A leave type can limit until when employees submit (`applyCutoffMinutes`: minutes from
the shift start, negative before it, null for no limit, at most 7 days either way; "Employees can apply" on the Leave Type
form). The shift is the one scheduled on the first working day of the leave, rotations and night shifts included; afternoon
leave counts from the second half, and grace minutes do not count. Once the moment has come, leave for that day and for every
earlier day is refused when it is submitted, by the server's clock; approving later is fine, and a draft saved in time does not
help. HR staff (`leave:Approve` with `employees:Edit`) may submit late for someone else, not for themselves; managers may not.
Without a cutoff, the default, past leave is accepted.
The leave form of the mobile app names the deadline, or says that it is too late, before the request is sent
(`GET /api/v1/leave/apply-deadline`).

**Sandwich rule (web and mobile app).** With a rule switched on at Leave → Sandwich Leave
(`/api/sandwich-leave-rules`, changes need `leave:Edit`; one rule for every company plus one per company that differs),
whole-day leave on both sides of a weekend or holiday makes the two days next to it unpaid. Only leave types with
`sandwichRule` count, and leave of `exemptFromDays` working days in a row or more stays paid. The days are worked out when
leave is approved or cancelled, also in leave next to it; a change of the rule does not touch leave approved before. An unpaid
day does not use the balance. Days of a month whose payroll has left Draft never change, and work on the days off keeps the
leave paid. `GET /api/leave-applications/unpaid-days` and `/{id}/unpaid-days` show the days before submitting and approving;
`POST /{id}/waive-unpaid-days` (`leave:Approve`, never for your own leave) keeps days paid with a reason, and
`POST /{id}/refresh-unpaid-days` (the same permission) works them out again. Payroll deducts the unpaid days of its month on
the `UL` line and warns when the rule would decide differently now. Both switches are off by default. This is a sample rule, not legal advice:
check the law before switching it on. On the web the request form and the approval screen name the days first; the details of
approved leave list them, where an approver keeps a day paid or works the days out again. The mobile app shows the same days to
the employee and the manager; changing them is on the web only. The Excel export has Unpaid Days. Reference:
[modules/sandwich-leave.md](modules/sandwich-leave.md).

## Payroll (sample figures only)

- **Salary components** (earning/deduction; fixed, % of basic or % of gross), **salary structures**
  (sets of components) and **employee salaries** (basic salary + structure from an effective date;
  basic must stay inside the job-grade band; a later row revises a salary).
  The Salary components screen has "Try it on a salary" (Gross, Deductions and Net on a sample basic, counting active
  components that are in a structure), a **Used in** column and a details dialog; a component in no structure shows
  "Pay items only", and an inactive one still in a structure is flagged ("Payroll runs skip it until it is turned on
  again."). In the structure form, inactive components are greyed out unless already chosen, and a component used by pay
  items is marked; adding one asks "Add pay item components?", because in a structure its own value is paid every month
  to everyone on it, on top of the pay items.
- **Payroll processing**: create a period (year + month; not in the future; one per month), then
  **Process → Approve → Mark as paid (sample)**. A processed or approved period can be **returned
  to draft** (payslips are removed); paid periods are final. Earlier periods must be finished first.
  Employees without a salary assignment are skipped with a warning. Payslips follow the employee's payment method:
  Cash pays in cash (no warning, even with an account on file); Bank pays into the account when it is usable, otherwise
  in cash with a warning naming the employee by code (no account, or a number that cannot be masked). A **Cash** payslip
  has no bank details ("Payment: Cash" on the payslip) and is left out of the bank transfer file;
  Payroll Review tags them and counts Cash and Bank payslips.
  Returning is refused while another period's payslips hold overtime of this one (return that one first).
- **Overtime policies** (`/payroll/overtime-policies`, `payroll:View`; Add needs `payroll:Create`; Edit, Delete, Revise and
  End need `payroll:Edit`): how overtime is paid, as configuration. Reference:
  [modules/overtime-policy.md](modules/overtime-policy.md).
  - **Who and when:** a company, a job grade, an employment type or everyone, from a first day (with an optional last day).
    For each entry the most specific policy in force on its date is used as a whole (company 4 points, grade 2, type 1).
    Versions of one group never overlap; the group for everyone has no gap and no end. The **Default** policy (everyone, from
    2000-01-01) pays what payroll paid before policies existed.
  - **What it pays:** times the hourly rate, an amount per hour (for example 1,700) or an amount per day, per kind of day
    (normal, rest day, public holiday, company holiday) and per range of minutes; the base, divisor and hours of the hourly
    rate; a night premium on top; pay over midnight by each day's own kind.
  - **Limits:** eligibility and a highest basic salary, shortest and longest request, threshold, rounding, caps per entry,
    week and month, the approved time or at most the punched time, late approvals (not paid with a warning, or paid in the
    next payroll) and the punch threshold of attendance records.
  - **Screen:** tabs All, Current, Upcoming and Ended with counts, search, details in plain words; the form has a live
    example ("What it pays", saves nothing). A policy a payslip used shows as locked and can only be revised from a later
    date or ended. Print prints the list.
- **Pay items** (`/payroll/pay-items`, `payroll:View`; Add needs `payroll:Create`; Edit and Delete need `payroll:Edit`):
  one-off amounts of a month per employee (a difference, an extra allowance, a recovery). An item is employee + year +
  month + salary component + amount (> 0, at most 2 decimals, at most 1,000,000,000) + an internal note (at most 200
  characters, never on the payslip). The component's type gives the sign (Earning adds, Deduction takes off); its own fixed
  or percent value is not used. A difference up or down is two components. One item per employee, month and component
  (enter the sum); the component must be active and the employee employed in that month; nobody changes their own items.
  **Lock:** once the month's payroll period is past Draft its items cannot be added, changed or deleted (return the period
  to draft first; the database refuses changes for Approved and Paid periods too). The screen has a month picker,
  department, component and employee filters, totals per component and a lock banner; Excel module `pay-items`.
  Items the attendance bonus generator made carry a **Generated** badge (`source` `AttendanceBonus`, with the days
  counted); an HR edit turns such an item into a Manual one.
- **Attendance bonus** (sample rules; rule at `/payroll/attendance-bonus`, `payroll:View`, change `payroll:Edit`; API
  `/api/bonus-policies`): one rule for every company plus one per company that differs (the company's own rule wins,
  even inactive; only a company rule can be deleted). A rule is active or not, from a month (`YYYY-MM-01`), paid as an
  active **earning** component, with tiers by days counted (first at 0, ascending, steps of 0.5, amount ≥ 0) and excluded
  job grades. **Days counted** in a month, scheduled working days only (holidays of the company and days the shift, or
  without a shift the business week, does not work never count): approved leave of any type (whole day 1, half day 0.5;
  a half day without a check-in also 0.5 absent), absence (status Absent, no record or no check-in; a check-in without a
  check-out counts as present) and days before joining or after exit. Lateness has no effect. The bonus is the amount of
  the last tier at or below the count (sample rule: 0 days full, 0.5–1 half, 1.5+ nothing).
  **Generate** (Pay Items, "Generate attendance bonus", needs `payroll:Create` and `payroll:Approve`; API
  `POST /api/pay-items/generate-attendance-bonus` `{ year, month, save }`): a preview first, per employee leave / absent /
  not employed / count / bonus / result (New, Updated, Removed, Unchanged, KeptManual, Excluded, Own), then Save. The
  current month is **Provisional** (days from today on count only when on approved leave); a pending leave request or
  attendance adjustment on a counted day marks the row **Disputed** (it counts as absent until decided). Not a future
  month; Save only while the month's payroll period is Draft. Saving writes one item per employee, month and component
  (note "Attendance bonus: N day(s)"), updates or removes earlier generated items, never touches Manual items or the
  caller's own. Known gap: a generated item HR deleted is made again by the next Save (shown as New in the preview).
  Both builds follow the shift timeline day by day, so on a rotation the Off steps are days off and the working steps
  count on any weekday.
- **Absence deduction** (sample rules; rule at `/payroll/absence-deduction`, `payroll:View`, change `payroll:Edit`; API
  `/api/absence-policies`): one rule for every company plus one per company that differs (the company's own rule wins, even
  inactive; only a company rule can be deleted). A rule is active or not, from a month (`YYYY-MM-01`; earlier months are never
  deducted), with a divisor: a fixed number of days (1–31, e.g. 30), the month's working days or its calendar days. Without an
  active rule nothing is deducted. Payroll processing deducts the **absent days** of the attendance bonus count (a scheduled day
  without approved leave and without a check-in 1; a half-day leave without a check-in 0.5; never leave, days outside employment
  or lateness) as the payslip line **ABS "Absence"** = days × basic ÷ divisor, after unpaid leave, capped at the prorated basic.
  Warnings: a month that is not over counts up to yesterday; an absence with a pending leave request or adjustment is still
  deducted and named. A check-in without a check-out on a day before today is paid as worked, and processing warns with the
  employee code and the dates (at most 10), with or without a rule. The page has a "Try it" example. Payroll Review tags
  payslips with an absence deduction.
- **Salary proration** (sample rules; rule at `/payroll/salary-proration`, `payroll:View`, change `payroll:Edit`; API
  `/api/proration-policies`): one rule for every company plus one per company that differs (the company's own rule wins, even
  inactive; only a company rule can be deleted). A rule is active or not, from a month (`YYYY-MM-01`; earlier months use calendar
  days), with a method: **calendar days** (days employed ÷ days of the month, the default without a rule) or a **fixed month**
  of 28–31 days: amount × (fixed days − days not employed) ÷ fixed days, between 0 and the full amount; a full month is always
  paid in full (330,000, employed 5 of 31 days, on 30 days → 44,000), or **days employed ÷ fixed days** ("Days employed ÷
  fixed days", `DaysEmployed`, also 28–31 days): amount × days employed ÷ fixed days, where only the days employed from the
  1st to the fixed-days-th of the month count (on 30 days the 31st never counts), at most the full amount; a full month is
  always paid in full (joined on the 3rd of a 31-day month, on 30 days → 28 ÷ 30). The rule table reads "Part months: days
  employed ÷ 30". Only the basic and Fixed components follow it; their
  payslip lines say "26 of 30 days not employed". Unpaid leave, absence deduction and overtime are unchanged. The page has a
  "Try it" example.
- **Rules table on the per-company rule pages** (Attendance bonus, Absence deduction, Salary proration and the fines
  Fine Policy): every saved rule in one **Rules** table above the form (Applies to, Status, From, Rule), All companies
  first, then each company with its own rule; a rule whose first day is still to come says "not started yet". **Open**
  shows that rule in the form ("Shown below" marks the one open); while the form has unsaved changes the buttons are
  disabled ("Save or reset the form to open another rule."). The note reads "A company without its own rule follows All
  companies.", or "No rule saved yet. Save one below." when there is none. The Rule column reads, for example, "basic ÷ 30
  a day" (absence), "Part months: days employed ÷ 30" (proration), the number of tiers and the highest amount (attendance
  bonus), or the free late days and the staff fine limit (fines).
- **Calculation** (`core/utilities/payroll-calc.ts`): proration by calendar days for joiners and
  leavers (or on the fixed month of the proration rule); allowances; overtime by the overtime policy of each date (Default: 1.5× the hourly rate, basic ÷ (working
  days × 8)); unpaid-leave deduction at the daily rate; absence deduction (`ABS`, when a rule applies); deductions on basic or gross; net = gross − deductions.
  Pay item earnings are added after overtime and before gross (so they raise percent-of-gross deductions); pay item
  deductions come after unpaid leave. Items are not prorated or capped: the run warns when an employee's deductions are
  more than half of gross or net is below zero, and about items of employees who get no payslip. Payslip lines show the
  component's code and name with the basis "Monthly item".
- **Overtime in a run:** approved entries of the period and, when their policy pays them, late approvals of earlier Approved
  or Paid periods (at most 12 months back). An entry is paid on one payslip only. What is not paid (over a cap, not eligible,
  no matching punches, outside the employment, a month without working days, late) is a run warning without amounts.
- **Payslips** are snapshots (later setup changes do not alter them), listed per period and
  viewable/printable. The list opens as a **Sheet** like the payroll spreadsheet (No., ID, name, department, position, basic,
  days employed, unpaid leave days, one column per earning, total before deductions, one column per deduction with absence
  first and advance salary last, total deductions, total after deductions; sortable headers, frozen first columns and a totals
  row; a row opens the payslip; **Export Excel** saves the sheet as shown, filters included, as an .xlsx file) or as
  the paged **Table**; the choice is remembered. Scrollbars are hidden across the app; areas still scroll. **Overtime details** (Payslips and My Payslips) list every entry with its policy, approved and paid
  time, rate, amount before rounding and the reason when less was paid (on the screen only, not printed). **History** shows gross vs net per period with a table alternative.
- **Not included:** real tax, social-security or statutory rules, payment files, bank integration. The overtime policies are
  sample rules too: no jurisdiction has signed them off. No time off instead of overtime pay (comp-off).

## Fines (sample rules, not legal advice)

- **Fine types**: the built-in attendance type and any others HR adds. Payroll deducts a type only once it
  has an approval number and date. What the monthly limit leaves over is dropped or carried over, by type.
- **Fine policy**: tiers by minutes late (fixed, per minute, % of daily pay, pro rata), free days, and
  the monthly limit (up to 100% of basic) for staff (manual) fines of every type together, which late fines do not
  count toward; one rule for every company or per company.
  Off / Preview (only shows) / On.
- **Staff fines**: generate attendance fines for a month (shown first; running it again never doubles them),
  add others, approve one, the selected or all pending, reject, waive, reopen; totals by staff. One person may
  enter and approve a fine, but nobody decides their own. A day with an undecided adjustment is not approved.
- **Payroll** deducts approved fines that are due up to the end of the period, one line per type
  (`FINE-<code>`). Fines of every kind together never take more than gross minus the other deductions, so net pay never
  goes below zero; staff fines also stay within the monthly limit. A payslip whose deductions pass half of gross still gets
  a run warning. Returning the period to draft gives them
  back. A period is not approved while a charged attendance fine is disputed or no longer matches attendance.
- **My fines** (`/my/fines`): every signed-in user sees their own fines, read only; rejected ones are not
  listed, and what a payroll period takes appears once the period is approved.
- **Attendance behind it**: an overnight check-in after midnight belongs to the night it started; an
  adjustment to Present, a day off and approved leave leave no late minutes; after morning leave, late counts
  from the second half of the shift.

## Announcements

- **Announcements** (`/announcements`, announcements permissions): HR writes a plain-text draft (title,
  summary, message, category, priority, pin, "ask people to confirm", expiry) for everybody or for chosen
  companies, branches, departments and people, with up to 5 files (PDF, PNG, JPEG; one picture as the cover).
  Only a draft can be changed or deleted. Approve publishes now or at a set time (the API's publisher runs
  every minute), pins, takes a scheduled one back to a draft, and withdraws. Publishing sends one notification
  to every account the announcement is for, with the status, in one save.
- **Who read it**: per person, when they first opened it and when they confirmed it, with read and confirmed
  counts. The audience is worked out when people read: someone who joins a department later sees it too.
- **My announcements** (`/my/announcements`, the dashboard card and the mobile app): every signed-in user
  reads the ones for them; opening one marks its notification read; "I have read it" confirms it.
- Not yet: push notifications to phones (no push provider is chosen), translations of the text, malware
  scanning of the files (see `MALWARE-SCAN-PLAN.md`).

## Recruitment

- **Job openings**: created as Draft; actions Publish, Put on hold, Resume, Close, Reopen. Closed and
  Filled openings are not editable; an opening with applications cannot be deleted. An opening
  becomes **Filled** automatically when enough candidates are selected and reopens if one drops out.
- **Candidates**: unique email; cannot be deleted while they have applications.
- **Pipeline board**: Applied → Screening → Interview → Selected / Rejected. Rejecting requires a
  reason and cancels scheduled interviews. **Selected** needs a completed interview with a "Hire"
  or "Strong hire" recommendation and a free vacancy. Applications only open for **Open** openings,
  one per candidate per opening.
- **Interviews**: scheduling moves a screened candidate to Interview; an interviewer cannot be
  double-booked; completing needs a score (1–5) and a recommendation; completed interviews cannot be
  deleted; cancelled ones are locked. Record feedback by editing an interview.

## Performance (KPI and employee performance)

Branch `feature/api-kpi` (API and screens) with the database branch `feature/schema-kpi`. The API is the authority
for every rule and score below; the demo build's mock services repeat the rules for display only (see "Demo build"
at the end of this section). Full contract: `api/README.md`, the "HTTP contract (KPI ...)" sections. Customer guide:
[modules/performance.md](modules/performance.md).

**Screens** (sidebar group **Performance**, routes under `/performance`; each route carries its own permission):

| Screen                                                  | Route                              | Permission       | Purpose                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------- | ---------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard                                               | `/performance/dashboard`           | `kpi:View`       | My performance; My team (`kpi:Approve`); HR overview (`kpi:Approve` with `employees:Edit`). `/performance` opens the first Performance screen the role may see                                                                                                                                                                                                     |
| My KPIs                                                 | `/performance/my-kpis`, `/:id`     | `kpi:View`       | The caller's own scorecards (never one in Planning); enter results, attach evidence, submit, read the outcome                                                                                                                                                                                                                                                      |
| Reviews                                                 | `/performance/reviews`, `/:id`     | `kpi:Approve`    | KPI reviews in two tabs, Waiting for me (oldest submission first, with how long each waited) and Reviewed (the caller's decisions, latest first), and the review screen (score and dates, one card per KPI with the result, evidence, achievement and 1–5 rating, overall review, history) with Approve / Return / Reject dialogs that say what each decision does |
| Reports                                                 | `/performance/reports`             | `kpi:View`       | Summary by period, employee history, department, ranking, KPI achievement, target vs actual; Excel export and print                                                                                                                                                                                                                                                |
| Assignments                                             | `/performance/assignments`, `/:id` | `kpi-setup:View` | Assign KPIs to one employee or in bulk, edit the plan, finalize it                                                                                                                                                                                                                                                                                                 |
| Templates, Categories, Evaluation Periods, Rating Bands | `/performance/templates` etc.      | `kpi-setup:View` | HR setup; Create, Edit and Delete need the matching `kpi-setup` action                                                                                                                                                                                                                                                                                             |

**Roles** (starter grants of the database post-deployment script, mirrored in the mock):

| Role                                 | Grants                                                              | In practice                                                               |
| ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| HR Administrator                     | everything                                                          | HR tier (has `employees:Edit` and `kpi:Approve`)                          |
| HR Officer                           | `kpi-setup` View, Create, Edit, Delete; `kpi` View, Create, Approve | HR tier: setup, every scorecard, the HR dashboard and the HR final review |
| Department Manager                   | `kpi` View, Create, Approve                                         | Team tier: own, direct reports' and the scorecards naming them reviewer   |
| Employee, Payroll Officer, Recruiter | `kpi` View, Create                                                  | Own tier: own results and submission                                      |
| Auditor (inactive)                   | `kpi-setup` View; `kpi` View                                        | Read only                                                                 |

The HR tier is `kpi:Approve` **together with** `employees:Edit`, as for leave and attendance: granting both to a role
also grants the KPI HR rights. Give `employees:Edit` only to HR staff.

**Setup.**

- **Categories** (code, name) and **rating bands** (label, minimum score; a score gets the label of the highest band
  it reaches). Default bands: Outstanding 90, Exceeds Expectations 75, Meets Expectations 60, Needs Improvement 40,
  Unsatisfactory 0.
- **Templates**: measurement type (Number, Percentage, Currency, Hours, Rating, Boolean), direction, scoring method,
  default target and weight, optional range, rating scale and achievement cap, frequency, optional department. A
  template with assigned KPIs cannot be deleted; deactivate it instead.
- **Evaluation periods**: per company, Monthly, Quarterly, Half-Yearly, Yearly or Custom. Draft → Active → Completed →
  Closed (final), each by command. Two periods of the same type in one company cannot share a day. Active: only the
  name and the submission due date can change; Completed and Closed: no edit. A period cannot be closed while a
  scorecard is in review or returned. "Requires HR final review" decides whether approval finalizes at once.

**Assignment and plan (HR).** A scorecard is one employee's KPI plan and result for one period (one per employee and
period). Assigning copies the template's code, name, rules, target and weight into the scorecard, so a later template
edit never changes it; the employee's company, branch, department and position are copied too, so reports keep the
department the employee was in during the period. The screen has one Assign KPIs dialog for one employee or everyone
in a department: in a department it lists the people, strikes through (and skips) those who already have a scorecard
for the period, sends the others by id through bulk assignment (at most 500 employees; the API also takes department,
branch, position and job-grade filters) and lists anyone the server skipped with the reason. At exactly 100% it can
finalize the new plans straight away. The list shows one period at a time, with a card per status that filters it;
the plan page shows the workflow steps, a banner per status, weights editable in the table, add-a-KPI chips, the
overall score on the rating scale and the history as a timeline.
Finalizing the plan needs weights of exactly 100% and sets the reviewer to the employee's **current** manager (none
when the employee has no manager: then only the HR tier can review). **Nobody plans their own scorecard**: the API
refuses it (409 "You cannot plan your own scorecard.") and bulk assignment skips that employee; another HR user plans
the HR person's scorecard.

**Workflow.**

```
Planning --finalize plan (HR)--> Draft --submit--> Submitted --start review--> Under Review
Submitted / Resubmitted / Under Review --approve--> Approved (only when the period requires an HR final review) --finalize (HR)--> Finalized
Submitted / Resubmitted / Under Review --approve, no HR review--> Finalized
Submitted / Resubmitted / Under Review / Approved --return (reason)--> Returned --submit--> Resubmitted
Submitted / Resubmitted / Under Review / Approved --reject (reason)--> Rejected (final)
```

- The employee enters results, changes evidence and submits while the period is Active. A Returned scorecard may also
  do all three while the period is Completed (a reviewer may return it then, and it must not be stuck); a Draft one
  needs Active. Every KPI needs a result to submit. Results are read-only after submitting.
- The reviewer (or the HR tier) can save ratings 1 to 5 and comments as a draft, then approve, return or reject.
  Return and reject need a reason. Returning clears the score and the whole review draft (the overall and per-KPI
  ratings and comments, and the HR comment), so the resubmitted results are reviewed afresh; the reason stays in the
  history. Review steps need an Active or Completed period, and the review queue lists only those periods.
- A period cannot be closed while a scorecard is Submitted, Resubmitted, Under Review, Approved or Returned:
  `Period "{name}" still has {N} scorecard(s) in review or returned to the employee. Finish them before closing.`
- Nobody reviews their own scorecard (409). The HR final review is HR tier only, and never by the person who
  recorded the manager-stage approval (409).
- Every step appends to the review history (actor, comment, score at the time). The history is append-only: the
  API's database account cannot update or delete it.
- One `rowVersion` guards the whole scorecard: two writes on the same version give one success and one 409.

**Calculation** (`KpiCalculator` in `api/src/Apex.Hrms.Domain/Performance`, the only authority for official scores;
the demo mirror is `ui/src/app/core/utilities/kpi-calculation.ts`):

| Rule                                           | Achievement %                                                                          |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| Higher Is Better (Direct or Capped Percentage) | actual ÷ target × 100 (0 for an actual of 0 or less)                                   |
| Lower Is Better (needs a cap)                  | target ÷ actual × 100; an actual of 0 scores the cap; a negative actual is refused     |
| Exact Target                                   | 100 − (difference from the target ÷ target × 100)                                      |
| Range Based (method and direction together)    | 100 inside the range; below it actual ÷ minimum × 100; above it maximum ÷ actual × 100 |
| Rating Based (Rating measurement)              | actual ÷ maximum rating × 100 (actual 0 to the maximum)                                |
| Boolean (Boolean measurement)                  | 0 → 0, 1 → 100 (nothing else accepted)                                                 |

- Then, in this order: never below 0, at most the template's cap (Capped Percentage; 1 to 500), at most the safety
  ceiling of **1000%** (so an uncapped Direct Percentage stays in range), rounded to **2 decimals, half away from
  zero**.
- Weighted score = achievement × weight ÷ 100, rounded the same way; overall score = the sum of the weighted scores,
  rounded. Weights are above 0, at most 100, at most 2 decimals, and add up to exactly 100.
- Decimal arithmetic only (no floating point on the server). The score is calculated at submit and again at approve,
  from the stored results, and stored with **Calculation Version 1**: changing a formula or the rounding means a new
  version, so a stored score stays explainable.
- Template rules (`KpiRule`, the same as the database CHECK constraints): Rating Based goes with the Rating
  measurement, Boolean with Boolean, Range Based method with the Range Based direction; Capped Percentage and **Lower
  Is Better require a cap**; Direct Percentage has none; the target is above 0 for Higher Is Better and Exact Target.
- Golden cases shared by the API tests and the Vitest unit tests: `docs/test-data/kpi-calculation-cases.json` (single
  achievements) and `docs/test-data/kpi-scorecard-cases.json` (whole scorecards, weights, rating labels and the
  dashboard figures; in the UI run by `core/utilities/kpi-scorecard-cases.spec.ts`).

**Who sees what** (row scope, applied in the query: a scorecard outside it is 404 and absent from every list,
report, dashboard and export):

- **Own** (anyone else): their own scorecards, never one in Planning (HR's targets are still being prepared).
- **Team** (`kpi:Approve` without `employees:Edit`): own, direct reports' and every scorecard naming them reviewer.
  The reviewer is fixed when the plan is finalized, so it stays after a transfer; a new manager sees the scorecard
  but cannot review it.
- **All** (HR tier): every scorecard.
- **Review visibility for the scorecard's own employee:** the manager rating and comments (scorecard and KPI) only
  once the scorecard is Finalized or Rejected (not while Approved: HR can still return it); the HR comment only once
  Finalized; the reason of a Return or Reject always; the other history comments once Finalized or Rejected. The
  history entries themselves are never hidden. Reviewers, managers and HR read everything their scope allows.
- Activity entries (category `performance`) name the employee by code and the period only, never a comment, a
  result or a file name, and never tell a review decision apart.

**Evidence files.**

_Why evidence files?_ A KPI result is a number the employee types. Evidence lets the reviewer verify a reported
actual result, for example a sales report, a training certificate or a signed delivery note, instead of trusting the
typed number. It also gives HR an audit trail if a result is disputed later. Evidence does not change the score and is
not a workflow step.

- Only the scorecard's own employee adds or removes files, while the scorecard is Draft or Returned and the period
  allows results. The employee, the reviewer and manager, and HR download them (always as a download, never shown
  inline).
- Allowed: PDF, PNG, JPEG, Word (.docx) and Excel (.xlsx), **decided by the file's content**, with an extension that
  agrees; at most **10 MB** per file and **5 files per KPI**; at most **10 uploads per minute per account**
  (`Kpi:EvidenceUploadsPerMinute`). The file name is cleaned and only displayed.
- The database keeps metadata only; the files live in the evidence folder (`Kpi:EvidenceFolder`, see
  [DEPLOYMENT.md](DEPLOYMENT.md)). **There is no virus or malware scan** yet.

**Dashboards and reports.** Read-only server figures over the caller's scope. Average score counts **Finalized**
scorecards only (Rejected and in-progress never count; "—" when there is none). Completion rate = Finalized ÷ every
scorecard past Planning. Ranking uses standard competition ranks (90, 90, 80 → 1, 1, 3). "Requiring attention" is a
Finalized score below the lowest active band of at least 60 (or 60). The manager dashboard lists at most 200 team
scorecards, by employee code; when there are more it says so and links to KPI Reports, and its figures still count
all of them. Excel export: three export-only modules (see
[EXCEL-IMPORT-EXPORT.md](EXCEL-IMPORT-EXPORT.md)); PDF is the browser's print of the report.

**Demo build (mock).** Sample data only, and nothing is security:

- HR, manager and own are decided from the **role names** of the simulated session (HR Administrator and HR Officer
  see everything, Department Manager sees the team), not from the `kpi:Approve` and `employees:Edit` keys; the mock
  services check no `kpi-setup` or `kpi` permission. The sidebar and route guards follow the session's permission
  keys, as in API mode.
- Evidence files are held **in memory** and lost on reload; no virus scan and no upload rate limit.
- Otherwise the mock repeats the API's rules and messages: nobody plans their own scorecard, the review visibility
  rule (`core/utilities/kpi-review-visibility.ts`), the "was reviewed" activity wording, the Completed-period rule for
  Returned scorecards, the close check, Return clearing the review draft and the manager dashboard's 200-row list.
- The figures use the same formulas and golden cases; with the API on, the server calculates them.

## Grievances (employee grievance cases)

Branches `feature/grievance` (screens), `feature/api-grievance` (API) and the database branch `feature/schema-grievance`
(schema `grv`); none is on `main`. The API is the authority for scope, redaction, the state machine, files and figures;
the demo build's mock services repeat the rules for display only and protect nothing (see "Demo build" at the end of this
section). Full contract: `api/README.md`, "HTTP contract (grievances)". Customer guide (Burmese):
[modules/grievance.md](modules/grievance.md).

**Screens** (sidebar group **Grievances**, routes under `/grievances`; each route carries its own permission, and
`/grievances` opens the first screen the role may see):

| Screen                    | Route                                | Permission                                                   | Purpose                                                                                                                                                            |
| ------------------------- | ------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Overview                  | `/grievances/overview`               | `grievance:View`                                             | Counts of the caller's own cases, unread updates, latest changes, "New grievance"                                                                                  |
| My Grievances             | `/grievances/my`, `/my/:id`          | `grievance:View`                                             | Own cases including drafts; timeline, messages with HR, shared files, the resolution when shared                                                                   |
| New grievance, Edit draft | `/grievances/my/new`, `/my/:id/edit` | `grievance:Create`                                           | The submission form (unsaved-changes guard)                                                                                                                        |
| Dashboard                 | `/grievances/dashboard`              | `grievance-management:View`                                  | HR figures and charts                                                                                                                                              |
| Case Management           | `/grievances/cases`, `/:id`          | `grievance-management:View`                                  | Every submitted case; triage, assignment, corrective actions, every command                                                                                        |
| Record grievance          | `/grievances/cases/new`              | `grievance-management:Create`                                | HR files a grievance an employee raised in person, by phone, email or letter, in that employee's name ("Record grievance" on the case list; unsaved-changes guard) |
| Investigations            | `/grievances/investigations`, `/:id` | `grievance-investigation:View`                               | Cases with the caller's active assignment                                                                                                                          |
| Reviews                   | `/grievances/reviews`, `/:id`        | `grievance-review:View`                                      | Escalated cases and proposals to decide                                                                                                                            |
| Review Summary            | `/grievances/review-summary`         | `grievance-review:View`                                      | Review-queue figures and the summary (aggregates only, no case list, no names)                                                                                     |
| Reports                   | `/grievances/reports`                | `grievance-management:View`                                  | Case report, Excel export, print                                                                                                                                   |
| Access log                | `/grievances/access-log`             | `grievance-management:View` and the HR Administrator role    | Module-wide access log; linked from Reports, not in the sidebar                                                                                                    |
| Categories                | `/grievances/categories`             | `grievance-management:View` (Create, Edit, Delete to change) | Code, name, anonymity allowed, default target days, sort order, status                                                                                             |

**Permissions** (four modules; starter grants of the post-deployment script, mirrored in the mock):

| Module                    | Actions                    | Scope                                                                                               | Starter grants                                                       |
| ------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `grievance`               | View, Create               | The caller's own cases (drafts included), named or anonymous                                        | Employee, HR Officer, Department Manager, Payroll Officer, Recruiter |
| `grievance-investigation` | View, Edit                 | Cases with an active assignment of the caller's employee; not drafts, not archived                  | HR Officer                                                           |
| `grievance-management`    | View, Create, Edit, Delete | Every non-draft case (archived only with the Archived filter); categories; Delete archives          | None (HR Administrator only)                                         |
| `grievance-review`        | View, Approve              | Escalated open cases, pending proposals, and proposals the caller decided (read only); not archived | None (an HR Administrator grants it in Settings)                     |

- HR Administrator holds every grievance grant. The Auditor role has none.
- **Every case-team tier silently leaves out a case the caller submitted (named or anonymous) and a case whose subject
  employee is the caller**: it is not listed and opening it is `404`.
- The built-in administrator (no linked employee) cannot raise a grievance or be assigned (`403`).

**Workflow** (`GrievanceCaseWorkflow` in the API, `core/utilities/grievance-workflow.ts` in the UI; both run the golden
file `docs/test-data/grievance-transition-cases.json`):

| From                                                      | Action                                                                                      | To                                                  | Who                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Draft                                                     | Submit (declaration required; anonymous only if the category allows it)                     | Submitted (number `GRV-yyyy-nnnnn`, UTC year)       | Owner, `grievance:Create`                                                            |
| Submitted                                                 | Acknowledge (priority and target date; Critical escalates at once and alerts the reviewers) | Acknowledged                                        | Management Edit                                                                      |
| Acknowledged, Reopened                                    | Start review                                                                                | Under Review                                        | Management Edit                                                                      |
| Acknowledged, Under Review, Reopened                      | Assign a Lead                                                                               | Assigned                                            | Management Edit                                                                      |
| Assigned, Under Investigation, Awaiting Employee Response | Replace the Lead (reason required)                                                          | unchanged                                           | Management Edit                                                                      |
| Any open status after Submitted                           | Add a Member, remove a Member (the Lead is only replaced)                                   | unchanged                                           | Management Edit                                                                      |
| Assigned                                                  | Start investigation                                                                         | Under Investigation                                 | Assigned investigator Edit or Management Edit                                        |
| Under Review, Assigned, Under Investigation               | Request information (stores the return status)                                              | Awaiting Employee Response                          | Management Edit or assigned investigator Edit                                        |
| Awaiting Employee Response                                | Respond (the submitter's message)                                                           | The stored return status                            | Owner                                                                                |
| Under Investigation                                       | Propose resolution                                                                          | Resolution Proposed                                 | Lead investigator Edit                                                               |
| Under Review                                              | Propose resolution                                                                          | Resolution Proposed                                 | Management Edit                                                                      |
| Resolution Proposed                                       | Approve (choose whether the employee sees the summary)                                      | Resolved                                            | `grievance-review:Approve`; not the proposer, not an active investigator of the case |
| Resolution Proposed                                       | Send back (reason)                                                                          | Under Investigation, or Under Review without a Lead | As approve                                                                           |
| Submitted, Acknowledged, Under Review                     | Reject (reason)                                                                             | Rejected                                            | Management Edit                                                                      |
| Resolved                                                  | Close                                                                                       | Closed                                              | Management Edit                                                                      |
| Resolved, Rejected                                        | Reopen (reason)                                                                             | Reopened                                            | Management Edit                                                                      |
| Closed                                                    | Reopen (reason)                                                                             | Reopened                                            | Management Edit **and** `grievance-review:Approve`                                   |
| Any open status                                           | Escalate (reason; once, never cleared)                                                      | unchanged                                           | Management Edit or assigned investigator Edit                                        |
| Closed, Rejected, not on legal hold                       | Archive                                                                                     | unchanged, archive date set                         | Management Delete                                                                    |

- Every step appends to `grv.StatusHistory`. Errors: malformed `rowVersion` `400`, outside the caller's scope `404`,
  wrong actor `403`, wrong status or stale `rowVersion` `409`. One `rowVersion` guards the case.
- Overdue = open and the target date before today (business time zone), computed when read. The target date keeps
  running while the case awaits the employee. There is no employee withdraw in v1: only a draft can be deleted.
- The submitter's timeline shows every status change except the proposal loop (propose, send back); assign, unassign,
  escalate and archive stay internal.
- Messages: the submitter and the case team may write on any submitted case that is not Closed or archived (Rejected and
  Resolved included). While the case awaits the employee, the submitter's message is the response.
- Submit validates the draft before a case number is taken from the sequence. Acknowledging as Critical escalates the
  case once; it is never escalated twice.
- **Reopen ends every active assignment** (hidden "Case reopened" unassign entries, not on the submitter's timeline);
  HR assigns a Lead again, and may choose the same person.

**Submission form.** A draft needs an active category and a subject; submitting also needs a subject of 5 to 200
characters, a description of 20 to 4000, the declaration, and asks for confirmation. Incident date not after today;
location and involved person at most 200 characters; involved department optional. At most **5 open drafts** per
employee. **Named or anonymous is fixed when the draft is first saved** (`PUT` with another `isAnonymous` is a `400`: start
a new draft); a category change must still allow the draft's anonymity. Submitting copies a named submitter's company,
branch, department and position; an anonymous case keeps no placement.

**Recording a grievance for an employee (HR intake).** `POST /api/grievances/cases` (201, `grievance-management:Create`,
body `GrievanceIntakeRequest`, answer `GrievanceCaseDetail`; contract `GrievanceCaseDataService.recordForEmployee`).
HR records a grievance an employee raised outside the system. The result is a **Submitted, named** case (never
anonymous) whose submitter is that employee: it appears in their My Grievances (unread) and in Case Management. Case
number, submission and declaration time are set now, and the placement is copied from the employee as a named submit
does. One history row: `Submit`, Draft to Submitted, by the HR user (role `Management`), reason `Recorded by HR on
behalf of the employee (received in person | by phone | by email | by letter | another way).`, visible to the
submitter (their timeline shows "HR team"). Access log `StatusChange` with detail `intake:Draft>Submitted`.
Validation (`400` with field errors): `employeeId` a current employee ("Choose an active employee.") and not the
caller's own ("Use My Grievances to raise your own grievance."); an active category ("Choose an active category.");
subject 5 to 200 and description 20 to 4000 after trimming; incident date not after today; location and involved
person at most 200; involved department, when given, active ("Choose an active department."); `receivedVia` one of
`InPerson`, `Phone`, `Email`, `Letter`, `Other` ("Choose how the grievance was received."); `declarationAccepted` true
("Confirm that the employee gave this account and agreed that HR records it."). The form loads its categories and
departments from `GET /options` (`grievance:View` **or** `grievance-management:Create`) and its employee picker from
`GET /employees` (management Edit **or** Create). No files on the form: they are added from the case afterwards.

**Anonymity (keyed pseudonym).** An anonymous case stores `HMACSHA256(Grievance:PseudonymKey,
"apex-hrms:grievance-submitter:<employee id>")` in `grv.CaseSubmitter.SubmitterPseudonym`, never the employee id; the
key is not in the database. "My grievances" matches the caller's employee id or their pseudonym. The category
**Salary and Compensation Issues** (`COMPENSATION`) does not allow anonymity; every category has the switch. There is no
legal-disclosure route in v1.

- The case team sees `submitter: null`, the label "Anonymous", department "Not disclosed", and "Anonymous submitter" in
  history and messages, with no ids. A submitter (named or anonymous) is never stored with a user or employee id in
  history, messages, files or the access log; on a named case the case team sees the name resolved from
  `grv.CaseSubmitter`.
- Anonymous submitters get no notification (they see an unread badge from `LastSubmitterUpdateAtUtc` against
  `SubmitterSeenAtUtc`, which lives in `grv.CaseSubmitter` so reading never changes the case row).
- Files uploaded by an anonymous submitter lose their identifying metadata before storage: DOCX/XLSX document
  properties, JPEG EXIF, XMP, IPTC and comments, PNG text, EXIF and time chunks. A file that cannot be followed is
  refused. **PDFs are stored as sent**; the form warns about this.
- Assigning the subject, or the submitter of a **named** case, as investigator is a `400` on `investigatorEmployeeId`
  with one generic conflict-of-interest message (logged as AccessRefused). The submitter of an anonymous case is never
  checked (a refusal would reveal them); they simply get `404` when opening it.
- **Residual risks** (stated in the form and the in-app guide): timing of submissions and replies (and the database-wide
  `RowVersion` counter), writing style, PDF metadata, file names, the facts in a small department, count differencing
  (totals are the same for everyone, but lists, the case report and recent activity leave out the caller's subject
  cases), database-level linkability through parameter-capturing traces, and loss or change of the key (anonymous cases
  are then cut off from their submitters for good).

**Who sees what in a case.** Management: everything. Investigator: no corrective actions, no Restricted files.
Reviewer-only caller: Finding and Recommendation notes, Shared files and the proposal only; no messages, corrective
actions, assignment or escalation reasons, or information-request text in the history. The submitter: their timeline,
messages, Shared files, the rejection reason, and the resolution summary only when Resolved or Closed and the reviewer
shared it; never notes, corrective actions, priority, assignments, case-team files or a case-team name ("HR team").

**Files.** PDF, PNG, JPEG, DOCX and XLSX, decided by content; at most **10 MB** per file; **10 submitter files** and
**20 case-team files** per case (separate counts); **100 MB per submitter account per day**
(`Grievance:SubmitterDailyUploadBytes`); **10 uploads per minute per account** (`Grievance:FileUploadsPerMinute`).
Visibility: Shared (submitter and case team), CaseTeam (management and assigned investigators), Restricted (management
only). Submitter uploads are always Shared and never change the case row. The submitter adds files to a draft or an
open case; the case team to an open case only (never Resolved, Rejected, Closed or archived). **There is no virus or
malware scan.**

**Access log and notifications.**

- `grv.AuditLog` (append-only) records case-team views, history reads, downloads, uploads, exports, assignment changes,
  status changes, triage, notes, messages, corrective actions and refused access, with codes and ids only. A submitter's
  own reads and anything done to a draft are never logged; a submitter's actions on a submitted case are logged without
  a user id. The case log and the module-wide log need `grievance-management:View` **and** the HR Administrator role.
- No `app.ActivityLog` entries: the company-wide activity feed never mentions grievances.
- Notifications are in-app only (no email): title `Grievance GRV-…`, text `Grievance GRV-…: <event>.`, never a category,
  subject or name. The mock now sends exactly the same ones.

  | Event                                                                                  | Recipients                                                                                                           |
  | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | "a new grievance was submitted"                                                        | Holders of `grievance-management:View`                                                                               |
  | "a grievance was recorded by HR"                                                       | Holders of `grievance-management:View`, except the HR user who recorded it                                           |
  | "HR recorded a grievance for you"                                                      | The employee HR recorded it for (links `/grievances/my/{id}`)                                                        |
  | "the employee responded"                                                               | Holders of `grievance-management:View`, and the case's active investigators (link `/grievances/investigations/{id}`) |
  | "you were assigned to investigate it"                                                  | The assigned investigator                                                                                            |
  | "a resolution was proposed"; "it was escalated as urgent" (immediate escalations only) | Holders of `grievance-review:Approve`                                                                                |
  | "there is an update on your grievance"                                                 | A **named** submitter, on any history step they can see, an HR message or a Shared file                              |

  Never the anonymous submitter (unread badge only), never the subject employee; an event caused by the case team
  leaves out the actor.

**Retention.** Close and reject set `RetentionUntil` to that date plus `Grievance:RetentionYears` (default 7); reopening
clears it. Archive is a soft delete of a Closed or Rejected case; an archived case is read-only. A case on legal hold
(set in triage) cannot be archived. There is no purge in v1.

**Triage** (management Edit): category (an anonymous case only to a category that allows anonymity), priority, target
date (not before today), subject employee (a picker of at most 20 current employees; an employee who is an active
assignee of the case is refused), involved department and legal hold (required in the request). On a case that is no
longer open only the legal hold may change. Raising an open case to Critical escalates it.

**Dashboards and reports.** Aggregates count every non-draft case, archived included, and are **the same for every
viewer** (they do not leave out the caller's own or subject cases). Resolution rate = (Resolved + Closed) ÷ (counted −
Rejected) × 100, 2 decimals; average resolution days over cases now Resolved or Closed, 1 decimal. Departments are those
copied at submission; anonymous is "Not disclosed"; departments with fewer than 3 cases merge into "Other /
suppressed". Monthly trend: the last 12 months. Recent activity: the 10 latest steps, case numbers only, without the
caller's subject cases. The case report filters submission dates, department, category, status, priority,
investigator, days to resolve and overdue; its rows leave out the caller's subject cases. The summary (management or
review View) has no department filter. Excel: export-only `grievance-cases` (see
[EXCEL-IMPORT-EXPORT.md](EXCEL-IMPORT-EXPORT.md)); PDF is the browser's print of the loaded report page.

**Demo build (mock).** Sample data only, and nothing is security:

- The tiers come from the simulated session's role grants in Settings > Permissions; nothing outside the grievance
  mocks honours them. The pseudonym is a fixed-key FNV-1a hash anyone can recompute from the bundle.
- Files are held in memory and lost on reload; no metadata removal, no upload rate limit (the daily quota is simulated
  in memory), no virus scan.
- Otherwise the mock repeats the API's checks in the API's order, the redaction, the state machine (same golden file),
  the access log and the same per-recipient notifications. See [MOCK-DATA-AND-SERVICES.md](MOCK-DATA-AND-SERVICES.md).

## Settings (UI simulation)

- **General settings**: organization name, contact email, time zone, date format, currency, fiscal
  year start, notification toggles. Saved in memory; other screens do not read them.
- **Users**: linked to one employee (name/email copied from the employee); statuses Active,
  Inactive, Locked ("Unlock account"); you cannot delete or demote your own account.
- **Roles**: built-in roles cannot be renamed or deleted; roles with users cannot be deleted; a role
  with active users cannot be deactivated.
- **Permissions**: module × action matrix per role. Employees also has View/Edit sensitive (personal
  data), View/Edit bank (salary bank account; Edit bank also changes the payment method) and View/Edit
  blacklist (do-not-rehire list), explained under the table. Granting anything grants View; removing
  View clears the module; an Edit (sensitive, bank, blacklist) brings its View along and removing that
  View removes the Edit. An Edit grant needs its View pair (EditSensitive → ViewSensitive, EditBank →
  ViewBank, EditBlacklist → ViewBlacklist): the API and the mock refuse such a save ("Employees: View
  sensitive is required to grant Edit sensitive."). HR Administrator is read-only.
  **In the demo build nothing is enforced anywhere.**

## Data Exchange (Excel import and export)

Import wizard (template → upload → columns → review → confirm → result), import history with problem
details and a downloadable validation report, and an Export dialog on lists. **Implemented for**
employees, companies, branches, departments, job grades, positions, leave balances, shift assignments,
salary assignments and monthly pay items, in the demo build and in the API. The KPI reports offer three export-only modules (`kpi-scorecards`,
`kpi-ranking`, `kpi-target-vs-actual`), and the grievance report one (`grievance-cases`), in the demo build too. See [EXCEL-IMPORT-EXPORT.md](EXCEL-IMPORT-EXPORT.md) for the
rules (strategies, all-or-nothing vs partial, formula safety, limits).
