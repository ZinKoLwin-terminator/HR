# Form field reference (ဖောင်တိုင်းရဲ့ field တစ်ခုချင်း ရှင်းလင်းချက်)

App ထဲက ဖောင်တွေနဲ့ ဖောင်လို dialog တွေကို field တစ်ခုချင်း ရှင်းထားပါတယ်။

- **အခြေခံ:** UI config (`*-page.component.ts`၊ `*.config.ts`၊ `employee-form.config.ts`၊ dialog component တွေ)၊
  API validator (`api/src/Apex.Hrms.Application/**/*Validator*.cs`) နဲ့ domain rule (`api/src/Apex.Hrms.Domain/**`) ကို တိုက်စစ်ပြီး ရေးထားပါတယ်။
- **စစ်ခဲ့တဲ့ရက်:** 2026-11-22၊ branch `integrate/all-features`
- **ဥပမာတန်ဖိုး:** ဖောင်ဟောင်းတွေမှာ [EXAMPLE-DATA-GOLDEN-LOTUS.md](EXAMPLE-DATA-GOLDEN-LOTUS.md) ထဲက Golden Lotus data၊
  ဖောင်အသစ်တွေမှာ လက်ရှိ seed (APEX Horizon: `AHT`၊ `AHL`၊ `AHV`၊ EMP002 Su Myat Noe၊ EMP006 Hnin Ei Phyu) ကို သုံးထားပါတယ်။ အားလုံး စိတ်ကူးယဉ် data ပါ။
- **Logic အသေးစိတ် (Save နှိပ်ရင် ဘာဖြစ်လဲ):** [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md)။ Entity တွေ ဘယ်လို ဆက်စပ်လဲ: [FORM-CONCEPTS-AND-RELATIONSHIPS.md](FORM-CONCEPTS-AND-RELATIONSHIPS.md)။
  ဒီဖိုင်က **field** (label၊ required၊ အရှည်၊ format၊ message) ကို အဓိက ရှင်းပါတယ်။

**ဖတ်နည်း:** `*` = မဖြည့်မနေရ (required)၊ 🔒 = ဖန်တီးပြီးရင် UI မှာ ပြန်ပြင်မရ။ Quote ထဲက English စာသား (`"..."`) တွေက screen ပေါ် တကယ်ပေါ်တဲ့ message တွေပါ။

---

## Mode နှစ်မျိုး: Mock နဲ့ API

| | **Mock (demo build၊ GitHub Pages၊ `npm start`)** | **API (`npm run start:api`၊ UAT)** |
|---|---|---|
| Data | Browser storage ထဲမှာ သိမ်း | SQL Server (.NET API) |
| စစ်တာ | UI validator + mock service rule အချို့ | UI validator + API validator + domain rule + database constraint |
| Permission | Simulation သာ။ **ဘာမှ မတားဆီးပါ** (security မဟုတ်) | Request **တိုင်း**မှာ `module:Action` (ဥပမာ `leave:Approve`) စစ်ပြီး မရှိရင် 403 |
| Row scoping | မရှိ | Attendance၊ Leave၊ KPI မှာ **Own / Team / All** tier။ Payroll မှာ `payroll:Approve` ရှိမှ တခြားသူ့ data မြင်။ Scope အပြင်က record ကို 404 ပြန် |
| ကိုယ့်ကိစ္စ ကိုယ်မဆုံးဖြတ်ရ | Leave နဲ့ KPI scorecard မှာ mock က message ပြ။ Attendance request၊ salary၊ payroll approve မှာ mock မစစ်ဘဲ UI က ခလုတ်ဖျောက်ရုံ | Server က အမြဲစစ် (leave၊ attendance request၊ salary၊ exit၊ KPI၊ payroll approve) |

- **UI limit နဲ့ API limit မတူနိုင်ပါ။** UI က ပိုတင်းကျပ်တာ များပါတယ် (ဥပမာ shift code UI ≤ 10၊ API ≤ 20)။ ဇယားတွေမှာ ကွာရင် "API ≤ 20" လို့ ထည့်ရေးထားပါတယ်။ Postman နဲ့ API ကို တိုက်ရိုက်စမ်းရင် API limit သက်ရောက်ပါတယ်။
- Rule တချို့က **UI မှာပဲ** ရှိပါတယ် (ဥပမာ Edit မှာ code ပိတ်ထားတာ၊ file type စစ်တာ)။ ဒါတွေကို "UI သာ" လို့ မှတ်ထားပါတယ်။
- ဒီဖိုင်က "mock ကစစ်တယ်" လို့ ရေးထားတာဟာ demo မှာ message ပြတယ်ဆိုတာပဲ ဖြစ်ပါတယ်။ Security အဖြစ် မယူရပါ။

---

## အားလုံးနဲ့ သက်ဆိုင်တဲ့ စည်းမျဉ်း

- **Code field:** အကြီးစာလုံး (A–Z)၊ ဂဏန်း၊ `-` ပဲ ရပြီး စာလုံး ဒါမှမဟုတ် ဂဏန်းနဲ့ စရမယ်။ ဥပမာ `YGN-HQ`၊ `EMP-001`။
  စာလုံးအသေး၊ အကြီး ကြိုက်တာ ရိုက်လို့ရပါတယ်။ ရိုက်နေစဉ်မှာပဲ စာလုံးကြီး ပြောင်းပြပြီး စာလုံးကြီးနဲ့ သိမ်းပါတယ် (`fin` → `FIN`)။ Message: `"Use letters, numbers and dashes only."` (UI နဲ့ API တူ)။ Entity တစ်ခုအတွင်း မထပ်ရ: `Company code "AHT" already exists.`
- **🔒 Code:** Edit မှာ code ကို ပိတ်ထားတာ **UI သာ** ဖြစ်ပါတယ်။ API က update request ထဲက code ကို လက်ခံပါတယ်။
- **Status (Active / Inactive):** သုံးနေတဲ့ record ကို ဖျက်မရ (`"X" cannot be deleted because it is used by … Deactivate it instead.`)၊ Inactive လုပ်ရ။
  Inactive Company/Branch/Department/Position ကို ဝန်ထမ်းအသစ်မှာ ရွေးရင် save လုပ်ချိန် ငြင်း (`"This department is inactive."`)။ Inactive record တွေ dropdown ထဲမှာ ဆက်ပေါ်နိုင်ပါတယ်။
- **Date field (ရက်စွဲ box အားလုံး):** `dd/MM/yyyy` (ဥပမာ `23/12/2026`) နဲ့ ပြပြီး ရိုက်ထည့်ရပါတယ်။ ဘေးက calendar icon ကို နှိပ်ရင် calendar ပွင့်ပါတယ်။
  `d/M/yyyy`၊ `dd-MM-yyyy`၊ `dd.MM.yyyy`၊ `yyyy-MM-dd`၊ `23 Dec 2026` လည်း ရိုက်လို့ရပြီး box က ထွက်တာနဲ့ `dd/MM/yyyy` ပြောင်းပြပါတယ်။
  နှစ်ကို **၄ လုံး** ရိုက်ရပါတယ် (`23/12/26` မရ)။ `31/02/2026` လို မရှိတဲ့ရက်ကို ငြင်းပါတယ် (`"Enter a valid date."`)။
  Browser ဒါမှမဟုတ် ကွန်ပျူတာ language ဘာပဲထားထား format မပြောင်းပါ။ သိမ်းတဲ့တန်ဖိုး (API၊ mock၊ Excel) ကတော့ `yyyy-MM-dd` အတိုင်းပါ။
- **Month field (လ box၊ ဥပမာ Pay Items နဲ့ Staff Fines ရဲ့ Month၊ policy တွေရဲ့ From month):** `MM/yyyy` (ဥပမာ `11/2026`) နဲ့ ပြ/ရိုက်ပါတယ်။
  Calendar က နှစ်တွေကနေ စပွင့်ပြီး လကို ရွေးတာနဲ့ ပိတ်ပါတယ်။ သိမ်းတဲ့တန်ဖိုးက `yyyy-MM` ပါ။
- **Date "not in future":** ယနေ့ ဒါမှမဟုတ် အတိတ်ပဲ ရ။ UI message: `"<Label> cannot be in the future."`။ "ယနေ့" ကို General settings ရဲ့ Time zone နဲ့ တွက်ပါတယ်။
- **Phone:** ရှေ့မှာ `+` ပါလို့ရ၊ ပြီးရင် ဂဏန်း၊ space၊ `-` စုစုပေါင်း **၈–၂၀ လုံး**၊ ဂဏန်းနဲ့ စ/ဆုံး ရမယ် (ဥပမာ `+95 9 555 0111`)။
  UI: `"Enter a valid phone number (digits, spaces or dashes, optional +)."`၊ API: `"Enter a valid phone number."` (API က ≤ 25 လုံးလည်း စစ်)။
- **Email:** UI: `"Enter a valid email address."`။ API က `@` တစ်လုံးတည်း ရှေ့နောက်မှာ စာပါရင် လက်ခံပါတယ်။
- **Length message:** UI: `"<Label> cannot exceed N characters."`၊ API: `"<Label> must be at most N characters."` (ရှေ့နောက် space ဖြတ်ပြီးမှ ရေတွက်)။
- **File field (CRUD ဖောင်တွေ၊ ဥပမာ document၊ leave document၊ resume):** PDF၊ DOC/DOCX၊ PNG၊ JPG/JPEG၊ ≤ 5 MB (**UI သာ** စစ်)။
  `"Allowed file types: PDF, Word, PNG or JPG."` / `"The file is larger than 5 MB."`။ **ဖိုင်နာမည်ပဲ သိမ်းပါတယ်**၊ ဖိုင်ကို mock ရော API ရော မသိမ်းပါ။
  (KPI evidence နဲ့ grievance file ကတော့ API မှာ ဖိုင်တကယ် သိမ်းပါတယ်။ သက်ဆိုင်ရာ အပိုင်းမှာ ကြည့်ပါ။)
- **Error ပြပုံ:** Field ပြဿနာကို field အောက်မှာ အနီရောင်နဲ့ ပြပါတယ်။ Server (mock ဒါမှမဟုတ် API) က ပြန်လာတဲ့ field error ကိုလည်း အဲဒီ field အောက်မှာ ပြပြီး၊ အနှစ်ချုပ် message ကို ဖောင်ထိပ်မှာ ပြပါတယ်။
- **RowVersion (API သာ):** လူ ၂ ယောက် တစ်ပြိုင်တည်း ပြင်ရင် နောက်မှ save လုပ်သူကို 409 Conflict နဲ့ ငြင်းပါတယ်။ Reload လုပ်ပြီး ပြန်ပြင်ရပါတယ်။

---

## ၀။ Sign-in

| ဖောင် | Field | * | စည်းမျဉ်း / message |
|---|---|---|---|
| Login | Email | * | email ပုံစံ။ UI: `"Enter a valid email address."` |
| | Password | * | UI: `"Enter your password."` |
| | Remember me (API) / Keep me signed in (mock) | | checkbox |
| Forgot password | Email | * | email ပုံစံ။ API မှာ email ပို့စနစ် မရှိရင် 503 |
| Reset password | New password | * | **≥ 6 လုံး**: `"Password must be at least 6 characters."` (API: `"Use at least 6 characters."`) |
| | Confirm new password | * | `"Passwords do not match."` / `"Confirm your new password."` |

- **Mock:** "Use demo" ခလုတ်က `sumyat.noe@apexhorizon.example` နဲ့ demo password ကို ဖြည့်ပေးပါတယ်။ Sign-in ဟာ simulation ပါ။
- **API:** Password ၅ ကြိမ်မှားရင် ၁၅ မိနစ် lock။ ဘယ်အကြောင်းနဲ့ ကျကျ `"Sign-in failed. Check your details or contact your administrator."` တစ်မျိုးတည်း ပြပါတယ်။ အသေးစိတ်: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 1။

---

## ၁။ Settings

User၊ Role၊ Permission စီမံဖို့ API မှာ `settings:*` permission ရော **HR Administrator** role ရော လိုပါတယ်။

### General Settings (`/settings/general`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Organization name | ကုမ္ပဏီအမည် (UI မှာ ပြဖို့) | * | ≤ 80။ `Golden Lotus Trading` |
| Contact email | HR ဆက်သွယ်ရမယ့် email | * | email ပုံစံ။ `hr@goldenlotus.example` |
| Time zone | အချိန်ဇုန် | * | စာရင်းထဲက ရွေး (API: `"Choose a listed time zone."`)။ `Asia/Yangon` |
| Date format | ရက်စွဲပြပုံ | * | `yyyy-MM-dd`၊ `dd/MM/yyyy`၊ `MM/dd/yyyy`၊ `dd MMM yyyy` |
| Currency code | ငွေကြေးကုဒ် | * | အကြီးစာလုံး ၃ လုံး: `"Use three capital letters, e.g. MMK."`။ `MMK` |
| Fiscal year starts in | ဘဏ္ဍာနှစ်စတဲ့လ | * | January–December |
| Send email notifications / Send a weekly digest | | | toggle |

- **ဘယ်မှာ သုံးလဲ (UI သာ):** Organization name ကို sidebar၊ footer၊ print header နဲ့ letter တွေမှာ၊ Date format နဲ့ Currency code ကို ရက်စွဲ/ငွေ ပြပုံမှာ၊ Time zone ကို "ယနေ့" တွက်ရာမှာ သုံးပါတယ်။
  Date format က စာသားအဖြစ် ပြတဲ့ ရက်စွဲကိုပဲ ပြောင်းပါတယ်။ ရက်စွဲ ရိုက်ထည့်တဲ့ box တွေက ဒီ setting နဲ့ မဆိုင်ဘဲ အမြဲ `dd/MM/yyyy` ပါ။
  Fiscal year နဲ့ toggle ၂ ခုကို သုံးတဲ့ screen code ထဲမှာ မတွေ့ပါ။ **Server က ဒီတန်ဖိုးတွေ ဘယ်တွက်ချက်မှုမှာမှ မသုံးပါ။**
- Save ဖို့ `settings:Edit` လို။ `settings:View` မရှိတဲ့သူက default (`yyyy-MM-dd`၊ `MMK`) ကိုပဲ မြင်ပါတယ်။
- Mock မှာ **Reset data** ခလုတ် (Demo data) ပါပြီး browser ထဲက data အကုန်ဖျက်၊ starting data ပြန်ထည့်၊ sign out လုပ်ပါတယ်။

### Role (`/settings/roles`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Role name | Role အမည် | * | UI ≤ 40 (API ≤ 60)၊ unique (စာလုံးကြီး/သေး မခွဲ): `Role name "X" already exists.`။ Built-in role (HR Administrator၊ Employee) ကို rename မရ |
| Status | Active / Inactive | * | Active user ရှိတဲ့ role ကို Inactive မလုပ်ရ: `"{n} active user(s) still have this role. Move them to another role first."`။ Built-in ကို Inactive/ဖျက် မရ |
| Description | ဘာအတွက်လဲ | | UI ≤ 200 (API ≤ 300) |

Row menu ရဲ့ **Edit permissions** က Permissions screen ကို အဲဒီ role ရွေးပြီး ဖွင့်ပါတယ်။

### Permissions (`/settings/permissions`)

| Control | ဆိုလိုတာ | စည်းမျဉ်း |
|---|---|---|
| Role | ဘယ် role ရဲ့ permission လဲ | မသိမ်းရသေးတဲ့ အပြောင်းအလဲရှိရင် `Discard unsaved changes?` မေး |
| Module × View / Create / Edit / Delete / Approve / View sensitive / Edit sensitive / View bank / Edit bank / View blacklist / Edit blacklist | checkbox matrix | Module မှာ မရှိတဲ့ action က `—` (sensitive၊ bank၊ blacklist column တွေက Employees မှာပဲ ရှိ)။ တစ်ခုခု tick ရင် **View ကို အလိုအလျောက် tick**၊ View ဖြုတ်ရင် အဲဒီ module အကုန်ဖြုတ်။ Edit sensitive / Edit bank / Edit blacklist tick ရင် သူ့ View (View sensitive / View bank / View blacklist) ပါ tick၊ အဲဒီ View ဖြုတ်ရင် သူ့ Edit ပါ ဖြုတ်။ Table အောက်မှာ column အဓိပ္ပာယ် (Edit bank က payment method Bank/Cash ပြောင်းခွင့်ပါ ပေး) ကို ရှင်းပြထားပါတယ်။ API ကလည်း Edit → View အတွဲကို စစ်လို့ (အောက်က **API** ကြည့်) UI ရဲ့ click တွေက အတွဲမပြည့်တဲ့ grant ကို ဘယ်တော့မှ မပို့ပါ |
| Reset / Save permissions | | Save ဖို့ `settings:Edit` လို |

- Matrix ရဲ့ module တွေ: Dashboard၊ Organization၊ Employees၊ Attendance၊ Leave၊ Payroll၊ Recruitment၊ Settings၊ KPI Setup (`kpi-setup`)၊ Performance (`kpi`)၊ Grievances နဲ့ grievance case-team module ၃ ခု။
  `employees:ViewSensitive` / `EditSensitive` က View sensitive / Edit sensitive column (ကိုယ်ရေး data: employee documents၊ background၊ form ရဲ့ ကိုယ်ရေး field တွေ)။
  `employees:ViewBank` / `EditBank` က View bank / Edit bank column (salary bank account၊ `EditBank` က payment method ပြောင်းခွင့်ပါ)။ `employees:ViewBlacklist` / `EditBlacklist` က View blacklist / Edit blacklist column (do-not-rehire list)။
  `excel:*`၊ `activity:View` ကို ဒီ screen မှာ မပြပါ (save က မထိဘဲ ပြန်ပို့ပါတယ်)။
- **API:** View မပါဘဲ တခြား action ပေးရင် `"{Module}: View is required to grant other permissions."`။ Edit grant ကို သူ့ View အတွဲမပါဘဲ ပေးရင်လည်း (module က အဲဒီ View ကို သတ်မှတ်ထားရင်) ငြင်းပါတယ်: `EditSensitive` → `ViewSensitive`၊ `EditBank` → `ViewBank`၊ `EditBlacklist` → `ViewBlacklist` (ဥပမာ `"Employees: View sensitive is required to grant Edit sensitive."`၊ module field မှာ `"View sensitive is required."`)။ ဒီ screen ရဲ့ click တွေက အဲဒီလို grant ကို မဖန်တီးပါ။ Server မှာ အရင်ကတည်းက အတွဲမပြည့်တဲ့ grant (ဥပမာ `EditBank` သာရှိ) ရှိနေရင် save က အဲဒီ message နဲ့ ငြင်းပါတယ် (toast မှာ ပြ)၊ column တွေ ရှိလာပြီမို့ View bank ကို tick ပြီး ပြန် save လို့ရပါတယ်။ Mock ကလည်း အတွဲ ၃ ခုလုံးကို အတူတူ ငြင်းပါတယ်။ HR Administrator ကို ပြင်ရင် `"HR Administrator always has full access and cannot be changed."` (UI ကလည်း matrix ကို lock လုပ်ထား)။ Save ပြီးတာနဲ့ server မှာ နောက် request ကစ သက်ရောက်ပါတယ်။
- **Mock:** `"Simulation only — these permissions are stored in memory and are not enforced anywhere in this demo."` ဆိုတဲ့ notice ပြပါတယ်။

### User (`/settings/users`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employee 🔒 | ဘယ်ဝန်ထမ်းရဲ့ account လဲ | * | လက်ရှိ ဝန်ထမ်း (exit date မရှိ)၊ account မရှိသေးသူသာ ပေါ်။ API: `"Choose a current employee."`၊ `"This employee already has a user account."` |
| Role | ဘယ် role | * | Active role သာ: `"Choose an active role."` |
| Status | Active / Inactive / Locked | * | Create မှာ API က **Active / Inactive** ပဲ လက်ခံ (`"Status must be Active or Inactive."`) |
| Initial password (API သာ) | ပထမဆုံး password | * | **≥ 6 လုံး** (`"Use at least 6 characters."`)။ Create မှာပဲ ပေါ်။ နောက်ထပ် ဘယ်တော့မှ မပြ |
| Email / Last sign-in | ကြည့်ရုံ | | Email နဲ့ Name ကို ဝန်ထမ်းရဲ့ work email (lowercase) နဲ့ first + last name ကနေ ကူး။ ကိုယ်တိုင် ရိုက်မရ |

- **Edit:** API မှာ Role တစ်ခုပဲ ပြင်လို့ရပါတယ်။ Status ပြောင်းတာကို UI က Activate / Deactivate / Unlock command အဖြစ် ပို့ပါတယ် ([MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 11)။
- **ကိုယ့် account:** role ပြောင်း၊ Inactive၊ ဖျက် မရ: `"You cannot change your own role or deactivate your own account."` / `"You cannot delete your own account."`
- **Active HR Administrator ၁ ယောက် အမြဲရှိရမယ်:** `"There must always be one active HR Administrator."`
- **Activate:** ထွက်ပြီးသား ဝန်ထမ်းရဲ့ account ကို မဖွင့်ရ: `"This user's employee has left the company, so the account cannot be activated."`

**Row action များ**

| Action | ဘယ်အချိန်ပေါ်လဲ | စည်းမျဉ်း |
|---|---|---|
| Unlock account | Status = Locked | Lock ပြုတ်ပြီး Active ပြန်ဖြစ် |
| Send password reset | ကိုယ့် row မဟုတ်ရင် | Confirm: `Send password reset?`။ API: email ပို့စနစ် မရှိရင် 503၊ Locked/Inactive/role inactive/ထွက်ပြီးသားလူ ဆို ငြင်း။ Admin က token မမြင်ရ |
| **Link to employee** | **Employee မချိတ်ရသေးတဲ့ account** သာ ("Employee" column မှာ `Not linked`) | အောက်မှာ ကြည့် |

**Link to employee (`POST /api/users/{id}/link-employee`)**

- ဝန်ထမ်းကို ကိုယ်တိုင် မရွေးရပါ။ Server က **account email နဲ့ work email တူတဲ့ (ရှေ့နောက် space ဖြတ်၊ စာလုံးကြီး/သေး မခွဲ) လက်ရှိ ဝန်ထမ်း (exit date မရှိ)** ကို ရှာပြီး ချိတ်ပါတယ်။
- Confirm dialog `Link to employee?` က ဝန်ထမ်းကို ကြိုပြပါတယ် (`employees:View` ရှိရင်): `Link <account> to <name> (<code>)? They must sign in again.`
- ငြင်းတဲ့ message များ (409):
  - `"This account is already linked to an employee."`
  - `"This account has no email address to match an employee by."`
  - `"No current employee has the work email <email>."`
  - `"<Name> already has a user account."`
- ချိတ်ပြီးရင် account name က ဝန်ထမ်းနာမည် ဖြစ်ပြီး (email မပြောင်း) **အဲဒီ user ရဲ့ session အားလုံး ကုန်ပါတယ်**။ ကိုယ့် account ကို ချိတ်ရင် `"Your account is now linked. You will be signed out to apply the link."` ပြပြီး sign out ဖြစ်ပါတယ်။
- App ထဲကနေ link ကို ပြန်ဖြုတ်လို့ မရပါ ("Wrong link recovery": [api/README.md](../api/README.md))။
- Mock မှာလည်း rule နဲ့ message တူအောင် simulate လုပ်ပါတယ် (session ကုန်တာ မပါ)။

---

## ၂။ Organization

Permission: `organization:Create` / `Edit` / `Delete`။ Row scoping မရှိ။ Code အားလုံး API ≤ 20 (UI ပိုတိုတယ်)။

### Company

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Company code 🔒 | ကုမ္ပဏီကုဒ် | * | UI ≤ 10၊ unique။ `GLT` |
| Company name | ခေါ်တဲ့အမည် | * | ≤ 100၊ unique။ `Golden Lotus Trading` |
| Legal name | ဥပဒေအရ အမည်အပြည့်အစုံ | * | ≤ 150။ `Golden Lotus Trading Co., Ltd.` |
| Registration number / Tax ID | မှတ်ပုံတင်/အခွန်အမှတ် | | ≤ 40 စီ |
| Industry | လုပ်ငန်းအမျိုးအစား | * | ≤ 80 |
| Founded date | တည်ထောင်သည့်ရက် | * | not in future |
| Email / Phone | ဆက်သွယ်ရန် | * / * | Email ≤ 120၊ phone ပုံစံ |
| Website | ဝက်ဘ်ဆိုက် | | ≤ 150 |
| Address / City / Country | လိပ်စာ | – / * / * | Address ≤ 200၊ City/Country ≤ 60။ Country default `Myanmar` |
| Status | Active / Inactive | * | |

### Branch

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Company | ဘယ်ကုမ္ပဏီရဲ့ ဌာနခွဲ | * | Active company ဖြစ်ရ: `Company "X" is inactive and cannot receive new branches.` |
| Branch code 🔒 | ဌာနခွဲကုဒ် | * | UI ≤ 12။ `YGN-HQ` |
| Branch name | အမည် | * | ≤ 100 |
| Branch type | Head Office / Branch / Regional Office / Warehouse | * | |
| Email / Phone | ဆက်သွယ်ရန် | – / – | Email ≤ 120၊ phone ပုံစံ |
| Address / City / Country | လိပ်စာ | – / * / * | Address ≤ 200 |
| Branch manager | ဌာနခွဲမန်နေဂျာ | | ဝန်ထမ်းထဲက (အလွတ်ထားလို့ရ) |
| Opened date | ဖွင့်သည့်ရက် | | not in future (အလွတ်ထားလို့ရ) |
| Location check | တည်နေရာစစ်ဆေးမှု | * | Off (မဖတ်) / Monitor (မှတ်ရုံ) / Enforce (Radius အပြင် check-in ပယ်၊ mobile app သာ)။ Default `Off` |
| Allowed radius (metres) | ခွင့်ပြုအကွာအဝေး | * | 30 - 5000၊ ကိန်းပြည့်။ Default 150 |
| Latitude / Longitude | လတ္တီတွဒ် / လောင်ဂျီတွဒ် | | နှစ်ခုလုံး သို့ နှစ်ခုလုံးမထည့်။ Monitor / Enforce ဆို လိုအပ် |
| Status | Active / Inactive | * | |

### Department

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Company | ကုမ္ပဏီ | * | |
| Branch | ဘယ်ဌာနခွဲမှာ ရှိလဲ | * | ရွေးထားတဲ့ Company ရဲ့ Branch သာ ပေါ်။ မကိုက်ရင် `"The selected branch does not belong to the selected company."` |
| Department code 🔒 | ကုဒ် | * | UI ≤ 10။ `HR-ADM` |
| Department name | အမည် | * | ≤ 100 |
| Department head | ဌာနအကြီးအကဲ | | ဝန်ထမ်းထဲက |
| Cost center | ကုန်ကျစရိတ်ကုဒ် (စာရင်းကိုင်) | | ≤ 20။ `CC-100` |
| Description | ဖော်ပြချက် | | ≤ 300 |
| Status | | * | |

### Section

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Department | ဘယ်ဌာနအောက်မှာလဲ | * | Active department |
| Section code 🔒 | ကုဒ် | * | UI ≤ 12။ `HR-OPS` |
| Section name | အမည် | * | ≤ 100 |
| Supervisor | အုပ်ချုပ်သူ | | ဝန်ထမ်းထဲက |
| Description / Status | | – / * | ≤ 300 |

### Job Grade

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Grade code 🔒 | ကုဒ် | * | UI ≤ 6။ `STF` |
| Grade name | အမည် | * | ≤ 60 |
| Level | အဆင့် (1 = အငယ်ဆုံး) | * | UI 1–20 (API ≥ 1)။ Position ပြောင်းရင် Promotion/Transfer ခွဲဖို့ သုံး |
| Minimum / Maximum monthly salary (sample) | လစာ band | * / * | UI 0–1,000,000,000၊ ဒဿမ ≤ 2။ Max ≥ Min: UI `"Maximum must be greater than or equal to minimum."`၊ API `"Maximum salary must be greater than or equal to minimum salary."` |
| Description / Status | | – / * | ≤ 300 |

### Position

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Department | ဘယ်ဌာန | * | |
| Section | ဘယ်ကဏ္ဍ | | ရွေးထားတဲ့ Department ရဲ့ Section သာ (`"The selected section does not belong to the selected department."`) |
| Position code 🔒 | ကုဒ် | * | UI ≤ 12။ `HR-MGR` |
| Position title | ရာထူးအမည် | * | ≤ 100 |
| Job grade | လစာအဆင့် | * | Active grade |
| Approved headcount | ခွင့်ပြုထားသူ အရေအတွက် | * | UI 1–500 (API ≥ 1) |
| Reports to | ဘယ်ရာထူးကို report တင်လဲ | | ကိုယ့်ကိုယ်ကိုယ် မရ (`"A position cannot report to itself."`)၊ loop မရ |
| Description / Status | | – / * | ≤ 300 |

---

## ၃။ Employees

### Employee form (`/employees/new`၊ `/employees/:id/edit`)

အပိုင်း ၇ ခု (Personal၊ Contact၊ Address၊ Emergency contact၊ Employment၊ Organization assignment၊ Salary payment)၊ ထပ်ခါထည့်လို့ရတဲ့ background အပိုင်း ၃ ခု (**Family**၊ **Work experience**၊ **Qualifications**၊ [Employee background](#employee-background) မှာ ကြည့်ပါ) နဲ့ **Profile photo**၊ **Documents** ပါပါတယ်။
Permission: `employees:Create` / `Edit`၊ ကိုယ်ရေး data `ViewSensitive` / `EditSensitive`၊ bank `ViewBank` / `EditBank`။
Edit မှာ permission မရှိတဲ့ field ကို ဖျောက် ဒါမှမဟုတ် read-only လုပ်ပါတယ် (UX သာ၊ API ကစစ်)။ Create မှာ `employees:Create` တစ်ခုတည်းနဲ့ ဖြည့်လို့ရပါတယ် (bank field တွေကတော့ `employees:EditBank` ရှိမှ ပြ၊ အောက်က **Salary payment** ကြည့်ပါ)။

**Personal information**

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| First name / Last name | အမည် | * / * | ≤ 60 |
| Gender | Male / Female / Other | * | Leave type eligibility မှာ သုံး |
| Date of birth | မွေးသက္ကရာဇ် | * | not in future၊ **အသက် ၁၈ နှစ်ပြည့်ရမယ်**။ UI: `"Employee must be at least 18 years old."`၊ mock/API: `"Employees must be at least 18 years old."` |
| Marital status | Single / Married / Divorced / Widowed | * | |
| Nationality | နိုင်ငံသား | * | ≤ 60။ `Myanmar` |
| National ID / passport no. | မှတ်ပုံတင်/ပတ်စပို့ | * | ≤ 40။ ပုံစံ မစစ်၊ unique မစစ် |

**Contact information**

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Work email | ကုမ္ပဏီ email | * | ≤ 120၊ **unique** (lowercase နဲ့ သိမ်း): `Work email "…" already exists.`။ User account နဲ့ ချိတ်ရာမှာလည်း သုံး |
| Personal email | ကိုယ်ပိုင် email | | ≤ 120 |
| Mobile phone | လက်ကိုင်ဖုန်း | * | phone ပုံစံ (`+95 9 123 456 789`) |
| Alternate phone | အခြားဖုန်း | | phone ပုံစံ |

**Address information**

| Field | * | စည်းမျဉ်း |
|---|---|---|
| Address line 1 / Address line 2 | * / – | ≤ 120 စီ |
| City / State / region / Postal code / Country | * / – / – / * | City/State/Country ≤ 60၊ Postal ≤ 12 |

**Emergency contact:** Contact name (*, ≤ 80)၊ Relationship (*, Spouse / Father / Mother / Sibling / Child / Friend / Other)၊ Contact phone (*, phone ပုံစံ)။

**Employment information**

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employee code 🔒 | ဝန်ထမ်းကုဒ် | * | ≤ 12၊ **unique**၊ code ပုံစံ။ ဖောင်ဖွင့်တာနဲ့ ကြိုဖြည့် ("Suggested automatically"): mock က နောက်ဂဏန်း (`EMP061`)၊ API က `hr.EmployeeCodeSeq` ကနေ။ API က lowercase ကို uppercase ပြောင်းလက်ခံ |
| Employment type | Full-time / Part-time / Contract / Intern | * | Leave policy ရွေးရာမှာ သုံး |
| Employment status | Active / Probation / On Leave / Suspended / Resigned / Terminated | * | Resigned/Terminated ဆို Exit date လို (UI)။ **API က Create မှာ Resigned/Terminated ကို ငြင်း** (`"…Use the exit command when an employee leaves."`)၊ mock က လက်ခံ |
| Joining date | စတင်အလုပ်ဝင်ရက် | * | Leave နဲ့ salary ဒီရက်မတိုင်ခင် မရ၊ Payroll က ဒီကနေ prorate |
| Probation end date | စမ်းသပ်ကာလပြီးရက် | | Joining ထက် စောမရ (`"End date must be on or after the start date."`) |
| Exit date | ထွက်ခွာသည့်ရက် | | Joining ထက် စောမရ။ "Required for resigned or terminated employees" |

**Organization assignment**

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Company → Branch → Department | ကုမ္ပဏီ၊ ဌာနခွဲ၊ ဌာန | * | **ဆင့်ကဲ dropdown**: Company ရွေးမှ သူ့ Branch ပေါ်၊ Branch ရွေးမှ သူ့ Department ပေါ်။ Server: `"This branch does not belong to the chosen company."`၊ `"This department does not belong to the chosen branch."` |
| Section | ကဏ္ဍ | | Department ရဲ့ Section သာ |
| Position | ရာထူး | * | Department ရဲ့ position သာ (`"This position belongs to a different department."`) |
| Job grade | လစာအဆင့် | * | **Position ရွေးတာနဲ့ အဲဒီ position ရဲ့ grade ကို အလိုအလျောက်ဖြည့်** (ပြန်ပြောင်းလို့ရ၊ server က grade ဘာမဆို လက်ခံ) |
| Reporting manager | ကိုယ့်အထက်လူ | | လက်ရှိ ဝန်ထမ်းသာ၊ ကိုယ့်ကိုယ်ကိုယ် မရ (`"An employee cannot be their own manager."`)၊ loop မရ (`"Choose a manager who does not report to this employee, directly or indirectly."`) |
| Work shift | အလုပ်ချိန် | | Active shift သာ ပေါ်။ ပြောင်းရင် **ဒီနေ့ကစ** သက်ရောက်ပြီး schedule လုပ်ထားတဲ့ move ကို ဖျက်။ Rotation ပေါ်က ဝန်ထမ်းဆို pattern ရဲ့ ပထမ working step ရဲ့ shift (representative shift) ကို ပြ၊ မပြောင်းဘဲ save ရင် rotation ဆက်ရှိ၊ **ပြောင်းရင် rotation ဒီနေ့ ဆုံး** (warning မပြ) |

**Salary payment** (section id `bank`၊ sample data only)

Payment method ကို အရင်ရွေးပြီး bank field တွေက အဲဒီ method အပေါ် မူတည်ပါတယ်။ Rule တွေက `core/utilities/payment-method.ts` မှာ ရှိပြီး form၊ mock service နဲ့ Excel import အတူတူ သုံးပါတယ်။

| Field | * | စည်းမျဉ်း |
|---|---|---|
| Payment method | * | **Bank transfer** / **Cash** (segmented ခလုတ်)။ ဝန်ထမ်းအသစ်ဆို default **Bank**။ Bank account endpoint နဲ့ မဟုတ်ဘဲ employee ရဲ့ main request (`POST /api/employees`၊ `PUT /api/employees/{id}`၊ `employees:Create` / `Edit`) နဲ့ သိမ်းပါတယ်။ ကိုယ်ရေး data မဟုတ်လို့ `employees:View` ရှိရင် profile မှာ မြင်ရပါတယ်။ Create မှာ မပို့ရင် Bank၊ Update မှာ မပို့ရင် မပြောင်း။ Bank / Cash မဟုတ်ရင် `paymentMethod` field မှာ `"Choose Bank or Cash."`။ **Update မှာ method ကို ပြောင်းဖို့** (သိမ်းထားတာနဲ့ မတူရင်သာ) `employees:EditBank` လိုပြီး ကိုယ့် record ကို ဘယ် role မှ မပြောင်းရ (အောက်က **ပြောင်းခွင့်** ကြည့်)။ Create မှာ ဘယ် method မဆို ရ |
| Bank name | Bank ဆို * | ≤ 60 |
| Bank branch | – | ≤ 60၊ ဘယ်တော့မှ မလို |
| Account holder name | Bank ဆို * | ≤ 80 |
| Account number | Bank ဆို * | ဂဏန်းသာ **၈–၂၀ လုံး** (API: `"Account number must be 8 to 20 digits."`)။ List/profile မှာ နောက်ဆုံး ၄ လုံးပဲ ပြ |

- **Bank:** Bank name၊ Account holder name၊ Account number သုံးခုလုံး လို (`"Bank name is required."` စသဖြင့်)။ Server (API) ကတော့ Bank ဖြစ်ပြီး account မရှိတာကို လက်ခံပြီး payroll မှာ cash နဲ့ပေးကာ warning ပြပါတယ်။
- **Cash:** Bank field တွေ optional ဖြစ်ပြီး hint `"Leave empty to pay salary in cash, or keep an account on file."` ပြပါတယ်။ ဒါပေမဲ့ **all-or-nothing**: သုံးခုထဲက တစ်ခုဖြည့်ရင် ကျန်နှစ်ခုလည်း လို (Branch တစ်ခုတည်းဖြည့်တာက account မဟုတ်လို့ မတောင်း)။ Account ကို file ပေါ်မှာ ထားပြီး cash နဲ့ပေးလို့ ရပါတယ်။
- **Account ရှိပြီးသား ဝန်ထမ်း:** Account ကို ဖျက်တဲ့ endpoint မရှိလို့ Cash ပြောင်းရင်တောင် bank field တွေကို အလွတ်လုပ်လို့ မရပါ (hint: `"The account stays on file; salary is paid in cash while the method is Cash."`)။
- **Permission:** Bank field တွေကို ကြည့်/ပြင်ခွင့် (`employees:ViewBank` / `EditBank`) မရှိရင် Edit မှာ ဖျောက် ဒါမှမဟုတ် read-only လုပ်ပြီး **required မဖြစ်ပါ** (Bank ရွေးထားလည်း save ကို မတားပါ)။ Create မှာလည်း bank account က သီးသန့် call (`PUT /api/employees/{id}/bank-account`၊ `employees:EditBank`) ဖြစ်လို့ `EditBank` မရှိရင် bank field တွေကို မပြပါ။ Payment method ကတော့ အမြဲပြပါတယ်။
- **ပြောင်းခွင့် (Edit သာ):** API က method ကို **ပြောင်းရင်သာ** (တူတဲ့ method ပြန်ပို့တာ အမြဲရ) 403 နဲ့ ငြင်းပါတယ် — ကိုယ့် employee record ဆို `"You cannot change your own payment method."`၊ `employees:EditBank` မရှိရင် `"Changing the payment method needs the bank account permission (employees:EditBank)."` (ကိုယ့် record rule က အရင်)။ Bank account (`PUT /api/employees/{id}/bank-account`) ကိုလည်း ကိုယ့် record ဆို `"You cannot change your own bank account."` (403)။ Employee နဲ့ ချိတ်မထားတဲ့ account (built-in administrator) မှာ ကိုယ့် record မရှိပါ။ ဖောင်က Edit မှာ: `EditBank` မရှိရင် method ကို read-only + hint `"Only a user with the bank account permission can change the payment method."`၊ ကိုယ့် record ဆို method ကို read-only + hint `"You cannot change your own payment method."` နဲ့ bank field တွေကို read-only + hint `"You cannot change your own bank account."` (Bank name အောက်မှာ) ပြပါတယ်။ Read-only method ကို မပြောင်းဘဲ ပြန်ပို့လို့ ဖောင်ရဲ့ တခြား field တွေကို ဆက်ပြင်လို့ ရပါတယ်။ Create မှာ method ကို အမြဲ ရွေးလို့ရ။ API က method ငြင်းရင် message ကို `paymentMethod` field မှာ ပြ (`"Employment details not saved. …"`)၊ bank ငြင်းရင် `"Bank account not saved. You cannot change your own bank account."`။ Rule တွေ `core/utilities/payment-method.ts` (`paymentMethodLockReason`၊ `bankAccountLockReason`) မှာ (UX သာ၊ API ကစစ်)။ Mock မှာ permission list မရှိလို့ ကိုယ့် record rule ပဲ ပေါ်ပြီး mock service ကလည်း ဖောင်ရဲ့ update မှာ ကိုယ့် record ရဲ့ method/bank ပြောင်းတာကို အတူတူ ငြင်းပါတယ် (simulation သာ)။ Activity: `Payment method of "EMP038" changed to Cash`၊ `Bank account of "EMP038" updated` (bank/နံပါတ် မပါ)။
- **API mode:** Create မှာ account number မရှိရင် bank account call မပို့ပါ (Cash ဝန်ထမ်း)။ Account number ကို masked (`********9012`) နဲ့ load လုပ်ပြီး မပြောင်းဘဲ save ရင် သိမ်းထားတဲ့ နံပါတ်ကို ထိန်းပါတယ်။ `EmployeeDto.bankAccountMasked` က `employees:ViewBank` မရှိတဲ့ caller အတွက် **null** ပါ: HTTP adapter က null ကို "account မရှိ" လို့ မယူဘဲ "မသိ / ကြည့်ခွင့်မရှိ" အဖြစ်ယူပြီး masked နံပါတ်ကော account ရှိမရှိကော မပြပါ (API အဟောင်းက masked ပို့နေရင်လည်း ဖယ်)။
- **Profile:** Overview tab ရဲ့ **Salary payment** card မှာ Payment method (Bank transfer / Cash) ကို `employees:View` နဲ့ ပြပြီး bank account ကို `ViewBank` ရှိမှ ပြပါတယ်။ `ViewBank` ရှိရင် Cash + account ရှိ (`"A bank account is kept on file but not paid into."`)၊ Bank + account မရှိ (`"No bank account yet: payslips are paid in cash until one is added."`) ဆိုတာကိုပါ ပြပါတယ်။ Print မှာ Employment ထဲ **Salary payment** ပါပြီး Bank information မှာ account မရှိရင် `"No bank account on file."`။ `ViewBank` မရှိရင် masked နံပါတ်၊ "kept on file" / "No bank account yet" note၊ Bank information အပိုင်း ဘာမှ မပြပါ (account ရှိမရှိကို မပြော)။

**Profile photo:** PNG/JPG၊ ≤ 1 MB (`"Choose a PNG or JPG image."`၊ `"The image is larger than 1 MB."`)။

- **API mode:** ဓာတ်ပုံကို employee record ရဲ့ JSON ထဲ မထည့်ပါ။ Employee save ပြီးမှ `POST /api/employees/{id}/photo` (multipart, `file` + `rowVersion`) နဲ့ သီးသန့် upload လုပ်ပါတယ် (update မှာ employment → personal → bank → status ပြီးမှ နောက်ဆုံး)။ ဓာတ်ပုံကို server ပေါ်မှာ **file** အဖြစ် သိမ်းပြီး database မှာ `/api/employees/{id}/photo/{key}` URL ပဲ သိမ်းပါတယ်။ Server က type/size ကို ထပ်စစ်ပြီး အထက်က message နှစ်ခုကို ပြန်ပေးပါတယ်။ ဒါ့အပြင် ပုံရဲ့ အကျယ် ဒါမှမဟုတ် အမြင့် 4096 pixel ကျော်ရင် `"The image must be at most 4096 × 4096 pixels."` (server မှာပဲ စစ်ပါတယ်)။ ဓာတ်ပုံကို **ဒီ endpoint တွေကနေပဲ** ပြောင်းလို့ရပါတယ်။ `PUT /api/employees/{id}`၊ create နဲ့ Excel import က `photoUrl` ကို လျစ်လျူရှုပါတယ်။ Browser က ပုံကို 30 မိနစ်ပဲ cache လုပ်ပါတယ် (`private, max-age=1800`)။ EXIF (GPS စတဲ့) metadata ကိုတော့ upload လုပ်တဲ့အတိုင်း ထားပါတယ်။
- Update မှာ upload မအောင်ရင် `"Photo not saved. <message>"` (ဥပမာ `"Photo not saved. The image is larger than 1 MB."`၊ rowVersion ဟောင်းဆို `"Photo not saved. The record changed. Reload and try again."`)။ Create မှာ employee ဖန်တီးပြီးမှ upload မအောင်ရင် `"The employee was created (<code>), but the photo was not saved. <message>"`။
- **Remove** လုပ်ပြီး save ရင် `DELETE /api/employees/{id}/photo` နဲ့ server ပေါ်က file ကိုပါ ဖျက်ပါတယ်။ ဓာတ်ပုံ မပြောင်းရင် photo request မပို့ပါ။ Employee ကို ဖျက်ရင်လည်း ဓာတ်ပုံ file ကို ဖျက်ပါတယ်။
- ဓာတ်ပုံကို ကြည့်ခွင့်မရှိရင် (row scope အပြင် ဒါမှမဟုတ် `employees:View` မရှိ) သို့မဟုတ် file မရှိတော့ရင် avatar က နာမည် initials ကို ပြပါတယ်။
- **ဘယ်သူ upload လုပ်နိုင်လဲ (API):** Upload နဲ့ Remove က `PUT /api/employees/{id}` နဲ့ တူတဲ့ `employees:Edit` နဲ့ row scope လို (create ပြီးမှ upload လုပ်တာလည်း `employees:Edit` လို)။ Scope အပြင်က ဝန်ထမ်းဆို 404။ ကိုယ့် record ကို ပိတ်တဲ့ rule မရှိပါ။ Account တစ်ခု တစ်မိနစ် upload ၁၀ ကြိမ်အထိ (`Employee:PhotoUploadsPerMinute`)၊ ကျော်ရင် `"Too many photo uploads. Wait a minute and try again."`။ Activity: `Employee "EMP001" photo changed` / `Employee "EMP001" photo removed`။
- Mock mode: ဓာတ်ပုံကို browser ထဲမှာ data URL အဖြစ်ပဲ သိမ်းပါတယ် (ယခင်အတိုင်း)။

**Documents (ဖောင်ထဲ):** Document type (*)၊ Title (optional, ≤ 80၊ အလွတ်ဆို type နာမည်)၊ File (*, PDF/Word/PNG/JPG ≤ 5 MB)။ Employee save ပြီးမှ document တွေကို ယနေ့ရက်နဲ့ ထည့်ပါတယ်။

- Save မအောင်ရင် banner မှာ `"N fields need your attention"`၊ အောက်ခြေ action bar မှာ `"N fields to fix before saving"` ပြပြီး ပထမ အမှားဆီ scroll လုပ်ပါတယ်။ ဘယ်ဘက် section စာရင်းမှာ အမှားရှိတဲ့ section တွေကို အနီရောင်နဲ့ ပြပါတယ်။
- Create အောင်ရင် history မှာ `Joined as <position>` ရေးပါတယ်။ ကျန် history type: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 3။

### Employee background

Employee form ရဲ့ **Family**၊ **Work experience**၊ **Qualifications** အပိုင်း ၃ ခု (data အပိုင်းတွေနောက်၊ Profile photo ရှေ့) နဲ့ profile ရဲ့ **Background** tab (ကြည့်ရုံ)။
List တစ်ခုစီမှာ row တစ်ကြောင်းကို `<fieldset>` တစ်ခု ("Family member 2" စသဖြင့်) အဖြစ် ပြပြီး **Add family member** / **Add work experience** / **Add qualification** နဲ့ ထည့်၊ row ဘေးက ဖျက်ခလုတ် (`"Remove family member 2: <name>"`) နဲ့ ဖျက်ပါတယ်။
List တစ်ခုကို **row ၂၀** အထိပဲ ထည့်လို့ရပါတယ် (၂၀ ပြည့်ရင် Add ခလုတ် ပိတ်ပြီး `"Limit reached: up to 20 family members."`)။ API: `"Add at most 20 family members."`။

- **Permission:** API က ကြည့်ဖို့ `employees:ViewSensitive`၊ save ဖို့ `employees:EditSensitive` ကို request တိုင်း စစ်ပြီး `SelfService` scope (ကိုယ့် record၊ ကိုယ့်လက်အောက်၊ အားလုံး) အပြင်က ဝန်ထမ်းကို 404 ပြန်ပါတယ်။ ဖောင်က Edit မှာ `ViewSensitive` မရှိရင် အပိုင်း ၃ ခုကို ဖျောက်၊ `EditSensitive` မရှိရင် read-only ပြ၊ Create မှာ `EditSensitive` ရှိမှ ပြပါတယ် (UX သာ၊ API ကစစ်)။ Mock မှာ ဘာမှ မတားပါ။
- **Personal data:** Family member တွေက ဝန်ထမ်းမဟုတ်တဲ့ လူတွေရဲ့ ကိုယ်ရေး data ပါ။ Employee list/detail response၊ Excel import/export၊ activity စာသား၊ mobile API နဲ့ `hrms_report` reporting login မှာ မပါပါ။ Activity မှာ `Employee background "EMP001" updated` လို့ ဝန်ထမ်းကုဒ်ပဲ ရေးပါတယ်။
- Error key တွေက `family.0.name`၊ `workExperience.1.endDate`၊ `qualifications.0.yearCompleted` (row index က 0 ကစ) ဖြစ်ပြီး ဖောင်က သက်ဆိုင်ရာ row ရဲ့ field အောက်မှာ ပြပါတယ်။

**Family**

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Name | အမည် | * | ≤ 80။ `Sample Spouse One` |
| Relationship | ဆွေမျိုးတော်စပ်ပုံ | * | Spouse / Child / Father / Mother / Sibling / Other |
| Date of birth | မွေးသက္ကရာဇ် | | not in future |
| Occupation | အလုပ်အကိုင် | | ≤ 80 |
| Phone | ဖုန်း | | ≤ 25၊ phone ပုံစံ (`+95 9 000 000 101`) |
| Dependent | မှီခိုသူ ဟုတ်/မဟုတ် (toggle) | | Default No။ **မှတ်တမ်းသက်သက်ပါ၊ payroll မှာ မသုံးပါ** |

**Work experience** (ဝန်ထမ်းအဖြစ် မဝင်ခင်က အလုပ်တွေ)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Company | ကုမ္ပဏီ | * | ≤ 120။ `Example Trading Co.` |
| Job title | ရာထူး | * | ≤ 100 |
| Start date | စတင်ရက် | * | not in future |
| End date | ပြီးဆုံးရက် | | not in future၊ Start date ထက် စောမရ (UI: `"End date must be on or after the start date."`၊ API: `"End date cannot be before the start date."`)။ မရှိရင် အလွတ်ထား ("Leave empty if there is none") |
| Responsibilities | တာဝန်များ | | ≤ 1000 (textarea) |
| Reason for leaving | ထွက်ရသည့်အကြောင်း | | ≤ 300 |

**Qualifications**

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Type | အမျိုးအစား | * | Degree / Diploma / Certificate / Training |
| Qualification name | ဘွဲ့/လက်မှတ် အမည် | * | ≤ 150။ `B.Sc. Physics` |
| Institution | ကျောင်း/အဖွဲ့အစည်း | * | ≤ 150 |
| Field of study | ဘာသာရပ် | | ≤ 100 |
| Year completed | ပြီးဆုံးသည့်နှစ် | | 1900 မှ ယခုနှစ်အထိ၊ ဂဏန်းပြည့်။ UI: `"Year completed must be between 1900 and <ယခုနှစ်>."` / `"Enter a whole year."`၊ API: `"Enter a year from 1900 to <ယခုနှစ်>."` |
| Grade / result | အဆင့်/ရလဒ် | | ≤ 40 |

- စာသား field တွေကို ရှေ့နောက် space ဖြတ်ပြီးမှ သိမ်းပါတယ်။ ရက်စွဲ "ယနေ့" ကို API က business time zone နဲ့ တွက်ပါတယ်။
- **Version (API သာ):** List ၃ ခုလုံးအတွက် `version` တစ်ခုတည်း ရှိပါတယ်။ တခြားတစ်ယောက်က ကြားထဲ save ပြီးသွားရင် 409 Conflict နဲ့ ငြင်းပါတယ်။ Reload လုပ်ပြီး ပြန်ပြင်ရပါတယ်။

### Exit နဲ့ Reinstate (Employee form ရဲ့ Status ကနေ)

သီးသန့် exit ဖောင် မရှိပါ။ Edit မှာ **Employment status = Resigned / Terminated** နဲ့ **Exit date** ဖြည့်ပြီး save ရင် API mode မှာ UI က exit command (`POST /api/employees/{id}/exit`) ကို ခေါ်ပါတယ်။

| Field | * | စည်းမျဉ်း |
|---|---|---|
| Employment status | * | Resigned / Terminated (exit)၊ ထွက်ပြီးသားကနေ လက်ရှိ status ပြန်ရွေးရင် reinstate |
| Exit date | * | Joining ထက် စောမရ (`"The exit date cannot be before the joining date."`)။ အနာဂတ်ရက်လည်း ရ |

- API: `"You cannot record your own exit."`၊ `"Only an HR Administrator can record the exit of an HR Administrator."`
- Exit ဖြစ်တာနဲ့ user account Inactive ဖြစ်ပြီး session ကုန်ပါတယ်။ Reinstate က account ကို **အလိုအလျောက် ပြန်မဖွင့်ပါ**။

### Employee document (`/employees/documents`၊ profile ရဲ့ Documents tab)

Permission: ကြည့်ဖို့ `employees:ViewSensitive`၊ ထည့်/ပြင်/ဖျက်ဖို့ `employees:EditSensitive`။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employee | ဘယ်သူ့ document | * | Profile tab ကဆို ကြိုရွေးထားပြီး မပြ |
| Document type | National ID / Passport / Resume / Offer Letter / Employment Contract / Certificate / Work Permit / Medical Report / Other | * | default `Other` |
| Title | ခေါင်းစဉ် | * | ≤ 80 |
| File | ဖိုင် | * | PDF/Word/PNG/JPG ≤ 5 MB (UI သာ)။ **ဖိုင်နာမည်ပဲ သိမ်း** (API ≤ 260) |
| Uploaded on | တင်သည့်ရက် | * | not in future၊ default ယနေ့ |
| Expiry date | သက်တမ်းကုန်ရက် | | မကုန်ရင် အလွတ်ထား။ List မှာ "in N days / today / expired" ပြ |

### Letters (`/employees/:id/letters`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Letter | Employment certificate / Experience letter / Leave approval letter | * | Leave letter က `leave:View` ရှိမှ ပေါ် |
| Approved leave application | ဘယ်ခွင့်အတွက် | Leave letter ဆို * | ဒီဝန်ထမ်းရဲ့ Approved application သာ |
| Reference number | စာအမှတ် | * | ≤ 40 |
| Letter date | ရက်စွဲ | | default ယနေ့ |
| Signatory name | လက်မှတ်ထိုးသူ | * | ≤ 80 |
| Signatory title | ရာထူး | | ≤ 80 |

- Reference number နဲ့ Signatory name မဖြည့်ရင် Print ခလုတ် ပိတ်ထားပြီး `"Enter a reference number and a signatory name to print."` ပြ။
- Experience letter က exit date မရှိရင် `"An experience letter can only be issued to an employee who has left: this employee has no exit date."`
- Browser print သာ။ Server က letter မထုတ်ပါ၊ မသိမ်းပါ။

### Do-not-rehire (ထွက်ပြီးသား ဝန်ထမ်းရဲ့ profile section နဲ့ `/employees/do-not-rehire`)

Permission: `employees:ViewBlacklist` (ကြည့်) / `EditBlacklist` (ထည့်/ဖြုတ်)။ Seed မှာ HR Administrator ပဲ ရှိ။

| Dialog | Field | * | စည်းမျဉ်း |
|---|---|---|---|
| Add to do-not-rehire list? | Reason | * | ≤ 500။ Exit date ရှိတဲ့ ဝန်ထမ်းသာ: `"Only a former employee can be put on the do-not-rehire list."`။ In force entry တစ်ခုပဲ: `"This employee is already on the do-not-rehire list."` |
| Lift do-not-rehire entry? | Reason for lifting | * | ≤ 500။ Entry က history အဖြစ် ကျန်။ ၂ ခါ lift: `"This do-not-rehire entry has already been lifted."` |

Reason ကို ဒီ section နဲ့ list screen မှာပဲ ပြပြီး print မှာ မပါပါ။ Candidate တိုက်စစ်ပုံ: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 8။

---

## ၄။ Attendance

Permission: Shift၊ Rotation pattern၊ Holiday ပြင်ဖို့ `attendance:Edit` (create အတွက်လည်း)၊ Check in/out၊ adjustment၊ overtime တင်ဖို့ `attendance:Create`၊ ဆုံးဖြတ်ဖို့ `attendance:Approve`၊ ဖျက်ဖို့ `attendance:Delete`။ API မှာ Own / Team / All scope ချ။

### Shift (`/attendance/shifts`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Shift code 🔒 | ကုဒ် | * | UI ≤ 10 (API ≤ 20)။ `GEN` |
| Shift name | အမည် | * | ≤ 60 |
| Start time / End time | စ/ဆုံး အချိန် | * / * | End ≠ Start: UI `"End time must be different from the start time."`။ End < Start ဆို **overnight shift** လို့ အလိုလို ယူ ("Overnight · ends next day")။ API ကို flag မပါဘဲ End ≤ Start ပို့ရင် server `"Must be after the start time (or mark the shift as a night shift)."` |
| Unpaid break (minutes) | လစာမပေးတဲ့ အနားယူချိန် | * | UI 0–240 (API 0–1440)။ default 60 |
| Late grace period (minutes) | နောက်ကျခွင့် | * | UI 0–120 (API 0–1440)။ Start + grace ကျော်မှ Late၊ Late မိနစ်ကို **shift start ကနေ** ရေတွက် |
| Working days | အလုပ်လုပ်ရက်များ | * | အနည်းဆုံး ၁ ရက်: `"Choose at least one day."` |
| Calendar colour | schedule grid အရောင် | | `#rrggbb` (`"Use a colour like #3f6fd8."`) |
| Status | | * | Inactive shift ကို dropdown ကဖျောက်ရုံ (server က status မစစ်) |

### Rotation pattern (`/attendance/rotation-patterns`)

Dialog ဖောင် (Add pattern / Edit / Copy)။ Permission: ပြင်ဖို့ `attendance:Edit` (create အတွက်လည်း)၊ ဖျက်ဖို့ `attendance:Delete`။ UI message နဲ့ API message တူအောင် ညှိထားပါတယ် (ကွာရင် ဇယားမှာ ရေးထား)။ ဥပမာ data: `7A7B` / `Two-week day/evening` (WH-AM × 7၊ WH-PM × 7)၊ `4ON2OFF` / `Four on, two off` (SUP × 4၊ Off × 2)။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Code | ကုဒ် | * | 1–20 လုံး၊ စာလုံး၊ 0–9၊ `-` (code rule၊ စာလုံးအသေး ရိုက်လည်း စာလုံးကြီးနဲ့ သိမ်း)။ `"Code is required."`၊ `"Use letters, numbers and dashes only."`၊ API `"Code must be at most 20 characters."`၊ မထပ်ရ: `"This code is already used."`။ Edit မှာလည်း ပြင်လို့ရ။ `7A7B` |
| Name | အမည် | * | ≤ 60။ `"Name is required."` (UI `"Name cannot exceed 60 characters."`၊ API `"Name must be at most 60 characters."`)။ `Two-week day/evening` |
| Steps › Shift | step ရဲ့ shift ဒါမှမဟုတ် Off | * | Shift list ဒါမှမဟုတ် **"Off (day off)"**။ UI `"Shift is required."`။ Inactive shift ကို "(inactive)" နဲ့ ပြပြီး ရွေးမရ။ API `"Choose an active shift."` (`steps` မှာ) |
| Steps › Days | ရက်အရေအတွက် | * | ကိန်းပြည့် 1–90။ Field အောက်မှာ `"Days must be between 1 and 90."`၊ step list အောက်မှာ API နဲ့ တူတဲ့ `"Each step lasts 1 to 90 days."` |
| Steps (အားလုံး) | cycle | * | Step list အောက်မှာ API ရဲ့ `steps` message **တစ်ခုပဲ** ပြ (API အစဉ်အတိုင်း): step 1–366 ခု (`"A cycle can have at most 366 steps."`၊ Add step ခလုတ် 366 ရောက်ရင် ပိတ်)၊ step ရက် 1–90၊ ရက်ပေါင်း ≤ 366 (`"A cycle can be at most 366 days."`)၊ Shift ပါတဲ့ step ≥ 1 (`"Add at least one working step."`)။ "Cycle: N days" ကို တိုက်ရိုက်ပြ |
| Cycle starts (preview) | preview ရဲ့ day 1 | | Preview အတွက်ပဲ (default ဒီနေ့)၊ **မသိမ်းပါ**။ ၄ ပတ်စာ (Monday ကစ) ကို shift code / Off နဲ့ ပြ |
| Colour | list နဲ့ chip အရောင် | | Swatch ထဲက ရွေး (`#rrggbb`)။ API `"Use a colour like #3f6fd8."` |
| Active | assign လုပ်လို့ရမရ | | Default on။ Inactive ဆို Shift assignment မှာ ရွေးမရ (သုံးနေသူတွေ ဆက်လည်) |

- **In use** (timeline row တစ်ခုခုက ကိုးကား): Steps ကို ပိတ် (read-only)၊ **Copy** ခလုတ် ပေါ်။ API: step ပြောင်းရင် 409 `"The steps of a rotation pattern in use cannot change. Copy the pattern instead."`၊ ဖျက်ရင် 409 `"This rotation pattern is in use and cannot be deleted. Deactivate it instead."`။ Code၊ Name၊ Colour၊ Status ပြင်လို့ရ။
- **Copy:** code `<CODE>-2` (ယူပြီးသားဆို `-3`…)၊ name `"<Name> (copy)"`၊ step အတူတူ။ Save မှ ဖန်တီး။
- Toast: `Rotation pattern "<name>" created successfully.` / `updated successfully.` / `activated.` / `deactivated.` / `deleted.`
- API က save မအောင်မြင်ရင် field error ကို field အောက် (step error ကို step list အောက်) ပြပြီး ထိပ်မှာ message ပြ။ Mock က API နဲ့ message တူတူ ပြန်ပါတယ်။

### Shift assignment (`/attendance/shift-assignment`)

ဖောင်မဟုတ်ဘဲ list + assign bar ပါ။ Permission: **`employees:Edit`** (ဝန်ထမ်းရဲ့ shift ကို ပြောင်းတာမို့)။ API: `POST /api/employees/shift-assignments`။

| Control | ဆိုလိုတာ | စည်းမျဉ်း |
|---|---|---|
| Shift cards / No shift yet | ဝန်ထမ်း filter | Card တစ်ခုက ထို shift ရဲ့ ဝန်ထမ်းကို ပြ (`Employee.ShiftId` နဲ့ filter လုပ်တာမို့ rotation ပေါ်ကလူကို representative shift ရဲ့ card မှာ ရေတွက်) |
| Search / Department / Branch | ဝန်ထမ်း filter | |
| Row checkbox | ဝန်ထမ်းရွေး | Page ကျော်ပြီး အများကြီး ရွေးလို့ရ၊ ≤ 200: `"Select at most 200 employees at a time."` (API `"Choose at most 200 employees at a time."`) |
| Assign: Shift / Rotation | ဘာပေးမလဲ | Toggle။ Default Shift |
| Assign shift | ဘယ် shift | Shift ရွေးထားရင်။ Active shift သာ (inactive ကို "(inactive)" နဲ့ ပြ၊ ရွေးမရ)။ API `"Choose an active shift."` |
| Rotation pattern | ဘယ် pattern | Rotation ရွေးထားရင်။ `7A7B · Two-week day/evening (14 days)`။ Active pattern သာ။ ရွေးပြီးရင် step အကျဉ်း (`WH-AM 7d · WH-PM 7d`) ပြ။ API `"Choose an active rotation."` |
| Cycle starts | cycle ရဲ့ day 1 (anchor) | Rotation ရွေးထားရင်။ **ဗလာ = Starts on ရက်** ("Empty: the start date is day 1")။ Starts on ထက် မနောက်ရ: `"The cycle start cannot be after the start date."`၊ 366 ရက်ထက် မစောရ: `"The cycle start can be at most 366 days before the start date."`။ ရွေးထားသူအားလုံး pattern တူတူပေါ်မှာ cycle start တစ်ခုတည်းနဲ့ ရှိနေရင် အဲဒီ cycle start ကို ကြိုဖြည့် (hint `"Keeps the current cycle"`၊ ပြန် assign ရင် Skipped)။ ဥပမာ Starts on `2027-01-04`၊ Cycle starts `2026-12-28` |
| Starts on | စမယ့်ရက် | Default ဒီနေ့။ ဒီနေ့ ~ +365 ရက်: `"The start date cannot be before today."` / `"The start date cannot be more than a year ahead."`။ ဗလာ: `"Enter the date the shift starts."` |
| Assign to N employees | သိမ်း | Shift / pattern ရွေးမှ၊ ရက်မှန်မှ၊ ပြောင်းမယ့်သူ ≥ 1 ရှိမှ ဖွင့်။ Skipped ဖြစ်မယ့်သူ (target အတူတူ) ကို မရေတွက် |
| Change / Assign (row menu) | တစ်ယောက်ချင်း | **Fixed shift ပဲ**၊ **ဒီနေ့ကစ**။ Rotation ပေါ်ကလူကို ဘယ် shift ပေးပေး rotation ဆုံး။ Schedule လုပ်ထားတဲ့ move တွေ ကျန် |
| × (Since ထဲက move ဘေး) | Schedule လုပ်ထားတဲ့ move တစ်ခုကို cancel | Confirm dialog ("Cancel move" / "Keep move")။ အဲဒီ move တစ်ခုပဲ ပျက်၊ ကျန်တာ မပြောင်း။ API: `DELETE /api/employees/{id}/scheduled-shifts/{date}` |

- **API ရဲ့ field error တွေ:** `shiftId`: `"Choose a shift or a rotation."` (shift နဲ့ pattern နှစ်ခုလုံး ဒါမှမဟုတ် နှစ်ခုလုံး မပါ)၊ `rotationAnchorDate`: `"Only a rotation has a cycle start."`။ Starts on နဲ့ Cycle starts ရဲ့ error ကို field အောက်မှာ ပြ၊ ကျန်တာ toast။
- Toast: `"2 employees move to rotation 7A7B · Two-week day/evening from 4 Jan 2027"`၊ `"· 1 skipped, already on it"`။
- Attendance record ဟောင်းတွေကို ပြန်မတွက်ပါ။ Logic အပြည့်: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) "Shift assignment / Work schedules"။
- Excel import (`shift-assignments`) ကတော့ `attendance:Approve` + `employees:Edit` လိုပါတယ်။ Rotation ကို import / export မလုပ်နိုင်သေးပါ (export က representative shift ကို ပြ)။

### Holiday Calendar (`/attendance/holidays`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Date | ရုံးပိတ်ရက် | * | **ရက်တစ်ရက် holiday တစ်ခုပဲ**။ API: `"A holiday already exists on 2026-11-20."`၊ mock: `"There is already a holiday on 2026-11-20."` |
| Holiday name | အမည် | * | ≤ 100။ `Company Foundation Day` |
| Type | Public / Company | * | default Public။ ခွင့်ရက်၊ working days တွက်ရာမှာ မကွာပါ။ **Overtime ရဲ့ ရက်အမျိုးအစား** (Public holiday / Company holiday) ကို ဒီ type က ဆုံးဖြတ်ပြီး overtime policy က နှုန်းခွဲနိုင်ပါတယ်။ API: `"Type must be Public or Company."` |

- Status မရှိ၊ company/branch scope မရှိ၊ **လူတိုင်းကို သက်ရောက်**။
- Holiday ထည့်ရင်: Leave ရက်တွက်ရာမှာ ဖယ်၊ Payroll working days ထဲက နုတ်၊ အဲဒီနေ့ check in ရင် Present (late မရှိ)။ Holiday ပြောင်းလည်း **ရှိပြီးသား leave application ရဲ့ ရက်ကို ပြန်မတွက်ပါ**။

### Check in / check out (`/attendance/check-in`၊ ဖောင်မဟုတ်၊ ခလုတ်)

| Control | Mock | API |
|---|---|---|
| Acting as (demo) | ဝန်ထမ်း ဘယ်သူမဆို ရွေးပြီး punch | Server က **ကိုယ့် record ပဲ** လက်ခံ: `"You can only record your own attendance."` |
| Check in / Check out | **browser နာရီ** + ယနေ့ | **server နာရီ** |

- Holiday ဒါမှမဟုတ် shift ရဲ့ working day မဟုတ်တဲ့နေ့ဆို screen က `"Today is a holiday: <name>. Working today is recorded as Present, with no late minutes."` (ဒါမှမဟုတ် `"Today is not a working day of the <shift>. …"`) ပြပြီး Present၊ late မရှိ။ Rotation ပေါ်က ဝန်ထမ်းဆို ဒီစာကြောင်းက representative shift (`Employee.ShiftId`) ရဲ့ working days ကိုပဲ ကြည့်ပါတယ် (known gap)။ Record ရဲ့ status ကိုတော့ rotation ရဲ့ step က ဆုံးဖြတ်ပါတယ် (Off step = Weekend)။
- API ငြင်းချက်: `"This employee has left and cannot record attendance."`၊ `"No shift exists yet. Create a shift before recording attendance."`၊ `"You are on approved leave on this day."` (half-day leave ဆို ရ)၊ `"Already checked in at 08:05."`
- **Location (API သာ):** ကိုယ့် branch ရဲ့ Location check (section ၂ Branch) Monitor / Enforce ဆိုရင် browser က location ခွင့် မေးပြီး position ပို့ပါတယ် (Off ဆို မမေးပါ)။ Enforce ဆိုရင် web မှာ Check in ခလုတ် မပေါ်ဘဲ `"Check-in at your branch needs the mobile app, because your location is checked."` ပြပါတယ်။ Check out က ရပါတယ်။ Mobile app ကနေ radius အပြင်: `"You are about 420 m from Yangon Head Office. Check-in is allowed within 150 m."`။ Mock က location ကို ဘယ်တော့မှ မဖတ်ပါ။ အပြည့်: [modules/geofence.md](modules/geofence.md)။
- **Location Log** (`/attendance/punch-locations`၊ ဖောင်မဟုတ်): Result / From / To filter။ API က `attendance:Approve` + `employees:Edit` (HR) ပဲ ပြ၊ ရက် ၉၀ ထိ သိမ်း။

### Attendance records နဲ့ Late & early filter (`/attendance/records`၊ `/attendance/exceptions`၊ ဖောင်မဟုတ်)

| Control | ဆိုလိုတာ | စည်းမျဉ်း |
|---|---|---|
| Search | ဝန်ထမ်း နာမည် / code | |
| Period (dropdown) | ရက်အပိုင်းအခြား | Today / Last 7 days / Last 14 days / Last 30 days / This month / Last month / **Custom range**။ Records က **Today** နဲ့ ဖွင့်၊ Late & early က **Last 14 days** နဲ့ ဖွင့်။ This month နဲ့ Last 7–30 days က ဒီနေ့ထက် မကျော် |
| Date (From – To calendar) | Custom range ရဲ့ ရက် | **Custom range** ရွေးမှ dropdown ဘေးမှာ ကပ်ပြီး (border တစ်ခုတည်း) ပေါ်ပြီး calendar ချက်ချင်း ပွင့်။ အရင်ပြထားတဲ့ ရက်နဲ့ စ။ `dd/mm/yyyy` ရိုက်လို့လည်း ရ။ Start ပဲ ရွေးရင် အဲဒီတစ်ရက်၊ ပြောင်းပြန်ဆို အစဉ်ပြန်စီ။ ဖုန်းအကျယ်မှာ dropdown နဲ့ calendar က တစ်ကြောင်းစီ |
| Company / Department | org filter | Company ပြောင်းရင် တခြား company ရဲ့ department ကို ဖြုတ် |
| Source (`"All sources"`) | Check-in ဒါမှမဟုတ် check-out ကို ဒီ source နဲ့ လုပ်ထားတဲ့ record | Fingerprint / Face / Card / Mobile / Web / Manual / Import။ View တိုင်းမှာ ရှိ။ API: `source` query (`GET /api/attendance-records/query` နဲ့ `/summary`)၊ မသိတဲ့ source ဆို ဘာမှ မပြ |
| Status chips (Records) / Delay chips (Late & early) | | Chip count နဲ့ card တွေက status / delay ကို မထည့်ဘဲ ကျန် filter (Period၊ Source အပါ) နဲ့ ရေတွက် |
| Clear | Default ပြန် | Filter တစ်ခုခု default နဲ့ မတူမှ ပေါ်။ Period ကို view ရဲ့ default (Today / Last 14 days) ပြန်ထား |

- Table မှာ In/Out အောက်မှာ source ကို ပြ: တူရင် တစ်ခု (`Fingerprint`)၊ ကွဲရင် `Fingerprint → Mobile`။ Record dialog မှာ **Check-in source** နဲ့ **Check-out source** ကို သီးခြား ပြ (မရှိရင် `—`)။
- Excel export က list ရဲ့ filter အတိုင်း (Period: `Period: Today (16/12/2026)`၊ Source: `Source: Mobile` လို summary ပါ)။

### Overtime (`/attendance/overtime`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employee | ဘယ်သူ | * | API မှာ scope ထဲက ဝန်ထမ်းသာ |
| Date | OT လုပ်ခဲ့တဲ့ရက် | * | not in future: `"The date cannot be in the future."` (field: `"Choose today or an earlier date."`)။ **ဝန်ထမ်းတစ်ယောက် တစ်ရက် entry တစ်ခုပဲ (status မရွေး၊ Rejected ရှိလည်း)**: `"Overtime is already recorded for this employee on that date."` |
| Reason | အကြောင်းရင်း | * | ≤ 120 |
| Overtime start | စချိန် | * | "Usually the shift end time" (ဝန်ထမ်းရွေးရင် ဗလာ start ကို shift end နဲ့ ဖြည့်)။ **ဝန်ထမ်းလုပ်ရမယ့် shift (မနေ့၊ ထိုရက်၊ နောက်ရက်) နဲ့ မထပ်ရ**: `"Overtime cannot overlap the shift (09:00 to 18:00)."`။ အဲဒီရက်က holiday ဒါမှမဟုတ် rest day ဆို မစစ်ပါ |
| Overtime end | ဆုံးချိန် | * | ကာလကို **ထိုရက်ရဲ့ overtime policy** က သတ်မှတ် (Shortest / Longest request)။ Default policy: **၁၅ မိနစ် – ၁၂ နာရီ**: `"Overtime must be between 15 minutes and 12 hours."` (field: `"Duration must be between 15 minutes and 12 hours."`)။ တခြားကန့်သတ်ချက်ဆို ဥပမာ `"Overtime must be between 30 and 240 minutes."` (field: `"Duration must be between 30 and 240 minutes."`)။ **သန်းခေါင်ကျော်လို့ရ** |
| Status / Decided by / Approver remarks | ကြည့်ရုံ | | Create ရင် Pending။ မိနစ်ကို စနစ်က တွက် |

- **Pending ဖြစ်မှ ဖျက်လို့ရ။ ပြင်တာ:** mock မှာ Pending ကို Edit လုပ်လို့ရပေမဲ့ **API မှာ update မရှိပါ** (ဖျက်ပြီး ပြန်တင်ရ)။
- Policy အရ OT မပေးတဲ့ ဝန်ထမ်းဆို form က `"The overtime policy does not pay overtime to this employee. The entry can be filed, but it will not be paid."` ပြပါတယ်။ တင်လို့တော့ ရပါတယ်။ (Basic salary ကန့်သတ်ချက်ကို ဒီမှာ မပြပါ: လစာကို ဖော်ပြရာ ရောက်မှာမို့)
- Approve ရင် attendance record **မပြောင်းပါ**။ Approved OT ပဲ payroll ထဲ ဝင်ပြီး နှုန်းကို ထိုရက်ရဲ့ **overtime policy** (section ၆) က ဆုံးဖြတ်ပါတယ်။ Attendance record ကို တင်တဲ့အချိန်မှာ မစစ်ပါ (policy က punch အချိန်အထိ ကန့်သတ်ထားရင် payroll process လုပ်ချိန်မှ ဖတ်)။
- API: overtime ဆုံးဖြတ်ခြင်း၊ payroll process / return to draft၊ overtime policy ပြောင်းခြင်းတို့ကို တစ်ကြိမ်တစ်ခုသာ လုပ်ပါတယ်။ ၁၅ စက္ကန့်ကျော် စောင့်ရရင် `"Payroll, an overtime decision or an overtime policy is being changed right now. Try again."`

### Attendance adjustment (`/attendance/adjustments`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employee | ဘယ်သူ | * | API မှာ scope ထဲက ဝန်ထမ်းသာ |
| Date | ပြင်ချင်တဲ့ရက် | * | not in future၊ အလုပ်ဝင်/ထွက်ရက်ကြား: `"The employee was not employed on this date."`။ ဘေးက Recorded မှာ မှတ်ထားတဲ့ In/Out နဲ့ status ကို ပြ။ Record မရှိရင် approve လုပ်တဲ့အခါ record အသစ် ဖွင့်မယ်လို့ ပြ။ Record မရှိတဲ့ရက်က approved leave ဆို `"The employee is on approved leave on this date."` |
| Correct check-in / check-out | မှန်ကန်တဲ့ In/Out | * | မှတ်ထားတဲ့ အချိန်နဲ့ စဖြည့်ထား။ Record မရှိရင် ကွက်လပ်ထားပြီး shift အချိန်ကို hint အဖြစ်ပြ ("Use shift times" နှိပ်ရင် ဖြည့်)။ Record ရှိရင် **အနည်းဆုံး time တစ်ခု ပြောင်း (သို့) Half day ရွေး**ရမယ် (UI: `"Nothing changes yet: edit a time or choose Half day."`၊ API: `"Request at least one change: a time or a status."`)။ Record မရှိရင် time နှစ်ခုလုံး လို: `"A day without an attendance record needs both a check-in and a check-out time."`။ **ဒီနေ့** ဆိုရင်တော့ check-in ပဲ လို (check-out က `*` မပြ၊ ကွက်လပ်ထားရင် hint `"Still at work? Leave it empty: your check-out punch completes the day once this request is approved."`)၊ check-in မပါရင် `"Today has no attendance record yet: enter the check-in time."`။ Record ရှိရင် check-out က optional (မရိုက်ရင် record ထဲက အတိုင်း ကျန်)။ Night shift မဟုတ်ရင် Out > In: `"The check-out time must be after the check-in time."` |
| Full day / Half day | တစ်နေ့လုံး / နေ့တစ်ဝက် | | Half day ရွေးရင် status ကို Half Day အဖြစ် တောင်း။ Full day ဆို status မပြောင်း |
| Reason | အကြောင်းရင်း | * | ≤ 250 |

- ဝန်ထမ်း + ရက် တစ်ခုမှာ Pending တစ်ခုပဲ: `"A pending request already exists for this employee and date."`
- Requested on = ယနေ့။ **Approve and apply** နှိပ်မှ time ကို record မှာ အစားထိုးပြီး status/မိနစ် ပြန်တွက်ပါတယ်။
- Edit နဲ့ ဖျက်ပုံက Overtime နဲ့ အတူတူ (mock Pending ပြင်ရ၊ API update မရှိ)။

### Bulk adjustment (`/attendance/adjustments` > Bulk adjustment)

`attendance:Approve` ရှိသူသာ မြင်ပါတယ် (manager က direct reports၊ HR က လူတိုင်း)။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employees | ဝန်ထမ်းများ | * | ၁ ကနေ ၂၀၀ အထိ: `"Choose at least one employee."` / `"Choose at most 200 employees at a time."`။ Scope ထဲ မပါရင် `"N of the selected employees were not found."` |
| Date | ရက် | * | not in future: `"Choose today or an earlier date."` |
| Check-in / Check-out | အချိန် | * | Check-in လို။ Check-out က ဒီနေ့ဆိုရင် ကွက်လပ်ထားလို့ရ (check-in မရှိသေးတဲ့ ဝန်ထမ်းကိုပဲ check-in ဖြည့်၊ check-in ရှိပြီးသားဆို ကျော်)၊ အရင်ရက်ဆို လို: `"The check-out time can be left empty only for today."`။ မတူရ: `"Must be different from the check-in time."` |
| Full day / Half day | | | Half day ဆို status Half Day |
| Reason | အကြောင်းရင်း | * | ≤ 250 |

- ဝန်ထမ်းတစ်ယောက်ချင်းစီအတွက် Pending request သီးသန့် ဖြစ်ပါတယ်။ ပျောက်နေတဲ့ time ကိုပဲ ဖြည့်ပါတယ်။
- ကျော်တဲ့ အကြောင်းရင်း (ရလဒ်မှာ ပြ): `"Not employed on this date."`၊ `"On approved leave on this date."`၊ `"A pending request already exists for this date."`၊ `"Already has a check-in and a check-out on this date."`၊ `"Already has a check-in on this date."` (check-out မပါတဲ့ ဒီနေ့ bulk)၊ `"Check-out must be after check-in for this employee's shift."`

### Approve / Reject (Overtime နဲ့ Adjustment)

| Dialog | Field | * | စည်းမျဉ်း |
|---|---|---|---|
| Approve overtime? / Approve adjustment? | (confirm သာ) | | Remarks က `"Approved."` ဖြစ် |
| Reject … ? | Reason for rejection | * | API ≤ 250။ မပါရင် `"Give a reason for rejecting the request."` |

- **ကိုယ့် request ကို ကိုယ်မဆုံးဖြတ်ရ:** UI က ခလုတ်ဖျောက်ပြီး API က `"You cannot decide your own request."` နဲ့ ငြင်း။ Mock က မစစ်ပါ။
- ဆုံးဖြတ်ပြီးသားကို ထပ်ဆုံးဖြတ်ရင် `"This request was already approved."`

### Holiday (`/attendance/holidays`၊ `attendance:Edit`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Holiday name | အားလပ်ရက်အမည် | * | ≤ 100၊ space သက်သက် မရ |
| Type | Public holiday / Company holiday | * | Public = ကုမ္ပဏီအားလုံး (`companyId` = null အမြဲ) |
| Company | ဘယ်ကုမ္ပဏီအတွက် | * (Company ဆိုမှ) | Type = Company ရွေးမှ ပေါ်တယ်။ **All companies** (default၊ `companyId` = null) ဒါမှမဟုတ် Active ကုမ္ပဏီတစ်ခု (ပြင်တဲ့အခါ သိမ်းထားတဲ့ Inactive ကုမ္ပဏီကိုလည်း ပြတယ်)။ မရှိတဲ့ ကုမ္ပဏီ၊ Public + ကုမ္ပဏီ ဆို server က `companyId` error ပြန်တယ် |
| Date / Start date | ရက် | * | **တစ်ရက်မှာ ကုမ္ပဏီတစ်ခုလျှင် holiday တစ်ခု**: All companies (Public အပါ) holiday ရှိတဲ့ရက်မှာ တခြား holiday မထည့်ရ၊ ကုမ္ပဏီတူ holiday နှစ်ခုလည်း မရ၊ ကုမ္ပဏီကွဲရင် ရ |
| Lasts more than one day / End date | ရက်ဆက် / ဆုံးရက် | – / * | End ≥ Start၊ အများဆုံး ၃၁ ရက်။ Record က ရက်တစ်ရက် တစ်ခုစီ |

Holiday က ဝန်ထမ်းတစ်ယောက်ကို သက်ရောက်တာ: `companyId` = null ဒါမှမဟုတ် ဝန်ထမ်းရဲ့ ကုမ္ပဏီ ဖြစ်မှ။ Work Schedules၊ Check in၊ Leave ရက်တွက်၊ Payroll working days အားလုံး ဒီစည်းမျဉ်းကို သုံးတယ်။ Calendar မှာ တစ်ရက်တည်း holiday အများ (ကုမ္ပဏီကွဲ) ရှိရင် အရေအတွက် badge ပြပြီး နှိပ်ရင် အားလုံးကို ကုမ္ပဏီနဲ့တကွ ပြတယ်။

---

## ၅။ Leave

Permission: application တင်/ပြင်/submit/cancel `leave:Create`၊ approve/reject `leave:Approve`၊ ဖျက် `leave:Delete`။ API မှာ Own / Team / All scope ချလို့ **တခြားသူ့ကိုယ်စား** တင်ဖို့ Team ဒါမှမဟုတ် All tier လို။

### Leave type (`/leave/types`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Code 🔒 | ကုဒ် | * | UI ≤ 6 (API ≤ 20)။ `AL` |
| Leave type name | အမည် | * | ≤ 60 |
| Description | ဖော်ပြချက် | | UI ≤ 250 (API ≤ 300) |
| Default days per year | တစ်နှစ်ရက် (policy မရှိရင် ဒါသုံး) | * | 0–365၊ ဒဿမ ≤ 1 |
| Maximum consecutive days | တစ်ကြိမ်ယူလို့ရတဲ့ အများဆုံး | * | 1–365 |
| Eligibility | Women only / Men only | | အလွတ် = everyone |
| Calendar colour | calendar အရောင် | | `#rrggbb` |
| Paid leave | လစာရလား | | **ပိတ်ထားရင် Payroll မှာ UL အဖြစ် နှုတ်** |
| Sandwich rule | အားလပ်ရက်ရဲ့ နှစ်ဖက်လုံး ခွင့်ယူရင် လစာမဲ့ ဖြစ်မလား | | Default ပိတ်။ **Paid leave ဖွင့်ထားမှ** အကျုံးဝင်။ ဘယ်ရက်တွေဆိုတာ `/leave/sandwich` က ဆုံးဖြတ် |
| Employees can apply (+ Hours) | ဝန်ထမ်းက ဘယ်အချိန်အထိ တင်လို့ရလဲ (`applyCutoffMinutes`) | | Default အကန့်အသတ်မရှိ။ Shift စချိန်၊ ဒါမှမဟုတ် အဲဒီမတိုင်ခင်/ပြီး နာရီ (အများဆုံး ၁၆၈)။ ကျော်ရင် Submit မှာ `"… must be requested before 09:00 on 02/01/2027."`။ Afternoon half day က ဒုတိယပိုင်း စချိန်ကနေ တွက်။ HR က တခြားသူအတွက် နောက်ကျလည်း တင်ပေးနိုင် |
| Supporting document required | စာရွက်လိုလား | | Submit မလုပ်ခင် လို |
| Unused days carry forward | နောက်နှစ်ရွှေ့မလား | | မသုံးရသေးတဲ့ရက်ကို အောက်က အများဆုံးရက်အထိ နောက်နှစ် balance ထဲ ပေါင်း |
| Maximum carry-forward days | ရွှေ့လို့ရတဲ့ အများဆုံး | * | 0–365၊ **တစ်နှစ်ရက်ထက် မကျော်ရ**: `"Carry-forward days cannot exceed the yearly entitlement."` |
| Status | | * | Inactive type ကို application မှာ ရွေးမရ |

"Half day allowed" flag မရှိပါ။ Type တိုင်း half day ယူလို့ရပါတယ်။

### Sandwich leave (`/leave/sandwich`၊ ပြင်ဖို့ `leave:Edit`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Applies to / Select company | ဘယ်ကုမ္ပဏီအတွက် | * | **All companies** ဒါမှမဟုတ် ကုမ္ပဏီတစ်ခု။ ကုမ္ပဏီတစ်ခုမှာ rule တစ်ခုပဲ၊ ကိုယ်ပိုင် rule က (ပိတ်ထားရင်တောင်) အနိုင် |
| From date | ဘယ်ရက်ကစ | * | ဒီရက်မတိုင်ခင် စတဲ့ holiday / weekend ကို မရေတွက် |
| Long leave stays paid from | ဘယ်နှရက်ကစ ခွင့်ရှည်အဖြစ် လစာရမလဲ | | 3–60 အလုပ်ရက်၊ default 5။ အလွတ် = ကင်းလွတ်ခွင့် မရှိ |
| Holidays (and a weekend that touches one) | Holiday ပါတဲ့ အားလပ်ရက်တွဲ | | switch၊ default ပိတ် |
| Weekends without a holiday | Holiday မပါတဲ့ weekend | | switch၊ default ပိတ် |

**Remove own rule** နှိပ်ရင် ကုမ္ပဏီက All companies rule ကို ပြန်လိုက်တယ်။ All companies rule ကိုတော့ ဖျက်မရ၊ ပိတ်လို့ပဲ ရတယ်။ Rule ပြောင်းလည်း ခွင့်ပြုပြီးသား ခွင့်တွေ မပြောင်းပါ။ အသေးစိတ်: [modules/sandwich-leave.md](modules/sandwich-leave.md)။

### Leave policy (`/leave/policies`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Policy name | အမည် (ရိုက်စရာမလို) | | Leave type + grade + employment type ကနေ အလိုလို ထုတ်ပေး ("Annual leave — managers")၊ edit မှာ group မပြောင်းရင် နာမည်ဟောင်း ဆက်သုံး (API ≤ 100) |
| Leave type | ဘယ်ခွင့်အတွက် (အရောင်ပါ chip) | * | Active type သာ (ပြင်တဲ့အခါ သိမ်းထားတဲ့ Inactive type ကိုလည်း ပြ)။ မရွေးရင် `"Choose a leave type."` |
| Days per year | တစ်နှစ်ရက် | * | 0–365 |
| Job grade | ဘယ်အဆင့်အတွက် | | အလွတ် = All grades |
| Employment type | ဘယ်အမျိုးအစားအတွက် | | အလွတ် = All types |
| Accrual | Upfront (တစ်ခါတည်းပေး) / Monthly (လစဉ်စုလာ) ကတ် ၂ ခု | * | Monthly = ရက် × လ ÷ 12 (ယနေ့ရဲ့ လ အရ၊ half-day အဆင့်) |
| Min. service (months) | အနည်းဆုံး အလုပ်လုပ်ထားရမယ့်လ | * | 0–120။ မပြည့်ရင် policy ကျော်၊ ကိုက်တဲ့ policy အကုန်ကျော်ရင် **0 ရက်** |
| Active | switch | | Inactive policy ကို entitlement တွက်ရာမှာ ကျော် |

- **Group တစ်ခုမှာ policy တစ်ခုပဲ:** Leave type + grade + employment type တူတဲ့ policy ရှိပြီးသားဆို UI က save မပေးဘဲ ဘယ် policy နဲ့ ထပ်နေလဲ ပြ (`"A policy for exactly this group already exists: …"`)။ API: `"An active policy already exists for this leave type, grade and employment type."`

Policy ရွေးပုံ: grade ကိုက် ၂ မှတ်၊ employment type ကိုက် ၁ မှတ်၊ အမှတ်များတာ အနိုင်။ အသေးစိတ်: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 5။

### Leave application (`/leave/applications`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employee | ဘယ်သူ | * | API မှာ scope ထဲက ဝန်ထမ်းသာ |
| Leave type | ဘယ်ခွင့် | * | Active type ပြီး gender ကိုက်တာသာ ("Only types available to the employee")။ Server: `"Maternity Leave is not available to this employee."` |
| Half day | တစ်ဝက်နေ့ | | "Single date only"။ Start = End ဖြစ်ရ: `"A half day must start and end on the same date."` |
| Start date / End date | စ/ဆုံးရက် | * / * | End ≥ Start (`"End date must be on or after the start date."`)၊ **Joining date မတိုင်ခင် မရ** (`"Leave cannot start before the joining date."`)၊ ≤ 366 ရက် (API)။ အတိတ်ရက် ရ |
| Number of days | ရက်ပေါင်း | auto | **Working days**: weekend (company-wide setting၊ default စနေ/တနင်္ဂနွေ၊ shift မဟုတ်) နဲ့ holiday ဖယ်။ Half day = 0.5။ 0 ဆို `"The selected dates contain no working days."`။ Type ရဲ့ max consecutive ကျော်ရင် `"Annual Leave is limited to N consecutive days."` |
| Reason | အကြောင်းရင်း | * | UI ≤ 250 (API ≤ 500) |
| Supporting document | စာရွက် | | File field (PDF/Word/PNG/JPG ≤ 5 MB)၊ **ဖိုင်နာမည်ပဲ သိမ်း**။ "Supporting document required" type ဆို Submit မှာ လို: `"<Type> needs a supporting document before it can be submitted."` |
| Application no. / Status / Applied on / Decided by / Decided on / Approver remarks | ကြည့်ရုံ | | Number `LV-<applied year>-<nnnn>` (ခွင့်ရက်ရဲ့ နှစ် မဟုတ်) |

- **ဥပမာ:** EMP006 Hnin Ei Phyu၊ Annual Leave၊ 2027-03-01 (တနင်္လာ) – 2027-03-05 (သောကြာ) = **5 ရက်**။ 03-03 က holiday ဆို 4 ရက်။
- **ရက်ကို save လုပ်ချိန်မှာ တွက်ပြီး သိမ်းပါတယ်။** Submit/Approve လုပ်ချိန်၊ holiday ပြောင်းချိန် ပြန်မတွက်ပါ။ UI ပြတဲ့ ရက်က preview သာ (mock/UI က weekend ကို `APP_CONFIG.weekendDays`၊ API က `Business:WeekendDays` setting က ယူ)။
- **ရက်ထပ်:** Submitted/Approved ခွင့်နဲ့ ထပ်ရင် `"These dates overlap LV-2027-0012 (2027-03-01 – 2027-03-05)."` (Draft တွေကို မစစ်)။ Save ရော Submit ရော စစ်။
- **Balance:** Submit မှာပဲ စစ်၊ **Start date ရဲ့ နှစ်** balance ကနေ: `"Insufficient Annual Leave balance: 5 day(s) requested, 3 available."`

**လုပ်ဆောင်ချက်များ**

| Action | ဘယ်အချိန် | Field | စည်းမျဉ်း |
|---|---|---|---|
| Edit / Delete | Draft သာ | | `"Only draft applications can be changed. Cancel a submitted one instead."` |
| Submit for approval | Draft | (confirm) | ပြီးရင် ပြင်မရ |
| Approve | Submitted | Remarks (optional) | ≤ 250။ အလွတ်ဆို `"Approved."` |
| Reject | Submitted | Reason for rejection (*) | ≤ 250 |
| Cancel leave | Submitted၊ ဒါမှမဟုတ် Approved ပြီး မစသေး | Reason (optional) | စပြီးသားဆို `"Leave that has already started cannot be cancelled."` |

- **ကိုယ့်ခွင့်ကိုယ် Approve/Reject မရ:** `"You cannot decide your own leave request."` (mock ရော API ရော database ရော စစ်)။
- **List ရဲ့ Leave dates filter** (ဖောင်မဟုတ်): All dates / Today / This week / This month / Next month / Last month / **Custom range** (dropdown ဘေးမှာ From – To calendar ကပ်ပေါ်ပြီး ချက်ချင်း ပွင့်၊ အရင်ပြထားတဲ့ ရက်နဲ့ စ၊ All dates ကနေဆို ဒီနေ့နဲ့ စ)။ ခွင့်ရက်က range နဲ့ ထပ်ရင် ပြ။ `leave:Approve` ရှိသူ **Today** နဲ့ ဖွင့်၊ ကျန်သူနဲ့ `?q=` link က **All dates** နဲ့ ဖွင့်။ All dates မှာ ရက်မပါတဲ့ draft ပါ ပါ။ Save လိုက်တဲ့ application က range အပြင်ဆို All dates ကို ပြောင်း။ Excel export က တူတဲ့ range (`dateFrom` / `dateTo`) ကို သုံး။
- Approve လုပ်တာက attendance record မရေးပါ။ Approver သတ်မှတ်ထားတာ မရှိ၊ scope ထဲမှာ ပါပြီး `leave:Approve` ရှိသူ ဆုံးဖြတ်လို့ရ။

---

## ၆။ Payroll

Payroll တွက်ချက်မှုတွေဟာ **demonstration** သာ ဖြစ်ပြီး တရားဝင် အခွန်/လူမှုဖူလုံရေး တွက်ချက်မှု မဟုတ်ပါ။
Permission: create `payroll:Create`၊ edit/delete `payroll:Edit`၊ approve `payroll:Approve`။ API မှာ `payroll:Approve` ရှိမှ တခြားသူ့ salary/payslip မြင်။

### Salary component (`/payroll/salary-components`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Code 🔒 | ကုဒ် | * | UI ≤ 14 (API ≤ 20)၊ unique။ `HOUSING` |
| Component name | အမည် | * | ≤ 60 |
| Type | Earning (allowance) / Deduction | * | |
| Calculation | Fixed amount / % of basic salary / % of gross salary | * | % of gross က Deduction အတွက်သာ အဓိပ္ပာယ်ရှိ။ Earning မှာ ရွေးရင် basic ပေါ်မှာ တွက် |
| Amount or percentage | တန်ဖိုး | * | 0 ထက်ကြီး (`"Must be greater than 0."`)၊ % ဆို ≤ 100 (`"Enter a percentage up to 100."`)၊ ဒဿမ ≤ 2 |
| Description / Status | | – / * | ≤ 250။ Inactive component ကို payslip မှာ ကျော် |

Salary structure ဒါမှမဟုတ် overtime policy က သုံးနေတဲ့ component ကို ဖျက်မရပါ (company နဲ့ job grade လည်း overtime policy က သုံးနေရင် ဖျက်မရ)။

**Screen (ဖောင်မဟုတ်):**
- **"Try it on a salary":** Basic 500,000 / 1,000,000 / 3,000,000 / 8,000,000 ထဲက တစ်ခုရွေးရင် Gross၊ Deductions၊ Net နဲ့ row တိုင်းရဲ့ "On … basic" ပမာဏ ပြောင်းပါတယ်။ Active component တွေကိုပဲ ရေတွက်ပါတယ်။ Salary structure တစ်ခုမှာမှ မပါတဲ့ component ကို မရေတွက်ပါ (`"Components in no salary structure are paid only as pay items and are not counted."`)။ အဲဒီ row ရဲ့ ပမာဏ နေရာမှာ **"Pay items only"** ပြပါတယ်။
- Tab **All / Earnings / Deductions** (count ပါ)၊ search `"Search code or name"`။ **Used in** column က `"2 structures"` ဒါမှမဟုတ် `"Not used"` ပြပါတယ် (structure တွေကို ဖတ်မရရင် column မပြဘဲ component အားလုံးကို ရေတွက်ပါတယ်)။
- Row ကို နှိပ်ရင် details dialog ပွင့်ပါတယ်: Calculation နဲ့ basic ၃ မျိုး (500,000 / 1,000,000 / 3,000,000) ပေါ်က ဥပမာ၊ **Used in salary structures** (structure အမည်များ၊ မရှိရင် `"Not used by any salary structure yet."`)။
  - Structure မှာ မပါရင် ဥပမာအစား `"In no salary structure: paid only as pay items, with the amount of each item. The value above is not paid by itself."`
  - Inactive ဖြစ်ပြီး structure မှာ ပါနေသေးရင် warning `"Inactive, but still in 2 salary structures. Payroll runs skip it until it is turned on again."`
  - Button: Delete (ဖျက်ခွင့်ရှိရင်)၊ Close၊ **Edit component** (`payroll:Edit`)။

### Salary structure (`/payroll/salary-structures`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Code 🔒 | ကုဒ် | * | UI ≤ 10 (API ≤ 20)။ `STAFF` |
| Structure name | အမည် | * | ≤ 60 |
| Components | ပါဝင်မယ့် component များ | * | Inactive component ကို မှိန်ပြီး ရွေးမရအောင် ပြ (`"inactive, turn it on in Salary components"`)၊ ရွေးပြီးသား inactive ဆို `"inactive, skipped in payroll"`။ ၁–၅၀ ခု၊ တစ်ခုကို တစ်ကြိမ် (`"Choose each component once."`)၊ **Earning အနည်းဆုံး ၁ ခု**: `"A structure needs at least one earning (an allowance)."` |
| Description / Status | | – / * | ≤ 250 |

**Pay item component သတိပေးချက်:** Pay item တွေမှာ သုံးထားတဲ့ component ဆိုရင် code ဘေးမှာ `"used in 3 pay items"` ပြပါတယ်။ အဲဒါကို ရွေးလိုက်ရင် `"A pay item component: in a structure its own value (…) is paid every month to everyone on it, on top of the pay items."` ပေါ်ပါတယ်။ Structure မှာ အရင်က မပါတဲ့ pay item component ကို ထည့်ပြီး Save နှိပ်ရင် **"Add pay item components?"** confirm ပေါ်ပါတယ် (**Add anyway** / **Go back**)။ ဒါက UI သတိပေးချက်သာ ဖြစ်ပြီး server က ငြင်းတာ မဟုတ်ပါ။

### Employee salary (`/payroll/employee-salaries`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Employee 🔒 | ဘယ်သူ | * | **ကိုယ့် salary ကို ကိုယ်မထည့်/မပြင်ရ** (API): `"You cannot change your own salary."` |
| Salary structure | ဘယ် structure | * | Active သာ: `"Choose an active salary structure."` |
| Monthly basic salary (sample) | လစာအခြေခံ | * | 1–1,000,000,000၊ ဒဿမ ≤ 2။ **Job grade band အတွင်း**: `"Basic salary must be within the G2 band (600,000 – 1,000,000)."` |
| Effective from | စတင်သက်ရောက်ရက် | * | Joining မတိုင်ခင် မရ (`"The salary cannot start before the joining date."`)။ ဝန်ထမ်း + ရက်တူ မရ (`"This employee already has a salary starting on that date."`) |
| Remarks | မှတ်ချက် | | ≤ 120 |

လစာတိုးရင် Effective from အသစ်နဲ့ **row အသစ်** ထည့်ပါတယ်။ နောက်ဆုံး row ကို ဖျက်မရ: `"An employee needs at least one salary assignment. Add a new one instead."`။ လကြားမှာ ပြောင်းရင် ခွဲမတွက်ပါ။

### Overtime policy (`/payroll/overtime-policies`)

OT ပေးပုံကို program မပြင်ဘဲ သတ်မှတ်တဲ့ screen ပါ။ **နမူနာ စည်းမျဉ်းသာ၊ ဥပဒေအရ တွက်ချက်မှု မဟုတ်ပါ။** စည်းမျဉ်းအပြည့်: [modules/overtime-policy.md](modules/overtime-policy.md)။
Permission: ကြည့် `payroll:View`၊ Add policy `payroll:Create`၊ Edit / Delete / Revise / End `payroll:Edit` (payroll မှာ Delete permission သီးသန့် မရှိ)။

**List:** tab All / Current / Upcoming / Ended (အရေအတွက်ပါ)၊ policy နဲ့ group ရှာဖွေ၊ column Policy (group chip) / Rates / In force / Status / In use၊ Print။ Row နှိပ်ရင် details dialog (စည်းမျဉ်းအားလုံး စာသားနဲ့ + ခလုတ်များ)။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| **Who** | | | |
| Policy name | အမည် | * | ≤ 100။ Add မှာ group ကနေ အလိုလို အကြံပြု (`Overtime – APEX Technologies`)။ ဗလာ: `"Enter a name."` |
| Company / Job grade / Employment type | ဘယ်သူ့အတွက် | | အလွတ် = All companies / All grades / All types (သုံးခုလုံး အလွတ် = Everyone)။ Revise မှာနဲ့ Everyone policy ပြင်ရာမှာ group ကို မပြင်ရ ("For: …" ပဲ ပြ) |
| First day | စတင်ရက် | * | `"Enter the first day."`။ ဒီ group မှာ ရက်ထပ်တဲ့ version ရှိရင် ငြင်း။ Mock: `'"Default" already applies to this group from 2000-01-01. Revise that policy or choose other dates.'`၊ API: `"Another version of this group is in force in that period. Revise it instead."` |
| Last day | ဆုံးရက် | | "Empty = no end date"။ First day ထက် မစောရ (`"Must be on or after the first day."`)။ Everyone policy မှာ မရှိ |
| Overtime is paid | OT ပေးမလား (switch) | | ပိတ်ရင် OT တင်/approve လို့ရပေမဲ့ မပေး (payslip note `Not eligible for overtime pay.`) |
| Only up to this basic salary | ဒီ basic အထိသာ ပေး | | "Empty = no limit"။ 0 ထက်ကြီး၊ ≤ 1,000,000,000၊ ဒဿမ ≤ 2။ ကျော်သူ 0 (`Basic salary is above the policy limit.`)၊ ကန့်သတ်ချက် အတိအကျဆို ပေး |
| **Hourly rate** (နှုန်းတစ်ခုခု Times the hourly rate ဖြစ်မှ ပေါ်) | | | |
| Pay it is worked out from | Basic salary / Basic salary plus earnings | * | |
| Earnings that count | base ထဲ ပါမယ့် earning | * (plus earnings ဆိုမှ) | Earning သာ၊ ၁–၅၀ ခု: `"Choose at least one earning."` |
| Divided by | Working days of the month / A fixed number of days / A fixed number of hours a month / A year of fixed weekly hours (× 12 ÷ 52) | * | |
| Days / Hours a month / Hours a week | divisor တန်ဖိုး | * (working days မဟုတ်မှ) | 1–31 / 1–744 / 1–168၊ ဒဿမ ≤ 4: `"Enter a number from 1 to 31."` |
| Hours of a day | The same for everyone / From the employee's shift | * (ရက်နဲ့ စားမှ) | Shift = end − start − break |
| Hours a day / Hours without a shift | တစ်နေ့ နာရီ | * | 0 ထက်ကြီး ≤ 24၊ ဒဿမ ≤ 2။ default 8: `"Enter hours above 0, up to 24."` |
| **Rates by kind of day** | | | |
| Same rate every day | ရက်တိုင်း တူ (switch) | | ပိတ်ရင် Normal day / Rest day / Public holiday / Company holiday တစ်ခုစီ (ပထမအကြိမ် Normal day ကို ကူးပေး) |
| Up to | range ဆုံးမိနစ် (နောက်ဆုံး range မှာ မရှိ) | * | စမိနစ်ထက် ကြီး၊ ≤ 1440: `"Each range must end after it starts."`။ Range တွေ မထပ်မပြတ်၊ နောက်ဆုံးက အဆုံးမရှိ |
| Paid as | Times the hourly rate / Amount per hour / Amount per day | * | Policy အသစ်မှာ default = Amount per hour (Rate ဗလာ၊ ကိုယ်တိုင်ထည့်ရ)။ Amount per hour ကို မိနစ်အလိုက် ခွဲပေး။ Amount per day က entry တစ်ခု၊ ရက်အမျိုးအစား၊ range တစ်ခုလျှင် တစ်ကြိမ် |
| Rate | တန်ဖိုး | * | ≥ 0 (0 = not paid)၊ ဒဿမ ≤ 4။ ဆ ≤ 100 (`"A multiple is at most 100."`)၊ ငွေ ≤ 1,000,000,000 (`"An amount is at most 1,000,000,000."`)၊ ဗလာ: `"Enter a rate of 0 or more."` |
| Add a range / ဖျက် (အမှိုက်ပုံး) | range ထည့်/ဖျက် | | Policy တစ်ခုလုံးမှာ rate ၁၀၀ အထိ |
| Overtime over midnight: pay each day by its own kind | သန်းခေါင်ကျော်ရင် နောက်ရက်ရဲ့ အမျိုးအစားနဲ့ ခွဲပေး | | ပိတ်ထားရင် စတဲ့ရက်ရဲ့ အမျိုးအစား |
| **Minutes and caps** | | | |
| Shortest request / Longest request | တောင်းခံချိန် အတို/အရှည် | * | 15–720 မိနစ်: `"Enter whole minutes from 15 to 720."`။ Shortest ≤ Longest: `"Must be at least the minimum."`။ Shortest ထက် တိုတဲ့ ပေးမယ့်အချိန် (punch ကြောင့် လျော့သွားရင်ပါ) = 0 |
| Threshold | ဒီမိနစ် မကျော်ရင် မပေး | * | 0–720၊ 0 = none။ T မိနစ် အတိအကျဆိုလည်း 0 |
| Over the threshold | All of it is paid / Only the time above it is paid | * (threshold ရှိမှ) | |
| Rounding | No rounding / Down / To the nearest / Up | * | Nearest မှာ တစ်ဝက်ကို အပေါ်တက် |
| Round to | မိနစ် | * (rounding ရှိမှ) | 1–60။ "60 = whole hours only" |
| Paid at most per entry / a week / a month | Cap (entry / တနင်္လာ–တနင်္ဂနွေ / ပြက္ခဒိန်လ) | | အလွတ် = no cap၊ 0 ထက်ကြီး: `"Enter whole minutes above 0, or leave it empty."` |
| **Night** | | | |
| Extra pay for overtime at night | ညဘက်ထပ်ဆောင်း (switch) | | |
| Night starts / Night ends | အချိန်အပိုင်းအခြား | * | default 22:00–06:00၊ သန်းခေါင်ကျော်ရ၊ တူမရ (`"Must differ from the start."`) |
| Extra pay / Extra rate | Times the hourly rate / Amount per hour + တန်ဖိုး | * | 0 ထက်ကြီး: `"Enter a rate above 0 (at most 4 decimals)."`။ **မူလနှုန်းအပေါ် ထပ်ပေါင်း** |
| **Late approvals and punches** | | | |
| Approved after its month was processed | Not paid, with a warning / Paid in the next payroll | * | Next payroll ဆို entry လရဲ့ နှုန်း၊ အလုပ်ရက်၊ basic နဲ့ တွက် |
| Time that counts | The approved time / Approved, at most the punched time | * | Punch က ထိုရက် ဒါမှမဟုတ် မနေ့ (night shift)။ Check-in/out မစုံရင် မရေတွက် |
| Show overtime on punches after | attendance record မှာ OT ပြမယ့် မိနစ် | * | 0–720၊ default 30။ **ပြရုံ၊ မပေး** |

- **What it pays** (ဘေးက ဥပမာ): basic၊ အလုပ်ရက်၊ ရက်အမျိုးအစား၊ အချိန် ထည့်ပြီး payslip line တွေ ချက်ချင်းပြ။ **ဘာမှ မသိမ်းပါ။** စည်းမျဉ်း မပြည့်စုံသေးရင် `"Complete the rates to see what they pay."`
- Message တွေက **Create policy / Save changes / Create new version နှိပ်မှ** ပေါ်ပါတယ်: `"The policy was not saved. Please check the marked fields."`။ API ရဲ့ စာသားက ဒီထက် အနည်းငယ် ကွဲနိုင်ပါတယ်။
- အောင်မြင်ရင်: `Overtime policy "…" created successfully.` / `updated successfully.` / `revised successfully.` / `ends on 2026-12-31.` / `deleted.`

| Action | ဘယ်အချိန် | စည်းမျဉ်း |
|---|---|---|
| Edit | Payslip မသုံးရသေး | API: `"This policy is used by a payslip. Revise it from a later date instead."`၊ mock: `"A payslip was worked out with this policy. Revise it from a later date instead."` |
| Delete | Payslip မသုံးရသေး | ရှေ့ version က ဆုံးရက်ကို ဆက်ယူ။ Everyone policy ရဲ့ ပထမ version ကို ဖျက်မရ (API: `"The only version of the policy for everyone cannot be deleted."` / `"The first version of the policy for everyone cannot be deleted: the dates it covers would have no policy."`) |
| Revise | အမြဲ (နေ့ရက် ကျန်သေးမှ) | Version အသစ်။ First day က မူလ First day ထက်၊ payslip ပေါ်က နောက်ဆုံး OT ရက်ထက် နောက်ကျရ။ အဟောင်းက တစ်ရက်အလို ဆုံး |
| End | Everyone မဟုတ်၊ မဆုံးသေး | Last day က payslip ပေါ်က နောက်ဆုံး OT ရက်ထက် မစော၊ လက်ရှိ ဆုံးရက်ထက် မနောက်ကျ။ Everyone: `"The policy for everyone cannot end. Revise it from a later date instead."` (API) |

**Payslip ပေါ်မှာ:** line အမည် `Overtime pay` (ရက်တိုင်း နှုန်းတူရင်) ဒါမှမဟုတ် `Overtime – Normal day` / `– Rest day` / `– Public holiday` / `– Company holiday`၊ `Overtime night premium`။ **Overtime details** (Payslips နဲ့ My Payslips၊ print မပါ): Date / Kind / Policy / Approved / Paid / Rate / Amount နဲ့ လျော့ပေးရတဲ့ အကြောင်းရင်း။

### Salary proration (`/payroll/salary-proration`)

လကြား ဝင်/ထွက်တဲ့ ဝန်ထမ်းရဲ့ basic နဲ့ Fixed component ကို ဘယ်လို အချိုးချမလဲ။ **နမူနာ စည်းမျဉ်းသာ။** Permission: ကြည့် `payroll:View`၊ Save rule / Remove own rule `payroll:Edit` (မရှိရင် ဖောင် ပိတ်)။ API: `/api/proration-policies`။ ဖောင်အပေါ်က ဇယားမှာ rule တွေ (Active / Inactive၊ From လ၊ အကျဉ်း: `Part months by calendar days` / `Part months on a 30-day month` / `Part months: days employed ÷ 30`) ပြ။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Applies to | All companies ဒါမှမဟုတ် company တစ်ခု | | Company ရဲ့ ကိုယ်ပိုင် rule ဆို `(own rule)`။ မ save ရသေးတဲ့ ပြင်ဆင်မှု ရှိရင် ပြောင်းမရ (`"Save or reset to change this"`)။ ကိုယ်ပိုင် rule မရှိတဲ့ company က All companies rule ကနေ စပြီး Inactive နဲ့ ဖွင့် |
| From month | စသက်ရောက်တဲ့ လ | * | `"Choose a month."`။ Hint `"Earlier months use calendar days"` |
| Prorate a part month by | method | * | **Calendar days of the month** (`CalendarDays`) / **Fixed month of days** (`FixedDays`) / **Days employed ÷ fixed days** (`DaysEmployed`)။ `"Choose how a part month is prorated."` |
| Days in the fixed month | fixed days | * (FixedDays / DaysEmployed) | ကိန်းပြည့် 28–31 (hint `"28 to 31, for example 30"`): `"Enter the days from 28 to 31."`။ Calendar days ဆို မပြ၊ မသိမ်း |
| Active (switch) | | | `"Active: payroll prorates by this rule"` / `"Inactive: payroll uses calendar days"` |

- **How it is worked out:** method အလိုက် ပုံသေနည်း။ DaysEmployed: `"Basic paid = basic salary × days employed ÷ 30 (at most the full salary)"`၊ လရဲ့ ၁ ရက်ကနေ ၃၀ ရက်အထိပဲ ရေ (၃၁ ရက်နေ့ မရေ)၊ လပြည့်ဆို အပြည့်။
- **Try it:** Basic salary၊ Days in the month (28–31)၊ Days employed ထည့်ရင် ရလဒ် ပြ၊ ဘာမှ မသိမ်း။ ဥပမာ 330,000၊ 31 ရက်၊ 5 ရက်: FixedDays 30 → `330,000 × (30 − 26) ÷ 30 = … 44,000 basic`၊ DaysEmployed 30 ဆို **Part month** (DaysEmployed မှာပဲ ပေါ်) ကိုပါ ရွေးရ: **Joined in the month** (default၊ 27 ရက်မှ 31 ရက်) → `330,000 × 4 ÷ 30 = … 44,000 basic` (31 ရက်နေ့က fixed 30 ရက်ကို ကျော်လို့ payroll လိုပဲ မရေ)၊ **Left in the month** (1 ရက်မှ 5 ရက်) → `330,000 × 5 ÷ 30 = … 55,000 basic`။ မပြည့်စုံရင် `"Complete the rule first."`
- Save: `"Proration rule saved."`။ Company rule ဖျက်: `"Remove this company’s rule?"` → `"Rule removed."`။ All companies rule ကို API က ဖျက်ခွင့်မပေး: `"The rule for every company cannot be deleted. Turn it off instead."`။ Scope တစ်ခု rule တစ်ခု: `"A proration rule already exists for this scope."`
- တွက်ပုံ အပြည့်: [modules/payroll.md](modules/payroll.md) "Salary proration"။

### Payroll period (`/payroll/processing`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Year | နှစ် | * | UI က ယခုနှစ် ဒါမှမဟုတ် ယခင်နှစ်ပဲ ပြ (API က 1900–9999 ဘာမဆို) |
| Month | လ | * | **လတစ်လ period တစ်ခုပဲ**: `"A payroll period for November 2026 already exists."`။ **အနာဂတ်လ မရ**: `"A payroll period cannot be in the future."` (field: `"Choose the current or an earlier month."`)။ Dialog မှာ လ ၁၂ ကွက် ပြပြီး period ရှိပြီးသားလ နဲ့ အနာဂတ်လကို နှိပ်လို့မရအောင် ပိတ်ထားပါတယ်။ ဖွင့်လို့ရတဲ့ နောက်ဆုံးလကို ကြိုရွေးထားပါတယ် |
| Pay date | လစာပေးမယ့်ရက် | | မဖြည့်ရင် လကုန်ရက်။ Period စတဲ့ရက်ထက် စောမရ: `"The pay date cannot be before the period starts."` |
| Employees paid / Total gross (sample) / Total net (sample) / Processed by / Approved by / Approved on / Paid on | ကြည့်ရုံ | | Process လုပ်မှ ပေါ် |

Draft မှပဲ ပြင်/ဖျက်လို့ရ (`"Only a draft period can be changed. Return it to draft first."`)။

**လုပ်ဆောင်ချက်များ**

| Action | Permission | Field | စည်းမျဉ်း |
|---|---|---|---|
| Process payroll | `payroll:Edit` | (confirm) | **အစဉ်လိုက်**: `"Finish October 2026 (Pending Approval) before processing November 2026."`။ Salary assignment မရှိသူကို warning နဲ့ ကျော်။ ဝန်ထမ်းရဲ့ **Payment method** အတိုင်းပေး: Cash ဆို cash (account ရှိလည်း warning မပြ)၊ Bank + သုံးလို့ရတဲ့ account ဆို bank၊ Bank + account number မသုံးနိုင်ရင် cash နဲ့ `"{code}: the bank account number is not usable; the payslip is marked Cash."`၊ Bank + account မရှိရင် cash နဲ့ `"{code}: the payment method is Bank but there is no bank account; the payslip is marked Cash."` (ဝန်ထမ်းကုဒ်ပဲ ပါ)။ Overtime မပေးတဲ့ အကြောင်းရင်း (cap၊ not eligible၊ punch မရှိ၊ late၊ ဝင်/ထွက်ရက်ပြင်ပ) ကိုလည်း ငွေပမာဏမပါဘဲ warning ပြ။ Everyone policy မရှိရင်: `"There is no overtime policy for everyone. Add one first."` (API) |
| Approve | `payroll:Approve` | (confirm) | **Process လုပ်သူ Approve မရ** (API နဲ့ database): `"You processed this payroll period, so you cannot approve it. Another approver must do it."`။ **Run မှာ သုံးတဲ့ overtime policy ဖန်တီးသူ / နောက်ဆုံးပြင်သူ Approve မရ** (API): `"You set an overtime policy this payroll uses, so someone else must approve it."`။ Mock က မစစ်ပါ |
| Mark as paid (sample) | `payroll:Approve` | (confirm) | ငွေ တကယ်မလွှဲ |
| Return to draft | `payroll:Approve` | Reason (optional) | ≤ 200။ Payslip အကုန်ဖျက်ပြီး Draft ပြန်ဖြစ်။ တခြားလရဲ့ payslip က ဒီလရဲ့ overtime ကို ကိုင်ထားရင် (late approval) ငြင်း: API `"December 2026 holds overtime of November 2026. Return December 2026 to draft first."` (Paid ဆို `"December 2026 is paid and holds overtime of November 2026, so November 2026 cannot return to draft any more."`)၊ mock `"Return December 2026 to draft first: it holds overtime of November 2026."` |

Payslip တွက်ပုံ (`api/src/Apex.Hrms.Domain/Payroll/PayCalculator.cs`):
OT = approved entry တစ်ခုချင်းကို ထိုရက်ရဲ့ overtime policy အတိုင်း (`Payroll/Overtime/OvertimeCalculator.cs`)။ Default policy: full basic × approved OT မိနစ် × 1.5 ÷ (working days × 8 × 60)။ Unpaid leave = ရက် × full basic ÷ working days၊ line တိုင်း ဒဿမ ၂ နေရာ။ အသေးစိတ်: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 6။

---

## ၇။ Recruitment

### Job opening (`/recruitment/job-openings`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Job title | ရာထူးခေါင်းစဉ် | * | ≤ 80 |
| Department | ဘယ်ဌာနအတွက် | * | |
| Hiring manager | ခန့်မယ့်တာဝန်ခံ | * | **လက်ရှိ ဝန်ထမ်း** (exit date မရှိ) |
| Employment type | Full-time / Part-time / Contract / Internship | * | |
| Vacancies | လိုအပ်တဲ့လူ | * | 1–50၊ Selected ဖြစ်ပြီးသူထက် နည်းလို့မရ |
| Posted on | ကြော်ငြာရက် | * | not in future |
| Closing date | လက်ခံပိတ်ရက် | * | Posted ထက် စောမရ။ **Open/Reopen လုပ်ဖို့ ယနေ့ ဒါမှမဟုတ် နောက်ဖြစ်ရ**: `"The closing date has passed. Edit the opening before reopening it."` |
| Description | ဖော်ပြချက် | | ≤ 500 |
| Code / Status | ကြည့်ရုံ | | Code = `JOB-<posted year>-<nnn>`၊ Draft အဖြစ်စ |

Status အပြောင်း: Draft → Open/Closed၊ Open ↔ On Hold၊ Open/On Hold → Closed၊ Closed → Open၊ Selected = vacancies ဆို Filled (auto)။ Closed/Filled ကို ပြင်မရ။

### Candidate (`/recruitment/candidates`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| First name / Last name | အမည် | * / * | ≤ 40 |
| Email | email | * | ≤ 100၊ **unique** (trim + lowercase နဲ့ သိမ်း): `Email "x" already exists.` |
| Phone | ဖုန်း | * | UI phone ပုံစံ (API က ≤ 25 ပဲ စစ်) |
| Current employer | လက်ရှိအလုပ်ရှင် | | ≤ 80 |
| Years of experience | အတွေ့အကြုံနှစ် | * | 0–50၊ ဒဿမ ≤ 1 |
| Source | Career site / Referral / Job board / LinkedIn / Agency | * | |
| National ID (optional) | do-not-rehire တိုက်စစ်ဖို့ | | ≤ 40။ **write-only** (ပြန်မပြ)၊ Edit မှာ အလွတ်ထားရင် သိမ်းထားတာ ဆက်ရှိ |
| Resume (demo: file name only) | CV | | File field၊ ဖိုင်နာမည်ပဲ (API ≤ 260) |
| Notes | မှတ်ချက် | | ≤ 300 |

Do-not-rehire နဲ့ ကိုက်ရင် badge `"Matches do-not-rehire list — contact HR"` ပြ။ Application ရှိရင် ဖျက်မရ။

### Application (Pipeline → Add application)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Job opening | ဘယ်ရာထူးကို လျှောက်လဲ | * | **Open** opening သာ |
| Candidate | ဘယ်သူ | * | တစ်ယောက် opening တစ်ခု တစ်ကြိမ်: `"This candidate has already applied for this job."` |
| Notes | မှတ်ချက် | | ≤ 300 |
| Stage / Applied on | auto | | Applied၊ ယနေ့ |

**Stage ရွှေ့ပုံ:** Applied → Screening → Interview → Selected၊ ဘယ်အဆင့်ကမဆို → Rejected။

| Dialog | Field | * | စည်းမျဉ်း |
|---|---|---|---|
| Reject application? | Reason | * | ≤ 200။ Scheduled interview တွေ auto cancel |
| Approve hire of a do-not-rehire match? | Approval reason | * | ≤ 300။ HR Administrator သာ (API)။ မဟုတ်ရင် `"This candidate matches the do-not-rehire list. An HR Administrator must approve the hire with a reason."` |

Selected ဖို့ Hire/Strong hire ပါတဲ့ Completed interview နဲ့ vacancy လွတ်ရမယ်: `"Selecting a candidate needs a completed interview with a "Hire" recommendation."`။ Selected က employee မဖန်တီးပါ။

### Interview (`/recruitment/interviews`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Application 🔒 | ဘယ်သူ/ဘယ်ရာထူး | * | Screening ဒါမှမဟုတ် Interview stage သာ။ Screening ကနေ schedule ရင် Interview stage ကို auto ရွှေ့ |
| Round | Phone screen / Technical / HR / Final | * | |
| Interviewer | မေးမြန်းသူ | * | လက်ရှိ ဝန်ထမ်း။ Scheduled အချိန်ထပ်ရင် ပယ် |
| Date / Start time | ရက်/အချိန် | * / * | **Scheduled** ဆို ယနေ့ ဒါမှမဟုတ် နောက်ရက် (`"A scheduled interview cannot be in the past."`)၊ **Completed** ဆို ယနေ့ ဒါမှမဟုတ် အတိတ် (`"A future interview cannot be marked completed."`)။ ရက်ကိုပဲ စစ် |
| Duration (minutes) | ကြာချိန် | * | 15–240 |
| Mode | Onsite / Video / Phone | * | |
| Room or link | အခန်း/လင့် | | ≤ 120 |
| Status | Scheduled / Completed / Cancelled | * | Create မှာ API က Scheduled/Completed ပဲ လက်ခံ (Cancel က row action **Cancel interview**)။ Cancelled ကို ပြင်မရ၊ Completed ကို cancel/ဖျက် မရ |
| Score (1–5) | ရမှတ် | Completed ဆို * | 1–5 |
| Recommendation | Strong hire / Hire / No hire | Completed ဆို * | |
| Feedback | မှတ်ချက် | | ≤ 500 |

---

## ၈။ Performance / KPI

Permission ၂ မျိုး: `kpi-setup:*` (category၊ template၊ period၊ rating band၊ assignment၊ finalize plan) နဲ့ `kpi:*` (ကိုယ့် result ထည့်ဖို့ `Create`၊ review ဖို့ `Approve`)။
API tier: `kpi:Approve` မရှိ = Own၊ ရှိ = Team၊ + `employees:Edit` = All (HR)။ Flow တစ်ခုလုံး: [MODULE-FORM-LOGIC.md](MODULE-FORM-LOGIC.md) section 9။

### KPI category (`/performance/categories`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Code 🔒 | ကုဒ် | * | ≤ 20၊ unique၊ code ပုံစံ။ `QUALITY` |
| Category name | အမည် | * | ≤ 100၊ unique |
| Description | ဖော်ပြချက် | | ≤ 300 |
| Status | | * | |

### KPI template (`/performance/templates`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Code 🔒 | ကုဒ် | * | ≤ 20။ `SALES-TARGET` |
| KPI name | အမည် | * | ≤ 150 |
| Description | ဖော်ပြချက် | | ≤ 500 |
| Category | ဘယ်အုပ်စု | * | Active category (edit မှာ လက်ရှိ inactive ကို ထားလို့ရ) |
| Department-specific (optional) | ဘယ်ဌာနအတွက်လဲ | | အလွတ် = ဌာနတိုင်း။ ရွေးရင် အဲဒီဌာန ဝန်ထမ်းကိုပဲ assign လို့ရ |
| Scoring method | Direct Percentage / Capped Percentage / Rating Based / Boolean / Range Based | * | |
| Measurement type | Number / Percentage / Currency / Hours / Rating / Boolean | * | Rating Based ဆို **Rating** ပဲ၊ Boolean ဆို **Boolean** ပဲ (UI က auto သတ်မှတ်) |
| Direction | Higher Is Better / Lower Is Better / Exact Target / Range Based | * | Range Based scoring ⇔ Range Based direction |
| Unit | ယူနစ် | | ≤ 20။ `tasks`၊ `%` |
| Frequency | Monthly / Quarterly / Half-Yearly / Yearly / Custom | * | |
| Default target | ပစ်မှတ် | * | ≥ 0၊ ဒဿမ ≤ 4။ Higher Is Better/Exact Target ဆို > 0 (`"The target must be greater than 0 for this direction."`)။ Boolean ဆို 1 auto |
| Default weight (%) | အလေးချိန် | * | 0.01–100၊ ဒဿမ ≤ 2 |
| Maximum rating | rating scale ရဲ့ အမြင့်ဆုံး | Rating Based ဆို * | > 0 |
| Range minimum / Range maximum | ပြည့်မှီတဲ့ အပိုင်းအခြား | Range Based ဆို * | Min > 0၊ Max > Min |
| Maximum achievement (%) | cap | အခြေအနေအရ | 1–500။ **Capped Percentage ဆို လို** (`"Capped Percentage needs a maximum achievement."`)၊ **Lower Is Better ဆို လို** (`"Lower is better needs a maximum achievement (use Capped Percentage): a result of 0 scores it."`)၊ **Direct Percentage ဆို မထည့်ရ** (`"Direct Percentage has no maximum achievement."`) |
| Status | | * | |

UI က API နဲ့ တူတဲ့ rule function (`validateKpiRule`) နဲ့ ကြိုစစ်ပါတယ်။ Assign ပြီးသား scorecard က template ကို copy ကူးထားလို့ template ပြင်လည်း မပြောင်းပါ။

### Evaluation period (`/performance/periods`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Company | ဘယ်ကုမ္ပဏီ | * | Active company။ Active ဖြစ်ပြီးရင် ပြင်မရ |
| Period name | အမည် | * | ≤ 100၊ company တစ်ခုအတွင်း unique: `Period name "2027 Q1" already exists in this company.` |
| Period type | Monthly / Quarterly / Half-Yearly / Yearly / Custom | * | Company + type တူ period ရက်မထပ်ရ: `The dates overlap period "…" …` |
| Start date / End date | ကာလ | * / * | End > Start: `"The end date must be after the start date."` |
| Submission due date | တင်ရမယ့်နောက်ဆုံးရက် | | Start ထက် စောမရ: `"The due date cannot be before the period starts."`။ နောက်ကျလည်း လက်ခံ |
| Requires HR final review | Manager approve ပြီး HR final လိုလား | | toggle |
| Status | ကြည့်ရုံ | | Draft အဖြစ်စ |

- **ပြင်လို့ရတာ:** Draft = အကုန်၊ Active = Period name နဲ့ Submission due date ပဲ၊ Completed/Closed = မရ။ ဖျက်တာ Draft သာ။
- **Command:** Activate (Draft→Active)၊ Complete (Active→Completed)၊ Close (Completed→Closed၊ final၊ review ဆဲ/returned scorecard ရှိရင် မရ)။

### Rating band (`/performance/rating-bands`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Label | အဆင့်အမည် | * | ≤ 60။ `Outstanding` |
| Minimum score | အနည်းဆုံးရမှတ် | * | 0–500၊ ဒဿမ ≤ 2၊ band ၂ ခု မထပ်ရ (`"A rating band with that minimum score already exists."`)။ `90` |
| Description | ဖော်ပြချက် | | ≤ 300 |
| Status | | * | |

### Assign KPIs dialog (`/performance/assignments`၊ `kpi-setup:Create`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Evaluation period | ဘယ်ကာလ | * | **Draft / Active** period သာ |
| Employee | ဘယ်သူ | * | ရိုက်ရှာ၊ လက်ရှိ ဝန်ထမ်းသာ။ Period ရဲ့ company ဖြစ်ရ။ **ကိုယ့် scorecard ကို ကိုယ် plan မချရ**: `"You cannot plan your own scorecard."` |
| Add a KPI | template ရွေး | * (≥ 1) | ဝန်ထမ်းရဲ့ ဌာနနဲ့ ကိုက်တဲ့ template သာ |
| Target (row တစ်ခုချင်း) | ပစ်မှတ် | * | template default နဲ့ ကြိုဖြည့်၊ ≥ 0၊ ဒဿမ ≤ 4 |
| Weight % (row တစ်ခုချင်း) | အလေးချိန် | * | > 0 နဲ့ ≤ 100၊ ဒဿမ ≤ 2 |

- **Weight စုစုပေါင်း ≤ 100** (ဒီအဆင့်မှာ 100 အတိအကျ မလိုသေး): `"The weights cannot add up to more than 100%."`
- Planning scorecard ရှိပြီးသားဆို KPI ထပ်ထည့် (`Add KPIs to the plan`)၊ planning ကျော်ပြီးဆို ငြင်း။

### Bulk assign KPIs dialog

| Field | * | စည်းမျဉ်း |
|---|---|---|
| Evaluation period | * | Draft / Active သာ |
| Choose employees by | * | Everyone in a department / branch / position / job grade၊ ဒါမှမဟုတ် Hand-picked employees (≤ 500) |
| Department / Branch / Position / Job grade (ဒါမှမဟုတ် Add an employee) | * | Period ရဲ့ company ရဲ့ လက်ရှိ ဝန်ထမ်းသာ |
| KPI rows (Target / Weight %) | * | Assign KPIs နဲ့ အတူတူ |

မအောင်မြင်တဲ့ ဝန်ထမ်းကို အကြောင်းပြချက်နဲ့ ကျော်ပြီး result ပြပါတယ် (ကိုယ့်ကိုယ်ကိုယ်လည်း ကျော်)။

### Plan detail (KPI item edit နဲ့ Finalize plan)

| Field | * | စည်းမျဉ်း |
|---|---|---|
| Target | * | ≥ 0 |
| Weight (%) | * | 0.01–100၊ ကျန် KPI တွေနဲ့ ပေါင်း ≤ 100 (`"The KPI weights would add up to N%; they cannot exceed 100%."`) |
| Start date / End date | * | Period အတွင်း (`"Must be within the period (… to …)."`)၊ End ≥ Start |
| Sort order | | 0–32767 |

**Finalize plan:** weight စုစုပေါင်း **100 အတိအကျ** ဖြစ်မှ ခလုတ်ဖွင့်: `"The KPI weights must add up to 100%. They add up to X%."`။ Reviewer = အဲဒီအချိန် ဝန်ထမ်းရဲ့ manager (freeze)။ ပြီးရင် plan lock။

### My scorecard (`/performance/my-kpis/:id`၊ ကိုယ့် scorecard သာ)

Draft ဒါမှမဟုတ် Returned ဖြစ်ပြီး period Active (Returned ဆို Completed လည်း) ဖြစ်မှ ပြင်လို့ရ။ မဟုတ်ရင် read-only နဲ့ အကြောင်းပြ။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Actual for `<code>` / Achieved? (Yes/No) | ရလဒ် | Submit ဆို * | Measurement type အလိုက် input (Boolean = Yes/No၊ Rating = 0–max rating၊ ကျန် = ဒဿမ ≤ 4)။ Lower Is Better ဆို အနုတ် မရ |
| Comment on `<code>` | KPI မှတ်ချက် | | ≤ 1000 |
| Evidence (Add evidence) | သက်သေဖိုင် | | PDF/PNG/JPEG/DOCX/XLSX၊ ≤ 10 MB၊ KPI တစ်ခု ≤ 5 ဖိုင်။ API က ဖိုင်ကို တကယ်သိမ်းပြီး content ကို စစ် (`"Allowed evidence files are PDF, PNG, JPEG, Word (.docx) and Excel (.xlsx), up to 10 MB."`) |
| Your overall comment | အနှစ်ချုပ် | | ≤ 1000 |

- **Save draft** နဲ့ **Submit** ခလုတ်။ Submit မှာ KPI တိုင်း actual လို: `"Every KPI needs an actual result before it can be scored."`
- ရိုက်နေစဉ် achievement ကို "Preview … Not official" အဖြစ်ပဲ ပြ။ တကယ့် score ကို server က တွက်။
- တခြားသူ့ scorecard: `"You can only enter results on your own scorecard."`

### Review (`/performance/reviews/:id`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Rating for `<code>` | KPI rating | | 1–5၊ ဒဿမ ≤ 2 |
| Feedback on `<code>` | KPI မှတ်ချက် | | ≤ 1000 |
| Overall rating | စုစုပေါင်း rating | | 1–5 |
| Overall feedback | စုစုပေါင်း မှတ်ချက် | | ≤ 1000။ "Notes do not change the status. A decision saves them first." |

**Decision dialog များ** (text ≤ 1000)

| Dialog | Field | * | ရလဒ် |
|---|---|---|---|
| Approve this scorecard? | Comment (optional) | | HR flag On = Approved (`Approve and send to HR`)၊ Off = Finalized (`Approve and finalize`) |
| Finalize this scorecard? (HR) | HR comment (optional) | | Finalized။ Manager approve သူ HR final မလုပ်ရ: `"The person who approved this scorecard cannot also give the HR final review."` |
| Return for revision? | Reason | * | Returned (`"A reason is required."`) |
| Reject this scorecard? | Reason | * | Rejected (final) |

ကိုယ့် scorecard: `"You cannot review your own scorecard."`၊ reviewer/HR မဟုတ်ရင် `"Only the employee's reviewer or HR can review this scorecard."`

### KPI reports filters (`/performance/reports`၊ `kpi:View`)

| Control | ဆိုလိုတာ |
|---|---|
| Report | Summary by period / Monthly / Quarterly / Annual summary / Employee performance history / Department performance / Ranking / KPI achievement / Target vs actual |
| Filters | Company၊ Branch၊ Department၊ Position၊ Category၊ Period၊ Period type (Monthly / Quarterly / Half-Yearly / Annual / Custom)၊ Year၊ Status (report အလိုက် ကွဲ) |
| Employee / Department | Employee history နဲ့ Department report မှာ သီးသန့်ရွေး |

Data က caller ရဲ့ scope (Own / Team / All) အတိုင်းပဲ ထွက်ပါတယ်။

---

## ၉။ Grievances

UI (`ui/src/app/features/grievances`) နဲ့ API (`api/src/Apex.Hrms.Application/Grievances`) နှစ်ခုလုံး `integrate/all-features` မှာ ရှိပါတယ်။ စည်းမျဉ်းအပြည့်က [FEATURES.md](FEATURES.md) ရဲ့ "Grievances"၊ Customer guide က [modules/grievance.md](modules/grievance.md)။
Mock မှာ permission နဲ့ anonymity က simulation ပဲ (ဘာမှ မတားဆီး)။ API မှာ permission key ၄ ခု (`grievance`၊ `grievance-management`၊ `grievance-investigation`၊ `grievance-review`) ကို စစ်ပြီး anonymous တိုင်ကြားသူကို pseudonym နဲ့ပဲ သိမ်းပါတယ်။

### Grievance form (`/grievances/my/new`၊ `/grievances/my/:id/edit`)

`grievance:Create` လို။ Employee record မချိတ်ထားတဲ့ account (built-in admin) ဆို ဖောင်မပြဘဲ "No employee record is linked" ပြတယ်။ **Save draft** နဲ့ **Submit** ခလုတ် ၂ ခု — Draft က category နဲ့ subject ပဲ လို၊ Submit က အောက်က "Submit" စည်းမျဉ်းတွေပါ လို၊ confirm dialog မေးတယ်။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Name / Job title | Named ဆို ကိုယ့်အမည်နဲ့ ရာထူး (ကြည့်ရုံ) | | Anonymous ဆို "HR will not see your name, department or position" ပြ။ Code၊ ဌာန၊ ရာထူးကို Submit လုပ်ချိန် employee record ကနေ ကူးယူ |
| Category | အမျိုးအစား | * | Active category သာ။ Anonymous မခွင့်ပြုတာကို "(named only)" ပြ (ဥပမာ Salary and Compensation Issues)။ Anonymous draft ကို ပြင်ရင် အဲဒီ category တွေ ရွေးမရ |
| Subject | ခေါင်းစဉ် | * | Draft: ဗလာမဖြစ်ရ၊ ≤ 200။ **Submit: ≥ 5**။ `Air conditioning not working in the server room` |
| Description | ဖြစ်ရပ်အသေးစိတ် | Submit ဆို * | ≤ 4000။ **Submit: ≥ 20** |
| Incident date | ဖြစ်တဲ့ရက် | | not in future |
| Location | နေရာ | | ≤ 200 |
| Person involved | ပါဝင်သူ (အမည် ဒါမှမဟုတ် ရာထူး) | | ≤ 200၊ free text (employee နဲ့ မချိတ်) |
| Department involved | ပါဝင်တဲ့ ဌာန | | None ဒါမှမဟုတ် active department |
| Report anonymously 🔒 | အမည်မဖော်ဘဲ တင်ပြမလား | | **Draft အသစ်မှာပဲ** toggle ပြ။ Category က ခွင့်မပြုရင် ပိတ်ပြီး off (`"This category cannot be raised anonymously."`)။ ပထမဆုံး save ပြီးရင် ပြောင်းမရ ("Start a new draft to change how you report.")။ "HR will see / will not see" နဲ့ "What can still identify you" စာရင်း ပြ |
| Files | ဖိုင်တွဲ | | PDF၊ PNG၊ JPEG၊ .docx၊ .xlsx၊ ≤ 10 MB၊ case တစ်ခု ≤ 10 ဖိုင်၊ တစ်ရက် ≤ 100 MB (server)။ Draft မရှိသေးရင် save ပြီးမှ upload။ Anonymous ဆို PDF metadata မဖယ်ရှားကြောင်း၊ ဖိုင်အမည် HR မြင်ကြောင်း သတိပေး |
| Declaration | မှန်ကန်ကြောင်း အတည်ပြု | Submit ဆို * | checkbox (`"Confirm the declaration to submit the grievance."`) |

- Employee တစ်ယောက်မှာ ဖွင့်ထားတဲ့ draft **၅ ခု** အထိ။ Submit ပြီးရင် ပြင်/ဖျက် မရ (Draft ကိုပဲ ဖျက်လို့ရ)။ Submit လုပ်ရင် Case နံပါတ် `GRV-yyyy-nnnnn` ရ။
- **My grievance detail** (`/grievances/my/:id`): Message box (≤ 4000)။ HR က အချက်အလက်တောင်းထားရင် "Respond to HR's request" ဖြစ်ပြီး ပို့ရင် case က မူလ status ပြန်ရောက်။ Draft၊ Closed၊ Archived case မှာ message box မရှိ။

### Record grievance (`/grievances/cases/new`၊ `grievance-management:Create`)

ဝန်ထမ်းက HR ကို လူကိုယ်တိုင်၊ ဖုန်း၊ Email ဒါမှမဟုတ် စာနဲ့ ပြောတဲ့ grievance ကို HR က အဲဒီဝန်ထမ်းရဲ့ အမည်နဲ့ မှတ်တမ်းတင်တာ။ Case Management list ရဲ့ **Record grievance** ခလုတ် (Create ရှိမှ ပြ)။ **Record grievance** နှိပ်တာနဲ့ Submitted (named) case ဖြစ်ပြီး `Grievance GRV-… recorded.` ပြ၊ case detail ကို ဖွင့်တယ်။ Anonymous toggle နဲ့ ဖိုင် မရှိ (ဖိုင်ကို case detail ကနေ နောက်မှ ထည့်)။ မသိမ်းရသေးရင် ထွက်ခါနီး မေးတယ်။ Server error တွေကို သက်ဆိုင်ရာ field အောက်မှာ ပြ။

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Employee | ဘယ်ဝန်ထမ်းက တင်ပြတာလဲ | * | Code/အမည် ၂ လုံးနဲ့အထက် ရိုက်ရှာ (လက်ရှိ ဝန်ထမ်း ≤ 20)၊ စာရင်းထဲက ရွေးရ ("Choose an employee from the list.")။ ကိုယ့်ကိုယ်ကို မရ ("Use My Grievances to raise your own grievance.") |
| How it was received | ဘယ်လို ရောက်လာလဲ | * | In person / Phone / Email / Letter / Other (`"Choose how the grievance was received."`) |
| Category | အမျိုးအစား | * | Active category သာ၊ description ကို hint အဖြစ် ပြ |
| Subject | ခေါင်းစဉ် | * | 5–200 |
| Description | ဝန်ထမ်းပြောပြတဲ့ ဖြစ်ရပ် | * | 20–4000 (counter ပါ) |
| Incident date | ဖြစ်တဲ့ရက် | | not in future |
| Location | နေရာ | | ≤ 200 |
| Person involved | ပါဝင်သူ | | ≤ 200 |
| Department involved | ပါဝင်တဲ့ ဌာန | | None ဒါမှမဟုတ် active department |
| Declaration | ဝန်ထမ်းကိုယ်တိုင် ပြောပြပြီး HR မှတ်တမ်းတင်တာကို သဘောတူကြောင်း | * | checkbox (`"Confirm that the employee gave this account and agreed that HR records it."`) |

### Case command dialogs (Case detail ရဲ့ action bar)

ခလုတ်တွေကို `grievanceAvailableActions` က ဆုံးဖြတ်တယ် (UX ပဲ၊ server က ထပ်စစ်)။ Server က Conflict (409) ပြန်ရင် dialog ထဲမှာ "Reload the case" ခလုတ် ပေါ်တယ်။ Field error တွေကို သက်ဆိုင်ရာ field အောက်မှာ ပြ။

| Command | Field များ | * | စည်းမျဉ်း |
|---|---|---|---|
| Acknowledge | Priority | * | Low / Medium / High / Critical၊ default Medium။ **Critical ဆို ချက်ချင်း Escalate ပြီး Reviewer တွေကို အကြောင်းကြား** |
| | Target resolution date | | ယနေ့ထက် စောမရ။ Default = ယနေ့ + category ရဲ့ default target days၊ ဗလာထားရင် category default |
| | Comment | | ≤ 1000 |
| Start review / Start investigation / Close / Archive | Comment | | ≤ 1000။ Close က final (Reopen ဖို့ management + review နှစ်ခုလုံး လို)။ Archive ပြီးရင် ဖတ်ရုံသာ |
| Reject / Reopen | Reason (shown to the employee) | * | ≤ 1000 (`"A reason is required."`) |
| Request information | Question for the employee | * | ≤ 1000 (history reason အဖြစ်လည်း သိမ်း) |
| Propose resolution | Resolution summary | * | ≤ 4000 |
| Approve resolution | Share the resolution summary with the employee | | toggle၊ UI default on (API default off) |
| | Comment | | ≤ 1000 |
| Send proposal back | What needs to change | * | ≤ 1000။ Lead ရှိရင် Under Investigation၊ မရှိရင် Under Review |
| Escalate | Reason | * | ≤ 1000။ Case တစ်ခု တစ်ကြိမ်ပဲ |
| | Immediate | | checkbox (Reviewer တွေကို အကြောင်းကြား) |
| Remove investigator (Member) | Reason | | ≤ 1000 |

### Assign investigator dialog

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Investigator | ဘယ်သူ စုံစမ်းမလဲ | * | `grievance-investigation:Edit` ရှိသူ အားလုံး (ဖွင့်ထားတဲ့ case အရေအတွက်နဲ့)။ Case အလိုက် မစစ်ထုတ်။ Subject ဒါမှမဟုတ် named case ရဲ့ တိုင်ကြားသူဆို save လုပ်ချိန် `"This person has a conflict of interest with this case. Choose another investigator."` နဲ့ ပယ် |
| Role | Lead investigator / Member | * | Lead မရှိသေးရင် default Lead |
| Reason | အကြောင်းပြချက် | Lead အစားထိုးရင် * | ≤ 1000။ Assigned / Under Investigation / Awaiting Employee Response မှာ Lead အသစ်ရွေးရင် လို |

### Triage panel (Case Management detail၊ `grievance-management:Edit`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Category | အမျိုးအစား | * | Active (လက်ရှိ category inactive ဖြစ်နေရင်လည်း ပြ)။ Anonymous case ကို anonymous မခွင့်ပြုတဲ့ category ပြောင်းမရ |
| Priority | ဦးစားပေးအဆင့် | | Submitted မှာပဲ "Not set" ရွေးလို့ရ။ Critical ပြောင်းရင် save လုပ်တာနဲ့ Escalate |
| Target resolution date | ပြီးရမယ့်ရက် | | ယနေ့ထက် စောမရ |
| Subject employee | Grievance က ဘယ်သူ့အကြောင်းလဲ | | Code/အမည်နဲ့ ရှာ (လက်ရှိ ဝန်ထမ်း ≤ 20)။ အဲဒီသူ case ကို ဘယ်တော့မှ မမြင်ရ |
| Department involved | ပါဝင်တဲ့ ဌာန | | None ဒါမှမဟုတ် department |
| Legal hold | တရားဝင် ထိန်းထားမှု | | toggle။ On ဆို Archive မရ။ Case ပိတ်ပြီးသားဆို ဒီ field ပဲ ပြင်လို့ရ |

### Notes၊ Corrective actions၊ Files (Case detail tabs)

| Form | Field များ | စည်းမျဉ်း |
|---|---|---|
| Investigation note ("Add to the record") | Kind* (Note / Interview / Follow-up / Finding / Recommendation)၊ Text* ≤ 4000၊ Interview ဆို Interviewee (≤ 200၊ အမည်အပြည့်အစား role/initials) နဲ့ Interview date (not in future) | ဖွင့်ထားတဲ့၊ archive မလုပ်ရသေးတဲ့ case မှာပဲ။ ပြင်/ဖျက် မရ (append-only)။ Reviewer က Finding နဲ့ Recommendation ပဲ မြင် |
| Corrective action | Type* ≤ 100 (ဥပမာ Training)၊ Responsible ≤ 200၊ Due date၊ Description* ≤ 1000၊ နောက်မှ Status (Proposed / Approved / Rejected / Implemented) နဲ့ Completed on (not in future) | Management Edit ပဲ။ Implemented ဆို Completed on လို |
| Case-team file | Who may see the next file: Case team only / Shared with the employee / Restricted (HR management၊ management ပဲ) | Case တစ်ခု ≤ 20 ဖိုင် (တိုင်ကြားသူရဲ့ ၁၀ ဖိုင်နဲ့ သီးခြား)၊ အမျိုးအစားနဲ့ 10 MB က အထက်ကအတိုင်း |
| Message to the employee | Text ≤ 4000 | Draft၊ Closed၊ Archived case မှာ မရ |

### Grievance category (`/grievances/categories`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Code 🔒 | ကုဒ် | * | ≤ 20၊ unique၊ code ပုံစံ။ `HARASSMENT` |
| Category name | အမည် | * | ≤ 100၊ unique |
| Description | ရှင်းချက် | | ≤ 300 |
| Anonymous reports allowed | Anonymous တင်ပြခွင့် | | toggle (default on)။ လစာလို ကိုယ်ရေးအချက်လိုတဲ့ category မှာ off |
| Default target days | Acknowledge ကနေ target date အထိ ရက် | * | 1–365 (default 30) |
| Sort order | ဖောင်မှာ စီပုံ | * | UI 0–9999 (API 0–32767) |
| Status | Active / Inactive | * | Case သုံးပြီးသား category ကို ဖျက်မရ၊ Inactive လုပ် |

---

## ၁၀။ Excel import / export (Data Exchange)

Permission: `excel:View` / `Import` / `Export` နဲ့ module ရဲ့ permission (ဥပမာ Employees import ဆို `employees:Create`၊ `Edit`၊ `EditSensitive`၊ `EditBank`)။
Mock မှာ browser ထဲမှာ ဖတ်/ရေးပြီး ဘာမှ မတားဆီးပါ။ API မှာ server က limit၊ content စစ်တာ၊ permission နဲ့ audit ကို လုပ်ပါတယ်။ အပြည့်: [EXCEL-IMPORT-EXPORT.md](EXCEL-IMPORT-EXPORT.md)။

### Import data (`/data-exchange/import`)

| Step | Field | * | စည်းမျဉ်း |
|---|---|---|---|
| 1. Template | Module | * | Import ရတဲ့ module သာ (employees၊ organization ၆ မျိုး၊ salary assignments၊ shift assignments …) |
| | Import strategy | * | **Insert only** (ရှိပြီးသား key ကို ငြင်း) / **Update only** (မရှိတာ ငြင်း) / **Insert or update**။ Match key ကို screen က ပြ (ဥပမာ Employee Code) |
| | Download template | | `{module}-import-template.xlsx` |
| 2. Upload | File | * | `.xlsx` သာ၊ default ≤ 5 MB၊ ≤ 5,000 rows၊ ≤ 5 worksheets (`APP_CONFIG.excel`)။ ကြီးရင် `"The file is too large. The maximum size is 5 MB."` |
| 3. Columns | Column mapping | | Header ကို case/space/punctuation မခွဲဘဲ ကိုက်။ Required မပါတာ၊ မသိတဲ့ column ကို ပြ |
| 4. Review | Preview filter | | All / Valid / Warning / Invalid / Duplicate |
| 5. Confirm | How should problems be handled? | * | **All or nothing** (row ပြဿနာရှိရင် ရွေးမရ) / **Import valid rows only** |

- Validate လုပ်တာ data **မပြောင်းပါ**။ Batch တစ်ခု import တစ်ကြိမ်ပဲ။ Update မှာ cell အလွတ်က လက်ရှိတန်ဖိုးကို ထိန်းပါတယ်။ Formula ကို မတွက်ဘဲ error ပြ။
- Row တွေကို module ရဲ့ save rule အတိုင်း စစ်လို့ import က screen ထက် မလျော့ပါ။
- **Employees — Payment Method column** (`paymentMethod`၊ sensitive မဟုတ်): `Bank` / `Cash`။ Description: `"Bank or Cash. Blank: Bank when a bank name is given, otherwise Cash (an existing employee keeps the current method)."`။ Bank Name / Bank Account Holder / Bank Account Number က **Required မဟုတ်တော့ပါ**: Bank row ဆို သုံးခုလုံးလို (`"Bank Name is required when the payment method is Bank."`)၊ Cash row ဆို အလွတ်ထားလို့ရပြီး bank cell တစ်ခုခု (Bank Branch အပါအဝင်) ဖြည့်ရင် သုံးခုလုံးလို (`"… is required when bank details are given."`)။ ရှိပြီးသား ဝန်ထမ်းကို update လုပ်ရင် cell အလွတ်က လက်ရှိ method ကို ထိန်းပါတယ် (အသစ်မှာသာ bank name ကနေ ခန့်မှန်း)။ Update မှာ row ရဲ့ cell မရှိရင် လက်ရှိ account တန်ဖိုးနဲ့ စစ်ပါတယ်။ Export က Payment Method column ကို အမြဲ ရေးပါတယ် (sensitive column မဟုတ်လို့)။

### Export dialog (list ရဲ့ Export ခလုတ်)

| Field | ဆိုလိုတာ | စည်းမျဉ်း |
|---|---|---|
| What to export | Records matching the current filters / All records / Selected records (N) | Selected က row ရွေးထားမှ ပေါ် |
| Date range (From / To) | ရက်အပိုင်းအခြား | Module မှာ date column ရှိမှ ပေါ် |
| Columns | Select all + column တစ်ခုချင်း | Personal/financial column တွေကို default off၊ permission ရှိမှ ရွေးလို့ရ |

Row အများဆုံး 50,000။ Export တိုင်း activity feed မှာ မှတ်ပါတယ်။

---

## ၁၁။ Self-service

| Screen | Input | မှတ်ချက် |
|---|---|---|
| My Payslips (`/my/payslips`) | မရှိ (View payslip ပဲ) | ကိုယ့် Approved/Paid payslip သာ။ Permission မလို |
| Check in / check out | Acting as (demo)၊ ခလုတ် ၂ ခု | Section ၄ ကြည့် |
| My KPIs | Actual၊ comment၊ evidence | Section ၈ "My scorecard" ကြည့် |
| My Grievances | Grievance form၊ message | Section ၉ ကြည့် |
| Leave applications (Own tier) | Leave application form | Section ၅ ကြည့်။ API က ကိုယ့်ဟာ (Own) ပဲ ခွင့်ပြု |
| My Fines (`/my/fines`) | မရှိ (ကြည့်ရုံ) | ကိုယ့် fine သာ၊ Rejected မပါ။ Permission မလို။ Section ၁၂ ကြည့် |
| My Announcements (`/my/announcements`) | All / Unread၊ "I have read it" ခလုတ် | ကိုယ့်အတွက် published announcement သာ။ Permission မလို။ Section ၁၃ ကြည့် |

---

## ၁၂။ Fines

**နမူနာ စည်းမျဉ်းသာ၊ ဥပဒေအကြံဉာဏ် မဟုတ်ပါ။** စည်းမျဉ်းအပြည့်: [modules/fines.md](modules/fines.md)။
Permission: `fines:View` (screen ၃ ခုလုံး)၊ Add `fines:Create`၊ Edit / Delete `fines:Edit` (fines မှာ Delete permission သီးသန့် မရှိ)၊ Approve / Reject / Waive / Back to pending `fines:Approve`။ ကိုယ့် fine ကို ထည့်၊ ပြင်၊ ဆုံးဖြတ် မရ: `"You cannot change or decide your own fines."`

### Fine type (`/fines/types`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း / ဥပမာ |
|---|---|---|---|
| Code | ကုဒ် | * | ≤ 14၊ code ပုံစံ၊ unique။ Hint "Shown on payslips as FINE-…"။ `UNIFORM` |
| Fine name | အမည် | * | ≤ 60 |
| Default amount | Fine အသစ်ရဲ့ မူလပမာဏ | | 0 ထက်ကြီး (`"Must be greater than 0."`) |
| Above the monthly limit | Limit ကျော်တာ | * | Drop the rest (default) / Carry over to later months။ ရွေးထားတဲ့တန်ဖိုးအလိုက် hint: "What is over the limit is never deducted" / "What is over the limit is deducted in later months" |
| Approval number | အလုပ်သမားဌာန ခွင့်ပြုချက်နံပါတ် | | ≤ 60။ **မရှိရင် မနုတ်** (list မှာ "Missing: not deducted")။ Date ပါရင် လို: `"Enter the approval number as well."` |
| Approval date | ခွင့်ပြုရက် | | not in future (UI သာ)။ Number ပါရင် လို: `"Enter the approval date as well."` |
| Status | Active / Inactive | * | Inactive type ကို fine အသစ်မှာ ရွေးမရ |
| Description | ရှင်းချက် | | ≤ 250 |

`LATE` (Attendance) type ကို ဖျက်မရ: `"The attendance fine type cannot be deleted. Deactivate it instead."`။ Fine သုံးထားတဲ့ type ကို ဖျက်မရ။

### Fine policy (`/fines/attendance-policy`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Applies to | All companies / company တစ်ခု | * | Company ရဲ့ ကိုယ်ပိုင် rule ရှိရင် "(own rule)"။ ဖောင် ပြင်နေရင် ပြောင်းမရ ("Save or reset to change this") |
| Mode | Off / Preview / On | * | Off "No attendance fines."၊ Preview "Generating shows the fines without keeping them."၊ On "Generating makes pending fines for approval." (Turn on confirm) |
| Effective from | စတင်ရက် | * | `"Choose a date."`။ "Earlier days are never fined" |
| Free late days a month | လစဉ် အခမဲ့ late ရက် | * | 0–31 ကိန်းပြည့်: `"Enter a whole number from 0 to 31."` |
| Staff fine limit a month (% of basic) | လစဉ် ကန့်သတ် | On ဆို * | >0 ≤ 100: `"Enter a percentage above 0, up to 100."`။ On ဆို: `"Required before fines can be made."`။ Staff (manual) fine type အားလုံး ပေါင်း၊ late fine မပါ (hint `"For staff fines only (late fines do not count), up to 100"`) |
| From minute | Tier စမိနစ် | * | 1–1440။ ပထမ = 1 (`"The first tier starts at 1 minute."`)၊ နောက်တစ်ခုက ပိုကြီး (`"Must be later than the tier above."`) |
| Fine | Fixed amount / Amount per minute / % of daily pay / Pay for the minutes missed | * | |
| Amount / Percentage | တန်ဖိုး | * (Pay for the minutes missed မဟုတ်မှ) | ≥ 0 ("0 = no fine")၊ % ≤ 100 (`"A percentage cannot exceed 100."`) |
| Try it: Basic salary / Working days / Minutes late | ဥပမာ တွက်ကြည့် | | default 600000 / 22 / 30။ **ဘာမှ မသိမ်း** |

"Remove own rule" က company rule ကို ဖျက်ပြီး All companies rule ကို ပြန်လိုက်စေပါတယ်။ All companies rule ကို ဖျက်မရ။

### Staff fines (`/fines/staff`)

| ဖောင် / action | Field | စည်းမျဉ်း |
|---|---|---|
| Add fine / Edit fine | Employee* (Edit မှာ မပြောင်း)၊ Fine type* (active manual type၊ default amount ဖြည့်ပေး)၊ Date* (not in future)၊ Amount* (> 0၊ API ≤ 1,000,000,000)၊ Reason* (≤ 200) | Employee မရွေးရင် `"Choose an employee from the list."`။ Pending manual fine ကိုပဲ Edit/Delete |
| Generate attendance fines | Month (screen ရဲ့ လ) | ယခု/အရင်လ (`"Choose the current or an earlier month."`)။ အရင် ပြပြီး "Save fines" နှိပ်မှ သိမ်း |
| Approve / Approve N selected / Approve all pending (N) | | ၁–၁၀၀၀။ ချန်ခံရတာကို `"N approved, M left out. EMP0xx yyyy-mm-dd: <reason>"` နဲ့ ပြ |
| Reject / Waive | Reason* | `"Give a reason of at most 200 characters."` |
| Back to pending | | Payroll period ကိုင်ထားရင် `"This fine is in a payroll period. Return the period to draft first."` |

Filter: month (‹ ›)၊ type၊ name/code ရှာဖွေ၊ state chip (Pending / Approved / In payroll / Deducted / Waived / Rejected)၊ "By staff" view။

---

## ၁၃။ Announcements

စည်းမျဉ်းအပြည့်: [modules/announcements.md](modules/announcements.md)။ Permission: ကြည့် `announcements:View`၊ New `Create`၊ Edit နဲ့ file `Edit`၊ Delete `Delete`၊ Publish / Schedule / Back to draft / Pin / Withdraw `Approve`။

### Announcement form (`/announcements/new`၊ `/announcements/:id/edit`)

| Field | ဆိုလိုတာ | * | စည်းမျဉ်း |
|---|---|---|---|
| Title | ခေါင်းစဉ် | * | ≤ 120 (`"Title is required."`၊ `"Title must be at most 120 characters."`) |
| Summary | အကျဉ်း | * | ≤ 300။ "Shown in lists and in the notification" |
| Message | စာကိုယ် | * | ≤ 10,000၊ plain text |
| Category | အမျိုးအစား | * | General / Policy / Event / Holiday / Safety |
| Priority | အရေးကြီးမှု | * | Normal / Important / Urgent |
| Expires | ကုန်ဆုံးချိန် | | "Empty: never"။ Publish အချိန်ထက် နောက်ကျရ (`"The announcement would already have expired. Change its expiry first."`) |
| Pin on top / Ask people to confirm they read it | checkbox | | |
| Who is it for? | Everybody / Chosen groups or people | * | "Add a group" (company/branch/department) နဲ့ "Add a person"။ မရွေးရင် `"Choose who the announcement is for."`၊ ≤ 200 |
| Files | Add file / Add cover picture | | Edit page မှာသာ (draft save ပြီးမှ)။ ≤ 5 ဖိုင်၊ PDF/PNG/JPEG၊ ≤ 10 MB၊ cover ၁ ခု (PNG/JPEG)။ API က content စစ် (`"Allowed files are PDF, PNG and JPEG, up to 10 MB."`) |

Draft မှပဲ ပြင်/ဖျက်/file ပြောင်းလို့ရ: `"Only a draft can be changed."`။ Detail မှာ "Or publish later" (datetime-local၊ browser time zone) နဲ့ Schedule၊ အနာဂတ်အချိန် မဟုတ်ရင် `"Choose a time in the future."`
