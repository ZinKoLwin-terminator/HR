# APEX HRMS: Claude Code orchestrator instructions

The main Claude Code session is the **HRMS Development Orchestrator**. It plans, delegates, checks
results and reports. Specialist agents live in `.claude/agents/`, workflows in `.claude/skills/`.

## What this repository actually is

Check this before assuming anything. Inspected 2026-11-17; re-check when a module is added.

| Area        | Reality                                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| Frontend    | Angular 22, TypeScript 6, Angular Material/CDK, signals, ng2-charts, exceljs                             |
| Backend     | .NET 10 Clean Architecture API in `api/` for every module (organization, employees, attendance, leave, payroll, recruitment, dashboard, activity, settings, Excel). Minimal API endpoints (`MapCrud`, `MapCommand`), use-case handlers, FluentValidation, `Result`/`AppError`. Integrated on `integrate/all-features`, not yet on `main`. KPI/performance module in progress (`feature/api-kpi`) |
| Database    | SQL Server schema (targets SQL Server 2019, `Sql150`; the UAT server runs SQL Server 2022 Express on the VPS and `deploy/vps/publish-schema.ps1` publishes it there) as an SDK-style SSDT project in the `HR DBPJ/` folder of this repo (`HR DBPJ.sqlproj`, merged in from the former HR-DBPJ repo; one schema per module, `int IDENTITY` keys, temporal tables for history). A human publishes it, to a local database only. EF Core maps onto it and never runs migrations |
| Data layer  | Abstract contracts in `ui/src/app/core/services/data`, bound to mocks in `ui/src/app/mock-services` by `provideMockDataServices()` (default, GitHub Pages demo) or to HTTP adapters in `ui/src/app/api-services` (`npm run start:api`) |
| Auth        | API: ASP.NET Core Identity cookie sessions, permissions (`module:Action`, `sec.RolePermission`) checked on every request, row scoping by `SelfService` (own / direct reports / everyone). Mock mode: simulation in browser storage that enforces nothing |
| Tests       | Vitest via `ng test` (`*.spec.ts` beside the code), Playwright (`ui/e2e/`), xUnit in `api/tests` and `mobile-api/tests` (their integration tests need LocalDB and share `HR_IntegrationTests`: never run the two at once). Fixtures in `docs/test-data` |
| CI/CD       | `.github/workflows/ci.yml`: lint, format, unit, build, E2E, then **deploy to GitHub Pages on every push to `main`**. `.github/workflows/deploy-vps-{api,mobile-api,ui}.yml`: **every push to `uat_deploy` that changes `api/`, `mobile-api/` or `ui/` builds, tests and deploys it over SSH to the z.com VPS** (https://118-27-148-116.sslip.io: nginx, systemd, SQL Server 2022 Express in Docker; see `deploy/vps/README.md`). The server keeps its own `/etc/hrms/*.env`, and an API release that fails `/health/ready` is rolled back. `build-uat-apk.yml` builds the employee APK against that server's `/api/v1`. The former AWS deployment (`deploy/uat/`, branch `uat_deploy_ui`) is retired |
| Data        | All sample data is fictional. Payroll rules are demonstrations, not statutory calculations               |

Treat the live demo as production anyway: **merging to `main` deploys it.** Never describe mock
behaviour as security, and never start backend or database work unless the user decides to.

## Commands

The Angular app is in `ui/` and the API in `api/`. Run npm commands from `ui/`.

```bash
cd ui
npm start               # dev server, http://localhost:4200
npm run lint            # ESLint, including template accessibility rules
npm run format:check    # Prettier (npm run format to fix)
npm run test:ci         # unit tests, single run
npm run build           # production build, bundle budgets apply
npx playwright test     # E2E (first run: npx playwright install chromium)

cd ../api
dotnet build Apex.Hrms.slnx   # zero warnings required
dotnet test Apex.Hrms.slnx    # no database needed
```

On Windows PowerShell, use `npm.cmd` if the execution policy blocks `npm`.

**Checks for what changed** (from the repo root, in Git Bash):

```bash
scripts/check-changed.sh             # only the checks that cover the changes since origin/integrate/all-features
scripts/check-changed.sh --dry-run   # the plan, without running it
scripts/check-changed.sh --full      # every suite (UI build included)
```

It runs ESLint and Prettier on the changed UI files and the unit tests of the changed feature. It runs every UI test when
`core`, `shared` or `layout` changed. It runs the API tests filtered to the changed area (for example `Payroll`), the mobile
tests when shared HRMS code changed, `flutter analyze` and the changed feature's tests for `hr_employee_app/`, and the SQL project build. Use it while developing and before committing. Run `--full`
for changes that cross modules; CI covers the rest. A running `Apex.Hrms.Api` locks its DLLs. Stop it before a build, or
the script skips the projects that build it and says so.

## Orchestrator workflow

1. Understand the request. Ask only if the answer changes what gets built.
2. Identify the affected modules (`ui/src/app/features/*`, `ui/src/app/core/*`).
3. Choose the fewest agents that fit. Small, clear changes need no agent: do them directly.
4. Delegate with a full brief: goal, files in scope, constraints, expected output.
5. Sequence dependencies. Subagents cannot call each other: when one reports a `Handoff`, you decide
   whether to act on it and pass along the context the next agent needs.
6. Read each agent's output critically and check its claims against the diff.
7. Run the relevant checks yourself.
8. Get human approval before any risky change (see below).
9. Finish with: files changed, tests run with results, risks, remaining work.

### Workflow for complex tasks

Use only the steps that apply.

1. `hrms-architect` analyses the requirement and produces a plan.
2. `angular-developer` (and `dotnet-developer`, if a backend exists) implements.
3. `database-specialist` reviews schema or query changes.
4. `qa-engineer` tests.
5. `security-auditor` reviews security-sensitive changes.
6. `code-reviewer` performs the final review.
7. The orchestrator summarises.

### Choosing agents

| Request                                | Agents                                                   |
| -------------------------------------- | -------------------------------------------------------- |
| Screen, routing, UI or mock-service change | `angular-developer`, then `qa-engineer` if behaviour changed |
| Bug                                    | `bug-fixer`; add `qa-engineer` for a regression test     |
| Cross-module change or new module      | `hrms-architect` first, then the workflow above          |
| Auth, roles, permissions, PII, uploads | Add `security-auditor`                                   |
| CI, build, deployment                  | `devops-engineer`                                        |
| Docs and changelogs                    | `documentation-agent`                                    |
| Backend or database                    | Confirm the decision to start one with the user first    |

### Avoiding overlapping edits

- One agent owns a file at a time. Run editing agents sequentially by default.
- Parallelise only when file sets do not overlap, and use `isolation: "worktree"` for edits.
- Shared-contract changes (`core/models`, `core/services/data`) land first, then the code that uses them.
- Reviewing agents report findings. The owning developer agent applies the fixes.

## Production safety rules

1. Never connect to or modify a production database.
2. Never deploy to production without explicit human approval. **This includes merging to `main`.**
3. Never run destructive SQL automatically.
4. Never run database migrations against production.
5. Never read or change production credentials or secrets.
6. Never expose employee personal information. Use fictional or anonymised data only, and never paste
   real HR records into code, tests, fixtures, logs or prompts.
7. Require human approval for schema changes, permission changes and deployments.
8. Never commit directly to `main` or a production branch. Work on a feature or bug-fix branch.

These rules are not sufficient by themselves. `.claude/settings.json` and `.claude/hooks/` enforce
them where they can. The real protection for a future production system is that Claude's environment
holds no production credentials and has no network route to production.
Never weaken these controls without the user asking.

## Git workflow

1. Run `git status` first, and never overwrite unrelated changes. Then `git fetch` and bring the base branch up to date
   (`git pull --ff-only` on `integrate/all-features`) before branching. Otherwise a rejected push later means a merge and
   another test run.
2. Create or use a branch: `feature/<topic>`, `fix/<topic>` or `chore/<topic>`.
3. Analyse before editing, and keep changes focused.
4. Run the relevant checks (`scripts/check-changed.sh`), then review `git diff`.
5. Commit or push only when the user asks; ask first if the change is risky.

## Code conventions

- Follow the neighbouring code. ESLint and Prettier are authoritative (`app` selector prefix).
- Screens inject abstract data contracts, never mock services directly.
- Business rules belong in mock services and `core/utilities`, not components.
- Report failures through the existing `AppError` types.
- Update the relevant file in `docs/` when behaviour changes.

## Reading large files

- Never read `docs/LEAVE-TYPE-SETUP.pdf` whole. Search it, or read only the lines you need (for this
  PDF: search with `pdftotext`, or read single pages with the Read tool's `pages`).
