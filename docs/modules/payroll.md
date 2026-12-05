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
| **Payroll Processing** | လစဉ် Period (ခုနှစ် + လ) ဖန်တီးပြီး Process → Approve → Paid အဆင့်ဆင့် လုပ်ရန် |
| **Payroll Review** | Period တစ်ခုအတွင်း ဝန်ထမ်းအလိုက် Gross / Deduction / Net စစ်ဆေးရန် |
| **Payslips** | Period အလိုက် Payslip စာရင်း၊ တစ်ဦးချင်းကြည့်၊ ပရင့်ထုတ်။ **Overtime details** တွင် OT တစ်ခုချင်း၏ Policy၊ ခွင့်ပြု/ပေးသည့် မိနစ်၊ နှုန်းနှင့် အကြောင်းရင်းကို ပြသည် |
| **Payroll History** | လအလိုက် Gross ကို Net + Deductions ခွဲပြ (Chart / Table)၊ bar နှိပ်ရင် Basic / Allowances / OT / Tax စသဖြင့် ခွဲပြ၊ Include pending / Paid only၊ Export CSV၊ Print |

## 4. တွက်ချက်ပုံ

| အချက် | စည်းမျဉ်း |
|---|---|
| အလုပ်ဝင်/ထွက်လ | **ပြက္ခဒိန်ရက်အလိုက် အချိုးကျ (Proration)** |
| Allowance | Component အတိုင်း ပေါင်း |
| Overtime | OT ရက်တွင် အသက်ဝင်သော **Overtime Policy** အတိုင်း။ **Default policy:** နာရီစား နှုန်း × **၁.၅ ဆ** (နာရီစားနှုန်း = Basic ÷ (အလုပ်ရက် × ၈ နာရီ)) |
| လစာမဲ့ခွင့် | နေ့ပျမ်းမျှလစာ ဖြင့် နုတ် |
| Deduction | Basic သို့မဟုတ် Gross အပေါ် % ဖြင့် သို့မဟုတ် ပုံသေ |
| **Pay Item (Earning)** | OT ပြီးနောက်၊ Gross မတွက်မီ ပေါင်းသည် — Gross နှင့် "Gross ၏ %" Deduction များ တိုးသည်။ **Proration မလုပ်ပါ** |
| **Pay Item (Deduction)** | လစာမဲ့ခွင့် လိုင်းနောက်တွင် နုတ်သည်။ **Proration မလုပ်၊ Cap မရှိ** |
| ဒဏ်ကြေး (Fine) | စုစုပေါင်း Deduction (Pay Item Deduction အပါအဝင်) Gross ၏ ၅၀% မကျော်စေရန် ကန့်သတ်ချက် မပြောင်း |
| **Net လစာ** | **Gross − Deductions** |

ဥပမာ (ရှင်းပြရန်သာ): Basic 600,000 + Allowance 50,000 + OT 20,000 = Gross 670,000 → Deduction 30,000 → Net 640,000။

**Pay Items စည်းမျဉ်း** (Demo ဖြစ်ပြီး ဥပဒေအရ အတည်ပြုထားခြင်း မရှိ):

- ဝန်ထမ်း + ခုနှစ် + လ + Component တစ်ခုလျှင် Item **တစ်ခုသာ**။ ထပ်ထည့်လိုလျှင် ရှိပြီးသား Item ၏ ပမာဏကို ပေါင်းပြီး ပြင်ပါ။
- ပမာဏ > 0၊ ဒသမ ၂ နေရာ၊ အများဆုံး 1,000,000,000။ Note (မဖြစ်မနေ မဟုတ်၊ စာလုံး ၂၀၀) ကို **Payslip တွင် မပြပါ**။ Payslip လိုင်းတွင် Component ၏ Code/Name နှင့် Basis "Monthly item" သာ ပြသည်။
- Component ၏ ကိုယ်ပိုင် Fixed / % တန်ဖိုးကို **မသုံးပါ** — Type သာ သုံးသည်။ "Difference +/-" ကို Earning Component တစ်ခု + Deduction Component တစ်ခု အဖြစ် ဖန်တီးပါ။
- Component သည် Active ဖြစ်ရမည် (ပြင်ဆင်ရာတွင် item ၏ လက်ရှိ component ကို နောက်မှ Inactive လုပ်ထားလျှင်လည်း ဆက်ထားနိုင်သည်၊ component အသစ်ရွေးလျှင်သာ Active ဖြစ်ရမည်)၊ ဝန်ထမ်းသည် ထိုလတွင် (ဝင်ရက်/ထွက်ရက်အရ) အလုပ်ရှိရမည်။
- Item Deduction များကို **Cap မလုပ်ပါ**။ Deduction စုစုပေါင်း Gross ၏ ၅၀% ကျော်လျှင် Period တွင် **သတိပေးချက်**၊ Net အနုတ်ဖြစ်လျှင် ပိုပြင်းသော သတိပေးချက် ပြသည် — Process ကို **မတားပါ**။
- Payslip မရသော ဝန်ထမ်း (လစာမသတ်မှတ်၊ ဘဏ်အကောင့်မရှိ စသဖြင့်) ၏ Item များကို "မပေးရသေး" ဟု သတိပေးသည်။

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
