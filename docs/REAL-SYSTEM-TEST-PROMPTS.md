# Real-system test prompts (Claude Code)

Claude Code ကို real system (UI → API → local database) ပေါ်မှာ test လုပ်ခိုင်းဖို့ copy လုပ်ပြီး သုံးရမယ့် prompt တွေပါ။
Test တွေက `ui/e2e-api/` နဲ့ `ui/playwright.api.config.ts` မှာ ရှိပါတယ်။
Test တစ်ခုချင်းရဲ့ business flow နဲ့ ထိတဲ့ database table တွေကို [REAL-SYSTEM-TEST-FLOWS.md](REAL-SYSTEM-TEST-FLOWS.md) မှာ ကြည့်ပါ။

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
   (see docs/REAL-SYSTEM-TEST-FLOWS.md).
5. Open the HTML report (playwright-report/api) on 127.0.0.1.
```

## Prompt 2: Module အသစ်အတွက် flow test ရေးရန်

`<MODULE>` နေရာမှာ module နာမည် ထည့်ပါ (Employees, Attendance, Recruitment, Payroll ...)။
Payroll ကို နောက်ဆုံးမှ လုပ်ပါ။ Paid ဖြစ်သွားရင် ပြန်ပြင်လို့ မရလို့ run တိုင်း seed ပြန် run ရပါမယ်။

```text
Write real-system flow tests for the <MODULE> module, like ui/e2e-api/leave.flow.spec.ts.

Rules:
- File: ui/e2e-api/<module>.flow.spec.ts (project real-system-write). Reuse ui/e2e-api/helpers.ts.
- Call requireWrites(); runs only with HRMS_E2E_ALLOW_WRITES=1, local URL only.
- Pass each test's scenario id to flow('<ID>', '...') and list its tables and views under that
  id in ui/e2e-api/db-tables.ts (FLOW_DB), so the HTML report shows them.
- Sign in once as HR Administrator using the saved session. Never ask for passwords.
- Base selectors and messages on ui/e2e/<module>.spec.ts and the feature code,
  and scenario ids on docs/E2E-TEST-SCENARIOS.md.
- Each test creates its own data (mark it with RUN_ID), cleans up after itself
  (cancel/delete), and can run again without reseeding. Tell me what stays in the database.
- Cover: happy path, one rejection/validation rule, and delete-after-confirmation.
- Wait for API data before clicking (use openDialog/listLoaded).

Then run it headed with HRMS_E2E_SLOWMO=300 (--no-deps), fix test bugs until it passes,
report app bugs to me instead of hiding them, and summarise in Burmese.
Add the new tests to docs/REAL-SYSTEM-TEST-FLOWS.md: business flow, tables written/read,
and what stays in the database.
Do not commit unless I ask.
```

## Prompt 3: Step by step ကြည့်ရန်

```text
Open the real-system flow tests for <MODULE> in Playwright debug mode (--debug --no-deps,
HRMS_E2E_ALLOW_WRITES=1) so I can step through each action with F10.
Tell me in Burmese what each step will show: the business rule it checks and the database
tables it writes or reads (docs/REAL-SYSTEM-TEST-FLOWS.md).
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
npx playwright test -c playwright.api.config.ts --project=setup --headed             # sign in once by hand
npx playwright test -c playwright.api.config.ts --project=real-system --no-deps --headed   # read-only

$env:HRMS_E2E_ALLOW_WRITES = '1'                                                     # after a backup
npx playwright test -c playwright.api.config.ts --project=real-system-write --no-deps --headed
npx playwright test -c playwright.api.config.ts --project=real-system-write --no-deps --debug  # step by step

npx playwright show-report playwright-report/api
```

- Login session ကို `ui/playwright/.auth/` မှာ သိမ်းပါတယ် (git-ignored)။ Login ပြန်ဝင်ချင်ရင် အဲဒီ folder ကို ဖျက်ပါ။
- Test တွေက `localhost` / `127.0.0.1` မဟုတ်တဲ့ URL ကို run ခွင့်မပြုပါဘူး။
