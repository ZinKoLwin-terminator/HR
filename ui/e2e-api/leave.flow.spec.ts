import { Browser, expect, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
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

/** Finds the application in the list and opens its details. */
async function openApplication(page: Page, applicationNo: string) {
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
    await page.getByRole('combobox', { name: 'Year' }).selectOption(String(year));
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

    await step('The approver tries to reject without a reason and is stopped', async () => {
      await review(page, no);
      await panel(page).getByRole('button', { name: 'Reject', exact: true }).click();
      await expect(panel(page).getByRole('alert')).toContainText(
        'Give a reason to reject the request.',
      );
      await expect(page.locator('button.q', { hasText: PERSON })).toHaveCount(1);
    });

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
