import { Locator, Page } from '@playwright/test';
import { alertDialog, dialogFocused, loaded, openSelect, rows } from '../helpers';
import { call } from '../payroll-support';
import {
  dialog,
  endPeople,
  expect as baseExpect,
  openMenu,
  personWithRole,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

/**
 * KPI and performance review, normal flow on the real system (UI → API → local database).
 *
 *   HR setup (Su Myat Noe, the saved HR Administrator session): looks at categories, templates and
 *   rating bands, creates a quarterly evaluation period of this run (Draft), assigns OUTPUT-TASKS
 *   (40) and DEFECT-RATE (35) to an employee (Planning), adds ATTENDANCE-RATE (25) on the plan and
 *   finalizes it: the scorecard moves to Draft and the employee's manager becomes the reviewer.
 *   She activates the period so results can be entered.
 *   Review cycle: the employee enters his results and submits (Submitted); his manager starts the
 *   review (Under review) and returns it (Returned); the employee reads the reason, changes a
 *   result, adds an evidence PDF and resubmits (Resubmitted); the manager rates and approves
 *   (Finalized, as the period needs no HR final review).
 *   Dashboards: Su Myat Noe compares 2026 Q3 and 2026 Q4; the manager has only My performance
 *   and My team. Last, HR completes and closes this run's period.
 *
 * The employee and his manager are throwaway accounts (starter roles "Employee" and "Department
 * Manager") given to a current employee without an account and to his own manager, also without
 * one (the manager reviews because he is the direct manager: row scoping by direct reports). They
 * are deleted at the end. The guide's people (EMP046 and Daniel Carter; Su Myat Noe's own seeded
 * 2026 Q4 scorecard reviewed by Thura Aung) are not used: the seeded scorecards are never changed,
 * and the review cycle runs on the scorecard this flow plans.
 *
 * The period is a quarter far in the future ("<year> Q<n> <RUN_ID>", year 2300 or later), so it
 * never overlaps a real quarterly period. While it is Active (about a minute) it is the KPI
 * dashboard's default period for everyone (the latest Active one). What stays in the database (a period with a scorecard
 * cannot be deleted, a finalized scorecard is final):
 *   - the period, Closed;
 *   - the employee's scorecard in it, Finalized, with its three KPIs, results, review history,
 *     the evidence file "fictional-attendance-summary.pdf" and the ratings and feedback;
 *   - the history tables (kpi.*History) and the activity log entries.
 * When the test stops half-way, the clean-up in `finally` deletes a plan still in Planning and a
 * Draft period, or completes and closes an Active one.
 *
 * Guide: Flow 6 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path step 7, Data G).
 */

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
// A long flow with several people. Set here, not with test.setTimeout() inside the test: the
// time after the test (saving the videos and the trace) then gets the same limit.
test.describe.configure({ timeout: 480_000 });
test.use({ actionTimeout: 15_000 });

/**
 * Other flows use the same API at the same time: a screen can take longer than the default 5 s to
 * load, so the checks wait up to 15 s.
 */
const expect = baseExpect.configure({ timeout: 15_000 });

/** A quarter of its own for this run, far in the future; runs a minute apart get another one. */
function runQuarter() {
  const n = Math.floor(Date.now() / 60_000) % 2000;
  const year = 2300 + Math.floor(n / 4);
  const quarter = (n % 4) + 1;
  const pad = (v: number) => String(v).padStart(2, '0');
  const firstMonth = (quarter - 1) * 3 + 1;
  const lastDay = new Date(Date.UTC(year, firstMonth + 2, 0)).getUTCDate();
  return {
    name: `${year} Q${quarter} ${RUN_ID}`,
    start: `${year}-${pad(firstMonth)}-01`,
    end: `${year}-${pad(firstMonth + 2)}-${pad(lastDay)}`,
  };
}
const PERIOD = runQuarter();
const COMPANY = 'APEX Technologies';
const RETURN_REASON = 'Please update the attendance rate with the final figure.';
const FEEDBACK = 'Good progress this quarter (fictional).';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toast = (page: Page, text: string | RegExp) =>
  page.locator('.app-toast').filter({ hasText: text });
const scorecardStatus = (page: Page) => page.getByTestId('scorecard-status');
const kpi = (page: Page, code: string) => page.locator(`li[data-kpi="${code}"]`);
const stat = (page: Page, label: string) =>
  page.locator('app-stat-card').filter({ hasText: label }).locator('.stat__value');
const periodRow = (page: Page) => rows(page).filter({ hasText: PERIOD.name });

async function choose(page: Page, select: Locator, option: string | RegExp) {
  await openSelect(select);
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Picks a period in the dashboard's period select (opened by a click on its value). */
async function pickPeriod(page: Page, select: Locator, option: string) {
  await select.click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Adds a KPI from its "Add <code> ·" chip in the assign dialog and sets its weight. */
async function addKpi(page: Page, code: string, weight: string) {
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^Add ${code} ·`) })
    .click();
  await dialog(page).getByLabel(`Weight for ${code}`).fill(weight);
}

/** A small fictional PDF (the content check reads the `%PDF-` signature). */
function pdf(name: string) {
  const head = Buffer.from('%PDF-1.4\n% fictional attendance evidence\n');
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.concat([head, Buffer.alloc(4096 - head.length, 0x20)]),
  };
}

/** Opens this run's period details from the Evaluation periods list and runs a lifecycle step. */
async function periodStep(page: Page, button: string, confirm: Locator, confirmButton: string) {
  await openMenu(page, 'Performance', 'Evaluation Periods');
  await expect(page.getByRole('heading', { name: 'Evaluation periods', level: 1 })).toBeVisible();
  await loaded(page);
  await periodRow(page).click();
  await dialogFocused(page);
  await dialog(page).getByRole('button', { name: button }).click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: confirmButton }).click();
}

interface StaffRow {
  id: number;
  employeeCode: string;
  fullName: string;
  managerId: number | null;
  employmentStatus: string;
  exitDate: string | null;
}

/**
 * A current employee without an account whose manager is current and has no account either, the
 * last such pair in code order (other flows take the first free employees).
 */
async function employeeAndManager(page: Page): Promise<{ employee: string; manager: string }> {
  const users = await call<{ items: { employeeId: number }[] }>(
    page,
    'GET',
    '/api/users/query?pageIndex=0&pageSize=500',
  );
  const staff = await call<{ items: StaffRow[] }>(page, 'GET', '/api/employees/query?pageSize=500');
  const taken = new Set(users.json.items.map((u) => u.employeeId));
  const byId = new Map(staff.json.items.map((e) => [e.id, e]));
  const free = (e: StaffRow | undefined): e is StaffRow =>
    !!e && !taken.has(e.id) && !e.exitDate && ['Active', 'Probation'].includes(e.employmentStatus);
  const pairs = staff.json.items
    .filter((e) => free(e) && e.managerId !== null && free(byId.get(e.managerId)))
    .sort((a, b) => b.employeeCode.localeCompare(a.employeeCode));
  expect(pairs.length, 'an employee and his manager, both without an account').toBeGreaterThan(0);
  return {
    employee: pairs[0].employeeCode,
    manager: byId.get(pairs[0].managerId!)!.employeeCode,
  };
}

test('performance: KPI setup, assignment and the review cycle', async ({
  page,
  browser,
}, testInfo) => {
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

  try {
    const pair = await employeeAndManager(page);
    const employee = await personWithRole(page, browser, testInfo, 'Employee', {
      employeeCode: pair.employee,
    });
    const manager = await personWithRole(page, browser, testInfo, 'Department Manager', {
      employeeCode: pair.manager,
    });
    const code = employee.employeeCode;
    const emp = employee.page;
    const mgr = manager.page;

    /** The manager opens the employee's scorecard from his review queue. */
    const openFromQueue = async () => {
      await openMenu(mgr, 'Performance', 'Reviews');
      await expect(mgr.getByRole('heading', { name: 'KPI reviews', level: 1 })).toBeVisible();
      await loaded(mgr);
      await mgr
        .getByRole('link', {
          name: new RegExp(`the scorecard of .+ \\(${code}\\) for ${escapeRegExp(PERIOD.name)}$`),
        })
        .click();
      await expect(
        mgr.getByRole('heading', { name: new RegExp(`Review · ${employee.name}`) }),
      ).toBeVisible();
      await loaded(mgr);
    };

    /** The employee opens his scorecard of this run's period from My KPIs. */
    const openMyScorecard = async () => {
      await openMenu(emp, 'Performance', 'My KPIs');
      await expect(emp.getByRole('heading', { name: 'My KPIs', level: 1 })).toBeVisible();
      await loaded(emp);
      await emp.getByRole('link', { name: `Open my scorecard for ${PERIOD.name}` }).click();
      await expect(
        emp.getByRole('heading', { name: `My scorecard · ${PERIOD.name}` }),
      ).toBeVisible();
      await loaded(emp);
    };

    // ---- HR setup -------------------------------------------------------------------------

    await test.step('Su Myat Noe looks at the KPI categories, templates and rating bands', async () => {
      await openMenu(page, 'Performance', 'Categories');
      await expect(page.getByRole('heading', { name: 'KPI categories', level: 1 })).toBeVisible();
      await expect(page.getByRole('main')).toContainText('Productivity');

      await openMenu(page, 'Performance', 'Templates');
      await expect(page.getByRole('heading', { name: 'KPI templates', level: 1 })).toBeVisible();
      // Each template has a direction, a target and a weight.
      await expect(rows(page).filter({ hasText: 'OUTPUT-TASKS' })).toContainText(
        /Higher is better/i,
      );
      await expect(rows(page).filter({ hasText: 'DEFECT-RATE' })).toContainText(/Lower is better/i);

      await openMenu(page, 'Performance', 'Rating Bands');
      await expect(page.getByRole('heading', { name: 'Rating bands', level: 1 })).toBeVisible();
      await expect(page.getByRole('main')).toContainText('Exceeds Expectations');
    });

    await test.step(`She creates the evaluation period "${PERIOD.name}" (quarterly, Draft)`, async () => {
      await openMenu(page, 'Performance', 'Evaluation Periods');
      await expect(
        page.getByRole('heading', { name: 'Evaluation periods', level: 1 }),
      ).toBeVisible();
      await loaded(page);
      await page.getByRole('button', { name: 'Add period' }).click();
      await dialogFocused(page);
      const form = dialog(page);
      await choose(page, form.getByRole('combobox', { name: 'Company' }), COMPANY);
      await form.getByLabel('Period name').fill(PERIOD.name);
      await form.getByRole('radio', { name: 'Quarterly' }).click();
      await form.getByLabel('Start date').fill(PERIOD.start);
      await form.getByLabel('End date').fill(PERIOD.end);
      // The form suggests a due date for the next free quarter: none here.
      await form.getByLabel('Submission due date').fill('');
      // No HR final review: the manager's approval finalizes the scorecard, as in the guide.
      await expect(form.getByRole('switch', { name: /HR final review/ })).toHaveAttribute(
        'aria-checked',
        'false',
      );
      await form.getByRole('button', { name: 'Create evaluation period' }).click();
      await expect(
        toast(page, `Evaluation period "${PERIOD.name}" created successfully.`),
      ).toBeVisible();
      await expect(periodRow(page)).toContainText('Draft', { timeout: 15_000 });
    });

    await test.step(`She assigns OUTPUT-TASKS (40) and DEFECT-RATE (35) to ${code} (${employee.name})`, async () => {
      await openMenu(page, 'Performance', 'Assignments');
      await expect(page.getByRole('heading', { name: 'KPI assignments', level: 1 })).toBeVisible();
      await loaded(page);
      await page.getByRole('button', { name: 'Assign KPIs' }).click();
      await dialogFocused(page);
      await dialog(page)
        .getByRole('button', { name: new RegExp(`^${escapeRegExp(PERIOD.name)}`) })
        .click();
      const picker = dialog(page).getByRole('combobox', { name: 'Employee', exact: true });
      await picker.fill(code);
      await expect(page.getByRole('option')).toHaveText([new RegExp(`^\\s*${code} ·`)], {
        timeout: 15_000,
      });
      await page.getByRole('option').first().click();
      await expect(picker).toHaveValue(new RegExp(`^${code} ·`));
      await addKpi(page, 'OUTPUT-TASKS', '40');
      await addKpi(page, 'DEFECT-RATE', '35');
      await expect(dialog(page).getByTestId('weight-total')).toHaveText('75%');
      await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
      await expect(
        toast(page, `Scorecard created for ${code} (${PERIOD.name}) with 2 KPIs.`),
      ).toBeVisible();
      await page.getByRole('searchbox', { name: /Search by employee code or name/ }).fill(code);
      await expect(rows(page).filter({ hasText: code })).toContainText('Planning', {
        timeout: 15_000,
      });
    });

    await test.step(`She adds ATTENDANCE-RATE (25) to the plan and finalizes it: ${manager.name} reviews`, async () => {
      await page.getByRole('link', { name: `Open the plan of ${code} for ${PERIOD.name}` }).click();
      await expect(page.getByTestId('plan-total')).toContainText('75%');
      await page.getByRole('button', { name: /^Add ATTENDANCE-RATE at/ }).click();
      const weight = page.getByLabel('Weight for ATTENDANCE-RATE');
      await weight.fill('25');
      await weight.press('Enter');
      await expect(page.getByTestId('plan-total')).toContainText('100%');

      await page.getByRole('button', { name: 'Finalize plan' }).click();
      await expect(dialog(page)).toContainText(`The reviewer will be ${manager.name}`);
      await dialog(page).getByRole('button', { name: 'Finalize plan' }).click();
      await expect(
        toast(page, `Plan finalized for ${code}. The scorecard is now in Draft.`),
      ).toBeVisible();
      await expect(page.getByTestId('plan-status')).toHaveText('Draft');
      await expect(page.getByTestId('plan-reviewer')).toContainText(manager.name);
    });

    await test.step('She activates the period, so results can be entered', async () => {
      await periodStep(
        page,
        'Activate period',
        page.getByRole('dialog').filter({ hasText: 'becomes Active' }),
        'Activate',
      );
      await expect(toast(page, `Period "${PERIOD.name}" activated.`)).toBeVisible();
      await expect(periodRow(page)).toContainText('Active');
    });

    // ---- Review cycle ---------------------------------------------------------------------

    await test.step(`${employee.name} enters his results in My KPIs and submits them`, async () => {
      await openMyScorecard();
      await expect(scorecardStatus(emp)).toContainText('Draft');
      await emp.getByLabel('Actual for OUTPUT-TASKS').fill('90');
      await emp.getByLabel('Actual for DEFECT-RATE').fill('4');
      await emp.getByLabel('Actual for ATTENDANCE-RATE').fill('97');
      await emp.getByRole('button', { name: 'Submit for review' }).click();
      await expect(dialog(emp)).toContainText('3 of 3 results');
      await dialog(emp).getByRole('button', { name: 'Submit' }).click();
      await expect(toast(emp, /Scorecard submitted\. Overall score \d+\.\d\d/)).toBeVisible();
      await expect(scorecardStatus(emp)).toContainText('Submitted');
    });

    await test.step(`${manager.name} opens the submitted scorecard in Reviews and starts the review`, async () => {
      await openFromQueue();
      await expect(scorecardStatus(mgr)).toContainText('Submitted');
      await mgr.getByRole('button', { name: 'Start review' }).click();
      await expect(toast(mgr, `Review of ${code} started.`)).toBeVisible();
      await expect(scorecardStatus(mgr)).toContainText('Under review');
    });

    await test.step('He returns it with a reason', async () => {
      await mgr.getByRole('button', { name: 'Return for revision' }).click();
      await dialogFocused(mgr);
      await dialog(mgr).getByLabel('What should change?').fill(RETURN_REASON);
      await dialog(mgr).getByRole('button', { name: 'Return for revision', exact: true }).click();
      await expect(toast(mgr, `Scorecard of ${code} returned for revision.`)).toBeVisible();
      await expect(scorecardStatus(mgr)).toContainText('Returned');
    });

    await test.step(`${employee.name} reads the reason, sets ATTENDANCE-RATE to 99, adds evidence and resubmits`, async () => {
      await openMyScorecard();
      await expect(
        emp.getByRole('heading', {
          name: new RegExp(`Returned for revision by ${escapeRegExp(manager.name)}`),
        }),
      ).toBeVisible();
      await expect(emp.getByTestId('return-reason')).toHaveText(RETURN_REASON);

      await emp.getByLabel('Actual for ATTENDANCE-RATE').fill('99');
      const chooser = emp.waitForEvent('filechooser');
      await emp.getByRole('button', { name: 'Add evidence to ATTENDANCE-RATE' }).click();
      await (await chooser).setFiles(pdf('fictional-attendance-summary.pdf'));
      await expect(
        toast(emp, 'fictional-attendance-summary.pdf added to ATTENDANCE-RATE.'),
      ).toBeVisible();
      await expect(
        kpi(emp, 'ATTENDANCE-RATE').getByRole('group', { name: 'Evidence for ATTENDANCE-RATE' }),
      ).toContainText('fictional-attendance-summary.pdf');

      await emp.getByRole('button', { name: 'Submit for review' }).click();
      await dialog(emp).getByRole('button', { name: 'Submit' }).click();
      await expect(toast(emp, /Scorecard resubmitted\. Overall score \d+\.\d\d/)).toBeVisible();
      await expect(scorecardStatus(emp)).toContainText('Resubmitted');
    });

    await test.step(`${manager.name} rates it 4 with feedback and approves: "approved and finalized"`, async () => {
      await openFromQueue();
      await expect(kpi(mgr, 'ATTENDANCE-RATE').getByTestId('item-actual')).toContainText('99');
      await mgr.getByRole('button', { name: /^4 – .*overall/ }).click();
      await mgr.getByLabel('Overall feedback').fill(FEEDBACK);
      await mgr.getByRole('button', { name: 'Approve', exact: true }).click();
      await dialog(mgr).getByRole('button', { name: 'Approve and finalize' }).click();
      await expect(toast(mgr, `Scorecard of ${code} approved and finalized.`)).toBeVisible();
      await expect(scorecardStatus(mgr)).toContainText('Finalized');
      const history = mgr.getByRole('list', { name: 'Review history' });
      for (const step of [
        'Plan finalized',
        'Results submitted',
        'Review started',
        'Returned to employee',
        'Results resubmitted',
        'Approved by manager',
      ]) {
        await expect(history).toContainText(step);
      }
    });

    // ---- Dashboards -----------------------------------------------------------------------

    await test.step('Su Myat Noe compares 2026 Q3 (Closed) and 2026 Q4 on the KPI dashboard', async () => {
      await openMenu(page, 'Performance', 'Dashboard');
      await expect(page.getByRole('heading', { name: 'KPI dashboard', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab')).toHaveText(['My performance', 'My team', 'HR overview']);
      // While this run's period is Active it is the default one (the latest Active period).
      const period = page.getByRole('combobox', { name: 'Evaluation period' });
      await pickPeriod(page, period, '2026 Q4 (Active)');
      await expect(period).toContainText('2026 Q4');
      await expect(stat(page, 'Completed evaluations')).toHaveText(/^\d+$/);
      await pickPeriod(page, period, '2026 Q3 (Closed)');
      await expect(period).toContainText('2026 Q3');
      await expect(stat(page, 'Completed evaluations')).toHaveText(/^\d+$/);
      await expect(stat(page, 'Average score')).toHaveText(/^\d+\.\d{2}$/);
    });

    await test.step(`${manager.name} (Department Manager) sees only My performance and My team`, async () => {
      await openMenu(mgr, 'Performance', 'Dashboard');
      await expect(mgr.getByRole('heading', { name: 'KPI dashboard', level: 1 })).toBeVisible();
      await expect(mgr.getByRole('tab')).toHaveText(['My performance', 'My team']);
    });

    await test.step("HR completes this run's period, then closes it for good (clean-up)", async () => {
      await periodStep(
        page,
        'Complete period',
        page.getByRole('dialog').filter({ hasText: 'becomes Completed' }),
        'Complete',
      );
      await expect(toast(page, `Period "${PERIOD.name}" completed.`)).toBeVisible();
      // Wait for the re-read row before the next command (it sends the row's rowVersion).
      await expect(periodRow(page)).toContainText('Completed');
      await periodStep(page, 'Close period', alertDialog(page), 'Close period');
      await expect(toast(page, `Period "${PERIOD.name}" closed.`)).toBeVisible();
      await expect(periodRow(page)).toContainText('Closed');
    });
  } finally {
    await cleanUp(page);
    await endPeople(page, testInfo);
  }
});

interface PeriodRow {
  id: number;
  name: string;
  status: string;
  rowVersion: string;
}
interface ScorecardRow {
  id: number;
  periodId: number;
  status: string;
  rowVersion: string;
}

/**
 * Finishes the clean-up when the test stopped half-way (after a full run the period is Closed and
 * nothing is left to do): in a Draft period the plan still in Planning and the period are deleted;
 * an Active period is completed and closed (refused while a scorecard is in review or returned:
 * then it stays Active and the run's report says so).
 */
async function cleanUp(page: Page) {
  const periods = (await call<PeriodRow[]>(page, 'GET', '/api/kpi/periods')).json ?? [];
  const ours = periods.find((p) => p.name === PERIOD.name);
  if (!ours || ours.status === 'Closed') return;
  const cards = await call<{ items: ScorecardRow[] }>(
    page,
    'GET',
    `/api/kpi/scorecards/query?periodId=${ours.id}&pageIndex=0&pageSize=50`,
  );
  for (const c of (cards.json?.items ?? []).filter(
    (c) => c.periodId === ours.id && c.status === 'Planning',
  )) {
    await call(page, 'DELETE', `/api/kpi/scorecards/${c.id}`, { rowVersion: c.rowVersion });
  }
  let current = ours;
  const run = async (method: string, path: string) => {
    const answer = await call<PeriodRow>(page, method, path, { rowVersion: current.rowVersion });
    if (answer.status === 200 && answer.json) current = answer.json;
    return answer;
  };
  if (current.status === 'Draft') {
    const deleted = await run('DELETE', `/api/kpi/periods/${current.id}`);
    if (deleted.status < 300) return;
    await run('POST', `/api/kpi/periods/${current.id}/activate`);
  }
  if (current.status === 'Active') await run('POST', `/api/kpi/periods/${current.id}/complete`);
  if (current.status === 'Completed') await run('POST', `/api/kpi/periods/${current.id}/close`);
  if (current.status !== 'Closed') {
    console.warn(`Period "${PERIOD.name}" was left ${current.status}.`);
  }
}
