# Fines: reference

How fines are set up, made, decided and deducted. The API (`api/src/Apex.Hrms.Domain/Payroll/Fine*.cs`,
`LateFineRules.cs`, `api/src/Apex.Hrms.Application/Payroll/Fines`) is the authority; the demo mock
(`ui/src/app/mock-services/payroll/fine-mock.services.ts`) repeats the rules with the same arithmetic
(`ui/src/app/core/utilities/fines.ts`, the twin of `LateFineRules`).

**Sample rules only, not legal advice.** No jurisdiction has signed these rules or amounts off. Deducting fines from wages
is regulated in many places: get legal advice before turning fines on. Payroll deducts a fine type only once someone has
entered the labour department's approval number and date for it.

## 1. Tables (schema `pay`)

| Table | Holds |
| --- | --- |
| `FineType` | Kinds of fine. Exactly one has `Kind = 'Attendance'` (fed by the attendance rule); the others are `Manual` (entered by HR) |
| `FinePolicy` | The attendance rule: one for every company (`CompanyId` NULL) and at most one per company |
| `FinePolicyTier` | Tiers of a rule, keyed by (rule, `FromMinutes`); removed with the rule |
| `Fine` | One fine of one employee. Attendance fines carry `LateMinutes` and `RuleText`; manual fines carry a `Reason` |
| `FineCharge` | What a payslip took of a fine (`Amount`) and what the monthly limit dropped (`DroppedAmount`). Removed with the payslip |

Constraints worth knowing: one attendance fine per employee and day (`UQ_Fine_EmployeeId_Date_Attendance`); a fine
amount is above 0; a decided fine records who decided, when, and (except Approved) why; a type's approval number and
date are both set or both empty; a rule that is `On` must have a monthly limit. Trigger
`pay.TR_FineCharge_PaidRunIsFinal` refuses any change to the charges of an Approved or Paid run: `Fines of an approved or
paid payroll run are locked.` `pay.PayslipLine.Code` carries the fine lines as `FINE-<type code>`.

Post-deployment (`HR DBPJ/Scripts/Post-Deployment/Script.PostDeployment.sql`) adds, only when missing:

- the attendance type `LATE` "Late fine", with **no approval number** (so nothing is deducted until one is entered);
- the rule for every company, **Off**, effective from the first day of next month, no free days, no limit, with the sample
  tiers below;
- the permission module `fines` (View, Create, Edit, Approve; no Delete) with starter grants (section 8).

| From minute | Fine (sample) |
| --- | --- |
| 1 | Fixed 1,000 |
| 16 | Fixed 2,000 |
| 31 | Fixed 5,000 |
| 61 | 50% of daily pay |

## 2. Fine types

| Field | Rule |
| --- | --- |
| Code | 1 to 14 characters, letters, digits and `-`, unique; typed in any case and stored upper case. The payslip line is `FINE-<code>` |
| Name | Required, at most 60 |
| Default amount | Optional, above 0. What a new manual fine of the type starts with |
| Above the monthly limit | **Dropped** (default) or **Carried over** to later months (section 6) |
| Approval number / date | Optional, both or neither (`Enter the approval date as well.` / `Enter the approval number as well.`). **Without it, approved fines of the type are not deducted** |
| Description | At most 250 |
| Status | Active / Inactive (activate and deactivate commands) |

- People add **manual** types only. The attendance type cannot be deleted (`The attendance fine type cannot be deleted.
  Deactivate it instead.`); deactivating it stops generating attendance fines (`The attendance fine type is not active.`).
- A type that fines use cannot be deleted.
- An inactive manual type cannot be chosen for a new fine; existing fines of it stay and are still deducted when the type
  has its approval.

## 3. Which attendance rule applies

For an employee: the rule of their company if it has one (**even when that rule is Off**), otherwise the rule for every
company. Deleting a company's rule makes the company follow the shared rule again; the shared rule cannot be deleted
(`The rule for every company cannot be deleted. Turn it off instead.`). One rule per scope
(`An attendance fine rule already exists for this scope.`); the company of a rule never changes.

| Field | Rule |
| --- | --- |
| Mode | `Off`: nothing is worked out. `Preview`: generating shows the fines and keeps none. `On`: generating makes pending fines |
| Effective from | Required. Days before it are never fined |
| Free late days a month | 0 to 31. That many late days a month are not fined |
| Monthly limit (% of basic) | Above 0, at most 100 (50 before 2026-12-12); 2 decimals. **Required for On** (`Required before fines can be made.`). Counts for **staff (manual) fines only**; attendance (late) fines do not count toward it (since 2026-12-12) |
| Tiers | At least one. The first starts at minute 1; each later one starts later than the one above; at most 1440. A tier runs up to the next one; the last has no end |

Tier methods (amounts rounded to 2 decimals):

| Method | Fine of one late day | Rule text (example) |
| --- | --- | --- |
| `Fixed` | The value | `16–30 min: 2,000` |
| `PerMinute` | value × late minutes | `1–15 min: 12 min × 100` |
| `PercentOfDailyRate` | daily pay × value / 100 (value at most 100) | `61+ min: 50% of daily pay 27,272.73` |
| `ProRata` | daily pay / (8 × 60) × late minutes (no value) | `31–60 min: 45 min × 56.82` |

A value of 0 means "no fine" for that tier. **Daily pay** = the full-month basic of the salary assignment in force at the
end of the month / the working days of the month (business week minus the holidays of the employee's company). Without a
salary assignment daily pay is 0 and the run says so (`EMP0xx has no salary assignment, so daily pay counts as 0.`).

Example (fictional): basic 600,000, 22 working days, daily pay 27,272.73. With the sample tiers, 45 minutes late is
**5,000**; 75 minutes late is 50% of daily pay, **13,636.36**.

## 4. Generating attendance fines

`POST /api/fines/generate` with `{ year, month, save }`, for the current or an earlier month (`Choose the current or an
earlier month.`). It covers the month up to today. `save: false` only shows what would happen; the Staff fines screen
always shows first and saves on confirmation.

**Which days.** For each employee employed in the month whose rule is not Off and has started: days from the latest of
(month start, rule start, joining date) to the earlier of (today or month end, exit date) whose attendance record has late
minutes and the status Late or Half Day. Left out:

- a holiday that applies to the employee's company, or a day the record's shift does not work;
- a day of approved whole-day leave;
- a day of approved half-day leave that does not say which half (with a note);
- a record whose status an approved adjustment set to a non-late status (Present, for example): it has no late minutes.

After approved **morning** leave, late minutes count from the second half of the shift (`att.Shift.SecondHalfStart`, or
the middle of the shift when empty). A check-in after midnight on an overnight shift belongs to the night it started.

**Free days** go to the earliest late days of the month that are not waived or rejected.

**Each day gets an action**, so running it again never doubles a fine:

| Action | Meaning | With save and mode On |
| --- | --- | --- |
| New | No fine yet | A pending fine is made |
| Updated | A pending fine with other minutes, amount or rule | The pending fine is brought up to date |
| Unchanged | Same figures, or the fine was waived or rejected, or the day's fine is 0 | Nothing |
| Removed | A pending fine whose day is no longer late or is now free | The pending fine is deleted |
| Differs | An approved fine whose figures no longer match | Nothing: reopen it, then generate again |
| Free | One of the free days | Nothing |
| Preview | The rule is in Preview | Nothing |

Each row also says whether an attendance adjustment of that day is undecided (`disputed`). Turning a rule Off does not
remove fines already made.

## 5. A fine's life

```
Pending ──Approve──▶ Approved ──(payroll)──▶ In payroll ──(run paid, nothing left)──▶ Deducted
   │                     │
   ├──Reject──▶ Rejected  └──Waive──▶ Waived
   └──Waive───▶ Waived
Approved / Rejected / Waived ──Reopen──▶ Pending   (only while no payroll period holds it)
```

`Approved`, `In payroll` and `Deducted` are one stored status (`Approved`); the list works out the state:
**In payroll** while a period that is not Paid holds a charge; **Deducted** when nothing is left (taken or dropped);
otherwise **Approved**.

| Action | Who | Rule |
| --- | --- | --- |
| Add (manual) | `fines:Create` | Employee; an active manual type (`Choose an active fine type.`); date not in the future; amount above 0, at most 1,000,000,000; reason 1 to 200 characters |
| Edit / Delete | `fines:Edit` | A **pending manual** fine only. The employee never changes. Attendance fines change only by generating (`A fine worked out from attendance is changed by generating again.`) |
| Approve (one, selected, all pending) | `fines:Approve` | 1 to 1,000 per call. Returns how many were approved and, for each one left out, why: `Your own fine.`, `An attendance adjustment of the day is undecided.`, `Only a pending fine can be approved (this one is …).` |
| Reject | `fines:Approve` | Pending only; reason 1 to 200 |
| Waive | `fines:Approve` | Pending or approved, and no payroll period holds it; reason 1 to 200 |
| Reopen ("Back to pending") | `fines:Approve` | Not pending, and no payroll period holds it (`This fine is in a payroll period. Return the period to draft first.`) |

**Own fines.** One person may enter and approve a fine, but nobody adds, changes or decides a fine of their own employee
record (`You cannot change or decide your own fines.`). An account with no linked employee may decide anyone's.
Activity entries (category Payroll) carry the employee code and the date, never an amount.

## 6. What payroll does

Processing a period (`pay.PayrollRun`) loads the **due** fines: Approved, dated on or before the period end, with
something left, whose type has an approval number. It adds run warnings, without amounts:

- `{n} fine(s) of this period are still pending and were not deducted.`
- `{n} approved fine(s) of type {CODE} were not deducted: the type has no approval number.`

For each employee who gets a payslip, after the rest of the pay is worked out:

1. **Room** = gross − the other deductions, never below 0, rounded to 2 decimals (`LateFineRules.Room`): what fines of
   every kind together may take, so a fine never makes net pay negative (since 2026-12-12; it was 50% of gross). **Staff
   fine limit** = the smaller of (prorated basic × the monthly limit % of the employee's rule) and the room
   (`LateFineRules.Limit`). A rule without a limit leaves staff fines only the room. A payslip whose deductions pass 50%
   of gross still gets a warning on the run (`LateFineRules.WarningDeductionPercent`).
2. The due fines are taken in date order (then id). An attendance (late) fine takes what fits in the room; a staff (manual)
   fine takes what fits in both the room and the staff fine limit, so late fines never count toward the monthly limit.
   What a fine cannot fit is **carried over** (stays due for the next period) or **dropped** (recorded as
   `DroppedAmount`, never deducted), by its type.
3. One deduction line per type: code `FINE-<code>`, the type's name, the sum, basis `{n} fine(s)`. Net = gross − all
   deductions.

Example (fictional): prorated basic 600,000, limit 20%, gross 650,000, other deductions 30,000. Room = 325,000 − 30,000
= 295,000; staff fine limit = min(120,000, 295,000) = **120,000**. Late fines of 150,000 and staff fines of 200,000: the
late fines are taken in full (150,000), the staff fines up to 120,000 (the room left, 145,000, is larger).

**Approving the run** is refused while an attendance fine it charges is disputed or no longer matches the attendance:
`The attendance adjustment of EMP0xx on 2026-11-18 is undecided.` or `The attendance of EMP0xx on 2026-11-18 changed
after the fine was made.`, followed by `Return the period to draft, settle the fine and process again ({n} to settle).`
`GET /api/fines/issues?runId=` lists them for a Pending Approval run; Payroll Review shows them as "Settle these fines
before approving" to users with `fines:View`.

**Returning to draft** removes the payslips and their charges, so the fines are due again. Once the run is Approved its
charges are locked by the database; a charged fine can then never be waived or reopened.

## 7. My fines

`/my/fines` and `GET /api/me/fines` (paged, newest first), `GET /api/me/fines/totals`: any signed-in user, no `fines`
grant, only the fines of their own employee record. Rejected fines are not listed. Like My Payslips, a period counts only
once it is Approved or Paid: until then a charged fine shows as Approved and its amount as still to deduct. Totals:
waiting for approval (pending), still to deduct (approved), deducted so far. The screen is read only and links to
attendance adjustments for users with `attendance:View`. An account with no linked employee sees nothing.

## 8. Permissions and roles

Module `fines`: View, Create, Edit, Approve. There is **no Delete**: deleting a type, a company rule or a fine needs
`fines:Edit`. A fines grant shows the fines of **every** employee (no row scope).

| Role (starter grants) | `fines` |
| --- | --- |
| HR Administrator | Everything |
| HR Officer | View, Create, Edit, Approve |
| Payroll Officer | View |
| Others | None (they see their own fines under My fines) |

## 9. Screens

| Screen | Route | Permission | Purpose |
| --- | --- | --- | --- |
| Fine Types | `/fines/types` | `fines:View` (add `fines:Create`, edit and delete `fines:Edit`) | Generic list and dialog; "Missing: not deducted" where a type has no approval |
| Attendance Policy | `/fines/attendance-policy` | `fines:View` (first save of a scope `fines:Create`, later saves and Remove `fines:Edit`) | One form per scope (All companies, or a company), tiers, and "Try it" (basic, working days, minutes late: the fine before free days and the limit). A company starts from the shared rule with mode Off. Turning On asks for confirmation |
| Staff Fines | `/fines/staff` | `fines:View` | Month, type and name filters; state chips with counts; "By staff" totals; Generate attendance fines; Add fine; Approve selected / Approve all pending (up to 1,000 of the current filters); row menu Approve, Reject, Waive, Back to pending, Edit, Delete |
| Payroll Review | `/payroll/processing/:id` | `payroll:View` and `fines:View` | The "Settle these fines before approving" box for a Pending Approval period |
| My Fines | `/my/fines` | Signed in | Section 7 |

`/fines` opens Staff Fines. The sidebar shows **Fines** (Setup: Fine Types, Attendance Policy; Operations: Staff Fines)
under `fines:View`, and **My Fines** for everybody.

## 10. API

| Route | Permission | |
| --- | --- | --- |
| `GET /api/fine-types`, `/query`, `/{id}` | `fines:View` | |
| `POST /api/fine-types` | `fines:Create` | Manual types only |
| `PUT /api/fine-types/{id}`, `POST /{id}/activate`, `POST /{id}/deactivate`, `DELETE /{id}` | `fines:Edit` | `rowVersion` in the body |
| `GET /api/fine-policies` | `fines:View` | The shared rule first |
| `POST /api/fine-policies` | `fines:Create` | `{ companyId, mode, effectiveFrom, freeOccurrences, capPercent, tiers[{ fromMinutes, method, value }] }` |
| `PUT /api/fine-policies/{id}`, `DELETE /{id}` | `fines:Edit` | Same body plus `rowVersion`; delete only a company's rule |
| `GET /api/fines/query`, `/{id}`, `/summary`, `/by-employee`, `/issues?runId=` | `fines:View` | Filters: `employeeId, fineTypeId, companyId, departmentId, state, dateFrom, dateTo`, `search` (name or code) |
| `POST /api/fines` | `fines:Create` | `{ employeeId, fineTypeId, date, amount, reason }` |
| `PUT /api/fines/{id}`, `DELETE /{id}` | `fines:Edit` | Pending manual fines |
| `POST /api/fines/generate` | `fines:Create` | `{ year, month, save }` |
| `POST /api/fines/approve` | `fines:Approve` | `{ ids[] }` |
| `POST /api/fines/{id}/reject`, `/waive`, `/reopen` | `fines:Approve` | `{ rowVersion, reason }` (no reason for reopen) |
| `GET /api/me/fines`, `/api/me/fines/totals` | Signed in | Own fines |
| `GET /api/v1/fines`, `/api/v1/fines/totals` | Mobile API, signed in | The same rules |

Fine JSON: `id, employeeId, employeeCode, employeeName, departmentId, departmentName, fineTypeId, typeCode, typeName, date,
amount, reason, lateMinutes, ruleText, state, charged, dropped, remaining, decidedBy, decidedOn, decisionReason,
rowVersion`. `state` is one of `Pending, Approved, In payroll, Deducted, Waived, Rejected`.

## 11. Edge cases

- A fine dropped by the limit shows as **Deducted** although nothing was taken; Staff fines shows the dropped amount under
  "Still to deduct".
- A due fine of an employee who gets no payslip (for example no salary assignment) stays due. Cash payslips, whether chosen or
  for want of a usable bank account, settle fines like any other.
- A tier value of 0, or a percentage or pro-rata tier with no salary assignment, gives a fine of 0: the day is listed as
  Unchanged and nothing is made.
- Generating after a day was decided: a waived or rejected day stays as it is (and uses no free day); an approved day whose
  figures changed is reported as Differs.
- An approved fine of a type without an approval number waits; it is deducted in the first period processed after the
  approval is entered (it is dated before that period's end).
- A rule's limit applies to staff (manual) fines only, all manual types together; late fines are limited only by the room.
- Saving a scope's **first** own rule is a create on the API (`fines:Create`); changing or removing it needs
  `fines:Edit`. The Attendance Policy screen enables the form by the same rule. The starter roles hold both.
- The Attendance Policy screen lists every saved rule in a **Rules** table above the form (All companies first, then
  each company with its own rule: mode, first day, free days and staff fine limit; a rule that has not started is marked).
  A company's own rule wins over All companies, so changing the All companies rule does not change that company. With no
  rule for every company the screen opens on the first company's own rule.
- The Staff Fines note "Not deducted yet, because the type has no approval number" lists active types only; the API
  holds back approved fines of any type without an approval, active or not.

## 12. What the demo mock does differently

- Data lives in the browser (`fines`, `fine_types`, `fine_policies` in the demo storage) and starts with the sample type and
  rule above. Nothing is enforced: permissions are a simulation, and "own" means the simulated user's employee.
- No row versions, so no stale-version conflicts; no database trigger (the mock blocks the same changes in code).
- The manual fine amount has no upper limit in the mock.
- Payroll in the mock deducts and releases fines through `PayrollRunMockService` with the same limit and messages.

Tests: [TESTING.md](../TESTING.md), "Fines, announcements and check-in location".
