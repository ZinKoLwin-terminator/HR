# ဖောင်တစ်ခုချင်းစီရဲ့ အဓိပ္ပာယ်၊ လက်တွေ့အကြောင်းရင်း၊ ဆက်စပ်မှု

ဒီဖိုင်က module တစ်ခုချင်းရဲ့ ဖောင် (record) တွေကို ရှင်းပါတယ်: ဘာလဲ၊ ဘာကြောင့်လိုလဲ၊ ဘာကို မှီလဲ၊ ဘယ်ဟာတွေက သူ့ကို မှီလဲ။

- **အခြေခံ:** `ui/src/app/core/models` ရဲ့ id reference တွေ၊ API handler တွေ (`api/src/Apex.Hrms.Application`) နဲ့ database
  schema (`HR DBPJ/`) ရဲ့ foreign key တွေ။ စစ်ခဲ့တဲ့ရက်: 2026-11-22၊ branch `integrate/all-features`။
- **"လက်တွေ့မှာ ဘာကြောင့်လိုလဲ"** column က HR လုပ်ငန်း အထွေထွေ အသိပါ။ ဒီ app ရဲ့ code ကနေ ထုတ်ထားတာ မဟုတ်ပါ။
- **Field အသေးစိတ်:** [FORM-FIELD-REFERENCE.md](FORM-FIELD-REFERENCE.md)။ **Save နှိပ်ရင် ဘာစစ်လဲ၊ message ဘာပေါ်လဲ:**
  [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md)။
- **ဥပမာ data:** App ရဲ့ seed (APEX ကုမ္ပဏီ ၃ ခု AHT/AHL/AHV၊ EMP001 Thura Aung၊ EMP002 Su Myat Noe၊ EMP006 Hnin Ei Phyu …)
  ကို [E2E-FORM-EXAMPLE-DATA.md](E2E-FORM-EXAMPLE-DATA.md) နဲ့ [test-data/README.md](test-data/README.md) မှာ ကြည့်ပါ။
  အလွတ်ကစပြီး တစ်ကြောင်းချင်း ထည့်ကြည့်ချင်ရင် [EXAMPLE-DATA-GOLDEN-LOTUS.md](EXAMPLE-DATA-GOLDEN-LOTUS.md) ကို သုံးပါ။
- Data အားလုံး **စိတ်ကူးယဉ်** ပါ။ Payroll rule တွေက **demonstration** သက်သက်ပါ။ ဥပဒေအရ တွက်နည်း မဟုတ်ပါ။

### Mode ၂ မျိုး (ဖတ်ခင် သိထားပါ)

ဖောင်တွေက mode ၂ မျိုးလုံးမှာ တူပါတယ်။ နောက်ကွယ်က ဘယ်သူ စစ်လဲ ဆိုတာပဲ ကွာပါတယ်။

|  | Mock mode (default၊ GitHub Pages demo) | API mode (`npm run start:api`) |
|---|---|---|
| Data | Browser ထဲက sample data | .NET API → SQL Server |
| Sign-in | Browser storage ထဲက simulation | ASP.NET Core Identity cookie session |
| Permission | Menu နဲ့ button ကို ဖျောက်ရုံပါ။ **ဘာကိုမှ မကာကွယ်ပါ** | Request **တိုင်း** `module:Action` (`sec.RolePermission`) ကို စစ်ပါတယ်။ မရှိရင် 403 |
| ဘယ်သူ့ data မြင်ရလဲ | Simulation သာ | Row scoping: Own / Team / All (section ၁၀) |
| Business rule | Mock service တွေက အများစုကို အတုယူပါတယ် (တချို့ ကွာ) | **Server က authority** ပါ |

ဒီဖိုင်ထဲက rule တွေကို API mode အတိုင်း ရေးထားပါတယ်။ Mock mode မှာ ကွာတာကို နေရာတိုင်းမှာ ဖော်ပြထားပါတယ်။

---

## ၁။ ဆက်စပ်မှုပုံ (အကြီးကြီး)

`A → B` ဆိုတာ "A က B ကို id နဲ့ ကိုးကားတယ်" (A ဖန်တီးမယ်ဆို B က အရင်ရှိရမယ်)။

```
ORGANIZATION (ဖွဲ့စည်းပုံ)                 SHIFT (အလုပ်ချိန်)       LEAVE TYPE
Company ◄─ Branch ◄─ Department ◄─ Section        │                     │
                        ▲   ▲                      │                 Leave Policy ──► Job Grade
Job Grade ◄─────── Position ──► (reports to Position)                    │
   ▲                  ▲                            ▼                     ▼
   │                  │                      ┌──────────────────────────────┐
   └──────────────────┴──────────────────────┤          EMPLOYEE            ├──► manager (Employee)
                                             └──┬────┬────┬────┬────┬─────┘     ⇒ Reporting Structure၊ Team tier
                       ┌─────────────────────────┘    │    │    │    └────────────────┐
                       ▼                              ▼    ▼    ▼                     ▼
     Documents / History /       Attendance Record   Leave App  Overtime          User account ──► Role ──► Permissions
     Do-not-rehire                     ▲                │         │               (ဝန်ထမ်းနဲ့ ချိတ်)        (module:Action)
                         Adjustment ───┘                │         │
                                                        ▼         ▼
SALARY: Component ◄─ Structure ◄─ Salary Assignment (Employee + basic) ──► Payroll Run ──► Payslip ──► My Payslips
                                                                 ▲            ▲                       (Approved/Paid ပဲ)
                                       Approved Overtime + Unpaid Leave + ကာလအတွင်း join/exit ──┤
            Overtime Policy (Company? / Job Grade? / Employment type?၊ ရက်စွဲ) ──► OT နှုန်း ──┘

HOLIDAY CALENDAR + weekend setting ┄┄► Leave ရက်တွက် (save တုန်း) · Payroll working days (process တုန်း)
                                   ┄┄► Check in (Present၊ late မတွက်) · Attendance dashboard (Scheduled ထဲ မထည့်)
                                   ┄┄► Overtime ရဲ့ ရက်အမျိုးအစား (Normal / Rest day / Public / Company holiday၊ shift အလုပ်ရက်နဲ့တွဲ)

RECRUITMENT: Job Opening ◄─ Application ─► Candidate        Application ◄─ Interview ─► Interviewer (Employee)
             (department + hiring manager = Employee)       Selected ⇒ (လက်နဲ့) Employee အသစ်ထည့်
```

**နောက်ထပ် module တွေ**

```
SHIFT ROTATION (section ၄)
Shift ◄── Rotation Pattern Step (shift ဒါမှမဟုတ် Off × ရက်) ──► Rotation Pattern
Employee ◄── Shift timeline row (Fixed: Shift / Rotation: Pattern + cycle start / Removed) ──► Shift? · Rotation Pattern?
Shift timeline ┄┄► ရက်တစ်ရက်ရဲ့ shift (resolver) ┄┄► Check in · Overview · Work schedule · Overtime · Fines · Attendance bonus

PERFORMANCE (KPI)
KPI Category ◄─ KPI Template ──► Department? (ဒီဌာနသားပဲ assign ရ)
Company ◄─ Evaluation Period            Rating Band (score → label)
Scorecard = Employee + Period (+ placement copy၊ reviewer = plan finalize တုန်းက manager)
   └─ Scorecard Item = Template ရဲ့ copy (target၊ weight၊ scoring) ──► Evidence file

GRIEVANCE
Grievance Category ◄─ Case ──► တိုင်ကြားသူ (Employee ဒါမှမဟုတ် anonymous pseudonym)
                       │       တိုင်ကြားခံရသူ (Employee?)၊ Department?
                       ├─ Assignment ──► Investigator (Employee)
                       ├─ Note / Message / Status history (ပြင်မရ၊ ဖျက်မရ)
                       └─ Resolution proposal ──► Reviewer approve

စနစ်တစ်ခုလုံး ဖြတ်သွားတာ
Excel import ──► Organization / Employees / Salary assignment / Shift assignment (API နဲ့ တူတဲ့ handler)
Excel export ◄── အထက်ပါ + Attendance / Leave / Leave balance / KPI / Grievance
Action အရေးကြီးတိုင်း ──► Activity log ──► Dashboard (Recent activity)
```

**အဓိကအချက် ၃ ခု**

1. **Employee က အလယ်ဗဟို:** Organization က လူကို နေရာချပေးတယ်။ Attendance၊ Leave၊ Payroll၊ KPI၊ Grievance၊ login
   အားလုံးက လူကို ကိုးကားတယ်။
2. **ဝန်ထမ်း ↔ ဖွဲ့စည်းပုံ ပတ်ဝိုင်း (circular):** Branch manager၊ Department head၊ Section supervisor က Employee ကို
   ကိုးကားတယ်။ ဒါပေမဲ့ Employee ကိုလည်း Branch/Department လိုတယ်။ ဒါကြောင့် **ဖွဲ့စည်းပုံကို manager မပါဘဲ အရင်ဖန်တီး →
   ဝန်ထမ်းထည့် → manager/head ကို ပြန်ဖြည့်** ဆိုတဲ့ အစဉ်ကို လိုက်ရတယ်။
3. **Snapshot (ကူးသိမ်း):** Payslip၊ KPI scorecard item နဲ့ grievance case က အဲဒီအချိန်က data ကို copy ကူးသိမ်းတယ်။
   နောက်မှ ဝန်ထမ်း၊ template၊ rule ပြောင်းလည်း record ဟောင်း မပြောင်းပါ (audit အတွက်)။

---

## ၂။ Organization (ဖွဲ့စည်းပုံ)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Company** | ဥပဒေအရ ကုမ္ပဏီ (အုပ်စု) | Group တစ်ခုမှာ ကုမ္ပဏီအများကြီး ရှိနိုင်၊ အခွန်/မှတ်ပုံတင်အချက်အလက်နဲ့ payslip ခေါင်းစဉ်ကို ကုမ္ပဏီအလိုက် ခွဲဖို့ | – | Branch၊ Department၊ Employee၊ Payslip (ကုမ္ပဏီအမည်)၊ **KPI Evaluation Period** |
| **Branch** | ရုံး/ဂိုဒေါင် တည်နေရာ | နေရာအလိုက် ဝန်ထမ်းရေ၊ ခွင့်၊ အလုပ်ချိန် ကွဲလို့ report/filter လုပ်ရ | Company၊ (Manager → Employee) | Department၊ Employee၊ Attendance dashboard filter |
| **Department** | ဌာန (HR၊ Finance...) | ဌာနအလိုက် ဘတ်ဂျက်၊ report၊ ခွင့်ပြုသူ ခွဲရ။ Cost center ဖြစ်လို့ စာရင်းကိုင်နဲ့ ချိတ်ရ | Company + **Branch** (ကိုက်ရမယ်)၊ (Head → Employee) | Section၊ Position၊ Employee၊ Job opening၊ **KPI Template** (ဌာနကန့်သတ်)၊ Grievance (ပတ်သက်တဲ့ဌာန) |
| **Section** | ဌာနအောက်က အဖွဲ့ငယ် | ဌာနကြီးတွေမှာ အဖွဲ့လိုက် ကြီးကြပ်ဖို့ | Department၊ (Supervisor → Employee) | Position၊ Employee |
| **Job Grade** | လစာ/အဆင့်ကွန်ရက် (band) + level | "ဒီအဆင့်ဆို လစာ ဒီအကွာအဝေးအတွင်း" ဆိုတဲ့ တရားမျှတမှုထိန်းချုပ်ချက်၊ ခွင့်ရက်ကွဲပြားမှုအတွက်လည်း သုံး | – | Position၊ Employee၊ **Leave Policy**၊ **Salary Assignment** (band စစ်)၊ Employee history (level မြင့်ရင် Promotion) |
| **Position** | ရာထူး (အတွဲလိုက်ခန့်ထားနိုင်တဲ့နေရာ) | Headcount ခွင့်ပြုချက်၊ ရာထူးအချင်းချင်း ဘယ်ရာထူးက ဘယ်ရာထူးကို report တင်လဲ | Department၊ Section?၊ **Job Grade**၊ (Reports to → Position) | Employee (Employee form မှာ grade ကို လိုက်ဖြည့်)၊ တခြား Position ရဲ့ Reports to |

**ဘာကြောင့် ဒီလိုချည်နှောင်ထားလဲ**

- Department က Branch ရဲ့ Company နဲ့ ကိုက်ရမယ်: "Yangon ရုံးမှာ မရှိတဲ့ ဌာနကို ဝန်ထမ်းထည့်တာ" မျိုး မဖြစ်စေဖို့။
  Database ကလည်း composite foreign key နဲ့ ထပ်ကာထားတယ် (`hr.Employee`: Branch+Company၊ Department+Branch၊ Position+Department)။
- Position က Department နဲ့ ကိုက်ရမယ်: Finance ဌာနကို "Warehouse Staff" ရာထူးနဲ့ ဝန်ထမ်းထည့်တာမျိုး တားဖို့။
- သုံးနေတဲ့ record ကို ဖျက်လို့ မရပါ (hard delete ပဲ ရှိလို့)။ **Inactive** လုပ်ပါ: ဝန်ထမ်းသမိုင်း၊ payslip တွေ
  အမည်ပျောက်မသွားအောင်။ Inactive ဖြစ်ရင် child အသစ်နဲ့ ဝန်ထမ်းအသစ် မထည့်ရတော့ပေမဲ့ ရှိပြီးသား ဝန်ထမ်းတွေ ဆက်ရှိနေတယ်။
- **Reporting Structure** screen မှာ view ၃ မျိုး ရှိတယ်: **By employee** က ဝန်ထမ်းရဲ့ **Manager** field (`managerId`) ကနေ ဆွဲတာပါ
  (Position ရဲ့ Reports to ကနေ မဟုတ်ပါ)။ **By department** က Company → Department → Section → ဝန်ထမ်း၊ **By position** က
  Job grade → Position → ဝန်ထမ်း။ **Chart** (box တွေကို မျဉ်းနဲ့ဆက်ထားတဲ့ flow chart) နဲ့ **List** ပြောင်းကြည့်လို့ရ
  (`features/organization/reporting-structure`)။
- `organization:View` မရှိတဲ့ role (ဥပမာ Employee) တွေလည်း ဌာနနာမည်စတာတွေ ပြနိုင်အောင် screen တွေက
  `GET /api/organization/lookup` ကို သုံးတယ်။ Signed-in user ဘယ်သူမဆို ခေါ်လို့ရတယ် (403 မထွက်အောင်)။

---

## ၃။ Employees (ဝန်ထမ်း)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Employee** | ဝန်ထမ်းတစ်ယောက်ရဲ့ master record | HR ရဲ့ "single source of truth"။ ခွင့်၊ လစာ၊ အလုပ်ချိန်၊ login အားလုံး ဒီလူကနေ ဆက်သွားတယ် | Company/Branch/Department/Section?/Position/Job Grade၊ (Manager → Employee)၊ (Shift)? | **Attendance၊ Leave၊ Overtime၊ Adjustment၊ Salary Assignment၊ Payslip၊ User၊ KPI Scorecard (ဝန်ထမ်း + reviewer)၊ Grievance၊ Interview (interviewer)၊ Job opening (hiring manager)၊ Documents၊ History၊ Do-not-rehire** |
| **Employee Document** | စာချုပ်၊ ID၊ လက်မှတ် စသည့် စာရွက်စာတမ်း | ဥပဒေကိစ္စ၊ audit၊ သက်တမ်းကုန်တာ (work permit စသည်) ကို ခြေရာခံဖို့ | Employee | Employee profile (File ကိုယ်တိုင် မသိမ်း၊ file name နဲ့ ရက်စွဲပဲ သိမ်း) |
| **Employment History** | Joined၊ Promotion၊ Transfer၊ Exit စတဲ့ မှတ်တမ်း | "ဘယ်တုန်းက ဘာရာထူးနဲ့ ဘယ်ဌာနမှာ" ကို နောက်မှ ပြန်ကြည့်ဖို့ | Employee (Save တိုင်း အလိုအလျောက် ရေး) | Profile History tab။ ပြင်မရ၊ ဖျက်မရ (database `DENY UPDATE, DELETE`) |
| **Exit (ထွက်ခြင်း)** | Status Resigned/Terminated + exit date ကို command နဲ့ မှတ် | ထွက်သွားတဲ့သူ login မဝင်နိုင်၊ လစာ ဆက်မတွက်အောင် | Employee | User account (Inactive)၊ Payroll (exit date အထိ)၊ Attendance (check in ပိတ်)၊ Do-not-rehire |
| **Do-not-rehire** | ပြန်မခန့်သင့်တဲ့ ဝန်ဟောင်းစာရင်း | ပြဿနာရှိခဲ့တဲ့ ဝန်ဟောင်းကို မသိဘဲ ပြန်ခန့်မိတာ ကာကွယ်ဖို့ | Employee (**exit date ရှိမှ**) | Recruitment (candidate match စစ်၊ Selected ဖို့ HR Administrator approval လို) |

**Employee ထဲက field တွေက တခြားဖောင်ကို ဘယ်လိုထိလဲ**

- `employeeCode` → Mock mode က seed ရဲ့ နောက်ဆုံးနံပါတ်ကနေ ဆက်ထုတ်တယ် (EMP061)။ API mode က database sequence
  `hr.EmployeeCodeSeq` ကနေ ယူတယ်။ ကိုယ်တိုင်လည်း ရိုက်လို့ရတယ်။
- `workEmail` → User account ရဲ့ email ဖြစ်လာတယ်။ Account ↔ Employee ချိတ်တာလည်း ဒီ email နဲ့ပဲ (section ၁၀)။
- `joiningDate` → Leave က ဒီရက်မတိုင်ခင် မစနိုင်၊ Salary က ဒီရက်မတိုင်ခင် မစနိုင်၊ Payroll က လလယ်ဝင်ရင် **prorate**။
- `exitDate` / status Resigned/Terminated → Payroll က exit date အထိပဲ တွက်တယ်။ Login မဝင်ရ၊ check in မရ၊ KPI အသစ် assign မရ၊
  Job opening/Interview မှာ ရွေးလို့မရတော့ (လက်ရှိဝန်ထမ်းသာ)။
- `employmentType` → Leave Policy ရွေးပုံ (Intern ဆို policy ကွဲ)။
- `jobGradeId` → Salary band စစ်၊ Leave Policy ရွေးပုံ။
- `shiftId` → လက်ရှိ shift။ Shift timeline row မရှိတဲ့ ရက်တွေအတွက် Check in/out မှာ Late တွက်တဲ့ စည်းမျဉ်း၊ ဘယ်ရက်က အလုပ်ရက်လဲ။
  Shift မချထားရင် ပထမဆုံး shift (id အငယ်ဆုံး) ကို သုံးတယ် (`Attendance/AttendanceSupport.cs`)။ **Rotation ပေါ်ရှိရင်** ဒီ field က
  pattern ရဲ့ ပထမ working step ရဲ့ shift (**representative shift**) ပါ။ "ဒီနေ့ ဆင်းရမယ့် shift" မဟုတ်ပါ (section ၄)။
- `bank` → Payslip မှာ account အဆုံး ၄ လုံးပဲပြ (`•••• 0011`)။ Bank account မရှိရင် Payroll က အဲဒီလူကို ကျော်ပြီး warning ပေးတယ်။
- `managerId` → Reporting Structure၊ **Team tier** (manager က direct reports ရဲ့ attendance/leave/KPI ကို ကြည့်ပြီး ဆုံးဖြတ်နိုင်)၊
  KPI reviewer (plan finalize တုန်းက manager)။ Approval ကို တစ်ယောက်ယောက်ဆီ "ပို့" တာ မရှိပါ။ Scope ထဲမှာ ပါပြီး Approve
  permission ရှိသူ ဘယ်သူမဆို ဆုံးဖြတ်နိုင်တယ်။

---

## ၄။ Attendance (တက်ရောက်မှု)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Shift** | အလုပ်ချိန် template (စ၊ ဆုံး၊ break၊ grace၊ အလုပ်ရက်၊ night shift) | "ဘယ်အချိန်ရောက်ရင် နောက်ကျလဲ" ဆိုတာကို အားလုံးအတွက် တူညီစွာ သတ်မှတ်ဖို့။ ကုမ္ပဏီမှာ ရုံးဆိုင်း/ဂိုဒေါင်ဆိုင်း/ညဆိုင်း ကွဲလို့ | – | Employee (shiftId)၊ Shift timeline၊ **Rotation pattern step**၊ Attendance record၊ Work Schedules၊ Attendance dashboard |
| **Rotation Pattern** | Shift (ဒါမှမဟုတ် Off) × ရက် ဆိုတဲ့ step တွေရဲ့ ထပ်ခါထပ်ခါ လည်တဲ့ cycle (ဥပမာ `7A7B`၊ `4ON2OFF`) | ဂိုဒေါင်၊ လုံခြုံရေး၊ စက်ရုံလို အလှည့်ကျ ဆင်းတဲ့နေရာမှာ "ဒီပတ် နေ့ဆိုင်း၊ နောက်ပတ် ညနေဆိုင်း" ကို ရက်တိုင်း လက်နဲ့ မချရအောင် | Shift (step တိုင်းရဲ့ shift က Active ဖြစ်ရ) | Shift timeline (Rotation row)။ သုံးနေရင် step မပြောင်းရ (Copy လုပ်)၊ မဖျက်ရ (Deactivate) |
| **Shift Assignment** | ဝန်ထမ်းတွေကို shift ဒါမှမဟုတ် rotation pattern ကို ရက်တစ်ရက်ကစ ချပေးတဲ့ screen | လူတစ်ယောက်ချင်း profile ဖွင့်ပြင်စရာ မလိုဘဲ အစုလိုက် ချဖို့၊ နောက်ရက်အတွက် ကြိုချထားဖို့ | Shift ဒါမှမဟုတ် Rotation Pattern၊ Employee (ဝန်ထမ်းရဲ့ shift ကို ပြင်တာမို့ `employees:Edit` လို) | **Shift timeline** (`att.EmployeeShiftAssignment`၊ effective-dated၊ history ရှိ) → Check in rule၊ Dashboard Scheduled၊ Work schedule၊ Overtime၊ Fines၊ Attendance bonus။ Record ဟောင်းတွေ မပြောင်း |
| **Holiday Calendar** | ရုံးပိတ်ရက် (Date၊ Name၊ Public/Company) | အစိုးရရုံးပိတ်ရက်နဲ့ ကုမ္ပဏီပိတ်ရက်ကို တစ်နေရာတည်းမှာ သတ်မှတ်ဖို့ | – (ရက်တစ်ရက် တစ်ခုပဲ၊ ဝန်ထမ်းအားလုံးကို သက်ရောက်) | Leave ရက်တွက်၊ Payroll working days၊ Check in၊ Attendance dashboard၊ Work schedule၊ Leave calendar |
| **Check in / out** | ရောက်/ထွက် မှတ်တမ်း | ကိုယ်တိုင် စာရင်းထိန်းမယ့်အစား ဒေတာအစစ်ကို စုပေါင်းဖို့ (လက်တွေ့မှာ fingerprint/mobile နဲ့ ဝင်လာမယ်) | Employee၊ Shift၊ Holiday၊ Approved leave | Attendance record |
| **Attendance record** | တစ်လူတစ်ရက် မှတ်တမ်း (Late/Worked/OT/Status) | စည်းကမ်းစစ်ဆေးမှု၊ report | Employee၊ Shift (ဖွင့်တုန်းက shift ကို မှတ်ထား) | Adjustment၊ Dashboard၊ Late & Early report။ **Payroll က မဖတ်ပါ** (overtime policy က punch အချိန်အထိ ကန့်သတ်ထားမှသာ In/Out ကို ဖတ်) |
| **Adjustment** | မှတ်တမ်းမှားတာကို ပြင်ဖို့ တောင်းဆိုမှု | Punch မေ့၊ စက်ပျက်၊ ခရီးထွက်ဆိုတဲ့အတွက် manager ခွင့်ပြုချက်နဲ့ ပြင်ခွင့်ပေးရ။ ပြင်ခဲ့တာကို audit အတွက် မှတ်ထား | Employee၊ Attendance record (ရှိရင်။ တစ်နေ့လုံး punch မရှိရင် time နှစ်ခုလုံး ထည့်ပြီး approve မှာ record အသစ် ဖွင့်) | Approve ရင် Attendance record ကို ပြန်တွက် (source = Manual၊ remark "Adjusted (ADJ-NNNN)")။ HR/manager က bulk adjustment နဲ့ ဝန်ထမ်း အများကြီးအတွက် Pending request တွေ တစ်ခါတည်း တင်နိုင် |
| **Overtime** | အချိန်ပိုအတွက် ခွင့်ပြုချက် | အလုပ်ချိန်ပိုလုပ်တိုင်း လစာမပေးဘဲ **ကြိုတင်/နောက်ကျပြီး ခွင့်ပြုချက်** နဲ့ပဲ ပေးနိုင်ဖို့ ထိန်းချုပ် | Employee (attendance record မလို)၊ Overtime policy (ကြာချိန် ကန့်သတ်ချက်)၊ Shift (မထပ်ရ) | **Payroll (Approved ပဲ၊ overtime policy နှုန်းနဲ့)** |
| **Work Schedules** | အပတ်စဉ် roster ကြည့်ရန် | "ဒီအပတ် ဘယ်သူ ဘယ်ဆိုင်းလဲ၊ ဘယ်သူ ခွင့်ယူ" ကို တစ်ချက်တည်းကြည့်ဖို့ | Employee၊ Shift၊ Leave၊ Holiday | – (ကြည့်ရုံ) |
| **Attendance Dashboard** | တစ်ရက်ရဲ့ Present/Late/Absent/On Leave | "ဒီနေ့ ဘယ်သူ မရောက်သေးလဲ" ကို မနက်တိုင်း ကြည့်ဖို့ | Employee၊ Shift၊ Holiday၊ Approved leave၊ Attendance record | Home Dashboard ရဲ့ attendance card |

**အရေးကြီးတဲ့ ခြားနားချက်**

- Attendance record ထဲက OT မိနစ်က check-out ကနေ အလိုအလျောက်တွက်တာပါ: shift end ကျော်တဲ့ မိနစ်၊ ထိုရက် overtime policy ရဲ့ **punch threshold (Default 30 မိနစ်) ကျော်မှ** မှတ်တယ်
  (`Domain/Attendance/AttendanceRules.cs`)။ **Overtime entry** (`att.OvertimeRecord`) က သီးခြား ခွင့်ပြုချက်ပါ:
  ကြာချိန်ကို overtime policy က သတ်မှတ် (Default 15 မိနစ်ကနေ 12 နာရီ)၊ လုပ်ရမယ့် shift နဲ့ မထပ်ရ၊ ဝန်ထမ်းတစ်ယောက် တစ်ရက် တစ်ခုပဲ (status ဘာပဲဖြစ်ဖြစ်)၊ သန်းခေါင်ကျော်လို့ရ။
- Payroll က **Approved Overtime entry** ကိုပဲ ယူပြီး ထိုရက်ရဲ့ overtime policy အတိုင်း ပေးတယ်။ Overtime approve လုပ်တာက တခြားဘာမှ မပြောင်းပါ
  (`Application/Attendance/Approvals/ApprovalCommands.cs`)။ လက်တွေ့မှာလည်း "စက်ကပြတဲ့ အချိန်ပို" ကို ခွင့်ပြုချက်မရှိဘဲ မပေးကြပါဘူး။
- **Holiday ဒါမှမဟုတ် shift ရဲ့ day off မှာ check in လုပ်ရင်** Present လို့ မှတ်ပြီး late မိနစ် မတွက်ပါ
  (`dayOffOn` in `ui/src/app/core/utilities/attendance-calc.ts`)။
- **Dashboard ရဲ့ Scheduled (API mode):** အလုပ်ဆင်းရမယ့်သူ = လက်ရှိဝန်ထမ်း + အဲဒီရက်က သူ့ shift timeline အရ အလုပ်ရက် (rotation ဆို working step) + holiday မဟုတ်။
  Record မရှိရင် whole-day leave approved ရှိရင် On Leave၊ မရှိရင် Absent။ Rate = (Present + Late + Half Day) ÷ Scheduled
  (ဒဿမ ၁ နေရာ) (`Application/Attendance/Views/AttendanceOverviewHandler.cs`)။ **Mock mode** က record တွေကိုပဲ ရေတွက်တယ်။
- **ကိုယ့် request ကို ကိုယ် မဆုံးဖြတ်ရ:** Adjustment နဲ့ Overtime ("You cannot decide your own request.")။

**Shift၊ Rotation pattern၊ Shift timeline နဲ့ Attendance ဆက်စပ်ပုံ**

```
Shift (စ/ဆုံး၊ grace၊ working weekdays)
  ▲                     ▲
  │ step                │ Fixed row
Rotation Pattern ◄── Rotation row (pattern + cycle start/anchor) ── Shift timeline (ဝန်ထမ်းတစ်ယောက်၊ EffectiveFrom အလိုက်)
                                                                         │
                                         resolver (API ShiftSchedule.DayOn = UI core/utilities/shift-rotation.ts)
                                                                         ▼
                              ရက် D ရဲ့ { shift?, အလုပ်ရက်လား } ──► Holiday (အမြဲ အနိုင်) ──► Check in status / Overview / Work schedule /
                                                                                         Overtime / Late fines / Attendance bonus
```

- **Shift timeline row ၃ မျိုး:** Fixed (shift တစ်ခု)၊ Rotation (pattern + cycle start)၊ Removed (ဒီရက်ကစ shift မရှိ)။ ရက် D ရဲ့ shift ကို
  EffectiveFrom ≤ D ဖြစ်တဲ့ နောက်ဆုံး row က ဆုံးဖြတ်ပါတယ်။ Per-day row **မသိမ်းပါ**။ ရက်တိုင်း step ကနေ တွက်ပါတယ်။
- **Rotation ပေါ်ဆိုရင် Off step တွေက နားရက်ကို ဆုံးဖြတ်ပြီး shift ရဲ့ working weekdays ကို မကြည့်ပါ။** Working step ဆို စနေ/တနင်္ဂနွေ
  ဖြစ်ဖြစ် ပုံမှန်အလုပ်ရက်ပါ။ Off step က weekly day off နဲ့ အတူတူ (calendar status Weekend)၊ ဆင်းရင် Present + late မရှိ။
- **Holiday က အမြဲ အနိုင်ရပါတယ်:** ဝန်ထမ်းရဲ့ company ကို သက်ရောက်တဲ့ holiday ဆို working step ပေါ်ကျလည်း holiday ပါ။
- **Cycle start (anchor):** cycle ရဲ့ step 1 ကျတဲ့ရက်။ Row ရဲ့ EffectiveFrom ထက် မနောက်ရ (default = EffectiveFrom)။ Pattern တစ်ခုတည်းကို
  anchor မတူအောင် ချရင် အဖွဲ့တွေက phase မတူဘဲ လည်ပါတယ်။ ဥပမာ `7A7B` (A × 7၊ B × 7) ကို anchor `2027-01-04` နဲ့ အဖွဲ့ A၊
  `2026-12-28` နဲ့ အဖွဲ့ B ချရင် 2027-01-11 (Mon) မှာ A အဖွဲ့က B shift၊ B အဖွဲ့က A shift ဆင်းပါတယ်။
- **`Employee.ShiftId` က representative shift ပါ:** pattern ရဲ့ ပထမ working step ရဲ့ shift ကို rotation row apply လုပ်တဲ့အချိန် တစ်ကြိမ်ပဲ
  ထည့်ပါတယ်။ **ဒီနေ့ရဲ့ shift မဟုတ်ပါ။** Shift card count၊ employee form၊ Excel export နဲ့ Check In screen ရဲ့ day-off စာကြောင်းက ဒါကို
  ဖတ်ပါတယ်။ Off ရက်မှာ check in ရင် record ရဲ့ late/break rule အတွက်လည်း ဒါကို သုံးပါတယ်။
- **Rotation က နောက် timeline row စမှပဲ ဆုံးပါတယ်** (end date မရှိ)။ Shift assignment screen ကနေ နောက် row ချလို့ရပါတယ်။ **Employee form
  ဒါမှမဟုတ် Excel import က shift ကို ပြောင်းရင် rotation ကို ဒီနေ့ ဆုံးစေပါတယ်** (fixed row အသစ်၊ warning မရှိ)။ Shift မပြောင်းဘဲ save ရင်
  rotation ဆက်ရှိပါတယ်။
- **Pattern ကို သုံးနေရင်** (timeline row တစ်ခုခုက ကိုးကား) step မပြောင်းရ၊ ဖျက်မရပါ။ ဒါမှ ရက်ဟောင်းတွေရဲ့ schedule မပြောင်းသွားမှာ ဖြစ်ပါတယ်။
  ပြောင်းချင်ရင် Copy လုပ်ပြီး အသစ်ကို နောက် row အဖြစ် ချပါ။
- **Rotation ကို မသုံးသေးတဲ့ နေရာ:** Leave application ရဲ့ ရက်ရေတွက်ချက်နဲ့ payroll ရဲ့ working days (`ActualWorkingDays` divisor) က business
  weekend (`Business:WeekendDays`) ကိုပဲ သုံးပါတယ် ([FUTURE-TODO.md](FUTURE-TODO.md))။
- **Mock mode:** resolver တူတူ သုံးပါတယ် (Check in၊ Work schedule၊ Overtime၊ Attendance bonus)။ Attendance dashboard ကတော့ record တွေကိုပဲ
  ရေတွက်ပါတယ်။ Permission ကို ဘာမှ မကာကွယ်ပါ။

**ဘယ်သူ ဘာလုပ်ရလဲ (starter grant)**

| Role | Attendance permission | Scope |
|---|---|---|
| Employee | View, Create | ကိုယ့် record ပဲ (check in၊ adjustment/overtime တင်) |
| Department Manager | View, Approve | ကိုယ် + direct reports (approve ရ၊ reports ကိုယ်စား **မဖန်တီးရ**) |
| HR Officer | View, Create, Edit, Approve | အားလုံး |

Check in ကတော့ ဘယ် role ဖြစ်ဖြစ် **ကိုယ့်အတွက်ပဲ** လုပ်လို့ရတယ် ("You can only record your own attendance.")။ Grant တွေက
`HR DBPJ/Scripts/Post-Deployment/Script.PostDeployment.sql` မှာ ရှိတယ်။

---

## ၅။ Leave (ခွင့်)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Leave Type** | ခွင့်အမျိုးအစား (Annual၊ Sick၊ Unpaid...) | ဥပဒေ/ကုမ္ပဏီစည်းမျဉ်းအရ ခွင့်တစ်မျိုးချင်း စည်းကမ်းကွာ (လစာပေးလား၊ ဆေးစာလိုလား၊ ကျားမကန့်သတ်လား) | – | Policy၊ Application၊ Balance၊ Payroll (Paid/Unpaid) |
| **Leave Policy** | ဘယ်အဆင့်/အမျိုးအစားလူ ဘယ်နှစ်ရက်ရမလဲ | "Manager က ၁၈ ရက်၊ ဝန်ထမ်းသာမန် ၁၅ ရက်၊ Intern လစဉ်စုလာ" ဆိုတဲ့ ကုမ္ပဏီမူဝါဒကို ပြဋ္ဌာန်းဖို့ | Leave Type၊ (Job Grade)၊ (Employment type)၊ minimum service months | **Balance တွက်ချက်ခြင်း** |
| **Leave Application** | ခွင့်တောင်းစာ | တောင်း → ခွင့်ပြုချက် → မှတ်တမ်း လုပ်ငန်းစဉ်၊ ရက်ထပ်ခြင်း၊ balance ကျော်ခြင်း မဖြစ်အောင် တားဖို့ | Employee၊ Leave Type၊ Holiday + weekend setting (ရက်တွက်) | Balance၊ Calendar၊ Check in (ပိတ်)၊ Attendance dashboard (On Leave)၊ Work schedule၊ **Payroll (Unpaid)** |
| **Balances** | ကြည့်ရုံ (database မှာ မသိမ်း၊ ကြည့်တိုင်း တွက်) | ကျန်ရက်သိဖို့ | Application + Policy | Submit မှာ balance စစ် |
| **Calendar** | ကြည့်ရုံ | အဖွဲ့လိုက် ဘယ်သူမရှိလဲ ကြည့်ဖို့ | Application၊ Holiday၊ weekend setting | – |

**ရက်ဘယ်လိုတွက်လဲ** (`api/src/Apex.Hrms.Application/Leave/LeaveCalculations.cs`၊ `Domain/Leave/WorkingDays.cs`)

- **အလုပ်ရက်ပဲ** ရေတွက်တယ်: weekend နဲ့ holiday (`att.Holiday`) ကို နုတ်တယ်။
- Weekend ဆိုတာ ကုမ္ပဏီတစ်ခုလုံးရဲ့ setting `Business:WeekendDays` ပါ (default စနေ/တနင်္ဂနွေ)။ **ဝန်ထမ်းရဲ့ shift အလုပ်ရက် မဟုတ်ပါ**။
- အလုပ်ရက် တစ်ရက်မှ မပါရင် ငြင်းတယ်: "The selected dates contain no working days."
- **Save လုပ်တဲ့အချိန်** ရက်ကို တွက်ပြီး သိမ်းတယ်။ Submit/Approve က ပြန်မတွက်ပါ။ နောက်မှ holiday ထည့်လည်း ရှိပြီးသား application မပြောင်းပါ:
  Draft ဆို ပြင်ပြီး Save ပြန်နှိပ်ရင် ပြန်တွက်တယ်။ Submit ပြီးသားဆို Cancel လုပ်ပြီး ပြန်တင်ရတယ်။
- Balance မှာ ခွင့် **စတဲ့ရက်ရဲ့ နှစ်** မှာ ရေတွက်တယ် (`LeaveBalances.cs`)။ Application number ထဲက နှစ် (`LV-2026-0030`) က
  **တင်တဲ့နှစ်** ပါ။ ဒါကြောင့် 2026 မှာ တင်တဲ့ 2027 March ခွင့်က `LV-2026-…` ဖြစ်ပေမဲ့ 2027 balance ထဲ ဝင်တယ်။

**တောင်းဆိုမှုတစ်ခု ဘယ်လိုသွားလဲ (လက်တွေ့နဲ့ တူ)**

```
ဝန်ထမ်း တောင်း (Draft၊ Save မှာ ရက်တွက်၊ ရက်ထပ်စစ်၊ joining date စစ်)
   → Submit (balance စစ်၊ ရက်ထပ် ပြန်စစ်၊ ဆေးစာစစ်)
   → Manager (Team) / HR (All) Approve ဒါမှမဟုတ် Reject (အကြောင်းပြချက်လို)
   → Approved: Calendar ပေါ်လာ + အဲဒီရက် check in ပိတ် + Dashboard မှာ "On Leave" + (Unpaid ဆို) Payroll မှာ နှုတ်
```

- **ရက်ထပ်:** Submitted/Approved ခွင့်နဲ့ ထပ်ရင် ငြင်းတယ်။ Draft တွေကို မစစ်ပါ။
- Approve လုပ်တာက attendance record **မရေးပါ**။ Dashboard က record မရှိတဲ့ရက်ကို "On Leave" လို့ တွက်ပြတာပါ။
- **ဘာကြောင့် ကိုယ့်ခွင့်ကိုယ် Approve မရလဲ:** အတွင်းထိန်းချုပ်မှု (segregation of duties) ပါ။ မဟုတ်ရင် ကိုယ့်ကိုယ်ကိုယ်
  ခွင့်ပေးနိုင်မှာမို့။ Database ကလည်း `CK_NotOwnApprover` နဲ့ ကာထားတယ်။
- **Tier:** Employee က ကိုယ့်ခွင့်ပဲ (Own)၊ Department Manager က ကိုယ် + direct reports (Team)၊ HR Officer က အားလုံး (All)။
  တခြားသူ့ကိုယ်စား တင်ဖို့ Team ဒါမှမဟုတ် All tier လိုတယ်။

---

## ၆။ Payroll (လစာ)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Salary Component** | လစာရဲ့ အစိတ်အပိုင်းတစ်ခု (Housing၊ Tax...) | လစာကို basic တစ်ခုတည်း မဟုတ်၊ ခွင့်ပြုငွေ/နှုတ်ငွေ အများကြီးနဲ့ ဖွဲ့စည်းလို့ တစ်ခုချင်း သတ်မှတ်ရ | – | Salary Structure |
| **Salary Structure** | Component စုစည်းထားတဲ့ ပုံစံ | "Manager တွေက Performance allowance ပါ၊ Staff မပါ" လို့ အုပ်စုလိုက် သတ်မှတ်ရ၊ တစ်ယောက်ချင်းမသတ်ရအောင် | Component (earning အနည်းဆုံး ၁ ခု) | Salary Assignment |
| **Employee Salary (Salary Assignment)** | ဝန်ထမ်းတစ်ယောက်ရဲ့ basic + သုံးမယ့် structure + စတင်ရက် | လစာတိုးတိုင်း **ရှိပြီးသားကို မပြင်ဘဲ row အသစ်** ထပ်ထည့်: လစာသမိုင်းကို ထိန်း၊ လစာတိုးရက်ကို အတိအကျ သိ | Employee၊ Structure၊ **Job Grade band**၊ joining date | Payroll Run (period end မတိုင်ခင် နောက်ဆုံး row) |
| **Overtime Policy** | OT ပေးပုံ (ဘယ်သူ၊ ဘယ်ရက်ကစ၊ ရက်အမျိုးအစားနဲ့ ကြာချိန်အလိုက် နှုန်း၊ cap၊ ညဘက်...) | ကုမ္ပဏီတစ်ခုချင်း OT နှုန်း ကွာလို့ program မပြင်ဘဲ သတ်မှတ်ဖို့ (ဥပမာ ကုမ္ပဏီတစ်ခုက တစ်နာရီ 1,700၊ နောက်တစ်ခုက ၁.၅ ဆ) | (Company၊ Job Grade၊ Employment type)၊ Salary Component (base ထဲ ပါမယ့် earning)။ [modules/overtime-policy.md](modules/overtime-policy.md) | **Payroll Run (OT)**၊ Overtime form ရဲ့ ကန့်သတ်ချက်၊ Attendance record ရဲ့ OT threshold |
| **Payroll Period (Run)** | တစ်လစာ လစာတွက်ချက်မှု | လကုန်တိုင်း အားလုံးတွက်၊ စစ်၊ ခွင့်ပြု၊ ပေးချေ ဆိုတဲ့ လုပ်ငန်းစဉ်ကို ထိန်းဖို့ | Employee (bank account ပါ)၊ Salary assignment၊ **Approved OT + Overtime policy**၊ **Approved unpaid leave**၊ Holiday + weekend setting၊ Shift (OT ရဲ့ ရက်အမျိုးအစား) | Payslip (overtime details ပါ) |
| **Payslip** | ဝန်ထမ်းတစ်ယောက်ရဲ့ လစာစာရွက် | ဝန်ထမ်းက ဘယ်လိုတွက်လဲ ကြည့်ခွင့်ရ။ **Snapshot** ဖြစ်လို့ နောက်မှ rule ပြောင်းလည်း ဟောင်းက မပြောင်း (audit) | Payroll Run | My Payslips |
| **My Payslips (Self-service)** | ကိုယ့် payslip ကိုယ် ကြည့်ရန် | ဝန်ထမ်းက HR ကို မေးစရာမလိုဘဲ ကိုယ့်လစာစာရွက် ကြည့်/print ထုတ်ဖို့ | Payslip၊ account ↔ employee ချိတ်ဆက်မှု | – |

**လစာတွက်ပေးတဲ့ input အားလုံး (တစ်နေရာပေါင်း)**

```
Basic ← Employee Salary          Allowances/Deductions ← Structure ← Components (Active ပဲ)
OT      ← Overtime (Approved) × Overtime policy (ထိုရက်အတွက်)    Unpaid leave ← Leave Application (Approved + Unpaid type၊ period ထဲကရက်)
ရက်ပိုင်း ← joiningDate / exitDate     ရုံးဖွင့်ရက် ← Holiday + weekend setting (process လုပ်တဲ့အချိန်က data)
```

**Payslip တစ်ခု တွက်ပုံ (အကျဉ်း)** (`api/src/Apex.Hrms.Domain/Payroll/PayCalculator.cs`)

```
Basic       = monthly basic ကို အလုပ်ရှိတဲ့ calendar ရက်နဲ့ prorate
Earnings    = Fixed → prorate ;  % of basic → prorated basic × %
OT          = overtime policy အတိုင်း ;  Default policy: full basic × approved OT မိနစ် × 1.5 ÷ (working days × 8 × 60)
Gross       = Basic + Earnings + OT
Deductions  = Fixed → prorate ;  % of basic ;  % of gross ;  Unpaid leave = ရက် × full basic ÷ working days
Net         = Gross − Deductions        (line တိုင်း ဒဿမ ၂ နေရာ၊ .5 ကို သုညနဲ့ ဝေးရာဘက် ပိုင်း)
```

ဥပမာနဲ့ အသေးစိတ်ကို [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 6 မှာ ကြည့်ပါ။

**ဘာကြောင့် status အဆင့်ဆင့်လဲ**

```
Draft ──Process──► Pending Approval ──Approve──► Approved ──Mark paid──► Paid (final)
  ▲                       │                        │
  └──── Return to draft (payroll:Approve၊ payslip တွေ ဖျက်) ────┘
```

- လက်တွေ့မှာ HR → Finance Manager → ဘဏ်လွှဲ ဆိုတဲ့ ထိန်းချုပ်မှုအဆင့်ပါ။ Paid ဖြစ်ပြီးရင် ပြန်မပြင်ရ၊ ဒါမှ ပေးပြီးသားစာရင်း ပျက်မသွားမယ်။
- **လူ ၂ ယောက် စည်းမျဉ်း:** Process လုပ်သူက Approve မလုပ်ရ (`Domain/Payroll/PayrollRun.cs` နဲ့ database
  `CK_PayrollRun_ApproverNotProcessor`)။ ဥပမာ May Thu Kyaw (Payroll Officer) process လုပ်ရင် Ye Yint Naing (HR Officer)
  ဒါမှမဟုတ် တခြား approver က approve ရမယ်။
- **Mark paid** က status ပဲ ပြောင်းတယ်။ ငွေ တကယ် မလွှဲပါ။
- **ဘယ်သူ ဘာမြင်လဲ:** `payroll:Approve` ရှိရင် လူတိုင်းရဲ့ payslip/salary မြင်တယ်။ မရှိရင် ကိုယ့်ဟာပဲ။ **My Payslips** က
  permission မလိုဘဲ ကိုယ့်ဟာပဲ၊ **Approved/Paid run** တွေပဲ ပြတယ် (Draft/Pending က ဂဏန်းပြောင်းနိုင်သေးလို့)။

- **Overtime policy ကို ဘာကြောင့် ပြင်မရတာရှိလဲ:** Payslip က သုံးပြီးသား policy ကို ပြင်ရင် ဟောင်းတဲ့ payslip ရဲ့ အကြောင်းပြချက် ပျက်မှာမို့ **Revise** (နောက်ရက်စွဲက version အသစ်) ဒါမှမဟုတ် **End** ပဲ လုပ်ရတယ်။ Everyone policy က အမြဲ ရှိနေလို့ ဝန်ထမ်းတိုင်းမှာ policy တစ်ခု အမြဲရှိတယ်။
- **OT တစ်ခုကို payslip တစ်ခုမှာပဲ ပေးတယ်** (`pay.PayslipOvertime`)။ ဒါကြောင့် တခြားလရဲ့ payslip က ကိုင်ထားတဲ့ OT ရှိတဲ့လကို အဲဒီလကို အရင်မပြန်လှည့်ဘဲ Return to draft လုပ်မရပါ။

⚠️ Tax၊ Social နဲ့ OT နှုန်းတွေက **နမူနာသက်သက်**၊ တကယ့်ဥပဒေအရ တွက်နည်း မဟုတ်ပါ။

---

## ၇။ Performance / KPI (စွမ်းဆောင်ရည်)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **KPI Category** | KPI အုပ်စု (Productivity၊ Quality...) | Report မှာ အုပ်စုလိုက် ခွဲကြည့်ဖို့ | – | KPI Template၊ Scorecard item |
| **KPI Template** | ပြန်သုံးလို့ရတဲ့ KPI အဓိပ္ပာယ် (target၊ weight၊ direction၊ scoring) | "Sales target 100 ကျော်ရင် ကောင်း" စတဲ့ တိုင်းတာပုံကို လူတိုင်းအတွက် တစ်မျိုးတည်း ဖြစ်စေဖို့ | Category၊ Department? (ပါရင် အဲဒီဌာနသားပဲ assign ရ) | Scorecard item (copy ကူး) |
| **Rating Band** | Overall score → label (Outstanding၊ Meets Expectations...) | ရမှတ်ကို လူနားလည်တဲ့ အဆင့်အဖြစ် ပြောင်းဖို့ | – | Scorecard ရဲ့ rating label |
| **Evaluation Period** | ကုမ္ပဏီတစ်ခုရဲ့ အကဲဖြတ်ကာလ (Draft → Active → Completed → Closed) | "ဒီသုံးလပတ်အတွက်" ဆိုတဲ့ နယ်နိမိတ်နဲ့ deadline သတ်မှတ်ဖို့ | **Company** | Scorecard |
| **KPI Assignment (Plan)** | ဝန်ထမ်းတစ်ယောက်ကို period တစ်ခုအတွက် KPI ချ | လုပ်ရမယ့်အလုပ်ကို ကြိုတင်သဘောတူဖို့ (weight စုစုပေါင်း 100) | Employee (လက်ရှိ၊ period နဲ့ company တူ)၊ Period၊ Template | Scorecard (Planning → Finalize plan → Draft) |
| **My KPIs (Scorecard)** | ဝန်ထမ်းက actual ရလဒ် + evidence ထည့်ပြီး submit | ကိုယ့်ရလဒ်ကို အထောက်အထားနဲ့ တင်ပြဖို့ | Scorecard (ကိုယ့်ဟာပဲ)၊ Period Active | Review |
| **Review** | Manager review → (လိုရင်) HR final | ဝန်ထမ်းပြောတာကို အထက်လူက စစ်၊ HR က ကုမ္ပဏီတစ်ခုလုံး တရားမျှတအောင် ထပ်စစ် | Scorecard၊ reviewer (plan finalize တုန်းက manager ကို freeze) | Score၊ rating band၊ report |
| **KPI Dashboard / Reports** | ကြည့်ရုံ (My performance / My team / HR overview) | ကိုယ့်အဆင့်၊ အဖွဲ့အဆင့်၊ ကုမ္ပဏီအဆင့် ကြည့်ဖို့ | Scorecard | Excel export |

**အရေးကြီးတဲ့ ဆက်စပ်ချက်တွေ**

- **Snapshot:** Assign လုပ်တဲ့အချိန် template ရဲ့ target၊ weight၊ scoring ကို scorecard item ထဲ copy ကူးတယ်။ Scorecard ကလည်း
  ဝန်ထမ်းရဲ့ company/branch/department/position ကို ကူးသိမ်းတယ်။ နောက်မှ template ပြင်တာ၊ ဝန်ထမ်း ဌာနပြောင်းတာက
  ရှိပြီးသား scorecard ကို မပြောင်းပါ (`HR DBPJ/kpi/Tables/kpi.ScorecardItem.sql`)။
- **Permission ၂ မျိုး:** `kpi-setup:*` (HR: category၊ template၊ period၊ rating band၊ assignment) နဲ့ `kpi:*`
  (ကိုယ့်ရလဒ်ထည့် `Create`၊ review `Approve`)။ Tier က Leave နဲ့ တူတယ်: `kpi:Approve` မရှိ = Own၊ ရှိ = Team၊ +
  `employees:Edit` = All (HR)။
- **ကိုယ့်ဟာ ကိုယ်မလုပ်ရ:** ကိုယ့် scorecard ကို ကိုယ် plan မချရ၊ review မလုပ်ရ။ Manager stage မှာ approve လုပ်သူက HR final မလုပ်ရ။
- Employee နဲ့ manager တွေက KPI category picker ကို `GET /api/kpi/categories/options` (`kpi:View` ပဲလို) နဲ့ ဖတ်တယ်။
  `kpi-setup:View` မရှိလည်း 403 မထွက်ပါ။
- KPI ရလဒ်က **Payroll နဲ့ မချိတ်ပါ** (bonus/လစာတိုး အလိုအလျောက် မရှိ)။

Flow နဲ့ scoring formula အသေးစိတ်: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 9။

---

## ၈။ Grievances (တိုင်ကြားချက်)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Grievance Category** | တိုင်ကြားချက် အမျိုးအစား (Harassment၊ Salary...) + anonymous ခွင့်ပြုလား + target ရက် | အမျိုးအစားအလိုက် ကိုင်တွယ်ပုံ၊ ပြီးရမယ့်ရက် ကွဲလို့ | – | Case |
| **My Grievance (Draft → Submit)** | ဝန်ထမ်း ကိုယ်တိုင် တိုင်ကြားစာ | ဝန်ထမ်းက လုံခြုံစွာ (လိုရင် အမည်မဖော်ဘဲ) တိုင်ကြားနိုင်ဖို့ | Category (active)၊ account ↔ employee ချိတ်ထားရ | Case (submit မှ case number `GRV-yyyy-nnnnn` ရ) |
| **Record on behalf** | HR က ဝန်ထမ်းကိုယ်စား (ဖုန်း/စာ/တွေ့ဆုံ) မှတ် | စနစ်ပြင်ပက တိုင်ကြားချက်ကိုလည်း မှတ်တမ်းဝင်စေဖို့ | Category၊ Employee (နာမည်နဲ့ပဲ) | Case (Submitted နဲ့ စ) |
| **Case (triage)** | Acknowledge၊ priority၊ target date၊ တိုင်ကြားခံရသူ | အရေးကြီးတာ အရင်ကိုင်ဖို့၊ ကြာနေတာ သိဖို့ | Case | Assignment၊ Dashboard (overdue) |
| **Investigation assignment** | စုံစမ်းသူ (lead + member) ချ | တာဝန်ခံ ရှင်းရှင်းလင်းလင်း ရှိဖို့ | Case၊ Employee (`grievance-investigation:Edit` ရှိသူ၊ conflict မရှိသူ) | Note၊ Resolution proposal |
| **Note / Message** | စုံစမ်းမှတ်စု (ဝန်ထမ်းမမြင်)၊ ဝန်ထမ်းနဲ့ အပြန်အလှန်စာ | သက်သေနဲ့ ဆက်သွယ်မှုကို ပြင်မရအောင် မှတ်ဖို့ | Case | – (ပြင်မရ၊ ဖျက်မရ) |
| **Resolution proposal → review** | ဖြေရှင်းချက် အဆိုပြု → reviewer approve | အဆိုပြုသူနဲ့ ဆုံးဖြတ်သူ ခွဲထားဖို့ | Case၊ Proposer ≠ Reviewer | Resolved → Closed |
| **Corrective action** | ဆက်လုပ်မယ့် အရေးယူချက် (training၊ mediation…) | ပြန်မဖြစ်အောင် ခြေရာခံဖို့ | Case (စာသားသာ၊ ဝန်ထမ်းနဲ့ မချိတ်) | – (HR ပဲ မြင်) |

**အရေးကြီးတဲ့ ဆက်စပ်ချက်တွေ**

- **Permission ၄ မျိုး:** `grievance` (ကိုယ့်တိုင်ကြားချက်)၊ `grievance-management` (case manager)၊
  `grievance-investigation` (စုံစမ်းသူ)၊ `grievance-review` (ဆုံးဖြတ်သူ)။ Starter grant မှာ role တိုင်း `grievance:View,Create`
  ရတယ်။ HR Officer က investigation ပါရတယ်။ Management နဲ့ review ကို HR Administrator ပဲ ရတယ်။
- **Anonymous:** တိုင်ကြားသူ employee id ကို မသိမ်းဘဲ pseudonym (HMAC) ပဲ သိမ်းတယ် (`HR DBPJ/grv/Tables/grv.CaseSubmitter.sql`)။
  Placement (department စသည်) လည်း မသိမ်းပါ။
- **Conflict of interest:** Case team ထဲက ဘယ်သူမှ ကိုယ်နဲ့ ပတ်သက်တဲ့ case (ကိုယ်တင်တာ၊ ကိုယ့်ကို တိုင်ထားတာ) ကို မမြင်ရပါ။
- Named case မှာ submit တုန်းက ဝန်ထမ်းရဲ့ company/branch/department/position ကို ကူးသိမ်းတယ် (report အတွက်)။
- Grievance ဆုံးဖြတ်ချက်က Employee၊ Attendance၊ Payroll ကို **အလိုအလျောက် မပြောင်းပါ**။

Status ၁၂ ခုနဲ့ action တစ်ခုချင်း: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 10။

---

## ၉။ Recruitment (ခန့်ထားမှု)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Job Opening** | လူလိုကြောင်း ကြော်ငြာ | ဘယ်ဌာန ဘယ်နှစ်ယောက်လိုလဲ၊ ဘယ်သူတာဝန်ခံလဲ ကို ရှင်းရှင်းလင်းလင်း၊ လိုတာထက်ပို မခန့်မိအောင် | Department၊ Hiring manager (**လက်ရှိ Employee**) | Application |
| **Candidate** | လျှောက်ထားသူ | လူတစ်ယောက်က အလုပ်အများကြီး လျှောက်နိုင်လို့ လူကို သီးသန့်သိမ်း (email unique) | – (Do-not-rehire list နဲ့ live တိုက်စစ်) | Application |
| **Application** | Candidate တစ်ဦး + Opening တစ်ခု | ဘယ်သူ ဘယ်အဆင့်ရောက်လဲ (pipeline) ကို ခြေရာခံ | Opening (Open ဖြစ်မှ)၊ Candidate | Interview |
| **Interview** | အင်တာဗျူးတစ်ကြိမ် | ရမှတ်၊ အကြံပြုချက်ကို မှတ်တမ်းတင်ပြီး ရွေးချယ်ရာမှာ အကြောင်းပြချက်ပြဖို့ | Application၊ Interviewer (**လက်ရှိ Employee**၊ အချိန်မထပ်) | Application ကို Selected လုပ်ခွင့် |

**အဆင့်ဆင့် ထိန်းချုပ်ပုံ**

```
Applied → Screening → Interview → Selected      (ဘယ်အဆင့်ကမဆို Rejected ရ၊ ဒါပေမဲ့ အကြောင်းပြချက်လို)
```

- **Selected** ဖို့: Completed interview တစ်ခု၊ Hire/Strong hire ပါရမယ်၊ vacancy လွတ်ရမယ်။ လက်တွေ့မှာ "အင်တာဗျူးမဖြတ်ဘဲ ခန့်တာ" မျိုး ကာကွယ်တာ။
- Candidate က **Do-not-rehire** list နဲ့ ကိုက်ရင် Selected ဖို့ HR Administrator က အကြောင်းပြချက်နဲ့ approve လုပ်ရတယ်။
- Vacancy ပြည့်ရင် Opening က **Filled** အလိုအလျောက်၊ Selected တစ်ယောက်ပြန်ပြုတ်ရင် ပြန်ဖွင့်။
- **Selected → Employee** ကို လက်နဲ့ထည့်ရတယ် (auto မရှိ)။ လက်တွေ့မှာလည်း offer letter၊ စာရွက်စာတမ်းစစ်၊ join ရက်ညှိ ပြီးမှ ဝန်ထမ်းစာရင်းသွင်း။

---

## ၁၀။ Settings (စနစ်)၊ Sign-in နဲ့ Permission

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **General Settings** | ကုမ္ပဏီတစ်ခုလုံးအတွက် ရွေးချယ်မှု (time zone၊ date format၊ currency ...) | စနစ်တစ်ခုလုံး ရက်စွဲ/ငွေကြေး ပုံစံတူအောင် | – | **UI ရဲ့ ပြသပုံ ပဲ** (date/money format၊ sidebar၊ print)။ Server က calculation မှာ မသုံးပါ။ `settings:View` မရှိသူတွေက default ကို မြင်တယ် |
| **Role** | အခန်းကဏ္ဍ (HR Administrator၊ Department Manager ...) | လူတစ်ယောက်ချင်း permission မသတ်ဘဲ အခန်းကဏ္ဍအလိုက်သတ်မှတ် | – | Permissions၊ User |
| **Permissions** | Role တစ်ခုက module တစ်ခုမှာ ဘာလုပ်လို့ရလဲ (`module:Action`: View/Create/Edit/Delete/Approve…) | ပေးမှသာ ကြည့်/ပြင်/ခွင့်ပြုလို့ရ (least privilege) | Role (View မပါဘဲ တခြား action မရ) | API request တိုင်း၊ menu/button |
| **User** | Login account | ဝန်ထမ်းတစ်ယောက်ကို ဝင်ခွင့်ပေးဖို့ | **Employee** (တစ်ယောက် account တစ်ခု၊ email = work email)၊ Role (active) | Sign-in၊ row scoping၊ My Payslips၊ My KPIs၊ My Grievances |
| **Link to employee** | Employee မချိတ်ရသေးတဲ့ account ကို ဝန်ထမ်းနဲ့ ချိတ် | Seed ပြီးမှ ဖန်တီးတဲ့ admin account စတာတွေကို "ကိုယ့်" data မြင်အောင် | Account email = လက်ရှိဝန်ထမ်းတစ်ယောက်ရဲ့ work email | အဲဒီ user ရဲ့ session အားလုံး ကုန် (ပြန် login ဝင်ရ)။ App ထဲက ပြန်ဖြုတ်လို့ မရ |

**Permission ဘယ်လို အလုပ်လုပ်လဲ (API mode)**

- Server က request **တိုင်း**မှာ `sec.RolePermission` ကို စစ်တယ်။ မရှိရင် 403။ Permission ပြောင်းရင် နောက် request ကစပြီး သက်ရောက်တယ်။
- UI က menu နဲ့ button ကို ဖျောက်ရုံပါ။ **တကယ်ကာကွယ်တာက server** ပါ။
- Users၊ Roles၊ Permissions screen တွေက `settings:*` အပြင် **HR Administrator role** ပါ လိုတယ်။
- **Mock mode** မှာ ဒါတွေ အားလုံးက browser simulation ပါ။ ဘာကိုမှ မကာကွယ်ပါ။

**Row scoping: Permission ရှိရုံနဲ့ data အကုန် မမြင်ရ** (`api/src/Apex.Hrms.Application/Security/SelfService.cs`)

| Tier | ဘယ်သူ | ဘယ်သူ့ data |
|---|---|---|
| **Own** | `module:Approve` မရှိ | ကိုယ့် record |
| **Team** | `module:Approve` ရှိ၊ `employees:Edit` မရှိ (ဥပမာ Department Manager) | ကိုယ် + direct reports (`managerId`) |
| **All** | `module:Approve` + `employees:Edit` (ဥပမာ HR Officer) | အားလုံး |

- Attendance၊ Leave နဲ့ KPI က ဒီ tier ကို သုံးတယ်။
- Employees module: `employees:Edit` ဒါမှမဟုတ် `payroll:View` ရှိရင် အားလုံး၊ မရှိရင် ကိုယ် + direct reports။
- လစာ data (payslip၊ salary assignment): `payroll:Approve` ရှိရင် အားလုံး၊ မရှိရင် ကိုယ့်ဟာပဲ။
- **Account က employee နဲ့ မချိတ်ရင်** Own/Team tier မှာ ဘာမှ မမြင်ရပါ။ My Payslips လည်း ဗလာပါ။

**Starter role တွေ** (`HR DBPJ/Scripts/Post-Deployment/Script.PostDeployment.sql`)

| Role | အဓိက grant |
|---|---|
| HR Administrator | Module အားလုံး၊ action အားလုံး (ပြင်လို့ မရ) |
| HR Officer | Organization/Employees View,Create,Edit၊ Attendance/Leave + Approve၊ Payroll View,Approve၊ Recruitment၊ KPI setup + review၊ Grievance investigation |
| Department Manager | Employees/Organization/Recruitment View၊ Attendance/Leave View,Approve၊ KPI review (Team) |
| Payroll Officer | Employees View၊ Payroll View,Create,Edit,Approve |
| Recruiter | Recruitment View,Create,Edit,Delete |
| Employee | Dashboard၊ Attendance View,Create၊ Leave View,Create၊ KPI View,Create (ကိုယ့်ဟာ) |
| Auditor | Read-only (Inactive၊ မသုံးသေး) |

Role တိုင်း `dashboard:View` နဲ့ `grievance:View,Create` ရတယ်။ Starter grant တွေကို roles table **အလွတ်**ဖြစ်တဲ့ ပထမဆုံး deployment
မှာ ထည့်တယ်။ နောက် deployment တွေမှာ module **အသစ်** ထပ်ပါလာမှ အဲဒီ module ရဲ့ grant ကိုပဲ ရှိပြီးသား role တွေကို ထည့်တယ်။
Administrator ပြင်ထားတာကို ပြန်မရေးပါ။

**Account ↔ Employee**

- User ဖန်တီးရင် လက်ရှိဝန်ထမ်းကို ရွေးရတယ်။ Email နဲ့ နာမည်ကို ဝန်ထမ်း record ကနေ ယူတယ် (ကိုယ်တိုင် မရိုက်ရ)။
- ဝန်ထမ်း **exit** ဖြစ်ရင် account က Inactive ဖြစ်ပြီး session ကုန်တယ်။ Reinstate လုပ်လည်း account က အလိုအလျောက် ပြန်မဖွင့်ပါ။
- ကိုယ့် role ကို ကိုယ် မပြောင်းရ၊ ကိုယ့်ကိုယ်ကို မပိတ်ရ။ Active HR Administrator အနည်းဆုံး ၁ ယောက် အမြဲ ရှိရမယ်။

---

## ၁၁။ စနစ်တစ်ခုလုံး ဖြတ်သွားတဲ့ feature တွေ (Excel၊ Dashboard၊ Activity)

| ဖောင် | ဘာလဲ | လက်တွေ့မှာ ဘာကြောင့်လိုလဲ | ဘာကို မှီတယ် | ဘယ်ဟာတွေက မှီလဲ |
|---|---|---|---|---|
| **Excel Import** | Template download → ဖြည့် → Validate → Preview → Import | ဝန်ထမ်းရာချီ၊ ဖွဲ့စည်းပုံအသစ်ကို တစ်ကြောင်းချင်း မရိုက်ရအောင် | `excel:Import` + module ရဲ့ permission (ဥပမာ `employees:Create`)၊ org code/grade code/shift code ရှိပြီးသား | Organization၊ Employees၊ Salary assignment၊ Shift assignment။ **API ရဲ့ create/update handler နဲ့ အတူတူ** စစ်တယ် |
| **Excel Export** | လက်ရှိ filter/ရွေးထားတာ/အားလုံးကို xlsx ထုတ် | စာရင်းကိုင်၊ မန်နေဂျာတွေကို report ပေးဖို့ | `excel:Export` + module ရဲ့ View | အထက်ပါ module တွေ + Attendance၊ Leave application၊ Leave balance၊ KPI report၊ Grievance case (export ပဲ) |
| **Import History** | Batch တစ်ခုချင်းရဲ့ ရလဒ် | ဘယ်သူ ဘာ import လုပ်ခဲ့လဲ ခြေရာခံဖို့ | Import batch | Error report download |
| **Dashboard** | Home page card တွေ (headcount၊ pending leave၊ attendance၊ payroll၊ recruitment၊ activity) | တစ်ချက်တည်းနဲ့ အခြေအနေ သိဖို့ | Module အားလုံး (ဖတ်ရုံ)၊ card တစ်ခုချင်း သူ့ module permission လို | – |
| **Activity Log** | အရေးကြီး action တိုင်းရဲ့ မှတ်တမ်း | "ဘယ်သူ ဘယ်တုန်းက ဘာလုပ်ခဲ့လဲ" audit | Action တိုင်းက အလိုအလျောက် ရေး | Dashboard (Recent activity၊ `activity:View` လို) |

- **Validate က data မပြောင်းပါ:** row တွေကို တကယ် apply လုပ်ကြည့်ပြီး rollback ပြန်လုပ်တယ်။ Import နှိပ်မှ သိမ်းတယ်။
- Export မှာ sensitive column (bank၊ national ID စသည်) ကို permission ရှိပြီး ရွေးမှပဲ ထည့်တယ်။
- Activity log ကို ပြင်လို့ ဖျက်လို့ မရပါ (database `DENY UPDATE, DELETE`)။ Message ထဲမှာ နာမည်၊ လစာ၊ bank မပါဘဲ employee code နဲ့ record number ပဲ သုံးတယ်။
- Dashboard က ကိုယ့် scope အတိုင်းပဲ ရေတွက်တယ်။ ဥပမာ Thura Aung (EMP001၊ Department Manager) က `payroll:View` နဲ့ `activity:View`
  မရှိလို့ Payroll card နဲ့ Recent activity ကို မမြင်ရပါ။

Excel အသေးစိတ်: [EXCEL-IMPORT-EXPORT.md](EXCEL-IMPORT-EXPORT.md)။

---

## ၁၂။ ဖြစ်လေ့ရှိတဲ့ မေးခွန်းတွေနဲ့ ဆက်စပ်မှုက ဘာကြောင့်လဲ

| မေးခွန်း | အဖြေ (ဆက်စပ်မှုကြောင့်) |
|---|---|
| Branch ကို ဘာလို့ ဖျက်မရလဲ | Department၊ Employee ဒါမှမဟုတ် KPI scorecard တွေ သုံးနေလို့။ Inactive လုပ်ပါ |
| Department ဖန်တီးတာ Branch ရွေးပေမဲ့ Company ကိုလည်း ဘာလို့ ရွေးရလဲ | Branch က Company ပိုင်ဆိုင်တာ တိုက်စစ်ဖို့ (မကိုက်ရင် ပယ်) |
| Employee ဘာလို့ ဖျက်မရလဲ | Direct report ရှိနေ၊ branch/department/section ကို ဦးဆောင်နေ၊ ဒါမှမဟုတ် attendance၊ leave၊ salary၊ payslip၊ KPI scorecard၊ job opening၊ interview၊ user account စတာတွေက ကိုးကားနေလို့။ **Exit** မှတ်ပါ (`Employees/EmployeeDeletionPolicy.cs`) |
| Salary ထည့်တာ ဘာလို့ ပယ်လဲ | Job Grade band အပြင်ရောက်နေ၊ Joining date မတိုင်ခင်၊ တူညီရက်မှာ ရှိပြီး၊ structure inactive၊ ဒါမှမဟုတ် ကိုယ့် salary ကိုယ်ထည့်နေ |
| ခွင့်တောင်းတာ ဘာလို့ ပယ်လဲ | Save မှာ: ရက်ထပ် (Submitted/Approved နဲ့)၊ Joining မတိုင်ခင်၊ အလုပ်ရက် မပါ (weekend/holiday ပဲ)၊ ရက်ဆက် အများဆုံး ကျော်။ Submit မှာ: balance မလောက်၊ ဆေးစာမပါ |
| Holiday အသစ်ထည့်ပြီးပေမဲ့ ခွင့်ရက် ဘာလို့ မလျော့လဲ | ရက်ကို Save တုန်းက တွက်ပြီး သိမ်းထားလို့။ Draft ဆို ပြန် Save ပါ။ Submit ပြီးသားဆို Cancel ပြီး ပြန်တင်ပါ |
| 2027 ခွင့်က `LV-2026-…` နံပါတ်ရပြီး 2027 balance ထဲ ဘာလို့ ဝင်လဲ | နံပါတ်က တင်တဲ့နှစ်၊ balance က ခွင့်စတဲ့နှစ် |
| Adjustment ဘာလို့ မတင်နိုင်လဲ | အနာဂတ်ရက်၊ အလုပ်မဝင်ခင်/ထွက်ပြီးရက်၊ ဘာမှ မပြောင်းထား၊ record မရှိတဲ့ရက်မှာ time တစ်ခု မပါ ဒါမှမဟုတ် approved leave ရက်၊ ဒါမှမဟုတ် အဲဒီရက်အတွက် Pending တစ်ခု ရှိပြီး |
| Holiday မှာ check in လုပ်တာ ဘာလို့ Late မဖြစ်လဲ | Holiday နဲ့ shift day off မှာ ဆင်းရင် Present လို့ မှတ်ပြီး late မတွက်လို့ |
| Rotation ပေါ်က ဝန်ထမ်း တနင်္ဂနွေ ဆင်းတာ ဘာလို့ "Worked on a weekend" မဖြစ်လဲ | Rotation ရဲ့ working step ဆို ဘယ်နေ့ဖြစ်ဖြစ် ပုံမှန်အလုပ်ရက်မို့ (shift ရဲ့ working weekdays ကို မကြည့်)။ Off step ဆိုမှ Weekend |
| Rotation pattern ရဲ့ step ကို ဘာလို့ ပြင်မရလဲ | Timeline row တစ်ခုခု (အတိတ်ပါ) က သုံးထားလို့။ ပြင်ရင် ရက်ဟောင်းတွေရဲ့ schedule ပြောင်းသွားမှာမို့ Copy လုပ်ပြီး အသစ်ကို ချပါ |
| Shift card မှာ rotation ပေါ်ကလူ ဘာလို့ ပါနေလဲ | Card က `Employee.ShiftId` (representative shift = ပထမ working step ရဲ့ shift) နဲ့ ရေတွက်လို့ |
| Absent ဖြစ်တာ လစာ ဘာလို့ မဖြတ်လဲ | Payroll က attendance record ကို မဖတ်ပါ။ **Approved unpaid leave** ကိုပဲ ဖြတ်တယ် |
| Overtime Approve လုပ်ပြီး ဘာလို့ Attendance record မပြောင်းလဲ | OT approval က Payroll အတွက်ပဲ၊ Attendance record နဲ့ သီးသန့် |
| Overtime တင်တာ ဘာလို့ ပယ်လဲ | အနာဂတ်ရက်၊ အဲဒီရက်မှာ entry ရှိပြီး (Rejected ပါ)၊ overtime policy ရဲ့ ကြာချိန် ကန့်သတ်ချက်ပြင်ပ၊ ဒါမှမဟုတ် လုပ်ရမယ့် shift နဲ့ ထပ်နေ |
| Approve လုပ်ထားတဲ့ OT ကို ဘာလို့ အပြည့် မပေးလဲ | Overtime policy ကြောင့်: not eligible၊ basic ကန့်သတ်ချက်ကျော်၊ Shortest request/threshold အောက်၊ rounding၊ cap၊ punch အချိန်။ Payslip ရဲ့ Overtime details မှာ အကြောင်းရင်း ပါတယ် |
| Overtime policy ကို ဘာလို့ ပြင်/ဖျက် မရလဲ | Payslip က သုံးပြီးသားမို့ (Pending Approval ပါ)။ Revise ဒါမှမဟုတ် End လုပ်ပါ |
| Payroll Process ဘာလို့ မရလဲ | ယခင် period Draft/Pending ဖြစ်နေ၊ ဒါမှမဟုတ် ပေးရမယ့်ဝန်ထမ်း မရှိ။ Salary assignment ဒါမှမဟုတ် bank account မရှိတဲ့သူကို ကျော်ပြီး warning ပြတယ် |
| Payroll ကို ဘာလို့ Approve မလုပ်ရလဲ | ကိုယ်တိုင် process လုပ်ခဲ့လို့ (လူ ၂ ယောက် စည်းမျဉ်း) |
| My Payslips ဘာလို့ ဗလာလဲ | Run က Approved/Paid မဖြစ်သေး၊ ဒါမှမဟုတ် account က employee နဲ့ မချိတ်ရသေး (Settings > Users > Link to employee) |
| Manager က ဝန်ထမ်းတချို့ကိုပဲ ဘာလို့ မြင်လဲ | Team tier: ကိုယ် + direct reports ပဲ။ Direct report ဆိုတာ ဝန်ထမ်းရဲ့ Manager field |
| Demo မှာ ဘာမဆို လုပ်လို့ရနေတာ ဘာလို့လဲ | Mock mode က permission ကို ဘာမှ မကာကွယ်လို့။ API mode မှာ server က 403 ပြန်တယ် |
| Job opening ထဲမှာ hiring manager ဘာလို့ မပေါ်လဲ | Employee မရှိသေး သို့မဟုတ် ထွက်သွားပြီ (exit date) |
| KPI plan ကို ဘာလို့ Finalize မရလဲ | Weight စုစုပေါင်း 100 အတိအကျ မဖြစ်သေးလို့ |
| HR Officer က grievance case တစ်ခုကို ဘာလို့ မမြင်ရလဲ | ကိုယ်တင်ထားတာ ဒါမှမဟုတ် ကိုယ့်ကို တိုင်ထားတာဖြစ်လို့ (conflict of interest)၊ ဒါမှမဟုတ် အဲဒီ case မှာ assign မလုပ်ထားလို့ |
| Excel Validate လုပ်ပြီး data ဘာလို့ မပြောင်းလဲ | Validate က စမ်းကြည့်ပြီး rollback ပြန်လုပ်တာပါ။ Import နှိပ်မှ သိမ်းတယ် |
| ထွက်ပြီးသားဝန်ထမ်းကို Reinstate လုပ်ပေမဲ့ login ဘာလို့ မဝင်ရလဲ | Account ကို အလိုအလျောက် ပြန်မဖွင့်လို့။ Settings > Users မှာ Activate လုပ်ပါ |

---

## ၁၃။ တစ်လစာ လုပ်ငန်းစဉ်ကို ဆက်စပ်မှုနဲ့ ပြန်ကြည့်ရင်

```
တစ်ကြိမ်/နှစ်စဉ်:  Organization ──► Shift ──► Holiday Calendar (နှစ်စဉ်) ──► Leave type/policy ──► Salary component/structure ──► Overtime policy
                   Role + Permission ──► User account (ဝန်ထမ်းနဲ့ ချိတ်)
လူဝင်တိုင်း:       Employee (လက်နဲ့ ဒါမှမဟုတ် Excel import) ──► Shift assignment ──► Salary assignment ──► User account
                                          │
       နေ့စဉ်:  Check in/out ──► Attendance record ──(မှားရင်)──► Adjustment ──► Approve
                Overtime ──► Approve ──────────────────────────────────────────► Payroll (OT)
       လစဉ်ထဲ:  Leave application ──► Submit ──► Approve ──► Calendar + check in ပိတ် + Dashboard (On Leave)
                                                            + (Unpaid) Payroll
       လကုန်:   Payroll run ──► Process (လူ A) ──► Approve (လူ B) ──► Paid ──► Payslip ──► My Payslips
KPI ကာလအလိုက်:  Period (Draft → Active) ──► Assign + Finalize plan ──► My KPIs submit ──► Manager review
                ──► (လိုရင်) HR final ──► Period Complete → Close
လိုအပ်ရင်:       Recruitment ──► Selected ──► (လက်နဲ့) Employee အသစ်
                Grievance ──► Acknowledge ──► Investigate ──► Resolution approve ──► Close
အမြဲ:           Dashboard + Activity log (စောင့်ကြည့်)၊ Excel export (report)
```
