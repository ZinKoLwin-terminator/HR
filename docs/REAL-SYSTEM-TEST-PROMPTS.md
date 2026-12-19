# Real-system test prompts (Claude Code)

Claude Code ကို real system (UI → API → local database) ပေါ်မှာ test လုပ်ခိုင်းဖို့ copy လုပ်ပြီး သုံးရမယ့် prompt တွေပါ။
Test တွေက `ui/e2e-api/` နဲ့ `ui/playwright.api.config.ts` မှာ ရှိပါတယ်။
Test တစ်ခုချင်းရဲ့ business flow နဲ့ ထိတဲ့ database table တွေကို [REAL-SYSTEM-TEST-FLOWS.md](REAL-SYSTEM-TEST-FLOWS.md) မှာ ကြည့်ပါ။
Flow တစ်ခုချင်းကို user ဘက်က ဘယ်လို လုပ်ရလဲ (screen အစဉ်၊ ဘယ် account နဲ့ ဝင်ရလဲ၊ ဘာမြင်ရမလဲ) ကို
[BUSINESS-FLOW-LEARNING-GUIDE.md](BUSINESS-FLOW-LEARNING-GUIDE.md) (Flow 1–8) မှာ ကြည့်ပါ။ Prompt အားလုံးက ဒီ file နှစ်ခုကို ကိုးကားပါတယ်။

| Prompt | ဘယ်အချိန် သုံးမလဲ                                         | Database ကို ပြင်လား |
| ------ | --------------------------------------------------------- | -------------------- |
| 1      | ရှိပြီးသား test တွေကို run ပြီး ကြည့်ချင်တဲ့အခါ           | မပြင်ဘူး (read-only) |
| 2      | Module အသစ်အတွက် flow test ရေးခိုင်းတဲ့အခါ                | **ပြင်တယ်**          |
| 3      | Test ကို step by step (action တစ်ခုချင်း) ကြည့်ချင်တဲ့အခါ | **ပြင်တယ်**          |
| 4      | Release မတိုင်ခင် အားလုံး run ချင်တဲ့အခါ                  | **ပြင်တယ်**          |

**Database ကို ပြင်တဲ့ prompt (2, 3, 4) မသုံးခင်** local `HR` database ကို backup ယူပါ
([LOCAL-DEV-SETUP.md](LOCAL-DEV-SETUP.md) အဆင့် 6)။ DB command တွေကို project hook က Claude အတွက် block ထားလို့
backup ကို ကိုယ်တိုင် ယူရပါမယ်။ ပြီးရင် seed script ကို ပြန် run ပြီး data ကို မူလအတိုင်း ပြန်ထားနိုင်ပါတယ် (အဆင့် 5–7)။

---

## Prompt 1: ရှိပြီးသား real-system test တွေကို run ပြီး ကြည့်ရန်

```text
Run the real-system E2E tests (ui/playwright.api.config.ts) against my local HRMS.

1. Check ports 5045 (API) and 4201 (UI in API mode). Start whichever is not running:
   - API: cd api; dotnet run --project src/Apex.Hrms.Api   (wait for /health/ready = 200)
   - UI:  cd ui; npx ng serve --configuration api --port 4201
2. If the saved session (ui/playwright/.auth/real-system.json) is missing or expired,
   open the setup project headed so I can sign in by hand. Never ask me for my password.
3. Run the read-only project (real-system), headed with HRMS_E2E_SLOWMO=300.
4. Report pass/fail per test in Burmese. For each failure, look at the screenshot and
   error-context, and tell me whether it is an app bug, a test bug or an environment problem.
   For each test, also explain its business flow and the database tables it reads
   (see docs/REAL-SYSTEM-TEST-FLOWS.md), and name the matching flow in
   docs/BUSINESS-FLOW-LEARNING-GUIDE.md (Flow 1-8) so I can repeat it by hand.
5. Open this run's HTML report on 127.0.0.1. Set HRMS_E2E_REPORT_ROOT=D:\HR-test-reports before
   each run; the report is in D:\HR-test-reports\<module>\<run>\report. Never delete earlier runs.
```

## Prompt 2: Module အားလုံးအတွက် flow test စစ်ပြီး ဖြည့်ရန်

Prompt တစ်ခုတည်းနဲ့ module အားလုံးကို အစဉ်လိုက် လုပ်ခိုင်းတာပါ။ Module တချို့ပဲ လုပ်ချင်ရင် `Only do:` စာကြောင်းမှာ
module နာမည်တွေ ရေးပါ (ဥပမာ `Only do: Employees, Attendance`)။ Module အသစ် ထပ်လာရင် table ထဲ တစ်ကြောင်း ထပ်ထည့်ပါ။
Payroll နဲ့ Overtime policies ကို နောက်ဆုံးမှ လုပ်ပါ။ Paid ဖြစ်သွားရင် ပြန်ပြင်လို့ မရလို့ run တိုင်း seed ပြန် run ရပါမယ်။
Real system ပေါ်မှာ run လို့ရတဲ့ scenario id အားလုံးကို ဖုံးခိုင်းထားလို့ test ရာနဲ့ချီ ရေးရနိုင်ပါတယ်
(2026-12-17 မှာ ~386/713 ပဲ ဖုံးထားပါသေးတယ်)။ အချိန်ကြာမှာမို့ `Only do:` နဲ့ module ၂–၃ ခုစီ ခွဲလုပ်တာ ပိုကောင်းပါတယ်။
Feature အသစ်တွေကို အရင်ဖုံးချင်ရင် `Only do: Employees, Attendance, Payroll` နဲ့ စပါ။

```text
Review and extend the real-system flow tests for every module below, one module at a time,
in this order. ui/e2e-api/leave.flow.spec.ts is the reference style.

Only do: all modules

| #  | Module              | Flow spec (ui/e2e-api/)     | Mock spec (ui/e2e/)                     | Scenarios (docs/E2E-TEST-SCENARIOS.md) |
| -- | ------------------- | --------------------------- | --------------------------------------- | -------------------------------------- |
| 1  | Sign-in and session | sign-in.flow.spec.ts        | auth                                    | 8                                      |
| 2  | Organization        | organization.flow.spec.ts   | organization, companies-workspace       | 2                                      |
| 3  | Employees           | employees.flow.spec.ts      | employees, employee-background          | 3                                      |
| 4  | Attendance          | attendance.flow.spec.ts     | attendance, shift-rotation              | 9                                      |
| 5  | Leave setup         | leave-setup.flow.spec.ts    | leave                                   | 4.1                                    |
| 6  | Leave               | leave.flow.spec.ts          | leave                                   | 4.2-4.4                                |
| 7  | Recruitment         | recruitment.flow.spec.ts    | recruitment                             | 10                                     |
| 8  | Do-not-rehire       | do-not-rehire.flow.spec.ts  | (feature code only)                     | 16                                     |
| 9  | Grievances          | grievances.flow.spec.ts     | grievance-*                             | 18                                     |
| 10 | Performance / KPI   | performance.flow.spec.ts    | kpi-setup, kpi-workflow, kpi-insights   | 17                                     |
| 11 | Settings            | settings.flow.spec.ts       | settings                                | 11                                     |
| 12 | Excel               | excel.flow.spec.ts          | excel                                   | 13                                     |
| 13 | Dashboard           | dashboard.flow.spec.ts      | dashboard                               | 12                                     |
| 14 | Printing            | printing.flow.spec.ts       | print                                   | 15                                     |
| 15 | Cross-module        | cross-module.flow.spec.ts   | (feature code only)                     | 5                                      |
| 16 | Overtime policies   | overtime-policy.flow.spec.ts | overtime-policy                         | 14 (PAY-44..58)                        |
| 17 | Fines               | fines.flow.spec.ts          | fines                                   | 19                                     |
| 18 | Announcements       | announcements.flow.spec.ts  | (feature code only)                     | 20                                     |
| 19 | Payroll (last)      | payroll.flow.spec.ts, payroll-items.flow.spec.ts | payroll                 | 14 (except PAY-44..58)                 |

Before the first write run, remind me to back up the local HR database and wait for my OK.
Start the API (5045) and UI in API mode (4201) if they are not running, as in Prompt 1.

For each module:
1. Read its flow spec, mock spec, feature code, scenario section and its flow in
   docs/BUSINESS-FLOW-LEARNING-GUIDE.md (the user steps and roles the test should follow).
   Tell me which scenario ids the flow spec already covers and which are missing.
   A scenario counts as covered only when a test checks its expected result and names
   its id in the test title or a comment.
2. Cover every scenario id in the module's section that can run on the real system,
   including the newest rows (see the dated notes under "Scenario counts" at the top of
   docs/E2E-TEST-SCENARIOS.md).
   Skip only ids that cannot run there: mock-only simulation, phone-only layout, a
   browser dialog Playwright cannot check, or data the seed does not have. List each
   skipped id with its reason. Add only the missing tests; do not rewrite passing ones.
   Group related ids into one test where the steps follow each other. If the flow spec
   does not exist yet, create it.
3. Rules for every test:
   - Project real-system-write. Reuse ui/e2e-api/helpers.ts.
   - Call requireWrites(); runs only with HRMS_E2E_ALLOW_WRITES=1, local URL only.
   - Pass the scenario id to flow('<ID>', '...') and list its tables and views under that
     id in ui/e2e-api/db-tables.ts (FLOW_DB), so the HTML report shows them.
   - Sign in once as HR Administrator using the saved session. Never ask for passwords.
   - Base selectors and messages on the mock spec and the feature code.
   - Create its own data (mark it with RUN_ID), clean up after itself (cancel/delete),
     and be able to run again without reseeding.
   - Wait for API data before clicking (use openDialog/listLoaded).
   - Sign-in tests: use a fresh browser context without the saved session. Test only what
     needs no real password (wrong password, unknown email, empty fields, returnUrl
     redirects). Never send wrong passwords for the HR Administrator account, so it is
     not locked out, and never sign out the saved session. List the rest as manual.
   - Printing tests: stub window.print and check that it was called and what the
     print-only layout contains; never open the real print dialog.
4. Run that spec alone, headed, with HRMS_E2E_SLOWMO=300 and --no-deps. Fix test bugs until
   it passes. Report app bugs to me with evidence instead of hiding them (no skips, no
   loosened assertions without telling me).
5. Update the module's section in docs/REAL-SYSTEM-TEST-FLOWS.md: business flow,
   tables written/read, and what stays in the database. If the test shows that a step in
   docs/BUSINESS-FLOW-LEARNING-GUIDE.md is wrong or missing, tell me (do not edit it).
6. Move on to the next module.

When all modules are done, run the whole real-system-write project once (--no-deps) and
give me one Burmese summary: per module, covered/total scenario ids, the ids added, the
ids skipped with reasons, pass/fail, app bugs with evidence, and what stays in the database.
Do not commit unless I ask.
```

## Prompt 3: Step by step ကြည့်ရန်

```text
Open the real-system flow tests for <MODULE> in Playwright debug mode (--debug --no-deps,
HRMS_E2E_ALLOW_WRITES=1) so I can step through each action with F10.
Tell me in Burmese what each step will show: the business rule it checks and the database
tables it writes or reads (docs/REAL-SYSTEM-TEST-FLOWS.md), and which step of the
matching flow in docs/BUSINESS-FLOW-LEARNING-GUIDE.md it automates.
```

Inspector မှာ:

| Button    | Key   | အလုပ်                          |
| --------- | ----- | ------------------------------ |
| Step over | `F10` | Action တစ်ခုပဲ လုပ်ပြီး ရပ်တယ် |
| Resume    | `F8`  | ကျန်တာကို ဆက် run တယ်          |

## Prompt 4: Release မတိုင်ခင် အားလုံး run ရန်

```text
Before release, run everything and give me one Burmese report:
1. ui: lint, format:check, test:ci, build
2. ui: Playwright mock suite (desktop)
3. api: dotnet build (zero warnings), dotnet test (unit + Integration on LocalDB)
4. Real system: read-only project, then all *.flow.spec.ts with writes enabled
   (remind me to back up the HR database first and wait for my OK)
Classify every failure (app bug / test bug / environment) with evidence.
For each flow test, list the business flow, the tables it changed and what stays in the
database afterwards (docs/REAL-SYSTEM-TEST-FLOWS.md).
List any flow in docs/BUSINESS-FLOW-LEARNING-GUIDE.md (Flow 1-8) that no flow test covers.
```

---

## ကိုယ်တိုင် run ချင်ရင် (Claude မပါဘဲ)

```powershell
# Terminal 1: API
cd d:\HR\api; dotnet run --project src/Apex.Hrms.Api

# Terminal 2: UI (API mode)
cd d:\HR\ui; npx ng serve --configuration api --port 4201

# Terminal 3: tests
cd d:\HR\ui
$env:HRMS_E2E_SLOWMO = '300'
$env:HRMS_E2E_REPORT_ROOT = 'D:\HR-test-reports'                                     # reports outside the repo
npx playwright test -c playwright.api.config.ts --project=setup --headed             # sign in once by hand
npx playwright test -c playwright.api.config.ts --project=real-system --no-deps --headed   # read-only

$env:HRMS_E2E_ALLOW_WRITES = '1'                                                     # after a backup
npx playwright test -c playwright.api.config.ts --project=real-system-write --no-deps --headed
npx playwright test -c playwright.api.config.ts --project=real-system-write --no-deps --debug  # step by step

npx playwright show-report D:\HR-test-reports\<module>\<run>\report   # e.g. employees\2026-12-17_14-05-09
```

- Run တစ်ခါစီကို module အလိုက် သီးသန့် folder ထဲ သိမ်းပါတယ်၊ အဟောင်းတွေကို မဖျက်ပါဘူး:
  `D:\HR-test-reports\<module>\<run>\report\` (HTML report) နဲ့ `...\results\` (screenshot, video, trace)။
  - `<module>`: command line မှာ spec file တစ်ခုပဲ ပေးရင် အဲဒီနာမည် (`e2e-api/employees.flow.spec.ts` → `employees`၊
    read-only → `read-only`၊ sign in → `sign-in`)၊ spec များရင် `all`။ `$env:HRMS_E2E_MODULE = 'employees'` နဲ့ ကိုယ်တိုင် ပေးလို့ရတယ်။
  - `<run>`: run စတဲ့အချိန်။ `$env:HRMS_E2E_RUN_NAME = 'prompt2-final'` set လုပ်ရင် နောက်မှာ ထပ်ပါတယ် (`2026-12-17_14-05-09_prompt2-final`)။
  - `HRMS_E2E_REPORT_ROOT` မ set ရင် `ui/test-reports/api/` (git-ignored) ထဲ သိမ်းပါတယ်။ မလိုတော့တဲ့ folder တွေကို ကိုယ်တိုင် ဖျက်ပါ။

- Login session ကို `ui/playwright/.auth/` မှာ သိမ်းပါတယ် (git-ignored)။ Login ပြန်ဝင်ချင်ရင် အဲဒီ folder ကို ဖျက်ပါ။
- Test တွေက `localhost` / `127.0.0.1` မဟုတ်တဲ့ URL ကို run ခွင့်မပြုပါဘူး။
