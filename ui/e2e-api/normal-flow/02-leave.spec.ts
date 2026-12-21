/**
 * Flow 2 on the real system: applying for leave and approving it (normal flow).
 *
 * Su Myat Noe (HR Administrator, the saved session) checks the leave types, the grade-based
 * policies and the balances, adds a company holiday on 2027-03-03, then applies for EMP006 Hnin
 * Ei Phyu's 2027 annual leave, 2027-03-01 to 2027-03-05: Draft -> Submitted (Waiting) ->
 * Approved. The holiday is not counted (4 days, not 5) and the days come off the 2027 balance,
 * the year the leave starts; 2026 does not change. A second request goes Submitted -> Rejected,
 * and the leave calendar shows the approved leave. Last she cancels the approved leave (it has
 * not started yet), which gives the 4 days back.
 *
 * Only Su Myat Noe acts in this flow, so no throwaway account is made.
 *
 * Differences from the guide and the mock flow on the real system:
 *  - Taken days are compared with the figures before the flow (earlier runs leave cancelled
 *    requests behind), not with fixed numbers.
 *  - The holiday is "Test Holiday NF02 <tag>" and the reasons carry "NF02" and the run id, so
 *    leftovers of an interrupted run can be found and removed.
 *  - Submitted leave can never be deleted. The approved leave is cancelled at the end (the
 *    guide: approved leave that has not started can be cancelled), so Hnin Ei Phyu's 2027
 *    balance ends where it started.
 *
 * What it leaves in the database: Hnin Ei Phyu's two 2027 applications, the annual leave
 * Cancelled and the casual leave Rejected (reasons "... (NF02 <run id>)"), their temporal history
 * (lve.LeaveApplicationHistory), and the activity log. The holiday is deleted at the end (and at
 * the start, for an interrupted run, which also cancels a waiting or approved request it left).
 *
 * Guide: Flow 2
 */
import { Locator, Page } from '@playwright/test';
import { alertDialog, commandSent, dialogFocused, loaded } from '../helpers';
import { call, Versioned } from '../payroll-support';
import { SESSION_FILE } from '../session';
import {
  dialog,
  expect as baseExpect,
  openMenu,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
// Set here, not with test.setTimeout() inside the test: the time after the test (saving the
// videos and the trace) then gets the same limit.
test.describe.configure({ timeout: 360_000 });
test.use({ actionTimeout: 15_000 });

/** Screens load from the API: the checks wait up to 15 s. */
const expect = baseExpect.configure({ timeout: 15_000 });

/** Marks the flow's records: "NF02" finds leftovers of earlier runs, the run id this run's. */
const MARK = 'NF02';
const TAG = RUN_ID.slice(-5);
const HOLIDAY = `Test Holiday ${MARK} ${TAG}`;
const HNIN = { code: 'EMP006', name: 'Hnin Ei Phyu', option: 'Hnin Ei Phyu (EMP006)' };
const ANNUAL_REASON = `Family trip (${MARK} ${RUN_ID})`;
const CASUAL_REASON = `Personal errand (${MARK} ${RUN_ID})`;
const REJECT_REASON = `The team is short that week (${MARK})`;

interface Application extends Versioned {
  applicationNo: string;
  status: string;
  startDate: string | null;
  reason: string | null;
}

const appRows = (page: Page) => page.locator('tr.app-row');
const balRows = (page: Page) => page.locator('tr.bal-row');
const panel = (page: Page) => page.locator('section.panel');

/**
 * Chooses an option of a Material select inside `scope`. It is opened by its arrow end (a centred
 * click can land on the floating label) and again until its list opens: a select does not open
 * while its options are still loading from the API.
 */
async function choose(page: Page, scope: Locator | Page, name: string, option: string | RegExp) {
  const select = scope.getByRole('combobox', { name, exact: true });
  await select.waitFor();
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) {
      const box = await select.boundingBox();
      if (!box) throw new Error(`${name} is not visible`);
      await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
    }
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Clicks a button that opens a dialog, again if the screen was not ready for the first click. */
async function openDialogBy(page: Page, button: Locator) {
  await expect(async () => {
    if (!(await dialog(page).isVisible())) await button.click();
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await dialogFocused(page);
}

/** Leave Balances, for a year (the list answers again for the new year before it changes). */
async function openBalances(page: Page, year: number) {
  await openMenu(page, 'Leave Management', 'Leave Balances');
  await loaded(page);
  await expect(balRows(page).first()).toBeVisible();
  if (year !== new Date().getFullYear()) {
    const answer = page.waitForResponse(
      (r) => r.url().includes('/api/leave/balances') && r.url().includes(`year=${year}`),
    );
    // The balance year is a Material select in the list toolbar.
    await choose(page, page, 'Year', String(year));
    await answer;
    await loaded(page);
  }
}

/** Searches the balances list for one employee. */
async function findBalance(page: Page, code: string) {
  await page.getByRole('searchbox', { name: /Search by employee name/ }).fill(code);
  await expect(balRows(page)).toHaveCount(1);
  await expect(balRows(page).first()).toContainText(code);
}

/** The Annual leave days taken in the employee's balance details (the list shows one row). */
async function annualTaken(page: Page): Promise<number> {
  await balRows(page).first().click();
  const figures = dialog(page)
    .locator('.card', { hasText: /Annual leave/i })
    .locator('dd');
  await expect(figures.nth(1)).toBeVisible();
  const taken = Number((await figures.nth(1).innerText()).trim());
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  return taken;
}

/** Checks the employee's annual entitlement in the balances list. */
async function expectAnnualEntitlement(page: Page, code: string, days: number) {
  await findBalance(page, code);
  await expect(balRows(page).first()).toContainText(
    new RegExp(`Annual: [\\d.]+ of ${days} days left`),
  );
}

/** The applications list on All dates (it opens on today's leave for approvers). */
async function showAllLeaveDates(page: Page) {
  await loaded(page);
  const dates = page.getByRole('combobox', { name: 'Leave dates' });
  if ((await dates.innerText()).trim() !== 'All dates') {
    await choose(page, page, 'Leave dates', 'All dates');
    await expect(dates).toHaveText('All dates');
  }
}

/** Opens a waiting request in the approvals queue, found by its number. */
async function review(page: Page, applicationNo: string) {
  await openMenu(page, 'Leave Management', 'Leave Approvals');
  await loaded(page);
  await page.getByRole('searchbox', { name: /Search by name/ }).fill(applicationNo);
  const card = page.locator('button.q', { hasText: HNIN.name });
  await expect(card).toHaveCount(1);
  await card.click();
  await expect(panel(page).locator('.p-head__name')).toHaveText(HNIN.name);
  await expect(panel(page)).toContainText(applicationNo);
}

/** Decides the request in the review panel and waits until the decision has reached the API. */
async function decide(page: Page, decision: 'Approve' | 'Reject', message: string) {
  const sent = commandSent(page, decision.toLowerCase());
  await panel(page).getByRole('button', { name: decision, exact: true }).click();
  await expect(page.getByText(message)).toBeVisible();
  // The decision is sent when the Undo window of the message has passed.
  expect((await sent).ok(), `the ${decision} command succeeds`).toBe(true);
}

/** Applications of this flow (any run), by the mark in their reason. */
async function applicationsOfFlow(page: Page): Promise<Application[]> {
  const found = await call<{ items: Application[] }>(
    page,
    'GET',
    `/api/leave-applications/query?search=${encodeURIComponent(`${MARK} RS-`)}&pageSize=100`,
  );
  return (found.json?.items ?? []).filter((a) => a.reason?.includes(`(${MARK} RS-`));
}

/**
 * Deletes this flow's drafts, cancels its waiting and approved (future) requests, and deletes its
 * holidays, so leftovers of an interrupted run go too. Decided requests stay as the record.
 */
async function cleanUp(page: Page) {
  const today = new Date().toISOString().slice(0, 10);
  for (const a of await applicationsOfFlow(page)) {
    if (a.status === 'Draft') {
      const gone = await call(page, 'DELETE', `/api/leave-applications/${a.id}`, {
        rowVersion: a.rowVersion,
      });
      expect(gone.status, `delete draft ${a.applicationNo}: ${gone.text}`).toBeLessThan(300);
    } else if (
      a.status === 'Submitted' ||
      (a.status === 'Approved' && (a.startDate ?? '') > today)
    ) {
      const cancelled = await call(page, 'POST', `/api/leave-applications/${a.id}/cancel`, {
        rowVersion: a.rowVersion,
        remarks: `${MARK} ${RUN_ID} clean-up`,
      });
      expect(cancelled.status, `cancel ${a.applicationNo}: ${cancelled.text}`).toBe(200);
    }
  }
  const holidays = await call<(Versioned & { name: string })[]>(page, 'GET', '/api/holidays');
  for (const h of (holidays.json ?? []).filter((h) => h.name.startsWith(`Test Holiday ${MARK} `))) {
    const gone = await call(page, 'DELETE', `/api/holidays/${h.id}`, { rowVersion: h.rowVersion });
    expect(gone.status, `delete holiday ${h.name}: ${gone.text}`).toBeLessThan(300);
  }
}

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  const context = await browser.newContext({
    storageState: SESSION_FILE,
    baseURL: testInfo.project.use.baseURL,
  });
  const page = await context.newPage();
  try {
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
    await page.goto('/dashboard');
    await cleanUp(page);
  } finally {
    await context.close();
  }
});

test('Flow 2: leave application and approval', async ({ page }) => {
  const thisYear = new Date().getFullYear();
  let taken2026 = 0;
  let taken2027 = 0;
  let applicationNo = '';

  await test.step('Su Myat Noe opens the app (her saved session)', async () => {
    await page.goto('/dashboard');
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  });

  await test.step('Preconditions: leftovers of an interrupted run are removed', async () => {
    await cleanUp(page);
  });

  await test.step('She looks at the 7 leave types and the leave policies by grade', async () => {
    await openMenu(page, 'Leave Management', 'Leave Types');
    await loaded(page);
    const types = page.locator('tr.type-row');
    await expect(types).toHaveCount(7);
    for (const name of [
      'Annual',
      'Casual',
      'Medical',
      'Maternity',
      'Paternity',
      'Unpaid',
      'Compassionate',
    ]) {
      await expect(types.filter({ hasText: name })).toHaveCount(1);
    }
    await openMenu(page, 'Leave Management', 'Leave Policies');
    await loaded(page);
    const policies = page.locator('tr.policy-row');
    await expect(policies.first()).toBeVisible();
    await expect(policies.filter({ hasText: 'standard (after 3 months)' })).toHaveCount(1);
  });

  await test.step('She checks annual leave balances: EMP056 15 days, EMP005 23 (G6: 18, and 5 carried from last year), EMP058 6 (intern)', async () => {
    await openBalances(page, thisYear);
    await expectAnnualEntitlement(page, 'EMP056', 15);
    await expectAnnualEntitlement(page, 'EMP005', 23);
    await expectAnnualEntitlement(page, 'EMP058', 6);
    // Hnin Ei Phyu's annual leave taken so far, this year and in 2027, to compare later.
    await findBalance(page, HNIN.code);
    taken2026 = await annualTaken(page);
    await openBalances(page, 2027);
    await findBalance(page, HNIN.code);
    taken2027 = await annualTaken(page);
  });

  await test.step(`She adds ${HOLIDAY} on 2027-03-03 to the holiday calendar`, async () => {
    await openMenu(page, 'Attendance', 'Holiday Calendar');
    await loaded(page);
    await openDialogBy(page, page.getByRole('button', { name: 'Add holiday' }));
    await dialog(page).getByLabel('Holiday name').fill(HOLIDAY);
    await dialog(page)
      .getByRole('radio', { name: /Company holiday/ })
      .check();
    await dialog(page).locator('#holiday-start').fill('2027-03-03');
    await dialog(page).getByRole('button', { name: 'Create holiday' }).click();
    await expect(page.getByText(`Holiday "${HOLIDAY}" created successfully.`)).toBeVisible();
  });

  await test.step('She starts a leave application for Hnin Ei Phyu: Maternity is offered, Paternity is not', async () => {
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await loaded(page);
    await openDialogBy(page, page.getByRole('button', { name: 'Apply for leave' }));
    await choose(page, dialog(page), 'Employee', HNIN.option);
    await expect(dialog(page).getByRole('radio', { name: /^Maternity leave/i })).toBeEnabled();
    await expect(dialog(page).getByRole('radio', { name: /^Paternity leave/i })).toBeDisabled();
  });

  await test.step('She chooses Annual leave 2027-03-01 to 2027-03-05: 4 days (the holiday is skipped), saves and submits', async () => {
    await dialog(page)
      .getByRole('radio', { name: /^Annual leave/i })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-03-01');
    await dialog(page).getByLabel('Last day').fill('2027-03-05');
    await expect(dialog(page).locator('.summary strong')).toHaveText('4');
    await dialog(page).getByLabel('Reason').fill(ANNUAL_REASON);
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    const saved = page.getByText(/LV-\d{4}-\d{4} saved as a draft\./);
    await expect(saved).toBeVisible();
    applicationNo = /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0];

    // The list opens on today's leave for approvers: All dates shows the 2027 request.
    await showAllLeaveDates(page);
    await page.getByRole('searchbox', { name: /Search by name/ }).fill(applicationNo);
    await expect(appRows(page)).toHaveCount(1);
    await expect(appRows(page).first()).toContainText(applicationNo);
    await expect(appRows(page).first()).toContainText('Draft');

    await appRows(page).first().click();
    await expect(dialog(page)).toContainText(applicationNo);
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Submit', exact: true }).click();
    await dialog(page)
      .filter({ hasText: 'Submit for approval?' })
      .getByRole('button', { name: 'Submit', exact: true })
      .click();
    await expect(page.getByText(`${applicationNo} submitted for approval.`)).toBeVisible();
    await expect(appRows(page).first()).toContainText('Waiting');
  });

  await test.step('On Leave Approvals she approves it with the remark OK: status Approved', async () => {
    await review(page, applicationNo);
    await panel(page).getByPlaceholder('Shown to the employee').fill('OK');
    await decide(page, 'Approve', `Annual Leave for ${HNIN.name} approved.`);

    await page.getByRole('button', { name: /^Decision history/ }).click();
    await page.getByRole('searchbox', { name: /Search by name/ }).fill(applicationNo);
    const decided = page.locator('tr.h-row').filter({ hasText: HNIN.name });
    await expect(decided).toHaveCount(1);
    await expect(decided).toContainText('Approved');
    await expect(decided).toContainText('OK');
  });

  await test.step('Leave Balances: 2026 annual is unchanged; 2027 annual shows 4 more days taken', async () => {
    await openBalances(page, thisYear);
    await findBalance(page, HNIN.code);
    expect(await annualTaken(page)).toBe(taken2026);
    await openBalances(page, 2027);
    await findBalance(page, HNIN.code);
    await expect.poll(() => annualTaken(page), { timeout: 15_000 }).toBe(taken2027 + 4);
  });

  await test.step('Hnin Ei Phyu’s profile: the leave is in her Leave history and the 2027 balance is lower', async () => {
    await openMenu(page, 'Employees', 'Employee List');
    await page.getByRole('searchbox', { name: /Search by employee code/ }).fill(HNIN.code);
    await expect(page.locator('tr.emp-row')).toHaveCount(1);
    await page.locator('tr.emp-row').first().getByRole('link', { name: HNIN.name }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HNIN.name);
    await page.getByRole('tab', { name: /^Leave/ }).click();
    await loaded(page);
    const history = page.getByRole('table', { name: 'Leave applications' });
    await expect(history.locator('tbody tr').filter({ hasText: applicationNo })).toContainText(
      'Approved',
    );
    await choose(page, page, 'Balance year', '2027');
    await expect(page.getByRole('heading', { name: 'Leave balances · 2027' })).toBeVisible();
    await expect(
      page.getByRole('img', { name: new RegExp(`^Annual leave: ${taken2027 + 4} taken`, 'i') }),
    ).toBeVisible();
  });

  await test.step('She submits a second request and rejects it with a reason: status Rejected', async () => {
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await loaded(page);
    await openDialogBy(page, page.getByRole('button', { name: 'Apply for leave' }));
    await choose(page, dialog(page), 'Employee', HNIN.option);
    await dialog(page)
      .getByRole('radio', { name: /^Casual leave/i })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-04-05');
    await dialog(page).getByLabel('Last day').fill('2027-04-06');
    await dialog(page).getByLabel('Reason').fill(CASUAL_REASON);
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    const submitted = page.getByText(/LV-\d{4}-\d{4} submitted for approval\./);
    await expect(submitted).toBeVisible();
    const second = /LV-\d{4}-\d{4}/.exec(await submitted.innerText())![0];

    await review(page, second);
    await panel(page).getByPlaceholder('Shown to the employee').fill(REJECT_REASON);
    await decide(page, 'Reject', `Casual Leave for ${HNIN.name} rejected.`);

    await page.getByRole('button', { name: /^Decision history/ }).click();
    await page.getByRole('searchbox', { name: /Search by name/ }).fill(second);
    const decided = page.locator('tr.h-row').filter({ hasText: REJECT_REASON });
    await expect(decided).toHaveCount(1);
    await expect(decided).toContainText('Rejected');
  });

  await test.step('Leave Calendar, March 2027: the approved leave is shown; Approved hides waiting leave', async () => {
    await openMenu(page, 'Leave Management', 'Leave Calendar');
    await loaded(page);
    const label = page.locator('.month-label');
    await expect(label).not.toBeEmpty();
    for (let i = 0; i < 24 && (await label.innerText()).trim() !== 'March 2027'; i++) {
      const before = (await label.innerText()).trim();
      await page.getByRole('button', { name: 'Next month' }).click();
      await expect(label).not.toHaveText(before);
    }
    await expect(label).toHaveText('March 2027');
    await loaded(page);
    const grid = page.getByRole('grid', { name: 'Leave calendar' });
    await expect(grid.locator('.bar', { hasText: HNIN.name }).first()).toBeVisible();
    await page
      .getByRole('group', { name: 'Status' })
      .getByRole('button', { name: 'Approved' })
      .click();
    await expect(grid.locator('.bar.bar--waiting')).toHaveCount(0);
    await expect(grid.locator('.bar', { hasText: HNIN.name }).first()).toBeVisible();
  });

  await test.step('She cancels the approved leave (it has not started yet); the 4 days come back', async () => {
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await showAllLeaveDates(page);
    await page.getByRole('searchbox', { name: /Search by name/ }).fill(applicationNo);
    await expect(appRows(page)).toHaveCount(1);
    await expect(appRows(page).first()).toContainText('Approved');
    await appRows(page).first().click();
    await expect(dialog(page)).toContainText(applicationNo);
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Cancel leave' }).click();
    await dialogFocused(page);
    await alertDialog(page).getByLabel('Reason (optional)').fill(`Plans changed (${MARK})`);
    await alertDialog(page).getByRole('button', { name: 'Cancel leave' }).click();
    await expect(page.getByText(`${applicationNo} cancelled.`)).toBeVisible();
    await expect(appRows(page).first()).toContainText('Cancelled');

    await openBalances(page, 2027);
    await findBalance(page, HNIN.code);
    await expect.poll(() => annualTaken(page), { timeout: 15_000 }).toBe(taken2027);
  });

  await test.step('Clean-up: the holiday is removed; nothing of the flow is left waiting', async () => {
    const holidayNames = async () =>
      (await call<{ name: string }[]>(page, 'GET', '/api/holidays')).json
        .map((h) => h.name)
        .filter((name) => name.startsWith(`Test Holiday ${MARK} `));
    // The clean-up finds this run's records by their marks...
    expect(await holidayNames()).toEqual([HOLIDAY]);
    const ours = (await applicationsOfFlow(page)).filter((a) => a.reason?.includes(RUN_ID));
    expect(ours.map((a) => a.status).sort()).toEqual(['Cancelled', 'Rejected']);
    // ...and removes what can be removed.
    await cleanUp(page);
    expect(await holidayNames()).toEqual([]);
    const open = (await applicationsOfFlow(page)).filter((a) =>
      ['Draft', 'Submitted', 'Approved'].includes(a.status),
    );
    expect(open).toHaveLength(0);
  });
});
