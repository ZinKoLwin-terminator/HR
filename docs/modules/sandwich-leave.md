# Sandwich leave: reference

Leave on both sides of a holiday or weekend makes the two days next to it unpaid. The API
(`api/src/Apex.Hrms.Domain/Leave/SandwichLeave.cs`) and the demo mock (`ui/src/app/core/utilities/sandwich-leave.ts`)
implement the same rule. **Sample rule, not legal advice.** Statutory paid leave may not allow it, so both switches are off
until HR turns them on: check the law first (see section 9).

## 1. Tables (schema `lve`)

| Table | Holds |
| --- | --- |
| `SandwichLeaveRule` | One rule for every company (`CompanyId` NULL) and one for each company that differs |
| `LeaveType.SandwichRule` | Whether the leave type follows the rule. Paid types only, off by default |
| `LeaveUnpaidDay` (temporal) | The days the rule found in approved leave, and what became of each |

| Rule field | Meaning |
| --- | --- |
| `HolidayEnabled` | Days off with at least one holiday count. A weekend that touches the holiday belongs to them |
| `WeekendEnabled` | A weekend without a holiday counts |
| `ExemptFromDays` | Leave of this many working days in a row, or more, stays paid. 3 to 60, NULL: none; 5 by default |
| `EffectiveFrom` | Days off that start before this date do not count |

A company's own rule wins as a whole, even when it is switched off. The rule for every company can be switched off, not deleted.

## 2. Which days become unpaid

1. Weekend days (`Business:WeekendDays`) and holidays of the employee's company in a row are one **block of days off**.
2. The last working day before the block and the first one after it must both be **whole-day** leave of a type that follows the
   rule. Separate requests count together. A half day is no side: the employee worked that day.
3. Then those two days are unpaid. The days off and the other days of the leave are not.

It does not apply when:

- the switch for that kind of block is off, or the block starts before `EffectiveFrom`;
- the employee checked in on one of the days off;
- the leave is long: at least `ExemptFromDays` working days with only days off between them, over all requests together.

Examples, both switches on, long leave from 5 days, weekend Saturday and Sunday:

| Leave | Unpaid |
| --- | --- |
| Friday and Monday, one request or two | Friday, Monday |
| Thursday to Tuesday (4 days) | Friday, Monday |
| Wednesday to the next Tuesday (5 days) | none: long leave |
| Friday, and Monday morning only | none: a half day is no side |
| Friday only, or Monday only | none: one side |
| Tuesday and Thursday around a holiday on Wednesday | Tuesday, Thursday |
| Friday with a type that follows the rule, Monday with one that does not | none |

## 3. When the days are worked out

| Event | What happens |
| --- | --- |
| Request | Nothing is stored. The form names the days that **may** become unpaid; undecided requests count too |
| Approve | The days are stored, also in approved leave next to it. The approver sees them first |
| Cancel | The days of the leave next to it are worked out again, so a day can become paid again |
| Keep paid (waive) | An approver keeps one or more days paid, with a reason. The days use the leave balance again, so it must have them left. Never for their own leave, and not once the payroll of the month is finished |
| Work out again (refresh) | For one leave and the leave in a row with it, after a holiday, the attendance or the rule changed |
| Change of the rule or leave type | Leave approved before does not change |

| Outcome | Meaning |
| --- | --- |
| `Unpaid` | Payroll deducts it. It does not use the leave balance |
| `Waived` | Kept paid by an approver; the reason, name and date are stored |
| `MonthClosed` | Found after the payroll of its month had left Draft, so it stays paid |

Days of a month whose payroll has left Draft never change.

## 4. Payroll

Payroll deducts the stored `Unpaid` days of its month on the `UL` line, and **warns** when the rule would decide differently
now. It never changes the days. Details: [payroll.md](payroll.md), "Unpaid days of the sandwich rule".

## 5. Web

- **Leave → Sandwich Leave** (`/leave/sandwich`): the rules. Changes need `leave:Edit`.
- **Leave → Leave Types**: the switch **Sandwich rule** of a paid type.
- The request form and the approval screen name the days first. The details of approved leave list them, with **Keep paid** and
  **Work out again** for an approver (`leave:Approve`, not for their own leave).
- The Excel export of leave applications has the column Unpaid Days.

## 6. Mobile app

The request form warns before sending, a manager sees the days before approving, and the details of a leave list them.
Keeping a day paid, working the days out again and the rules are on the web only. The emulator test MOB-SW-01
(`hr_employee_app/tool/run-sandwich-test.sh`) checks these screens.

## 7. API

| Route | Policy |
| --- | --- |
| `GET /api/sandwich-leave-rules` | `leave:View` |
| `POST /api/sandwich-leave-rules`, `PUT` and `DELETE /{id}` | `leave:Edit` |
| `GET /api/leave-applications/unpaid-days`, `GET /{id}/unpaid-days` | `leave:View` |
| `POST /api/leave-applications/{id}/waive-unpaid-days`, `/{id}/refresh-unpaid-days` | `leave:Approve` |
| Mobile: `GET /api/v1/leave/unpaid-days`, `GET /api/v1/team/requests/leave/{id}/unpaid-days` | own leave; own team |

Bodies and answers: `api/README.md`, "HTTP contract (leave module)".

## 8. Sample data

`docs/test-data/sql/seed-sandwich-leave.sql` adds a demo company with six employees, one for each answer of the rule, to the
**local** `HR` database; a human runs it. It also takes the data out again (`@remove`). See
[`docs/test-data/README.md`](../test-data/README.md).

## 9. Before switching it on

- Have someone who knows the labour law of each company check the rule for each leave type. Earned and medical leave are often
  paid by law, whatever the days around them.
- Tell the employees, and set `EffectiveFrom` to a date after that.
- Publish the database schema before the API that uses it.

## ၁၀။ HR အတွက် အသုံးပြုနည်း

1. **Leave → Leave Types** တွင် သက်ဆိုင်စေလိုသော လစာရခွင့် (Paid leave) ကိုဖွင့်ပြီး **Sandwich rule** ကို On လုပ်ပါ။
2. **Leave → Sandwich Leave** တွင် **All companies** သို့မဟုတ် ကုမ္ပဏီတစ်ခုကို ရွေးပါ။ **From date** နှင့် **Long leave stays paid from**
   (ဥပမာ ၅ ရက်) ကိုဖြည့်ပြီး **Holidays** / **Weekends** ကို လိုသလို On လုပ်၍ **Save rule** နှိပ်ပါ။
3. ဝန်ထမ်းက သောကြာနှင့် တနင်္လာ ခွင့်တင်လျှင် လစာမရနိုင်သောရက်များကို form တွင် ကြိုတင်ပြသည်။ ခွင့်ပြုသူလည်း မဆုံးဖြတ်မီ မြင်ရသည်။
4. ခွင့်ပြုပြီးလျှင် ထို ၂ ရက်သည် လစာမရသောရက် ဖြစ်သွားပြီး Payroll က `UL` ဖြင့် နုတ်သည်။ ခွင့်လက်ကျန်ထဲမှ မနုတ်ပါ။
5. အကြောင်းထူးရှိလျှင် ခွင့်ပြုသူက ခွင့်၏ အသေးစိတ်တွင် **Keep paid** နှိပ်ပြီး အကြောင်းပြချက် ရေးနိုင်သည်။ မိမိခွင့်ကို မိမိ မလုပ်နိုင်ပါ။
6. အားလပ်ရက် သို့မဟုတ် တက်ရောက်မှုမှတ်တမ်း ပြောင်းသွား၍ Payroll က သတိပေးလျှင် ထိုခွင့်တွင် **Work out again** နှိပ်ပြီး လစာကို ပြန်တွက်ပါ။

ဤစည်းမျဉ်းသည် နမူနာသာဖြစ်ပြီး ဥပဒေအကြံဉာဏ် မဟုတ်ပါ။ မဖွင့်မီ အလုပ်သမားဥပဒေနှင့် ကိုက်ညီမှုရှိမရှိ စစ်ဆေးပါ။
