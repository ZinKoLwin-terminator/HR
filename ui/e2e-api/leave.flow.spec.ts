import { Browser, expect, Page, test } from '@playwright/test';
import {
  activeFilters,
  alertDialog,
  blockWebFonts,
  chooseFilter,
  chooseInDialog,
  chooseOption,
  commandSent,
  dialog,
  dialogFocused,
  findRow,
  flow,
  futureWeekdays,
  listLoaded,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
  RUN_ID,
  step,
  summaryItem,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Leave flows on the real system (UI → API → local database), signed in as an HR Administrator.
 * Every test creates its own application on a free weekday of next year and cleans up after
 * itself where the business allows it (cancel or delete), so the suite can run again without
 * reseeding and leave balances end where they started. Records carry the run id (RS-...) in their
 * reason. A safety net (afterAll) withdraws or deletes what a test that stopped half-way left open.
 *
 * The screens: the applications list opens a request's details on a click, and its actions
 * (Submit, Delete draft, Cancel leave) sit in the details. Approvals is a queue of waiting
 * requests with a review panel; a decision is sent to the API only when the Undo window of its
 * message has passed. The decision history is a table on the second tab.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 4 where one exists. The business flows
 * are explained in docs/MODULE-HAPPY-PATHS.md section 5 and docs/MODULE-FORM-LOGIC.md section 5.
 */

const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const PERSON = 'Hnin Ei Phyu';
const EMPLOYEE_CODE = 'EMP006';
/** The signed-in HR Administrator, as an employee. */
const ME = 'Su Myat Noe (EMP002)';
const MY_NAME = 'Su Myat Noe';
const LEAVE_TYPE = /^Casual leave/i;
const SEARCH = /Search by name/;

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

/** The review panel of the approvals queue. */
const panel = (page: Page) => page.locator('section.panel');

/** Opens the application form and chooses the employee and the leave type. */
async function startApplication(page: Page, employee = EMPLOYEE) {
  await page.goto('/leave/applications');
  await openDialog(page, 'Apply for leave');
  await chooseInDialog(page, 'Employee', employee);
  await dialog(page).getByRole('radio', { name: LEAVE_TYPE }).click();
}

/**
 * Creates a one-day draft on the first free weekday (skipping holidays and dates the employee
 * already has leave on) and returns its application number.
 */
async function createDraft(page: Page, reason: string, employee = EMPLOYEE): Promise<string> {
  return (await createDraftOn(page, reason, employee)).no;
}

/** Same as createDraft, and also returns the day of leave (yyyy-MM-dd). */
async function createDraftOn(
  page: Page,
  reason: string,
  employee = EMPLOYEE,
): Promise<{ no: string; date: string }> {
  return step(`HR records a one-day casual leave request for ${employee} as a draft`, async () => {
    await startApplication(page, employee);
    await dialog(page).getByLabel('Reason').fill(reason);

    const days = dialog(page).locator('.summary strong');
    const offDay = dialog(page)
      .getByText(/weekend or holiday/)
      .first();
    const refused = dialog(page).locator('.banner');
    const saved = page.getByText(/LV-\d{4}-\d{4} saved as a draft\./);

    for (const date of futureWeekdays()) {
      await dialog(page).getByLabel('First day').fill(date);
      await dialog(page).getByLabel('Last day').fill(date);
      // A change of the dates clears an earlier refusal, so the form shows this date's count.
      await expect(refused).toHaveCount(0);
      await expect(days.or(offDay)).toBeVisible();
      if (!(await days.isVisible()) || (await days.innerText()).trim() !== '1') continue; // a holiday
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      await expect(saved.or(refused)).toBeVisible({ timeout: 15_000 });
      if (await saved.isVisible()) {
        const text = await saved.innerText();
        return { no: /LV-\d{4}-\d{4}/.exec(text)![0], date };
      } // otherwise the employee already has leave on this date
    }
    throw new Error(`No free weekday found for ${employee} next year.`);
  });
}

/** The Leave dates filter of the applications list. */
const leaveDates = (page: Page) => page.getByRole('combobox', { name: 'Leave dates' });

/** Chooses an option of the Leave dates filter. */
async function chooseLeaveDates(page: Page, option: string) {
  await openSelect(leaveDates(page));
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/**
 * The applications list opens on today's leave for approvers (LV-E33, since commit 186d752); the
 * requests of these tests lie next year, so the list is switched to All dates when it shows
 * another range.
 */
async function showAllLeaveDates(page: Page) {
  await loaded(page);
  if ((await leaveDates(page).innerText()).trim() === 'All dates') return;
  await chooseLeaveDates(page, 'All dates');
  await expect(leaveDates(page)).toHaveText('All dates');
}

/** Finds the application in the list and opens its details. */
async function openApplication(page: Page, applicationNo: string) {
  await showAllLeaveDates(page);
  const row = await findRow(page, SEARCH, applicationNo);
  await row.click();
  await expect(dialog(page)).toContainText(applicationNo);
  await dialogFocused(page);
  return row;
}

async function submit(page: Page, applicationNo: string) {
  await step(`The request ${applicationNo} is submitted for approval`, async () => {
    const row = await openApplication(page, applicationNo);
    await dialog(page).getByRole('button', { name: 'Submit', exact: true }).click();
    const confirm = dialog(page).filter({ hasText: 'Submit for approval?' });
    await confirm.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByText(`${applicationNo} submitted for approval.`)).toBeVisible();
    await expect(row).toContainText('Waiting');
  });
}

/** Opens the waiting request in the approvals queue; the review panel shows it. */
async function review(page: Page, applicationNo: string, person = PERSON) {
  await page.goto('/leave/approvals');
  await page.getByRole('searchbox', { name: SEARCH }).fill(applicationNo);
  const card = page.locator('button.q', { hasText: person });
  await expect(card).toHaveCount(1, { timeout: 15_000 });
  await card.click();
  await expect(panel(page)).toContainText(applicationNo);
}

/**
 * Decides the request in the review panel, then waits until the Undo window has passed and the
 * decision has reached the API.
 */
async function decide(page: Page, decision: 'Approve' | 'Reject') {
  const command = decision === 'Approve' ? 'approve' : 'reject';
  const sent = commandSent(page, command);
  await panel(page).getByRole('button', { name: decision, exact: true }).click();
  const verb = decision === 'Approve' ? 'approved' : 'rejected';
  await expect(page.getByText(new RegExp(`for ${PERSON} ${verb}\\.`))).toBeVisible();
  expect((await sent).ok(), `the ${command} command succeeds`).toBe(true);
}

/** Withdraws a waiting request from its details, after the confirmation. */
async function withdraw(page: Page, applicationNo: string) {
  await step(`HR withdraws the waiting request ${applicationNo} after confirming`, async () => {
    await page.goto('/leave/applications');
    const row = await openApplication(page, applicationNo);
    await expect(row).toContainText('Waiting');
    await dialog(page).getByRole('button', { name: 'Withdraw request' }).click();
    await dialogFocused(page);
    await expect(alertDialog(page)).toContainText('Withdraw this request?');
    await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} clean-up`);
    await alertDialog(page).getByRole('button', { name: 'Withdraw request' }).click();
    await expect(page.getByText(`${applicationNo} withdrawn.`)).toBeVisible();
    await expect(row).toContainText('Cancelled');
  });
}

/** Records every call that would change data, so a test can show that nothing was sent. */
function trackWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/') && r.method() !== 'GET') writes.push(`${r.method()} ${r.url()}`);
  });
  return writes;
}

/** The weeks (Monday to Sunday, as yyyy-MM-dd) of next year from February to October. */
function nextYearWeeks(): string[][] {
  const year = new Date().getFullYear() + 1;
  const weeks: string[][] = [];
  for (
    let d = new Date(Date.UTC(year, 1, 1));
    d.getUTCMonth() < 10;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    if (d.getUTCDay() !== 1) continue;
    const monday = d.getTime();
    weeks.push(
      [0, 1, 2, 3, 4, 5, 6].map((i) =>
        new Date(monday + i * 86_400_000).toISOString().slice(0, 10),
      ),
    );
  }
  return weeks;
}

/** Casual leave figures of one employee for one year, as the screens show them. */
interface Figures {
  entitled: string;
  taken: string;
  pending: string;
  left: string;
}

const THIS_YEAR = new Date().getFullYear();
const NEXT_YEAR = THIS_YEAR + 1;
const BALANCE_SEARCH = /Search by employee name/;

/**
 * Opens Leave Balances for a year. Another year than this one is loaded after the Year filter
 * changes (the old figures stay on screen meanwhile), so the test waits for its answers.
 */
async function openBalances(page: Page, year: number) {
  await page.goto('/leave/balances');
  await listLoaded(page);
  if (year !== THIS_YEAR) {
    const answer = page.waitForResponse(
      (r) => r.url().includes('/api/leave/balances') && r.url().includes(`year=${year}`),
    );
    // The Year filter is a Material select in the toolbar.
    await chooseOption(page.getByRole('combobox', { name: 'Year', exact: true }), String(year));
    await answer;
    await loaded(page);
  }
}

/** Opens the employee's balance details and reads the Casual leave card. */
async function readCasual(page: Page): Promise<Figures> {
  const row = await findRow(page, BALANCE_SEARCH, EMPLOYEE_CODE);
  await row.click();
  const card = dialog(page).locator('.card', { hasText: /Casual leave/i });
  await expect(card).toBeVisible();
  const figures = card.locator('dd');
  const read = async (n: number) => (await figures.nth(n).innerText()).trim();
  const result = {
    entitled: await read(0),
    taken: await read(1),
    pending: await read(2),
    left: (await card.locator('.card__left strong').innerText()).trim(),
  };
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog(page)).toHaveCount(0);
  return result;
}

/** The Casual leave figures of a year in Leave Balances must become the expected ones. */
async function expectCasual(page: Page, year: number, expected: Figures) {
  await openBalances(page, year);
  await expect.poll(() => readCasual(page), { timeout: 15_000 }).toEqual(expected);
}

/** Adds whole days to a figure shown on screen ("6" → "5"). */
const plus = (figure: string, days: number) => String(Number(figure) + days);

/** Opens the leave calendar on the month of a date and returns that day's button. */
async function calendarDay(page: Page, date: string) {
  await page.goto('/leave/calendar');
  await loaded(page);
  const [year, month] = date.split('-').map(Number);
  const now = new Date();
  const steps = (year - now.getFullYear()) * 12 + (month - 1 - now.getMonth());
  const label = new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  for (let i = 0; i < steps; i++) {
    await page.getByRole('button', { name: 'Next month' }).click();
  }
  await expect(page.locator('.month-label')).toHaveText(label);
  await loaded(page);
  return page
    .getByRole('grid', { name: 'Leave calendar' })
    .locator(`button.day[data-date="${date}"]`);
}

/**
 * Calls the API from inside the signed-in app (the session cookie and the anti-forgery token come
 * from the browser), as attendance.flow.spec.ts does. Used only to look up test data, for the
 * clean-up safety net and to show that the server itself refuses what a screen does not offer
 * (LV-RS-08); every business action goes through the screens.
 */
async function api<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T; text: string }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const response = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json', 'X-XSRF-TOKEN': xsrf },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return {
        status: response.status,
        json: (response.ok && text ? JSON.parse(text) : null) as never,
        text,
      };
    },
    { method, path, body },
  );
}

interface ApplicationRow {
  id: number;
  applicationNo: string;
  status: string;
  startDate: string | null;
  reason: string | null;
  rowVersion: string;
}

/** This run's applications, found by the run id in their reason. */
async function applicationsOfRun(page: Page): Promise<ApplicationRow[]> {
  const found = await api<{ items: ApplicationRow[] }>(
    page,
    'GET',
    `/api/leave-applications/query?search=${encodeURIComponent(RUN_ID)}&pageSize=100`,
  );
  return (found.json?.items ?? []).filter((a) => a.reason?.includes(RUN_ID));
}

// Safety net: a test that stopped half-way must not leave a waiting request in the approvers'
// queue or a draft behind. Drafts are deleted; waiting and approved future leave is cancelled
// (decided leave is the record and stays, as in the tests themselves).
test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  await cleanUp(browser, String(testInfo.project.use.baseURL));
});

async function cleanUp(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ storageState: SESSION_FILE, baseURL });
  const page = await context.newPage();
  try {
    await blockWebFonts(page);
    await page.goto('/leave/applications');
    await loaded(page);
    const today = new Date().toISOString().slice(0, 10);
    for (const a of await applicationsOfRun(page)) {
      const body = { rowVersion: a.rowVersion, remarks: `${RUN_ID} safety net` };
      if (a.status === 'Draft') {
        const gone = await api(page, 'DELETE', `/api/leave-applications/${a.id}`, {
          rowVersion: a.rowVersion,
        });
        expect(gone.status, `safety net deletes ${a.applicationNo}: ${gone.text}`).toBeLessThan(
          300,
        );
      } else if (
        a.status === 'Submitted' ||
        (a.status === 'Approved' && (a.startDate ?? '') > today)
      ) {
        const cancelled = await api(page, 'POST', `/api/leave-applications/${a.id}/cancel`, body);
        expect(cancelled.status, `safety net cancels ${a.applicationNo}: ${cancelled.text}`).toBe(
          200,
        );
      }
    }
  } finally {
    await context.close();
  }
}

test(
  'LV-RS-01: create → submit → approve → shows in history → cancel returns the days',
  flow(
    'LV-RS-01',
    'An employee asks for a day off. HR records the request as a draft and submits it; the ' +
      'approver approves it, so the day counts as taken leave and the decision is kept in the ' +
      'history. Plans change: approved leave that has not started yet can still be cancelled, ' +
      'and cancelling gives the day back to the balance.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} approve flow`);
    await step('The new request waits as a draft', async () => {
      await expect(await findRow(page, SEARCH, no)).toContainText('Draft');
    });
    await submit(page, no);

    await step('The approver approves the request with a remark', async () => {
      await review(page, no);
      await panel(page)
        .getByPlaceholder('Shown to the employee')
        .fill(`${RUN_ID} approved by test`);
      await decide(page, 'Approve');
    });

    await step('The decision is kept in the approval history', async () => {
      await page.getByRole('button', { name: /^Decision history/ }).click();
      const decided = await findRow(page, SEARCH, no);
      await expect(decided).toContainText('Approved');
      await expect(decided).toContainText(`${RUN_ID} approved by test`);
    });

    await step('HR cancels the approved future leave, which returns the day', async () => {
      await page.goto('/leave/applications');
      const approved = await openApplication(page, no);
      await expect(approved).toContainText('Approved');
      await dialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await dialogFocused(page);
      await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} clean-up`);
      await alertDialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await expect(page.getByText(`${no} cancelled.`)).toBeVisible();
      await expect(approved).toContainText('Cancelled');
    });
  },
);

test(
  'LV-RS-02: reject needs a reason, then records the rejection',
  flow(
    'LV-RS-02',
    'An approver may refuse a leave request, for example when the team has no cover that day, ' +
      'but must say why: the employee is owed a reason. The rejection is recorded in the history ' +
      'and the day stays in the balance.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} reject flow`);
    await submit(page, no);

    // LV-E20
    await step('The approver tries to reject without a reason and is stopped', async () => {
      await review(page, no);
      await panel(page).getByRole('button', { name: 'Reject', exact: true }).click();
      await expect(panel(page).getByRole('alert')).toContainText(
        'Give a reason to reject the request.',
      );
      await expect(page.locator('button.q', { hasText: PERSON })).toHaveCount(1);
    });

    // LV-E21 (the history's decision filters are checked in LV-RS-09)
    await step('The approver gives a reason and rejects the request', async () => {
      await panel(page).getByPlaceholder('Shown to the employee').fill(`${RUN_ID} no team cover`);
      await decide(page, 'Reject');
    });

    await step('The rejection is kept in the approval history', async () => {
      await page.getByRole('button', { name: /^Decision history/ }).click();
      const decided = await findRow(page, SEARCH, no);
      await expect(decided).toContainText('Rejected');
      await expect(decided).toContainText(`${RUN_ID} no team cover`);
    });
  },
);

test(
  'LV-RS-03: a draft is deleted only after confirmation',
  flow(
    'LV-RS-03',
    'A draft that was never submitted can be thrown away, for example when it was entered by ' +
      'mistake. Deleting is permanent, so the system asks for confirmation first.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} delete flow`);
    // LV-E17
    await step('HR deletes the draft after confirming the warning', async () => {
      await openApplication(page, no);
      await dialog(page).getByRole('button', { name: 'Delete draft' }).click();
      await expect(alertDialog(page)).toContainText('permanently removed');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`${no} deleted.`)).toBeVisible();
    });
    await step('The draft is gone from the list', async () => {
      await page.getByRole('searchbox', { name: SEARCH }).fill(no);
      await expect(page.getByText('No applications match the search.')).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: no })).toHaveCount(0);
    });
  },
);

test(
  'LV-RS-04: end date before start date is refused and nothing is saved',
  flow(
    'LV-RS-04',
    'A leave request must make sense before it is saved: it cannot end before it starts. The ' +
      'form refuses such dates and nothing reaches the database.',
  ),
  async ({ page }) => {
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/') && r.method() !== 'GET')
        writes.push(`${r.method()} ${r.url()}`);
    });
    await step('HR enters a request whose end date is before its start date', async () => {
      await startApplication(page);
      const [later, earlier] = futureWeekdays(2).sort().reverse();
      await dialog(page).getByLabel('First day').fill(later);
      await dialog(page).getByLabel('Last day').fill(earlier);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} invalid dates`);
    });
    // LV-E10
    await step('The form explains the mistake and refuses to save', async () => {
      await expect(
        dialog(page).getByText("The last day can't be before the first day."),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Submit request' }).click();
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      await expect(dialog(page)).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);

test(
  'LV-RS-05: the form counts working days, offers eligible types and refuses what the rules forbid',
  flow(
    'LV-RS-05',
    'Before a request reaches the approver, the form applies the leave rules on the real ' +
      'settings: only the leave types the employee may take are offered (a woman may take ' +
      'maternity but not paternity leave, LV-E06); the days are working days, weekends and ' +
      'holidays left out (LV-E07); a half day is 0.5 and only for a single date (LV-E08, LV-E09); ' +
      'a weekend alone has no working day (LV-E11); casual leave is limited to 3 days in a row ' +
      '(LV-E15); a request needs a reason (LV-E12) and medical leave a supporting document ' +
      '(LV-E13) before it is submitted. HR closes the form and nothing is saved.',
  ),
  async ({ page }) => {
    const writes = trackWrites(page);
    const days = dialog(page).locator('.summary strong');
    const offDay = dialog(page)
      .getByText(/weekend or holiday/)
      .first();
    const first = dialog(page).getByLabel('First day');
    const last = dialog(page).getByLabel('Last day');
    let week: string[] = [];

    await step(`HR opens the form for ${EMPLOYEE}: only the types she may take`, async () => {
      await page.goto('/leave/applications');
      await openDialog(page, 'Apply for leave');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await expect(dialog(page).getByRole('radio', { name: /^Maternity leave/i })).toBeEnabled();
      const paternity = dialog(page).getByRole('radio', { name: /^Paternity leave/i });
      await expect(paternity).toBeDisabled();
      await expect(paternity).toContainText('Not available');
    });

    await step('A working week of annual leave counts 5 days; its weekend adds none', async () => {
      await dialog(page)
        .getByRole('radio', { name: /^Annual leave/i })
        .click();
      for (const w of nextYearWeeks()) {
        await first.fill(w[0]);
        await last.fill(w[4]);
        await expect(days.or(offDay)).toBeVisible();
        if ((await days.isVisible()) && (await days.innerText()).trim() === '5') {
          week = w; // Monday to Friday without a holiday
          break;
        }
      }
      expect(week, 'a working week without holidays next year').toHaveLength(7);
      await last.fill(week[6]);
      await expect(days).toHaveText('5');
      await expect(dialog(page).locator('app-leave-day-cells li.cell--off')).toHaveCount(2);
      await expect(dialog(page).locator('.summary')).toContainText(
        'weekends and holidays excluded',
      );
    });

    await step('A half day is 0.5 and only for a single date', async () => {
      const morning = dialog(page).getByRole('radio', { name: 'Morning' });
      const afternoon = dialog(page).getByRole('radio', { name: 'Afternoon' });
      await last.fill(week[0]);
      await expect(days).toHaveText('1');
      await afternoon.click();
      await expect(days).toHaveText('0.5');
      await expect(dialog(page).locator('app-leave-day-cells li').first()).toContainText(
        'afternoon',
      );
      await last.fill(week[1]);
      await expect(days).toHaveText('2');
      await expect(dialog(page).getByRole('radio', { name: 'Full day' })).toBeChecked();
      await expect(morning).toBeDisabled();
      await expect(afternoon).toBeDisabled();
    });

    await step('A weekend alone has no working day and is refused', async () => {
      await first.fill(week[5]);
      await last.fill(week[6]);
      await expect(
        dialog(page).getByText(
          'Every chosen day is a weekend or holiday. Choose at least one working day.',
        ),
      ).toBeVisible();
    });

    await step('Casual leave takes 3 days in a row, but not 4', async () => {
      const limit = dialog(page).getByText('Casual leave is limited to 3 days at a time.');
      await dialog(page).getByRole('radio', { name: LEAVE_TYPE }).click();
      await first.fill(week[0]);
      await last.fill(week[2]);
      await expect(days).toHaveText('3');
      await expect(limit).toHaveCount(0);
      await last.fill(week[3]);
      await expect(days).toHaveText('4');
      await expect(limit).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      await expect(limit).toBeVisible();
      await expect(dialog(page)).toBeVisible();
    });

    await step('Submitting without a reason is refused', async () => {
      await last.fill(week[1]);
      await expect(days).toHaveText('2');
      await dialog(page).getByRole('button', { name: 'Submit request' }).click();
      await expect(dialog(page).getByText('Give a reason before submitting.')).toBeVisible();
    });

    await step('Medical leave cannot be submitted without a supporting document', async () => {
      await dialog(page)
        .getByRole('radio', { name: /^Medical leave/i })
        .click();
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} doctor visit`);
      await dialog(page).getByRole('button', { name: 'Submit request' }).click();
      await expect(
        dialog(page).getByText(
          'Medical leave needs a supporting document before it can be submitted.',
        ),
      ).toBeVisible();
    });

    await step('HR closes the form; nothing reached the database', async () => {
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);

test(
  'LV-RS-06: overlapping leave is refused by the server; a waiting request can be withdrawn',
  flow(
    'LV-RS-06',
    'An employee cannot be on two leaves on the same day. HR submits a one-day request, then ' +
      'files a second one for the same day: the server refuses it and names the request it ' +
      'overlaps (LV-E14), and nothing is saved. Plans change: the waiting request is withdrawn ' +
      'after a confirmation, leaves the approvers queue and its day returns to the balance ' +
      '(LV-E18). A withdrawn request cannot be deleted, so it stays as Cancelled.',
  ),
  async ({ page }) => {
    const { no, date } = await createDraftOn(page, `${RUN_ID} overlap original`);
    await submit(page, no);

    await step('HR files a second request for the same day; the server refuses it', async () => {
      await startApplication(page);
      await dialog(page).getByLabel('First day').fill(date);
      await dialog(page).getByLabel('Last day').fill(date);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} overlap attempt`);
      await expect(dialog(page).locator('.summary strong')).toHaveText('1');
      const answer = page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' &&
          new URL(r.url()).pathname === '/api/leave-applications',
      );
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      expect((await answer).status(), 'the overlapping request is refused').toBe(400);
      await expect(dialog(page).locator('.banner')).toContainText(
        `These dates overlap ${no} (${date} – ${date}).`,
      );
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('No second request was saved', async () => {
      await showAllLeaveDates(page);
      await page.getByRole('searchbox', { name: SEARCH }).fill(`${RUN_ID} overlap attempt`);
      await expect(page.getByText('No applications match the search.')).toBeVisible();
    });

    await withdraw(page, no);

    await step('The withdrawn request is no longer in the approvers queue', async () => {
      await page.goto('/leave/approvals');
      await loaded(page);
      await page.getByRole('searchbox', { name: SEARCH }).fill(no);
      await expect(page.locator('button.q', { hasText: PERSON })).toHaveCount(0);
    });
  },
);

test(
  'LV-RS-07: the balance follows the request: pending, taken, then back after cancelling',
  flow(
    'LV-RS-07',
    'Leave balances are not stored: they are worked out from the requests, in the year the ' +
      'leave starts (LV-E29, LV-E32). A draft does not count. A submitted day is held as ' +
      'pending, an approved one is taken, and cancelling approved future leave gives the day ' +
      'back; this year’s balance never changes. The leave calendar shows the day as waiting, ' +
      'then approved (LV-E25), and the employee profile shows the same figures as Leave ' +
      'Balances (LV-E24, LV-E30).',
  ),
  async ({ page }) => {
    test.slow();
    let start: Figures | undefined;
    let thisYear: Figures | undefined;

    await step(`HR notes the casual leave of ${PERSON} for this year and next year`, async () => {
      await openBalances(page, THIS_YEAR);
      thisYear = await readCasual(page);
      await openBalances(page, NEXT_YEAR);
      start = await readCasual(page);
    });
    const before = start!;

    const { no, date } = await createDraftOn(page, `${RUN_ID} balance flow`);
    await step('A draft does not touch the balance', async () => {
      await expectCasual(page, NEXT_YEAR, before);
    });

    await page.goto('/leave/applications');
    await submit(page, no);
    await step('The submitted day is held as pending', async () => {
      await expectCasual(page, NEXT_YEAR, {
        ...before,
        pending: plus(before.pending, 1),
        left: plus(before.left, -1),
      });
    });

    await step('The leave calendar shows the day as waiting', async () => {
      const day = await calendarDay(page, date);
      await expect(day).toHaveAttribute('aria-label', new RegExp(`${PERSON} \\(waiting\\)`));
      await day.click();
      const person = page
        .getByRole('complementary', { name: 'Selected day' })
        .locator('.person', { hasText: PERSON });
      await expect(person).toContainText(/Casual leave/i);
      await expect(person).toContainText('Waiting');
    });

    await step('The approver approves the request', async () => {
      await review(page, no);
      await decide(page, 'Approve');
    });

    const approved = { ...before, taken: plus(before.taken, 1), left: plus(before.left, -1) };
    await step('The approved day counts as taken', async () => {
      await expectCasual(page, NEXT_YEAR, approved);
    });

    await step('The leave calendar shows the day as approved', async () => {
      const day = await calendarDay(page, date);
      await expect(day).toHaveAttribute('aria-label', new RegExp(`${PERSON} \\(approved\\)`));
    });

    await step('The employee profile shows the same figures for next year', async () => {
      await page.goto('/leave/applications');
      await loaded(page);
      const found = await api<{ items: { id: number; employeeCode: string }[] }>(
        page,
        'GET',
        `/api/employees/query?search=${EMPLOYEE_CODE}&pageSize=5`,
      );
      const her = found.json?.items.find((e) => e.employeeCode === EMPLOYEE_CODE);
      expect(her, `${EMPLOYEE_CODE} is found`).toBeTruthy();
      await page.goto(`/employees/${her!.id}?tab=leave`);
      await expect(
        page.getByRole('heading', { name: `Leave balances · ${THIS_YEAR}` }),
      ).toBeVisible();
      await openSelect(page.getByRole('combobox', { name: 'Balance year' }));
      await page.getByRole('option', { name: String(NEXT_YEAR), exact: true }).click();
      await expect(
        page.getByRole('heading', { name: `Leave balances · ${NEXT_YEAR}` }),
      ).toBeVisible();
      await expect(page.getByRole('img', { name: /^Casual leave:/i })).toHaveAttribute(
        'aria-label',
        new RegExp(
          `: ${approved.taken} taken, ${approved.pending} pending of ${approved.entitled}$`,
        ),
      );
    });

    await step('HR cancels the approved future leave after confirming', async () => {
      await page.goto('/leave/applications');
      const row = await openApplication(page, no);
      await dialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await dialogFocused(page);
      await expect(alertDialog(page)).toContainText('Cancel this leave?');
      await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} clean-up`);
      await alertDialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await expect(page.getByText(`${no} cancelled.`)).toBeVisible();
      await expect(row).toContainText('Cancelled');
    });

    await step('Both years are back where they started', async () => {
      await expectCasual(page, NEXT_YEAR, before);
      await expectCasual(page, THIS_YEAR, thisYear!);
    });
  },
);

test(
  'LV-RS-08: HR cannot decide their own leave request, on the screen or on the server',
  flow(
    'LV-RS-08',
    'Nobody decides their own leave (LV-E22). Su Myat Noe, the signed-in HR Administrator who ' +
      'approves everyone else, submits a day of casual leave for herself. Leave Approvals shows ' +
      'it as her own request with no Approve or Reject. When it is approved anyway, straight on ' +
      'the server, the server refuses: "You cannot decide your own leave request." The request ' +
      'stays waiting until she withdraws it after a confirmation; it stays as Cancelled.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} own request`, ME);
    await submit(page, no);

    await step('The approvals panel marks it as her own request with no decision', async () => {
      await review(page, no, MY_NAME);
      await expect(panel(page)).toContainText(
        'This is your own request: another approver decides it.',
      );
      await expect(panel(page).getByRole('button', { name: 'Approve', exact: true })).toHaveCount(
        0,
      );
      await expect(panel(page).getByRole('button', { name: 'Reject', exact: true })).toHaveCount(0);
    });

    await step('Approving it straight on the server is refused', async () => {
      const mine = (await applicationsOfRun(page)).find((a) => a.applicationNo === no);
      expect(mine, 'her waiting request').toBeTruthy();
      expect(mine!.status).toBe('Submitted');
      const answer = await api(page, 'POST', `/api/leave-applications/${mine!.id}/approve`, {
        rowVersion: mine!.rowVersion,
        remarks: `${RUN_ID} own approval`,
      });
      expect(answer.status, `approving her own request is refused: ${answer.text}`).toBe(409);
      expect(answer.text).toContain('You cannot decide your own leave request.');
      const again = (await applicationsOfRun(page)).find((a) => a.applicationNo === no);
      expect(again?.status, 'the request is still waiting').toBe('Submitted');
    });

    await withdraw(page, no);
  },
);

// ---- Queue, history, newcomers, entitlements and the Leave dates filter ----------------------

const pad = (n: number) => String(n).padStart(2, '0');
/** A date as yyyy-MM-dd in local time, as the screens count "today". */
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A yyyy-MM-dd date as typed into the calendar fields (dd/mm/yyyy). */
const typed = (iso: string) => iso.split('-').reverse().join('/');
const TODAY = isoLocal(new Date());
const DAY_MS = 86_400_000;

/** "Thu 17 Dec": a date as the lists show it. */
function shortDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  const weekday = d.toLocaleDateString('en-GB', { weekday: 'short' });
  const month = d.toLocaleDateString('en-GB', { month: 'short' });
  return `${weekday} ${d.getDate()} ${month}`;
}

interface FullApplication extends ApplicationRow {
  employeeId: number;
  leaveTypeId: number;
  endDate: string | null;
  days: number;
  appliedOn: string;
  actionedByName: string | null;
  approverRemarks: string | null;
}

interface EmployeeItem {
  id: number;
  employeeCode: string;
  fullName: string;
  departmentId: number | null;
  employmentStatus: string;
}

/** Every application the API returns for a query (`&dateFrom=...&dateTo=...`), all pages. */
async function allApplications(page: Page, query = ''): Promise<FullApplication[]> {
  const items: FullApplication[] = [];
  for (let index = 0; ; index++) {
    const found = await api<{ items: FullApplication[]; total: number }>(
      page,
      'GET',
      `/api/leave-applications/query?pageSize=200&pageIndex=${index}${query}`,
    );
    expect(found.status, `the applications are read: ${found.text}`).toBe(200);
    items.push(...found.json.items);
    if (!found.json.items.length || items.length >= found.json.total) return items;
  }
}

/** Every employee, as the API lists them. */
async function allEmployees(page: Page): Promise<EmployeeItem[]> {
  const found = await api<{ items: EmployeeItem[]; total: number }>(
    page,
    'GET',
    '/api/employees/query?pageSize=500',
  );
  expect(found.status, `the employees are read: ${found.text}`).toBe(200);
  expect(found.json.items.length, 'every employee on one page').toBe(found.json.total);
  return found.json.items;
}

/**
 * A count of the applications list ("All", "Waiting", ...). The status tabs became the Status
 * select of the Filter drawer, and their counts moved to the summary beside the title ("Total
 * applications" for All). Like the tabs, the summary counts within the Leave dates filter.
 */
const tabCount = (page: Page, label: string) =>
  summaryItem(
    page,
    label === 'All' ? 'Total applications' : label,
    'Leave applications summary',
  ).locator('.summary__value');

/** Opens an employee's balance details and reads the card of one leave type. */
async function readFigures(page: Page, code: string, type: RegExp): Promise<Figures> {
  const row = await findRow(page, BALANCE_SEARCH, code);
  await row.click();
  const card = dialog(page).locator('.card', { hasText: type });
  await expect(card).toBeVisible();
  const figures = card.locator('dd');
  const read = async (n: number) => (await figures.nth(n).innerText()).trim();
  const result = {
    entitled: await read(0),
    taken: await read(1),
    pending: await read(2),
    left: (await card.locator('.card__left strong').innerText()).trim(),
  };
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog(page)).toHaveCount(0);
  return result;
}

/** The figures of a leave type in a year of Leave Balances must become the expected ones. */
async function expectFigures(
  page: Page,
  year: number,
  code: string,
  type: RegExp,
  expected: Figures,
) {
  await openBalances(page, year);
  await expect.poll(() => readFigures(page, code, type), { timeout: 15_000 }).toEqual(expected);
}

/** Opens the application form for an employee and chooses a leave type. */
async function startApplicationOf(page: Page, employee: string, type: RegExp) {
  await page.goto('/leave/applications');
  await openDialog(page, 'Apply for leave');
  await chooseInDialog(page, 'Employee', employee);
  await dialog(page).getByRole('radio', { name: type }).click();
}

/**
 * Tries the weeks of next year until the form counts `count` working days from Monday (no
 * holiday) and the server accepts the request, then returns its number and its days. The
 * request is saved as a draft or, with `submit`, submitted at once.
 */
async function saveInFreeWeek(
  page: Page,
  count: number,
  submit = false,
): Promise<{ no: string; first: string; last: string }> {
  const days = dialog(page).locator('.summary strong');
  const offDay = dialog(page)
    .getByText(/weekend or holiday/)
    .first();
  const refused = dialog(page).locator('.banner');
  const saved = page.getByText(
    submit ? /LV-\d{4}-\d{4} submitted for approval\./ : /LV-\d{4}-\d{4} saved as a draft\./,
  );
  for (const week of nextYearWeeks()) {
    const [first, last] = [week[0], week[count - 1]];
    await dialog(page).getByLabel('First day').fill(first);
    await dialog(page).getByLabel('Last day').fill(last);
    await expect(refused).toHaveCount(0);
    await expect(days.or(offDay)).toBeVisible();
    if (!(await days.isVisible()) || (await days.innerText()).trim() !== String(count)) continue;
    await dialog(page)
      .getByRole('button', { name: submit ? 'Submit request' : 'Save as draft' })
      .click();
    await expect(saved.or(refused)).toBeVisible({ timeout: 15_000 });
    if (await saved.isVisible()) {
      return { no: /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0], first, last };
    } // otherwise the employee already has leave that week
  }
  throw new Error(`No free week of ${count} working days found next year.`);
}

/** Deletes a draft from its details, after the confirmation. */
async function deleteDraft(page: Page, applicationNo: string) {
  await step(`HR deletes the draft ${applicationNo} after confirming`, async () => {
    await openApplication(page, applicationNo);
    await dialog(page).getByRole('button', { name: 'Delete draft' }).click();
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(`${applicationNo} deleted.`)).toBeVisible();
    await page.getByRole('searchbox', { name: SEARCH }).fill(applicationNo);
    await expect(page.getByRole('row').filter({ hasText: applicationNo })).toHaveCount(0);
  });
}

test(
  'LV-RS-09: the approvals queue shows balance and team cover; a decision can be undone; the history filters by decision',
  flow(
    'LV-RS-09',
    'The approver works through a queue of waiting requests, the soonest start first, with the ' +
      'first one open (LV-E19). For each request the review panel shows its days (weekends ' +
      'dashed), the balance before and after it with the days already used this year, and the ' +
      'team cover: how many teammates of the department are off on the same days, and who. A ' +
      'decision shows at once and the next request opens, but it is sent only when the Undo ' +
      'window of its message has passed: Undo brings the request back with the remarks typed. ' +
      'The decision history keeps who decided, when and the remarks, and filters by Approved, ' +
      'Rejected and Cancelled; employees who cancelled their own request show as "Employee", and ' +
      'a decision without remarks says "No remarks" (LV-E21). The seeded requests are only read; ' +
      'the test decides its own request and cancels the approved leave again.',
  ),
  async ({ page }) => {
    test.slow();
    const writes = trackWrites(page);
    const cards = page.locator('button.q');
    let people = new Map<number, EmployeeItem>();
    let waiting: FullApplication[] = [];

    // LV-E19
    await step('Leave Approvals list the waiting requests, the soonest start first', async () => {
      await page.goto('/leave/approvals');
      await loaded(page);
      people = new Map((await allEmployees(page)).map((e) => [e.id, e]));
      waiting = (await allApplications(page))
        .filter((a) => a.status === 'Submitted' && a.startDate && a.endDate)
        .sort(
          (a, b) =>
            a.startDate!.localeCompare(b.startDate!) ||
            a.appliedOn.localeCompare(b.appliedOn) ||
            a.id - b.id,
        );
      expect(waiting.length, 'requests are waiting (seeded)').toBeGreaterThan(1);
      await expect(cards).toHaveCount(waiting.length, { timeout: 15_000 });
      for (const [i, a] of waiting.slice(0, 5).entries()) {
        await expect(cards.nth(i)).toHaveAttribute('data-id', String(a.id));
        await expect(cards.nth(i).locator('.q__name')).toHaveText(
          people.get(a.employeeId)!.fullName,
        );
      }
      await expect(panel(page)).toContainText(waiting[0].applicationNo);
      await expect(panel(page).locator('.p-foot__count')).toHaveText(
        `1 of ${waiting.length} waiting`,
      );
    });

    // LV-E19 (seeded: Pyae Phyo Kyaw's annual leave, with two Engineering teammates off then)
    await step('Pyae Phyo Kyaw’s request shows its days, balance and team cover', async () => {
      const pyae = [...people.values()].find((e) => e.employeeCode === 'EMP016')!;
      const request = waiting.find((a) => a.employeeId === pyae.id);
      expect(request, 'the seeded waiting request of EMP016').toBeTruthy();
      const teammates = [...people.values()].filter(
        (e) =>
          e.departmentId === pyae.departmentId &&
          e.id !== pyae.id &&
          !['Resigned', 'Terminated'].includes(e.employmentStatus),
      ).length;
      const card = page.locator(`button.q[data-id="${request!.id}"]`);
      await expect(card).toContainText('2 teammates off then');
      await card.click();
      await expect(panel(page)).toContainText(request!.applicationNo);
      await expect(panel(page)).toContainText('Engineering cover');
      await expect(panel(page).locator('.cover__title')).toHaveText(
        `2 of ${teammates} teammates also off`,
      );
      await expect(panel(page).locator('ul.cover > li')).toHaveCount(2);
      await expect(panel(page).locator('ul.cover')).toContainText('Phyu Sin Thant');

      const start = Date.parse(`${request!.startDate}T00:00:00Z`);
      const span = (Date.parse(`${request!.endDate}T00:00:00Z`) - start) / DAY_MS + 1;
      await expect(panel(page).locator('app-leave-day-cells li')).toHaveCount(span);
      const weekend = Array.from({ length: span }, (_, i) =>
        new Date(start + i * DAY_MS).getUTCDay(),
      ).filter((d) => d === 0 || d === 6).length;
      expect(
        await panel(page).locator('app-leave-day-cells li.cell--off').count(),
        'weekend days are shown as days off',
      ).toBeGreaterThanOrEqual(weekend);

      const balances = await api<
        { leaveTypeId: number; entitled: number; taken: number; pending: number }[]
      >(page, 'GET', `/api/leave/balances?employeeId=${pyae.id}&year=${THIS_YEAR}`);
      const b = balances.json.find((x) => x.leaveTypeId === request!.leaveTypeId)!;
      const after = b.entitled - b.taken - (b.pending - request!.days) - request!.days;
      await expect(panel(page).locator('.balance__figures')).toHaveText(
        `${after + request!.days} → ${after} days`,
      );
      await expect(panel(page)).toContainText(
        `${b.taken} of ${b.entitled} days already used this year`,
      );
    });

    const { no } = await createDraftOn(page, `${RUN_ID} undo flow`);
    await submit(page, no);
    const remark = `${RUN_ID} approved after undo`;

    await step('The approver approves; the next request opens at once', async () => {
      const mine = (await applicationsOfRun(page)).find((a) => a.applicationNo === no)!;
      await page.goto('/leave/approvals');
      await loaded(page);
      await page.locator(`button.q[data-id="${mine.id}"]`).click();
      await expect(panel(page)).toContainText(no);
      const before = await cards.count();
      await panel(page).getByPlaceholder('Shown to the employee').fill(remark);
      await panel(page).getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(page.getByText(new RegExp(`for ${PERSON} approved\\.`))).toBeVisible();
      await expect(cards).toHaveCount(before - 1);
      await expect(panel(page)).not.toContainText(no);
    });

    await step('Undo brings the request back with its remarks; nothing was sent', async () => {
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(page.getByText(`Decision on ${no} undone. It is waiting again.`)).toBeVisible();
      await expect(panel(page)).toContainText(no);
      await expect(panel(page).getByPlaceholder('Shown to the employee')).toHaveValue(remark);
      expect(writes.filter((w) => w.endsWith('/approve'))).toEqual([]);
    });

    await step('The approver approves it again; it is sent when the window closes', async () => {
      await decide(page, 'Approve');
      expect(writes.filter((w) => w.endsWith('/approve'))).toHaveLength(1);
    });

    await step('The history shows the decision, its remarks, who decided and when', async () => {
      await page.getByRole('button', { name: /^Decision history/ }).click();
      const decided = await findRow(page, SEARCH, no);
      await expect(decided.locator('.status')).toHaveText('Approved');
      await expect(decided).toContainText(remark);
      await expect(decided).toContainText(MY_NAME);
      await expect(decided).toContainText(shortDay(TODAY));
    });

    // LV-E21
    await step('The history filters by Approved, Rejected and Cancelled', async () => {
      await page.getByRole('searchbox', { name: SEARCH }).fill('');
      const statuses = page.locator('tr.h-row .status');
      // The decision chips became the Decision select of the Filter drawer ("Approved (12)").
      for (const chip of ['Approved', 'Rejected', 'Cancelled']) {
        await chooseFilter(page, 'Decision', new RegExp(`^${chip} \\(`));
        await expect(activeFilters(page)).toContainText(new RegExp(`Decision:\\s*${chip}`));
        await expect(statuses.first()).toBeVisible();
        await expect(statuses.filter({ hasNotText: chip })).toHaveCount(0);
      }
    });

    await step('A request the employee cancelled shows "Employee" as who acted', async () => {
      const own = (await allApplications(page)).find(
        (a) =>
          a.status === 'Cancelled' &&
          !!a.startDate &&
          a.actionedByName === people.get(a.employeeId)?.fullName,
      );
      expect(own, 'a seeded request its employee cancelled').toBeTruthy();
      const row = await findRow(page, SEARCH, own!.applicationNo);
      await expect(row.locator('.by-employee')).toHaveText('Employee');
    });

    await step('A decision without remarks says "No remarks"', async () => {
      const plain = (await allApplications(page)).find(
        (a) => a.status === 'Approved' && !!a.startDate && !a.approverRemarks,
      );
      expect(plain, 'an approved request without remarks').toBeTruthy();
      await chooseFilter(page, 'Decision', /^Approved \(/);
      const row = await findRow(page, SEARCH, plain!.applicationNo);
      await expect(row.locator('.remarks-cell')).toHaveText('No remarks');
    });

    await step('HR cancels the approved future leave after confirming (clean-up)', async () => {
      await page.goto('/leave/applications');
      const row = await openApplication(page, no);
      await dialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await dialogFocused(page);
      await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} clean-up`);
      await alertDialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await expect(page.getByText(`${no} cancelled.`)).toBeVisible();
      await expect(row).toContainText('Cancelled');
    });
  },
);

test(
  'LV-RS-10: a newcomer’s annual leave is checked against the year it starts in',
  flow(
    'LV-RS-10',
    'Rahul Sharma (EMP050) joined this month. Annual leave needs 3 months of service, so he has ' +
      'none this year, but next year’s entitlement is measured at 31 December, when he has the ' +
      'service: 15 days. A day of annual leave this year is refused: the form says so on submit ' +
      'and, when the saved draft is submitted from its details, the server refuses it with ' +
      '"Insufficient Annual Leave balance" (LV-E16). A week next year is accepted and held as ' +
      'pending in next year’s balance only (LV-E31). HR deletes the draft and withdraws the ' +
      'request, so both years end where they started.',
  ),
  async ({ page }) => {
    test.slow();
    const NEWCOMER = 'Rahul Sharma (EMP050)';
    const CODE = 'EMP050';
    const ANNUAL = /^Annual leave/i;
    const CARD = /Annual leave/i;
    const REFUSAL = 'Insufficient Annual Leave balance: 1 day(s) requested, 0 available.';
    let thisYear: Figures | undefined;
    let nextYear: Figures | undefined;

    await step('His annual leave: none this year, 15 days next year', async () => {
      await openBalances(page, THIS_YEAR);
      thisYear = await readFigures(page, CODE, CARD);
      expect(thisYear.entitled, 'no annual leave before 3 months of service').toBe('0');
      await openBalances(page, NEXT_YEAR);
      nextYear = await readFigures(page, CODE, CARD);
      expect(nextYear.entitled, 'next year by the standard policy').toBe('15');
    });

    // LV-E16
    await step('A working day this year is over his balance: the form refuses it', async () => {
      const writes = trackWrites(page);
      await startApplicationOf(page, NEWCOMER, ANNUAL);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} newcomer this year`);
      const days = dialog(page).locator('.summary strong');
      const offDay = dialog(page)
        .getByText(/weekend or holiday/)
        .first();
      let found = '';
      for (let d = new Date(Date.now() + DAY_MS); d.getFullYear() === THIS_YEAR;) {
        const day = isoLocal(d);
        await dialog(page).getByLabel('First day').fill(day);
        await dialog(page).getByLabel('Last day').fill(day);
        await expect(days.or(offDay)).toBeVisible();
        if ((await days.isVisible()) && (await days.innerText()).trim() === '1') {
          found = day;
          break;
        }
        d = new Date(d.getTime() + DAY_MS);
      }
      expect(found, 'a working day is left this year').not.toBe('');
      const over = dialog(page).getByText(
        'Only 0 days of Annual Leave left. Shorten the dates or choose another leave type.',
      );
      await expect(over).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Submit request' }).click();
      await expect(over).toBeVisible();
      await expect(dialog(page)).toBeVisible();
      expect(writes, 'nothing is sent').toEqual([]);
    });

    let draft = '';
    await step('Saved as a draft, it is refused by the server on submit', async () => {
      const saved = page.getByText(/LV-\d{4}-\d{4} saved as a draft\./);
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      await expect(saved).toBeVisible();
      draft = /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0];
      const row = await openApplication(page, draft);
      const answer = page.waitForResponse(
        (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/submit'),
      );
      await dialog(page).getByRole('button', { name: 'Submit', exact: true }).click();
      const confirm = dialog(page).filter({ hasText: 'Submit for approval?' });
      await confirm.getByRole('button', { name: 'Submit', exact: true }).click();
      const response = await answer;
      expect(response.status(), 'the server refuses the submit').toBeGreaterThanOrEqual(400);
      expect(await response.text()).toContain(REFUSAL);
      await expect(page.getByText(REFUSAL)).toBeVisible();
      await expect(row).toContainText('Draft');
    });

    await deleteDraft(page, draft);

    // LV-E31
    let request = '';
    await step('A working week next year is accepted and submitted', async () => {
      await startApplicationOf(page, NEWCOMER, ANNUAL);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} newcomer next year`);
      request = (await saveInFreeWeek(page, 5, true)).no;
    });

    await step('Next year holds the 5 days as pending; this year does not change', async () => {
      await expectFigures(page, NEXT_YEAR, CODE, CARD, {
        ...nextYear!,
        pending: plus(nextYear!.pending, 5),
        left: plus(nextYear!.left, -5),
      });
      await expectFigures(page, THIS_YEAR, CODE, CARD, thisYear!);
    });

    await withdraw(page, request);

    await step('Next year is back where it started', async () => {
      await expectFigures(page, NEXT_YEAR, CODE, CARD, nextYear!);
    });
  },
);

test(
  'LV-RS-11: entitlements follow the leave policies; the details link to the employee’s applications',
  flow(
    'LV-RS-11',
    'Each employee’s annual entitlement comes from the policy that fits them (LV-E23): the ' +
      'standard policy gives 15 days after 3 months (Sai Htoo Aung, EMP056), job grade G6 ' +
      'managers get 18 (Daniel Carter, EMP005) and interns 6 (Chan Myae Aung, EMP058). Annual ' +
      'leave carries what was left last year into this one, at most 5 days; for somebody who ' +
      'joined this year nothing comes over. Interns earn their days month by month. Leave ' +
      'Balances show the same number in the list and in the details. From the details HR opens ' +
      'the employee’s applications: that link opens the list on All dates, not on today ' +
      '(LV-E35), searched for the employee. Nothing is changed.',
  ),
  async ({ page }) => {
    const writes = trackWrites(page);
    await openBalances(page, THIS_YEAR);
    // The days of the policy itself; an intern's 6 a year grow by the month, in half days.
    const internDays = (new Date().getMonth() + 1) / 2;
    for (const [code, name, own] of [
      ['EMP056', 'Sai Htoo Aung', 15],
      ['EMP005', 'Daniel Carter', 18],
      ['EMP058', 'Chan Myae Aung', internDays],
    ] as const) {
      // LV-E23
      await step(`${name} (${code}) gets ${own} days and what was left last year`, async () => {
        const employee = (
          await api<{ items: { id: number; employeeCode: string; joiningDate: string }[] }>(
            page,
            'GET',
            `/api/employees/query?search=${code}&pageSize=5`,
          )
        ).json.items.find((e) => e.employeeCode === code)!;
        const annual = async (year: number) =>
          (
            await api<{ code: string; available: number; carriedForward: number }[]>(
              page,
              'GET',
              `/api/leave/balances?employeeId=${employee.id}&year=${year}`,
            )
          ).json.find((l) => l.code === 'AL')!;
        // At most 5 of the days left at the end of last year come over.
        const carried = employee.joiningDate.startsWith(String(THIS_YEAR))
          ? 0
          : Math.min(5, (await annual(THIS_YEAR - 1)).available);
        expect((await annual(THIS_YEAR)).carriedForward, 'carried forward').toBe(carried);

        const days = String(own + carried);
        const row = await findRow(page, BALANCE_SEARCH, code);
        await expect(
          row.getByText(new RegExp(`^Annual( leave)?: [\\d.]+ of ${days} days left`, 'i')),
        ).toBeAttached();
        expect((await readFigures(page, code, /Annual leave/i)).entitled).toBe(days);
      });
    }

    // LV-E35 (a ?q= link)
    await step('The details link to Sai Htoo Aung’s applications on All dates', async () => {
      const row = await findRow(page, BALANCE_SEARCH, 'EMP056');
      await row.click();
      await dialog(page)
        .getByRole('button', { name: /^View .+’s applications$/ })
        .click();
      await expect(page).toHaveURL(/\/leave\/applications\?q=EMP056$/);
      await loaded(page);
      await expect(leaveDates(page)).toHaveText('All dates');
      await expect(page.getByRole('searchbox', { name: SEARCH })).toHaveValue('EMP056');
      const found = page.locator('tr.app-row');
      await expect(found.first()).toBeVisible({ timeout: 15_000 });
      await expect(found.filter({ hasNotText: 'EMP056' })).toHaveCount(0);
    });
    expect(writes, 'nothing is changed').toEqual([]);
  },
);

test(
  'LV-RS-12: the Leave dates filter opens on today, offers presets and a custom range, and keeps a saved application in view',
  flow(
    'LV-RS-12',
    'Approvers follow who is off, so Leave Applications open on Today: only applications whose ' +
      'dates overlap today, and the summary beside the title counts those (LV-E33). The filter offers All ' +
      'dates, Today, This week, This month, Next month, Last month and Custom range; All dates ' +
      'shows every application, drafts without dates too. Custom range shows a From – To ' +
      'calendar joined to the dropdown, opening on today (from All dates) or on the dates shown ' +
      'so far; the list keeps the applications that overlap the range, and an Excel export of ' +
      'the list uses the same dates (LV-E34). A request saved while the filter would hide it ' +
      'switches the list to All dates, so it never vanishes (LV-E35). HR deletes both drafts.',
  ),
  async ({ page }) => {
    test.slow();
    const EMP = 'Sai Htoo Aung (EMP056)';
    let dated = { no: '', first: '', last: '' };
    let undated = '';

    // LV-E33
    await step('The list opens on Today; the summary counts only today’s leave', async () => {
      await page.goto('/leave/applications');
      await loaded(page);
      await expect(leaveDates(page)).toHaveText('Today');
      const today = await allApplications(page, `&dateFrom=${TODAY}&dateTo=${TODAY}`);
      await expect(tabCount(page, 'All')).toHaveText(String(today.length), { timeout: 15_000 });
      const waiting = today.filter((a) => a.status === 'Submitted').length;
      await expect(tabCount(page, 'Waiting')).toHaveText(String(waiting));
      await expect(page.locator('tr.app-row')).toHaveCount(today.length);
    });

    await step('The filter offers the presets and Custom range', async () => {
      await openSelect(leaveDates(page));
      await expect(page.getByRole('listbox').getByRole('option')).toHaveText([
        'All dates',
        'Today',
        'This week',
        'This month',
        'Next month',
        'Last month',
        'Custom range',
      ]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
    });

    // LV-E35
    await step(`With Today chosen, HR saves annual leave for ${EMP} next year`, async () => {
      await openDialog(page, 'Apply for leave');
      await chooseInDialog(page, 'Employee', EMP);
      await dialog(page)
        .getByRole('radio', { name: /^Annual leave/i })
        .click();
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} dates filter`);
      dated = await saveInFreeWeek(page, 2);
    });

    await step('The list switches to All dates and shows the new application', async () => {
      await expect(leaveDates(page)).toHaveText('All dates');
      const row = await findRow(page, SEARCH, dated.no);
      await expect(row).toContainText('Draft');
      await page.getByRole('searchbox', { name: SEARCH }).fill('');
    });

    await step('Back on Today, a draft without dates also switches to All dates', async () => {
      await chooseLeaveDates(page, 'Today');
      await expect(leaveDates(page)).toHaveText('Today');
      await openDialog(page, 'Apply for leave');
      await chooseInDialog(page, 'Employee', EMP);
      await dialog(page).getByRole('radio', { name: LEAVE_TYPE }).click();
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} dates filter undated`);
      // The message of the first draft may still be on screen: wait for this one.
      const saved = page
        .getByText(/LV-\d{4}-\d{4} saved as a draft\./)
        .filter({ hasNotText: dated.no });
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      await expect(saved).toBeVisible({ timeout: 15_000 });
      undated = /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0];
      await expect(leaveDates(page)).toHaveText('All dates');
      const row = await findRow(page, SEARCH, undated);
      await expect(row).toContainText('Dates not chosen yet');
    });

    // LV-E33
    await step('All dates count every application, the undated draft included', async () => {
      await page.getByRole('searchbox', { name: SEARCH }).fill('');
      const all = await allApplications(page);
      expect(all.some((a) => a.applicationNo === undated && a.startDate === null)).toBe(true);
      await expect(tabCount(page, 'All')).toHaveText(String(all.length));
    });

    // LV-E34
    const from = page.getByRole('textbox', { name: 'Leave dates from' });
    const to = page.getByRole('textbox', { name: 'Leave dates to' });
    const closeCalendar = async () => {
      await expect(page.locator('mat-calendar')).toBeVisible();
      // Material ignores Esc while the calendar is still opening (its open animation).
      await expect(page.locator('mat-calendar .mat-calendar-body-active')).toBeFocused();
      await expect(page.locator('.mat-datepicker-content-animating')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.locator('mat-calendar')).toHaveCount(0);
    };

    await step('Custom range from All dates opens the calendar on today, joined', async () => {
      await chooseLeaveDates(page, 'Custom range');
      await expect(page.locator('app-period-filter .pf--custom')).toBeVisible();
      await expect(
        page.locator('mat-calendar .mat-calendar-body-active .mat-calendar-body-today'),
      ).toBeVisible();
      await closeCalendar();
      await expect(from).toHaveValue(typed(TODAY));
      await expect(to).toHaveValue(typed(TODAY));
    });

    await step('From This month, Custom range starts on the dates shown so far', async () => {
      const now = new Date();
      const first = isoLocal(new Date(now.getFullYear(), now.getMonth(), 1));
      const last = isoLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0));
      await chooseLeaveDates(page, 'This month');
      await expect(from).toHaveCount(0);
      await chooseLeaveDates(page, 'Custom range');
      await closeCalendar();
      await expect(from).toHaveValue(typed(first));
      await expect(to).toHaveValue(typed(last));
    });

    let rangeEnd = '';
    await step('A typed range keeps only the applications that overlap it', async () => {
      rangeEnd = isoLocal(new Date(Date.parse(`${dated.first}T00:00:00`) + 4 * DAY_MS));
      // The end first: a start after the old end would be put in order with it.
      await to.fill(typed(rangeEnd));
      await to.blur();
      await from.fill(typed(dated.first));
      await from.blur();
      await expect(from).toHaveValue(typed(dated.first));
      await expect(to).toHaveValue(typed(rangeEnd));
      const inRange = await allApplications(page, `&dateFrom=${dated.first}&dateTo=${rangeEnd}`);
      expect(inRange.some((a) => a.applicationNo === dated.no)).toBe(true);
      await expect(tabCount(page, 'All')).toHaveText(String(inRange.length), { timeout: 15_000 });
      await page.getByRole('searchbox', { name: SEARCH }).fill(`${RUN_ID} dates filter`);
      await expect(page.locator('tr.app-row')).toHaveCount(1);
      await expect(page.locator('tr.app-row').first()).toContainText(dated.no);
      await page.getByRole('searchbox', { name: SEARCH }).fill('');
    });

    await step('The Excel export of the list uses the same dates', async () => {
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      await expect(
        dialog(page).getByRole('heading', { name: /^Export .+ to Excel$/ }),
      ).toBeVisible();
      await expect(
        dialog(page).getByRole('radio', { name: /matching the current filters/ }),
      ).toBeChecked();
      await expect(dialog(page)).toContainText(
        `Leave dates: ${shortDay(dated.first)} – ${shortDay(rangeEnd)}`,
      );
      const sent = page.waitForRequest(
        (r) =>
          r.method() === 'POST' &&
          new URL(r.url()).pathname.endsWith('/excel/exports/leave-applications'),
      );
      const downloading = page.waitForEvent('download');
      await dialog(page).getByRole('button', { name: 'Export to Excel' }).click();
      const request = await sent;
      const body = request.postDataJSON() as { filters?: Record<string, unknown> };
      expect(body.filters).toMatchObject({ dateFrom: dated.first, dateTo: rangeEnd });
      expect((await request.response())?.status()).toBe(200);
      expect((await downloading).suggestedFilename()).toMatch(/\.xlsx$/);
      await expect(dialog(page)).toHaveCount(0);
    });

    await deleteDraft(page, dated.no);
    await deleteDraft(page, undated);
  },
);

// LV-E23 and LV-E31 with the carry-forward rule as one story
test(
  'LV-RS-13: annual leave taken at the end of the year lowers what carries over to the next',
  flow(
    'LV-RS-13',
    'Annual leave that is not used comes over to the next year, at most 5 days. Chan Myae Aung ' +
      '(EMP058, intern, 6 days a year) asks for 3 days off in the last weeks of the year. From ' +
      'the moment the request waits for approval those days are held: fewer than 5 are left, and ' +
      'next year’s entitlement becomes smaller by exactly what no longer comes over. HR ' +
      'withdraws the request, and both years are back where they started. The test needs 3 ' +
      'working days that are still ahead this year; in the last days of December it is skipped.',
  ),
  async ({ page }) => {
    test.slow();
    const INTERN = 'Chan Myae Aung (EMP058)';
    const CODE = 'EMP058';
    const CARD = /Annual leave/i;
    const MAX_CARRY = 5;
    const DAYS = 3;
    const carries = (left: number) => Math.min(MAX_CARRY, Math.max(0, left));
    let thisYear!: Figures;
    let nextYear!: Figures;
    let less = 0;

    await step('This year’s unused days come over to next year, at most 5', async () => {
      await openBalances(page, THIS_YEAR);
      thisYear = await readFigures(page, CODE, CARD);
      await openBalances(page, NEXT_YEAR);
      nextYear = await readFigures(page, CODE, CARD);
      const id = (await allEmployees(page)).find((e) => e.employeeCode === CODE)!.id;
      const lines = await api<{ code: string; carriedForward: number }[]>(
        page,
        'GET',
        `/api/leave/balances?employeeId=${id}&year=${NEXT_YEAR}`,
      );
      const left = Number(thisYear.left);
      expect(lines.json.find((l) => l.code === 'AL')?.carriedForward).toBe(carries(left));
      less = carries(left) - carries(left - DAYS);
      expect(less, 'the 3 days lower what comes over').toBeGreaterThan(0);
    });

    let first = '';
    let last = '';
    await step('HR looks for 3 working days that are still ahead this year', async () => {
      await startApplicationOf(page, INTERN, /^Annual leave/i);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} year-end leave`);
      const days = dialog(page).locator('.summary strong');
      const offDay = dialog(page)
        .getByText(/weekend or holiday/)
        .first();
      // Weekends and holidays inside the range do not count, so a range may be longer than 3 days.
      for (let from = 1; !first && from <= 31; from++) {
        for (let length = DAYS; !first && length <= DAYS + 3; length++) {
          const start = new Date(Date.now() + from * DAY_MS);
          const end = new Date(Date.now() + (from + length - 1) * DAY_MS);
          if (end.getFullYear() !== THIS_YEAR) break;
          await dialog(page).getByLabel('First day').fill(isoLocal(start));
          await dialog(page).getByLabel('Last day').fill(isoLocal(end));
          await expect(days.or(offDay)).toBeVisible();
          if ((await days.isVisible()) && (await days.innerText()).trim() === String(DAYS)) {
            [first, last] = [isoLocal(start), isoLocal(end)];
          }
        }
      }
    });
    test.skip(!first, 'fewer than 3 working days are left this year');

    let no = '';
    await step(`${INTERN} asks for annual leave from ${first} to ${last}`, async () => {
      const saved = page.getByText(/LV-\d{4}-\d{4} submitted for approval\./);
      await dialog(page).getByRole('button', { name: 'Submit request' }).click();
      await expect(saved).toBeVisible({ timeout: 15_000 });
      no = /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0];
    });

    await step('This year holds the 3 days as pending', async () => {
      await expectFigures(page, THIS_YEAR, CODE, CARD, {
        ...thisYear,
        pending: plus(thisYear.pending, DAYS),
        left: plus(thisYear.left, -DAYS),
      });
    });

    await step('Next year’s entitlement is smaller: fewer days come over', async () => {
      await expectFigures(page, NEXT_YEAR, CODE, CARD, {
        ...nextYear,
        entitled: plus(nextYear.entitled, -less),
        left: plus(nextYear.left, -less),
      });
    });

    await withdraw(page, no);

    await step('Both years are back where they started', async () => {
      await expectFigures(page, THIS_YEAR, CODE, CARD, thisYear);
      await expectFigures(page, NEXT_YEAR, CODE, CARD, nextYear);
    });
  },
);
