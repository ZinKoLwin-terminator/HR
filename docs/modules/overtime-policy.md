# Overtime policies: reference

How overtime pay is configured and worked out. The API (`api/src/Apex.Hrms.Domain/Payroll/Overtime`) and the demo mock
(`ui/src/app/core/utilities/overtime-calc.ts`) implement the same rules and run the same golden cases,
`docs/test-data/overtime-golden.json`. **Sample rules only. No jurisdiction has signed them off.**

## 1. Tables (schema `pay`)

| Table | Holds |
| --- | --- |
| `OvertimePolicy` (temporal) | One version of the rules for a group, from `EffectiveFrom` to `EffectiveTo` |
| `OvertimePolicyRate` (temporal) | Rate per kind of day and tier |
| `OvertimePolicyComponent` (temporal) | Earnings that count in the base (`BasicPlusComponents`) |
| `PayslipOvertime` | Snapshot: how each approved entry of a payslip was paid. Locked with the run by a trigger |

Post-deployment adds the `Default` policy (everyone, from 2000-01-01): basic / (working days x 8) x 1.5 for every kind
of day, which is what payroll paid before policies existed.

## 2. Which policy applies

For each overtime entry, by its **date**: policies in force (`EffectiveFrom <= date <= EffectiveTo`) whose company, job
grade and employment type are null or equal the employee's. Points: company 4, grade 2, employment type 1. The highest
wins and is used as a whole; fields of several policies are never mixed.

Versions of one group never overlap. The group for everyone is always in force (no gap, no end), so every employee has a
policy.

## 3. Kind of day

Of the date, for the employee: a holiday that applies to their company (`Public` -> `PublicHoliday`, `Company` ->
`CompanyHoliday`) wins; otherwise `RestDay` when the shift in force on that date (shift timeline, else
`Employee.ShiftId`) does not work that weekday; otherwise `Normal`. Without a shift, the business weekend
(`Business:WeekendDays`) is the rest day.

## 4. Minutes of one entry

Entries are taken in (date, id) order. Times are minutes from 00:00 of the entry date; an end before the start is next day.
The approved interval is `[start, end)`.

1. **Eligibility.** `IsEligible = false` -> 0, note `Not eligible for overtime pay.` Basic above `MaxBasicSalary` -> 0, note
   `Basic salary is above the policy limit.`
2. **Source.** `Approved`: the interval as it is. `LowerOfApprovedAndActual`: the part of it inside the punches. Candidates:
   the attendance record of the date and the record of the day before (a night shift). A check-out at or before the
   check-in is next day; a record without both punches is ignored. The longer overlap is used (the record of the date on a tie). Overlap 0 -> 0, note `No matching punches.`;
   shorter than approved -> note `Reduced to the punched time.`
3. **Minimum.** Fewer than `MinMinutes` -> 0, note `Below the minimum of {n} minutes.`
4. **Threshold** T (0: none). Minutes <= T -> 0, note `Within the threshold of {T} minutes.` `CountAll`: otherwise
   everything counts. `ExcessOnly`: the first T minutes are cut off the start, note `The first {T} minutes are not paid.`
5. **Rounding** to `RoundingMinutes`: `Down`, `Nearest` (half up), `Up`. A change -> note `Rounded from {n} minutes.` The
   start of the interval stays; its end moves. Rounded to 0 -> nothing is paid.
6. **Caps**, in order, each cutting the end: `DailyCapMinutes` (per entry), `WeeklyCapMinutes` (Monday to Sunday),
   `MonthlyCapMinutes` (calendar month of the date). Weekly and monthly caps count the paid minutes of earlier entries of
   this calculation and of earlier payslips (`priorPaid`). A cut -> note `Over the daily cap.` / `Over the weekly cap.` /
   `Over the monthly cap.`

Notes of one entry are joined by a space. Caps are the cap of the policy of the entry.

## 5. Parts, tiers and night

- `SplitAtMidnight = false`: the whole paid interval has the kind of day of the entry date. `true`: the part from minute
  1440 has the kind of day of the next date.
- **Tiers**: position counts the paid minutes **of the same kind of day within the entry**. `FromMinutes` is included,
  `ToMinutes` is not.
- **Rates**: `Multiplier` = hourly x value, `FixedPerHour` = value per hour (pro rata by the minute), `FixedPerDay` =
  value once per entry, kind of day and tier reached (a second row of the same kind and tier after midnight pays 0).
- **Night premium**: minutes of the paid interval inside the window `[NightStart, NightEnd)` by the clock (over midnight
  when the end is not after the start) earn the night rate **on top** (`Multiplier` x hourly, or an amount per hour).

## 6. Hourly rate

Base = full basic; with `BasicPlusComponents` plus every selected component that is active, an earning and in the employee's
structure (`Fixed`: its value; otherwise basic x value / 100). H = `HoursPerDay`, or with `FromShift` the hours of the shift
in force on the entry date (end - start - break; `HoursPerDay` without a shift or when not above 0).

| `DivisorMethod` | Hourly |
| --- | --- |
| `ActualWorkingDays` | base / (working days of the entry's month x H) |
| `FixedDays` | base / (value x H) |
| `FixedMonthlyHours` | base / value |
| `AnnualWeekly` | base x 12 / 52 / value |
| null | none; allowed only when no rate (night included) is a `Multiplier` |

A month without working days has no hourly rate under `ActualWorkingDays`: `Multiplier` rows pay 0 with note
`The month has no working days.`; fixed rates are still paid.

Basic and components are those of the salary in force on the entry date; working days are those of its month (business week
minus the holidays of the company).

## 7. Payslip lines

Every line has code `OT`. Rows are grouped by (name, rate type, value, hourly) and **rounded once**, half away from zero, to 2 decimals.
Multiply before dividing (no rounded hourly rate in the arithmetic). Groups of 0 are left out.

- Name: `Overtime pay` when the policy has the same tiers for all four kinds of day, otherwise `Overtime – Normal day`,
  `Overtime – Rest day`, `Overtime – Public holiday`, `Overtime – Company holiday` (en dash). Night: `Overtime night premium`.
- Basis: `2.5 h × 5113.64 × 1.5`, `2.5 h × 1700`, `2 day(s) × 5000`. Hours and hourly rounded to 2 decimals, value to 4,
  no trailing zeros, no thousands separator.
- Order: by name in the order above, then rate type (Multiplier, FixedPerHour, FixedPerDay), value, first date, first
  record id, hourly.
- `Payslip.OvertimeMinutes` = paid minutes (all `Overtime` rows).

`PayslipOvertime` rows: per entry one `Overtime` row per (part, tier) in time order, then at most one `NightPremium` row (kind of day of
the first part); or one `None` row (kind of day of the entry date) when nothing is paid. `Amount` and `HourlyRate` are
rounded to 4 decimals. The note is on the first row of the entry.

Overtime lines are part of gross, after the structure's earnings.

## 8. Which entries a run pays

Approved entries of the employee dated inside the period and inside the employment (joining to exit; others are left out
with a run warning), **except** an entry that already has a `PayslipOvertime` row on a payslip of another run.

**Late approvals**: approved entries dated before the period (at most 12 months back) whose employee has a payslip in the
Approved or Paid run of that date, with no `PayslipOvertime` row, approved after that payslip was made
(`OvertimeRecord.ModifiedAtUtc > Payslip.CreatedAtUtc`). `LateApproval = NextPeriod` of the entry's policy: paid in this
run, at the rates, working days and basic of the entry's own month. `Exclude`: not paid. A late entry that is not
paid (`Exclude`, outside the employment, or the employee left before this period) is mentioned by one run only: when it was decided on or
after the day the latest earlier run (by period) was processed.

Run warnings (the late and outside-employment ones also for people without a payslip in the run), one per employee and reason, no amounts, at most 400 characters: caps (`{code}: {n} approved overtime minutes over a cap were not paid.`),
not eligible, only when the policy itself has `IsEligible = false` (a basic above `MaxBasicSalary` is never in a warning: it would reveal a salary to people who may not see salaries) (`{code}: {n} approved overtime minutes were not paid (not eligible).`), no punches
(`{code}: {n} overtime entries have no matching punches and were not paid.`), outside employment
(`{code}: {n} overtime entries outside the employment dates were left out.`), no working days
(`{code}: overtime has no hourly rate because the month has no working days.`), late
(`{code}: {n} overtime entries approved after their period was processed were not paid.` /
`{code}: {n} overtime entries of earlier periods are paid in this run.`).

**One payslip per entry.** `EntryRow` numbers the rows of an entry from 1; a unique index on (record, `EntryRow`) refuses a
second payslip. A run cannot return to draft while another run's payslips hold overtime dated inside its period
(`Conflict`: return that later run first); otherwise an entry could end up on neither.

**One at a time.** Processing a run, returning it to draft, deciding an overtime request and every change of a policy take
one exclusive application lock before their first read, so a policy or an approval cannot change in the middle of a
calculation.

**Separation of duties.** A user who created or last changed a policy that a run's payslips used cannot approve that run
(`Conflict`: `You set an overtime policy this payroll uses, so someone else must approve it.`). Like the rule that nobody approves what they
processed, the API enforces it; the demo mock does not.

## 9. Changing policies

| | Used by a payslip | Not used |
| --- | --- | --- |
| Edit | No (`Conflict`) | Yes, also dates when the group stays free of overlap and gaps |
| Delete | No | Yes; the version right before it (its last day is the day before) takes over its `EffectiveTo`. The first version of the group for everyone cannot be deleted, and its first day cannot move later |
| Revise | Yes | Yes |
| End | Yes, not before the last date used, not after the current end; not the group for everyone | Same |

**Revise** adds a version with all fields and a new `EffectiveFrom`, later than the revised version's `EffectiveFrom`, inside its
validity, and later than `lastUsedOn` (the last date on any payslip, Pending Approval included: return that run to draft first). The old version ends the day before; the
new one takes over the old `EffectiveTo`. Group fields cannot change in a revision.

**Limits**: multiplier <= 100, fixed amounts and `maxBasicSalary` <= 1,000,000,000, tier ends <= 1440, at most 100 rates and 50 components;
rates and divisor at most 4 decimals, hours and `maxBasicSalary` 2. `BasicPlusComponents` needs at least one component and every component
must be an earning.

## 10. API

Permission: read `payroll:View`; create `payroll:Create`; edit, delete, revise, end `payroll:Edit`.

| Route | |
| --- | --- |
| `/api/overtime-policies` | CRUD (`GET`, `/query`, `/{id}`, `POST`, `PUT`, `DELETE`) |
| `POST /api/overtime-policies/{id}/revise` | Body: create body without the group fields, plus `rowVersion`. Returns the new version |
| `POST /api/overtime-policies/{id}/end` | `{ effectiveTo, rowVersion }` |
| `POST /api/overtime-policies/preview` | `{ policy, basicSalary, workingDays, dayType, startTime, endTime, shiftHours? }`; saves nothing (`payroll:View`). Every selected component counts as in the structure; `LowerOfApprovedAndActual` counts as `Approved` |
| `GET /api/overtime-records/limits?employeeId&date` | `attendance:View`, scoped like overtime: `{ minMinutes, maxMinutes, isEligible, promptAfterCheckOut, showMissingRequest, promptMinMinutes }` (the last one never below `minMinutes`). The employee app reads the same from `GET /api/v1/overtime/limits?date`. **No rates or pay figures** |
| `GET /api/payslips/{id}/overtime` | `payroll:View`, payslip scope |
| `GET /api/me/payslips/{id}/overtime` | Own payslips of the periods the employee may already see |

Policy JSON (camelCase; times `HH:mm`; dates `yyyy-MM-dd`):
`id, name, companyId, jobGradeId, employmentType, effectiveFrom, effectiveTo, isEligible, maxBasicSalary, baseType, componentIds[],
divisorMethod, divisorValue, hoursMethod, hoursPerDay, minutesSource, minMinutes, maxMinutes, thresholdMinutes, thresholdMode,
roundingMode, roundingMinutes, dailyCapMinutes, weeklyCapMinutes, monthlyCapMinutes, splitAtMidnight, nightStart, nightEnd,
nightRateType, nightRateValue, lateApproval, punchThresholdMinutes, promptAfterCheckOut, showMissingRequest,
promptMinMinutes, rates[{ dayType, fromMinutes, toMinutes, rateType, value }]`
and read only `isDefault` (group for everyone), `isUsed`, `lastUsedOn` (last overtime date on any payslip, or null),
`status` (`Upcoming`, `Current`, `Ended` by today), `rowVersion`.

Preview result: `{ isEligible, approvedMinutes, payableMinutes, hourlyRate, lines[{ code, name, amount, basis }], total, note }`.

The policy form's "What it pays" panel shows this result with a "How it is worked out" list (`previewFormula` in
`ui/src/app/features/payroll/overtime-policies/overtime-policy-utils.ts`). It lists the hourly rate formula (section 6)
with the example's numbers and the result's `hourlyRate`. Under "BasicPlusComponents" the base names the selected Active
earnings and adds their amounts (a percentage is of the basic). It then shows the paid time, from the threshold,
rounding and per-entry cap that are set (`approvedMinutes` → `payableMinutes`). Next come the pay formula of each rate
type used on the example's kind of day and the night premium, and the total as the sum of the lines when there is more
than one. The numbers come from the request the result answers, so they never mix with a newer edit. Nothing is listed
for an ineligible example.

Payslip overtime row: `{ overtimeRecordId, policyName, date, kind, dayType, approvedMinutes, minutes, rateType, rateValue,
hourlyRate, amount, note }`.

## 11. Attendance

- **Request limits**: an overtime request must be `MinMinutes` to `MaxMinutes` of the policy of its date
  (`Overtime must be between {n} and {m} minutes.` on `endTime`, field text `Duration must be between {n} and {m} minutes.`;
  when the limits are 15 and 720 the existing "15 minutes to 12 hours" wording stays). Ineligible employees may still file: the form says it will not be paid.
- **Shift overlap**: a request may not overlap a shift the employee works (the shifts of the day before, the date and the day
  after, each only when that day is `Normal`): `Overtime cannot overlap the shift ({HH:mm} to {HH:mm}).` on `startTime`.
- **Punches**: the attendance record's own overtime minutes start after `PunchThresholdMinutes` of the policy of the date.
  They are shown, never paid.
- **Request reminders**: the web and the employee app offer to request recorded overtime that has no request yet. The policy
  of the overtime date decides: `PromptAfterCheckOut` opens the form right after a check-out, `ShowMissingRequest` keeps a
  **Request overtime** action on the day, both only from `PromptMinMinutes` (15 to 720, and never below `MinMinutes`) and only
  when the policy pays overtime (`IsEligible`). Nothing is offered when the policy cannot be read. Without any policy both are
  on, from 15 minutes. A policy used by a payslip is revised to change them, like every other rule.
