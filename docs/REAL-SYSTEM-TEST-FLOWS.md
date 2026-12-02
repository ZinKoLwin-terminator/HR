# Real-system tests: business flow နဲ့ ထိတဲ့ database table များ

[REAL-SYSTEM-TEST-PROMPTS.md](REAL-SYSTEM-TEST-PROMPTS.md) ထဲက prompt တွေနဲ့ test run တဲ့အခါ test တစ်ခုချင်းက
**ဘာ business flow ကို စမ်းလဲ**၊ **local `HR` database ရဲ့ ဘယ် table တွေကို ပြင်လဲ / ဖတ်လဲ**၊ **run ပြီးရင် ဘာ data ကျန်ခဲ့လဲ**
ဆိုတာကို ရှင်းထားတာပါ။ Test code က `ui/e2e-api/`၊ table definition တွေက `HR DBPJ/<schema>/Tables/` မှာ ရှိပါတယ်။

အသုံးပြုတဲ့ သင်္ကေတ:

| Mark  | အဓိပ္ပာယ်                                                                 |
| ----- | ------------------------------------------------------------------------- |
| **W** | INSERT / UPDATE / DELETE လုပ်တယ်                                          |
| R     | ဖတ်ရုံသာ (rule စစ်ဖို့၊ dropdown ပြဖို့)                                  |
| ကျန်  | Test ပြီးရင် database ထဲ ကျန်ခဲ့တဲ့ data (business rule အရ ဖျက်လို့ မရတာ) |

Test တိုင်းရဲ့ record တွေမှာ `RUN_ID` (`RS-` နဲ့ စတဲ့ စာသား၊ ဥပမာ `RS-MI4K2Z1A`) ပါလို့ SQL နဲ့ ပြန်ရှာလို့ ရပါတယ်။

**HTML report ထဲမှာလည်း ကြည့်လို့ရပါတယ်။** Test တစ်ခုချင်းကို ဖွင့်ရင် "Business flow" အောက်မှာ `DB writes`, `DB reads`,
`DB views`, `DB history (temporal)`, `Stays in DB` annotation တွေ ပေါ်ပါတယ်။ Write test ကို skip လုပ်ထားရင်လည်း ပေါ်ပါတယ်။
ဒီ list တွေကို [ui/e2e-api/db-tables.ts](../ui/e2e-api/db-tables.ts) မှာ ထိန်းထားပါတယ်: flow test အတွက် `FLOW_DB` (scenario id နဲ့)၊
read-only screen အတွက် `SCREEN_DB` (route နဲ့)။ Test အသစ် ထည့်ရင် အဲဒီမှာ entry ထည့်ရပါမယ်။ မထည့်ရင် test load မဖြစ်ပါဘူး။

Database **view** က တစ်ခုပဲ ရှိပါတယ်: `hr.EmployeeOrgLink` (ဝန်ထမ်းရဲ့ org placement ပဲ ပါတယ်၊ personal data မပါ)။ Company, branch, department,
section, grade, position တွေကို ဖျက်တဲ့ / deactivate လုပ်တဲ့ / ရွှေ့တဲ့အခါ "ဝန်ထမ်း ရှိနေသေးလား" ကို ဒီ view နဲ့ စစ်ပါတယ်
(ORG-RS-01, ORG-RS-02, ORG-RS-04, EMP-RS-08)။

---

## 0. Test တိုင်းမှာ ဖြစ်တဲ့ အလိုအလျောက် write များ

Test က screen တစ်ခုမှာ Save နှိပ်တာတစ်ခုတည်းနဲ့ အောက်က table တွေပါ တစ်ပြိုင်နက် ပြောင်းပါတယ် (transaction တစ်ခုတည်း)။

| ဘာကြောင့်                                 | Table                                                                                                                                                                                                                                                                                                                       | မှတ်ချက်                                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Create / Update / Delete / Command တိုင်း | `app.ActivityLog`                                                                                                                                                                                                                                                                                                           | Dashboard ရဲ့ "Recent activity" ဖြစ်ပါတယ်။ ဘယ်သူ (ActorName) ဘာလုပ်လဲ (Message) ကို ရေးတယ်။ ဖျက်လို့ မရ၊ **အမြဲ ကျန်** |
| Audit column                              | Table တိုင်းရဲ့ `CreatedAtUtc`, `CreatedByUserId`, `ModifiedAtUtc`, `ModifiedByUserId`, `RowVersion`                                                                                                                                                                                                                        | Interceptor က ဖြည့်ပေးတယ်                                                                                              |
| Temporal table (history)                  | `hr.EmployeeHistory`, `hr.EmployeeBankAccountHistory`, `hr.EmployeeBlacklistHistory`, `att.EmployeeShiftAssignmentHistory`, `lve.LeaveApplicationHistory`, `pay.PayrollRunHistory`, `pay.SalaryAssignmentHistory`, `kpi.EvaluationPeriodHistory`, `kpi.TemplateHistory`, `kpi.ScorecardHistory`, `kpi.ScorecardItemHistory` | SQL Server က row အဟောင်းကို အလိုအလျောက် သိမ်းတယ်။ **Test က row ကို ဖျက်ပြီးသွားရင်တောင် history ထဲမှာ ကျန်ပါတယ်**      |
| Grievance တစ်ဆင့်ချင်း                    | `grv.AuditLog`, `app.Notification`                                                                                                                                                                                                                                                                                          | Case ကို **ဖွင့်ကြည့်ရုံ** (ViewCase, ViewHistory) နဲ့တောင် `grv.AuditLog` ကို ရေးတယ်                                  |
| Sign in (setup project)                   | `auth.User`, `sec.AppUser`, `sec.Role`, `sec.RolePermission` (R)                                                                                                                                                                                                                                                            | Session ကို `ui/playwright/.auth/real-system.json` မှာ သိမ်းတယ်၊ password ကို မသိမ်းပါ                                 |

Test အားလုံးကို **Su Myat Noe (EMP002, HR Administrator)** account နဲ့ run ပါတယ်။ Account တစ်ခုတည်းနဲ့ မလုပ်နိုင်တဲ့ အဆင့်တွေ
(ဥပမာ process လုပ်သူကိုယ်တိုင် approve လုပ်တာ) ကို "refused ဖြစ်ရမယ်" ဆိုပြီး စစ်ပါတယ်။

---

## 1. Read-only project (`real-system.spec.ts`), Prompt 1

| Test                                     | Business flow                                                                               | Table                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `screen: <route>`                        | Menu ထဲက screen တိုင်းကို ဖွင့်ပြီး API က data တင်နိုင်လား၊ 4xx/5xx error မရှိဘူးလား စစ်တယ် | Module အားလုံးရဲ့ table တွေ (R)                |
| `list → profile → every tab`             | Employee list → profile → tab တိုင်း (job, salary, leave, documents ...) ဖွင့်တယ်           | `hr.*`, `org.*`, `lve.*`, `pay.*`, `att.*` (R) |
| `add form: Create with empty fields ...` | Form အလွတ်ကို Create နှိပ်ရင် validation ပြပြီး ဘာမှ မသိမ်းဘူးဆိုတာ စစ်တယ်                  | ဘာမှ မရေး                                      |

Data ကို မပြင်ပါဘူး၊ backup မလိုပါ (`app.ActivityLog` ကိုလည်း မရေးပါ)။

---

## 2. Organization (`organization.flow.spec.ts`)

ကုမ္ပဏီဖွဲ့စည်းပုံ: **Company → Branch → Department → Section**၊ **Job Grade** (လစာ band) နဲ့ **Position** (ဘယ် section၊ ဘယ် grade၊ ဘယ်သူ့ကို report လုပ်လဲ)။
Seed structure (AHT, AHL, AHV) ကို ဖတ်ရုံပဲ ဖတ်ပါတယ်။

| Test      | Business flow                                                                                                                      | W                                                                                            | R                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------- |
| ORG-RS-01 | Company ကို validation စစ် → create → industry ပြင် (code ကို မပြင်ရ) → deactivate (branch အသစ် မထည့်ရ) → delete                   | `org.Company`                                                                                | `org.Branch`                  |
| ORG-RS-02 | Structure အပြည့် ဆောက် → position reporting line ပတ်လည် (circular) မဖြစ်ရ → သုံးနေတဲ့ record ဖျက်လို့ မရ → အောက်ကနေ အပေါ် ပြန်ဖျက် | `org.Company`, `org.Branch`, `org.Department`, `org.Section`, `org.JobGrade`, `org.Position` | —                             |
| ORG-RS-03 | Department form မှာ ရွေးထားတဲ့ company (APEX Logistics) ရဲ့ branch တွေပဲ ပေါ်ရမယ် → Cancel၊ ဘာမှ မသိမ်း                            | —                                                                                            | `org.Company`, `org.Branch`   |
| ORG-RS-04 | Grade ရဲ့ max salary < min ဆို refused၊ max = min ဆို ရတယ် → ပြန်ဖျက်                                                              | `org.JobGrade`                                                                               | —                             |
| ORG-RS-05 | Org chart မှာ "Thura" (CEO) ကို ရှာ၊ fold/unfold                                                                                   | —                                                                                            | `org.Position`, `hr.Employee` |

**ကျန်:** `app.ActivityLog` သာ။ Org record တွေ အကုန် ပြန်ဖျက်တယ် (afterAll safety net ပါ)။

**ဒီ test က တွေ့ပြီး ပြင်ခဲ့တဲ့ app bug (ORG-RS-05, 2026-12-02):** API mode မှာ org chart က ပြားနေခဲ့ပါတယ် (manager မရှိ၊ "People managers 0")။
`/api/employees/query` ရဲ့ list item (`EmployeeListItemDto`) ထဲမှာ manager မပါလို့ UI က `managerId: null` လို့ ယူခဲ့တာပါ။ အခု list item မှာ
`ManagerId` ပါလာပြီ (`GET /api/employees/{id}` နဲ့ permission၊ row scope တူတူပဲ)။

---

## 3. Employees (`employees.flow.spec.ts`)

ဝန်ထမ်း lifecycle: **hire → ပြင် → promotion / transfer → exit → reinstatement → delete**။ ဝန်ထမ်းရဲ့ ဖြစ်စဉ်တိုင်းကို
`hr.EmploymentHistory` (profile ရဲ့ History tab) မှာ ရေးပါတယ်။

| Test      | Business flow                                                                                                   | W                                                                                                    | R                                                |
| --------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| EMP-RS-01 | Hire form: code အလိုအလျောက် ပေး၊ အသက် ၁၈ နှစ်ပြည့်ရမယ်၊ position က grade ကို ယူလာ → save → History မှာ "Joined" | `hr.Employee`, `hr.EmploymentHistory`, `hr.EmployeeBankAccount` (bank ကို သီးခြား request နဲ့ သိမ်း) | `org.Position`, `org.JobGrade`, `org.Department` |
| EMP-RS-02 | Phone ကိုပဲ ပြင်တယ်၊ bank account ကို ပြန်ရိုက်စရာ မလို (masked ဖြစ်နေလို့ မပြောင်း)                            | `hr.Employee` (+ `hr.EmployeeHistory`)                                                               | `hr.EmployeeBankAccount`                         |
| EMP-RS-03 | G2 → G3 position ပြောင်းရင် **Promotion**၊ G3 → G3 ဆို **Transfer**                                             | `hr.Employee`, `hr.EmploymentHistory`                                                                | `org.Position`, `org.JobGrade`                   |
| EMP-RS-04 | Exit date < joining date ဆို refused → resign (today) → Active ပြန်လုပ် (reinstate)၊ exit date ရှင်း            | `hr.Employee`, `hr.EmploymentHistory` (+ login ရှိရင် `sec.AppUser` deactivate)                      | `sec.AppUser`                                    |
| EMP-RS-05 | Document ထည့် (.exe လို program file refused) → PDF contract → type filter → expiry date → delete               | `hr.EmployeeDocument` (metadata သာ၊ file content မသိမ်း)                                             | —                                                |
| EMP-RS-06 | Report လုပ်သူ ရှိနေတဲ့ manager ကို ဖျက်လို့ မရ → direct report ကို အရင်ဖျက် → manager ကို ဖျက်                  | `hr.Employee`, `hr.EmploymentHistory`, `hr.EmployeeBankAccount`                                      | —                                                |
| EMP-RS-07 | EMP005 code / Daniel Carter ရဲ့ email ကို ထပ်သုံးရင် refused → မသိမ်းဘဲ ထွက်ရင် "Keep editing / Discard" မေး    | ဘာမှ မရေး                                                                                            | `hr.Employee`                                    |
| EMP-RS-08 | Department + position အသစ် → department ကို deactivate → အဲဒီ department ထဲ hire လုပ်ရင် refused → ပြန်ဖျက်     | `org.Department`, `org.Position`                                                                     | `org.Company`, `org.Branch`                      |
| EMP-RS-09 | မရှိတဲ့ employee number link ကို ဖွင့်ရင် ရှင်းပြတဲ့ page ပေါ်                                                  | —                                                                                                    | `hr.Employee`                                    |

**ကျန်:** `app.ActivityLog` နဲ့ temporal history (`hr.EmployeeHistory`, `hr.EmployeeBankAccountHistory`) ထဲက ဖျက်ပြီးသား row တွေ။

**ဒီ test က တွေ့ပြီး ပြင်ခဲ့တဲ့ app bug (EMP-RS-02, 2026-12-02):** API mode မှာ edit form က masked account number (`********9012`) ကို
load လုပ်ပြီး digits-only rule နဲ့ ပြန် refuse လုပ်ခဲ့လို့ ဘာပြင်ပြင် account number အပြည့်ကို ပြန်ရိုက်မှ save လို့ရခဲ့ပါတယ်။ အခု masked value ကို
မပြောင်းဘဲ ထားရင် save ရပြီး stored number မပြောင်းပါ (bank PUT မပို့၊ bank field တခြားကို ပြင်ရင် full number ကို ပြန်ဖတ်ပြီး ပို့)။
ပြောင်းထားတဲ့ number ကိုတော့ digits rule နဲ့ ဆက်စစ်ပါတယ်။ `openEdit` က account number ကို ပြန်မရိုက်တော့ပါ။

---

## 4. Attendance (`attendance.flow.spec.ts`)

**Shift** (အချိန်၊ grace period၊ အလုပ်ရက်) → ဝန်ထမ်းကို shift ချ (**Shift Assignment**) → **Check in/out** (late minutes ကို shift start ကနေ တွက်)
→ မှားရင် **Adjustment** request → approve မှ `att.AttendanceRecord` ပြောင်း။ **Overtime** က သီးခြား request (ကြာချိန်ကို overtime policy က သတ်မှတ်၊ Default policy 15 မိနစ်–12 နာရီ၊ shift နဲ့ မထပ်ရ၊ တစ်ရက် တစ်ခု)။

| Test      | Business flow                                                                                                                                                            | W                                                                                                                    | R                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| ATT-RS-01 | Day shift + night shift (22:00–06:00 နောက်နေ့) ဆောက်၊ working day မရှိရင် refused၊ code ထပ်ရင် refused၊ ဝန်ထမ်းသုံးနေတဲ့ General Shift ဖျက်မရ                            | `att.Shift`, `att.ShiftWorkDay`                                                                                      | `hr.Employee`                                               |
| ATT-RS-02 | Mon–Sat shift → new hire → shift assign → Sunday holiday (ရက်တူ ၂ ခု refused) → Work Schedule မှာ holiday ပြ → သူ့ကိုယ်စား check in refused → clean-up                   | `att.Shift`, `att.ShiftWorkDay`, `hr.Employee`, `hr.EmploymentHistory`, `att.EmployeeShiftAssignment`, `att.Holiday` | —                                                           |
| ATT-RS-08 | Shift Assignment မှာ Hnin Ei Phyu ရဲ့ shift = General Shift                                                                                                              | —                                                                                                                    | `hr.Employee`, `att.Shift`, `att.EmployeeShiftAssignment`   |
| ATT-RS-03 | Su Myat Noe ကိုယ်တိုင် check in (ဒီနေ့ အရင်ဝင်ပြီးရင် ထပ်မနှိပ်)၊ late minutes ကို shift + grace နဲ့ တွက်                                                                | `att.AttendanceRecord` (INSERT)                                                                                      | `att.Shift`, `att.Holiday`, `lve.LeaveApplication`          |
| ATT-RS-04 | Hnin Ei Phyu ရဲ့ late day ကို 08:55 ပြင်ဖို့ adjustment → ရက်တူ request ထပ် refused → approve → record = Present, Source Manual → ဒုတိယ adjustment နဲ့ အချိန်ကို ပြန်ထား | `att.AttendanceAdjustment`, `att.AttendanceRecord` (UPDATE)                                                          | `hr.Employee`                                               |
| ATT-RS-05 | Future date refused၊ ဘာမှ မပြောင်းတဲ့ request refused၊ reason မပါဘဲ reject refused → reason နဲ့ reject (record မပြောင်း) → pending ကို withdraw (DELETE)                 | `att.AttendanceAdjustment`                                                                                           | `att.AttendanceRecord`                                      |
| ATT-RS-06 | OT 14 မိနစ် refused၊ 12 နာရီ 1 မိနစ် refused၊ 15 မိနစ် OK (ပြန်ဖျက်)၊ ရက်တူ ထပ် refused၊ 2 နာရီ approve၊ reject ထားတဲ့ ရက်လည်း block                                     | `att.OvertimeRecord`                                                                                                 | `att.AttendanceRecord`                                      |
| ATT-RS-07 | 19 Nov 2026 dashboard: Scheduled = present + late + half day + absent + on leave၊ Late filter နဲ့ exception list မှန်မမှန်                                               | —                                                                                                                    | `att.AttendanceRecord`, `lve.LeaveApplication`, `att.Shift` |

**ကျန်:** decided adjustment နဲ့ overtime (audit trail)၊ EMP006 / Hnin Ei Phyu ရဲ့ record က Source = `Manual`၊ Remarks = `Adjusted (ADJ-nnnn)`၊
Su Myat Noe ရဲ့ ဒီနေ့ check-in (punch ကို ပြန်ဖျက်လို့ မရ)၊ `att.EmployeeShiftAssignmentHistory`၊ `hr.EmployeeHistory`။

---

## 5. Leave (`leave.flow.spec.ts`)

**Draft → Submitted → Approved / Rejected → (Cancelled)**။ Leave balance ကို table မှာ မသိမ်းပါ။ `lve.LeavePolicy` (entitlement) ထဲက
approved + pending application တွေကို နုတ်ပြီး ခေါ်တိုင်း တွက်ပါတယ်။ ဒါကြောင့် cancel လုပ်ရင် ရက်ပြန်ရတယ်။

| Test     | Business flow                                                                                           | W                                                             | R                                                                |
| -------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| LV-RS-01 | နောက်နှစ် weekday တစ်ရက် casual leave draft → submit → remark နဲ့ approve → history → cancel (ရက်ပြန်ရ) | `lve.LeaveApplication` (Status, ActionedBy*, ApproverRemarks) | `lve.LeaveType`, `lve.LeavePolicy`, `att.Holiday`, `hr.Employee` |
| LV-RS-02 | Reason မပါဘဲ reject refused → reason နဲ့ reject → history                                               | `lve.LeaveApplication`                                        | (အထက်ပါအတိုင်း)                                                  |
| LV-RS-03 | Draft ကို confirm ပြီးမှ ဖျက်                                                                           | `lve.LeaveApplication` (DELETE)                               | —                                                                |
| LV-RS-04 | End date < start date ဆို refused၊ ဘာမှ မသိမ်း                                                          | —                                                             | —                                                                |

**ကျန်:** Cancelled (LV-RS-01) နဲ့ Rejected (LV-RS-02) application တွေ (Reason ထဲမှာ `RS-...`)၊ `lve.LeaveApplicationHistory`။ Balance က မူလအတိုင်း။

---

## 6. Recruitment (`recruitment.flow.spec.ts`)

**Job Opening** (Draft → Open → On hold / Filled / Closed) → **Candidate** → **Application** stage (Applied → Screening → Interview → Selected / Rejected)
→ **Interview** (score, result)။ Selected က employee ကို **မဖန်တီးပါ** (Employees မှာ HR က ကိုယ်တိုင် ထည့်ရ)။

| Test      | Business flow                                                                                                                                                                                                   | W                                                                     | R                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| REC-RS-01 | Vacancy draft → publish → candidate (email ကို lower case trim) → screening → interview book (stage အလိုအလျောက် Interview) → result မရှိဘဲ Select refused → score 5 → Selected → vacancy **Filled** → ပြန်ဖွင့် | `rec.JobOpening`, `rec.Candidate`, `rec.Application`, `rec.Interview` | `org.Department`, `hr.Employee` (interviewer EMP001), `hr.EmployeeBlacklist` |
| REC-RS-02 | Reason မပါ reject refused → reason နဲ့ reject → book ထားတဲ့ interview အလိုအလျောက် cancel                                                                                                                        | `rec.Application`, `rec.Interview`, `rec.JobOpening`, `rec.Candidate` | `hr.EmployeeBlacklist`                                                       |
| REC-RS-03 | Closing date < posting date refused၊ email တူ (စာလုံးအကြီးအသေးကွဲ) refused၊ On hold vacancy ကို လျှောက်လို့ မရ → resume → မှားထည့်တဲ့ application ဖျက် → candidate + vacancy ဖျက်                               | `rec.JobOpening`, `rec.Candidate`, `rec.Application` (DELETE)         | —                                                                            |

**ကျန်:** REC-RS-01/02 ရဲ့ vacancy (**Closed**)၊ candidate၊ application၊ interview (applicant ရှိတဲ့ vacancy ကို ဖျက်ခွင့်မရှိလို့)။ REC-RS-03 က အကုန် ဖျက်တယ်။

---

## 7. Do-not-rehire (`do-not-rehire.flow.spec.ts`)

ထွက်သွားတဲ့ ဝန်ထမ်းကို **do-not-rehire list** ထဲ reason နဲ့ ထည့် → candidate email တူရင် recruitment မှာ **flag** (employee နာမည်၊ reason မပြ)
→ **Lift** (reason လို) → ပြန်ထည့်။ Entry တွေကို lift ပဲ လုပ်လို့ ရတယ်၊ ဖျက်လို့ မရ။

| Test      | Business flow                                                                                         | W                                                             | R                      |
| --------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------- |
| BLK-RS-01 | ဝန်ထမ်းအသစ် hire → terminate → Cancel ဆို ဘာမှ မပြောင်း → reason မပါ refused → reason နဲ့ list ထည့်   | `hr.Employee`, `hr.EmploymentHistory`, `hr.EmployeeBlacklist` | `sec.AppUser`          |
| BLK-RS-02 | List row မှာ reason မပြ၊ details ထဲမှာပဲ ပြ                                                           | —                                                             | `hr.EmployeeBlacklist` |
| BLK-RS-03 | Do-not-rehire history ရှိတဲ့ ဝန်ထမ်းကို ဖျက်လို့ မရ                                                   | — (refused)                                                   | `hr.EmployeeBlacklist` |
| BLK-RS-04 | Add form မှာ former employee တွေပဲ ပေါ် (active Su Myat Noe မပေါ်)                                    | —                                                             | `hr.Employee`          |
| BLK-RS-05 | Email တူ candidate → flagged → lift (reason လို) → history အဖြစ် ကျန် → flag ပျောက် → candidate ဖျက်  | `rec.Candidate`, `hr.EmployeeBlacklist` (Lifted*)             | `hr.EmployeeBlacklist` |
| BLK-RS-06 | ပြန်ထည့် (reason 501 လုံး ရိုက်ရင် 500 ပဲ ယူ) → entry ဟောင်း lifted၊ အသစ် in force → profile ကနေ lift | `hr.EmployeeBlacklist`                                        | —                      |

**ကျန်:** run တိုင်း terminated ဝန်ထမ်း **"Kyaw Kyaw RS-..."** တစ်ယောက်နဲ့ lifted entry ၂ ခု (`hr.EmployeeBlacklist` + `hr.EmployeeBlacklistHistory`)။ In force entry မကျန်ပါ။

---

## 8. Grievances (`grievances.flow.spec.ts`)

**Draft → Submitted → Acknowledged → Investigation → Resolution proposed → Reviewed (approve / reject) → Closed → Archived**။
Employee၊ case manager၊ investigator၊ reviewer (proposal တင်သူ မဟုတ်ရ) ဆိုပြီး လူ ၄ မျိုး ပါတယ်။ Draft ကလွဲရင် case ကို ဖျက်လို့ မရပါ။

| Test      | Business flow                                                                                                                        | W                                                                                                                                   | R              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| GRV-RS-01 | Draft အလွတ် save refused → pay grievance ဆို anonymous မရ → declaration မပါ submit refused → draft ကို ဖျက် (HR မမြင်ခဲ့)            | `grv.Case`, `grv.CaseSubmitter` (INSERT ပြီး DELETE)                                                                                | `grv.Category` |
| GRV-RS-02 | နာမည်နဲ့ submit → case number + Submitted၊ ပြင်မရ → Case Management မှာ ကိုယ့် case ကို မမြင်ရ                                       | `grv.Case`, `grv.CaseSubmitter`, `grv.StatusHistory`, `grv.AuditLog`, `app.Notification`                                            | `grv.Category` |
| GRV-RS-03 | HR က case မှတ်တမ်းတင် → acknowledge (target date အတိတ် refused) → investigator ချ → investigation → internal note → employee ကို မေး | `grv.Case`, `grv.StatusHistory`, `grv.Assignment`, `grv.InvestigationNote`, `grv.Communication`, `grv.AuditLog`, `app.Notification` | `hr.Employee`  |
| GRV-RS-04 | Resolution propose → proposer ကိုယ်တိုင် approve/reject option မရ (Reviews workspace မှာလည်း)                                        | `grv.ResolutionProposal`, `grv.Case`, `grv.StatusHistory`, `grv.AuditLog`, `app.Notification`                                       | —              |
| GRV-RS-05 | Reason မပါ reject refused → reject → reopen (reason လို) → ထပ် reject → archive → Archived filter မှာ read-only                      | `grv.Case` (RejectionReason, ArchivedAtUtc)၊ `grv.StatusHistory`, `grv.AuditLog`, `app.Notification`                                | —              |
| GRV-RS-06 | Category code စာလုံးသေး/space refused → create → မသုံးတဲ့ category ဖျက် → case သုံးနေတဲ့ category ဖျက်မရ                             | `grv.Category`                                                                                                                      | `grv.Case`     |

**ကျန်:** GRV-RS-02 ~ 05 ရဲ့ case တွေ (Subject ထဲမှာ `RS-...`) နဲ့ သူတို့ရဲ့ history, audit, notification အားလုံး။

---

## 9. Performance / KPI (`performance.flow.spec.ts`)

**Category → Template** (KPI definition) → **Evaluation Period** (Draft → Active → Completed → Closed) → ဝန်ထမ်းကို **Scorecard** ချ
(item weight စုစုပေါင်း 100% ဖြစ်မှ finalize) → employee results → manager review → HR final review။ **Rating Band** က score ကို label ပေးတယ်။

| Test      | Business flow                                                                                                                                                                                                                                                                                                                            | W                                                                                | R                                               |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------- |
| KPI-RS-01 | Category (code ထပ် refused: "<CODE> is already used") → "Percent, capped" radio နဲ့ "higher is better, cap 120%" template (target 0 နဲ့ cap မပါ refused) + "lower is better" ရွေးရင် form က "Percent, capped" ကို ပြောင်းပြီး cap လို → template သုံးနေရင် category ဖျက်မရ (form ထဲက Delete) → clean-up (template ၂ ခု၊ ပြီးမှ category) | `kpi.Category`, `kpi.Template` (+ `kpi.TemplateHistory`)                         | `org.Department`                                |
| KPI-RS-02 | "Add period" → Monthly radio၊ end < start refused ("Must be after the start date")၊ type တူ ရက်ထပ် refused ("Overlaps ...") → row ရဲ့ details ကနေ activate → Active ဖြစ်ရင် name နဲ့ due date ပဲ ပြင်ရ (ကျန် field တွေ disabled၊ Delete မရှိ)                                                                                            | `kpi.EvaluationPeriod` (+ History)                                               | `org.Company`, `kpi.Scorecard`                  |
| KPI-RS-03 | ကိုယ့် scorecard ကို ကိုယ် plan မရ → period chip + "Add <code> ·" chip နဲ့ KPI ၂ ခု (40+35၊ 105% ဆို "more than 100%") → 75% ဆို finalize မရ → plan ထဲက chip နဲ့ TRAINING-DONE ထည့်ပြီး weight 25 = 100% → finalize (reviewer နာမည်ပြ၊ history "Plan finalized") → details ကနေ complete → close                                          | `kpi.Scorecard`, `kpi.ScorecardItem`, `kpi.ReviewAction`, `kpi.EvaluationPeriod` | `kpi.Template`, `kpi.RatingBand`, `hr.Employee` |
| KPI-RS-04 | ကိုယ့် scorecard က review queue ထဲ မပါ၊ ဖွင့်ရင်လည်း decision မပေး ("This is your own scorecard")၊ manager stage scorecard ကို reason မပါ return လုပ်ရင် refused ("Say what should change ...")၊ မပို့ခင် cancel                                                                                                                         | —                                                                                | `kpi.Scorecard`, `kpi.ReviewAction`             |
| KPI-RS-05 | Rating band ကို min score ကြီးရာကနေ စီပြ (စီထားတာ စစ်)၊ start score တူ band refused ("... already starts at 75") → dashboard ၃ view နဲ့ report ဖွင့်                                                                                                                                                                                     | —                                                                                | `kpi.RatingBand`, `kpi.Scorecard*`              |

**ကျန်:** ဝေးတဲ့ အနာဂတ်က `RS-...` evaluation period (**Closed**၊ final) နဲ့ အဲဒီ period ရဲ့ scorecard, item, review action တွေ။

---

## 10. Payroll (`payroll.flow.spec.ts`) — နောက်ဆုံးမှ run ပါ

**Salary Component** (earning / deduction, fixed / % of basic) → **Salary Structure** (component အစု, earning အနည်းဆုံး ၁ ခု)
→ **Salary Assignment** (ဝန်ထမ်း + structure + basic, grade band အတွင်း) → **Payroll Period / Run**
(Draft → Process → Pending Approval → Approved → Paid)။ Process လုပ်သူ approve မလုပ်ရ (separation of duties)။ Paid က final။

| Test      | Business flow                                                                                                                                                                                                                                             | W                                                                                                                                                        | R                                                                                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PAY-RS-01 | Allowance: 120% refused (≤100)၊ fixed 0 refused၊ code HOUSING ထပ် refused → fixed 25000 save → structure သုံးနေတဲ့ Housing ဖျက်မရ                                                                                                                         | `pay.SalaryComponent`                                                                                                                                    | `pay.SalaryStructureComponent`                                                                                                                                                                      |
| PAY-RS-02 | Income tax တစ်ခုတည်းနဲ့ structure refused → allowance ထည့် save → structure သုံးနေတဲ့ component ဖျက်မရ                                                                                                                                                    | `pay.SalaryStructure`, `pay.SalaryStructureComponent`                                                                                                    | `pay.SalaryComponent`                                                                                                                                                                               |
| PAY-RS-03 | Hnin Ei Phyu ကို 5,000,000 (G6 band ကျော်) refused၊ join မတိုင်ခင် ရက် refused → 3,000,000 Scheduled → ရက်တူ ထပ် refused → structure ဖျက်မရ → clean-up                                                                                                    | `pay.SalaryAssignment` (+ History)                                                                                                                       | `hr.Employee`, `org.JobGrade`, `pay.SalaryStructure`                                                                                                                                                |
| PAY-RS-04 | နောက်လ period နဲ့ period ရှိပြီးသား လ မပေး၊ March 2025 ကို 15 Feb 2025 pay date refused၊ ဘာမှ မသိမ်း                                                                                                                                                                              | —                                                                                                                                                        | `pay.PayrollRun`                                                                                                                                                                                    |
| PAY-RS-05 | 2025 period ၂ ခု create → အရင်လ ဖွင့်ထားရင် နောက်လ process refused → အရင်လ ဖျက် → process (Pending Approval) → ကိုယ်တိုင် approve refused → gross − deductions = net → history → My Payslips မှာ မပေါ် → return to draft (reason) → payslip ပျောက် → ဖျက် | `pay.PayrollRun` (+ `pay.PayrollRunHistory`)၊ `pay.Payslip`, `pay.PayslipLine`, `pay.PayrollRunWarning` (process မှာ INSERT၊ return to draft မှာ DELETE) | `hr.Employee`, `org.Position`, `org.Department`, `pay.SalaryAssignment`, `pay.SalaryStructure`, `pay.SalaryComponent`, `lve.LeaveApplication`, `lve.LeaveType`, `att.OvertimeRecord`, `att.Holiday` |
| PAY-RS-06 | Paid period မှာ View ပဲ ပေး → Su Myat Noe ရဲ့ နောက်ဆုံး payslip (ကိုယ့်ဟာ၊ bank masked၊ print ရ)                                                                                                                                                          | `pay.PayslipView` (payslip ကို **ပထမဆုံး ဖွင့်တဲ့အခါ** INSERT)                                                                                           | `pay.PayrollRun`, `pay.Payslip`, `pay.PayslipLine`                                                                                                                                                  |

**ကျန်:** `pay.PayrollRunHistory`၊ `pay.SalaryAssignmentHistory` ထဲက ဖျက်ပြီးသား row တွေ၊ `pay.PayslipView` တစ်ကြောင်း (ပထမ run မှာ)။
Period မ approve / မ paid လုပ်ပါ။ Draft period တစ်ခု ကျန်နေရင် နောက်လ process အားလုံး block ဖြစ်လို့ afterAll က ဖျက်ပေးပါတယ်။

### 10b. Overtime policies (`overtime-policy.flow.spec.ts`)

**Overtime Policy** (company / grade / employment type + ရက်) → **Overtime request** → Approve → **Payroll process** → payslip OT line + အသေးစိတ်။
Policy က March 2025 တစ်လပဲ သက်ရောက်ပြီး period ကိုလည်း test က ကိုယ်တိုင် ဖန်တီး၊ ဖျက်ပါတယ်။

| Test | Business flow | W | R |
| --- | --- | --- | --- |
| OTP-RS-01 | APEX Technologies အတွက် တစ်နာရီ 1,700 policy (preview 4,250) → ရက်ထပ်တဲ့ policy refused → shift ချိန်ထဲ OT 10:00–12:00 refused → EMP007 OT 20:00–22:30 → approve → March 2025 process → payslip "2.5 h × 1700" + အသေးစိတ် 4,250.00 → သုံးပြီး policy ကို screen မှာ Edit/Delete မပေး၊ API က 409 → return to draft → period ဖျက် → policy ဖျက် | `pay.OvertimePolicy`, `pay.OvertimePolicyRate` (+ History)၊ `att.OvertimeRecord`၊ `pay.PayrollRun` (+ History)၊ `pay.Payslip`, `pay.PayslipLine`, `pay.PayslipOvertime` (process မှာ INSERT၊ return to draft မှာ DELETE) | `hr.Employee`, `org.Company`, `att.Shift`, `att.EmployeeShiftAssignment`, `att.Holiday`, `pay.SalaryAssignment` |

**ကျန်:** March 2025 က EMP007 ရဲ့ approved `att.OvertimeRecord` တစ်ကြောင်း (run တိုင်း တစ်ကြောင်း တိုး)၊ history နဲ့ activity row တွေ။ Test တစ်ဝက်မှာ ရပ်ရင် afterAll က period နဲ့ policy ကို ဖျက်ပေးပါတယ်။

---

## 11. Settings (`settings.flow.spec.ts`)

**General settings** (organization name, contact email, time zone, date format, currency) → **Role** (user တွေကို အုပ်စုဖွဲ့တာ)
→ **Permission matrix** (role တစ်ခုချင်း၊ module တစ်ခုချင်း View / Create / Edit / Delete ...၊ View မပါရင် တခြား grant မရ)
→ **User** (current employee တစ်ယောက်ကို account တစ်ခု၊ name နဲ့ email က employee record ကနေ ယူ၊ initial password နဲ့ စ)။

Built-in role တွေ၊ HR Administrator ရဲ့ permission တွေနဲ့ Su Myat Noe ရဲ့ ကိုယ်ပိုင် account ကို **ပြင်ကြည့်တာ မလုပ်ပါဘူး**။ Server က
refuse မလုပ်ခဲ့ရင် administrator က system ထဲက ပိတ်ခံရနိုင်လို့ပါ။ Screen မှာ action မပေးတာ (menu ထဲ မပါ၊ matrix lock ဖြစ်) ကိုပဲ စစ်ပါတယ်။

| Test      | Business flow                                                                                                                                                                                                                                                                  | W                                                                                  | R                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| SET-RS-01 | Name အလွတ်၊ email `hr-at-example`၊ currency `mmk` ဆို refused (API ကို ဘာမှ မပို့) → Reset → name ပြောင်း save → reload လုပ်လည်း ကျန် → မူလ name ပြန်ထား                                                                                                                       | `cfg.GeneralSettings`, `app.ActivityLog`                                           | —                                                                   |
| SET-RS-02 | HR Administrator က Built-in၊ Delete မပေး → role အသစ် → နာမည်တူ refused → Recruitment Create ကို grant ရင် View ပါလာ၊ View ဖြုတ်ရင် အကုန်ပြုတ် → save → reload → Reset → HR Administrator matrix lock → Cancel ပြီးမှ confirm နဲ့ ဖျက်                                          | `sec.Role`, `sec.RolePermission` (role ဖျက်ရင် cascade ဖျက်), `app.ActivityLog`    | `sec.PermissionModule`, `sec.PermissionModuleAction`, `sec.AppUser` |
| SET-RS-03 | ကိုယ့် row မှာ Delete / Send password reset မပေး → form အလွတ် refused → account ရှိပြီးသား (EMP002) နဲ့ ထွက်သွားသူ (EMP044) မပေါ်ရ → current employee တစ်ယောက်ကို test role နဲ့ account ဆောက် → ထပ်မပေါ် → user ရှိနေတဲ့ role ကို Inactive / Delete မရ → user ဖျက် → role ဖျက် | `sec.Role`, `sec.AppUser`, `auth.User` (sign-in၊ ဖျက်ရင် အတူပါ), `app.ActivityLog` | `hr.Employee`, `sec.Role`                                           |

**ကျန်:** `app.ActivityLog` သာ။ Role, permission, user, sign-in အကုန် ဖျက်ပြီး general settings ကို မူလတန်ဖိုး ပြန်ထားပါတယ် (afterAll safety net ပါ)။
User ရဲ့ initial password ကို run တိုင်း random ထုတ်ပြီး ဘယ်မှာမှ print မလုပ်ပါဘူး။ ဒါပေမဲ့ Playwright trace ထဲက "fill" action မှာတော့
မြင်ရနိုင်ပါတယ်။ Account ကို test ထဲမှာပဲ ဖျက်လိုက်လို့ အဲဒီ password နဲ့ ဘယ်သူမှ sign in မဝင်နိုင်ပါဘူး။

**ဒီ test က တွေ့ပြီး ပြင်ခဲ့တဲ့ app bug (2026-11-28):** API mode မှာ Settings > Users > Add user ရဲ့ Employee list ထဲမှာ ထွက်သွားပြီးသား
ဝန်ထမ်း (EMP044, Terminated၊ exit date 2026-06-15) ပေါ်နေခဲ့ပါတယ်။ `/api/employees/query` ရဲ့ list item (`EmployeeListItemDto`) ထဲမှာ exit date
မပါလို့ UI က `exitDate: null` လို့ ယူခဲ့တာပါ။ Server ကတော့ "Choose a current employee." နဲ့ refuse လုပ်ခဲ့ပါတယ်။ အခု list item မှာ `ExitDate`
ပါလာပြီး do-not-rehire page နဲ့ payroll processing ကလည်း ဒီ exit date ကို သုံးပါတယ်။

---

## 12. Leave setup (`leave-setup.flow.spec.ts`)

**Leave type** (ခွင့်အမျိုးအစား: code၊ တစ်နှစ်ရတဲ့ ရက်၊ တစ်ခါတည်း အများဆုံး ယူနိုင်တဲ့ ရက်၊ carry forward၊ ဘယ်သူ ယူခွင့်ရှိလဲ)
→ **Leave policy** (group တစ်ခု, ဥပမာ job grade / employment type / အားလုံး, ကို type တစ်ခုအတွက် ရက်ဘယ်လောက် ပေးမလဲ)။
Group တစ်ခုမှာ active policy တစ်ခုပဲ ရှိခွင့်ရှိပါတယ်၊ နှစ်ခုရှိရင် ဝန်ထမ်းတစ်ယောက်က ရက် နှစ်မျိုး ရသွားနိုင်လို့ပါ။ Leave balance ကို
policy ကနေ တွက်တာမို့ seed type နဲ့ policy တွေကို မပြင်ပါဘူး။ ဒါကြောင့် ဘယ်ဝန်ထမ်းရဲ့ balance မှ မပြောင်းပါဘူး။

| Test      | Business flow                                                                                                                                                                                                                                          | W                                                     | R                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ----------------------------------------- |
| LVS-RS-01 | Annual leave (application ရှိ) မှာ Delete မပေး → form အလွတ် refused → single request > တစ်နှစ် refused → carry forward > တစ်နှစ် refused → Women only နဲ့ create → days 15 ပြင် (code ပြင်မရ) → code `AL` ထပ် refused → Cancel ပြီးမှ confirm နဲ့ ဖျက် | `lve.LeaveType`, `app.ActivityLog`                    | `lve.LeaveApplication`, `lve.LeavePolicy` |
| LVS-RS-02 | Type အသစ် → အားလုံးအတွက် 10 ရက် base policy → group တူ policy ထပ်ဆောက်ရင် form က clash policy ကို နာမည်နဲ့ ပြပြီး မသိမ်း → Part-time group ဆို ဆောက်လို့ရ → policy ၂ ခု သုံးနေတဲ့ type ကို ဖျက်လို့ မရ → policy တွေ ဖျက် → type ဖျက်                   | `lve.LeaveType`, `lve.LeavePolicy`, `app.ActivityLog` | `org.JobGrade`, `lve.LeaveApplication`    |

**ကျန်:** `app.ActivityLog` သာ။ Type နဲ့ policy အားလုံးကို ဖျက်ပါတယ် (afterAll safety net ပါ)။ Test type ရှိနေတုန်းမှာ Leave Balances မှာ
အဲဒီ type ကို ခဏ မြင်ရနိုင်ပါတယ်။

---

## 13. Excel import / export (`excel.flow.spec.ts`)

**Template download** → file ဖြည့် → **upload** → column တွေ template နဲ့ ကိုက်လား (**Check file** = inspect) → row တစ်ခုချင်း စစ်
(**Validate file** = API က handler တွေကို transaction ထဲမှာ run ပြီး rollback လုပ်တာမို့ ဘာမှ မသိမ်းသေး၊ batch ပဲ ဆောက်) → **Import now**
(All or nothing / Valid rows only) → **Import history**။ Export ကတော့ list ရဲ့ filter အတိုင်း workbook ထုတ်ပေးပါတယ်။
Import ကို **job grade** ပေါ်မှာ run ပါတယ် (record အသေးဆုံးဖြစ်ပြီး ဖျက်ရလွယ်လို့ပါ)။ Code တွေက `X` / `Y` / `Z` + run id ရဲ့ နောက်ဆုံး ၅ လုံးပါ။

| Test      | Business flow                                                                                                                                                                                                                                                                                                                                                       | W                                                                       | R                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------ |
| XLS-RS-01 | Job grades list → Import → template download → valid grade ၁ ခု၊ max < min grade ၁ ခု၊ code ထပ် row ၁ ခု ပါတဲ့ file → Validate: ၃ row၊ ပြဿနာ ၂ ခု → report download → All or nothing မပေး → valid row ပဲ import (1 inserted, 2 skipped) → history မှာ "Completed with errors"၊ problem ၂ ခု → list မှာ grade ပေါ် → filter နဲ့ export လုပ်ရင် row ၁ ခု → grade ဖျက် | `app.ImportBatch`, `app.ImportIssue`, `org.JobGrade`, `app.ActivityLog` | `org.Position`, `hr.EmployeeOrgLink` |
| XLS-RS-02 | Text file ကို `.xlsx` လို့ နာမည်ပြောင်းထားရင် content နဲ့ စစ်ပြီး refused → `.csv` ကို ချက်ချင်း refused → template နဲ့ မကိုက်တဲ့ column တွေကို map မလုပ်မချင်း Validate ကို disable                                                                                                                                                                                | — (Validate မရောက်လို့ batch မဆောက်)                                    | —                                    |

**ကျန်:** Import batch တစ်ခုနဲ့ သူ့ရဲ့ problem ၂ ခု (`app.ImportBatch`, `app.ImportIssue`၊ history က batch တိုင်းကို design အရ သိမ်းထားပါတယ်)
နဲ့ `app.ActivityLog`။ Grade ကို ဖျက်ပါတယ် (afterAll safety net ပါ)။ API က upload လုပ်တဲ့ file ကို သူ့ disk ပေါ်မှာ ၃၀ မိနစ် သိမ်းထားပါတယ်။

**Test tool မှတ်ချက်:** API က workbook တွေကို Open XML SDK နဲ့ ရေးပါတယ် (`<x:sheet>` လို namespace prefix၊ absolute part name၊ BOM)။ Excel က
ဖွင့်လို့ရပေမဲ့ exceljs က မဖတ်နိုင်လို့ download လုပ်တဲ့ file တွေကို test ထဲက `readSheets` နဲ့ ဖတ်ပါတယ်။ App bug မဟုတ်ပါ။

---

## 14. Dashboard, activity, notifications (`dashboard.flow.spec.ts`)

**Dashboard** က record တွေကို ရေတွက်ပြတာပါ (`/api/dashboard/summary`)။ **Activity feed** (`app.ActivityLog`) က audit trail ပါ:
save လုပ်တဲ့ change တိုင်းကို same transaction ထဲမှာ entry တစ်ခု ရေးပြီး ပြင်လို့ ဖျက်လို့ မရပါဘူး။ **Notification** တွေကို seed က ထည့်တာပဲ ရှိပါတယ်၊
HR change တွေက notification မဆောက်ပါဘူး (grievance ကလွဲရင်)။

Notification ကို read လို့ **မ mark လုပ်ပါဘူး** (ပြန်ပြင်လို့ မရလို့ပါ)။ Dashboard ကနေ leave ကိုလည်း **approve မလုပ်ပါဘူး**၊ run နှေးပြီး Undo မမီရင်
seed ထဲက request ကို အပြီးတိုင် ဆုံးဖြတ်မိသွားမှာမို့ပါ။

| Test      | Business flow                                                                                                                                                                                                                                     | W                                  | R                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| DSH-RS-01 | "Employees" = Resigned / Terminated မဟုတ်တဲ့ ဝန်ထမ်း (API နဲ့ employee list နဲ့ တိုက်) → New joiners → Present = on time + late + half day / due → waiting leave = Submitted application → Employees figure က list ကို ဖွင့်                      | —                                  | `hr.Employee`, `att.AttendanceRecord`, `att.Shift`, `lve.LeaveApplication`, `rec.JobOpening`, `pay.PayrollRun` |
| DSH-RS-02 | Activity / notification အရေအတွက် မှတ် → leave type ဆောက် → dashboard မှာ "created" (actor Su Myat Noe) → code `AL` ထပ် refused၊ activity +1 ပဲ → type ဖျက် → "deleted" ပေါ်၊ activity +2 → notification မတိုး၊ feed မှာ edit / delete button မရှိ | `lve.LeaveType`, `app.ActivityLog` | `app.ActivityLog`, `app.Notification`                                                                          |

**ကျန်:** DSH-RS-02 ရဲ့ activity entry ၂ ခု (created, deleted)။ Feed က append-only ဖြစ်လို့ပါ။ Leave type ကို ဖျက်ပါတယ် (afterAll safety net ပါ)။

---

## 15. Cross-module (`cross-module.flow.spec.ts`)

Module တစ်ခုရဲ့ record က တခြား module ရဲ့ အလုပ်ကို ပြောင်းစေတဲ့ flow တွေပါ။

- **X-RS-01:** Attendance ရဲ့ **holiday** က Leave ရဲ့ **ရက်တွက်ပုံ** ကို ပြောင်းပါတယ်။ Leave ကို working day နဲ့ တွက်လို့ weekend နဲ့ holiday ကို balance ထဲက မနုတ်ပါဘူး။
- **X-RS-02:** **Role** က user ဘာမြင်ရမလဲ၊ ဘာလုပ်ရမလဲ ဆုံးဖြတ်ပြီး **server** က request တိုင်းမှာ စစ်ပါတယ်။ Recruitment မှာ "HR all, managers own" rule ရှိပါတယ်:
  `recruitment:Edit` ရှိသူက opening အားလုံးကို မြင်ရပြီး View ပဲ ရှိသူက ကိုယ်တိုင် hiring manager ဖြစ်တဲ့ opening တွေကိုပဲ မြင်ရပါတယ်။

X-RS-02 က test user account တစ်ခု ဆောက်ပြီး session အလွတ်နဲ့ ဒုတိယ browser တစ်ခုမှာ အဲဒီ user နဲ့ sign in ဝင်ပါတယ်။ Password ကို run တိုင်း random ထုတ်ပြီး
print မလုပ်ပါဘူး (trace ထဲက "fill" step မှာတော့ မြင်ရနိုင်ပါတယ်)။ Account ကို test ထဲမှာပဲ ဖျက်ပါတယ်။

| Test    | Business flow                                                                                                                                                                                                                                                                                                                                  | W                                                                               | R                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| X-RS-01 | နောက်နှစ်ထဲက holiday မရှိတဲ့ တနင်္လာ–သောကြာ ရှာ (EMP006 ရဲ့ Annual leave form = 5 ရက်) → ဗုဒ္ဓဟူးကို company holiday ထည့် → form = 4 ရက် → holiday ဖျက် → 5 ရက် ပြန်ဖြစ် (leave ကို မသိမ်း)                                                                                                                                                    | `att.Holiday`, `app.ActivityLog`                                                | `lve.LeaveType`, `lve.LeavePolicy`, `lve.LeaveApplication`, `hr.Employee` |
| X-RS-02 | Recruitment View + Dashboard View role → current employee တစ်ယောက်ကို account → အဲဒီ user နဲ့ sign in → sidebar မှာ Recruitment ပဲ (Employees / Payroll / Settings မရှိ) → `/employees/list` က `/forbidden` → Job openings မှာ သူ hiring manager ဖြစ်တဲ့ opening ပဲ၊ Add button မရှိ → API ကို တိုက်ရိုက် POST ရင် 403 → account နဲ့ role ဖျက် | `sec.Role`, `sec.RolePermission`, `sec.AppUser`, `auth.User`, `app.ActivityLog` | `hr.Employee`, `rec.JobOpening`, `sec.RolePermission`                     |

**ကျန်:** `app.ActivityLog` သာ။ Holiday, account, sign-in, role အကုန် ဖျက်ပါတယ် (afterAll safety net ပါ)။

---

## 16. Run ပြီးရင် database ကို ကိုယ်တိုင် စစ်ရန် (read-only SQL)

Project hook က Claude ကို DB command run ခွင့် မပေးလို့ SSMS / Azure Data Studio မှာ ကိုယ်တိုင် run ပါ။ အားလုံး `SELECT` သာ။
`RS-XXXX` နေရာမှာ HTML report (step title တွေ) ထဲက run id ကို ထည့်ပါ။

```sql
-- Run တစ်ခုလုံးက ဘာတွေ လုပ်ခဲ့လဲ (module အားလုံး)
SELECT Id, Category, Message, ActorName, OccurredAtUtc
FROM app.ActivityLog
WHERE OccurredAtUtc >= DATEADD(HOUR, -2, SYSUTCDATETIME())
ORDER BY Id DESC;

-- Leave: ကျန်ခဲ့တဲ့ application တွေနဲ့ status ပြောင်းလဲမှု (temporal history)
SELECT ApplicationNo, Status, ActionedByName, ApproverRemarks, ValidFromUtc, ValidToUtc
FROM lve.LeaveApplication FOR SYSTEM_TIME ALL
WHERE Reason LIKE '%RS-XXXX%'
ORDER BY ApplicationNo, ValidFromUtc;

-- Attendance: adjustment နဲ့ ပြင်ခံရတဲ့ record
SELECT EmployeeId, [Date], CheckIn, CheckOut, LateMinutes, Status, Source, Remarks
FROM att.AttendanceRecord
WHERE Remarks LIKE 'Adjusted (ADJ-%' ORDER BY [Date] DESC;

-- Recruitment: ကျန်ခဲ့တဲ့ vacancy (Closed)
SELECT Code, Title, Status, Vacancies, PostedOn, ClosingDate
FROM rec.JobOpening WHERE Title LIKE '%RS-%' ORDER BY Id DESC;

-- Grievance: case နဲ့ audit trail
SELECT c.CaseNo, c.Status, a.Action, a.ActorRole, a.Detail, a.OccurredAtUtc
FROM grv.[Case] c JOIN grv.AuditLog a ON a.CaseId = c.Id
WHERE c.Subject LIKE '%RS-XXXX%' ORDER BY a.Id;

-- Payroll: ဖျက်ပြီးသား run ကိုလည်း history ထဲမှာ မြင်ရ
SELECT * FROM pay.PayrollRun FOR SYSTEM_TIME ALL
WHERE ValidFromUtc >= DATEADD(HOUR, -2, SYSUTCDATETIME());
```

Data ကို မူလအတိုင်း ပြန်ထားချင်ရင် backup ကို restore လုပ်ပါ၊ ဒါမှမဟုတ် seed script ကို ပြန် run ပါ
([LOCAL-DEV-SETUP.md](LOCAL-DEV-SETUP.md) အဆင့် 5–7)။
