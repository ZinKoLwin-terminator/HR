# Module happy path checklist (UI → API → DB)

Module ၁၆ ခုလုံးရဲ့ **happy path** (အရာအားလုံး မှန်ကန်တဲ့အခါ စနစ်က ဘယ်လို အလုပ်လုပ်သလဲ) ကို
manual စစ်ပြီး business flow နားလည်ဖို့ checklist ပါ။

- **Setup:** [LOCAL-DEV-SETUP.md](LOCAL-DEV-SETUP.md) step 1–10 ကို အရင် ပြီးအောင် လုပ်ပါ။
- **Scenario ID တစ်ခုစီရဲ့ data နဲ့ expected result:** [E2E-TEST-SCENARIOS.md](E2E-TEST-SCENARIOS.md) မှာ Ctrl+F နဲ့ ရှာပါ။
- **Flow ၈ ခုရဲ့ click-by-click အသေးစိတ်:** [BUSINESS-FLOW-LEARNING-GUIDE.md](BUSINESS-FLOW-LEARNING-GUIDE.md)
- **ဖောင်တစ်ခုချင်းရဲ့ business logic (Save လုပ်ရင် ဘာစစ်လဲ၊ ဘာပြောင်းလဲ):** [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md)။ Section တိုင်းရဲ့ အစမှာ link ပါပါတယ်။
- **Result မှတ်ရန်:** [E2E-API-TEST-ASSIGNMENT.xlsx](E2E-API-TEST-ASSIGNMENT.xlsx)
- **ကြာချိန်:** ~၇ နာရီ (တစ်ရက်)

စစ်ပြီးတဲ့ step ကို `[ ]` ကနေ `[x]` ပြောင်းပါ။ Data အားလုံး စိတ်ကူးယဉ် (fictional) ပါ။

---

## ပုံကြီး

HRMS တစ်ခုလုံးကို **ကုမ္ပဏီတစ်ခုရဲ့ တစ်လ** လို မြင်ကြည့်ပါ။

```
Organization  →  Employees  →  Attendance + Leave  →  Payroll  →  Payslip
(အုတ်မြစ်)       (လူ)          (အလုပ်ဆင်း/ခွင့်)       (လစာတွက်)    (ဝန်ထမ်းမြင်)
                     │
                     ├── KPI (စွမ်းဆောင်ရည် အကဲဖြတ်)
                     ├── Grievance (တိုင်ကြားချက်)
                     └── Exit → Do-not-rehire → Recruitment (လူအသစ်ရှာ)

Settings (user/role/permission) ── module အားလုံးကို ဘယ်သူ ဘာလုပ်ခွင့်ရှိလဲ ထိန်းတယ်
Dashboard / Excel / Printing ──── module အားလုံးရဲ့ data ကို ပြ/ထုတ်/ပရင့်ထုတ်တယ်
Fines ──────────────────────────── Attendance (နောက်ကျ) + HR ထည့်တဲ့ ဒဏ်ကြေး → Payroll က နုတ်
Announcements ──────────────────── HR က ဝန်ထမ်းတွေကို ကြေညာ၊ ဘယ်သူ ဖတ်ပြီးလဲ ကြည့်
```

> **ဥပမာ: စားသောက်ဆိုင်တစ်ဆိုင်**
>
> - **Organization** = ဆိုင်ရဲ့ အဆောက်အဦ၊ မီးဖိုချောင်၊ ကောင်တာ (ဘယ်ဌာန ဘယ်မှာလဲ)
> - **Employees** = ဆိုင်မှာ အလုပ်လုပ်တဲ့ စားဖိုမှူး၊ စားပွဲထိုး၊ ငွေကိုင်
> - **Attendance** = အလုပ်ဝင်/ထွက် ကတ်ပွတ်တာ
> - **Leave** = အလုပ်နားရက် တောင်းတာ
> - **Payroll** = လကုန်ရင် လစာ ထုတ်ပေးတာ
> - **KPI** = ဘယ်သူ ဘယ်လောက် ကောင်းကောင်း လုပ်လဲ အမှတ်ပေးတာ
> - **Grievance** = ဝန်ထမ်းရဲ့ တိုင်ကြားစာပုံး
> - **Recruitment** = "ဝန်ထမ်း ခေါ်မည်" ဆိုင်းဘုတ် ချိတ်ပြီး လူရွေးတာ
> - **Settings** = ဘယ်သူ ဘယ်အခန်း ဝင်ခွင့်ရှိလဲ သော့ခွဲပေးတာ
> - **Dashboard** = ဆိုင်ရှင်ရဲ့ နေ့စဉ် အနှစ်ချုပ် စာရွက်

**အစဉ်က အရေးကြီးပါတယ်:**

- Department မရှိရင် ဝန်ထမ်း ထည့်လို့ မရပါ။
- ဝန်ထမ်း မရှိရင် ခွင့် မရှိပါ။
- Leave နဲ့ overtime ကို approve မလုပ်ရသေးရင် လစာ မှန်အောင် တွက်လို့ မရပါ။

## Account တွေ

Password က `Learn@HRMS2026` ပါ (local မှာ ကိုယ်တိုင် သတ်မှတ်ထားတာ၊ အနည်းဆုံး စာလုံး ၁၂ လုံး)။

| ဘယ်သူ | Role | ဘာလုပ်လဲ |
| --- | --- | --- |
| Su Myat Noe (EMP002) | HR Administrator | အကုန်လုပ်နိုင်တယ်၊ ခွင့်ပြုတယ် |
| Thura Aung (EMP001) | Department Manager | ကိုယ့် team ကို ခွင့်ပြုတယ် |
| May Thu Kyaw (EMP004) | Payroll Officer | လစာ တွက်တယ် |
| Sophia Bennett (EMP011) | Recruiter | လူခေါ်တယ် |
| Ye Yint Naing (EMP009) | HR Officer | တိုင်ကြားချက် စုံစမ်းတယ် |
| Daniel Carter (EMP005) | Employee | ဝန်ထမ်းသာမန် |
| Sai Htoo Aung (EMP056) | Employee | Exit နဲ့ self-service စစ်ဖို့ |

**အကြံ:** Browser ၂ ခု ဖွင့်ထားပါ (ဥပမာ Chrome + Edge, ဒါမှမဟုတ် Incognito)။ တစ်ခုမှာ ဝန်ထမ်း၊ တစ်ခုမှာ HR နဲ့ ဝင်ထားရင် flow ကို အပြန်အလှန် မြင်ရပါတယ်။

## Test data ပြင်ဆင်ရန်

Step တိုင်းအောက်မှာ `Data:` နဲ့ ဖြည့်ရမယ့် တန်ဖိုး ပါပါတယ်။ မစခင် ဒါတွေကို ပြင်ထားပါ:

- **ရက်စွဲ:** ဒီ checklist ကို `2026-11-21` ကို အခြေခံပြီး ရေးထားပါတယ်။ တခြားနေ့ စစ်ရင် "ဒီနေ့" နဲ့ "ဒီနေ့ + 14 ရက်" ကို ကိုယ့်ရက်နဲ့ ပြောင်းတွက်ပါ။ ခွင့်ရက်တွေက 2027 ဖြစ်လို့ မပြောင်းရပါ။
- **Seed:** Seed ပြီးပြီးချင်း စစ်ရင် ခွင့် number က `LV-2026-0030` ကနေ စပါတယ်။ အရင် စမ်းထားပြီးသားဆိုရင် number ပိုကြီးပါမယ်။
- **PDF ၃ ခု:** Browser မှာ ဘယ် page မဆို Ctrl+P > "Save as PDF" နဲ့ စိတ်ကူးယဉ် PDF ၃ ခု ဖန်တီးပါ (10 MB အောက်):
  - `contract-2026.pdf` (Employees)
  - `fictional-evidence.pdf` (KPI)
  - `fictional-lift-notice.pdf` (Grievance)
- **Daniel ရဲ့ password:** Section 1 မှာ `Reset@HRMS2026` ကို ပြောင်းပါမယ်။ အဲဒီနောက် Daniel နဲ့ ဝင်တိုင်း ဒီ password ကို သုံးပါ။
- **Test က ပြောင်းသွားမယ့် data:** `MKT` (ပြန် Active လုပ်ပါ)၊ General settings (မူလတန်ဖိုး ပြန်ထားပါ)၊ EMP056 (နောက်ဆုံးမှ exit)။

**Step တိုင်းမှာ ၃ နေရာ ကြည့်ပါ:**

| Layer | ဘယ်မှာ ကြည့်လဲ |
| --- | --- |
| **UI** | Screen မှာ expected result ပေါ်လား |
| **API** | DevTools (F12) > Network မှာ status 200/201/204 ဖြစ်လား |
| **DB** | SSMS မှာ `SELECT` နဲ့ row ပြောင်းလား (ကိုယ်တိုင် run ပါ) |

---

## 1. Sign-in (ဝင်ခြင်း) · ~၁၅ မိနစ်

**ဘာအတွက်လဲ:** ဘယ်သူ ဝင်လာလဲ သိဖို့ပါ။ ဒါသိမှ ဘာမြင်ခွင့်ရှိလဲ ဆုံးဖြတ်လို့ရပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 1](MODULE-FORM-LOGIC.md#1-sign-in)  

> **ဥပမာ: ရုံးဝင်ပေါက်က လုံခြုံရေး**
>
> - Sign in = ဝန်ထမ်းကတ် ပြပြီး ဝင်တာ
> - Sign out = ထွက်တဲ့အခါ ကတ်ပြန်ပွတ်တာ
> - Forgot password = ကတ်ပျောက်လို့ အသစ်လုပ်တာ။ ကတ်အသစ်ကို **ကိုယ့်လက်ထဲ (email)** ပဲ ပို့ပေးပါတယ်
> - ၅ ကြိမ် မှားရင် lock = ကတ်မှား ခဏခဏ ပွတ်ရင် လုံခြုံရေးက တံခါးကို ခဏ ပိတ်ထားတာ
> - "If an account exists…" = လုံခြုံရေးက "ဒီနာမည်နဲ့ လူ ရှိလား မရှိလား" ကို သူစိမ်းကို မပြောတာ

- [ ] Su Myat Noe နဲ့ ဝင်ပါ။ `/dashboard` ကို ရောက်ပါမယ် (AUTH-01)။
  - Data: email `sumyat.noe@apexhorizon.example`၊ password `Learn@HRMS2026`
- [ ] User menu > **Sign out** လုပ်ပါ။ Address bar မှာ `/dashboard` ကို ရိုက်ဖွင့်ရင် `/login` ကို ပြန်ပို့ပါမယ် (AUTH-11)။
- [ ] Login စာမျက်နှာက **Forgot password** မှာ email ၂ ခု တစ်ခုပြီးတစ်ခု ရိုက်ပါ။ နှစ်ခုလုံးမှာ "If an account exists, a reset link has been sent." ပေါ်ပါမယ် (AUTH-17)။
  - Data: ရှိတဲ့ email `daniel.carter@apexhorizon.example`၊ မရှိတဲ့ email `nobody.test@apexhorizon.example`
- [ ] `api/src/Apex.Hrms.Api/App_Data/dev-mail` ထဲက နောက်ဆုံး mail ရဲ့ link ကို ဖွင့်ပြီး password အသစ်ကို ၂ ကြိမ် ရိုက်ပါ။ "Your password has been reset." ပေါ်ပါမယ် (AUTH-19)။
  - Data: password အသစ် `Reset@HRMS2026` (Daniel အတွက် **ဒီနေ့ကစပြီး ဒီ password ကို သုံးပါ**)

**နားလည်ရမယ့်အချက်:**

- Email ရှိသည်ဖြစ်စေ မရှိသည်ဖြစ်စေ စာသား တစ်မျိုးတည်း ပြပါတယ်။ ဒါမှ hacker က ဘယ် email ရှိလဲ ခန့်မှန်းလို့ မရပါ။
- Password ၅ ကြိမ် မှားရင် ၁၅ မိနစ် lock ကျပါတယ်။

## 2. Organization (အဖွဲ့အစည်း) · ~၂၀ မိနစ်

**ဘာအတွက်လဲ:** ကုမ္ပဏီရဲ့ ဖွဲ့စည်းပုံပါ။  
**Form logic:** [MODULE-FORM-LOGIC.md § 2](MODULE-FORM-LOGIC.md#2-organization)  
**ဘယ်သူ:** Su Myat Noe

> **ဥပမာ: အိမ်ဆောက်တာ**
>
> - Company = မြေကွက်
> - Branch = မြေကွက်ပေါ်က အဆောက်အဦ
> - Department / Section = အဆောက်အဦထဲက အခန်းတွေ
> - Position = အခန်းထဲက စားပွဲ (ဘယ်သူ ထိုင်မလဲ မသိသေးပေမယ့် စားပွဲ ရှိနေပြီ)
> - Job grade = စားပွဲရဲ့ အဆင့် (လစာ အပိုင်းအခြား)
> - Deactivate = အခန်းကို "အသစ် မဝင်ရ" လို့ ပိတ်ထားတာ။ အထဲမှာ ရှိပြီးသားလူတွေ ဆက်နေပါတယ်
> - အောက်မှာ record ရှိရင် ဖျက်မရ = လူရှိနေတဲ့ အခန်းကို ဖြိုလို့ မရပါ

- [ ] **Organization > Companies > Add** နှိပ်ပြီး ဖန်တီးပါ။ Toast "created successfully" ပေါ်ပါမယ် (ORG-E04)။
  - Data: Code `BNC`၊ Name `Brand New Co`၊ Status Active
- [ ] `BNC` ကို Edit လုပ်ပါ။ Code field ကို ပြင်လို့ မရပါ။ Row မှာ `E-commerce` ပေါ်ပါမယ် (ORG-E05)။
  - Data: Industry `E-commerce`
- [ ] **Departments > Add** form မှာ Company `AHT` ကို ရွေးပြီး Branch ကို ဖွင့်ပါ။ Mandalay Branch, Nay Pyi Taw Office, Singapore Regional Office, Yangon Head Office ၄ ခု ပေါ်ပါမယ်။ Company ကို `AHL` ပြောင်းရင် Mandalay Distribution Center နဲ့ Yangon Logistics Hub ပဲ ကျန်ပါမယ် (ORG-E10, ORG-E11)။ Cancel နှိပ်ပါ။
- [ ] **Department → Section → Position → Job grade** စာမျက်နှာတွေကို အစဉ်အတိုင်း ဖွင့်ကြည့်ပါ။
- [ ] **Org chart** ကို ဖွင့်ပြီး `Thura` ကို ရှာပါ။ Thura Aung (CEO) ကို highlight ပြပါမယ် (ORG-E21)။
- [ ] Department `MKT` Marketing (Singapore) ကို deactivate လုပ်ပါ။ ပြီးရင် Add employee form မှာ Department `Marketing` ကို ရွေးပြီး Save လုပ်ကြည့်ပါ။ Dropdown ထဲမှာ ဆက်ပေါ်နေပေမယ့် server က **"This department is inactive."** နဲ့ ငြင်းပါမယ် (ORG-E16, X-03)။ Cancel လုပ်ပါ။
  - **ပြီးရင် `MKT` ကို Active ပြန်လုပ်ပါ။**

**နားလည်ရမယ့်အချက်:**

- Deactivate လုပ်ထားပေမယ့် အဲဒီ department မှာ ရှိပြီးသား ဝန်ထမ်းတွေ ဆက်ရှိနေပါတယ်။
- အောက်မှာ record ရှိနေရင် ဖျက်လို့ မရပါ (X-05)။

## 3. Employees (ဝန်ထမ်း) · ~၂၅ မိနစ်

**ဘာအတွက်လဲ:** ဝန်ထမ်းတစ်ယောက်ရဲ့ "ဖိုင်" ပါ။ ဝင်ချိန်ကနေ ထွက်ချိန်ထိ မှတ်ထားပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 3](MODULE-FORM-LOGIC.md#3-employees)  
**ဘယ်သူ:** Su Myat Noe

> **ဥပမာ: ပတ်စ်ပို့စာအုပ်**
>
> - Add employee = ပတ်စ်ပို့ အသစ်ထုတ်တာ။ နံပါတ် (`EMP061`) ကို ရုံးက ပေးပါတယ်
> - Profile tab ၈ ခု = စာအုပ်ထဲက စာမျက်နှာတွေ (ကိုယ်ရေး၊ အလုပ်၊ လစာ၊ ခွင့်…)
> - History = visa တံဆိပ်တွေလို။ ရာထူးတိုးတိုင်း တံဆိပ်အသစ် တစ်ခု ထပ်ထုလိုက်တာပါ။ အဟောင်းကို မဖျက်ပါ
> - Documents = စာအုပ်ထဲ ညှပ်ထားတဲ့ စာရွက်စာတမ်း
> - Exit = ပတ်စ်ပို့ကို ပယ်ဖျက်တာ။ ဒါကြောင့် ရုံးဝင်ကတ် (login) လည်း တစ်ခါတည်း ပိတ်သွားပါတယ်

- [ ] **Employees > Add employee** ကို နှိပ်ပါ။ Code `EMP061` က အလိုအလျောက် ဖြည့်ပြီးသား ဖြစ်ပါမယ် (EMP-E08)။
  - Section 12 ရဲ့ Excel import ကို အရင် လုပ်ထားရင် code က `EMP064` ဖြစ်ပါမယ်။
- [ ] ဝန်ထမ်းအသစ်ကို ဖြည့်ပြီး save လုပ်ပါ။ Position ရွေးရင် grade G2 လိုက်ဖြည့်ပါတယ်။ History မှာ **"Joined as HR Executive"** ပေါ်ပါမယ် (EMP-E13)။

  | Field | Data |
  | --- | --- |
  | Name | Nilar Htay |
  | Gender | Female |
  | Date of birth | `1996-04-12` |
  | Marital status | Single |
  | National ID | `12/KaMaYa(N)123456` (စိတ်ကူးယဉ်) |
  | Work email | `nilar.htay@apexhorizon.example` |
  | Company / Branch | APEX Technologies / Yangon Head Office |
  | Department / Position | Human Resources / HR Executive |
  | Joining date | `2026-11-21` (ဒီနေ့) |

- [ ] Nilar Htay ရဲ့ profile မှာ tab ၇ ခုကို ဖွင့်ကြည့်ပါ: Overview, Employment, Documents, History, Attendance, Leave, Salary (EMP-E04)။
- [ ] **ရာထူးတိုး**: EMP046 Hein Thant Zin ကို Edit လုပ်ပြီး Position ပြောင်းပါ။ History မှာ **"Promotion"** ပေါ်ပါမယ် (EMP-E18)။
  - Data: Software Engineer (G3) → **Senior Backend Engineer** (G4)
  - G4 ရဲ့ level က G3 ထက် မြင့်လို့ Promotion ဖြစ်တာပါ။ Level တူ ဒါမှမဟုတ် နိမ့်တဲ့ position ကို ပြောင်းရင် "Transfer" ဖြစ်ပါတယ်။
- [ ] **Employee Documents > Add** နဲ့ document ထည့်ပါ။ Type နဲ့ filter လုပ်ပြီး expiry ပြင်ပါ (EMP-E29)။
  - Data: Employee EMP002 Su Myat Noe၊ Type `Employment Contract`၊ Title `Contract 2026`၊ File `contract-2026.pdf`၊ Expiry မထည့်ပါ → နောက်မှ `2027-06-30` ပြောင်းပါ
  - Real system မှာ file နာမည်ပဲ သိမ်းပါတယ် (demo: not stored)။
- [ ] **Exit** (section 14 ပြီးမှ လုပ်ပါ): EMP056 Sai Htoo Aung ကို Edit လုပ်ပါ။ Settings > Users မှာ သူ့ account **Inactive** ဖြစ်သွားပါမယ် (EMP-E24)။
  - Data: Status `Resigned`၊ Exit date `2026-11-30`

> EMP056 ကို KPI နဲ့ self-service အတွက်လည်း သုံးရင် exit ကို **နောက်ဆုံးမှ** လုပ်ပါ။

**နားလည်ရမယ့်အချက်:**

- ဝန်ထမ်းအသစ်ဆိုတာနဲ့ annual leave မရသေးပါ (၃ လ မပြည့်သေးလို့ပါ, X-01)။
- ဝန်ထမ်း ထွက်သွားရင် account လည်း ပိတ်ပါတယ်။

## 4. Attendance (အလုပ်ဆင်းချိန်) · ~၃၀ မိနစ်

**ဘာအတွက်လဲ:** ဘယ်သူ ဘယ်အချိန် လာလဲ၊ နောက်ကျလား၊ overtime ဆင်းလား မှတ်ပါတယ်။ ဒီ data ကို payroll က သုံးပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 4](MODULE-FORM-LOGIC.md#4-attendance)  
**ဘယ်သူ:** Su Myat Noe (setup, EMP006 ကိုယ်စား request တင်ခြင်းနဲ့ approve)၊ Daniel (ကိုယ့်အတွက် check in)

> **ဥပမာ: ဘတ်စ်ကားကတ်**
>
> - Shift = ကားထွက်ချိန်ဇယား (08:00–16:00)
> - Check in / Check out = ကားတက်/ဆင်း ကတ်ပွတ်တာ။ **ကိုယ့်ကတ်ကို ကိုယ်ပဲ** ပွတ်ရပါတယ်၊ သူငယ်ချင်းအတွက် ပွတ်ပေးလို့ မရပါ
> - Late = ကားထွက်ချိန်ထက် နောက်ကျပြီး ရောက်တာ
> - Holiday = ကားမပြေးတဲ့ ရက်
> - Adjustment = ကတ်ပွတ်ဖို့ မေ့သွားလို့ ရုံးမှာ "ဒီနေ့ ၉ နာရီ ရောက်ပါတယ်" လို့ လျှောက်တာ။ တာဝန်ခံ ခွင့်ပြုမှ မှတ်တမ်း ပြောင်းပါတယ်
> - Overtime = အချိန်ပို ဆင်းတာ။ ခွင့်ပြုချက် ရမှ ငွေရပါတယ်။ ဘယ်လောက်ရမလဲက overtime policy (ခနှုန်းဇယား) အတိုင်းပါ

- [ ] **Attendance > Setup > Shifts > Add** နဲ့ shift ဖန်တီးပါ။ Row မှာ "08:00 – 16:00" ပေါ်ပါမယ် (ATT-01)။
  - Data: Code `TST-DAY`၊ Name `Test Day Shift`၊ `08:00`–`16:00`၊ Break `60`၊ Grace `10`၊ Monday–Friday၊ Active
- [ ] **Shift assignment** မှာ `TST-DAY` ကို ဝန်ထမ်း ၂ ယောက်ကို တစ်ခါတည်း assign လုပ်ပါ။ Work Schedules မှာ ပေါ်ပါမယ် (ATT-38)။
  - Data: EMP046 Hein Thant Zin နဲ့ EMP056 Sai Htoo Aung (Daniel နဲ့ EMP006 ကို မပြောင်းပါနဲ့)
- [ ] **Shift rotation: pattern ဖန်တီးပါ။** **Attendance > Setup > Rotation Patterns > Add pattern**။ "Cycle: 14 days" ပေါ်ပြီး 4-week preview မှာ WH-AM ၇ ရက်၊ WH-PM ၇ ရက် ပြပါမယ်။ **Create pattern** နှိပ်ပြီးရင် toast `Rotation pattern "Two-week day/evening" created successfully.`၊ row မှာ "14 days"၊ Active၊ "Not used" ပေါ်ပါမယ် (ATT-88)။
  - Data: Code `7A7B`၊ Name `Two-week day/evening`၊ Step 1 `WH-AM` Warehouse Morning `7` days၊ **Add step**၊ Step 2 `WH-PM` Warehouse Evening `7` days၊ Colour default၊ Active
  - Demo build (mock) မှာ `7A7B` နဲ့ `4ON2OFF` က sample data အဖြစ် ရှိပြီးသားမို့ ဖန်တီးစရာ မလိုပါ (ဖန်တီးရင် "This code is already used.")။
- [ ] **Shift rotation: ဝန်ထမ်း ၂ ယောက်ကို cycle start မတူအောင် assign လုပ်ပါ။** **Shift Assignment** မှာ ဝန်ထမ်းတစ်ယောက်ချင်း ရွေးပြီး **Assign: Rotation** → Rotation pattern `7A7B · Two-week day/evening (14 days)` → Starts on၊ Cycle starts ဖြည့် → **Assign to 1 employee**။ Toast "1 employee moves to rotation 7A7B · Two-week day/evening from …"၊ Since column မှာ "Moves to rotation 7A7B · Two-week day/evening on … (cycle from …)" ပေါ်ပါမယ် (ရက်စွဲက app ရဲ့ date format)။ Current shift က မပြောင်းသေးပါ (ATT-90)။
  - Data (ဝန်ထမ်း ၁): EMP012 Zaw Lin Oo၊ Starts on `2027-01-04`၊ Cycle starts **ဗလာ** (= `2027-01-04`)
  - Data (ဝန်ထမ်း ၂): EMP013 Nandar Hlaing၊ Starts on `2027-01-04`၊ Cycle starts `2026-12-28`
  - `2027-01-04` ကျော်ပြီးမှ စစ်ရင် နောက် Monday ကို Starts on ထားပြီး ဝန်ထမ်း ၂ ရဲ့ Cycle starts ကို အဲဒီရက် − 7 ရက် ထားပါ။
- [ ] **Work Schedules** မှာ `2027-01-04` ပတ်နဲ့ နောက်တစ်ပတ်ကို ကြည့်ပါ (ATT-91)။
  - `2027-01-04` (Mon) က ၂ ယောက်လုံး **Holiday "Independence Day"** (seed holiday၊ holiday က rotation ကို အနိုင်ရ)။
  - `2027-01-05`–`2027-01-10`: EMP012 က **Warehouse Morning** နေ့တိုင်း (WH-AM ရဲ့ working days မှာ မပါတဲ့ Sunday `2027-01-10` ပါ)၊ EMP013 က **Warehouse Evening** နေ့တိုင်း။
  - `2027-01-11`–`2027-01-17`: ပြောင်းပြန် (EMP012 Evening၊ EMP013 Morning)။
  - DB: `SELECT EmployeeId, ShiftId, RotationPatternId, RotationAnchorDate, EffectiveFrom, AppliedOn FROM att.EmployeeShiftAssignment WHERE RotationPatternId IS NOT NULL` မှာ row ၂ ခု (`ShiftId` NULL၊ anchor `2027-01-04` နဲ့ `2026-12-28`၊ `AppliedOn` NULL = scheduled)။
- [ ] **Rotation Patterns** ကို ပြန်ဖွင့်ပါ။ `7A7B` က **In use** (lock icon) ဖြစ်ပြီး Edit ဖွင့်ရင် step တွေ ပြင်မရ၊ "This pattern is in use, so its steps cannot change. Copy it …" စာနဲ့ **Copy** ခလုတ် ပေါ်ပါမယ်။ Menu ရဲ့ Delete က "Delete (in use)" နဲ့ ပိတ်ထားပါမယ် (ATT-94)။
- [ ] **Holiday Calendar > Add holiday** နဲ့ ထည့်ပါ။ Work Schedules မှာ အဲဒီရက်ကို Holiday အဖြစ် ပြပါမယ် (ATT-09)။
  - Data: Date `2027-03-20`၊ Name `Test Holiday`၊ Type Company
- [ ] **Location check (optional, Daniel check in မလုပ်ခင်):** Su Myat Noe: Daniel ရဲ့ branch (EMP005 profile > Employment မှာ ကြည့်ပါ) ကို **Organization > Branches** မှာ Edit လုပ်ပြီး "Attendance location" ကို ဖြည့်ပါ။ Branch detail မှာ "Monitor · 150 m" ပေါ်ပါမယ်။ ([modules/geofence.md](modules/geofence.md))
  - Data: Location check `Monitor`၊ Allowed radius `150`၊ Latitude `16.910000`၊ Longitude `96.080000` (စိတ်ကူးယဉ် တည်နေရာ)
- [ ] Daniel (`Reset@HRMS2026`): **Check In / Out** မှာ **Check In** နှိပ်ပါ။ Toast "checked in at HH:MM" ပေါ်ပါမယ် (ATT-11)။ နောက်မှ **Check Out** နှိပ်ပါ။
  - ကြားရက်ဆိုရင် status Present ဒါမှမဟုတ် Late ဖြစ်ပါမယ်။ စနေ/တနင်္ဂနွေဆိုရင် Present နဲ့ remark "Worked on a weekend" ဖြစ်ပါမယ်။
  - Location check ကို Monitor ထားရင် browser က location ခွင့် မေးပါမယ်။ ခွင့်ပြုသည်ဖြစ်စေ မပြုသည်ဖြစ်စေ punch ကို လက်ခံပါတယ်။
- [ ] Location check စမ်းခဲ့ရင်: Su Myat Noe: **Attendance > Location Log** မှာ Daniel ရဲ့ Check in / Check out row ၂ ခု ပေါ်ပါမယ်။ Result က Inside / Outside / No location / Low accuracy တစ်ခုခုဖြစ်ပြီး "Refused" မပါပါ (DB: `att.PunchLocation`)။ ပြီးရင် branch ရဲ့ Location check ကို **`Off`** ပြန်ထားပါ။
- [ ] Su Myat Noe: **Attendance Adjustments > Add** နဲ့ request တင်ပါ။ Pending ဖြစ်ပါမယ် (ATT-21)။
  - Data: Employee EMP006 Hnin Ei Phyu၊ Date = record ရှိတဲ့ ပြီးခဲ့တဲ့ ကြားရက် (ဥပမာ `2026-11-18`)၊ Requested check-in `09:05`၊ Reason `Fictional: forgot to punch`
- [ ] Su Myat Noe: အဲဒီ request ကို **Approve** လုပ်ပါ။ Record မှာ check-in 09:05၊ source Manual၊ remark "Adjusted (ADJ-NNNN)" ပေါ်ပါမယ် (ATT-25)။
- [ ] Su Myat Noe: **Attendance Adjustments > Bulk adjustment** နဲ့ record မရှိတဲ့ ရက်အတွက် ဝန်ထမ်း ၂ ယောက်ကို တစ်ခါတည်း တင်ပါ။ ရလဒ်မှာ "2 created" ပေါ်ပြီး Pending request ၂ ခု ဖြစ်ပါမယ်။ Punch ရှိပြီးသား (In/Out နှစ်ခုလုံး) ဝန်ထမ်းကို ထည့်ရင် "Already has a check-in and a check-out on this date." နဲ့ ကျော်ပါမယ်။
  - Data: EMP046 Hein Thant Zin နဲ့ EMP056 Sai Htoo Aung၊ Date = punch မလုပ်ခဲ့တဲ့ ပြီးခဲ့တဲ့ ကြားရက်၊ `08:00`–`16:00`၊ Reason `Fictional: device was down`
- [ ] Su Myat Noe: List မှာ အဲဒီ request ၂ ခုကို ရွေးပြီး **Approve selected** လုပ်ပါ။ Attendance record ၂ ခု အသစ် ဖွင့်ပြီး source Manual ဖြစ်ပါမယ်။ အဲဒီရက်ကို absent အဖြစ် မတွက်တော့ပါ။
- [ ] Su Myat Noe: **Overtime > Add** နဲ့ ထည့်ပါ။ 120 minutes, Pending ဖြစ်ပါမယ် (ATT-29)။ ပြီးရင် **Approve** လုပ်ပါ (ATT-33)။
  - Data: Employee EMP006၊ Date = ဒီလထဲက ပြီးခဲ့တဲ့ရက် (ဥပမာ `2026-11-19`)၊ `18:00`–`20:00`
  - ဒီ overtime ကို section 6 ရဲ့ November payroll မှာ "Overtime pay" (Default policy) အဖြစ် ပြန်တွေ့ရပါမယ်။
  - အချိန်က EMP006 ရဲ့ shift နဲ့ မထပ်ရပါ (ATT-74)။
- [ ] **Overview**: Scheduled = Present + Late + Half Day + Absent + On Leave ဖြစ်လား စစ်ပါ (ATT-35)။

**နားလည်ရမယ့်အချက်:**

- Real system မှာ check in ကို **ကိုယ့်အတွက်ပဲ** လုပ်လို့ရပါတယ်။
- **Rotation ပေါ်ရှိရင် cycle ကပဲ အလုပ်ရက်ကို ဆုံးဖြတ်ပါတယ်:** working step ဆို ဘယ်နေ့ဖြစ်ဖြစ် အလုပ်ရက်၊ Off step ဆို နားရက် (Weekend)။ Holiday က အမြဲ အနိုင်ရပါတယ်။ Pattern တစ်ခုတည်းကို cycle start မတူအောင် ချရင် အဖွဲ့တွေ phase မတူဘဲ လည်ပါတယ်။
- Rotation ပေါ်က ဝန်ထမ်းရဲ့ `Employee.ShiftId` က pattern ရဲ့ ပထမ working step ရဲ့ shift (representative shift) ပါ၊ ဒီနေ့ရဲ့ shift မဟုတ်ပါ။ Employee form ဒါမှမဟုတ် Excel import က shift ကို ပြောင်းရင် rotation **ဒီနေ့** ဆုံးပါတယ်။
- Branch ကို **Enforce** ထားရင် check in ကို mobile app ကနေ radius အတွင်းမှာပဲ လုပ်လို့ရပါတယ်။ Web မှာ Check in ခလုတ် မပေါ်ပါ။ Check out ကိုတော့ ဘယ်တော့မှ မငြင်းပါ။
- ကိုယ့် adjustment နဲ့ overtime ကို ကိုယ် approve လုပ်လို့ မရပါ (ATT-47)။
- Approve လုပ်ထားတဲ့ overtime ပဲ လစာထဲ ဝင်ပါတယ် (X-09)။ နှုန်း၊ ကြာချိန် ကန့်သတ်ချက်၊ cap စတာတွေကို overtime policy က ဆုံးဖြတ်ပါတယ်။

## 5. Leave (ခွင့်) · ~၃၀ မိနစ်

**ဘာအတွက်လဲ:** ဝန်ထမ်းက ခွင့်တောင်း၊ manager/HR က ဆုံးဖြတ်၊ balance က လျော့ပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 5](MODULE-FORM-LOGIC.md#5-leave)  
**ဘယ်သူ:** Su Myat Noe (EMP006 Hnin Ei Phyu ကိုယ်စား တင်ပြီး ခွင့်ပြုသူ)။ EMP006 မှာ account မရှိလို့ HR က ကိုယ်စား တင်ပါတယ်။ Seed မှာ EMP006 ရဲ့ balance ကို သိပြီးသားဖြစ်လို့ result ကို တိတိကျကျ စစ်လို့ရပါတယ်။

> **ဥပမာ: ဘဏ်စာရင်းက ငွေထုတ်တာ**
>
> - Leave balance = ဘဏ်စာရင်းထဲက လက်ကျန်ငွေ (ခွင့်ရက်)
> - Draft = ငွေထုတ်လွှာ ဖြည့်ထားပြီး ကောင်တာ မပို့ရသေးတာ
> - Submit = ကောင်တာကို ပေးလိုက်တာ။ ငွေကို "ဆိုင်းထား" (Pending) လိုက်လို့ သုံးနိုင်တဲ့ လက်ကျန် (Available) **ဒီအချိန်မှာ** လျော့ပါတယ်
> - Approve = ဘဏ်ဝန်ထမ်းက စစ်ပြီး ငွေထုတ်ပေးတာ။ ဆိုင်းထားတဲ့ငွေက "ထုတ်ပြီး" (Taken) ဖြစ်သွားပါတယ်
> - Reject = ငြင်းလိုက်ရင် ငွေ စာရင်းထဲ ပြန်ကျန်ပါတယ်
> - Holiday = ဘဏ်ပိတ်ရက်မှာ ငွေမဖြတ်သလို ခွင့်ရက်ထဲ မထည့်တွက်ပါ
> - ကိုယ့်ခွင့် ကိုယ် approve မရ = ကိုယ့်ငွေထုတ်လွှာကို ကိုယ်တိုင် ထုတ်ပေးခွင့် မရှိတာ

- [ ] **Leave > Applications > New** မှာ ဖြည့်ပါ။ Number of days က **5** ဖြစ်ပြီး ပြင်လို့ မရပါ (LV-E07)။
  - Data: Employee EMP006 Hnin Ei Phyu၊ Leave type Annual Leave၊ From `2027-03-01`၊ To `2027-03-05`၊ Reason `Family trip in March`
- [ ] Save လုပ်ပါ။ **Draft** ဖြစ်ပြီး `LV-2026-0030` ရပါမယ် (seed ပြီးပြီးချင်း ပထမဆုံး ခွင့်ဆိုရင်)။ ပြီးရင် **Submit** လုပ်ပါ။
- [ ] **Leave Approvals** မှာ အဲဒီ application ကို **Approve** လုပ်ပါ။ Status Approved ဖြစ်ပါမယ် (LV-E19)။
  - Data: Remark `OK`
- [ ] **Leave Balances** မှာ `hnin ei` ကို ရှာပါ။ 2026 ရဲ့ Annual taken က မပြောင်းပါ။ Year filter ကို **2027** ပြောင်းရင် Annual taken **5** ဖြစ်ပါမယ် (LV-E29)။
- [ ] EMP006 ရဲ့ profile > Leave tab > Balance year 2027 မှာ အဲဒီ နံပါတ်တွေပဲ ပေါ်လား ကြည့်ပါ (LV-E24, LV-E30, X-02)။
- [ ] **Leave Calendar** ကို March 2027 ကို သွားပြီး approved leave ပေါ်လား ကြည့်ပါ (LV-E25)။
- [ ] **Holiday စစ်ရန်**: Attendance > Holiday Calendar မှာ holiday ထည့်ပါ။ ပြီးရင် ခွင့်အသစ် စတင်ပါ (save မလုပ်ခင်)။ 5 ရက် မဟုတ်ဘဲ **4 ရက်** ပြပါမယ် (X-18)။ Cancel လုပ်ပြီး holiday ကို ပြန်ဖျက်ပါ။
  - Data: Holiday `2027-03-03` (ဗုဒ္ဓဟူးနေ့)၊ Name `Test Holiday`၊ Type Company။ ခွင့်: EMP006၊ Annual Leave၊ `2027-03-01`–`2027-03-05`

Daniel ကိုယ်တိုင် ခွင့်တင်ကြည့်ချင်ရင် Daniel နဲ့ ဝင်ပြီး Annual Leave `2027-04-05`–`2027-04-06` ကို တင်ပါ။ ပြီးရင် Su Myat Noe နဲ့ approve လုပ်ပါ။

**နားလည်ရမယ့်အချက်:**

- Half day ဆိုရင် 0.5 ရက်ပါ (LV-E08)။
- ကိုယ့်ခွင့်ကို ကိုယ် approve လုပ်လို့ မရပါ။
- Reject လုပ်ရင် ရက်တွေ balance ထဲ ပြန်ဝင်ပါတယ် (LV-E21)။

## 6. Payroll (လစာ) · ~၄၅ မိနစ်

**ဘာအတွက်လဲ:** လစဉ် လစာ တွက်ပါတယ်။ **Gross = Basic + earnings + overtime၊ Net = Gross − deductions (tax၊ unpaid leave စသည်)** ပါ။  
**Form logic:** [MODULE-FORM-LOGIC.md § 6](MODULE-FORM-LOGIC.md#6-payroll)  
**ဘယ်သူ:** May Thu Kyaw (တွက်သူ)၊ Su Myat Noe (ခွင့်ပြုသူ)၊ Daniel (payslip ကြည့်သူ)

> **ဥပမာ: စားသောက်ဆိုင်ရဲ့ ငွေတောင်းခံလွှာ (bill)**
>
> - Component = menu ထဲက ဟင်းပွဲ တစ်ခုချင်း (basic, allowance, tax…)
> - Structure = set menu (ဒီ ရာထူးအတွက် ဒီဟင်းပွဲတွေ ပါတယ်)
> - Salary assignment = ဝန်ထမ်းတစ်ယောက်ချင်းစီ မှာထားတဲ့ set
> - Process = ငွေကိုင်က bill တွက်တာ။ Overtime ကို ပေါင်းပြီး unpaid leave ကို နုတ်ပါတယ်
> - Approve = မန်နေဂျာက bill ကို ပြန်စစ်ပြီး လက်မှတ်ထိုးတာ။ **တွက်တဲ့သူနဲ့ စစ်တဲ့သူ မတူရပါ**
> - Return to draft = bill မှားလို့ ဖျက်ပြီး ပြန်တွက်တာ
> - Mark as paid = ငွေချေပြီးကြောင်း တံဆိပ်တုံးထုတာ
> - My Payslips = ဖောက်သည်က ကိုယ့် bill ကိုပဲ မြင်ရတာ

> **အရင်လုပ်ပါ:** Leave နဲ့ overtime ကို process မလုပ်ခင် approve လုပ်ထားပါ (X-07, X-09)။ Fines ကို စမ်းမယ်ဆိုရင် section 15 ကိုလည်း Process မတိုင်ခင် လုပ်ပါ။

- [ ] May Thu Kyaw: **Payroll > Salary components > Add**။ List မှာ basis "Fixed 25000" ပေါ်ပါမယ် (PAY-01)။
  - Data: Code `TST-ALW`၊ Name `Test Allowance`၊ Type Earning၊ Fixed `25000`၊ Active
- [ ] **Salary structures > Add** နဲ့ structure ဖန်တီးပါ (PAY-05)။
  - Data: Code `TST-STF`၊ Name `Test Staff Structure`၊ Components `HOUSING` နဲ့ `TAX`
- [ ] **Employee salaries > Add** နဲ့ grade band အတွင်းက salary ပေးပါ (PAY-08)။
  - Data: Employee EMP056 Sai Htoo Aung (G2, band 600,000–1,000,000)၊ Structure `STAFF`၊ Basic `800000`၊ Effective `2026-12-01`
  - Effective date က December ဖြစ်လို့ November လစာကို မထိခိုက်ပါ။
- [ ] May Thu Kyaw: **Overtime Policies** မှာ `Default` (Everyone, ×1.5) ကို ဖွင့်ကြည့်ပါ (PAY-44)။ ပြီးရင် **Add policy** နဲ့ အောက်ပါအတိုင်း ဖြည့်ပြီး "What it pays" မှာ **4,250** (2 h 30 min) ပေါ်လား ကြည့်ပါ။ **Create policy** နှိပ်ပါ (PAY-45)။
  - Data: Company `APEX Logistics`၊ Paid as `Amount per hour`၊ Rate `1700`၊ First day `2027-01-01`
  - First day က 2027 ဖြစ်လို့ status **Upcoming** ဖြစ်ပြီး November လစာကို မထိပါ။ မလိုတော့ရင် row ကို ဖွင့်ပြီး **Delete** လုပ်ပါ။
- [ ] **Payroll Processing** မှာ ယခုလ **November 2026** (Draft, seed မှာ ပါပြီးသား) ကို ဖွင့်ပါ (PAY-13)။
- [ ] May Thu Kyaw: **Process** နှိပ်ပါ။ **Pending Approval** ဖြစ်ပြီး employee count နဲ့ payslip တွေ ထွက်ပါမယ် (PAY-16)။
- [ ] May Thu Kyaw: **Return to draft** ကို စမ်းပါ။ Payslip တွေ ပျက်ပြီး totals 0 ဖြစ်ပါမယ် (PAY-21)။ ပြီးရင် **Process** ပြန်လုပ်ပါ။
  - Data: Reason `Fictional: recheck overtime` (optional)
  - Return to draft လုပ်ဖို့ `payroll:Approve` permission လိုပါတယ်။ Payroll Officer role မှာ ပါပါတယ်။
- [ ] Su Myat Noe: **Approve** လုပ်ပါ။ ပြီးရင် **Mark as paid** လုပ်ပါ။ Approved ကနေ Paid ဖြစ်ပါမယ် (PAY-19)။
- [ ] **Payslips** မှာ EMP006 Hnin Ei Phyu ရဲ့ November payslip ကို ဖွင့်ပါ။ Basic, earnings, deductions, gross, net ပါပြီး section 4 က approve လုပ်ထားတဲ့ **"Overtime pay" 2 hours** ပါရပါမယ် (PAY-25, X-09)။ အောက်က **Overtime details** မှာ policy `Default`၊ approved/paid အချိန်နဲ့ နှုန်း ပေါ်ပါမယ်။
- [ ] Daniel (`Reset@HRMS2026`): **My Payslips** မှာ ကိုယ့် payslip တွေကိုပဲ မြင်ရပါမယ်။ Approved နဲ့ Paid လတွေပဲ ပေါ်ပါမယ် (PAY-34)။

**နားလည်ရမယ့်အချက်:**

- **တွက်သူနဲ့ ခွင့်ပြုသူ တစ်ယောက်တည်း မဖြစ်ရပါ** (separation of duties)။ ငွေကိစ္စမှာ လူ ၂ ယောက် စစ်ရတာပါ။
- Unpaid leave ကို ဖြတ်ပြီး approve လုပ်ထားတဲ့ overtime ကို overtime policy အတိုင်း ပေါင်းပါတယ်။
- Payslip သုံးပြီးသား overtime policy ကို ပြင်/ဖျက် မရပါ။ Revise ဒါမှမဟုတ် End လုပ်ရပါတယ်။ Policy အားလုံးက နမူနာစည်းမျဉ်းပါ။

## 7. Recruitment (လူခေါ်ခြင်း) · ~၃၀ မိနစ်

**ဘာအတွက်လဲ:** နေရာလွတ်ကနေ လူရွေးတဲ့အထိပါ။  
**Form logic:** [MODULE-FORM-LOGIC.md § 7](MODULE-FORM-LOGIC.md#7-recruitment)  
**ဘယ်သူ:** Sophia Bennett

> **ဥပမာ: ငါးဖမ်းပိုက်နဲ့ ဆန်ခါ**
>
> - Job opening = ပိုက်ချမယ့်နေရာ။ Draft = ပိုက်ပြင်ဆင်နေတုန်း၊ Open = ရေထဲ ချလိုက်ပြီ
> - Candidate = ငါးတစ်ကောင် (လူတစ်ယောက်)၊ Application = အဲဒီငါး ဒီပိုက်ထဲ ဝင်လာတာ
> - Applied → Screening → Interview → Selected = ဆန်ခါ အထပ်ထပ်နဲ့ ချပြီး အပေါက်တဖြည်းဖြည်း ကျဉ်းလာတာ
> - Filled = ပိုက်ပြည့်လို့ ဆွဲတင်လိုက်တာ (vacancy ပြည့်)
> - Selected ဖြစ်ပေမယ့် employee အလိုအလျောက် မဖြစ်ပါ = ငါးဖမ်းမိပြီ ဒါပေမဲ့ ဈေးရောင်းဖို့ (ဝန်ထမ်းစာရင်း သွင်းဖို့) သီးသန့် လုပ်ရပါသေးတယ်

- [ ] **Recruitment > Job Openings > Add** နဲ့ Draft ဖန်တီးပါ။ Code `JOB-2026-nnn` ရပါမယ် (REC-01)။ ပြီးရင် **Open** လုပ်ပါ (REC-05)။

  | Field | Data |
  | --- | --- |
  | Title | `Test Analyst` |
  | Department | Human Resources |
  | Hiring manager | Su Myat Noe (EMP002) |
  | Vacancies | `1` |
  | Posted / Closing | `2026-11-21` (ဒီနေ့) / `2027-03-31` |
  | Employment type | Full-time |

- [ ] **Candidates > Add** နဲ့ ထည့်ပါ။ Email ကို `mya.test@candidate.example` (lowercase, space မပါ) အဖြစ် သိမ်းပါမယ် (REC-10)။
  - Data: Name `Mya Test`၊ Email `  Mya.Test@Candidate.Example ` (ရှေ့နောက် space တွေပါ အတိုင်း ရိုက်ပါ)
- [ ] **Pipeline** မှာ `Test Analyst` ကို ရွေးပြီး `Mya Test` အတွက် **Application** ထည့်ပါ။ Stage **Applied**၊ applied date ဒီနေ့ ဖြစ်ပါမယ် (REC-13)။
- [ ] Application ကို **Screening** ကို ရွှေ့ပါ။ ပြီးရင် **Interviews > Schedule** နဲ့ interview ထည့်ပါ။ Stage က **Interview** ကို အလိုအလျောက် ရောက်ပါမယ် (REC-26)။
  - Data: Date **ဒီနေ့**၊ Time `10:00`၊ Duration `30`၊ Interviewer Thura Aung
  - Server က **ရက်စွဲကိုပဲ** စစ်ပါတယ်:
    - မနေ့ကရက်ကို schedule လုပ်လို့ မရပါ (REC-24)။
    - မနက်ဖြန်ရက်ကို Completed လုပ်လို့ မရပါ (REC-31)။
    - ဒီနေ့ဆိုရင် အချိန်ကုန်ပြီးသား time ဖြစ်လည်း ရပြီး ချက်ချင်း Completed လုပ်လို့ရပါတယ်။
- [ ] Interview ကို Edit လုပ်ပြီး **Completed** လုပ်ပါ။ ပြီးရင် Pipeline မှာ **Selected** ကို ရွှေ့ပါ (REC-19)။
  - Data: Status Completed၊ Score `5`၊ Recommendation `Strong hire`၊ Feedback `Fictional: strong analytical skills`
- [ ] Job Openings မှာ `Test Analyst` က **Filled** ဖြစ်သွားပါမယ် (REC-21)။

**နားလည်ရမယ့်အချက်:**

- Selected ဖြစ်သွားပေမယ့် **ဝန်ထမ်းကို အလိုအလျောက် မဖန်တီးပါ**။ HR က Employees မှာ ကိုယ်တိုင် ထည့်ရပါတယ် (X-08)။
- Reject လုပ်ရင် schedule လုပ်ထားတဲ့ interview တွေ cancel ဖြစ်ပါတယ် (REC-23)။

## 8. Do-not-rehire (ပြန်မခန့်ရ စာရင်း) · ~၁၅ မိနစ်

**ဘာအတွက်လဲ:** ပြဿနာနဲ့ ထွက်သွားတဲ့သူကို ပြန်မခန့်မိအောင် သတိပေးပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 8](MODULE-FORM-LOGIC.md#8-do-not-rehire)  
**ဘယ်သူ:** Su Myat Noe, Sophia Bennett

> **ဥပမာ: ဟိုတယ် reception ရဲ့ သတိပေးစာရင်း**
>
> - Add to list = ပြဿနာရှာခဲ့တဲ့ ဧည့်သည်ကို reception စာရင်းထဲ မှတ်ထားတာ
> - Badge = အဲဒီလူ ပြန်လာရင် ကွန်ပျူတာက "မန်နေဂျာကို အရင်မေးပါ" လို့ သတိပေးတာ (ပိတ်ပင်တာ မဟုတ်ပါ)
> - HR approval = မန်နေဂျာက အကြောင်းပြချက်နဲ့ "ဒီတစ်ခါ လက်ခံမယ်" လို့ ဆုံးဖြတ်တာ
> - Lift = စာရင်းကနေ ဖြုတ်တာ။ ဒါပေမဲ့ "ဖြုတ်ခဲ့ဖူးတယ်" ဆိုတဲ့ မှတ်တမ်း ကျန်ပါတယ်
> - Reason ကို နေရာတိုင်းမှာ မပြ = reception ဝန်ထမ်း အကုန် အကြောင်းရင်း မသိရပါ၊ မန်နေဂျာပဲ သိပါတယ်

- [ ] Su Myat Noe: EMP044 Tun Tun Naing (Terminated, exit 2026-06-15) ရဲ့ profile မှာ **Add to do-not-rehire list** ကို နှိပ်ပါ။ Entry က in force ဖြစ်ပြီး "Listed by" မှာ Su Myat Noe ပေါ်ပါမယ် (BLK-01)။
  - Data: Reason `Fictional test reason`
  - Seed မှာ in force entry ရှိပြီးသား ဆိုရင် Add button မပေါ်ပါ။ အဲဒါဆိုရင် Do-not-rehire list မှာ အရင် lift လုပ်ပါ။
- [ ] EMP044 ရဲ့ profile ကနေ work email ကို copy ယူပါ။
- [ ] Sophia: **Candidates > Add** နဲ့ candidate ဖန်တီးပါ။ ပြီးရင် seed ထဲက **Open** ဖြစ်နေတဲ့ opening တစ်ခုမှာ application ထည့်ပါ (`Test Analyst` က Filled ဖြစ်နေလို့ မသုံးပါနဲ့)။ Candidate list, application နဲ့ pipeline card မှာ **"Matches do-not-rehire list — contact HR"** badge ပေါ်ပါမယ် (BLK-12)။
  - Data: Name `Rehire Test`၊ Email = copy ယူထားတဲ့ email ကို **စာလုံးကြီးနဲ့ ရိုက်ပြီး နောက်ဆုံးမှာ space တစ်ခု ထည့်ပါ** (ဥပမာ `name@apexhorizon.example` ဆိုရင် `NAME@APEXHORIZON.EXAMPLE `)။ စနစ်က email ကို lowercase လုပ်ပြီး နှိုင်းယှဉ်လို့ ကိုက်ညီပါတယ်။
- [ ] Application ကို Screening ကို ရွှေ့ပါ။ Interview ကို ဒီနေ့ရက်နဲ့ schedule လုပ်ပြီး Completed လုပ်ပါ။ ပြီးရင် Selected ကို ရွှေ့ပါ။ Sophia အတွက် ငြင်းပါမယ်: "An HR Administrator must approve the hire with a reason." (BLK-15)
  - Data: Score `4`၊ Recommendation `Hire`
- [ ] Su Myat Noe: Pipeline မှာ အဲဒီ card ကို Selected ကို ရွှေ့ပါ။ "Approve hire of a do-not-rehire match?" ပေါ်ပါမယ်။ Reason ရိုက်ပြီး confirm လုပ်ပါ (BLK-16)။
  - Data: Reason `Fictional approval reason`
- [ ] **Do-not-rehire list** မှာ EMP044 ရဲ့ entry ကို **Lift** လုပ်ပါ။ Entry က history အဖြစ် ကျန်နေပြီး candidate ရဲ့ badge ပျောက်သွားပါမယ် (BLK-05, BLK-13)။
  - Data: Reason for lifting `Fictional lift reason`

**နားလည်ရမယ့်အချက်:** Reason ကို entry details နဲ့ profile section မှာပဲ ပြပါတယ်။ တခြားနေရာတွေမှာ မပြပါ (BLK-08)။ ဒါက privacy အတွက်ပါ။

## 9. KPI / Performance (စွမ်းဆောင်ရည်) · ~၄၀ မိနစ်

**ဘာအတွက်လဲ:** သုံးလပတ်/နှစ်ဝက် တစ်ခါ ပန်းတိုင် သတ်မှတ်ပြီး အမှတ်ပေးပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 9](MODULE-FORM-LOGIC.md#9-kpi--performance)  
**ဘယ်သူ:** Su Myat Noe (setup နဲ့ scorecard ပိုင်ရှင်)၊ Ye Yint Naing (plan ချပြီး HR final လုပ်သူ)၊ Thura Aung (Su Myat Noe ရဲ့ manager, review လုပ်သူ)

> **ဥပမာ: ကျောင်း report card**
>
> - Category = ဘာသာရပ် အုပ်စု (သင်္ချာ၊ ဘာသာစကား)
> - Template = မေးခွန်းပုံစံ (ဥပမာ "ရောင်းအား 100 သိန်း")
> - Evaluation period = စာမေးပွဲကာလ (2027 Q1)
> - Assign + weight 100% = ဘာသာတစ်ခုစီ ရမှတ် ဘယ်နှရာခိုင်နှုန်း ဆိုတာ သတ်မှတ်တာ
> - Finalize plan = စာမေးပွဲ မေးခွန်း ထုတ်ပြီးရင် ပြောင်းလို့ မရတော့တာ
> - Submit + evidence = ကျောင်းသားက အဖြေလွှာနဲ့ project ပေးတာ
> - Manager review = ဆရာက အမှတ်စစ်တာ။ ကိုယ့်အဖြေလွှာကို ကိုယ် မစစ်ရပါ
> - HR final = ကျောင်းအုပ်က နောက်ဆုံး လက်မှတ်ထိုးတာ
> - Template ပြင်ရင် scorecard မပြောင်း = နောက်နှစ် မေးခွန်း ပြောင်းလည်း ဒီနှစ် ဖြေပြီးသား အဖြေလွှာ မပြောင်းပါ

> **ဘာကြောင့် Ye Yint Naing က plan ချလဲ:** ကိုယ့် scorecard ကို ကိုယ် plan မချရပါ။ Su Myat Noe က scorecard ပိုင်ရှင် ဖြစ်လို့ တခြား HR (Ye Yint Naing) က plan ချပါတယ် (KPI-35)။

- [ ] Su Myat Noe: **KPI Setup > Categories > Add**။ Active အဖြစ် ဖန်တီးပါမယ် (KPI-01)။
  - Data: Code `TSTQ`၊ Name `Test Quality`
- [ ] **Templates > Add** နဲ့ template ၃ ခု ဖန်တီးပါ (KPI-04)။

  Category အားလုံး `Test Quality` ပါ။

  | Code | Measurement | Direction | Scoring method | Target / Weight / Cap |
  | --- | --- | --- | --- | --- |
  | `TST-SALES` | Number | Higher Is Better | Capped Percentage | Target `100`၊ Weight `40`၊ Cap `120` |
  | `TST-DEFECT` | Number | Lower Is Better | Capped Percentage | Target `5`၊ Weight `30`၊ Cap `100` |
  | `TST-RATE` | Rating | Higher Is Better | Rating Based | Target `5`၊ Weight `30`၊ Maximum rating `5` |

  - Cap ထည့်ရင် Scoring method က **Capped Percentage** ဖြစ်ရပါမယ်။ Direct Percentage က cap ကို ငြင်းပါတယ်။
  - Lower Is Better ဆိုရင် cap မဖြစ်မနေ လိုပါတယ်။
  - Template တိုင်း weight လိုပါတယ်။

- [ ] **Evaluation Periods > Add** နဲ့ ဖန်တီးပြီး **Activate** လုပ်ပါ။ Draft ကနေ Active ဖြစ်ပါမယ် (KPI-09)။
  - Data: Company `AHT`၊ Name `2027 Q1`၊ Quarterly၊ `2027-01-01`–`2027-03-31`၊ **Requires HR final review: On**
- [ ] Ye Yint Naing: **Assignments > Assign KPIs** နဲ့ Su Myat Noe ကို KPI ပေးပါ (KPI-13)။ Assign အဆင့်မှာ weight စုစုပေါင်း 100% **မကျော်ရုံ** ပါပဲ။ Finalize မှာတော့ 100% **အတိအကျ** ဖြစ်ရပါမယ်။
  - Data: Employee EMP002 Su Myat Noe၊ Period `2027 Q1`၊ `ATTENDANCE-RATE` weight `50`၊ `TRAINING-DONE` weight `50`
- [ ] Ye Yint Naing: **Finalize plan** လုပ်ပါ။ Confirmation မှာ reviewer **Thura Aung** ပေါ်ပြီး plan ကို ပြင်လို့ မရတော့ပါ (KPI-19)။
- [ ] Su Myat Noe: **Performance > My KPIs** မှာ `2027 Q1` ကို ဖွင့်ပြီး actual တွေ ဖြည့်ပါ။ Draft save လုပ်ပြီး evidence တင်ပါ။ ပြီးရင် **Submit** လုပ်ပါ (KPI-21, KPI-25, KPI-23)။
  - Data: `ATTENDANCE-RATE` actual `96`၊ comment `Fictional comment`၊ `TRAINING-DONE` `Yes`
  - Evidence: `fictional-evidence.pdf` (စိတ်ကူးယဉ် PDF တစ်ခု, 10 MB အောက်)
- [ ] Thura Aung: **Reviews** မှာ Su Myat Noe ရဲ့ scorecard ကို ဖွင့်ပြီး **Start review** လုပ်ပါ။ Rating ပေးပြီး **Approve** လုပ်ပါ။ Status **Approved** ဖြစ်ပြီး "It now waits for the HR final review." ပေါ်ပါမယ် (KPI-28, KPI-35)။
  - Data: Item rating `4`၊ Overall rating `4`၊ Feedback `Fictional feedback`၊ Approve comment `Fictional approval note`
- [ ] Ye Yint Naing: HR review queue မှာ **Finalize** လုပ်ပါ။ Status **Finalized** ဖြစ်ပါမယ် (KPI-35)။
  - Data: Comment `Fictional HR comment`
- [ ] Su Myat Noe: **Performance** dashboard (My performance, My team, HR overview tabs) နဲ့ **Reports** ကို ကြည့်ပါ (KPI-38, KPI-41)။

**နားလည်ရမယ့်အချက်:**

- Overall score က weighted average ပါ (ဥပမာ 89.00 = "Exceeds Expectations")။
- ကိုယ့် scorecard ကို ကိုယ် review လုပ်လို့ မရပါ။
- Template ပြင်လိုက်ရင်လည်း assign လုပ်ပြီးသား scorecard ကို မပြောင်းပါ (KPI-20)။

## 10. Grievance (တိုင်ကြားချက်) · ~၄၀ မိနစ်

**ဘာအတွက်လဲ:** ဝန်ထမ်းက ပြဿနာကို လုံခြုံစွာ တိုင်ကြားနိုင်ပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 10](MODULE-FORM-LOGIC.md#10-grievance)  
**ဘယ်သူ:** Daniel (တိုင်ကြားသူ)၊ Su Myat Noe (case manager / reviewer)၊ Ye Yint Naing (investigator)

> **ဥပမာ: ဆေးရုံ**
>
> - Submit = လူနာ (ဝန်ထမ်း) ဆေးရုံ ရောက်လာတာ။ Case number = လူနာ မှတ်ပုံတင်နံပါတ်
> - Acknowledge = reception (HR) က လက်ခံပြီး ဘယ်လောက် အရေးကြီးလဲ (priority) သတ်မှတ်တာ
> - Assign investigator = ကုသမယ့် ဆရာဝန်ကို တာဝန်ပေးတာ
> - Internal note = ဆရာဝန်တွေ အချင်းချင်း ရေးတဲ့ မှတ်စု။ လူနာ မမြင်ရပါ
> - Request information = ဆရာဝန်က လူနာကို "ဘယ်နေရာ နာလဲ" လို့ မေးတာ
> - Propose resolution = ဆရာဝန်က ကုသနည်း အကြံပြုတာ
> - Approve = ဆေးရုံအုပ်က အတည်ပြုတာ (ဆရာဝန် ကိုယ်တိုင် အတည်မပြုရပါ)
> - Close = ဆေးရုံဆင်းတာ၊ Reopen = ရောဂါ ပြန်ဖြစ်လို့ ပြန်တက်တာ
> - Anonymous = နာမည်မပါတဲ့ အကြံပြုစာပုံး။ ဒါပေမဲ့ လစာ ကိစ္စလို နာမည်မပါရင် စစ်လို့ မရတဲ့ အကြောင်းအရာတွေမှာ နာမည် လိုပါတယ်

- [ ] Daniel (`Reset@HRMS2026`): **My Grievances > New grievance** မှာ ဖြည့်ပြီး PDF တွဲပါ။ **Save draft** နှိပ်ရင် "Draft saved. Nothing has been sent to HR yet." ပေါ်ပါမယ် (GRV-E2E-02, GRV-E2E-03)။

  | Field | Data |
  | --- | --- |
  | Category | Working Conditions |
  | Report anonymously | Off |
  | Subject | `Lift out of order` |
  | Description | `Fictional: the lift in block B has been out of order for a week.` (စာလုံး ၂၀ ကျော်ရပါမယ်) |
  | Location | `Fictional block B` |
  | File | `fictional-lift-notice.pdf` (စိတ်ကူးယဉ် PDF, 10 MB အောက်) |

- [ ] Declaration ကို tick လုပ်ပြီး **Submit** လုပ်ပါ။ Confirm လုပ်ရင် case number `GRV-…` ရပါမယ် (GRV-E2E-05)။ **Case number ကို မှတ်ထားပါ။**
- [ ] Su Myat Noe: **Case Management** မှာ case number ကို ရှာပြီး ဖွင့်ပါ။ Submitter က "Daniel Carter (EMP005)" ဖြစ်ပါမယ်။ **Acknowledge** လုပ်ပါ (GRV-E2E-10)။
  - Data: Priority `High`၊ Target date = ဒီနေ့ + 14 ရက် (`2026-12-05`)
- [ ] **Assign investigator** မှာ Lead investigator ပေးပါ။ "Investigator assigned." ပေါ်ပြီး status Assigned ဖြစ်ပါမယ် (GRV-E2E-12)။
  - Data: Ye Yint Naing (EMP009)၊ Role Lead
- [ ] Ye Yint Naing: **Investigations** မှာ case ကို ဖွင့်ပြီး **Start investigation** လုပ်ပါ (Under Investigation)။ Internal note ထည့်ပြီး Daniel ကို မေးခွန်း မေးပါ (GRV-E2E-13)။
  - Data: Note `Fictional note: facilities confirmed the lift is broken.`
  - Data: Question `Fictional question: which floors are affected?`
- [ ] Daniel: **My Grievances** မှာ case ကို ဖွင့်ပါ။ "HR has asked you for more information." နဲ့ မေးခွန်းကို မြင်ရပါမယ်။ **Internal note ကို မမြင်ရပါ**။ ဖြေပါ (GRV-E2E-14)။
  - Data: Answer `Fictional answer: floors 3 and 4.`
- [ ] Ye Yint Naing: **Propose resolution** လုပ်ပါ။ Status Resolution Proposed ဖြစ်ပါမယ်။ Approve button သူ့မှာ မရှိပါ (GRV-E2E-15)။
  - Data: Summary `Fictional resolution: the lift is repaired and inspected.`
- [ ] Su Myat Noe: **Reviews** မှာ case ကို ဖွင့်ပြီး **Approve resolution** လုပ်ပါ ("Share the resolution summary with the employee" ကို On ထားပါ)။ Status **Resolved** ဖြစ်ပါမယ် (GRV-E2E-17)။
- [ ] Su Myat Noe: **Case Management** မှာ **Close** လုပ်ပါ ("Closing is final")။ History မှာ အဆင့်တိုင်း ပေါ်ပါမယ် (GRV-E2E-18)။
- [ ] Daniel: Status Closed နဲ့ Resolution card ကို ဖတ်ပါ။ Timeline မှာ investigator နာမည် မပေါ်ပါ (GRV-E2E-19)။
- [ ] Su Myat Noe: **Reopen** လုပ်ပါ။ Status Reopened ဖြစ်ပြီး Daniel ရဲ့ timeline မှာ reason ပေါ်ပါမယ် (GRV-E2E-22)။
  - Data: Reason `Fictional reason: the lift failed again.`
- [ ] Daniel: **Anonymous** case တစ်ခု submit လုပ်ပါ။ "HR will receive it without your name." ပေါ်ပါမယ်။ Su Myat Noe ဘက်မှာ submitter နာမည် မပေါ်ရပါ (GRV-E2E-30)။
  - Data: Category `Discrimination`၊ Report anonymously **On**၊ Subject `Fictional comments about accents`၊ Description `Fictional: repeated jokes about accents in team meetings.`

**နားလည်ရမယ့်အချက်:**

- Anonymous ရွေးရင် HR က နာမည်၊ department နဲ့ position ကို မမြင်ရပါ။ ဒါပေမဲ့ လစာ ကိစ္စလို category တချို့က နာမည်နဲ့ပဲ တိုင်လို့ရပါတယ် (GRV-E2E-06)။
- Investigator က propose လုပ်တယ်၊ reviewer က approve လုပ်တယ်။ **လူ ၂ ယောက်** ပါရပါတယ်။

## 11. Settings (user, role, permission) · ~၂၅ မိနစ်

**ဘာအတွက်လဲ:** ဘယ်သူ ဘာလုပ်ခွင့်ရှိလဲ ထိန်းပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 11](MODULE-FORM-LOGIC.md#11-settings)  
**ဘယ်သူ:** Su Myat Noe

> **ဥပမာ: ဟိုတယ်ရဲ့ key card စနစ်**
>
> - User = ဧည့်သည်တစ်ယောက်ချင်းစီရဲ့ key card
> - Role = card အမျိုးအစား (ရိုးရိုး၊ VIP၊ ဝန်ထမ်း)
> - Permission (`payroll:View`) = ဒီ card နဲ့ ဖွင့်နိုင်တဲ့ တံခါး တစ်ခုချင်း
> - Sidebar မှာ မပေါ် = ဖွင့်ခွင့်မရှိတဲ့ တံခါးကို ဓာတ်လှေကားထဲမှာ ခလုတ် မပြတာ
> - `/forbidden` နဲ့ server 403 = ခလုတ် မပြရုံတင် မကဘဲ တံခါးရှေ့ ရောက်သွားရင်တောင် **သော့ကိုယ်တိုင်က** မဖွင့်ပေးတာ
> - Permission ပြောင်းရင် ချက်ချင်း သက်ရောက် = reception က card ကို အဝေးကနေ update လုပ်လိုက်တာနဲ့ နောက်တံခါးမှာ အသစ်အတိုင်း အလုပ်လုပ်တာ
> - General settings = ဟိုတယ်တစ်ခုလုံးရဲ့ စံ (ရက်စွဲပုံစံ၊ ငွေကြေး)

- [ ] **Settings > Roles > Add** နဲ့ role ဖန်တီးပါ။ Non-system role, Active ဖြစ်ပါမယ်။ နာမည်တူ role ထပ်ဖန်တီးရင် Name field မှာ ငြင်းပါမယ် (SET-16)။
  - Data: Name `Test Payroll Viewer`၊ Description `Fictional: payroll read only`
- [ ] **Settings > Permissions** မှာ `Test Payroll Viewer` ကို ရွေးပြီး **Payroll > View** တစ်ခုပဲ tick လုပ်ပြီး save လုပ်ပါ။
- [ ] **Settings > Users > Add** နဲ့ user ဖန်တီးပါ။ နာမည်နဲ့ email ကို ဝန်ထမ်း record ကနေ ယူပါတယ် (SET-06)။
  - Data: Employee EMP046 Hein Thant Zin (account မရှိသေး)၊ Role `Test Payroll Viewer`၊ Status Active၊ **Initial password `Learn@HRMS2026`** (API mode မှာ မဖြစ်မနေ ဖြည့်ရပြီး အနည်းဆုံး ၁၂ လုံး)
  - Email နဲ့ နာမည်ကို ဝန်ထမ်း record ကနေ ယူပါတယ်။ ကိုယ်တိုင် ရိုက်စရာ မလိုပါ။
  - (Optional) Row ရဲ့ Actions > **Send password reset** ကိုလည်း စမ်းနိုင်ပါတယ်။ `dev-mail` ထဲမှာ mail ပေါ်ပါမယ်။
- [ ] Browser တစ်ခုမှာ Hein Thant Zin နဲ့ ဝင်ပါ။ Sidebar မှာ Payroll group, My Payslips နဲ့ Help ပဲ ပေါ်ပါမယ် (X-11)။
  - Login ဝင်ထားပြီးမှ permission ပြောင်းရင် sidebar က page reload မှ ပြောင်းပါတယ်။ Server ကတော့ နောက် request ကစပြီး ချက်ချင်း စစ်ပါတယ်။
- [ ] Address bar မှာ `/employees/list` ကို ရိုက်ဖွင့်ပါ။ `/forbidden` ("You do not have access to this page") ကို ရောက်ပါမယ် (X-12)။
- [ ] Su Myat Noe: **Settings > General** မှာ **အရင် မူလတန်ဖိုးတွေကို မှတ်ထားပါ**။ ပြီးရင် ပြောင်းပြီး Save လုပ်ပါ။ Leave list, profile, payslip မှာ ချက်ချင်း သက်ရောက်ပါမယ် (SET-36, SET-38)။
  - Data: Date format `dd MMM yyyy` (ရက်စွဲ `07 Mar 2025` ပုံစံ ပေါ်ပါမယ်)၊ Currency code `USD`
  - **စစ်ပြီးရင် မူလတန်ဖိုးတွေ (ဥပမာ MMK) ကို ပြန်ထားပါ။**
  - ဒီ setting က UI မှာပဲ သက်ရောက်ပြီး `settings:View` ရှိတဲ့ user ပဲ မြင်ရပါတယ်။ ကျန်တဲ့ user တွေက default (`yyyy-MM-dd`, `MMK`) ကိုပဲ မြင်ပါတယ်။

**နားလည်ရမယ့်အချက်:**

- UI က button ဖျောက်ရုံပဲ မဟုတ်ပါ။ **Server ကလည်း 403 နဲ့ ငြင်းပါတယ်** (X-17)။
- Permission ပြောင်းရင် နောက် request ကစပြီး ချက်ချင်း သက်ရောက်ပါတယ် (SET-25)။

## 12. Excel (data အဝင်/အထွက်) · ~၂၀ မိနစ်

**ဘာအတွက်လဲ:** Data အများကြီးကို တစ်ခါတည်း ထည့်/ထုတ်ပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 12](MODULE-FORM-LOGIC.md#12-excel-data-exchange)  
**ဘယ်သူ:** Su Myat Noe

> **ဥပမာ: လေဆိပ်က ခရီးဆောင်အိတ် စစ်တာ**
>
> - Template = သတ်မှတ်ထားတဲ့ အိတ်ပုံစံ (column တွေ)
> - Upload + preview/validate = X-ray စက်ထဲ ဖြတ်တာ။ အိတ်ကို မဖွင့်ဘဲ ဘာပါလဲ ကြည့်ရုံပါ (data မပြောင်းပါ)
> - Invalid row + error report = ခွင့်မပြုတဲ့ပစ္စည်း တွေ့ရင် ဘာကြောင့်လဲ စာရွက်နဲ့ ပြန်ပေးတာ
> - Import = စစ်ပြီးသား အိတ်တွေကို လေယာဉ်ပေါ် တင်တာ
> - Import history = ဘယ်အချိန် ဘယ်သူ့အိတ် ဘယ်နှလုံး တင်ခဲ့လဲ မှတ်တမ်း
> - Export = လေယာဉ်ပေါ်က စာရင်းကို ထုတ်ယူတာ။ Filter လုပ်ရင် ရွေးထားတဲ့ ခရီးသည်တွေပဲ ပါပါတယ်
> - "••••" = ပတ်စ်ပို့ နံပါတ်လို အရေးကြီးတဲ့ အချက်ကို ဖုံးထားတာ

- [ ] **Data Exchange > Import** မှာ Module Employees ကို ရွေးပြီး **template** download လုပ်ပါ။ File `employees-import-template.xlsx` မှာ Instructions sheet နဲ့ Employees sheet ပါပါမယ် (XLS-01)။
- [ ] `docs/test-data/1-employees-valid.xlsx` ကို upload လုပ်ပါ။ Preview မှာ row ၃ ခု (EMP061–EMP063) Valid ဖြစ်ရပါမယ်။ ပြီးရင် **Import** လုပ်ပါ။ "3 inserted, 0 updated." ပေါ်ပါမယ် (XLS-02, XLS-18)။
  - Data: Strategy `Insert only`၊ Mode `All or nothing`
  - **သတိ:** Section 3 မှာ Nilar Htay ကို `EMP061` နဲ့ ဖန်တီးပြီးသားဆိုရင် EMP061 row က code ထပ်လို့ Invalid ဖြစ်ပါမယ် (ဒါက မှန်ပါတယ်)။ အဲဒီအခါ Mode `Import valid rows only` နဲ့ import လုပ်ပါ။ "2 inserted, 0 updated, 1 skipped." ပေါ်ပြီး batch status က **CompletedWithErrors** ဖြစ်ပါမယ်။ ရှောင်ချင်ရင် ဒီ import ကို section 3 မတိုင်ခင် လုပ်ပါ။
- [ ] **Import history** ကို ကြည့်ပါ။ Batch က Completed ဖြစ်ပြီး row count နဲ့ uploader (Su Myat Noe) ပါပါမယ် (XLS-13)။
- [ ] **Employees > Employee List** မှာ `Daniel` ကို ရှာပြီး **Export** လုပ်ပါ။ Workbook ထဲမှာ Daniel Carter row ပဲ ပါပါမယ် (XLS-14)။

**နားလည်ရမယ့်အချက်:**

- Validate က data ကို **မပြောင်းပါ** (XLS-20)။
- အမှားရှိရင် error report file ရပါတယ် (XLS-06)။
- Sensitive data ကို import preview နဲ့ error report မှာ "••••" နဲ့ ဖုံးပါတယ်။ Export မှာတော့ sensitive column ကို **လုံးဝ မထည့်ပါ** (permission ရှိပြီး ရွေးမှ ပါပါတယ်) (XLS-27)။

## 13. Printing (ပရင့်ထုတ်ခြင်း) · ~၁၀ မိနစ်

**ဘာအတွက်လဲ:** List, payslip, profile နဲ့ ထောက်ခံစာကို စက္ကူ ဒါမှမဟုတ် PDF အဖြစ် ထုတ်ပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 13](MODULE-FORM-LOGIC.md#13-printing)  
**ဘယ်သူ:** Su Myat Noe

> **ဥပမာ: ဘဏ်ရဲ့ statement မိတ္တူ**
>
> - Print list = ဘဏ်စာရင်း ဇယားကို မိတ္တူကူးတာ
> - Payslip print (bank account mask) = ဘဏ် statement မှာ account နံပါတ်ရဲ့ နောက်ဆုံး ဂဏန်းအနည်းငယ်ပဲ ပြတာ
> - Employment certificate = ရုံးက တံဆိပ်တုံးနဲ့ ထုတ်ပေးတဲ့ "ဒီလူ ဒီမှာ အလုပ်လုပ်ပါတယ်" ထောက်ခံစာ
> - Permission အတိုင်းပဲ print ထွက် = မိတ္တူကူးတဲ့သူ မြင်ခွင့်ရှိတဲ့ စာမျက်နှာကိုပဲ ကူးလို့ရတာ

- [ ] **Organization > Departments** မှာ Print > **"Print current view (N rows)"** ကို ရွေးပါ။ Print dialog တစ်ခါ ပေါ်ပါမယ် (PRN-01)။
- [ ] **Payroll > Payslips** မှာ November 2026 (section 6 မှာ Paid လုပ်ခဲ့တဲ့) EMP006 ရဲ့ payslip ကို ဖွင့်ပြီး **"Print payslip for Hnin Ei Phyu"** ကို ရွေးပါ။ Bank account မှာ အစက်တွေနဲ့ နောက်ဆုံး ဂဏန်း ၄ လုံးပဲ ပေါ်ပါမယ် (PRN-04)။
- [ ] **Employees > EMP001 Thura Aung > Letters and certificates** မှာ **Employment certificate** ကို ရွေးပါ။ Preview မှာ "This is to certify that Thura Aung (employee code EMP001) is employed by …" ပေါ်ပါမယ် (PRN-07)။
  - Data: Reference `HR/2026/001`၊ Signatory `Fictional Signatory`

**နားလည်ရမယ့်အချက်:** Print ထုတ်ရင်လည်း ကိုယ့် permission အတိုင်းပဲ မြင်ရပါတယ် (PRN-06)။

## 14. Dashboard (အနှစ်ချုပ်) · ~၁၅ မိနစ်

**ဘာအတွက်လဲ:** Module အားလုံးရဲ့ data ကို စုပြပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 14](MODULE-FORM-LOGIC.md#14-dashboard)  
**ဘယ်သူ:** Su Myat Noe, Thura Aung

> **ဥပမာ: ကားရဲ့ dashboard နဲ့ black box**
>
> - Card တွေ = အမြန်နှုန်း၊ ဆီ၊ အင်ဂျင်အပူချိန် မီတာတွေ။ ကားကို ဖွင့်ကြည့်စရာ မလိုဘဲ အခြေအနေ သိရတာ
> - Card ကို နှိပ်ရင် screen ကို ရောက် = မီတာ တစ်ခုကို နှိပ်ရင် အသေးစိတ် ဖွင့်ပြတာ
> - Activity log = လေယာဉ်ရဲ့ black box။ ဘယ်သူ ဘာလုပ်ခဲ့လဲ မှတ်ပြီး **ပြင်လို့၊ ဖျက်လို့ မရပါ**
> - Manager က team ကိန်းဂဏန်းပဲ မြင် = ကားတစ်စီးချင်းရဲ့ ယာဉ်မောင်းက ကိုယ့်ကားရဲ့ မီတာကိုပဲ မြင်တာ

- [ ] Su Myat Noe: **Dashboard** ရဲ့ card တွေကို ကြည့်ပါ (DSH-01 ကနေ DSH-06)။ ဒီနေ့ လုပ်ခဲ့တာတွေ ပေါ်လား စစ်ပါ:
  - **Total employees**: Nilar Htay နဲ့ Excel import ကြောင့် တိုးလာပါမယ် (Active, Probation, On Leave, Suspended ကိုပဲ ရေတွက်ပါတယ်)
  - **Recruitment**: `Test Analyst` က Filled ဖြစ်လို့ open jobs ထဲ မပါပါ
  - **Payroll**: နောက်ဆုံး Draft မဟုတ်တဲ့ လ (November 2026, Paid) ကို ပြပါမယ်
- [ ] **Recent activity** မှာ section 5 ရဲ့ "LV-2026-0030 approved" entry ကို ရှာပါ။ Actor က Su Myat Noe ဖြစ်ရပါမယ် (DSH-09)။
- [ ] Pending leave card ကို နှိပ်ပါ။ Leave Approvals screen ကို ရောက်ပါမယ် (DSH-12)။
- [ ] Thura Aung: Dashboard ကို ဖွင့်ပါ။ Total employees က သူနဲ့ သူ့ direct reports ပဲ ဖြစ်လို့ Su Myat Noe ရဲ့ ကိန်းထက် အများကြီး နည်းပါမယ် (DSH-38)။
  - Department Manager role မှာ `payroll:View` နဲ့ `activity:View` မရှိလို့ **Payroll card နဲ့ Recent activity မပေါ်ပါ**။
  - Recruitment card ကတော့ company တစ်ခုလုံးရဲ့ ကိန်း ဖြစ်ပါတယ်။

**နားလည်ရမယ့်အချက်:** Activity log ကို ပြင်လို့၊ ဖျက်လို့ မရပါ။ Audit အတွက်ပါ။

## 15. Fines (ဒဏ်ကြေး) · ~၂၅ မိနစ်

**ဘာအတွက်လဲ:** နောက်ကျတဲ့ရက် (attendance) နဲ့ HR ထည့်တဲ့ ဒဏ်ကြေးကို ခွင့်ပြုပြီးမှ လစာက နုတ်ပါတယ်။ **နမူနာ စည်းမျဉ်းသာ ဖြစ်ပြီး ဥပဒေအကြံဉာဏ် မဟုတ်ပါ။**  
**Form logic:** [MODULE-FORM-LOGIC.md § 15](MODULE-FORM-LOGIC.md#15-fines)  
**ဘယ်သူ:** Su Myat Noe (setup နဲ့ ခွင့်ပြုသူ)၊ May Thu Kyaw (ကြည့်ရုံ)၊ Daniel (My Fines)

> **Section 6 Payroll ရဲ့ Process မလုပ်ခင်** ဒီ section ကို လုပ်ပါ။ November ကို Paid လုပ်ပြီးရင် ဒီလရဲ့ fine တွေကို နုတ်လို့ မရတော့ပါ။

> **ဥပမာ: ဘောလုံးပွဲရဲ့ ဒိုင်လူကြီး**
>
> - Attendance policy = ပွဲစည်းမျဉ်း စာအုပ် (ဘယ်လောက် နောက်ကျရင် ဘယ်လောက် ဒဏ်)
> - Fine type ရဲ့ approval number = အသင်းချုပ်က အတည်ပြုထားတဲ့ စည်းမျဉ်း။ မအတည်ပြုရသေးရင် ဒဏ်ငွေ မကောက်ရ
> - Generate = ပွဲပြီးမှ video ပြန်ကြည့်ပြီး ဒဏ်စာရင်း ပြုစုတာ။ ထပ်ကြည့်လည်း ဒဏ်ကို နှစ်ခါ မပေးပါ
> - Approve = ဒိုင်က အတည်ပြုတာ။ **ကိုယ့်ဒဏ်ကို ကိုယ် မဆုံးဖြတ်ရ**
> - Staff fine limit = staff (manual) ဒဏ်ငွေအတွက် တစ်လ အများဆုံး ကန့်သတ်ချက် (late fine မပါ)

- [ ] Su Myat Noe: **Fines > Attendance Policy** (Applies to `All companies`) ကို ဖွင့်ပါ။ Mode က seed မှာ **Off** ပါ။ "Try it" မှာ Minutes late `45` ထည့်ရင် "5,000 (31–60 min: 5,000)" ပေါ်ပါမယ်။
- [ ] Mode ကို `On` ပြောင်းပြီး **Save rule** နှိပ်ပါ။ "Required before fines can be made." ပေါ်ပါမယ်။ ပြီးရင် ဖြည့်ပြီး Save → **Turn on** → "Attendance policy saved." ပေါ်ပါမယ်။
  - Data: Effective from `2026-11-01`၊ Staff fine limit a month (% of basic) `20`
- [ ] **Fines > Fine Types** မှာ Late fine ရဲ့ Approval က "Missing: not deducted" ဖြစ်နေပါမယ်။ Edit လုပ်ပြီး approval ထည့်ပါ။ ပြီးရင် type အသစ် **Add** ပါ။
  - Data: Late fine → Approval number `LD-2026-001`၊ Approval date `2026-11-01`
  - Data: Code `UNIFORM`၊ Fine name `Uniform`၊ Default amount `3000`၊ Approval number `LD-2026-002`၊ Approval date `2026-11-01`
- [ ] **Fines > Staff Fines** (month November 2026) မှာ **Generate attendance fines** နှိပ်ပါ။ Dialog က "… Fines start as Pending …" နဲ့ late ရက်တွေကို အရင်ပြပါမယ်။ **Save fines** နှိပ်ပါ။ Toast "N attendance fine(s) updated." ပေါ်ပါမယ်။
  - Late record မရှိရင် "No late days to fine." ပေါ်ပါမယ်။ ဒါဆို နောက် step ကို ဆက်လုပ်ပါ။
  - **ထပ် Generate** လုပ်ကြည့်ပါ။ Result တွေ "Unchanged" ဖြစ်ပြီး Save fines နှိပ်လို့ မရပါ (fine ထပ်မဖြစ်ပါ)။
- [ ] **Add fine** နှိပ်ပြီး ဖြည့်ပါ။ Fine type ရွေးရင် Amount `3000` အလိုလို ဖြည့်ပါမယ်။ Toast "Fine added. Approve it to deduct it." ပေါ်ပါမယ်။
  - Data: Employee EMP006 Hnin Ei Phyu၊ Fine type `Uniform`၊ Date `2026-11-20`၊ Reason `Fictional: no uniform`
- [ ] **Approve all pending** နှိပ်ပြီး confirm လုပ်ပါ။ Su Myat Noe (EMP002) ကိုယ်တိုင်ရဲ့ fine ရှိရင် "left out … Your own fine." နဲ့ Pending အတိုင်း ကျန်ပါမယ်။
- [ ] Approved fine တစ်ခုကို row menu > **Waive** လုပ်ပါ။ Toast "Fine waived." ပေါ်ပါမယ်။ **By staff** view မှာ EMP006 ပေါ်ပါမယ်။
  - Data: Reason `Fictional: road closed`
- [ ] May Thu Kyaw: **Fines > Staff Fines** ကို ဖွင့်ပါ။ စာရင်း မြင်ရပေမယ့် Generate၊ Add fine နဲ့ Approve ခလုတ် မပေါ်ပါ (`fines:View` ပဲ ရှိလို့)။
- [ ] Section 6 မှာ November ကို **Process** လုပ်ပြီးရင် EMP006 ရဲ့ payslip မှာ deduction **"Uniform" 3,000** (code `FINE-UNIFORM`) ပါပါမယ်။ Staff Fines မှာ အဲဒီ fine က **In payroll** ဖြစ်ပြီး Paid ပြီးရင် **Deducted** ဖြစ်ပါမယ်။
- [ ] Daniel: **My Fines** မှာ ကိုယ့် fine ပဲ ပေါ်ပါမယ် (မရှိရင် "No fines")။ Rejected fine မပေါ်ပါ။

**နားလည်ရမယ့်အချက်:**

- Fine type မှာ approval number မရှိရင် approve လုပ်ထားလည်း payroll က **မနုတ်ပါ**။ Run warning ပေါ်ပါတယ်။
- တစ်လ နုတ်တာက limit ကို မကျော်ပါ (basic ရဲ့ %၊ deduction အားလုံး gross ရဲ့ ထက်ဝက် မကျော်)။ ကျော်တာကို type အလိုက် နောက်လ ရွှေ့ ဒါမှမဟုတ် ဖြတ်ပါတယ်။
- Adjustment မဆုံးဖြတ်ရသေးတဲ့ရက်ရဲ့ fine ကို approve မလုပ်ရပါ။ Payroll run ကိုလည်း approve လုပ်ခွင့် မပေးပါ။

## 16. Announcements (ကြေညာချက်) · ~၂၀ မိနစ်

**ဘာအတွက်လဲ:** HR က ဝန်ထမ်းအားလုံး ဒါမှမဟုတ် ရွေးထားတဲ့ company / branch / department / လူကို ကြေညာပြီး ဘယ်သူ ဖတ်ပြီးလဲ ကြည့်ပါတယ်။  
**Form logic:** [MODULE-FORM-LOGIC.md § 16](MODULE-FORM-LOGIC.md#16-announcements)  
**ဘယ်သူ:** Su Myat Noe (ရေး၊ publish)၊ Daniel (ဖတ်)

> **ဥပမာ: ရုံးက ကြော်ငြာဘုတ်**
>
> - Draft = စာရေးပြီး ဘုတ်မှာ မကပ်ရသေးတာ။ ပြင်လို့ရတယ်
> - Publish = ဘုတ်မှာ ကပ်ပြီး လူတိုင်းကို ဖုန်းဆက် (notification) ပြောတာ။ ကပ်ပြီးရင် စာကို မပြင်ရ၊ ဖြုတ် (withdraw) ပဲ ရ
> - Schedule = "တနင်္လာနေ့ မနက်မှ ကပ်ပါ" လို့ မှာထားတာ
> - Ask to confirm = "ဖတ်ပြီးကြောင်း လက်မှတ်ထိုးပါ" စာရွက်

- [ ] Su Myat Noe: **Announcements > New announcement** မှာ ဖြည့်ပြီး Save လုပ်ပါ။ **Draft** ဖြစ်ပါမယ်။
  - Data: Title `Fictional: office maintenance on Saturday`၊ Summary `The office is closed for maintenance on Saturday.`၊ Message `Fictional sample text.`၊ Category `Event`၊ Priority `Important`၊ **Ask people to confirm they read it** ✓၊ Who is it for `Everybody`
- [ ] **Edit** မှာ **Add file** နဲ့ `fictional-lift-notice.pdf` ကို ထည့်ပါ (file က draft save ပြီးမှ ထည့်လို့ရ)။
- [ ] Detail မှာ **Publish now** → confirm ("N people will see it …")။ Toast "Published. People have been notified." ပေါ်ပါမယ် (DB: `ann.Announcement` Status `Published`၊ `app.Notification` row တွေ)။
- [ ] Daniel: Bell မှာ notification ပေါ်ပါမယ်။ **My Announcements** မှာ ဖွင့်ပြီး **I have read it** နှိပ်ပါ။ "You confirmed it on …" ပေါ်ပါမယ်။
- [ ] Su Myat Noe: Detail မှာ "1 of N read" နဲ့ "1 confirmed" ပေါ်ပါမယ်။ Show ကို `Confirmed` ရွေးရင် Daniel ပေါ်ပါမယ် (DB: `ann.Receipt`)။
- [ ] Draft နောက်တစ်ခု ဖန်တီးပြီး "Or publish later" မှာ ၂ မိနစ်နောက် အချိန်ထည့်ကာ **Schedule** နှိပ်ပါ။ **Scheduled** ဖြစ်ပါမယ်။ ၂–၃ မိနစ် စောင့်ပြီး reload လုပ်ရင် **Published** ဖြစ်ပါမယ် (server publisher)။
  - Data: Title `Fictional: scheduled notice`၊ Summary/Message စိတ်ကြိုက်၊ Who is it for `Chosen groups or people` > Department `Human Resources`
- [ ] ပထမ announcement ကို **Withdraw** လုပ်ပါ။ Daniel ရဲ့ My Announcements မှာ မပေါ်တော့ပါ။

**နားလည်ရမယ့်အချက်:**

- Publish ပြီးရင် စာကို ပြင်လို့ မရပါ။ Pin / Unpin နဲ့ Withdraw ပဲ ရပါတယ်။
- Department ကို နောက်မှ ပြောင်းဝင်လာတဲ့သူလည်း ဖတ်လို့ရပါတယ်။ Notification ကတော့ publish တဲ့အချိန်က လူတွေကိုပဲ ပို့ပါတယ်။
- Demo (mock) မှာ scheduled announcement အတွက် notification မပို့ပါ။

---

## လေ့လာရမယ့် အစဉ်နဲ့ အချိန်

| အစဉ် | Module | အချိန် |
| --- | --- | --- |
| 1 | Sign-in, Organization, Employees (exit မပါ) | ~၁ နာရီ |
| 2 | Attendance, Leave | ~၁ နာရီ |
| 3 | Fines, Payroll (leave/overtime/fines approve ပြီးမှ) | ~၁ နာရီ ၁၀ မိနစ် |
| 4 | Recruitment, Do-not-rehire | ~၄၅ မိနစ် |
| 5 | KPI, Grievance | ~၁ နာရီ ၂၀ မိနစ် |
| 6 | Announcements | ~၂၀ မိနစ် |
| 7 | Settings, Excel, Printing, Dashboard, Employees exit | ~၁ နာရီ ၁၀ မိနစ် |

## မှတ်ထားရမယ့် အချက် ၃ ချက်

1. **အစဉ်လိုက် ဆက်နေတယ်:** Organization → Employee → Attendance/Leave → Payroll။
   _ဥပမာ:_ ဒိုမီနိုအုတ်ခဲလိုပါ။ ရှေ့က တစ်ခု မလဲရင် နောက်တစ်ခု မလဲပါ။
2. **လူ ၂ ယောက် စည်းမျဉ်း:** ငွေ (payroll)၊ အမှတ် (KPI) နဲ့ တိုင်ကြားချက် (grievance) မှာ လုပ်သူနဲ့ ခွင့်ပြုသူ တစ်ယောက်တည်း မဖြစ်ရပါ။
   _ဥပမာ:_ ဘဏ်မုန်တိုက်ကို သော့ ၂ ချောင်းနဲ့ပဲ ဖွင့်လို့ရတာလိုပါ။ လူတစ်ယောက်တည်း ဖွင့်လို့ မရပါ။
3. **ကိုယ့်ကိစ္စ ကိုယ်မဆုံးဖြတ်ရ:** ကိုယ့်ခွင့်၊ ကိုယ့် overtime၊ ကိုယ့် KPI ကို ကိုယ် approve လုပ်လို့ မရပါ။
   _ဥပမာ:_ ဘောလုံးကစားသမားက ကိုယ့်ပွဲကို ကိုယ်တိုင် ဒိုင်လုပ်လို့ မရသလိုပါ။

## Data ပျက်သွားရင်

[LOCAL-DEV-SETUP.md](LOCAL-DEV-SETUP.md) step 6 ရဲ့ backup ကို restore လုပ်ပါ။ ဒါမှမဟုတ် step 7 နဲ့ step 10 ကို ပြန်လုပ်ပါ။
Seed က **local HR database** အတွက်ပဲ ဖြစ်ပြီး database command တွေကို လူကိုယ်တိုင် run ရပါမယ်။
