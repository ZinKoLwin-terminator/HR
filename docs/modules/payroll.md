# Payroll Module — လစာတွက်ချက်ခြင်း

> Customer Presentation အတွက် Module တစ်ခုချင်းစီ ရှင်းလင်းချက်။ အနှစ်ချုပ်ကို [CLIENT-MODULE-GUIDE.md](../CLIENT-MODULE-GUIDE.md) တွင် ကြည့်ပါ။

> **အရေးကြီး:** လက်ရှိ Payroll တွက်ချက်မှုသည် **Demo စည်းမျဉ်း** ဖြစ်သည်။ **အခွန် (Income Tax)၊ လူမှုဖူလုံရေး (SSB) မပါဝင်ပါ**၊ ဘဏ်သို့ ငွေပေးချေမှု မပြုလုပ်ပါ။ "Mark as Paid" သည် Status မှတ်သားရုံသာ ဖြစ်သည်။

## 1. ဘာကြောင့် လိုအပ်သလဲ

လစာတွက်ရာတွင် HR က ခွင့်၊ OT၊ ဝင်/ထွက်ရက်များကို Excel တွင် လက်ဖြင့် ပေါင်းနုတ်ရသဖြင့် အချိန်ကုန်၍ အမှားများသည်။ Payroll Module က အဲဒီ ဒေတာများကို **အလိုအလျောက် ချိတ်ပြီး** တွက်ပေးသည်။

## 2. အလုပ်လုပ်ပုံ (Flow)

```
① Salary Components ဖန်တီး  (Allowance / Deduction အမျိုးအစားများ)
        ↓
② Salary Structures ဖန်တီး  (Component များကို အစုအဝေးပြုလုပ်)
        ↓
③ Employee Salaries သတ်မှတ်  (ဝန်ထမ်းတစ်ဦးစီ၏ Basic + Structure)
        ↓
④ Overtime Policies သတ်မှတ်  (OT နှုန်းနှင့် စည်းမျဉ်း၊ မပြင်လျှင် Default policy)
        ↓
④+ Pay Items ထည့်            (လစဉ် တစ်ကြိမ်တည်း ဝင်ငွေ/နုတ်ငွေ — Bonus၊ ကွာခြားချက် +/-၊ ကြိုထုတ်ငွေ ပြန်နုတ်)
        ↓
⑤ Payroll Processing        (လအလိုက် Period ဖွင့် → Process → Approve → Mark as Paid)
        ↓
⑥ Payslips / History        (စလစ်ကြည့်/ပရင့်၊ လအလိုက် နှိုင်းယှဉ်)
```

① မှ ④ အထိကို တစ်ကြိမ် Setup လုပ်ပြီးလျှင် လစဉ် ④+ (လိုအပ်လျှင်) နှင့် ⑤ ကိုသာ လုပ်ရသည်။

## 3. Screen တစ်ခုချင်းစီ

| Screen | ရည်ရွယ်ချက် |
|---|---|
| **Salary Components** | ဝင်ငွေ (Earning) / နုတ်ငွေ (Deduction) အမျိုးအစား။ တန်ဖိုးသတ်မှတ်ပုံ ၃ မျိုး — **ပုံသေပမာဏ**၊ **Basic ၏ %**၊ **Gross ၏ %** |
| **Salary Structures** | Component များကို အစုအဝေးပြုလုပ်ထားသော Template (ဥပမာ "Officer Package") |
| **Employee Salaries** | ဝန်ထမ်းတစ်ဦးစီ၏ Basic လစာ + Structure၊ **Effective Date** ဖြင့်။ လစာတိုးလျှင် အသစ်တစ်ကြောင်း ထပ်ထည့် (မှတ်တမ်းဟောင်း ကျန်ရစ်) |
| **Overtime Policies** | OT ပေးပုံကို Program မပြင်ဘဲ သတ်မှတ်ရန် — ကုမ္ပဏီ / Job Grade / Employment Type / အားလုံးအတွက်၊ ရက်စွဲတစ်ခုမှစ၍။ ရက်အမျိုးအစားနှင့် ကြာချိန်အလိုက် နှုန်း၊ Rounding၊ Cap၊ ညဘက်ထပ်ဆောင်း၊ နောက်ကျခွင့်ပြုခြင်း။ ရိုက်နေစဉ် ဥပမာတွက်ပြသည် |
| **Pay Items** | ဝန်ထမ်းတစ်ဦး၏ **လတစ်လအတွက်** တစ်ကြိမ်တည်း ပမာဏ (Salary Component တစ်ခုဖြင့်)။ Component ၏ Type (Earning / Deduction) က အပေါင်း/အနုတ် ဆုံးဖြတ်သည်၊ ပမာဏ အမြဲ အပေါင်းကိန်း။ လ / ဝန်ထမ်း / Component / Department ဖြင့် စစ်ထုတ်၊ Component အလိုက် စုစုပေါင်း၊ Excel Import/Export (`pay-items`) |
| **Attendance Bonus** | ရက်မှန်ဆု စည်းမျဉ်း (ကုမ္ပဏီအားလုံးအတွက် တစ်ခု + ကုမ္ပဏီအလိုက်): ရက်အရေအတွက် အဆင့် (Tier) နှင့် ပမာဏ၊ ပေးမည့် Earning Component၊ မပေးသော Job Grade များ။ Pay Items screen ၏ **Generate attendance bonus** ဖြင့် လတစ်လ၏ ဆုကို Preview ပြပြီး Pay Item အဖြစ် သိမ်းသည် (အသေးစိတ် — "Attendance bonus" အပိုင်း) |
| **Absence Deduction** | ပျက်ကွက်ရက် နုတ်ငွေ စည်းမျဉ်း (ကုမ္ပဏီအားလုံးအတွက် တစ်ခု + ကုမ္ပဏီအလိုက်): စတင်မည့်လ၊ နေ့စား တွက်ပုံ (အခြေခံလစာ ÷ သတ်မှတ်ရက် / လ၏ အလုပ်ရက် / ပြက္ခဒိန်ရက်)။ Payroll Process လုပ်လျှင် Payslip တွင် **ABS** လိုင်း ထည့်သည် (အသေးစိတ် — "Absence deduction" အပိုင်း) |
| **Salary Proration** | လမပြည့်သော (လအတွင်း အလုပ်ဝင်/ထွက်) လစာ အချိုးချပုံ စည်းမျဉ်း (ကုမ္ပဏီအားလုံးအတွက် တစ်ခု + ကုမ္ပဏီအလိုက်): စတင်မည့်လ၊ ပြက္ခဒိန်ရက် သို့မဟုတ် သတ်မှတ်ရက် (28–31၊ ဥပမာ 30)။ စည်းမျဉ်းမရှိလျှင် ပြက္ခဒိန်ရက်ဖြင့် (အသေးစိတ် — "Salary proration" အပိုင်း) |
| **Payroll Processing** | လစဉ် Period (ခုနှစ် + လ) ဖန်တီးပြီး Process → Approve → Paid အဆင့်ဆင့် လုပ်ရန် |
| **Payroll Review** | Period တစ်ခုအတွင်း ဝန်ထမ်းအလိုက် Gross / Deduction / Net စစ်ဆေးရန် |
| **Payslips** | Period အလိုက် Payslip စာရင်း၊ တစ်ဦးချင်းကြည့်၊ ပရင့်ထုတ်။ **Overtime details** တွင် OT တစ်ခုချင်း၏ Policy၊ ခွင့်ပြု/ပေးသည့် မိနစ်၊ နှုန်းနှင့် အကြောင်းရင်းကို ပြသည် |
| **Payroll History** | လအလိုက် Gross ကို Net + Deductions ခွဲပြ (Chart / Table)၊ bar နှိပ်ရင် Basic / Allowances / OT / Tax စသဖြင့် ခွဲပြ၊ Include pending / Paid only၊ Export CSV၊ Print |

Attendance Bonus၊ Absence Deduction၊ Salary Proration screen ၃ ခုစလုံး —
- ကုမ္ပဏီအားလုံးအတွက် စည်းမျဉ်း မရှိဘဲ ကုမ္ပဏီတစ်ခုတွင် ကိုယ်ပိုင်စည်းမျဉ်း ရှိလျှင် **Applies to** သည် ထိုကုမ္ပဏီဖြင့် စဖွင့်သည် (`core/utilities/policy-scope.ts`)။
- Form အပေါ်ရှိ **Rules** ဇယားတွင် သိမ်းထားသော စည်းမျဉ်းအားလုံးကို (All companies အရင်၊ ထို့နောက် ကုမ္ပဏီအလိုက်) Status၊ From နှင့် အကျဉ်းချုပ်ဖြင့် ပြသည်၊ မစတင်သေးသော စည်းမျဉ်းကို "not started yet" ဟု မှတ်သည်။ **Open** နှိပ်လျှင် ထိုစည်းမျဉ်းကို form တွင် ဖွင့်သည် (မသိမ်းရသေးသော ပြင်ဆင်ချက် ရှိစဉ် ပိတ်ထားသည်)။ Fines → Fine Policy တွင်လည်း အတူတူပင် (`shared/components/policy-rules`)။
- **How it is worked out** အကွက်တွင် ဝန်ထမ်းကို ရှင်းပြရန် ဖော်မြူလာနှင့် အဆင့်များကို form ၏ လက်ရှိတန်ဖိုးဖြင့် ပြသည် (ဥပမာ "Absence deduction = basic salary ÷ 30 × absent days")၊ **Try it** ရလဒ်တွင် ဂဏန်းဖြင့် တွက်ပြသည် (ဥပမာ "450,000 ÷ 30 × 1 day = MMK 15,000 deducted") (`core/utilities/policy-formulas.ts`)။

## 4. တွက်ချက်ပုံ

| အချက် | စည်းမျဉ်း |
|---|---|
| အလုပ်ဝင်/ထွက်လ | **ပြက္ခဒိန်ရက်အလိုက် အချိုးကျ (Proration)**၊ သို့မဟုတ် Salary Proration စည်းမျဉ်းရှိလျှင် သတ်မှတ်ရက် (ဥပမာ 30) ဖြင့် ("Salary proration" အပိုင်း) |
| လလယ် လစာပြောင်း | လစာတစ်ခုချင်းရဲ့ **ရက်အလိုက် ခွဲပေး** ("Salary change inside a month" အပိုင်း) |
| Allowance | Component အတိုင်း ပေါင်း |
| Overtime | OT ရက်တွင် အသက်ဝင်သော **Overtime Policy** အတိုင်း။ **Default policy:** နာရီစား နှုန်း × **၁.၅ ဆ** (နာရီစားနှုန်း = Basic ÷ (အလုပ်ရက် × ၈ နာရီ)) |
| လစာမဲ့ခွင့် | နေ့ပျမ်းမျှလစာ ဖြင့် နုတ် |
| Deduction | Basic သို့မဟုတ် Gross အပေါ် % ဖြင့် သို့မဟုတ် ပုံသေ |
| **Pay Item (Earning)** | OT ပြီးနောက်၊ Gross မတွက်မီ ပေါင်းသည် — Gross နှင့် "Gross ၏ %" Deduction များ တိုးသည်။ **Proration မလုပ်ပါ** |
| **Pay Item (Deduction)** | လစာမဲ့ခွင့် လိုင်းနောက်တွင် နုတ်သည်။ **Proration မလုပ်၊ Cap မရှိ** |
| ဒဏ်ကြေး (Fine) | Gross မှ အခြား Deduction များ (Pay Item Deduction အပါအဝင်) နုတ်ပြီး ကျန်ငွေအထိသာ နုတ်သည် — ဒဏ်ကြေးကြောင့် Net အနုတ် မဖြစ်ပါ။ HR ထည့်သော (Manual) ဒဏ်ကြေးကို လစဉ် ကန့်သတ်ချက် (Basic ၏ %) ဖြင့်လည်း ကန့်သတ်သည် ([fines.md](fines.md) အပိုင်း 6) |
| **Net လစာ** | **Gross − Deductions** |

ဥပမာ (ရှင်းပြရန်သာ): Basic 600,000 + Allowance 50,000 + OT 20,000 = Gross 670,000 → Deduction 30,000 → Net 640,000။

**Pay Items စည်းမျဉ်း** (Demo ဖြစ်ပြီး ဥပဒေအရ အတည်ပြုထားခြင်း မရှိ):

- ဝန်ထမ်း + ခုနှစ် + လ + Component တစ်ခုလျှင် Item **တစ်ခုသာ**။ ထပ်ထည့်လိုလျှင် ရှိပြီးသား Item ၏ ပမာဏကို ပေါင်းပြီး ပြင်ပါ။
- ပမာဏ > 0၊ ဒသမ ၂ နေရာ၊ အများဆုံး 1,000,000,000။ Note (မဖြစ်မနေ မဟုတ်၊ စာလုံး ၂၀၀) ကို **Payslip တွင် မပြပါ**။ Payslip လိုင်းတွင် Component ၏ Code/Name နှင့် Basis "Monthly item" သာ ပြသည်။
- Component ၏ ကိုယ်ပိုင် Fixed / % တန်ဖိုးကို **မသုံးပါ** — Type သာ သုံးသည်။ "Difference +/-" ကို Earning Component တစ်ခု + Deduction Component တစ်ခု အဖြစ် ဖန်တီးပါ။
- Component သည် Active ဖြစ်ရမည် (ပြင်ဆင်ရာတွင် item ၏ လက်ရှိ component ကို နောက်မှ Inactive လုပ်ထားလျှင်လည်း ဆက်ထားနိုင်သည်၊ component အသစ်ရွေးလျှင်သာ Active ဖြစ်ရမည်)၊ ဝန်ထမ်းသည် ထိုလတွင် (ဝင်ရက်/ထွက်ရက်အရ) အလုပ်ရှိရမည်။
- Item Deduction များကို **Cap မလုပ်ပါ**။ Deduction စုစုပေါင်း Gross ၏ ၅၀% ကျော်လျှင် Period တွင် **သတိပေးချက်**၊ Net အနုတ်ဖြစ်လျှင် ပိုပြင်းသော သတိပေးချက် ပြသည် — Process ကို **မတားပါ**။
- Payslip မရသော ဝန်ထမ်း (လစာမသတ်မှတ်၊ ထိုလတွင် အလုပ်မရှိ စသဖြင့်) ၏ Item များကို "မပေးရသေး" ဟု သတိပေးသည်။ ဘဏ်အကောင့်မရှိသော ဝန်ထမ်းသည် **Cash Payslip** ရသည် (Item များ ပါသည်)။

**Overtime Policy တွင် သတ်မှတ်နိုင်သည်များ** (စည်းမျဉ်းအပြည့်အစုံ: [overtime-policy.md](overtime-policy.md)):

| အချက် | ရွေးချယ်စရာ |
|---|---|
| ဘယ်သူ့အတွက် | ကုမ္ပဏီ၊ Job Grade၊ Employment Type၊ သို့မဟုတ် အားလုံး။ **အတိကျဆုံး Policy တစ်ခုလုံး** ကို သုံးသည် (ကုမ္ပဏီ ၄ မှတ်၊ Grade ၂၊ Type ၁) |
| နှုန်း | နာရီစားနှုန်း၏ အဆ၊ **တစ်နာရီ ပုံသေငွေ** (ဥပမာ ၁,၇၀၀)၊ တစ်ရက် ပုံသေငွေ |
| ရက်အမျိုးအစား | ပုံမှန်ရက်၊ နားရက်၊ အများပြည်သူ အားလပ်ရက်၊ ကုမ္ပဏီ အားလပ်ရက် — တစ်မျိုးချင်း နှုန်းခွဲနိုင် |
| ကြာချိန် (Tier) | ဥပမာ ပထမ ၂ နာရီ ×၁.၅၊ ထို့နောက် ×၂ |
| နာရီစားနှုန်း | Basic သို့မဟုတ် Basic + ရွေးထားသော Earning များ ÷ လ၏ အလုပ်ရက် / ပုံသေရက် / လစဉ် ပုံသေနာရီ / နှစ်စဉ် (× ၁၂ ÷ ၅၂)၊ တစ်နေ့နာရီကို Shift မှလည်း ယူနိုင် |
| မိနစ် | အတိုဆုံး/အရှည်ဆုံး တောင်းခံချိန်၊ Threshold၊ Rounding၊ Entry/အပတ်/လ အလိုက် Cap |
| ညဘက် | အချိန်အပိုင်းအခြားတစ်ခုအတွင်း OT ကို ထပ်ဆောင်း |
| နောက်ကျခွင့်ပြုခြင်း | မပေး (သတိပေးချက်သာ) သို့မဟုတ် နောက်လ Payroll တွင် ပေး |
| ရေတွက်သည့်အချိန် | ခွင့်ပြုထားသည့်အချိန် သို့မဟုတ် Punch လုပ်သည့်အချိန်အထိသာ |

ဥပမာ: တစ်နာရီ ၁,၇၀၀ Policy ဖြင့် ၁၈:၀၀–၂၀:၃၀ (၂ နာရီခွဲ) = ၂.၅ × ၁,၇၀၀ = **၄,၂၅၀** (လစာနှင့် မသက်ဆိုင်)။ **Policy အားလုံးသည် နမူနာစည်းမျဉ်းများသာ ဖြစ်ပြီး ဥပဒေအရ အတည်ပြုထားခြင်း မရှိပါ။**

## 5. ထိန်းချုပ်မှု နှင့် ကာကွယ်မှု

- **Period အပိုင်း:** လတစ်လလျှင် Period တစ်ခုသာ။ အနာဂတ်လကို မဖန်တီးနိုင်။
- **အဆင့်ဆင့်:** Process → Approve → Mark as Paid။ **အရင်လ မပြီးမချင်း နောက်လကို မလုပ်နိုင်။**
- **ပြန်ပြင်နိုင်ခြင်း:** Process/Approve ပြီး Period ကို **Draft သို့ ပြန်လှည့်** နိုင်သည် (Payslip များ ဖျက်ပြီး ပြန်တွက်)။ **Paid ပြီးလျှင် အပြီးအပိုင်** ဖြစ်သည်။
- **လစာမသတ်မှတ်ထားသော ဝန်ထမ်း:** ကျော်ထားပြီး သတိပေးချက်ပြသည်။
- **လစာအကန့်အသတ်:** Basic သည် ဝန်ထမ်း၏ Job Grade ၏ Salary Band အတွင်း ရှိရမည်။
- **Overtime Policy:** Payslip တွင် သုံးပြီးသား Policy ကို ပြင်/ဖျက်မရ — နောက်ရက်စွဲမှ **Revise** (Version အသစ်) သို့မဟုတ် **End** လုပ်ရသည်။ အားလုံးအတွက် Policy သည် အမြဲအသက်ဝင်ရမည်။
- **OT တစ်ခုကို တစ်ကြိမ်သာ ပေးသည်:** တခြားလ၏ Payslip တွင် ပါပြီးသား OT ရှိသော Period ကို ထိုလကို အရင်မပြန်လှည့်ဘဲ Draft သို့ ပြန်မလှည့်နိုင်။
- **Pay Items Lock:** ထိုလ၏ Period သည် Draft မဟုတ်တော့လျှင် (Pending Approval / Approved / Paid) Item များကို ထည့်/ပြင်/ဖျက် မရ — "Pay items of March 2026 are locked (Pending Approval). Return the period to draft first."။ Approved / Paid လ ကို Database Trigger (THROW 51007) ကလည်း ကာကွယ်သည်။ Process လုပ်နေစဉ် Item မပြောင်းနိုင်ရန် Overtime lock တစ်ခုတည်းကို သုံးသည်။
- **Pay Items ကိုယ်ပိုင်:** မိမိ၏ Pay Item ကို မိမိ မထည့်/မပြင်/မဖျက်ရ (payroll:Approve ရှိသော်လည်း)။ payroll:Approve မရှိသူသည် မိမိ၏ Item များကိုသာ မြင်ရသည် (Salary Assignment ကဲ့သို့)။ Activity တွင် ဝန်ထမ်း Code + လ + Component Code သာ ရေးပြီး ပမာဏ / Note မရေးပါ။
- **Payslip သည် Snapshot:** ထုတ်ပြီးနောက် Setup ပြောင်းလဲမှုများက ဟောင်း Payslip ကို မထိခိုက်။ Audit အတွက် ယုံကြည်စိတ်ချရသည်။

### Attendance bonus (ရက်မှန်ဆု)

SAMPLE rule, confirmed for demonstration; not legal advice.

- **Rule** (`/api/bonus-policies`, `pay.AttendanceBonusPolicy` + tiers + excluded grades): one rule for every company and one per
  company that has its own (the company's own rule wins, even when inactive). Fields: active, effective from (first day of a
  month), the **earning** component the bonus is paid in, tiers (`fromDays` in steps of 0.5, the first at 0, ascending, each with
  an amount ≥ 0) and excluded job grades. The demonstration rule: 0 days → 100,000; 0.5–1 day → 50,000; 1.5 days or more → 0;
  grade YN-G4 excluded. Only a company's own rule can be deleted.
- **Count** of a month, only on scheduled days (a normal day of the shift in force on that day, from the shift timeline; holidays
  of the company and rest days never count; without a shift the business weekend is off):
  before joining / after exit 1 (not employed); approved whole-day leave of any type 1 (leave); approved half-day leave 0.5, plus
  0.5 absent when there is no check-in; a record with a check-in (with or without check-out) 0; no record or no check-in 1
  (absent). Lateness never counts.
- **Current month** is provisional: attendance counts up to yesterday; later days count only approved leave (and days outside
  employment). Pending leave requests and attendance adjustments count as absent but mark the row **Disputed**.
- **Generate** (`POST /api/pay-items/generate-attendance-bonus`, `{ year, month, save }`): `save: false` is a preview. Covered:
  employees employed on some day of the month whose company has an active rule in force for the month. One pay item per employee
  and component, `Source = AttendanceBonus`, `CountedDays`, note "Attendance bonus: {count} day(s)". Row actions: New, Updated,
  Removed (no bonus any more), Unchanged, KeptManual, Excluded (grade excluded; a generated item is removed), Own (the caller's own
  item is never changed by the caller). Needs `payroll:Create` on the route and `payroll:Approve` in the handler (salary figures,
  `403` otherwise). Saving needs the month open (same lock as pay items, `409`) and runs under the overtime lock. One activity
  entry per save, without amounts.
- **HR edits win:** any change of a generated item by HR (screen or Excel) makes it `Manual` (`CountedDays` null); the generator
  never touches a Manual item again (KeptManual). Known gap: a generated item HR **deleted** is created again by the next save
  (it shows as New in the preview).

### Absence deduction (ပျက်ကွက်ရက် နုတ်ငွေ)

SAMPLE rule, confirmed for demonstration; not legal advice. The customer's sheets: absence deduction = absent days × basic ÷ 30
(450,000 basic, 3 days → 45,000; 500,000, 1 day → 16,666.67).

- **Rule** (`/api/absence-policies`, `pay.AbsenceDeductionPolicy`; screen Payroll → Absence Deduction): one rule for every company
  and one per company that has its own (the company's own rule wins, even when inactive). Fields: active, effective from (first
  day of a month; earlier months are never deducted) and the divisor of the daily rate: `FixedDays` with 1–31 days (YN: 30),
  `WorkingDays` (the month's working days of the company, the same number the unpaid-leave line uses) or `CalendarDays`. **Off
  without an active rule**: other companies are not affected. Only a company's own rule can be deleted.
- **Absent days** are the absent days of the attendance bonus count (same code, `AttendanceBonusDays`): a scheduled day without
  approved leave and without a check-in counts 1; status Absent counts 1; an approved half-day leave without a check-in counts
  0.5. Days before joining or after exit are not absences (basic is already prorated). Approved leave, paid or unpaid, is never an
  absence (unpaid leave keeps its own `UL` line, which also holds the days of paid leave the sandwich rule made unpaid). Lateness never counts (fines do).
- **Payslip line** `ABS` "Absence" = days × basic ÷ divisor (rounded to 2 decimals), basis "3 day(s) × 15000", after `UL` and
  before the deduction pay items; never more than the prorated basic. No line when there are no absent days.
- **Warnings:** a run for a month that is not over counts attendance up to yesterday ("… is not over: absences are counted up to
  … only."); an absent day with a pending leave request or attendance adjustment is still deducted, with "CODE: absence on
  2026-10-20 has a pending request." — HR settles the request and processes again before approving.
- **Missing check-out:** a day with a check-in but no check-out is paid as worked and is never an absence. With or without an
  absence rule, processing names each such day before today (not on leave): "CODE: no check-out on 2026-10-14, 2026-10-15. Paid as
  worked; check the attendance before approving." (at most 10 dates, then "and N more day(s)"). To correct one, return the period
  to draft, approve an attendance adjustment with the check-out and process again.
- The salary preview (sample month of pay) does not deduct absences.

### Unpaid days of the sandwich rule

SAMPLE rule, not legal advice; off until HR switches it on (see [sandwich-leave.md](sandwich-leave.md)).

- The days are decided when leave is approved or cancelled and stored with the leave. Payroll deducts the stored `Unpaid` days of
  its month on the `UL` line, at `basic ÷ working days` of the salary of that day. Days kept paid (`Waived`) and days whose
  payroll was finished (`MonthClosed`) are not deducted.
- **Payroll never changes the days, it warns** ("CODE: leave on 2026-11-20 …") when the rule would decide differently now, for
  example after a new holiday or a late attendance correction:
  - a day of this month is deducted but no longer found, or paid but found now: return the run to draft, call
    `POST /api/leave-applications/{id}/refresh-unpaid-days` (`leave:Approve`, never for your own leave) and process again. A rule
    that changed after the approval gives this warning too; leave the days as they are when the change should not reach them.
  - a day of the month before, whose payroll is finished, was deducted or stayed paid against the rule: settle it with a pay item.

### Salary proration (လမပြည့်သော လစာ အချိုးချခြင်း)

SAMPLE rule, confirmed for demonstration; not legal advice. Without a rule payroll prorates a part month (joining or leaving
during the month) by calendar days: amount × days employed ÷ days of the month. The customer's sheets prorate on a fixed 30-day
month instead: amount × (30 − days not employed) ÷ 30 (330,000 basic, employed 5 of the 31 days of July, 26 days not employed →
330,000 × 4 ÷ 30 = 44,000; calendar days would give 53,225.81).

- **Rule** (`/api/proration-policies`, `pay.ProrationPolicy`; screen Payroll → Salary Proration): one rule for every company and
  one per company that has its own (the company's own rule wins, even when inactive). Fields: active, effective from (first day of
  a month; earlier months use calendar days) and the method: `CalendarDays` (as without a rule), `FixedDays` or `DaysEmployed`,
  both with 28–31 days (YN: `DaysEmployed` 30, as its payroll sheet). **Calendar days without an active rule**: other companies are not affected. Only a company's own rule can be
  deleted; a company with a rule cannot be deleted.
- **Fixed month:** paid days = fixed days − calendar days not employed (before joining or after exit), never below 0 and never
  above the fixed days; amount × paid days ÷ fixed days. A **full month is always the full amount**, also in a 31-day month and in
  February. An employee employed 1 day of a 31-day month on 30 days gets 0 basic (the payslip is still made).
- **Days employed ÷ fixed days (`DaysEmployed`):** paid days = the days employed among the first fixed days of the month (on
  30 days the 31st never counts), at most the fixed days; amount × paid days ÷ fixed days. A full month is the full amount. On 30
  days in a 31-day month: joined on the 3rd (the 3rd to the 30th) → 28 ÷ 30; joined on the 30th → 1 ÷ 30; left on the 27th →
  27 ÷ 30; in February, 27 days employed → 27 ÷ 30. This is how the YN payroll sheet counts (a 30-day month).
- **What follows it:** the basic salary and the **Fixed** components (earnings and deductions). Percent-of-basic components follow
  the prorated basic, percent-of-gross deductions the gross. The Fixed component lines of a part month say how, e.g. "Fixed 50,
  26 of 30 days not employed". **Not changed:** unpaid leave (`basic ÷ working days`), the absence deduction (`basic ÷ divisor`),
  overtime, pay items and fines. The payslip's `periodDays` / `daysEmployed` stay calendar days; `paidDays` of `paidDaysOf` are the
  days paid, so the basic line reads "Prorated, 4 of 30 days".
- The salary preview (sample month of pay) is a full month and is not prorated.

### Salary change inside a month (လလယ် လစာပြောင်းခြင်း)

SAMPLE rule, not legal advice. A salary row may start on any day. When the basic salary changes on a day the employee is employed,
payroll pays each salary for its own days (`SalaryTimeline`, `PayCalculator`; twin: `salary-timeline.ts`, `payroll-calc.ts`).

Example (fictional, STAFF structure): 600,000 until 14 December, 700,000 from the 15th.

| | |
|---|---|
| Basic | 600,000 × 14/31 + 700,000 × 17/31 = 270,967.74 + 383,870.97 = **654,838.71** |
| Housing 10% / Transport / Meal | 65,483.87 / 50,000 / 30,000 → gross 800,322.58 |
| Tax 5% / Social 2% | 40,016.13 / 16,006.45 |
| Net | **744,300.00** |

- **Days:** the paid days of the month (calendar days, or those of the proration rule) are shared: every salary has its calendar
  days employed, the last one the rest. On a fixed month of 30 days the example is 14/30 and 16/30 (653,333.33); a raise on the
  31st of such a month starts to count the next month.
- **Percent-of-basic** components follow the split basic. **Fixed** components are not split: they come from the structure in force
  on the last day of the month, also when the structure changes with the salary.
- **Overtime, unpaid leave, absences and late fines** use the full-month basic in force **on their own day**. Unpaid leave and
  absences then have one line per salary (`UL` "1 day(s) × 26086.96", "2 day(s) × 30434.78"); the absence lines together never
  pass the basic. Late overtime of an earlier month uses the salary of its date too.
- **Payslip:** `basicNote` "14/31 days × 600000 + 17/31 days × 700000" is shown under the basic salary on the screen, in the PDF and
  in the mobile app; null with one salary. It is stored as an earning line `BASIC` with sort order 0 and amount 0 (no schema change),
  which the API leaves out of `earnings`.
- One salary for the month: a raise from the 1st, a change of the structure only (same basic), a raise after the exit date. A first
  salary dated some days after joining counts from joining.
- Approved and paid periods never change. To pay a raise back into such a month, add a pay item.

### Cash payslips (payment method)

Some staff are paid in cash. Each employee has a **payment method** (`hr.Employee.PaymentMethod`, `Bank` or `Cash`, set on the
employee form and in the employee Excel import; new employees are Bank unless Cash is chosen), and every payslip records how it was
actually paid (`pay.Payslip.PaymentMethod`, `Bank` or `Cash`). In the API, processing decides:

- **Cash employee:** a Cash payslip, bank name and account empty (NULL), no warning, even when the employee has a bank account
  (the account is kept, for example for a later switch back to Bank).
- **Bank employee with a bank account whose number can be masked** (`•••• 7890`): a Bank payslip; the bank name and the masked
  account are copied, as before.
- **Bank employee without a bank account:** a Cash payslip with the warning "CODE: the payment method is Bank but there is no bank
  account; the payslip is marked Cash." Add the account (or set the employee to Cash) and process again.
- **Bank employee with an unusable account number** (fewer than four trailing digits, old data only: the employee form refuses such
  numbers): a Cash payslip with the warning "CODE: the bank account number is not usable; the payslip is marked Cash." Fix the
  account and process again if the employee should be paid by bank.
- The run notes one count for every Cash payslip: "2 payslips are paid in cash (payment method Cash, or no usable bank account)."
- When the employee column was added, employees without a bank account were set to Cash once, so they are paid as before without
  a new warning (docs/DEPLOYMENT.md, "Employee payment method").
- Run totals are the totals of **all** payslips. Payroll Review shows a **Cash** tag and a **Cash** filter chip, and (after
  processing) how many payslips are paid in cash and by bank with their net pay. The sample **bank transfer file leaves Cash
  payslips out**. The payslip (screen, print, PDF, self-service, mobile PDF) shows **"Payment: Cash"** instead of the bank line.
- Database: `PaymentMethod varchar(10) NOT NULL DEFAULT 'Bank'` (last column; existing payslips are Bank), `BankName` and
  `AccountMasked` NULL-able, and `CK_Payslip_PaymentMethodBank`: Bank has both bank columns, Cash has neither. On UAT run
  `deploy/uat/add-payslip-payment-method.sql` by hand (additive, safe to run twice).

## 6. အခြား Module များနှင့် ချိတ်ဆက်မှု

| ဒေတာ | ဘယ်ကရသလဲ |
|---|---|
| ဝန်ထမ်း၊ ဝင်/ထွက်ရက် | Employees |
| လစာအကွာအဝေး | Organization → Job Grades |
| OT နာရီ | Attendance → **ခွင့်ပြုပြီး** OT တောင်းခံမှုများ (နေ့စဉ်တက်ရောက်မှုမှတ်တမ်းကို မဖတ်ပါ၊ Overtime Policy က Punch အချိန်အထိ ကန့်သတ်ထားမှသာ ဖတ်သည်) |
| OT နှုန်း | Payroll → Overtime Policies |
| ရက်အမျိုးအစား | Holiday Calendar၊ ဝန်ထမ်း၏ Shift အလုပ်ရက် |
| လစာမဲ့ခွင့် | Leave |
| တစ်ကြိမ်တည်း ဝင်ငွေ/နုတ်ငွေ | Payroll → Pay Items (Period ၏ ခုနှစ် + လ) |
| အားလပ်ရက် (အလုပ်ရက်ရေတွက်ရန်) | Holiday Calendar |

## 7. Customer ထံ ပြောနိုင်သော အကျိုးကျေးဇူး

1. လစာတွက်ချိန် ရက်များမှ မိနစ်ပိုင်းသို့ လျော့ကျစေသည်။
2. တွက်ချက်ပုံ ပွင့်လင်းမြင်သာ — Payslip တွင် Component တစ်ခုချင်း ပေါ်သည်။
3. အဆင့်ဆင့် Approval ဖြင့် အမှားနှင့် လိမ်လည်မှု လျော့ကျစေသည်။
4. လအလိုက် Gross / Net History ဖြင့် လစာကုန်ကျစရိတ် Trend ကို မြင်နိုင်သည်။

## 8. Demo ပြသရန် အဆင့်များ (၃–၄ မိနစ်)

1. **Salary Components** နှင့် **Salary Structures** ကို အကျဉ်းပြ။
2. **Employee Salaries** တွင် Basic ကို Job Grade အကွာအဝေးပြင်ပ ထည့်ကြည့်ပြီး Validation ပြ။
3. **Overtime Policies** → Add policy → Company ရွေး၊ **Amount per hour** 1700 ထည့် → "What it pays" တွင် ၄,၂၅၀ ပြ။
4. **Payroll Processing** → Period ဖန်တီး → **Process** → Review တွင် ဝန်ထမ်းတစ်ဦး၏ တွက်ချက်ပုံကြည့်။
5. **Approve** → **Mark as Paid**။ Process လုပ်သူ နဲ့ run မှာ သုံးတဲ့ overtime policy ကို ဖန်တီးသူ / နောက်ဆုံးပြင်သူ approve လုပ်လို့ မရပါ (API)။
6. **Payslips** တွင် စလစ်တစ်ခုဖွင့်ပြီး Overtime details ကြည့်၊ ပရင့်ပြ။
7. **History** တွင် Chart ပြ။

## 9. Production သို့ မရောက်မီ လိုအပ်သည်များ (Customer ကို ရိုးသားစွာ ပြောရန်)

| လိုအပ်ချက် | အခြေအနေ |
|---|---|
| မြန်မာဥပဒေအရ **Income Tax** တွက်ချက်မှု | မပါသေး — ထည့်ရန် လိုသည် |
| **SSB (လူမှုဖူလုံရေး)** ထည့်ဝင်ကြေး | မပါသေး — ထည့်ရန် လိုသည် |
| ဥပဒေအရ **OT နှုန်း** | Configuration ဖြင့် သတ်မှတ်နိုင်သော်လည်း နှုန်းများကို ကုမ္ပဏီ၏ Consultant က အတည်ပြုရန် လိုသည် |
| OT ပေးမည့်အစား **အစားထိုးနားရက် (Comp-off)** | မပါသေး |
| ဘဏ်ငွေလွှဲဖိုင် / ဘဏ်ချိတ်ဆက်မှု | မပါ |
| ဒေတာအမြဲသိမ်းဆည်း (Database) | လက်ရှိ Reload လျှင် ပျောက် — Backend လိုသည် |
| Role အလိုက် လစာကြည့်ခွင့် ကန့်သတ်မှု | UI နမူနာသာ — Server-side လိုသည် |

ဤအချက်များကို Project Scope တွင် သီးခြားထည့်သွင်း သဘောတူညီပါ။
