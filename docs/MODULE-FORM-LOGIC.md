# Module form logic (ဖောင်တစ်ခုချင်းရဲ့ business logic နဲ့ flow)

[MODULE-HAPPY-PATHS.md](MODULE-HAPPY-PATHS.md) ထဲက ဖောင်နဲ့ action တစ်ခုချင်းကို **Save နှိပ်လိုက်ရင် စနစ်က ဘာစစ်လဲ၊ ဘာပြောင်းလဲ၊ တခြား module ကို ဘယ်လို သက်ရောက်လဲ** ဆိုတာ ရှင်းထားပါတယ်။

- **အခြေခံ:** Real system (UI → .NET API → SQL Server) ရဲ့ code ပါ။ Browser mock (GitHub Pages demo) က rule အားလုံးကို မစစ်ပါ။
- **စစ်ခဲ့တဲ့ရက်:** 2026-11-21၊ branch `integrate/all-features`
- **Field တစ်ခုချင်းရဲ့ အရှည်နဲ့ format:** [FORM-FIELD-REFERENCE.md](FORM-FIELD-REFERENCE.md) မှာ ကြည့်ပါ။ ဒီဖိုင်က field ထက် **logic** ကို အဓိက ရှင်းပါတယ်။
- Quote ထဲက English စာသား (`"..."`) တွေက screen ဒါမှမဟုတ် API response မှာ တကယ်ပေါ်မယ့် message တွေပါ။ Test လုပ်ရင် ဒီစာသားနဲ့ တိုက်စစ်လို့ရပါတယ်။

---

## 0. Module အားလုံးမှာ တူတဲ့ စည်းမျဉ်း ၈ ခု

ဒါတွေကို အရင်နားလည်ထားရင် module တိုင်းရဲ့ logic ကို လွယ်လွယ် နားလည်ပါမယ်။

1. **Permission key (`module:Action`)**
   - ဥပမာ `leave:Approve`၊ `payroll:View`
   - Server က request **တိုင်း**မှာ database ကနေ တိုက်ရိုက်ဖတ်ပြီး စစ်ပါတယ်။ Permission မရှိရင် 403 ပြန်ပါတယ်။
   - UI က button နဲ့ menu ကို ဖျောက်ရုံပါ။ တကယ် ကာကွယ်တာက server ပါ။
   - Permission ပြောင်းလိုက်ရင် server မှာ **နောက် request ကစပြီး** သက်ရောက်ပါတယ်။ Sidebar ကတော့ page ကို reload လုပ်မှ ပြောင်းပါတယ်။
2. **Row scoping (access tier)**
   - Permission ရှိရုံနဲ့ data အကုန် မမြင်ရပါ။ Tier ၃ ဆင့် ရှိပါတယ်:

     | Tier | ဘယ်သူ့ data | ဥပမာ (Leave) |
     | --- | --- | --- |
     | **Own** | ကိုယ့် record | `leave:Approve` မရှိ |
     | **Team** | ကိုယ် + direct reports | `leave:Approve` ရှိ |
     | **All** | အားလုံး | `leave:Approve` + `employees:Edit` ရှိ (HR) |

   - Attendance၊ Leave နဲ့ KPI က ဒီပုံစံ သုံးပါတယ်။
   - Payroll မှာ `payroll:Approve` ရှိရင် အားလုံးကို မြင်ပါတယ်။ မရှိရင် ကိုယ့်ဟာပဲ မြင်ပါတယ်။
   - Scope အပြင်က record ကို ဖွင့်ရင် **404** (မရှိသလို) ပြန်ပါတယ်။
3. **ကိုယ့်ကိစ္စ ကိုယ်မဆုံးဖြတ်ရ:** အောက်ပါတွေကို ကိုယ်တိုင် ဆုံးဖြတ်လို့ မရပါ:
   - ကိုယ့် leave
   - ကိုယ့် adjustment နဲ့ overtime
   - ကိုယ့် KPI scorecard ရဲ့ plan နဲ့ review
   - ကိုယ့် salary
   - ကိုယ့် exit
   - ကိုယ့် role
   - ကိုယ့် fine (ထည့်၊ ပြင်၊ ဆုံးဖြတ် မရ)
4. **လူ ၂ ယောက် စည်းမျဉ်း (separation of duties):**
   - Payroll: process လုပ်သူ ≠ approve လုပ်သူ၊ run မှာ သုံးတဲ့ overtime policy ဖန်တီးသူ / နောက်ဆုံးပြင်သူ ≠ approve လုပ်သူ
   - KPI: manager approve လုပ်သူ ≠ HR final လုပ်သူ
   - Grievance: resolution propose လုပ်သူ ≠ approve လုပ်သူ
   - Payroll rule ကို database ကလည်း `CHECK` constraint နဲ့ ထပ်ကာထားပါတယ်။
5. **Status machine:** Status ရှိတဲ့ record တိုင်းမှာ ခွင့်ပြုထားတဲ့ အပြောင်းအလဲပဲ လုပ်လို့ရပါတယ်။ ဥပမာ Paid ဖြစ်ပြီးသား payroll ကို ဘာမှ ပြောင်းလို့ မရပါ။ အောက်က module တိုင်းမှာ flow diagram ပါပါတယ်။
6. **UI rule နဲ့ server rule မတူနိုင်:**
   - UI ရဲ့ limit တချို့က server ထက် တင်းကျပ်ပါတယ်။ ဥပမာ shift code ကို UI က 10 လုံးအထိ၊ API က 20 လုံးအထိ လက်ခံပါတယ်။
   - Rule တချို့က **UI မှာပဲ** ရှိပါတယ်။ ဥပမာ Edit လုပ်ရင် code ပြင်လို့မရတာ၊ document file type ကို စစ်တာ။
   - API test (Postman) လုပ်ရင် ဒီကွာခြားချက်ကို သတိထားပါ။
7. **Activity log:**
   - အရေးကြီးတဲ့ action တိုင်းမှာ `app.ActivityLog` row တစ်ခု ရေးပါတယ်။
   - ပြင်လို့ ဖျက်လို့ မရပါ (database `DENY UPDATE, DELETE`)။
   - Message ထဲမှာ နာမည်၊ လစာ နဲ့ bank အချက်အလက် မပါပါ။ Employee code နဲ့ record number ကိုပဲ သုံးပါတယ်။
8. **RowVersion:**
   - လူ ၂ ယောက်က record တစ်ခုတည်းကို တစ်ပြိုင်တည်း ပြင်ရင် နောက်မှ save လုပ်သူကို ငြင်းပါတယ် (409 Conflict)။
   - Payroll command၊ permission matrix နဲ့ general settings မှာ သုံးပါတယ်။

---

## 1. Sign-in

### Login ဖောင်

```
Email + Password
   │
   ├─ ကွက်လပ် → "Enter your email address." / "Enter your password."
   ├─ IP တစ်ခုက ၁ မိနစ်အတွင်း ၁၀ ကြိမ်ကျော် → 429 "Too many attempts. Wait a minute and try again."
   ▼
Account ရှာ → Password စစ် → Lockout စစ် → ဝင်ခွင့် စစ်
   │ (ဘယ်အဆင့်မှာ ကျကျ message တစ်မျိုးတည်း:
   │  "Sign-in failed. Check your details or contact your administrator.")
   ▼
Cookie ထုတ်ပေး → /dashboard (ဒါမှမဟုတ် returnUrl)
```

- **Lockout:** Password ၅ ကြိမ် မှားရင် ၁၅ မိနစ် lock ကျပါတယ်။ မှန်ရင် count ပြန်စပါတယ်။
- **ဝင်ခွင့်ရှိဖို့ လိုတာ:** `CanSignIn = Active + Role Active + ဝန်ထမ်းမှာ Exit date မရှိ`
  - Exit date ထည့်လိုက်တာနဲ့ password မှန်နေရင်တောင် ဝင်လို့ မရတော့ပါ။
- **Message တစ်မျိုးတည်း ပြရတဲ့ အကြောင်း:**
  - Email မရှိ၊ password မှား၊ lock ကျ၊ inactive ဆိုတာ ဘယ်အကြောင်းနဲ့ ကျကျ message တူပါတယ်။
  - Email မရှိရင်တောင် password hash ကို အတုတွက်ပါတယ်။ ဒါကြောင့် response ကြာချိန်ကနေလည်း ဘာမှ ခန့်မှန်းလို့ မရပါ။
  - တကယ့်အကြောင်းရင်းကို server log မှာပဲ မှတ်ပါတယ်။
- **Session cookie (`__Host-hrms`):**
  - HttpOnly နဲ့ SameSite=Strict ဖြစ်ပါတယ်။
  - ပုံမှန်: ၃၀ မိနစ် လှုပ်ရှားမှု မရှိရင် ကုန်ပါတယ်။ ဘယ်လိုပဲ သုံးနေနေ **၈ နာရီ**ပြည့်ရင် ကုန်ပါတယ်။
  - "Remember me": ၇ ရက် လှုပ်ရှားမှု မရှိရင် ကုန်ပါတယ်။ အများဆုံး ၃၀ ရက်ပါ။ Logout လုပ်ပြီးရင် login name (email / employee ID / ဖုန်း) ကို ဒီ browser မှာ ကြိုဖြည့်ပေးပါတယ်။ Password ကို မသိမ်းပါဘူး။
- **Request တိုင်းမှာ ပြန်စစ်တာ:** အောက်ပါ တစ်ခုခု ဖြစ်ရင် session ကုန်ပါတယ်:
  - Hard end ကျော်သွားတာ
  - Account ဝင်ခွင့် ဆုံးသွားတာ
  - Security stamp ပြောင်းသွားတာ (password reset၊ deactivate၊ link၊ delete)

### Sign out

- Server က cookie ကို ဖျက်ပါတယ်။
- Server ကို ခေါ်တာ မအောင်မြင်ရင်တောင် UI က session ကို ရှင်းပြီး `/login` ကို ပို့ပါတယ်။

### Forgot password ဖောင်

- Email ပို့စနစ် မသတ်မှတ်ရသေးရင် **503** ပြန်ပါတယ်။
- ကျန်တဲ့အခါ **အမြဲ** 200 ပြန်ပါတယ်။ UI မှာ "If an account exists, a reset link has been sent." ပေါ်ပါတယ်။
- Mail ကို account က ဝင်ခွင့်ရှိ (CanSignIn) မှပဲ တကယ် ပို့ပါတယ်။
- Link ထဲက token က **၁ နာရီ** ခံပြီး **တစ်ခါပဲ** သုံးလို့ရပါတယ်။
- Development မှာ mail ကို `api/src/Apex.Hrms.Api/App_Data/dev-mail/*.eml` file အဖြစ် သိမ်းပါတယ်။ တကယ် မပို့ပါ။

### Reset password ဖောင်

- Rule က **အနည်းဆုံး ၆ လုံး** တစ်ခုပဲ ရှိပါတယ်။ စာလုံးကြီး/ဂဏန်း/သင်္ကေတ မလိုပါ။ မပြည့်ရင် "Use at least 6 characters." ပေါ်ပါတယ်။
- Link မမှန်ရင် ဒါမှမဟုတ် သက်တမ်းကုန်ရင် "The reset link is invalid or has expired. Request a new one." ပေါ်ပါတယ်။
- အောင်မြင်ရင်:
  - Lockout ပြုတ်ပါတယ်။
  - Security stamp ပြောင်းလို့ **တခြား browser မှာ ဖွင့်ထားတဲ့ session အားလုံး ကုန်ပါတယ်**။
  - `/login?reset=1` ကို ရောက်ပြီး "Your password has been reset." ပေါ်ပါတယ်။

---

## 2. Organization

### ဖောင် ၆ ခုလုံးမှာ တူတာ

| Rule | အသေးစိတ် |
| --- | --- |
| Code | **လူက ရိုက်ထည့်ရပါတယ်** (auto မထုတ်ပါ)။ စာလုံး၊ ဂဏန်း နဲ့ `-` ပဲ ရပါတယ်။ စာလုံးအသေး ရိုက်လည်း ရပြီး စာလုံးကြီး အလိုအလျောက် ပြောင်းပြီး သိမ်းပါတယ် (`fin` → `FIN`)။ မှားရင်: "Use letters, numbers and dashes only." Entity တစ်ခုအတွင်း မထပ်ရပါ: `Company code "X" already exists.` |
| Code ပြင်ခြင်း | Edit မှာ code ကို ပိတ်ထားတာ **UI မှာပဲ** ပါ။ API ကတော့ လက်ခံပါတယ်။ |
| Parent | Parent မရှိရင် "Company #id was not found." Parent inactive ဆိုရင် child အသစ် မရပါ: `Company "X" is inactive and cannot receive new branches.` |
| Deactivate | ဘာမှ မစစ်ပါ၊ ပြန် Activate လုပ်လို့ရပါတယ်။ ပြီးရင် (၁) child အသစ် မရပါ (၂) ဝန်ထမ်းအသစ် ထည့်လို့ ဒါမှမဟုတ် အဲဒီနေရာကို ပြောင်းလို့ မရပါ ("This department is inactive.") (၃) **ရှိပြီးသား ဝန်ထမ်းတွေ ဆက်ရှိနေပါတယ်** |
| Dropdown | Inactive record တွေက dropdown ထဲမှာ **ဆက်ပေါ်နေပါတယ်**။ Save လုပ်မှ server က ငြင်းပါတယ်။ |
| Delete | တကယ် ဖျက်တာ (hard delete) ပါ။ တခြား record က သုံးနေရင် ငြင်းပါတယ်: `"X" cannot be deleted because it is used by 3 department(s), 12 employee(s). Deactivate it instead.` |
| Row scoping | မရှိပါ။ `organization:View` ရှိရင် အကုန် မြင်ရပါတယ်။ |
| Activity | `Company "X" created/updated/deleted` (Organization category) |

**ဘာတွေက delete ကို ပိတ်ထားလဲ:**

| ဖျက်မယ့် record | သုံးနေရင် ဖျက်မရ |
| --- | --- |
| Company | branches, departments, employees, KPI evaluation periods, scorecards |
| Branch | departments, employees, scorecards |
| Department | sections, positions, employees, job openings, KPI templates, scorecards |
| Section | positions, employees |
| Job grade | positions, employees, leave policies |
| Position | employees, အဲဒီ position ကို report လုပ်တဲ့ position တွေ, scorecards |

### Company

- Name ကလည်း မထပ်ရပါ။
- Founded date က အနာဂတ် မဖြစ်ရပါ။

### Branch

- Company ရွေးရပါမယ်။ Company က active ဖြစ်ရပါမယ်။
- Opened date က optional ပါ (အလွတ်ထားလို့ရ)။ ထည့်ရင် အနာဂတ် မဖြစ်ရပါ။
- **Attendance location (geofence):** Location check `Off` (default) / `Monitor` / `Enforce`၊ Allowed radius 30–5000 m (default 150)၊ Latitude/Longitude။
  - Latitude နဲ့ Longitude ကို နှစ်ခုလုံး ဒါမှမဟုတ် နှစ်ခုလုံး မထည့်ရ။ Monitor/Enforce ဆိုရင် မဖြစ်မနေ လိုပါတယ်: "Latitude is required."
  - Map ပေါ်က search bar မှာ နေရာအမည် ဒါမှမဟုတ် လိပ်စာ ရိုက်ရှာလို့ရပါတယ် (စာလုံး ၃ လုံးကနေ စရှာ၊ Photon)။ ရွေးလိုက်ရင် Latitude/Longitude ဖြည့်ပြီး အဲဒီနေရာကို zoom လုပ်ပါတယ်။ Arrow key နဲ့ ရွေး၊ Enter နဲ့ ယူ၊ Esc နဲ့ ပိတ်ပါတယ် (Enter က form ကို submit မလုပ်ပါ)။
  - Map ပေါ်မှာ click (ဒါမှမဟုတ် pin ကို drag) လုပ်ရင် Latitude/Longitude ဖြည့်ပေးပါတယ် (ဒသမ ၆ နေရာ)။ "Use my location" က browser position ကို ယူပါတယ်။ Coordinate ရိုက်ထည့်ရင် pin ရွှေ့ပါတယ်။ Allowed radius ကို စက်ဝိုင်းနဲ့ ပြပါတယ်။
  - Map က MapLibre (OpenFreeMap vector tiles) ပါ။ "Map / Satellite" ပြောင်းလို့ရ (Satellite = Esri imagery)၊ zoom ခလုတ်၊ fullscreen၊ scale bar ပါပါတယ်။ Ctrl + scroll (ဖုန်းမှာ လက်နှစ်ချောင်း) နဲ့ zoom လုပ်ပါတယ်။ Map နဲ့ search က internet လိုပါတယ်။ WebGL မရှိရင် ဒါမှမဟုတ် offline ဆိုရင် coordinate ကို ရိုက်ထည့်လို့ ရပါသေးတယ်။
  - Location field မပါတဲ့ update က သိမ်းထားတာကို မပြောင်းပါ။
  - Check in မှာ ဘာဖြစ်လဲ: section 4 "Check In / Out" နဲ့ [modules/geofence.md](modules/geofence.md)။

### Department

- Company နဲ့ Branch ရွေးရပါမယ်။ Branch က အဲဒီ company အောက်က ဖြစ်ရပါမယ်: "The selected branch does not belong to the selected company."
- UI က Branch dropdown ကို ရွေးထားတဲ့ company နဲ့ filter လုပ်ပါတယ်။ AHT ဆိုရင် ၄ ခု၊ AHL ဆိုရင် ၂ ခု ပေါ်ပါတယ်။
- Child (section/position) ရှိနေရင် တခြား company/branch ကို ရွှေ့လို့ မရပါ။

### Section

- Department ရွေးရပါမယ်။ Department က active ဖြစ်ရပါမယ်။

### Job grade

- Level က 1 ကနေ စပါတယ် (UI က 1–20 ပဲ လက်ခံပါတယ်)။
- Salary band:
  - Min ≥ 0 ဖြစ်ရပါမယ်။
  - Max ≥ Min ဖြစ်ရပါမယ်: "Maximum salary must be greater than or equal to minimum salary."
- **ဘာအတွက် အရေးကြီးလဲ:** Payroll > Employee salary မှာ basic salary က ဒီ band ထဲ ကျရပါမယ် (section 6)။
- **Level ကလည်း အရေးကြီးပါတယ်:** Position ပြောင်းရင် level မြင့်မှ "Promotion"၊ မမြင့်ရင် "Transfer" လို့ မှတ်ပါတယ် (section 3)။

### Position

- Department ရွေးရပါမယ်။
- Section ရွေးရင် အဲဒီ department အောက်က ဖြစ်ရပါမယ်: "The selected section does not belong to the selected department."
- Job grade ကို လက်နဲ့ ရွေးရပါမယ်။ Active ဖြစ်ရပါမယ်။
- Headcount ≥ 1 ဖြစ်ရပါမယ် (UI က 500 အထိပဲ လက်ခံပါတယ်)။
- Reports-to:
  - ကိုယ့်ကိုယ်ကို report လုပ်လို့ မရပါ: "A position cannot report to itself."
  - A → B → A လို loop ပတ်လို့ မရပါ (အဆင့် ၅၀ အထိ စစ်ပါတယ်)။
- Position ရွေးရင် grade လိုက်ဖြည့်တာက **Employee form** မှာ ဖြစ်ပါတယ်။ ဒီဖောင်မှာ မဟုတ်ပါ။

### Org chart

- ဝန်ထမ်းတစ်ယောက်ချင်းရဲ့ **Manager** field (`managerId`) ကနေ ဆွဲပါတယ်။ Position ရဲ့ Reports-to ကနေ မဆွဲပါ။
- လက်ရှိ ဝန်ထမ်း (Active, Probation, On Leave, Suspended) ပဲ ပါပါတယ်။
- `employees:View` လိုပါတယ်။

---

## 3. Employees

### Add / Edit employee ဖောင်

**ဘယ်သူ:**

| Permission | လုပ်နိုင်တာ |
| --- | --- |
| `employees:Create` / `Edit` | အခြေခံ data |
| `ViewSensitive` / `EditSensitive` | ကိုယ်ရေး data (DOB၊ NRC၊ လိပ်စာ…)၊ Family / Work experience / Qualifications (အောက်က [Employee background](#employee-background)) |
| `ViewBank` / `EditBank` | Bank account။ Payment method ကို `Create` / `Edit` နဲ့ သိမ်းပေမဲ့ Edit မှာ **ပြောင်းဖို့** `EditBank` ပါ လို (အောက်က Salary payment ကြည့်) |

**Code:**

- `EMP` + ဂဏန်း အနည်းဆုံး ၃ လုံး ဖြစ်ပါတယ် (`EMP061`)။ Database sequence ကနေ ယူပါတယ်။
- **Add form ကို ဖွင့်တိုင်း sequence တစ်ခု ကုန်ပါတယ်။** Cancel လုပ်ပြီး ပြန်ဖွင့်ရင် နံပါတ် ကျော်သွားနိုင်ပါတယ် (EMP061 အစား EMP062)။ Bug မဟုတ်ပါ။
- Code ကို ကိုယ်တိုင်လည်း ရိုက်လို့ရပါတယ်။ စာလုံးကြီး ပြောင်းပြီး မထပ်ရပါ။

**Required field တွေ:**

- **အမြဲ:** First name, last name, gender, work email, company, branch, department, position, job grade, employment type, joining date
- **Create မှာ ထပ်လိုတာ:** DOB, marital status, nationality, national ID, phone, address line 1, city, country, emergency contact (နာမည်၊ ဆွေမျိုးတော်စပ်ပုံ၊ ဖုန်း)

**စစ်တဲ့ rule:**

```
Unique         : employee code, work email (lowercase နဲ့ သိမ်း)
                 ※ National ID ကို မထပ်ရ မစစ်ပါ
အသက်          : DOB အနာဂတ် မဖြစ်ရ၊ အနည်းဆုံး 18 နှစ် "Employees must be at least 18 years old."
ရက်စွဲ          : Probation end ≥ joining date
Org cascade   : branch ⊂ company, department ⊂ branch, section ⊂ department, position ⊂ department
                 "This branch does not belong to the chosen company."
                 "This position belongs to a different department."
Inactive unit : company/branch/department/position inactive → "This department is inactive."
                 (Create မှာ ဒါမှမဟုတ် Edit မှာ အဲဒီ field ပြောင်းမှ စစ်ပါတယ်)
Manager       : ကိုယ့်ကိုယ်ကို မဖြစ်ရ၊ ထွက်ပြီးသားလူ မဖြစ်ရ၊ loop မဖြစ်ရ
                 "Choose a manager who does not report to this employee, directly or indirectly."
```

**Position → Grade:** Position ရွေးရင် UI က grade ကို လိုက်ဖြည့်ပါတယ်။ Server ကတော့ ရှိတဲ့ grade ဘာမဆို လက်ခံပါတယ်။

**Salary payment (Payment method → Bank field):**

```
Payment method : Bank (default) / Cash။ Employee ရဲ့ main request (POST / PUT /api/employees) နဲ့ သိမ်း
                 Create မှာ မပို့ → Bank၊ Update မှာ မပို့ → မပြောင်း
                 Bank / Cash မဟုတ် → paymentMethod: "Choose Bank or Cash."
Bank           : Bank name + Account holder + Account number လို (UI)။ API က account မရှိတာ လက်ခံ
Cash           : Bank field optional၊ all-or-nothing (သုံးခုထဲက တစ်ခုဖြည့်ရင် သုံးခုလုံး)၊ Branch က အမြဲ optional
Account ရှိပြီး : ဖျက်တဲ့ endpoint မရှိ → Cash ဖြစ်လည်း bank field တွေကို အလွတ်လုပ်မရ (account ကို file ပေါ်ထား)
Permission     : ViewBank / EditBank မရှိလို့ ဖျောက်ထား/read-only ဖြစ်တဲ့ bank field က required မဖြစ်
                 Create မှာ EditBank မရှိရင် bank field မပြ (bank account က သီးသန့် call)
ပြောင်းခွင့်      : Update မှာ method ကို ပြောင်းရင်သာ (တူတာ ပြန်ပို့ရင် အမြဲရ) API က 403:
                   ကိုယ့် record → "You cannot change your own payment method." (အရင်စစ်)
                   EditBank မရှိ → "Changing the payment method needs the bank account permission (employees:EditBank)."
                 Bank account PUT: ကိုယ့် record → "You cannot change your own bank account." (403)
                 Create: method ဘာမဆို ရ
ဖောင် (Edit)    : EditBank မရှိ → method read-only + "Only a user with the bank account permission can change the payment method."
                 ကိုယ့် record → method read-only + "You cannot change your own payment method."၊
                                 bank field read-only + "You cannot change your own bank account."
                 Read-only method ကို မပြောင်းဘဲ ပြန်ပို့ (တခြား field ဆက်ပြင်လို့ရ)
Mock           : permission list မရှိ → ကိုယ့် record rule ပဲ။ Mock service ကလည်း ဖောင်ရဲ့ update မှာ ငြင်း (Excel import မပါ)
ViewBank မရှိ   : EmployeeDto.bankAccountMasked = null → masked နံပါတ်ရော account ရှိ/မရှိ ရော မပြ
```

Rule တွေက `core/utilities/payment-method.ts` မှာပါ (form၊ mock service၊ Excel import အတူတူ)။ Payroll က ဒီ method ကို ဖတ်ပြီး Bank / Cash payslip ဆုံးဖြတ်ပါတယ် (Payroll processing အပိုင်း ကြည့်ပါ)။

**Status:**

| Status | အဓိပ္ပာယ် |
| --- | --- |
| Active, Probation, On Leave, Suspended | **လက်ရှိ ဝန်ထမ်း**။ Headcount ထဲ ပါပါတယ် |
| Resigned, Terminated | **ထွက်သွားပြီ**။ Exit command နဲ့ပဲ ရောက်ပါတယ် |

- Create မှာ Resigned/Terminated ရွေးလို့ မရပါ: "…Use the exit command when an employee leaves."
- Probation ဆိုတာ status တစ်ခုပဲပါ။ Probation end date ရောက်ရင် Active ကို **အလိုအလျောက် မပြောင်းပါ**။ Dashboard က "Probation review due" လို့ပဲ သတိပေးပါတယ်။

**History (Save တိုင်း အလိုအလျောက် မှတ်တာ):**

| ဘာပြောင်းလဲ | History type | ဥပမာ စာသား |
| --- | --- | --- |
| ဝန်ထမ်းအသစ် | Joined | "Joined as HR Executive" |
| Position ပြောင်း + grade level **မြင့်** | **Promotion** | |
| Position ပြောင်း + level တူ/နိမ့် | Transfer | "Moved: A → B" |
| Branch/department ပဲ ပြောင်း | Transfer | "Organization assignment changed" |
| Employment type ပြောင်း | ContractChange | |
| Status ပြောင်း | StatusChange | |
| Grade **တစ်ခုတည်း** ပြောင်း | (မှတ်တမ်း **မရှိ**) | |

> EMP046 ကို Software Engineer (G3) ကနေ Senior Backend Engineer (G4) ပြောင်းရင် Promotion ဖြစ်တာက G4 ရဲ့ level က G3 ထက် မြင့်လို့ပါ။

**Save လုပ်ရင်:** `hr.Employee`၊ history rows နဲ့ activity entry ကို **transaction တစ်ခုတည်း**နဲ့ ရေးပါတယ်။ တစ်ခု ကျရင် အကုန် ပြန်ရုပ်ပါတယ်။

**Profile photo (file အဖြစ် upload):**

```
ဖောင်      : PNG / JPG၊ ≤ 1 MB (UI စစ်) → "Choose a PNG or JPG image." / "The image is larger than 1 MB."
API mode  : Employee save (create၊ ဒါမှမဟုတ် update ရဲ့ employment → personal → bank → status) ပြီးမှ နောက်ဆုံး
             ပုံအသစ်     → POST /api/employees/{id}/photo (multipart: file + rowVersion အသစ်ဆုံး)
             Remove      → DELETE /api/employees/{id}/photo (server ပေါ်က file ကိုပါ ဖျက်)
             မပြောင်း     → photo request မပို့
Server    : employees:Edit + row scope (အပြင်ဆို 404)၊ type ကို content နဲ့ စစ် (PNG/JPEG)၊ ≤ 1 MB၊ ≤ 4096 × 4096 pixel
             File ကို အရင်သိမ်း → PhotoUrl (/api/employees/{id}/photo/{key}) ပြောင်း → commit မအောင်ရင် file အသစ်ကို ပြန်ဖျက်
             Commit ပြီးမှ file အဟောင်းကို ဖျက်။ Key က upload တိုင်း အသစ်
             PUT /api/employees/{id}၊ create နဲ့ Excel import က photoUrl ကို လျစ်လျူရှု
Activity  : Employee "EMP001" photo changed / Employee "EMP001" photo removed
Mock      : ပုံကို browser ထဲ data URL အဖြစ်ပဲ သိမ်း
```

- Update မှာ photo မအောင်ရင် employee data က သိမ်းပြီးသားပါ: `"Photo not saved. <message>"`။ Create မှာ: `"The employee was created (<code>), but the photo was not saved. <message>"`။
- Employee ဖျက်ရင် photo file ကိုပါ ဖျက်ပါတယ်။ File ဖတ်မရရင် `"The photo of this employee is not available."` (404) ဖြစ်ပြီး avatar က initials ပြပါတယ်။

### Employee background

Employee form ရဲ့ **Family**၊ **Work experience**၊ **Qualifications** အပိုင်း ၃ ခုနဲ့ profile ရဲ့ **Background** tab။ Field တစ်ခုချင်း: [FORM-FIELD-REFERENCE.md](FORM-FIELD-REFERENCE.md#employee-background)။

**ဘာလဲ:** API မှာ table ၃ ခု (`hr.EmployeeFamilyMember`၊ `hr.EmployeeWorkExperience`၊ `hr.EmployeeQualification`) ဖြစ်ပြီး `GET` / `PUT /api/employees/{id}/background` တစ်ခုတည်းနဲ့ ဖတ်/သိမ်းပါတယ်။ Employee record (`PUT /api/employees/{id}`) ထဲမှာ မပါပါ။ Mock မှာ `EmployeeBackgroundMockService` (browser storage)။

**ဘယ်သူ (UX သာ၊ API ကစစ်):**

| ဖောင် | `ViewSensitive` | `EditSensitive` | ဖောင်မှာ ဖြစ်ပုံ |
| --- | --- | --- | --- |
| Edit | မရှိ | — | အပိုင်း ၃ ခု မပေါ် (background ကို မဖတ်) |
| Edit | ရှိ | မရှိ | Read-only ပြ၊ Add/Remove ခလုတ် မပေါ်၊ save မှာ မပို့ |
| Edit | ရှိ | ရှိ | ပြင်လို့ရ |
| Create | — | မရှိ | အပိုင်း ၃ ခု မပေါ် |
| Create | — | ရှိ | ပြင်လို့ရ |
| Edit (ကိုယ့် record) | ရှိ | ဘာဖြစ်ဖြစ် | Read-only ပြ၊ "You cannot change your own family, work experience or qualifications." hint ပြ၊ save မှာ မပို့ |

- **ကိုယ့် background ကို ကိုယ်ပြင်လို့ မရပါ။** HR Administrator အပါအဝင် role အားလုံးအတွက်ပါ။ ဒီ rule ကို API ကလည်း စစ်ပါတယ် (PUT က `403` ပြန်ပါတယ်)။ ကိုယ့် background ကို ကြည့်တာကတော့ ရပါတယ်။ Profile tab မှာလည်း ကိုယ့် record ဆိုရင် "Edit →" link မပေါ်ပါဘူး။
- **Retention:** အလုပ်ထွက်ပြီး (Resigned/Terminated) exit date ကနေ ၃၆၅ ရက်ကျော်ရင် server job က family member row တွေကို နေ့တိုင်း ဖျက်ပါတယ်။ Work experience နဲ့ qualification ကိုတော့ မဖျက်ပါဘူး။ Mock မှာ ဒီ job မရှိပါဘူး။

- Edit ဖောင် ဖွင့်ချိန် background ကို ဖတ်မရရင် အပိုင်း ၃ ခုကို ချန်ထားပါတယ်။ ဒါကြောင့် save လုပ်တဲ့အခါ မမြင်ရတဲ့ row တွေကို အစားထိုးမိတာ မဖြစ်ပါဘူး။ 403 (Forbidden) ဖြစ်ရင် ဘာမှ မပြပါဘူး။ တခြား error (500၊ lock စောင့်ရင်း 409၊ network) ဖြစ်ရင် အပိုင်းတွေ ရှိရမဲ့နေရာမှာ "Family, work experience and qualifications could not be loaded. Reload the page to edit them." ဆိုတဲ့ notice (`role="status"`) ကို ပြပါတယ်။
- Create မှာ background နဲ့ user account နှစ်ခုလုံး မအောင်မြင်ရင် toast တစ်ခုတည်းမှာ အကြောင်းပြချက် နှစ်ခုလုံးကို ပြပါတယ်။
- Profile ရဲ့ Background tab ကို `ViewSensitive` မရှိရင် lock ("Not available") ပြပါတယ်။ Tab ထဲက "Edit →" link က `employees:Edit` နဲ့ `EditSensitive` နှစ်ခုလုံး ရှိမှ ပေါ်ပါတယ်။
- API က request တိုင်းမှာ permission ကို စစ်ပြီး `SelfService` scope အပြင်က ဝန်ထမ်းကို 404 ပြန်ပါတယ်။ Mock မှာ ဘာမှ မတားပါ (security မဟုတ်)။

**List တစ်ခုချင်း:** row **၂၀** အထိ။ Add နှိပ်ရင် row အသစ်ရဲ့ ပထမ field ကို focus လုပ်ပြီး Remove နှိပ်ရင် နေရာရောက်လာတဲ့ row (မရှိရင် Add ခလုတ်) ကို focus လုပ်ပါတယ်။ Add/Remove က ဖောင်ကို "မသိမ်းရသေး" (dirty) အဖြစ် မှတ်ပါတယ်။

**Save အစဉ်:**

```
1. Employee (create ဒါမှမဟုတ် update)
2. Background — Edit: အပိုင်း ၃ ခုထဲ တစ်ခုခု ပြောင်းမှ (dirty)
                Create: row တစ်ကြောင်းကြောင်း ရှိမှ
                Read-only ဆို မပို့
3. Documents (ဖောင်ထဲမှာ ထည့်ထားတာ)
4. User account (Create သာ)
```

- **PUT က list ၃ ခုလုံးကို အစားထိုးပါတယ်:** `id` ပါတဲ့ row ကို ပြင်၊ `id` မပါတဲ့ row ကို ထည့်၊ ပို့တဲ့ထဲ မပါတော့တဲ့ row ကို ဖျက်ပါတယ် (transaction တစ်ခုတည်း)။ ကိုယ်မသိတဲ့ `id` ဆို 409။
- **Version:** List ၃ ခုလုံးအတွက် `version` တစ်ခုတည်း (ဖတ်ခဲ့တဲ့ တန်ဖိုးကို ပြန်ပို့)။ Row မရှိသေးရင် `null`။ ကြားထဲ တခြားသူ save သွားရင် 409။
- **Save အောင်ရင်:** Server ပြန်ပေးတဲ့ အစဉ်အတိုင်း (API: work experience စတင်ရက် နောက်ဆုံးက အရင်၊ qualification နှစ် နောက်ဆုံးက အရင်၊ family ထည့်ခဲ့တဲ့ အစဉ်) row တွေကို ပြန်တည်ဆောက်ပြီး `id` အသစ်နဲ့ `version` အသစ်ကို ယူပါတယ်။ ဒါကြောင့် ဖောင်ထဲက row အစဉ် ပြောင်းသွားနိုင်ပြီး ဆက်ပြီး save ထပ်လုပ်လို့ ရပါတယ်။
- **Activity:** `Employee background "EMP001" updated` (ဝန်ထမ်းကုဒ်ပဲ၊ နာမည်/row မပါ)။

**Background save မအောင်ရင်:**

| | ဖြစ်ပုံ |
| --- | --- |
| **Create** | Employee ကို သိမ်းပြီးသား။ Save က မကျပါ: documents နဲ့ user account ဆက်လုပ်ပြီး ဝန်ထမ်းရဲ့ profile ကို သွားကာ error toast တစ်ခုတည်းနဲ့ `"Employee "<name>" created, but the family, work experience and qualifications were not saved: <message> Add them by editing the employee."` ပြပါတယ် (account မအောင်ရင်လည်း အဲဒီ toast ထဲမှာ ထည့်ပြော)။ |
| **Edit** | ဖောင်မှာ ဆက်ရှိပြီး ထိပ်မှာ `"The employee details were saved, but the background was not. <message>"` ပြပါတယ်။ Field error (`family.0.name` စသဖြင့်) ကို သက်ဆိုင်ရာ row ရဲ့ field အောက်မှာ ပြပါတယ်။ ဖောင်ထဲမှာ ထည့်ထားတဲ့ **documents ကိုလည်း မထည့်ရသေးပါ** (background step မှာ ရပ်သွားလို့)။ ပြင်ပြီး ပြန် save ရပါတယ်။ |

- "Dependent" က မှတ်တမ်းသက်သက်ပါ၊ payroll မှာ မသုံးပါ။
- ဝန်ထမ်းကို ဖျက်ရင် background row တွေကိုပါ ဖျက်ပါတယ် (API: `ON DELETE CASCADE`၊ mock: `removeForEmployee`)။

### Profile tab ၈ ခု

| Tab | ဘာပြလဲ | Permission |
| --- | --- | --- |
| Overview | အခြေခံ data | ကိုယ်ရေးနဲ့ bank အပိုင်းက `ViewSensitive` / `ViewBank` (`ViewBank` မရှိရင် account ရှိမရှိ note လည်း မပြ) |
| Employment | အလုပ်အကိုင်၊ shift | — |
| Background | Family၊ work experience၊ qualifications (ကြည့်ရုံ၊ list တစ်ခုစီ ဇယားတစ်ခု) | `ViewSensitive` |
| Documents | စာရွက်စာတမ်း | `ViewSensitive` |
| History | အထက်က history | `employees:View` |
| Attendance | Attendance records | `attendance:View` |
| Leave | Balance နဲ့ applications | `leave:View` |
| Salary | Salary summary | `payroll:View` |

Do-not-rehire section က tab တွေရဲ့ အပေါ်မှာ ရှိပါတယ် (section 8)။

### Employee document ဖောင်

- **Permission:** ကြည့်ဖို့ `employees:ViewSensitive`၊ ထည့်/ပြင်ဖို့ `EditSensitive` လိုပါတယ်။
- **Type:** National ID, Passport, Resume, Offer Letter, Employment Contract, Certificate, Work Permit, Medical Report, Other
- **File ကို မသိမ်းပါ။** Title, file name, upload date နဲ့ expiry (optional) ကိုပဲ သိမ်းပါတယ်။
- File type (PDF, DOC/DOCX, PNG, JPG) နဲ့ 5 MB limit ကို **UI မှာပဲ** စစ်ပါတယ်။
- Upload date က အနာဂတ် မဖြစ်ရပါ။ Expiry က upload date နောက်မှာ ဖြစ်ရမယ်ဆိုတဲ့ rule မရှိပါ။
- Expiry ကို "in N days" / "today" / "expired" လို့ ပြပါတယ်။ "မကြာခင် ကုန်မယ်" သတိပေးချက် မရှိပါ။
- Activity log မှာ title ပဲ ပါပါတယ်။ File name မပါပါ။

### Exit (ဝန်ထမ်း ထွက်ခြင်း)

```
Edit > Status = Resigned/Terminated + Exit date
   │  (UI က exit command ကို ခေါ်ပါတယ်)
   ▼
စစ်: exit date ≥ joining date (အနာဂတ် ရက်လည်း ရ)
     ကိုယ့် exit ကို ကိုယ် မလုပ်ရ    "You cannot record your own exit."
     HR Admin ကို non-admin က exit မလုပ်ရ
     နောက်ဆုံး active HR Admin ကို exit မလုပ်ရ
   ▼
Transaction တစ်ခုတည်းမှာ:
  • Status + Exit date + History "Exit"
  • User account → Inactive, security stamp ပြောင်း → ဖွင့်ထားတဲ့ session ကုန်
```

**Exit ရဲ့ နောက်ဆက်တွဲ** (filter သာ ဖြစ်ပြီး record ဟောင်းကို မဖျက်ပါ):

| Module | ဘာဖြစ်လဲ |
| --- | --- |
| Sign-in | ဝင်လို့ မရ။ Account ကို ပြန် Activate လုပ်လို့လည်း မရ |
| Attendance | Check in မရ: "This employee has left and cannot record attendance." |
| Payroll | Exit date အထိပဲ လစာ တွက် (proration) |
| KPI | KPI အသစ် assign မရ။ ရှိပြီးသား scorecard ကျန်နေ |
| Recruitment | Hiring manager / interviewer လုပ်လို့ မရ |
| Leave | Rule မစစ်ပါ။ ရှိပြီးသား application တွေ **cancel မဖြစ်ပါ** |
| Do-not-rehire | Exit date ရှိမှ စာရင်းသွင်းလို့ ရ |

**Reinstate:**

- Status ကို လက်ရှိ status ပြန်ပြောင်းရင် (default Active) exit date ပျက်ပြီး "Reinstated as …" history ရပါတယ်။
- User account ကိုတော့ **အလိုအလျောက် ပြန်မဖွင့်ပါ**။ Settings > Users မှာ ကိုယ်တိုင် Activate လုပ်ရပါတယ်။

---

## 4. Attendance

### Shift ဖောင်

- **Permission:** `attendance:Edit` (create အတွက်လည်း Edit ပဲ)
- **Field နဲ့ rule:**
  - Code (မထပ်ရ)၊ Name၊ Start၊ End၊ Break၊ Grace၊ Working days၊ Colour (`#rrggbb`)
  - End နဲ့ Start တူလို့ မရပါ: "End time must be different from the start time."
  - **Night shift toggle မရှိတော့ပါ။** End က Start ထက် စောရင် (End < Start) UI က **overnight shift** (နောက်နေ့မှ ဆင်း) လို့ အလိုလို သတ်မှတ်ပြီး `isNightShift` ကို ပို့ပါတယ်။ Form မှာ "Overnight · ends next day" လို့ ပြပြီး list မှာ "Overnight" နဲ့ "+1 day" ပြပါတယ်။
  - API က `isNightShift` ကို ဆက်သိမ်းပြီး ဆက်စစ်ပါတယ်။ API ကို တိုက်ရိုက် ခေါ်ပြီး flag မပါဘဲ End ≤ Start ပို့ရင် "Must be after the start time (or mark the shift as a night shift)." ပြန်ရပါတယ်။
  - Working days အနည်းဆုံး ၁ ရက် ရွေးရပါမယ်: "Choose at least one day."
- **Grace ဆိုတာ:**
  - Start + grace ကျော်မှ Late ဖြစ်ပါတယ်။
  - Late ဖြစ်ပြီဆိုရင် late minutes ကို **start ကနေ** တွက်ပါတယ်။ Grace ကုန်တဲ့အချိန်ကနေ မတွက်ပါ။
  - ဥပမာ: 08:00 shift၊ grace 10 မိနစ်
    - 08:09 ရောက်ရင် Present ပါ။
    - 08:11 ရောက်ရင် Late ဖြစ်ပြီး **11 မိနစ်** late ပါ။
- **Inactive shift:** UI dropdown ကပဲ ဖျောက်ထားပါတယ်။ Server က status ကို မစစ်ပါ။
- **Delete:** ဝန်ထမ်း assign ထားရင်၊ shift timeline row (အတိတ်၊ လက်ရှိ၊ schedule လုပ်ထား) က ကိုးကားရင်၊ rotation pattern ရဲ့ step တစ်ခုက သုံးထားရင် ဒါမှမဟုတ် attendance record က သုံးထားရင် ဖျက်မရပါ (409၊ "... used by N rotation pattern(s)" စသည်)။ Deactivate လုပ်ပါ။

### Rotation pattern ဖောင်

Attendance > Setup > **Rotation Patterns** (`/attendance/rotation-patterns`)။ Shift တွေကို အလှည့်ကျ ပြောင်းဆင်းရတဲ့ ဝန်ထမ်းအတွက် **ထပ်ခါထပ်ခါ လည်နေတဲ့ cycle** တစ်ခုပါ။ ဥပမာ `7A7B` (Warehouse Morning ၇ ရက်၊ ပြီးရင် Warehouse Evening ၇ ရက်၊ cycle 14 ရက်)၊ `4ON2OFF` (shift ၄ ရက်၊ ပြီးရင် Off ၂ ရက်၊ cycle 6 ရက်)။

- **Permission:** ကြည့်ဖို့ `attendance:View`၊ Add / Edit / Copy / Activate / Deactivate ဖို့ `attendance:Edit` (create အတွက်လည်း Edit ပဲ၊ Shift နဲ့ တူ)၊ ဖျက်ဖို့ `attendance:Delete`။
- **Field နဲ့ rule:**
  - **Code:** 1–20 လုံး၊ A–Z၊ 0–9 နဲ့ `-` ပဲ၊ စာလုံး ဒါမှမဟုတ် ဂဏန်းနဲ့ စ၊ မထပ်ရ: "This code is already used."
  - **Name:** မဖြည့်မနေရ၊ 60 လုံးအထိ။
  - **Colour:** swatch ထဲက ရွေး (`#rrggbb`)။ API ကို တိုက်ရိုက် မှားပို့ရင် "Use a colour like #3f6fd8."
  - **Active toggle:** Active pattern ကိုပဲ ဝန်ထမ်းကို assign လုပ်လို့ရပါတယ်။
  - **Steps:** step တစ်ခုစီက **Shift တစ်ခု ဒါမှမဟုတ် "Off (day off)"** + **ရက်အရေအတွက် (1–90)** ပါ။ Add step၊ Remove၊ ↑ ↓ (အစဉ်ရွှေ့) လုပ်လို့ရပါတယ်။ Step ရဲ့ အစဉ် (sequence) က list ထဲက နေရာပါ (1 ကစ)။
    - Step 1–366 ခု: "A cycle can have at most 366 steps."၊ cycle တစ်ခုလုံး 366 ရက်အထိ: "A cycle can be at most 366 days."
    - Step တစ်ခုစီ 1–90 ရက်: "Each step lasts 1 to 90 days." (days field အောက်မှာ "Days must be between 1 and 90.")
    - Step rule တွေကို API (`RotationPattern.Validate`) အစဉ်အတိုင်း စစ်ပြီး `steps` message **တစ်ခုပဲ** ပြပါတယ်။ Form၊ mock နဲ့ API က message တူပါတယ်။
    - Shift ပါတဲ့ step အနည်းဆုံး ၁ ခု ရှိရမယ် (Off ချည်းပဲ မရ): "Add at least one working step."
    - Step ရဲ့ shift က ရှိပြီး **Active** ဖြစ်ရမယ်: "Choose an active shift." (Inactive shift ကို dropdown မှာ "(inactive)" နဲ့ ပြပြီး ရွေးလို့ မရပါ)
  - Header မှာ "Cycle: N days" (step ရက်ပေါင်း) ကို တိုက်ရိုက် ပြပါတယ်။
- **4-week preview:** Monday ကစတဲ့ ၄ ပတ်စာ ဇယားမှာ ရက်တိုင်းရဲ့ shift code ဒါမှမဟုတ် "Off" ကို shift အရောင်နဲ့ ပြပါတယ်။ "Cycle starts" (preview အတွက်ပဲ၊ default ဒီနေ့) ရက်ကို outline နဲ့ ပြပြီး အဲဒီနေ့က cycle ရဲ့ day 1 ပါ။ ဒီရက်ကို မသိမ်းပါ။ ဝန်ထမ်းတစ်ယောက်ချင်းရဲ့ တကယ့် cycle start ကို Shift assignment မှာ သတ်မှတ်ပါတယ်။ Preview က schedule နဲ့ attendance rule တွေ သုံးတဲ့ resolver တစ်ခုတည်းနဲ့ တွက်တာပါ။
- **In use (သုံးနေပြီ):** shift timeline row (အတိတ်၊ လက်ရှိ၊ schedule လုပ်ထား) တစ်ခုခုက pattern ကို ကိုးကားရင် "In use" (🔒) ဖြစ်ပါတယ်။
  - **Step တွေကို ပြင်လို့ မရတော့ပါ။** Form မှာ step တွေကို read-only ပြပြီး "This pattern is in use, so its steps cannot change. Copy it to make a changed version; the name, colour and status can still change here." နဲ့ **Copy** ခလုတ် ပြပါတယ်။ API ကို တိုက်ရိုက် ပြင်ရင် 409 "The steps of a rotation pattern in use cannot change. Copy the pattern instead."။ Database trigger `att.TR_RotationPatternStep_InUseIsFixed` ကလည်း ထပ်ကာထားပါတယ်။
  - Code၊ Name၊ Colour၊ Status ကိုတော့ ပြင်လို့ရပါတယ်။ Step မပြောင်းရင် shift active ဖြစ်မဖြစ် ထပ်မစစ်ပါ (shift ကို နောက်မှ deactivate လုပ်ထားလည်း နာမည်ပြောင်းလို့ရ)။
  - **ဖျက်မရပါ:** 409 "This rotation pattern is in use and cannot be deleted. Deactivate it instead." (menu ထဲမှာ "Delete (in use)" disabled)။
- **Copy:** pattern အသစ်ကို step အတူတူ၊ code နောက်မှာ `-2` (ယူပြီးသားဆို `-3`…၊ 20 လုံးထဲ ဆံ့အောင် ဖြတ်)၊ name နောက်မှာ " (copy)" နဲ့ ဖွင့်ပေးပါတယ်။ Save မှ ဖန်တီးပါတယ်။
- **Activate / Deactivate:** list ရဲ့ menu ကနေ status ပဲ ပြောင်းပါတယ် (API: `POST /api/rotation-patterns/{id}/activate`၊ `/deactivate`)။ Inactive pattern ကို assign အသစ် မလုပ်ရတော့ပေမဲ့ သုံးနေတဲ့ ဝန်ထမ်းတွေက ဆက်လည်ပါတယ်။ Schedule လုပ်ထားတဲ့ row လည်း ရက်ရောက်ရင် apply ဖြစ်ပါတယ်။
- **Rotation က ဘာကို ဆုံးဖြတ်လဲ:** rotation ပေါ်ရှိနေရင် **cycle ကပဲ အလုပ်ရက်ကို ဆုံးဖြတ်ပါတယ်**။ Shift ပါတဲ့ step ဆို ဘယ်နေ့ (စနေ/တနင်္ဂနွေ ပါ) ဖြစ်ဖြစ် အလုပ်ရက်ပါ။ Shift ရဲ့ Working days ကို မကြည့်ပါ။ Off step ဆို နားရက်ပါ။ Calendar status က **Weekend** (status အသစ် မရှိ)။ Company ရဲ့ **Holiday က အမြဲ ဦးစားပေး**ပါတယ်။
- **Activity log (API):** `Rotation pattern "Two-week day/evening" created` / `updated` / `activated` / `deactivated` / `deleted` (category `attendance`)။ Assign လုပ်ရင် assign တစ်ကြိမ်ကို entry တစ်ခု: `Rotation "Two-week day/evening" assigned to EMP012, EMP013 from 2027-01-04` (ဒီနေ့ဆို `from today`၊ code ၁၀ ခုထိ ပြပြီး ကျန်တာကို "and N more"၊ cycle start မပါ)။ Fixed shift ဆို `Shift "<name>" assigned to … from …`။ Mock ကလည်း စာသား အတူတူ ရေးပါတယ်။

### Shift assignment / Work schedules

Attendance > Setup > **Shift Assignment** (`/attendance/shift-assignment`)။ Contract: `api/README.md` "Shift assignments (effective-dated)" နဲ့ "Shift rotations"။

- **Shift timeline (`att.EmployeeShiftAssignment`):** ဝန်ထမ်းတစ်ယောက်ရဲ့ shift ကို **စမယ့်ရက် (EffectiveFrom)** နဲ့ row တွေအဖြစ် သိမ်းပါတယ် (history ရှိ)။ Row အမျိုးအစား ၃ ခု:

  | Kind | ShiftId | RotationPatternId | RotationAnchorDate |
  | --- | --- | --- | --- |
  | Fixed | ရှိ | NULL | NULL |
  | Rotation | NULL | ရှိ | ရှိ (EffectiveFrom ထက် မနောက်ရ) |
  | Removed ("ဒီရက်ကစ shift မရှိ") | NULL | NULL | NULL |

  `ShiftId` တစ်ခုတည်းကို ကြည့်ပြီး row အမျိုးအစား မဆုံးဖြတ်ရပါ။
- **Permission:** `employees:Edit` (ဝန်ထမ်းရဲ့ shift ကို ပြောင်းတာမို့)။ API: `POST /api/employees/shift-assignments`။
- **Bulk assign bar:** ဝန်ထမ်းရွေးပြီး (page အများကြီး ကျော်ရွေးရ၊ 200 ယောက်အထိ):
  1. **Assign: Shift / Rotation** toggle ကို ရွေးပါ။
  2. **Shift** ဆို Active shift တစ်ခု၊ **Rotation** ဆို Active rotation pattern တစ်ခု ("7A7B · Two-week day/evening (14 days)" ပုံစံ၊ ရွေးပြီးရင် "WH-AM 7d · WH-PM 7d" လို step အကျဉ်း ပြ)။
  3. **Rotation ဆိုရင် Cycle starts (anchor):** cycle ရဲ့ step 1 ကျမယ့်ရက်ပါ။
     - **ဗလာထားရင် Starts on ရက်ကို ယူပါတယ်** (hint: "Empty: the start date is day 1")။
     - **ရှိပြီးသား cycle ကို ဆက်ထိန်း:** ရွေးထားတဲ့ ဝန်ထမ်းအားလုံးက ရွေးတဲ့ pattern ပေါ်မှာ (ဒါမှမဟုတ် schedule လုပ်ထား) ရှိပြီး cycle start တစ်ခုတည်း မျှသုံးနေရင် အဲဒီ cycle start ကို ကြိုဖြည့်ပေးပါတယ် (Starts on မတိုင်ခင် ရနိုင်တဲ့ နောက်ဆုံးရက်ဆီ cycle အပြည့်အလိုက် ရွှေ့)၊ hint "Keeps the current cycle"။ ဒါကြောင့် pattern တူတူ ပြန် assign လုပ်ရင် phase မပြောင်းဘဲ Skipped ဖြစ်ပါတယ် (cycle ပြန်မစ)။ Server/mock ရဲ့ default (ဗလာ = Starts on) ကတော့ မပြောင်းပါ။
     - Starts on ထက် **မနောက်ရ**: "The cycle start cannot be after the start date."
     - Starts on မတိုင်ခင် **366 ရက်အထိ** စောလို့ရ: "The cycle start can be at most 366 days before the start date."
     - ဘာအတွက်လဲ: pattern တစ်ခုတည်းကို အဖွဲ့ ၂ ဖွဲ့က **phase မတူဘဲ** လည်စေဖို့။ ဥပမာ `7A7B` ကို Starts on `2027-01-04` နဲ့ အဖွဲ့ A ကို cycle start ဗလာ (= 2027-01-04)၊ အဖွဲ့ B ကို `2026-12-28` ထားရင် 2027-01-04 ပတ်မှာ A က Morning၊ B က Evening ဆင်းပြီး နောက်တစ်ပတ် ပြောင်းပြန်ဖြစ်ပါတယ်။
  4. **Starts on:** ဒီနေ့ကနေ ၁ နှစ် (365 ရက်) အထိ: "The start date cannot be before today." / "The start date cannot be more than a year ahead."
- **Request rule (API):**
  - Shift နဲ့ rotation **တစ်ခုပဲ** ပို့ရမယ်: "Choose a shift or a rotation." (`shiftId` မှာ)
  - Pattern က ရှိပြီး Active ဖြစ်ရမယ်: "Choose an active rotation." (`rotationPatternId`)
  - Cycle start ကို rotation မှာပဲ ပို့ရ: "Only a rotation has a cycle start." (`rotationAnchorDate`)
  - All or nothing: ဝန်ထမ်း၊ shift၊ pattern၊ ရက် တစ်ခုမှားရင် တစ်ခုမှ မသိမ်းပါ။
- **Outcome ၃ မျိုး:**
  - **Assigned:** Starts on = ဒီနေ့။ ချက်ချင်း သက်ရောက်ပြီး ဒီနေ့ row ရေးပါတယ်။
  - **Scheduled:** နောက်ရက်။ ဝန်ထမ်းတစ်ယောက်မှာ schedule row **အများကြီး** ရှိလို့ရပါတယ် (ရက်တစ်ရက်ကို တစ်ခု)။ တစ်ခုစီက နောက်တစ်ခု စတဲ့အထိ သက်ရောက်ပါတယ်။ အသစ်က **စမယ့်ရက်တူတဲ့ row ကိုပဲ** အစားထိုးပါတယ်။ Since column မှာ အကုန်ပြပြီး move ဘေးက × နဲ့ တစ်ခုချင်း cancel လုပ်လို့ရပါတယ်။ ရက်ရောက်ရင် API ရဲ့ background job (activator) က apply လုပ်ပါတယ်။
  - **Skipped:** ဘာမှ မပြောင်းဘူး ဆိုရင် (အဲဒီရက်မှာ အဲဒီ target က သက်ရောက်ပြီးသား၊ ရှေ့က schedule row ကြောင့်ပဲဖြစ်ဖြစ်)။ အဲဒီရက်မှာပဲ စမယ့် တခြား move ရှိရင်တော့ ဒီ move ကို cancel လုပ်ပြီး Assigned ဖြစ်ပါတယ်။ "တူတယ်" ဆိုတာ **row အမျိုးအစား၊ shift၊ pattern၊ cycle start အကုန်** တူမှပါ (`ShiftId` တစ်ခုတည်း မဟုတ်)။ ဥပမာ rotation ပေါ်က ဝန်ထမ်းကို သူ့ representative shift နဲ့ fixed assign လုပ်ရင် Skipped မဟုတ်ဘဲ ပြောင်းပါတယ်။
- **Representative shift (`Employee.ShiftId`):** rotation ပေါ်ရောက်ရင် ဝန်ထမ်း record ရဲ့ `ShiftId` ကို **pattern ရဲ့ ပထမ working step ရဲ့ shift** နဲ့ row apply လုပ်တဲ့အချိန် (ဒီနေ့ ဒါမှမဟုတ် activator) **တစ်ကြိမ်ပဲ** ထည့်ပါတယ်။ နေ့တိုင်း မပြောင်းပါ။ **"ဒီနေ့ ဆင်းရမယ့် shift" မဟုတ်ပါ။** Shift card ရဲ့ count၊ employee form၊ Excel module တွေက ဒါကို ဖတ်ပါတယ်။
- **Rotation ဘယ်တော့ ဆုံးလဲ:** end date မရှိပါ။ **နောက် timeline row စတဲ့နေ့** မှပဲ ဆုံးပါတယ်။
  - Employee form ဒါမှမဟုတ် Excel import က shift ကို **ပြောင်းလိုက်ရင်** rotation ကို **ဒီနေ့ကစ** fixed row နဲ့ ဆုံးစေပါတယ်။ Schedule လုပ်ထားတဲ့ move တွေက ကျန်ပြီး သူတို့ရက်မှာ ဆက် သက်ရောက်ပါတယ်။
  - Form ကို shift မပြောင်းဘဲ save လုပ်ရင် (representative shift အတိုင်း) rotation ဆက်ရှိပါတယ်။
  - Row ရဲ့ Change / Assign menu က fixed shift ပဲ ပေးပါတယ် (ဒီနေ့ကစ)။ Rotation ပေါ်က ဝန်ထမ်းကို ဘယ် shift ရွေးရွေး (representative shift ပါ) rotation ဆုံးပါတယ်။
  - Exit လုပ်ရင် schedule row (rotation ဖြစ်ဖြစ် fixed ဖြစ်ဖြစ်) အားလုံးကို ဖျက်ပါတယ်။
- **List မှာ ပြပုံ:** Current shift column မှာ rotation ဆို pattern code + name (sync icon) နဲ့ "Rotation, cycle from {date}"၊ Since column အောက်မှာ "Moves to rotation 7A7B · … on {date} (cycle from {date})"။
- Attendance record တစ်ခုက ဖွင့်တုန်းက shift ကို မှတ်ထားပါတယ်။ ဒါကြောင့် shift ပြောင်းလိုက်ရင် ရက်ဟောင်းတွေကို ပြန်မတွက်ပါ။
- **ရက်တစ်ရက်ရဲ့ shift ကို ဘယ်လို တွက်လဲ (resolver):** per-day row မသိမ်းပါ။ API domain (`ShiftSchedule.DayOn`) နဲ့ UI utility (`core/utilities/shift-rotation.ts`) က rule တူတူ တွက်ပါတယ်:
  1. Row = EffectiveFrom ≤ ထိုရက် ဖြစ်တဲ့ နောက်ဆုံး row (apply ပြီး ဒါမှမဟုတ် schedule ထား၊ ရက်တူရင် Id ကြီးတာ)။
  2. Row မရှိ: ဝန်ထမ်းရဲ့ လက်ရှိ shift + သူ့ working days (shift မရှိရင် business weekend မဟုတ်တဲ့နေ့)။
  3. Fixed: row ရဲ့ shift + working days။ Removed: shift မရှိ။
  4. Rotation: L = step ရက်ပေါင်း၊ i = ((ထိုရက် − anchor) mod L + L) mod L၊ step တွေကို အစဉ်လိုက် နုတ်သွားပြီး ကျတဲ့ step ကို ယူ။ Shift step ဆို အလုပ်ရက် (ဘယ်နေ့ဖြစ်ဖြစ်)၊ Off step ဆို နားရက်။
  5. Holiday ကို နောက်က consumer တွေက အရင်လိုပဲ အနိုင်ပေးပါတယ်။
  - ဥပမာ `7A7B`၊ anchor `2027-01-04`: 2027-01-04 (Mon) A၊ 2027-01-10 (Sun) A (အလုပ်ရက်)၊ 2027-01-11 (Mon) B၊ 2027-01-18 (Mon) A။ Anchor `2026-12-28` ဆို 2027-01-11 က A၊ 2027-01-18 က B။
- **Work schedule မှာ ရက်တစ်ရက်ကို ပြတဲ့ ဦးစားပေးအစဉ်:**
  1. Holiday
  2. Approved leave ("On leave")
  3. Rotation ရဲ့ Off step ဆို "Off"
  4. Shift working day ဆိုရင် shift time (rotation working step ဆို ဘယ်နေ့ဖြစ်ဖြစ်)
  5. ကျန်တာ "Off"၊ shift မရှိရင် "No shift"

### Holiday Calendar ဖောင်

- **Permission:** `attendance:Edit` / `attendance:Delete`
- **Field:** Date, Name, Type (Public / Company)
  - ခွင့်ရက်နဲ့ working days တွက်ရာမှာ type မကွာပါ။ **Overtime ရဲ့ ရက်အမျိုးအစား** (Public holiday / Company holiday) ကို type က ဆုံးဖြတ်ပြီး overtime policy က နှုန်းခွဲနိုင်ပါတယ် (section 6)။
  - Company/branch scope မရှိပါ။ **လူတိုင်းကို သက်ရောက်ပါတယ်**။
- ရက်တစ်ရက်မှာ holiday တစ်ခုပဲ ရှိရပါမယ်: "A holiday already exists on 2027-03-20."
- **Holiday ထည့်လိုက်ရင်:**
  - **Attendance:** အဲဒီရက် check in လုပ်ရင် Present + "Worked on a holiday" ဖြစ်ပါတယ်။ Late/early က 0 ပါ။ Overview မှာ scheduled ထဲ မထည့်ပါ။
  - **Leave:** ခွင့်ရက် တွက်ရင် နုတ်ပါတယ် (5 ရက် → 4 ရက်)။
  - **Payroll:** Working days ထဲက နုတ်ပါတယ်။

### Check In / Out

```
Check In နှိပ်
  ├─ ကိုယ့် record ပဲ    "You can only record your own attendance."
  ├─ ထွက်ပြီးသားလူ မရ   "This employee has left and cannot record attendance."
  ├─ Shift မရှိသေးရင်     "No shift exists yet. Create a shift before recording attendance."
  ├─ Whole-day leave approved ရှိရင်  "You are on approved leave on this day."
  │     (Half-day leave ဆိုရင် check in လုပ်လို့ ရပါတယ်)
  ├─ တစ်ရက် တစ်ကြိမ်    "Already checked in at 08:05."
  ▼
အချိန်ကို **server နာရီ**နဲ့ ယူပါတယ် (browser နာရီ မဟုတ်ပါ)
Status: start + grace ကျော်ရင် Late ("Late arrival")၊ မကျော်ရင် Present
```

**Check out လုပ်ရင် တွက်ပုံ:**

```
gross = check-out − check-in
gross − break < 240 မိနစ် (4 နာရီ)  → Half Day  (break မနုတ်၊ early leave 0)
မဟုတ်ရင်                         → worked = gross − break
early leave = shift end မတိုင်ခင် ထွက်တဲ့ မိနစ်
overtime minutes = shift end ကျော်တဲ့ မိနစ် (ထိုရက် overtime policy ရဲ့ punch threshold ကျော်မှ မှတ်၊ Default 30)
```

- **"Weekend" ဆိုတာ:** စနေ/တနင်္ဂနွေ မဟုတ်ပါ။ **ဝန်ထမ်းရဲ့ shift working days အပြင်က ရက်**ပါ။ အဲဒီရက် ဆင်းရင် Present + "Worked on a weekend" ဖြစ်ပါတယ်။
  - **Rotation ပေါ်ဆိုရင်** ထိုရက်ရဲ့ step က ဆုံးဖြတ်ပါတယ်: **Off step = Weekend** (late/early မရှိ)၊ working step ဆို ဘယ်နေ့ဖြစ်ဖြစ် ပုံမှန်အလုပ်ရက်ပါ။ Off ရက်မှာ check in ရင် record ရဲ့ shift rule အတွက် representative shift (`Employee.ShiftId`) ကို သုံးပါတယ်။
  - Check In / Out screen ရဲ့ "Not a scheduled day." စာကြောင်းက representative shift ရဲ့ working days ကိုပဲ ကြည့်ပါတယ် (rotation ကို မကြည့်သေး)။ Record ရဲ့ status ကိုတော့ server က rotation အတိုင်း ဆုံးဖြတ်ပါတယ်။
- **Night shift:** ဒီနေ့ record မရှိဘဲ check out လုပ်ရင် မနေ့က ဖွင့်ထားတဲ့ night shift record ကို ပိတ်ပါတယ်။ Shift က စတဲ့နေ့ရဲ့ ဟာပါ: သန်းခေါင်ကျော်ပြီး **မနေ့ရဲ့ (resolver နဲ့ တွက်ထားတဲ့) shift** မဆုံးခင် check in ရင် မနေ့ record ပါ (rotation ရဲ့ night step ဆိုလည်း)။
- **Absent နဲ့ On Leave:** Check in က ဒီ status ၂ ခုကို ဘယ်တော့မှ မရေးပါ။ Overview က record မရှိတဲ့ ရက်တွေအတွက် ပြတဲ့အချိန်မှာ တွက်ပြတာပါ။
- **Location check (geofence):** ဝန်ထမ်းရဲ့ **ကိုယ်ပိုင် branch** က ဆုံးဖြတ်ပါတယ် (reference: [modules/geofence.md](modules/geofence.md))။
  - `Off`: position ကို မဖတ်၊ မသိမ်းပါ။ Screen က browser ကို location မမေးပါ။
  - `Monitor`: position ကို စစ်ပြီး log ရေးပါတယ်။ ဘယ်သူ့ကိုမှ မငြင်းပါ။
  - `Enforce`: Check in ကို **mobile app** ကနေပဲ၊ site တစ်ခုရဲ့ radius အတွင်းမှာပဲ လက်ခံပါတယ်။ Web က check in ဆိုရင် "Check-in at your branch needs the mobile app." (screen မှာ Check in ခလုတ် မပေါ်ပါ)။ Radius အပြင်: "You are about 420 m from Yangon Head Office. Check-in is allowed within 150 m."။ Accuracy 100 m ထက် ဆိုးရင်၊ simulated location ဆိုရင်လည်း ငြင်းပါတယ်။
  - Site = ကိုယ့် branch + company တူတဲ့ active branch တွေထဲက check ဖွင့်ထားတာ။
  - **Check out ကို ဘယ်တော့မှ မငြင်းပါ** (log ပဲ ရေး)။ ငြင်းခံရတဲ့ check in ကိုလည်း log ရေးပါတယ်၊ record မပြောင်းပါ။
  - Log (`att.PunchLocation`) ကို **Attendance > Location Log** မှာ HR (`attendance:Approve` + `employees:Edit`) ပဲ ကြည့်လို့ရပါတယ်။ ရက် ၉၀ ကျော်ရင် server က ဖျက်ပါတယ်။
  - Mock (demo) က position ကို ဘယ်တော့မှ မဖတ်ပါ။ Policy က အမြဲ Off ပါ။

### Attendance adjustment ဖောင်

```
Create (Pending) ──Approve──► Approved   (record ကို ပြင်)
        │
        ├──Reject (reason လို)──► Rejected  (record မပြောင်း)
        └──Delete (Pending မှပဲ)
```

- **Permission:**
  - Create: `attendance:Create`
  - Approve/Reject: `attendance:Approve`
  - Delete: `attendance:Delete`
  - **Update မရှိပါ**။ ဖျက်ပြီး အသစ် တင်ရပါတယ်။
- **Create rule:**
  - Scope အတွင်းက ဝန်ထမ်းပဲ ရွေးလို့ရပါတယ် (Own / Team / All)။
  - ရက်က အနာဂတ် မဖြစ်ရပါ: "The date cannot be in the future."
  - အလုပ်ဝင်ရက်နဲ့ ထွက်ရက်ကြားမှာ ဖြစ်ရပါမယ်: "The employee was not employed on this date."
  - **Attendance record ရှိတဲ့ရက်:** time ဒါမှမဟုတ် status တစ်ခုခု ရိုက်ရပါမယ်: "Enter a time or choose a status."
  - **Record မရှိတဲ့ရက်** (တစ်နေ့လုံး punch မလုပ်ခဲ့ရင်):
    - Check-in ကော check-out ကော ရိုက်ရပါမယ်: "A day without an attendance record needs both a check-in and a check-out time."
    - **ဒီနေ့** ဆိုရင်တော့ check-in ပဲ လိုပါတယ် (မေ့ပြီး check in မလုပ်ခဲ့ဘဲ အလုပ်မှာ ရှိနေတုန်း): "Today has no attendance record yet: enter the check-in time."။ Approve လုပ်ရင် check-in နဲ့ record ဖွင့်ပြီး ညနေ check-out punch က ပြည့်စုံစေပါတယ်။ Approve မဖြစ်ခင် record မရှိသေးလို့ check-out punch က "Check in before checking out." နဲ့ ငြင်းပါတယ်။ နောက်ရက်မှ approve ဖြစ်ရင် check-out ကို နောက်ထပ် adjustment နဲ့ ထည့်ရပါမယ်။
    - အဲဒီရက်က approved whole-day leave မဖြစ်ရပါ: "The employee is on approved leave on this date."
    - Night shift စစ်ဖို့ အဲဒီရက်မှာ သက်ရောက်နေတဲ့ shift ကို shift timeline ကနေ ယူပါတယ်။
  - ဝန်ထမ်း + ရက် တစ်ခုမှာ Pending request တစ်ခုပဲ ရှိရပါမယ်။
- **Number:** `ADJ-NNNN` ကို database id ကနေ ပြတာပါ။ သီးသန့် column မဟုတ်ပါ။
- **Approve လုပ်ရင်:**
  1. Record ရဲ့ လက်ရှိ time နဲ့ ပြန်တိုက်စစ်ပါတယ်။ မကိုက်တော့ရင် "The requested times no longer fit the record…" ပေါ်ပါတယ်။ **Request တင်တုန်းက မရှိခဲ့တဲ့ time ကို နောက်မှ punch လုပ်ထားရင် punch ကို ယူပြီး requested time ကို လျစ်လျူရှုပါတယ်** (ဥပမာ bulk ကို ဒီနေ့အတွက် တင်ပြီးမှ ဝန်ထမ်းက 09:40 မှာ check in လုပ်ရင် 09:40 ကျန်ပါတယ်)။ ရှိပြီးသား time ကို ပြင်ဖို့ request ကတော့ ဆက်သက်ရောက်ပါတယ်။
  2. Time ကို အစားထိုးပြီး status နဲ့ minutes ကို ပြန်တွက်ပါတယ် (status ရိုက်ထားရင် အဲဒါကို ယူပါတယ်)။
  3. Request က ပြင်လိုက်တဲ့ time ရဲ့ source (`CheckInSource` / `CheckOutSource`) က **Manual** ဖြစ်ပါတယ်။ မပြင်တဲ့ time ကတော့ မူလ source (ဥပမာ Fingerprint) အတိုင်း ကျန်ပါတယ်။ Record ကို `IsAdjusted` လို့ မှတ်ပြီး remark "Adjusted (ADJ-NNNN)" ရပါတယ်။ နောက်မှ half-day leave approve ဖြစ်ရင်လည်း adjust လုပ်ပြီးသား record ကို ပြန်မတွက်ပါဘူး။
  4. Record မရှိတဲ့ရက်အတွက် request ဆိုရင် record အသစ်ကို save တစ်ခါတည်းမှာ ဖွင့်ပါတယ်။ Shift က အဲဒီရက်မှာ သက်ရောက်နေတဲ့ shift ဖြစ်ပြီး၊ ပိတ်ရက် (weekend/holiday) မှာ အလုပ်ဆင်းခဲ့ရင် Present ဖြစ်ပါတယ်။ ကြားထဲမှာ leave approve ဖြစ်သွားရင် "The employee is on approved leave on this date." နဲ့ ငြင်းပါတယ်။ Punch ကြောင့် record တစ်ပြိုင်နက် ဝင်လာရင် save ကို ငြင်းပြီး request က Pending အတိုင်း ကျန်ပါတယ် ("Attendance for this employee and day was just recorded. Reload and try again.")။
- **Bulk adjustment** (`attendance:Approve`၊ API: `POST /api/attendance-adjustments/bulk`):
  - ဝန်ထမ်း ၁ ယောက်ကနေ ၂၀၀ အထိ၊ ရက်တစ်ရက်၊ check-in/check-out (မတူရ၊ check-out က ဒီနေ့အတွက်ပဲ ကွက်လပ်ထားလို့ရ: "The check-out time can be left empty only for today.")၊ Full/Half day၊ reason။ Check-out မပါရင် check-in ရှိပြီးသား ဝန်ထမ်းကို "Already has a check-in on this date." နဲ့ ကျော်ပါတယ်။
  - Scope ထဲမှာ မပါတဲ့ ဝန်ထမ်းပါရင် ဘာမှ မသိမ်းဘဲ ငြင်းပါတယ်: "N of the selected employees were not found."
  - ဝန်ထမ်းတစ်ယောက်ချင်းစီအတွက် Pending request သီးသန့် ဖန်တီးပါတယ် (`attendance:Approve` ရှိသူက ဆုံးဖြတ်ရ)။ **ပျောက်နေတဲ့ time ကိုပဲ ဖြည့်ပါတယ်**: punch လုပ်ထားတဲ့ time ကို မပြောင်းပါ။
  - သတိ: တင်တဲ့သူကိုယ်တိုင် approve လုပ်လို့ ရနေပါသေးတယ် (ဝန်ထမ်းကိုယ်တိုင်ရဲ့ request ကိုပဲ တားထားတာ)။ FUTURE-TODO မှာ မှတ်ထားပါတယ်။
  - အောက်ပါ ဝန်ထမ်းတွေကို ကျော်ပြီး အကြောင်းပြပါတယ်: "Not employed on this date." / "On approved leave on this date." / "A pending request already exists for this date." / "Already has a check-in and a check-out on this date." / "Check-out must be after check-in for this employee's shift."
- **ရွေးပြီး approve/reject:** list မှာ ဆုံးဖြတ်ခွင့်ရှိတဲ့ Pending row တွေကို ရွေးပြီး တစ်ခါတည်း ဆုံးဖြတ်လို့ရပါတယ်။ Request တစ်ခုချင်းစီကို အစဉ်လိုက် ဆုံးဖြတ်ပြီး မအောင်မြင်တာရှိရင် အကြောင်းပြပါတယ်။
- **ကိုယ့် request ကို ကိုယ် ဆုံးဖြတ်လို့ မရပါ:** "You cannot decide your own request."
- **ဘယ်သူ approve လုပ်ရမလဲ:** Approver သတ်မှတ်ထားတာ မရှိပါ။ `attendance:Approve` ရှိပြီး scope ထဲမှာ အဲဒီ ဝန်ထမ်း ပါရင် ဆုံးဖြတ်လို့ရပါတယ်:
  - Manager က direct reports ကို ဆုံးဖြတ်နိုင်ပါတယ်။
  - HR က လူတိုင်းကို ဆုံးဖြတ်နိုင်ပါတယ်။
- တစ်ခါ ဆုံးဖြတ်ပြီးရင် ထပ်ဆုံးဖြတ်လို့ မရပါ: "This request was already approved."

### Overtime ဖောင်

- **Status flow နဲ့ permission:** Adjustment နဲ့ အတူတူပါ (Pending → Approved/Rejected၊ update မရှိ)။ Label က `OT-NNNN` ပါ။
- **Minutes** = End − Start ပါ။ သန်းခေါင်ကျော်ရင်လည်း တွက်ပါတယ်။
  - ထိုရက်ရဲ့ **overtime policy** က သတ်မှတ်တဲ့ Shortest / Longest request အတွင်း ဖြစ်ရပါမယ်။ Default policy (policy မရှိရင်လည်း) 15 မိနစ်ကနေ 12 နာရီ: "Duration must be between 15 minutes and 12 hours." တခြားကန့်သတ်ချက်ဆို "Duration must be between {n} and {m} minutes." Policy က 15–720 မိနစ်ထက် ကျယ်လို့ မရပါ။
  - `GET /api/overtime-records/limits` က form အတွက် min/max နဲ့ OT ပေးမပေးကိုပဲ ပြန်ပါတယ် (နှုန်းနဲ့ လစာ မပါ)။ OT မပေးတဲ့ ဝန်ထမ်းလည်း တင်လို့ရပြီး form က "it will not be paid" ပြပါတယ်။
- ရက်က အနာဂတ် မဖြစ်ရပါ။
- **ဝန်ထမ်း + ရက် တစ်ခုမှာ OT တစ်ခုပဲ** ရပါတယ်။ Reject ဖြစ်ထားတာ ရှိရင်တောင် ထပ်တင်လို့ မရပါ: "Overtime is already recorded for this employee on that date."
- **Shift နဲ့ မထပ်ရပါ:** မနေ့၊ ထိုရက်၊ နောက်ရက်ရဲ့ shift (shift timeline အရ) ကို စစ်ပါတယ်။ အဲဒီရက်က **ပုံမှန်အလုပ်ရက်** ဖြစ်မှ စစ်ပါတယ် (holiday နဲ့ rest day ဆို မစစ်): "Overtime cannot overlap the shift (09:00 to 18:00)."
- Attendance record ကို တင်တဲ့အချိန် **မစစ်ပါ**။
- **Payroll နဲ့ ချိတ်ပုံ:**
  - **Approved** ဖြစ်ပြီး pay period ထဲ ကျတဲ့ OT ပဲ လစာထဲ ဝင်ပါတယ်။ ဘယ်လောက်ပေးမလဲကို ထိုရက်ရဲ့ **overtime policy** က ဆုံးဖြတ်ပါတယ် (section 6)။
  - Period process လုပ်ပြီးမှ approve လုပ်တဲ့ OT ကို policy ရဲ့ late approval အတိုင်း နောက်လ run မှာ ပေး (သို့) warning ပြပါတယ်။
  - Check out ကနေ တွက်ထားတဲ့ overtime minutes ကို လစာမှာ **မသုံးပါ**။ Policy က "Approved, at most the punched time" ဆိုမှ check-in/out **အချိန်** ကို ကန့်သတ်ချက်အဖြစ် သုံးပါတယ်။

### Attendance records နဲ့ Late & early (list filter)

- **Period:** Records က **Today**၊ Late & early က **Last 14 days** နဲ့ ဖွင့်ပါတယ်။ Preset (Today၊ Last 7 / 14 / 30 days၊ This month၊ Last month) က ဒီနေ့ကနေ နောက်ပြန်ရေပြီး ဒီနေ့ထက် မကျော်ပါ။ **Custom range** ရွေးရင် ပြထားတဲ့ ရက်နဲ့ From – To calendar ပွင့်ပြီး ရွေးပြီးမှ (calendar ပိတ်မှ) list ပြောင်းပါတယ်။ View ပြောင်းရင် ဒါမှမဟုတ် Clear နှိပ်ရင် view ရဲ့ default ကို ပြန်ရောက်ပါတယ်။
- List၊ status chip / card ရေတွက်ချက်နဲ့ Excel export အားလုံး **range တစ်ခုတည်း** (`dateFrom` / `dateTo`) ကို သုံးပါတယ်။ Filter တစ်ခုခု ပြောင်းရင် page 1 ကို ပြန်ရောက်ပါတယ်။
- **Source:** record ရဲ့ check-in **ဒါမှမဟုတ်** check-out က ဒီ source နဲ့ ဖြစ်ရင် ပြပါတယ် (API `source` filter)။ Record တစ်ခုမှာ source နှစ်ခု (`CheckInSource`၊ `CheckOutSource`) ရှိပြီး punch က Web / Mobile၊ approve လုပ်တဲ့ adjustment က ပြင်တဲ့ time ကိုပဲ Manual လုပ်ပါတယ် (ADJ approve အပိုင်း ကြည့်ပါ)။ Device နဲ့ import က မချိတ်ရသေးပါ။

### Attendance overview

- **Scheduled:**
  - လက်ရှိ ဝန်ထမ်းပဲ ရေတွက်ပါတယ်။
  - အဲဒီရက်က သူ့ shift ရဲ့ working day ဖြစ်ရပါမယ် (shift timeline အရ ရက်အလိုက် တွက်၊ rotation ဆို working step ဖြစ်ရမယ်၊ Off step ဆို မရေတွက်)။
  - Holiday ဆိုရင် မရေတွက်ပါ။
- **Record ရှိရင်:** Record ထဲက status ကို ယူပါတယ်။
- **Record မရှိရင်:**
  - Whole-day leave approved ရှိရင် **On Leave**
  - မရှိရင် **Absent**
  - အနာဂတ်ရက်ဆိုရင် ဘာမှ မရေတွက်ပါ။
- **Scheduled = Present + Late + Half Day + Absent + On Leave** (ATT-35)
- **Attendance rate:** နေရာ ၂ ခုမှာ တွက်ပုံ မတူပါ။
  - **Attendance overview screen** (UI က တွက်): (Present + Late + Half Day) ÷ (Scheduled − On Leave) × 100၊ ကိန်းပြည့် percent။ ခွင့်ယူထားသူကို "ရောက်ရမယ့်သူ" ထဲ မထည့်ပါ။ ရောက်ရမယ့်သူ မရှိရင် rate မပြပါ။
  - **Dashboard နဲ့ API** (`attendanceRate`): (Present + Late + Half Day) ÷ Scheduled × 100၊ ဒသမ ၁ နေရာ (dashboard card က ကိန်းပြည့်အဖြစ် ပြ)။
  - ခွင့်ယူထားသူ ရှိတဲ့နေ့မှာ screen ၂ ခုက rate မတူဘဲ ပြပါမယ်။

---

## 5. Leave

### Leave type ဖောင်

| Field | Logic |
| --- | --- |
| Default days per year | Policy မရှိရင် ဒီရက်ကို entitlement အဖြစ် သုံးပါတယ် |
| Paid | **Unpaid ဆိုရင် payroll က လစာ ဖြတ်ပါတယ်** (section 6) |
| Document required | Submit မလုပ်ခင် document လိုပါတယ် |
| Max consecutive days | တစ်ခါတင်ရင် ဒီရက်ထက် မပိုရပါ |
| Carry forward | နှစ်ကုန်မှာ ကျန်တဲ့ရက်ကို (approved နဲ့ pending နုတ်ပြီး) **အများဆုံးရက်အထိ နောက်နှစ် balance ထဲ ပေါင်းပါတယ်** |
| Eligible gender | ကွက်လပ်ဆိုရင် လူတိုင်း ရပါတယ် |

- **"Half day allowed" flag မရှိပါ။** Type တိုင်းကို half day ယူလို့ရပါတယ်။

### Leave policy ဖောင်နဲ့ entitlement

- **Field:** Leave type + Job grade (optional) + Employment type (optional) + days per year + accrual (Upfront / Monthly) + **minimum service months**
- **Type + grade + employment type တူတဲ့ active policy တစ်ခုပဲ** ရှိရပါမယ်။
- **Entitlement တွက်ပုံ:**

```
ဝန်ထမ်းနဲ့ ကိုက်တဲ့ active policy တွေ ရှာ
  ├─ မရှိ → leave type ရဲ့ default days
  ├─ minimum service မပြည့်တာတွေ ဖယ် → တစ်ခုမှ မကျန်ရင် entitlement = 0
  └─ အကိုက်ဆုံး တစ်ခု ရွေး (grade ကိုက် 2 မှတ်၊ employment type ကိုက် 1 မှတ်၊ တူရင် ရက်များတာ)
Monthly accrual = days × (လ) ÷ 12  (ရက်ဝက် အနီးဆုံးကို ယူ)
```

- **"၃ လ မပြည့်ရင် annual leave မရ"** ဆိုတာ code ထဲက rule မဟုတ်ပါ။ Seed data ထဲက policy ရဲ့ minimum service months = 3 ကြောင့် ဖြစ်တာပါ။
- **Service ကို ဘယ်ရက်နဲ့ တွက်လဲ:**
  - ယခုနှစ် balance ဆိုရင် **ဒီနေ့** အထိ တွက်ပါတယ်။
  - တခြားနှစ် balance ဆိုရင် **အဲဒီနှစ် ဒီဇင်ဘာ ၃၁** အထိ တွက်ပါတယ်။
  - ဒါကြောင့် ဝန်ထမ်းအသစ်က နောက်နှစ်အတွက် ခွင့်တင်ရင် ရသွားနိုင်ပါတယ်။

### Leave application ဖောင်

```
New → Draft ──Submit──► Submitted ──Approve──► Approved ──Cancel (မစခင်)──► Cancelled
       │  (ပြင်/ဖျက် ရ)     │
       │                    ├──Reject (reason လို)──► Rejected
       │                    └──Cancel──► Cancelled
```

- **Permission:**
  - Create, edit, submit, cancel: `leave:Create`
  - Approve, reject: `leave:Approve`
  - Delete: `leave:Delete`
  - အားလုံး tier နဲ့ scope ချပါတယ်။ ဒါကြောင့် **တခြားသူ့ကိုယ်စား** တင်ဖို့ Team ဒါမှမဟုတ် All tier လိုပါတယ်။
- **Number `LV-{year}-{nnnn}`:**
  - Year က **ဖန်တီးတဲ့ နေ့ရဲ့ နှစ်**ပါ။ ခွင့်ရက်ရဲ့ နှစ် မဟုတ်ပါ။ ဒါကြောင့် 2027 March ခွင့်ကိုလည်း `LV-2026-…` ရပါတယ်။
  - Sequence က နှစ်တိုင်း **ပြန်မစပါ**။
- **ရက်တွက်ပုံ:**

```
Half day       = 0.5 (From = To ဖြစ်ရ: "A half day must start and end on the same date.")
ရိုးရိုး        = From..To ရက်အားလုံး − weekend − holiday
                 weekend = system config (default စနေ/တနင်္ဂနွေ)၊ shift မဟုတ်
0 ရက်ဖြစ်ရင်   "The selected dates contain no working days."
```

  ဥပမာ 2027-03-01 (တနင်္လာ) – 03-05 (သောကြာ) က 5 ရက်ပါ။ 03-03 holiday ဆိုရင် 4 ရက်ပါ။

- **Save (Create/Update) မှာ စစ်တာ:**
  - Leave type က active ဖြစ်ရပါမယ်။
  - Gender ကိုက်ရပါမယ်: "Maternity Leave is not available to this employee."
  - Joining date မတိုင်ခင် ရက် မဖြစ်ရပါ။
  - Max consecutive days မကျော်ရပါ: "Annual Leave is limited to N consecutive days."
  - **Submitted / Approved** ခွင့်နဲ့ ရက် မထပ်ရပါ: "These dates overlap LV-… (…)." Draft တွေကိုတော့ မစစ်ပါ။
  - အတိတ်ရက်ကို **တင်လို့ရပါတယ်**။
- **Submit မှာ ထပ်စစ်တာ:**
  - Overlap ကို ပြန်စစ်ပါတယ်။
  - Document required ဆိုရင် document လိုပါတယ်။
  - **Balance:** "Insufficient Annual Leave balance: 5 day(s) requested, 3 available."
  - Approve လုပ်တဲ့အချိန်မှာ balance ကို ပြန်မစစ်ပါ။
- **Draft ကိုပဲ ပြင်/ဖျက်လို့ရပါတယ်:** "Only draft applications can be changed. Cancel a submitted one instead."
- **Approve / Reject:**
  - ကိုယ့်ခွင့်ကို ကိုယ် မဆုံးဖြတ်ရပါ: "You cannot decide your own leave request." Database ကလည်း `CK_NotOwnApprover` နဲ့ ကာပါတယ်။
  - Reject မှာ reason လိုပါတယ်။ Approve remark မထည့်ရင် "Approved." ကို သုံးပါတယ်။
  - Approver သတ်မှတ်ထားတာ မရှိပါ။ Scope ထဲမှာ ပါပြီး `leave:Approve` ရှိသူ ဘယ်သူမဆို ဆုံးဖြတ်လို့ရပါတယ်။
- **Cancel:** ခွင့်စပြီးသွားရင် cancel လုပ်လို့ မရပါ: "Leave that has already started cannot be cancelled."
- **List ရဲ့ Leave dates filter:** Application ရဲ့ ရက် (Start – End) က ရွေးထားတဲ့ range နဲ့ **ထပ်ရင်** ပြပါတယ် (Excel export ရဲ့ `dateFrom` / `dateTo` နဲ့ rule တူ)။ `leave:Approve` ရှိသူက **Today** နဲ့ ဖွင့်ပြီး ကျန်သူနဲ့ leave balances က `?q=` link က **All dates** နဲ့ ဖွင့်ပါတယ်။ Tab count တွေက range ထဲက application တွေကိုပဲ ရေပါတယ်။ Save လုပ်လိုက်တဲ့ application က range အပြင်ကျရင် All dates ကို ပြောင်းပြီး ဆက်မြင်ရပါတယ်။ Approvals queue မှာ ရက် filter မရှိပါ။

### Leave balance (database မှာ မသိမ်းပါ၊ ကြည့်တိုင်း တွက်ပါတယ်)

```
Taken     = Approved ရက်
Pending   = Submitted ရက်
Available = Entitled − Taken − Pending  (0 အောက် မဆင်း)
Application တစ်ခုလုံးကို **StartDate ရဲ့ နှစ်**မှာ ရေတွက်ပါတယ်
```

| Action | Pending | Taken | Available |
| --- | --- | --- | --- |
| Submit | တိုး | — | **လျော့** |
| Approve | Taken ကို ရွှေ့ | တိုး | မပြောင်း |
| Reject / Cancel | ပြန်ထုတ် | — | ပြန်တိုး |

> ဒါကြောင့် 2027 March ခွင့်ကို 2026 မှာ တင်ပေမယ့် **2027 balance** မှာ ပေါ်ပါတယ် (LV-E29)။

### တခြား module နဲ့ ချိတ်ပုံ

- **Leave Calendar:**
  - Approved ခွင့်ကို ပြပါတယ်။ Submitted ကိုလည်း default အနေနဲ့ ပြပါတယ်။
  - Weekend နဲ့ holiday ကိုလည်း ပြပါတယ်။
- **Attendance:**
  - Approve လုပ်တာက attendance record **မရေးပါ**။
  - Whole-day approved ခွင့်ရှိတဲ့ရက်မှာ check in လုပ်လို့ မရပါ။ Overview က On Leave လို့ ပြပါတယ်။
- **Payroll:**
  - **Unpaid** type ရဲ့ approved ခွင့်ကိုပဲ "UL" deduction အဖြစ် ဖြတ်ပါတယ်။
  - Pay period ထဲ ကျတဲ့ ရက်ကိုပဲ တွက်ပါတယ် (section 6)။

---

## 6. Payroll

### Salary component ဖောင်

- **Permission:**
  - Create: `payroll:Create`
  - Edit, activate/deactivate, delete: `payroll:Edit` (Delete permission သီးသန့် မရှိပါ)
- **Field:**
  - Type: **Earning** / **Deduction**
  - Calculation: **Fixed** / **PercentOfBasic** / **PercentOfGross**
  - Value:
    - 0 ထက် ကြီးရပါမယ်: "Must be greater than 0."
    - Percentage ဆိုရင် 100 ထက် မကျော်ရပါ: "Enter a percentage up to 100."
- **Taxable field မရှိပါ။** Tax ကို component တစ်ခု (ဥပမာ `TAX`) အဖြစ်ပဲ ဖြတ်ပါတယ်။ Tax logic သီးသန့် မရှိပါ။
- **Inactive** component ကို payslip တွက်တဲ့အခါ ကျော်ပါတယ်။
- Structure ဒါမှမဟုတ် overtime policy တစ်ခုခုက သုံးနေရင် ဖျက်လို့ မရပါ။
- Earning မှာ `PercentOfGross` ရွေးထားရင်လည်း basic ရဲ့ % အဖြစ်ပဲ တွက်ပါတယ်။

### Salary structure ဖောင်

- Component **၁ ခုကနေ ၅၀ ခု**အထိ ထည့်ရပါမယ်။ တစ်ခုကို တစ်ကြိမ်ပဲ ထည့်ရပါမယ်: "Choose each component once."
- **Earning အနည်းဆုံး ၁ ခု** ပါရပါမယ်: "A structure needs at least one earning (an allowance)."
- Component ရဲ့ အစဉ်အတိုင်း payslip line ထွက်ပါတယ်:
  1. Earnings
  2. OT
  3. Deductions
  4. UL
- Salary assignment က သုံးနေရင် ဖျက်လို့ မရပါ။
- Inactive component ကို ရွေးလို့ မရပါ (ရွေးပြီးသားဆိုရင် ကျန်ပြီး payroll မှာ ကျော်ပါတယ်)။
- **Pay item component:** Pay item တွေမှာ သုံးထားတဲ့ component ကို structure ထဲ ထည့်ရင် အဲဒီ component ရဲ့ ကိုယ်ပိုင် value ကို structure ပေါ်က ဝန်ထမ်းတိုင်းကို လတိုင်း ပေးပါလိမ့်မယ် (pay item ပမာဏအပြင်)။ ဒါကြောင့် form က warning ပြပြီး Save မှာ "Add pay item components?" လို့ မေးပါတယ်။ Structure တစ်ခုမှာမှ မပါတဲ့ component ကို pay item အဖြစ်ပဲ ပေးပါတယ်။ Server က ဒါကို မတားပါ။

### Employee salary ဖောင်

- **Permission:** Create `payroll:Create`၊ Edit/Delete `payroll:Edit`
- **Row scoping:** `payroll:Approve` ရှိမှ တခြားသူ့ salary ကို မြင်ရပါတယ်။
- **စစ်တဲ့ အစဉ်:**
  1. ကိုယ့် salary ကို ကိုယ် မထည့်ရပါ: "You cannot change your own salary."
  2. Basic က 0 ထက် ကြီးပြီး 1,000,000,000 ထက် မကျော်ရပါ။
  3. Structure က active ဖြစ်ရပါမယ်: "Choose an active salary structure."
  4. **Grade band** ထဲ ကျရပါမယ်: "Basic salary must be within the G2 band (600,000 – 1,000,000)."
  5. Joining date မတိုင်ခင် မစရပါ: "The salary cannot start before the joining date."
  6. ဝန်ထမ်း + effective date တူတာ မရှိရပါ: "This employee already has a salary starting on that date."
- **History:**
  - Row တိုင်းက **ရက်စွဲပါ revision** တစ်ခုပါ ("active" flag မရှိပါ)။
  - Payroll က **period end ရက် မတိုင်ခင် နောက်ဆုံး effective** ဖြစ်တဲ့ row ကို သုံးပါတယ်။
  - **လကြားမှာ လစာ ပြောင်းရင် ခွဲမတွက်ပါ။** ဥပမာ 2026-11-15 ကနေ salary အသစ်ဆိုရင် November တစ်လလုံးကို လစာအသစ်နဲ့ တွက်ပါတယ်။
  - UI က Current / Scheduled / Previous လို့ label ပြပါတယ်။
- ဝန်ထမ်းရဲ့ နောက်ဆုံး salary row ကို ဖျက်လို့ မရပါ: "An employee needs at least one salary assignment. Add a new one instead."

### Overtime policy ဖောင်

Reference အပြည့်: [modules/overtime-policy.md](modules/overtime-policy.md)။ Field တစ်ခုချင်း: [FORM-FIELD-REFERENCE.md](FORM-FIELD-REFERENCE.md) section ၆။ **နမူနာ စည်းမျဉ်းသာ ဖြစ်ပါတယ်။**

- **Permission:** ကြည့် `payroll:View`၊ Create `payroll:Create`၊ Edit/Delete/Revise/End `payroll:Edit`။
- **ဘယ် policy သုံးလဲ:** OT **ရက်စွဲ** မှာ အသက်ဝင်ပြီး ဝန်ထမ်းနဲ့ ကိုက်တဲ့ policy တွေထဲက အမှတ်အများဆုံး (company 4၊ grade 2၊ employment type 1)။ **Policy တစ်ခုလုံး** သုံးပါတယ်။ Policy အများက field တွေ မရောပါ။
- **ရက်အမျိုးအစား:** ဝန်ထမ်းရဲ့ company ကို သက်ရောက်တဲ့ holiday (Public / Company) အရင်၊ မဟုတ်ရင် ထိုရက် shift ရဲ့ အလုပ်ရက် မဟုတ်ရင် **Rest day**၊ ကျန်တာ **Normal**။ Shift မရှိရင် `Business:WeekendDays` က rest day ပါ။
- **Version စည်းမျဉ်း:**
  - Group တစ်ခုအတွင်း ရက်မထပ်ရပါ။
  - Everyone group က အမြဲ အသက်ဝင်ရပါမယ် (ပြတ်လို့/ဆုံးလို့ မရ)။ Seed ထဲက `Default` က 2000-01-01 ကနေ 1.5 ဆ။
  - Payslip သုံးပြီးသား version ကို **ပြင်/ဖျက် မရ**: "This policy is used by a payslip. Revise it from a later date instead." Pending Approval payslip လည်း "သုံးပြီး" ထဲ ပါပါတယ်။
  - **Revise:** version အသစ်။ First day က မူလ First day ထက်ရော payslip ပေါ်က နောက်ဆုံး OT ရက်ထက်ရော နောက်ကျရပါမယ်။ အဟောင်းက တစ်ရက်အလို ဆုံးပါတယ်။ Group မပြောင်းပါ။
  - **End:** Everyone မဟုတ်မှ။ Payslip ပေါ်က နောက်ဆုံး OT ရက်ထက် မစောရပါ။
- **မိနစ်တွက်တဲ့ အစဉ် (entry တစ်ခုချင်း):** eligibility → approved ဒါမှမဟုတ် punch အချိန်အထိ → Shortest request → threshold → rounding → cap (entry၊ အပတ်၊ လ)။
- **Preview** (`POST /api/overtime-policies/preview`) က ဘာမှ မသိမ်းပါ။

### Payroll period / run

```
Create (Draft) ──Process (payroll:Edit)──► Pending Approval ──Approve (payroll:Approve)──► Approved ──Mark paid──► Paid (final)
      ▲                                           │                                         │
      └──────────────Return to draft (payroll:Approve)──────────────────────────────────────┘
```

- **Period ဖန်တီးတာ:**
  - တစ်လ တစ်ခုပဲ ရပါတယ်: "A payroll period for November 2026 already exists."
  - အနာဂတ်လ မရပါ: "Choose the current or an earlier month."
  - Pay date က default အနေနဲ့ လကုန်ရက်ပါ။
- **Draft မှပဲ** ပြင်လို့ ဖျက်လို့ ရပါတယ်။
- **Process:**
  - **အရင်လတွေ ပြီးမှ** process လုပ်လို့ရပါတယ်: "Finish October 2026 (Pending Approval) before processing November 2026."
  - **ဘယ်သူတွေ ပါလဲ:**
    - Joining date ≤ period end ဖြစ်ရပါမယ်။
    - Exit date မရှိ (ဒါမှမဟုတ် exit date ≥ period start) ဖြစ်ရပါမယ်။
    - Employment status ကို **မစစ်ပါ**။ Suspended နဲ့ On Leave ဝန်ထမ်းတွေလည်း ပါပါတယ်။
  - **ကျော်သွားတဲ့သူ (warning နဲ့):**
    - Salary assignment မရှိရင်: "EMP0xx has no salary assignment and was skipped."
    - **Payment method** အတိုင်း ပေးပါတယ် (skip မလုပ်ပါ)။ Run တွင် "N payslips are paid in cash: …" မှတ်ချက်။
      - Cash: **Cash** payslip (bank name/account မပါ)၊ account ရှိလည်း warning မပြ။
      - Bank + mask လုပ်လို့ရတဲ့ account: Bank payslip (bank name + masked account)။
      - Bank + account number ကို mask မလုပ်နိုင်: Cash + "CODE: the bank account number is not usable; the payslip is marked Cash."
      - Bank + account မရှိ: Cash + "CODE: the payment method is Bank but there is no bank account; the payslip is marked Cash." (ကုဒ်ပဲ ပါ၊ နာမည် မပါ)
  - **Overtime (API: တစ်ကြိမ်တစ်ခုသာ၊ application lock):**
    - Period ထဲက Approved entry + policy က ပေးရင် အရင်လ (၁၂ လအထိ) ရဲ့ **late approval**။ Late ဆိုတာ entry ရဲ့ လ payslip (Approved/Paid run) ထွက်ပြီးမှ approve လုပ်တာပါ။
    - Entry တစ်ခုကို **payslip တစ်ခုမှာပဲ** ပေးပါတယ်။
    - မပေးတာ/လျှော့ပေးတာကို run warning ပြပါတယ် (cap၊ not eligible၊ matching punch မရှိ၊ ဝင်/ထွက်ရက်ပြင်ပ၊ အလုပ်ရက်မရှိတဲ့လ၊ late)။ ငွေပမာဏ မပါ။ Basic ကန့်သတ်ချက်ကြောင့် မပေးတာကိုတော့ warning မှာ မပြဘဲ payslip note မှာပဲ ပြပါတယ် (လစာ မပေါ်အောင်)။
    - Everyone policy မရှိရင် process မလုပ်နိုင်ပါ: "There is no overtime policy for everyone. Add one first."

**Payslip တစ်ခု တွက်ပုံ:**

```
daysEmployed = max(joining, period start) .. min(exit, period end)  (calendar ရက်)
prorate(x)   = x × daysEmployed ÷ လရဲ့ calendar ရက်
workingDays  = လရဲ့ ရက် − weekend − holiday

Basic        = prorate(monthly basic)
Earnings     = Fixed → prorate(value) ;  % → prorated basic × %
Overtime(OT) = entry တစ်ခုချင်း → ထိုရက်ရဲ့ overtime policy
               Default policy: full basic × OT minutes × 1.5 ÷ (workingDays × 8 × 60)
Gross        = Basic + Earnings + OT
Deductions   = Fixed → prorate(value) ; PercentOfBasic → prorated basic × % ; PercentOfGross → Gross × %
Unpaid (UL)  = unpaid ရက် × full basic ÷ workingDays
လလယ် လစာပြောင်းရင် Basic = Σ (လစာတစ်ခုချင်း × အဲဒီလစာရဲ့ ရက် ÷ လရဲ့ ရက်)
Net          = Gross − Deductions − UL
(ငွေပမာဏတိုင်း ဒဿမ 2 နေရာ၊ .5 ကို အပေါ် ပိုင်း)
```

- **Salary proration rule** (`/payroll/salary-proration`၊ company ရဲ့ ကိုယ်ပိုင် rule၊ မရှိရင် All companies rule) က Active ဖြစ်ပြီး From month ≤ run ရဲ့ လ ဆိုရင် Basic နဲ့ Fixed component ရဲ့ `prorate(x)` ကို အစားထိုးပါတယ်:

```
FixedDays    : x × (fixed days − အလုပ်မရှိတဲ့ calendar ရက်) ÷ fixed days   (0 ကနေ x အတွင်း)
DaysEmployed : x × (လရဲ့ ၁ ရက် .. fixed days ရက်အတွင်း အလုပ်ရှိတဲ့ ရက်) ÷ fixed days   (≤ x)
လပြည့်        : အမြဲ x အပြည့်
```

  ဥပမာ (30 days၊ ရက် ၃၁ ရက်ရှိတဲ့လ): ၃ ရက်နေ့ ဝင် → DaysEmployed 28 ÷ 30 (၃၁ ရက်နေ့ မရေ)၊ FixedDays 28 ÷ 30။ Fixed line မှာ "2 of 30 days not employed" ပါပါတယ်။ % component က prorated basic ကို လိုက်ပြီး UL၊ absence deduction၊ OT က မပြောင်းပါ။ Payslip ရဲ့ `daysEmployed` / `periodDays` က calendar ရက်အတိုင်း ကျန်ပါတယ်။

> **ဥပမာ:**
> - Basic 800,000၊ November working days 21 ရက်၊ approved OT 120 မိနစ် (2 နာရီ)၊ Default policy:
>   - Hourly = 800,000 ÷ (21 × 8) = 4,761.90
>   - OT = 2 × 4,761.90 × 1.5 ≈ **14,285.71**
>   - တစ်နာရီ 1,700 policy ဆိုရင် OT = 2 × 1,700 = **3,400.00** (basic နဲ့ မသက်ဆိုင်)
> - Unpaid leave 1 ရက်ဆိုရင် UL = 800,000 ÷ 21 ≈ **38,095.24**
> - OT နဲ့ UL က prorate **မလုပ်ထားတဲ့** basic အပြည့်ကို သုံးပါတယ်။
> - **လလယ် လစာတိုးရင်** (600,000 → 700,000၊ ၁၅ ဒီဇင်ဘာကစ): Basic = 600,000 × 14/31 + 700,000 × 17/31 = **654,838.71**။ Payslip မှာ "14/31 days × 600000 + 17/31 days × 700000" လို့ ပြပါတယ်။ OT၊ UL၊ absence၊ late fine က အဲဒီရက်မှာ သက်ဝင်တဲ့ လစာကို သုံးပြီး Fixed component ကို မခွဲပါ (docs/modules/payroll.md "Salary change inside a month")။

- **Process လုပ်ရင် သိမ်းတာ:**
  - Payslip တိုင်းမှာ code, name, department, position, bank name နဲ့ **mask လုပ်ထားတဲ့** account ကို copy ကူးထားပါတယ်။ ဒါကြောင့် နောက်မှ ဝန်ထမ်း data ပြောင်းလည်း payslip မပြောင်းပါ။
  - Run မှာ totals, warnings, processor နဲ့ processed time ကို သိမ်းပါတယ်။
- **Approve:** Process လုပ်သူ approve လုပ်လို့ မရပါ: "You processed this payroll period, so you cannot approve it. Another approver must do it." Database ကလည်း `CK_PayrollRun_ApproverNotProcessor` နဲ့ ထပ်ကာထားပါတယ်။ Run မှာ သုံးထားတဲ့ overtime policy ကို ဖန်တီးသူ ဒါမှမဟုတ် နောက်ဆုံးပြင်သူလည်း approve လုပ်လို့ မရပါ (API): "You set an overtime policy this payroll uses, so someone else must approve it." Seed ထားတဲ့ `Default` မှာ ပြင်သူ မရှိသေးလို့ ဘယ်သူ့ကိုမှ မပိတ်ပါ။
- **Mark as paid:** Status နဲ့ paid date ကိုပဲ ပြောင်းပါတယ်။ **ငွေ တကယ် မလွှဲပါ** (activity မှာ "(sample)" လို့ ပါပါတယ်)။
- **Return to draft:**
  - `payroll:Approve` လိုပါတယ်။ Reason က optional ဖြစ်ပြီး activity မှာ ပေါ်ပါတယ်။
  - Payslips, lines, overtime details နဲ့ warnings အကုန် ဖျက်ပါတယ်။ Totals 0 ဖြစ်ပါတယ်။
  - တခြားလရဲ့ payslip က ဒီလရဲ့ overtime ကို ကိုင်ထားရင် ငြင်းပါတယ်: "December 2026 holds overtime of November 2026. Return December 2026 to draft first." အဲဒီလက Paid ဖြစ်ပြီးရင် ပြန်လှည့်လို့ မရတော့ပါ။
- **Lock (database trigger):**
  - Paid run ကို ပြင်လို့ ဖျက်လို့ မရပါ: "A paid payroll run is final and cannot be changed or deleted."
  - Approved run ကိုလည်း Paid ဒါမှမဟုတ် Draft ပြန်ပြောင်းတာကလွဲရင် ဘာမှ ပြောင်းလို့ မရပါ။
  - Approved နဲ့ Paid run တွေရဲ့ payslip တွေနဲ့ overtime details (`pay.PayslipOvertime`) လည်း lock ဖြစ်ပါတယ်။

### Payslips နဲ့ My Payslips

| Screen | Permission | ဘာမြင်ရလဲ |
| --- | --- | --- |
| Payroll > Payslips | `payroll:View` + scope | `payroll:Approve` ရှိရင် အားလုံး၊ မရှိရင် ကိုယ့်ဟာ။ Pending Approval လည်း ပါ |
| My Payslips | Permission မလို | **ကိုယ့်ဟာ** ပဲ၊ **Approved / Paid** run တွေပဲ |

- Bank account ကို "•••• 1234" လို နောက်ဆုံး ဂဏန်း ၄ လုံးပဲ ပြပါတယ်။ Payslip မှာ account နံပါတ် အပြည့် **မသိမ်းပါ**။
- **Overtime details:** payslip အောက်မှာ overtime entry တိုင်းကို policy၊ approved/paid အချိန်၊ နှုန်း၊ ငွေ (rounding မတိုင်ခင်) နဲ့ လျော့ရတဲ့ အကြောင်းရင်းနဲ့ ပြပါတယ် (print မပါ)။ Scope က payslip နဲ့ အတူတူပါ။

---

## 7. Recruitment

### Job opening ဖောင်

```
Draft ──Open──► Open ◄──► On Hold
  │               │           │
  └──Close──► Closed ◄────────┘      Closed ──Open──► Open
              Open/On Hold ──(selected = vacancies)──► Filled (auto, final)
```

- **Code:** `JOB-{posted date ရဲ့ နှစ်}-{nnn}` ပါ။ Draft နဲ့ စပါတယ်။
- **Rule:**
  - Vacancies 1–50 ဖြစ်ရပါမယ်။ Selected ဖြစ်ပြီးသား အရေအတွက်ထက် မနည်းရပါ။
  - Closing ≥ Posted ဖြစ်ရပါမယ်။
  - Hiring manager က လက်ရှိ ဝန်ထမ်း ဖြစ်ရပါမယ်။
  - Closed နဲ့ Filled opening ကို ပြင်လို့ မရပါ။
- **Open လုပ်ဖို့:**
  - Closing date က ဒီနေ့ ဒါမှမဟုတ် နောက်ရက် ဖြစ်ရပါမယ်: "The closing date has passed. Edit the opening before reopening it."
  - Vacancy လွတ်ရပါမယ်။
- **Filled:**
  - Selected အရေအတွက် = vacancies ဖြစ်တာနဲ့ အလိုအလျောက် Filled ဖြစ်ပါတယ်။
  - Selected တစ်ယောက်ကို reject လုပ်ရင် Open ပြန်ဖြစ်ပါတယ်။

### Candidate ဖောင်

- Email ကို **ရှေ့နောက် space ဖြတ်ပြီး lowercase** ပြောင်းသိမ်းပါတယ်။ မထပ်ရပါ: `Email "x" already exists.`
- Experience 0–50 နှစ် ဖြစ်ရပါမယ်။ Resume က file name ပဲ သိမ်းပါတယ်။
- Application ရှိနေရင် ဖျက်လို့ မရပါ။

### Application (Pipeline)

```
Applied ──► Screening ──► Interview ──► Selected
   │            │             │            │
   └────────────┴─────────────┴────────────┴──► Rejected (reason လို)
```

- **Create:**
  - Opening က **Open** ဖြစ်ရပါမယ်။
  - Candidate တစ်ယောက် opening တစ်ခုမှာ တစ်ကြိမ်ပဲ လျှောက်ရပါမယ်: "This candidate has already applied for this job."
  - Applied stage နဲ့ ဒီနေ့ရက်စွဲနဲ့ စပါတယ်။
- **ရှေ့တိုး:** Opening က Open ဒါမှမဟုတ် On Hold ဖြစ်ရပါမယ်။
- **Selected ဖြစ်ဖို့:**
  - **Completed interview** တစ်ခုမှာ recommendation **Hire** ဒါမှမဟုတ် **Strong hire** ဖြစ်ရပါမယ်: "Selecting a candidate needs a completed interview with a "Hire" recommendation."
  - Vacancy လွတ်ရပါမယ်။
  - Do-not-rehire match ဆိုရင် HR Admin approval လိုပါတယ် (section 8)။
- **Reject:** Scheduled interview တွေ အလိုအလျောက် cancel ဖြစ်ပါတယ်: "Cancelled: the application was rejected."
- **Selected က employee မဖန်တီးပါ။** "Hire" step မရှိပါ။ HR က Employees မှာ ကိုယ်တိုင် ထည့်ရပါတယ် (X-08)။
- Offer နဲ့ Withdrawn stage မရှိပါ။

### Interview ဖောင်

- **Schedule:**
  - Application က Screening ဒါမှမဟုတ် Interview stage မှာ ရှိရပါမယ်။
  - Duration 15–240 မိနစ် ဖြစ်ရပါမယ်။
  - Interviewer က လက်ရှိ ဝန်ထမ်း ဖြစ်ရပါမယ်။ **အချိန်ထပ်လို့ မရပါ** (double-booking)။
  - **ရက်စွဲကိုပဲ စစ်ပါတယ်:** မနေ့ကရက်ကို schedule လုပ်လို့ မရပါ ("A scheduled interview cannot be in the past.")။ ဒီနေ့ဆိုရင် ဘယ်အချိန်မဆို ရပါတယ်။
- **Schedule လုပ်လိုက်ရင်:** Screening မှာ ရှိတဲ့ application က **Interview** stage ကို အလိုအလျောက် ရွှေ့ပါတယ်။
- **Complete:**
  - **နောက်ရက်** interview ကို Completed လုပ်လို့ မရပါ: "A future interview cannot be marked completed."
  - ဒီနေ့ interview ကိုတော့ ချက်ချင်း Completed လုပ်လို့ရပါတယ်။
  - Score 1–5 နဲ့ recommendation (Strong hire / Hire / No hire) လိုပါတယ်။
- **Lock ဖြစ်တာတွေ:**
  - Cancelled interview ကို ပြင်လို့ မရပါ။
  - Completed interview ကို cancel/delete လုပ်လို့ မရပါ။
  - Selected application ရဲ့ နောက်ဆုံး "Hire" ကို No hire ပြောင်းလို့ မရပါ။

---

## 8. Do-not-rehire

- **Permission:**
  - `employees:ViewBlacklist` / `EditBlacklist` လိုပါတယ်။
  - Seed မှာ **HR Administrator** ပဲ ရှိပါတယ်။

### Add to list

- **ထွက်ပြီးသား ဝန်ထမ်း** (exit date ရှိ) ပဲ စာရင်းသွင်းလို့ရပါတယ်: "Only a former employee can be put on the do-not-rehire list."
- In force entry **တစ်ခုပဲ** ရှိရပါမယ်: "This employee is already on the do-not-rehire list."
- Reason လိုပါတယ် (စာလုံး ၅၀၀ အထိ)။ Listed by နဲ့ listed on ကို အလိုအလျောက် သိမ်းပါတယ်။
- **Reason ကို မြင်ရတဲ့နေရာ:** List screen နဲ့ profile section မှာ `ViewBlacklist` ရှိသူပဲ မြင်ရပါတယ်။
  - Print မှာ မပါပါ။
  - Activity log မှာ employee code ပဲ ပါပါတယ်။

### Lift

- Reason လိုပါတယ်။ Row က **history အဖြစ် ကျန်ပါတယ်**။
- နှစ်ခါ lift လုပ်လို့ မရပါ: "This do-not-rehire entry has already been lifted."
- Lift ပြီးရင် နောက်တစ်ခါ ပြန်စာရင်းသွင်းလို့ ရပါတယ်။

### Candidate နဲ့ တိုက်စစ်ပုံ

Candidate ကို ကြည့်တိုင်း **in force** entry တွေနဲ့ live တိုက်စစ်ပါတယ်။ အောက်ပါ တစ်ခုခု ကိုက်ရင် match ဖြစ်ပါတယ်:

| Candidate | ဝန်ထမ်း | ညှိပုံ |
| --- | --- | --- |
| Email | Work email ဒါမှမဟုတ် personal email | Space ဖြတ်ပြီး စာလုံးကြီး ပြောင်း |
| Phone | Phone ဒါမှမဟုတ် alternate phone | ဂဏန်းပဲ ယူ |
| National ID | National ID | Space ဖြတ်ပြီး စာလုံးကြီး ပြောင်း |

- API က match ဖြစ်လား မဖြစ်လား (`true/false`) ပဲ ပြန်ပါတယ်။ ဘယ်သူနဲ့ ကိုက်လဲ၊ ဘာကြောင့်လဲ မပြောပါ။
- UI badge: **"Matches do-not-rehire list — contact HR"**
- **Lift** လုပ်လိုက်တာနဲ့ badge ပျောက်ပါတယ် (live စစ်လို့ပါ)။

### Selected ကို ရွှေ့တဲ့ gate

```
Match candidate ကို Selected ရွှေ့
  ├─ Recruiter (Sophia) → 409 "This candidate matches the do-not-rehire list.
  │                           An HR Administrator must approve the hire with a reason."
  └─ HR Administrator → "Approve hire of a do-not-rehire match?" + reason → Selected
         (reason နဲ့ approver ကို application မှာ သိမ်းပါတယ်။ API response မှာ မပြပါ။
          Activity: "Hire of … approved despite a do-not-rehire match")
```

---

## 9. KPI / Performance

- **Permission ၂ မျိုး:**
  - `kpi-setup:*`: category, template, period, assignment, finalize plan
  - `kpi:*`: ကိုယ့် result ထည့်ဖို့ `Create`၊ review ဖို့ `Approve`
- **Tier:**
  - `kpi:Approve` မရှိရင် Own
  - `kpi:Approve` ရှိရင် Team
  - `kpi:Approve` + `employees:Edit` ရှိရင် All (HR)

### Category ဖောင်

- Code (မထပ်ရ၊ ၂၀ လုံးအထိ)၊ Name၊ Description၊ Status ပါပါတယ်။ Template တွေကို အုပ်စုဖွဲ့ဖို့ပါ။

### Template ဖောင်

ရွေးစရာ ၃ မျိုး ရှိပြီး **တွဲရွေးရတဲ့ rule** ရှိပါတယ်:

| ရွေးစရာ | တန်ဖိုး |
| --- | --- |
| **Direction** | Higher Is Better, Lower Is Better, Exact Target, Range Based |
| **Scoring method** | Direct Percentage, Capped Percentage, Rating Based, Boolean, Range Based |
| **Measurement type** | Number, Percentage, Currency, Hours, Rating, Boolean |

**တွဲရွေးရတဲ့ rule:**

- Rating Based scoring ⇔ Rating measurement
- Boolean scoring ⇔ Boolean measurement
- Range Based scoring ⇔ Range Based direction
- **Cap (maximum achievement %):**
  - Capped Percentage ဆိုရင် **cap လိုပါတယ်**။
  - Lower Is Better ဆိုရင်လည်း **cap လိုပါတယ်**: "Lower is better needs a maximum achievement (use Capped Percentage)…"
  - Direct Percentage ဆိုရင် **cap မထည့်ရပါ**: "Direct Percentage has no maximum achievement."
  - Cap ရဲ့ range က 1–500 ပါ။
- Target က အနုတ် မဖြစ်ရပါ။ Higher Is Better နဲ့ Exact Target ဆိုရင် 0 ထက် ကြီးရပါမယ်။
- **Default weight** က 0 ထက် ကြီးပြီး 100 အထိ ဖြစ်ရပါမယ်။ **Template တိုင်း weight လိုပါတယ်**။
- Department ရွေးထားရင် အဲဒီ department က ဝန်ထမ်းတွေကိုပဲ assign လုပ်လို့ရပါတယ်။

**Achievement % တွက်ပုံ:**

| Direction / Method | Formula |
| --- | --- |
| Higher Is Better | actual ÷ target × 100 (actual ≤ 0 ဆိုရင် 0) |
| Lower Is Better | target ÷ actual × 100 (actual 0 ဆိုရင် cap တန်ဖိုး) |
| Exact Target | 100 − \|actual − target\| ÷ target × 100 |
| Range Based | min–max ထဲ ကျရင် 100၊ အောက်ဆိုရင် actual ÷ min × 100၊ အပေါ်ဆိုရင် max ÷ actual × 100 |
| Rating Based | actual ÷ max rating × 100 |
| Boolean | Yes = 100၊ No = 0 |

ပြီးရင် 0 အောက် မဆင်းအောင် ညှိပြီး cap ရှိရင် cap နဲ့ ဖြတ်ပါတယ်။ ဒဿမ ၂ နေရာ ယူပါတယ်။

> ဥပမာ TST-SALES (Higher Is Better, Capped Percentage, target 100, cap 120):
> - Actual 130 ဆိုရင် 130% ကို cap နဲ့ ဖြတ်လို့ **120%** ရပါတယ်။
> - Actual 80 ဆိုရင် **80%** ရပါတယ်။

### Evaluation period ဖောင်

```
Draft ──Activate──► Active ──Complete──► Completed ──Close──► Closed (final)
```

- **Field:** Company (active)၊ Name (company တစ်ခုအတွင်း မထပ်ရ)၊ Type (Monthly/Quarterly/Half-Yearly/Yearly/Custom)၊ Start/End၊ Submission due date၊ **Requires HR final review**
- Company တူ + type တူ period တွေ ရက် မထပ်ရပါ: "The dates overlap period "X" (…)…"
- **ပြင်လို့ရတာ:**
  - Draft: အကုန်
  - Active: Name နဲ့ due date ပဲ (dates နဲ့ HR flag ကို lock လုပ်ထားပါတယ်)
  - Completed/Closed: ဘာမှ မရ
- Review လုပ်နေဆဲ scorecard ရှိရင် Close လုပ်လို့ မရပါ။
- Result ထည့်ပြီး submit လုပ်ဖို့ period က **Active** ဖြစ်ရပါမယ်။ (Returned scorecard ဆိုရင် Completed ကာလမှာလည်း ရပါတယ်။)

### Scorecard flow တစ်ခုလုံး

```
Assign (Planning) ──Finalize plan──► Draft ──Submit──► Submitted ──Start review──► Under Review
   HR (kpi-setup)       HR              ဝန်ထမ်း                       Manager
                                          ▲                                 │
                                          │ Return (reason)                 │ Approve
                                       Returned ──Submit──► Resubmitted     ▼
                                                                 HR flag On  → Approved ──HR Finalize──► Finalized
                                                                 HR flag Off → Finalized
                                    Reject (reason) → Rejected (final)
```

### Assign KPIs ဖောင်

- **Permission:** `kpi-setup:Create` လိုပါတယ်။
- **ကိုယ့် scorecard ကို ကိုယ် plan မချရပါ:** "You cannot plan your own scorecard." Bulk assign လုပ်ရင် ကိုယ့်ကိုယ်ကို ကျော်ပါတယ်။
- **Period:** Draft ဒါမှမဟုတ် Active ဖြစ်ရပါမယ်။
- **ဝန်ထမ်း:**
  - ထွက်ပြီးသား မဖြစ်ရပါ။
  - Period နဲ့ company တူရပါမယ်။
  - Template မှာ department သတ်မှတ်ထားရင် အဲဒီ department ဖြစ်ရပါမယ်။
- **Weight စုစုပေါင်း ≤ 100** ဖြစ်ရပါမယ် (ဒီအဆင့်မှာ 100 အတိအကျ မလိုသေးပါ): "…would add up to X%; they cannot exceed 100%."
- **Snapshot:**
  - Template ရဲ့ target, weight, cap, direction စတာတွေကို scorecard ထဲ **copy ကူးထားပါတယ်**။
  - နောက်မှ template ပြင်လည်း assign ပြီးသား scorecard **မပြောင်းပါ** (KPI-20)။
- Bulk assign က ဝန်ထမ်း ၅၀၀ အထိ ရပါတယ်။ မအောင်မြင်တဲ့သူကို အကြောင်းပြချက်နဲ့ ကျော်ပါတယ်။
- Planning မှာ item ကို ပြင်လို့ ဖယ်လို့ ရပါတယ်။

### Finalize plan

- Weight စုစုပေါင်း **100 အတိအကျ** ဖြစ်ရပါမယ်: "The KPI weights must add up to 100%. They add up to X%."
- **Reviewer** = ဝန်ထမ်းရဲ့ လက်ရှိ manager ဖြစ်ပါတယ်။ ဒီအချိန်မှာ **freeze** လုပ်ထားပြီး နောက်မှ manager ပြောင်းလည်း reviewer မပြောင်းပါ။ Manager မရှိရင် HR ပဲ review လုပ်လို့ရပါတယ်။
- Planning ကနေ Draft ဖြစ်ပြီး plan ကို **lock** လုပ်ပါတယ်။

### My KPIs (ဝန်ထမ်း)

- **ကိုယ့် scorecard ပဲ:** "You can only enter results on your own scorecard."
- **Save:** Draft ဒါမှမဟုတ် Returned status မှာပဲ save လုပ်လို့ရပါတယ်။ Actual တွေကို formula နဲ့ ချက်ချင်း စစ်ပါတယ်။
- **Evidence:**
  - PDF, PNG, JPEG, DOCX, XLSX ရပါတယ်။ File ရဲ့ **content ကို စစ်ပါတယ်** (extension ပြောင်းရုံနဲ့ မရပါ)။
  - တစ်ဖိုင် 10 MB အထိ၊ KPI တစ်ခုမှာ ၅ ဖိုင်အထိ၊ ၁ မိနစ်မှာ ၁၀ ကြိမ်အထိ ရပါတယ်။
- **Submit:**
  - KPI တိုင်းမှာ actual လိုပါတယ်: "Every KPI needs an actual result before it can be scored."
  - Score နဲ့ band ကို တွက်ပါတယ်။
  - Draft ကနေ Submitted ဖြစ်ပါတယ် (Returned ကနေဆိုရင် Resubmitted)။

### Manager review

- **ဘယ်သူ:** `kpi:Approve` ရှိပြီး **freeze လုပ်ထားတဲ့ reviewer** ဒါမှမဟုတ် HR tier ဖြစ်ရပါမယ်။
  - ကိုယ့်ဟာ ဆိုရင်: "You cannot review your own scorecard."
  - တခြားသူဆိုရင်: "Only the employee's reviewer or HR can review this scorecard."
- **Start review:** Submitted ကနေ Under Review ဖြစ်ပါတယ်။
- **Save review:** Item rating နဲ့ overall rating ကို 1–5 ပေးရပါတယ်။
- **Approve:**
  - Score ကို ပြန်တွက်ပါတယ်။
  - Period ရဲ့ HR flag On ဆိုရင် **Approved** ဖြစ်ပါတယ်။ Off ဆိုရင် **Finalized** ဖြစ်ပါတယ်။
  - Start review လုပ်ထားစရာ မလိုပါ။
- **Return (reason လို):**
  - Returned ဖြစ်ပါတယ်။
  - Score, rating နဲ့ comment တွေ ပြန်ရှင်းပါတယ်။
  - ဝန်ထမ်းက ပြင်ပြီး ပြန် submit လုပ်ရပါတယ်။
- **Reject (reason လို):** Rejected ဖြစ်ပြီး final ပါ။
- **ဝန်ထမ်း မြင်ရတာ:**
  - Manager rating ကို **Finalized / Rejected** ဖြစ်မှ မြင်ရပါတယ်။
  - Return/Reject reason ကို အမြဲ မြင်ရပါတယ်။

### HR final review

- Approved scorecard ကို HR tier ပဲ final လုပ်လို့ရပါတယ်: "Only HR can give the final review of a scorecard."
- **Manager stage မှာ approve လုပ်သူက HR final မလုပ်ရပါ:** "The person who approved this scorecard cannot also give the HR final review."
- **Finalize** လုပ်ရင် Finalized ဖြစ်ပါတယ်။ Comment က optional ပါ။ HR ကလည်း Return/Reject လုပ်လို့ရပါတယ်။
- Review history (`kpi.ReviewAction`) ကို ပြင်လို့ ဖျက်လို့ မရပါ။

### Overall score နဲ့ rating band

```
KPI တစ်ခုရဲ့ weighted score = achievement % × weight ÷ 100
Overall = weighted score တွေ ပေါင်း
```

| Band (seed) | Score |
| --- | --- |
| Outstanding | ≥ 90 |
| Exceeds Expectations | ≥ 75 |
| Meets Expectations | ≥ 60 |
| Needs Improvement | ≥ 40 |
| Unsatisfactory | ≥ 0 |

- ဥပမာ 89.00 ဆိုရင် **Exceeds Expectations** ပါ။
- Band တွေကို KPI Setup မှာ ပြင်လို့ရပါတယ်။

### Dashboard နဲ့ report

| Tab | ဘယ်သူ | ဘာပါလဲ |
| --- | --- | --- |
| My performance | `kpi:View` | ကိုယ့် scorecard (Planning မပါ) |
| My team | `kpi:Approve` | Direct reports + ကိုယ် reviewer ဖြစ်တဲ့ scorecard (ကိုယ့်ဟာ မပါ) |
| HR overview | All tier | အားလုံး။ မရှိရင် "The HR dashboard needs HR rights." |

---

## 10. Grievance

**Permission key ၄ ခု:**

| Key | ဘယ်သူ |
| --- | --- |
| `grievance` | တိုင်ကြားသူ |
| `grievance-management` | Case manager |
| `grievance-investigation` | စုံစမ်းသူ |
| `grievance-review` | Resolution ကို အတည်ပြုသူ |

### New grievance ဖောင် (ဝန်ထမ်း)

- **ဘယ်သူ:** `grievance:Create` ရှိပြီး account က ဝန်ထမ်းနဲ့ ချိတ်ထားရပါမယ်။
- **Draft save:**
  - Category က active ဖြစ်ရပါမယ်။
  - Subject လိုပါတယ်။ Incident date က အနာဂတ် မဖြစ်ရပါ။
  - ဝန်ထမ်းတစ်ယောက်မှာ open draft ၅ ခုအထိပဲ ရပါတယ်။
  - **HR ကို ဘာမှ မပို့ပါ**။
- **Submit:**
  - Subject 5–200 လုံး၊ description **20–4000 လုံး** ဖြစ်ရပါမယ်။
  - Declaration ကို tick လုပ်ရပါမယ်: "Confirm the declaration to submit the grievance."
- **Anonymous:**
  - Category က ခွင့်မပြုရင် ငြင်းပါတယ်: "This category cannot be raised anonymously." Seed မှာ **Salary and Compensation** တစ်ခုပဲ ခွင့်မပြုပါ။
  - ပထမဆုံး save ပြီးရင် ပြောင်းလို့ မရပါ: "Start a new draft to change how you report."
- **File:**
  - KPI evidence နဲ့ type တူပါတယ်။ တစ်ဖိုင် 10 MB၊ case တစ်ခုမှာ ၁၀ ဖိုင်၊ တစ်ရက် 100 MB အထိ ရပါတယ်။
  - Document metadata (author စသည်) ကို ရှင်းပစ်ပါတယ်။
- **Case number:** `GRV-yyyy-nnnnn` ပါ။
- Submit ပြီးရင် ဝန်ထမ်းက withdraw လုပ်လို့ မရပါ။ **Draft ကိုပဲ ဖျက်လို့ရပါတယ်**။

### Record on behalf (HR)

- `grievance-management:Create` လိုပါတယ်။
- Channel: In person / Phone / Email / Letter / Other
- **နာမည်နဲ့ပဲ** တင်လို့ရပါတယ်။ ကိုယ့်အတွက် မရပါ: "Use My Grievances to raise your own grievance."
- Submitted status နဲ့ တန်းဖန်တီးပါတယ်။

### Case lifecycle (status ၁၂ ခု)

```
Draft ─► Submitted ─Acknowledge─► Acknowledged ─Assign Lead─► Assigned ─Start investigation─► Under Investigation
              │                        │                                                      │      ▲
              │                        └─Start review─► Under Review                          │      │
              └──Reject (reason)◄──────────────────────────┘          Request info ─► Awaiting Employee Response
                                                                         (ဝန်ထမ်း ဖြေရင် အရင် status ပြန်ရောက်)
Under Investigation ─Propose (Lead)─► Resolution Proposed ─Approve (reviewer)─► Resolved ─Close─► Closed
                                              │
                                              └─Reject proposal (reason)─► Under Investigation
Resolved / Rejected / Closed ─Reopen (reason)─► Reopened ─► (ပြန်စ)
```

| Action | ဘယ်သူ | Rule |
| --- | --- | --- |
| **Acknowledge** | Management Edit | Priority Low/Medium/High/Critical။ Target date default = ဒီနေ့ + category ရဲ့ target days၊ အတိတ်ရက် မရ။ **Critical** ဆိုရင် အလိုအလျောက် escalate လုပ်ပြီး reviewer ကို အကြောင်းကြားပါတယ် |
| **Assign investigator** | Management Edit | `grievance-investigation:Edit` ရှိသူ ဖြစ်ရပါမယ်။ Lead ပေးရင် Assigned ဖြစ်ပါတယ်။ Lead ကို ဖြုတ်လို့ မရ၊ reason နဲ့ **အစားထိုး**ရပါတယ်။ Member ထပ်ထည့်ရင် status မပြောင်းပါ |
| (conflict) | | တိုင်ကြားသူ ဒါမှမဟုတ် တိုင်ကြားခံရသူကို ရွေးရင် "This person has a conflict of interest with this case. Choose another investigator." |
| **Start investigation** | Management ဒါမှမဟုတ် assigned investigator | Assigned ကနေ Under Investigation ဖြစ်ပါတယ် |
| **Internal note** | Case team | Note/Interview/FollowUp/Finding/Recommendation။ ပြင်ဖျက် မရပါ။ **ဝန်ထမ်း ဘယ်တော့မှ မမြင်ရပါ** |
| **Request information** | Case team | Question လိုပါတယ်။ ဝန်ထမ်း ဖြေရင် အရင် status ကို ပြန်ရောက်ပါတယ် |
| **Propose resolution** | Under Investigation မှာ **Lead ပဲ**၊ Under Review မှာ management | Resolution Proposed ဖြစ်ပါတယ်။ ဝန်ထမ်း မမြင်ရသေးပါ |
| **Approve resolution** | `grievance-review:Approve` | Propose လုပ်သူ မဖြစ်ရ: "You cannot decide a resolution you proposed." Investigator မဖြစ်ရ: "An investigator on this case cannot decide its resolution." **Share** On ထားမှ ဝန်ထမ်း မြင်ရပါတယ် (API default က Off ပါ) |
| **Close** | Management Edit | Resolved ကနေ Closed ဖြစ်ပါတယ်။ Retention = ဒီနေ့ + ၇ နှစ် |
| **Reopen** | Management (+ Closed ဆိုရင် `grievance-review:Approve` ပါ) | Reason လိုပါတယ်။ Assignment အားလုံး ပြီးဆုံးသွားပါတယ် |
| **Archive** | Management Delete | Closed/Rejected ဖြစ်ပြီး legal hold မရှိရပါ |

### Anonymous နဲ့ privacy

- **Anonymous တိုင်ကြားသူ:** Database မှာ employee id ကို မသိမ်းပါ။ **Pseudonym (HMAC)** ကိုပဲ သိမ်းပါတယ်။ HR က "Anonymous" လို့ပဲ မြင်ပြီး department နဲ့ position မမြင်ရပါ။
- **ကိုယ်နဲ့ ပတ်သက်တဲ့ case:** ကိုယ်တင်ထားတဲ့ case နဲ့ ကိုယ့်ကို တိုင်ထားတဲ့ case ကို case team view မှာ **မမြင်ရပါ**။
- **ဝန်ထမ်းဘက် မြင်ရတာ:**
  - Note, priority, assignment, staff နာမည်တွေ မမြင်ရပါ။ Staff ကို "HR team" လို့ပဲ ပြပါတယ်။
  - Timeline မှာ မြင်ရတဲ့ step တွေပဲ ပါပါတယ်။
  - Resolution ကို Resolved/Closed ဖြစ်ပြီး share On ထားမှ မြင်ရပါတယ်။
- **Audit:** Status history, notes, communication နဲ့ audit log တွေကို ပြင်လို့ ဖျက်လို့ မရပါ။ Case ကို ဖွင့်ကြည့်တာ၊ file download လုပ်တာ စတာတွေကိုလည်း မှတ်ပါတယ်။

---

## 11. Settings

**ဘယ်သူ:**

- User, role နဲ့ permission ကို စီမံဖို့ `settings:*` permission ရော **HR Administrator role** ရော လိုပါတယ်။ Server က request တိုင်း စစ်ပါတယ်။
- General settings ကို ကြည့်ဖို့ `settings:View` ပဲ လိုပါတယ်။ Save ဖို့တော့ Edit + Admin လိုပါတယ်။

### Role ဖောင်

- Name က **မထပ်ရပါ**။ စာလုံးကြီး/သေး မခွဲပါ: `Role name "X" already exists.`
- အသစ်ဖန်တီးတဲ့ role တိုင်းက **custom** role (non-system) ပါ။
- **Built-in role ၂ ခု** (HR Administrator, Employee): နာမည် ပြောင်းလို့၊ deactivate လုပ်လို့၊ ဖျက်လို့ မရပါ။
- **Deactivate:** Active user ရှိနေရင် မရပါ: "{n} active user(s) still have this role. Move them to another role first."
- **Delete:** User (active/inactive) ရှိနေရင် မရပါ: "…cannot be deleted because it is used by n user(s). Deactivate it instead."

### Permission matrix

- Role တစ်ခုရဲ့ permission **အစုလိုက်** ကို အစားထိုး save လုပ်ပါတယ်။
- **View မပါဘဲ တခြား action မရပါ:** "{Module}: View is required to grant other permissions." UI က action တစ်ခု tick လုပ်ရင် View ကို အလိုအလျောက် tick ပေးပါတယ်။
- **Edit grant က သူ့ View အတွဲ လို (module က အဲဒီ View ကို သတ်မှတ်ထားရင်):** `EditSensitive` → `ViewSensitive`၊ `EditBank` → `ViewBank`၊ `EditBlacklist` → `ViewBlacklist`။ ဥပမာ "Employees: View sensitive is required to grant Edit sensitive." (module field မှာ "View sensitive is required.")။ Screen မှာ Employees အတွက် View/Edit sensitive၊ View/Edit bank၊ View/Edit blacklist column ၆ ခု ရှိပါတယ်။ UI က Edit (sensitive/bank/blacklist) tick ရင် သူ့ View ပါ tick၊ အဲဒီ View ဖြုတ်ရင် သူ့ Edit ပါ ဖြုတ်၊ module View ဖြုတ်ရင် အကုန်ဖြုတ်လို့ click တွေက အတွဲမပြည့်တဲ့ grant ကို မပို့ပါ။ Row မရှိတဲ့ module (`excel` စတာ) ရဲ့ grant တွေကို load လုပ်တဲ့အတိုင်း ပြန်ပို့ပါတယ်။ Mock ကလည်း အတွဲ ၃ ခုလုံးကို အတူတူ ငြင်းပါတယ်။
- **HR Administrator** ကို ပြင်လို့ မရပါ: "HR Administrator always has full access and cannot be changed."
- **Save ပြီးရင်:** Server cache ကို ရှင်းလို့ **နောက် request ကစပြီး** သက်ရောက်ပါတယ်။ Sidebar ကတော့ အဲဒီ user က page ကို reload လုပ်မှ ပြောင်းပါတယ်။

### User ဖောင်

```
Create: ဝန်ထမ်း ရွေး → email/name ကို ဝန်ထမ်း record ကနေ ယူ → role → status → Initial password (≥12)
```

- **Create rule:**
  - လက်ရှိ ဝန်ထမ်း ဖြစ်ရပါမယ်: "Choose a current employee."
  - ဝန်ထမ်း **တစ်ယောက် account တစ်ခုပဲ** ရပါတယ်: "This employee already has a user account."
  - Email = work email (lowercase) နဲ့ name = first + last ကို ဝန်ထမ်း record ကနေ ယူပါတယ်။ **ကိုယ်တိုင် ရိုက်လို့ မရပါ**။
  - Role က active ဖြစ်ရပါမယ်။
  - **Initial password** (≥ 6 လုံး) ကို API mode မှာ create လုပ်တဲ့အချိန်ပဲ ထည့်ရပါတယ်။
- **Edit:** Role တစ်ခုပဲ ပြောင်းလို့ရပါတယ်။ Status ပြောင်းတာကို UI က Activate / Deactivate / Unlock command အဖြစ် ပို့ပါတယ်။
- **Self-protection (ကိုယ့်ကိုယ်ကို ပြန်မထိခိုက်အောင်):**
  - ကိုယ့် role ကို ကိုယ် မပြောင်းရ၊ ကိုယ့်ကိုယ်ကို မပိတ်ရ၊ မဖျက်ရပါ: "You cannot change your own role or deactivate your own account."
  - **Active HR Administrator အနည်းဆုံး ၁ ယောက်** အမြဲ ရှိရပါမယ်: "There must always be one active HR Administrator."
- **Deactivate:** Security stamp ပြောင်းလို့ အဲဒီ user ရဲ့ session တွေ **ချက်ချင်း** ကုန်ပါတယ်။
- **Activate:**
  - ထွက်ပြီးသား ဝန်ထမ်းရဲ့ account ကို ပြန်ဖွင့်လို့ မရပါ: "This user's employee has left the company, so the account cannot be activated."
  - Locked ဆိုရင် အရင် Unlock လုပ်ရပါမယ်။
- **Unlock:** Password ၅ ကြိမ်မှားလို့ lock ကျထားတာကို ဖြုတ်ပါတယ်။
- **Send password reset:**
  - Admin က token ကို **မမြင်ရပါ**။ Mail ပဲ ပို့ပါတယ်။
  - Target user တစ်ယောက်ကို ၁ မိနစ်မှာ ၁ ကြိမ်၊ admin တစ်ယောက်က ၁၀ မိနစ်မှာ ၂၀ ကြိမ်အထိ ပို့လို့ရပါတယ်။
  - ကိုယ့်အတွက်၊ inactive user အတွက်၊ ထွက်ပြီးသားလူအတွက် မရပါ။

### General settings ဖောင်

- **Field:** Organization name, contact email, time zone, date format (၄ မျိုး), currency code (၃ လုံး), fiscal year start month, toggle ၂ ခု
- **Server က ဒီတန်ဖိုးတွေကို မသုံးပါ။** UI မှာပဲ သက်ရောက်ပါတယ် (date/money format, sidebar, footer, print)။
- **`settings:View` ရှိတဲ့ user ပဲ** ဒီ setting ကို load လုပ်ပါတယ်။ ကျန်တဲ့သူတွေက default (`yyyy-MM-dd`, `MMK`) ကိုပဲ မြင်ပါတယ်။

---

## 12. Excel (Data Exchange)

```
Template download → Excel ဖြည့် → Upload (Validate) → Preview → Import → History
                                     │ data မပြောင်း
                                     └ invalid row ရှိရင် Error report download
```

- **Permission:**
  - `excel:View` / `Import` / `Export` လိုပါတယ်။
  - Module ရဲ့ permission လည်း ထပ်လိုပါတယ်။ ဥပမာ Employees import အတွက် `employees:Create`, `Edit`, `EditSensitive`, `EditBank` လိုပါတယ်။
- **Module:**
  - Import/Export နှစ်မျိုးလုံး: employees, salary assignments, companies, branches, departments, sections, job grades, positions, shift assignments
  - Export ပဲ: attendance, leave applications, leave balances, grievance cases, KPI reports
- **Template:** `{module}-import-template.xlsx`
  - Sheet တွေ: Instructions, data sheet, hidden Lists, Field guide
  - Employees ဆိုရင် org codes နဲ့ grade/shift codes sheet လည်း ပါပါတယ်။
- **Validate:**
  - Row တွေကို **တကယ် apply လုပ်ကြည့်ပြီး rollback** ပြန်လုပ်ပါတယ်။ ဒါကြောင့် business data **မပြောင်းပါ** (XLS-20)။
  - `ImportBatch` row တစ်ခု (status Validated) ကိုတော့ ရေးပါတယ်။
  - File ကို ၃၀ မိနစ် သိမ်းထားပါတယ်။
- **Strategy:**
  - **Insert only**: ရှိပြီးသား key ကို error ပြပါတယ်။
  - **Update only**
  - **Insert or update**
  - Key က employee code ပါ (salary ဆိုရင် code + effective from)။
- **Mode:**
  - **All or nothing:** Invalid row တစ်ခုရှိရင်ကို စမလုပ်ပါ: "{n} row(s) have problems, so an all-or-nothing import cannot run…"
  - **Import valid rows only:** မှန်တဲ့ row တွေပဲ ထည့်ပါတယ်။
  - Batch တစ်ခုကို တစ်ကြိမ်ပဲ import လုပ်လို့ရပါတယ်။
- **Batch status:**

  | Status | ဘယ်အခါ |
  | --- | --- |
  | Completed | အကုန် အောင်မြင် |
  | **CompletedWithErrors** | ကျော်သွားတဲ့ row ရှိ (ဥပမာ "2 inserted, 0 updated, 1 skipped.") |
  | Failed | All-or-nothing import ကို rollback လုပ် |

- **History:** ကိုယ့် batch တွေကို မြင်ရပါတယ်။ HR Admin က အားလုံး မြင်ရပါတယ်။
- **Error report:** "Validation report" sheet မှာ Row, Field, Original value, Severity, Error, Suggested correction ပါပါတယ်။
- **Export:**
  - Scope: Filtered (default, လက်ရှိ search/filter အတိုင်း) / All / Selected
  - Row အများဆုံး 50,000 ပါ။
  - **Sensitive column တွေကို လုံးဝ ချန်ထားပါတယ်** (permission ရှိပြီး ရွေးမှ ပါပါတယ်)။
  - "••••" ကို import preview နဲ့ error report မှာပဲ သုံးပါတယ်။
- **Activity:**
  - Import: row တစ်ခုချင်း မမှတ်ပါ။ Entry တစ်ခုပဲ ရေးပါတယ်: `Excel import of Employees (file): 3 inserted, 0 updated.`

---

## 13. Printing

- **Server က ဘာမှ မထုတ်ပါ။** Browser ရဲ့ `window.print()` ကို သုံးပါတယ်။
- **Print current view (N rows):** Screen ပေါ်က row တွေကို print ထုတ်ပါတယ်။
- **Print all matching rows:** Filter တူတူနဲ့ API ကို ပြန်ခေါ်ပါတယ်။ Row ၁၀၀၀ အထိ ရပါတယ်။
- **Payslip print:** Payroll payslip view နဲ့ My Payslips မှာ ရှိပါတယ်။ Account ကို mask လုပ်ထားတာပဲ ပေါ်ပါတယ် (payslip ထဲမှာ အပြည့် မသိမ်းထားလို့ပါ)။
- **Employment certificate:**
  - `employees:View` လိုပါတယ်။
  - Input: Reference no, signatory name, signatory title, letter date
  - **Reference နဲ့ signatory name မဖြည့်ရင် print လုပ်လို့ မရပါ**။
  - စာသား: "This is to certify that {name} (employee code {code}) is employed by {organization} as {position} in the {department} department, on a {type} basis, since {joining date}."
  - Experience letter က exit date ရှိမှ ရပါတယ်။
- **Permission (PRN-06):** Print ဆိုတာ API က ပြန်ပေးတဲ့ data (scope ချပြီးသား) ကိုပဲ ထုတ်တာပါ။ ဒါကြောင့် **မြင်ခွင့်ရှိတာကိုပဲ** print ထုတ်လို့ရပါတယ်။

---

## 14. Dashboard

- **Permission:** `dashboard:View` (role တိုင်းမှာ ရှိပါတယ်)
- **Scope:**
  - `employees:Edit` ဒါမှမဟုတ် `payroll:View` ရှိရင် အားလုံးကို မြင်ပါတယ်။
  - မရှိရင် ကိုယ် + direct reports ကိုပဲ မြင်ပါတယ်။

| Card | Formula | ဘယ်သူ မြင်ရလဲ | Link |
| --- | --- | --- | --- |
| Total employees | Resigned/Terminated မဟုတ်တဲ့သူ (Active, Probation, On Leave, Suspended) | လူတိုင်း (scope အတိုင်း) | `/employees/list` |
| New joiners / exits | Joiners = ပြီးခဲ့တဲ့ ၃၀ ရက်၊ exits = ဒီလ | လူတိုင်း | |
| Pending leave | Scope ထဲက **Submitted** application။ Start date အစောဆုံး ၅ ခု ပြ | လူတိုင်း | `/leave/approvals` |
| Payroll | **Draft မဟုတ်တဲ့** နောက်ဆုံး run၊ net ပြောင်းလဲမှု % | `payroll:View` | `/payroll/processing` |
| Recruitment | Status **Open** job အရေအတွက် (Filled မပါ)၊ company တစ်ခုလုံး | `recruitment:View` | |
| Recent activity | နောက်ဆုံး ၆ ခု | `activity:View` | |

- **Activity log:**
  - Actor က action လုပ်တဲ့အချိန်က user နာမည် (snapshot) ဒါမှမဟုတ် "System" ပါ။
  - Create/update/delete route မရှိပါ။ Database ကလည်း `DENY UPDATE, DELETE` နဲ့ ကာထားပါတယ်။
- **Thura Aung (Department Manager):**
  - `payroll:View` နဲ့ `activity:View` မရှိလို့ **Payroll card နဲ့ Recent activity ကို မမြင်ရပါ**။
  - Total employees က သူ + direct reports ပဲ ဖြစ်ပါတယ်။

---

## 15. Fines

Reference အပြည့်: [modules/fines.md](modules/fines.md)။ **နမူနာ စည်းမျဉ်းသာ ဖြစ်ပြီး ဥပဒေအကြံဉာဏ် မဟုတ်ပါ။**

- **Permission:** `fines:View` / `Create` / `Edit` / `Approve`။ **Delete မရှိပါ** (ဖျက်ရင် `fines:Edit`)။ `fines:View` ရှိရင် ဝန်ထမ်း **အားလုံး**ရဲ့ fine ကို မြင်ပါတယ် (row scope မရှိ)။ Starter: HR Officer အကုန်၊ Payroll Officer View။
- **ကိုယ့် fine:** ကိုယ့် employee record ရဲ့ fine ကို ထည့်၊ ပြင်၊ ဆုံးဖြတ် မရပါ: "You cannot change or decide your own fines."။ ထည့်တဲ့သူနဲ့ approve လုပ်သူ တစ်ယောက်တည်း ဖြစ်လို့ ရပါတယ်။

### Fine type ဖောင်

- Code ≤ 14 (code ပုံစံ၊ unique)။ Payslip line က `FINE-<code>` ဖြစ်ပါတယ်။
- **Approval number + date** (နှစ်ခုလုံး ဒါမှမဟုတ် နှစ်ခုလုံးမထည့်)။ **မရှိရင် approved fine ကို payroll က မနုတ်ပါ**။ List မှာ "Missing: not deducted" ပေါ်ပါတယ်။
- Above the monthly limit: **Drop the rest** (မူလ) ဒါမှမဟုတ် **Carry over to later months**။ ရွေးထားတဲ့တန်ဖိုးရဲ့ ရှင်းလင်းချက်ကို field အောက်မှာ ပြပါတယ်။
- Seed ထဲက `LATE` (Attendance type) ကို ဖျက်မရ: "The attendance fine type cannot be deleted. Deactivate it instead."။ Deactivate လုပ်ရင် generate လုပ်လို့ မရတော့ပါ။

### Fine policy ဖောင်

```
Applies to: All companies ဒါမှမဟုတ် company တစ်ခု  (company ရဲ့ ကိုယ်ပိုင် rule ရှိရင် Off ဖြစ်နေရင်တောင် အဲဒါ သုံး)
Mode: Off (ဘာမှမတွက်) / Preview (ပြရုံ) / On (Pending fine ဖန်တီး)
```

- **On** ဆိုရင် Monthly limit (% of basic, >0 ≤ 100; 2026-12-12 မတိုင်ခင်က ≤ 50) လိုပါတယ်။ Limit က staff (manual) fine တွေအတွက်ပဲ ဖြစ်ပြီး late fine တွေ မပါပါ: "Required before fines can be made."။ Turn on လုပ်ရင် confirm မေးပါတယ်။
- Tier: ပထမ tier က minute 1 ကစရပါမယ်: "The first tier starts at 1 minute."။ နောက် tier က အပေါ်ကထက် နောက်ကျရပါမယ်: "Must be later than the tier above."။
- Fine ပုံစံ ၄ မျိုး: Fixed amount / Amount per minute / % of daily pay (≤ 100) / Pay for the minutes missed။ **Daily pay = late ဖြစ်တဲ့ရက်မှာ သက်ဝင်တဲ့ full basic ÷ လရဲ့ working days**။
- Free late days a month (0–31): လတစ်လရဲ့ အစောဆုံး late ရက်တွေကို မဒဏ်ပါ။
- **Try it:** basic, working days, minutes late ထည့်ရင် fine ကို ချက်ချင်းပြပါတယ် (free day နဲ့ limit မတွက်ခင်)။
- All companies rule ကို ဖျက်မရ ("Turn it off instead.")။ Company rule ကို ဖျက်ရင် All companies rule ကို ပြန်လိုက်ပါတယ်။

### Staff fines

```
Generate (ပြပြီးမှ Save) ──► Pending ──Approve──► Approved ──Process payroll──► In payroll ──Paid──► Deducted
                                │                     └──Waive (reason)──► Waived
                                ├──Reject (reason)──► Rejected
                                └──Waive (reason)──► Waived
Approved / Rejected / Waived ──Back to pending──► Pending   (payroll period မကိုင်ထားမှ)
```

- **Generate attendance fines:** ယခုလ ဒါမှမဟုတ် အရင်လ၊ ဒီနေ့အထိ။ Late ဒါမှမဟုတ် Half Day record ကနေ တွက်ပါတယ်။ Holiday၊ shift နားရက်၊ approved whole-day leave ရက်ကို မဒဏ်ပါ။ Morning leave ပြီးရင် shift ရဲ့ second half ကစ တွက်ပါတယ်။ **ထပ် run လည်း ထပ်မဖြစ်ပါ** (ရက်တစ်ရက် attendance fine တစ်ခု)။ Result: New / Updated / Unchanged / Removed / Differs (approve ပြီးသား၊ ပြင်ချင်ရင် Back to pending) / Free day / Preview only။
- **Add fine:** Employee၊ active manual type၊ date (အနာဂတ် မရ)၊ amount > 0၊ reason (1–200)။ Type ရွေးရင် default amount ဖြည့်ပေးပါတယ်။ Pending manual fine ကိုပဲ Edit / Delete လုပ်လို့ရပါတယ်။
- **Approve:** တစ်ခု၊ ရွေးထားတာ၊ ဒါမှမဟုတ် "Approve all pending" (filter အတိုင်း ၁၀၀၀ အထိ)။ ကိုယ့် fine နဲ့ adjustment မဆုံးဖြတ်ရသေးတဲ့ရက်ကို ချန်ပြီး အကြောင်းပြပါတယ်: "Your own fine." / "An attendance adjustment of the day is undecided."။
- **Waive / Back to pending:** Payroll period က ကိုင်ထားရင် မရ: "This fine is in a payroll period. Return the period to draft first."

### Payroll နဲ့ ချိတ်ပုံ

- Process လုပ်ရင် **Approved**၊ period end မတိုင်ခင် ရက်၊ ကျန်ငွေရှိ၊ type မှာ approval ရှိတဲ့ fine ကို နုတ်ပါတယ်။ Type တစ်ခု line တစ်ကြောင်း (`FINE-LATE`)။
- **Room** = gross − တခြား deductions (0 အောက် မဆင်း): fine အမျိုးအစားအားလုံး ပေါင်းပြီး ဒီထက် မနုတ်ပါ၊ ဒါကြောင့် net က 0 အောက် မရောက်ပါ။ **Staff fine limit** = min(prorated basic × limit %, room)။ Limit မရှိတဲ့ rule ဆိုရင် room ပဲ။ Fine တွေကို ရက်အစဉ်လိုက် ယူပါတယ်: late fine က room ထဲ ဆံ့သလောက်၊ staff fine က room နဲ့ limit နှစ်ခုလုံးထဲ ဆံ့သလောက်။ ကျော်တာကို type အလိုက် carry over ဒါမှမဟုတ် drop လုပ်ပါတယ် (2026-12-12 ကစ၊ အရင်က gross ရဲ့ 50% ပါ)။ Deduction က gross ရဲ့ တစ်ဝက်ထက် ကျော်ရင် run warning ဆက်ပေးပါတယ်။
- Run warning: "{n} fine(s) of this period are still pending and were not deducted."၊ "{n} approved fine(s) of type LATE were not deducted: the type has no approval number."
- **Approve run:** နုတ်ထားတဲ့ attendance fine ရဲ့ ရက်မှာ adjustment မဆုံးဖြတ်ရသေးရင်၊ ဒါမှမဟုတ် attendance ပြောင်းသွားရင် ငြင်းပါတယ်: "… Return the period to draft, settle the fine and process again (1 to settle)."။ Payroll Review မှာ "Settle these fines before approving" box ပေါ်ပါတယ်။
- **Return to draft** လုပ်ရင် fine တွေ ပြန်နုတ်ရမယ့် အခြေအနေ ဖြစ်ပါတယ်။ Approved / Paid run ရဲ့ charge တွေကို database က lock လုပ်ပါတယ်။

### My Fines

- Permission မလိုပါ။ **ကိုယ့် fine ပဲ**၊ Rejected မပါပါ။ Read only။
- Payroll period က **Approved / Paid** ဖြစ်မှ ပြပါတယ် (My Payslips လိုပါပဲ): Approved ဆို "In payroll"၊ Paid ပြီး ကျန်ငွေမရှိရင် "Deducted"။ Pending Approval period မှာတော့ "Approved" အတိုင်း ပြပါတယ်။
- Totals: Waiting for approval / Still to deduct / Deducted so far။

---

## 16. Announcements

Reference အပြည့်: [modules/announcements.md](modules/announcements.md)။

- **Permission:** View (list/detail/readers)၊ Create (draft)၊ Edit (draft ပြင်၊ file)၊ Delete (draft ဖျက်)၊ **Approve** (publish၊ schedule၊ back to draft၊ pin၊ withdraw)။ ကိုယ့်အတွက် announcement ကို ဖတ်ဖို့ permission မလိုပါ။

```
Draft ──Publish now──► Published ──Withdraw──► Withdrawn (final)
  │                        ▲
  └──Schedule (နောက်အချိန်)──► Scheduled ──(server publisher, ၁ မိနစ်တစ်ကြိမ်)
                              └──Back to draft──► Draft
Published + Expires ကျော် = Expired (status မဟုတ်၊ ဝန်ထမ်းကို မပြတော့)
```

### Announcement ဖောင်

- Title ≤ 120၊ Summary ≤ 300 (list နဲ့ notification မှာ ပြ)၊ Message ≤ 10,000 (plain text)၊ သုံးခုလုံး required။
- Category: General / Policy / Event / Holiday / Safety။ Priority: Normal / Important / Urgent။ Pin on top၊ Ask people to confirm they read it၊ Expires (မထည့်ရင် မကုန်)။
- **Who is it for:** Everybody ဒါမှမဟုတ် company / branch / department / person (target ၁–၂၀၀)။ မရွေးရင်: "Choose who the announcement is for."
- **Files:** Draft ကို တစ်ကြိမ် save ပြီးမှ (Edit page) ထည့်လို့ရပါတယ်။ ၅ ဖိုင်အထိ၊ PDF/PNG/JPEG၊ ≤ 10 MB၊ cover picture တစ်ခု (PNG/JPEG)။ API က file content ကို စစ်ပါတယ်။
- **Draft မှပဲ** ပြင်/ဖျက်/file ထည့်လို့ရပါတယ်: "Only a draft can be changed."

### Publish နဲ့ ဖတ်ခြင်း

- **Publish now:** status နဲ့ notification (bell) ကို တစ်ခါတည်း save လုပ်ပါတယ်။ Notification က account active၊ role active၊ exit date မရှိတဲ့သူတွေကိုပဲ ပို့ပါတယ်။
- **Schedule:** အနာဂတ်အချိန် (browser time zone)။ Server publisher က အချိန်ရောက်ရင် publish လုပ်ပြီး notification ပို့ပါတယ်။ Expires က publish အချိန်ထက် နောက်ကျရပါမယ်: "The announcement would already have expired. Change its expiry first."
- **ဝန်ထမ်း (My Announcements):** ဖွင့်လိုက်တာနဲ့ read မှတ်ပြီး notification ကို read လုပ်ပါတယ်။ "I have read it" က confirm ပါ (ask to confirm ဖွင့်ထားမှ)။ Department ကို နောက်မှ ပြောင်းဝင်လာတဲ့သူလည်း ဖတ်လို့ရပါတယ် (notification တော့ မရပါ)။
- **HR detail:** "{read} of {recipients} read"၊ confirmed အရေအတွက်၊ ဖတ်သူစာရင်း (Read / Not read / Confirmed / Not confirmed)။
- **Mock:** Scheduled ကို အချိန်ရောက်ရင် published အဖြစ် ပြပေမယ့် notification **မပို့ပါ**။ File ကို memory ထဲမှာပဲ ထားလို့ reload ရင် download မရတော့ပါ။

---

## Doc နဲ့ code မကိုက်တာ (QA မှတ်ချက်)

ဒီဖိုင် ရေးရင်း တွေ့တဲ့ ကွာခြားချက်တွေပါ။ Code ကို မှန်တယ်လို့ ယူထားပါတယ်။

| ဖိုင် | စာရွက်မှာ | Code မှာ |
| --- | --- | --- |
| FORM-FIELD-REFERENCE.md | "Holiday ဖောင် မရှိပါ" | Holiday Calendar CRUD ရှိပါတယ် (`/api/holidays`) |
| FORM-FIELD-REFERENCE.md | Overtime ကို Pending မှာ ပြင်လို့ရ | Update မရှိ၊ ဖျက်ပြီး ပြန်တင်ရ |
| FORM-FIELD-REFERENCE.md | Payroll period year = ယခု/ယမန်နှစ်၊ return reason ပါရ | အနာဂတ်လ မဖြစ်ရုံပဲ၊ reason optional |
| FORM-FIELD-REFERENCE.md | Other screens don't read general settings | UI က date/money format မှာ ဖတ်ပါတယ် |
| FORM-FIELD-REFERENCE.md | Grievance "feature branch မှာပဲ" | `integrate/all-features` မှာ ရှိပါပြီ |
| FORM-CONCEPTS-AND-RELATIONSHIPS.md | Org chart = position Reports-to | ဝန်ထမ်းရဲ့ Manager field |
| FORM-CONCEPTS-AND-RELATIONSHIPS.md | Permission က ဘာမှ မကန့်သတ် | Mock မှာပဲ မှန်ပါတယ်၊ API က 403 ပြန်ပါတယ် |
| Field limit အများအပြား | UI limit (ဥပမာ shift code 10, role name 40) | API limit ပိုကျယ် (20, 60) |

[MODULE-HAPPY-PATHS.md](MODULE-HAPPY-PATHS.md) ထဲက မကိုက်တာတွေကို အဲဒီဖိုင်မှာ ပြင်ပြီးပါပြီ:

- MKT dropdown
- Interview စောင့်ချိန်
- KPI template data
- Weight 100%
- Initial password
- Excel batch status နဲ့ export masking
- Thura Aung dashboard
- Leave analogy
