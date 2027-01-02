import { Browser, BrowserContext, expect, Locator, Page, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  findRow,
  flow,
  listLoaded,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
  rowMenu,
  RUN_ID,
  rows,
  step,
} from './helpers';
import { chooseFilter, closeFilterDrawer, filterDrawer, openFilterDrawer } from './list-layout-b';
import { SESSION_FILE } from './session';

/**
 * Overtime policies on the real system (UI → API → local database), signed in as Su Myat Noe
 * (EMP002, HR Administrator). All money is demonstration data.
 *
 * The policy is in force in March 2025 only and the payroll period is a March 2025 the test
 * creates, processes, returns to draft and deletes. What stays is one approved overtime entry of
 * EMP007 in March 2025 (a decided entry is never deleted) and the activity log.
 *
 * OTP-RS-02 to OTP-RS-04 pay nothing and process no payroll: their policies are in force in 2030
 * or in July to September 2024 only, their overtime entries stay Pending and both are deleted
 * inside the test.
 * A safety net (afterAll) removes this run's period, its policies and its pending overtime if a
 * test stopped half-way.
 *
 * OTP-RS-05 to OTP-RS-08 check what payroll pays under a policy (tiers, kinds of day, night, caps,
 * punches, late approvals) and who may approve. Each takes months of 2018 to February 2025 that
 * nobody uses yet: no payroll period, no overtime of anybody, no holiday and no group policy within
 * a week of them. The test makes its policy, holidays, overtime and periods there, processes the
 * periods, then returns them to draft and deletes them, its policy and its holidays. Approved
 * overtime entries (and, in OTP-RS-07, an approved adjustment with the attendance record it made)
 * cannot be deleted, so they stay and the next run takes other months. OTP-RS-08 creates two
 * payroll accounts with a role of its own and a throwaway password (never printed) and deletes
 * them again. No period is ever marked as paid.
 */

const EMPLOYEE_CODE = 'EMP007';
const EMPLOYEE_ID = 7;
const COMPANY = 'APEX Technologies';
const PERIOD = { year: 2025, month: 'March', name: 'March 2025' };
const POLICY = `${RUN_ID} 1,700 per hour`;

requireWrites();
test.beforeEach(async ({ page }) => blockWebFonts(page));

interface Versioned {
  id: number;
  rowVersion: string;
}

/** Calls the API from inside the signed-in app: preconditions and the clean-up safety net only. */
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

/** The weekdays of March 2025, when the general shift works. */
function weekdaysOfPeriod(): string[] {
  const days: string[] = [];
  for (let day = 1; day <= 31; day++) {
    const weekday = new Date(Date.UTC(2025, 2, day)).getUTCDay();
    if (weekday > 0 && weekday < 6) days.push(`2025-03-${String(day).padStart(2, '0')}`);
  }
  return days;
}

const policyRow = (page: Page) => page.getByRole('row', { name: `${POLICY}, open details` });

const periodRows = (page: Page) =>
  page
    .getByRole('table', { name: 'Payroll periods', exact: true })
    .locator('tbody > tr:has(> td):not(:has(> td[colspan]))');

async function periodRow(page: Page): Promise<Locator> {
  await page.goto('/payroll/processing');
  await listLoaded(page);
  await page.getByRole('searchbox', { name: 'Search by period' }).fill(PERIOD.name);
  await expect(periodRows(page)).toHaveCount(1, { timeout: 15_000 });
  return periodRows(page).filter({ hasText: PERIOD.name });
}

async function choose(page: Page, name: string, option: string | RegExp) {
  await openSelect(dialog(page).getByRole('combobox', { name }));
  await page.getByRole('option', { name: option }).first().click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  // The periods of OTP-RS-05 to 08 first: a policy a payslip uses cannot be deleted.
  await cleanUpPayrollTests(browser, String(testInfo.project.use.baseURL));
  await cleanUp(browser, String(testInfo.project.use.baseURL));
});

async function cleanUp(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ storageState: SESSION_FILE, baseURL });
  const page = await context.newPage();
  try {
    await blockWebFonts(page);
    await page.goto('/payroll/processing');
    await loaded(page);
    const runs = await api<(Versioned & { periodName: string; status: string })[]>(
      page,
      'GET',
      '/api/payroll-runs',
    );
    const run = runs.json?.find((r) => r.periodName === PERIOD.name);
    if (run && createdPeriod && run.status !== 'Paid') {
      let version = run.rowVersion;
      if (run.status !== 'Draft') {
        const back = await api<Versioned>(
          page,
          'POST',
          `/api/payroll-runs/${run.id}/return-to-draft`,
          { rowVersion: version, reason: `${RUN_ID} clean-up` },
        );
        version = back.json?.rowVersion ?? version;
      }
      await api(page, 'DELETE', `/api/payroll-runs/${run.id}`, { rowVersion: version });
    }
    // Pending overtime of this run (OTP-RS-03, OTP-RS-04); a decided entry is never deleted.
    const pending = await api<{ items: (Versioned & { reason: string })[] }>(
      page,
      'GET',
      `/api/overtime-records/query?search=${RUN_ID}&status=Pending&pageSize=100`,
    );
    for (const entry of pending.json?.items ?? []) {
      if (entry.reason.includes(RUN_ID)) {
        await api(page, 'DELETE', `/api/overtime-records/${entry.id}`, {
          rowVersion: entry.rowVersion,
        });
      }
    }
    const policies = await api<(Versioned & { name: string })[]>(
      page,
      'GET',
      '/api/overtime-policies',
    );
    for (const policy of policies.json ?? []) {
      // Every policy of this run: OTP-RS-01's and those of the tests after it.
      if (policy.name.startsWith(RUN_ID)) {
        await api(page, 'DELETE', `/api/overtime-policies/${policy.id}`, {
          rowVersion: policy.rowVersion,
        });
      }
    }
  } finally {
    await context.close();
  }
}

/** Whether this run created the period: the safety net touches no other. */
let createdPeriod = false;

// PAY-45, PAY-54 (a, b), PAY-58
test(
  'OTP-RS-01: a company pays overtime at 1,700 per hour, from the policy to the payslip',
  flow(
    'OTP-RS-01',
    'Companies pay overtime differently, so the rules are a policy that payroll sets up, not a ' +
      'program change. A company that pays 1,700 for every hour gets a policy; the overtime of ' +
      'its people on those dates is then paid at 1,700 whatever the salary. The payslip shows ' +
      'the line and how each entry was worked out. Once a payslip used a policy it is not ' +
      'edited or deleted any more, only revised, until the payroll is returned to draft.',
  ),
  async ({ page }) => {
    test.slow();

    await step('The policy for everyone is there, and March 2025 is free', async () => {
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      await expect(page.getByRole('row', { name: 'Default, open details' })).toContainText('×1.5');
      const runs = await api<{ periodName: string }[]>(page, 'GET', '/api/payroll-runs');
      expect(
        runs.json.map((r) => r.periodName),
        `${PERIOD.name} must not exist yet`,
      ).not.toContain(PERIOD.name);
    });

    await step('Payroll adds a company policy of 1,700 per hour for March 2025', async () => {
      await openDialog(page, 'Add policy');
      await choose(page, 'Company', COMPANY);
      await dialog(page).getByLabel('Start date').fill('2025-03-01');
      await dialog(page).getByLabel('End date').fill('2025-03-31');
      await choose(page, 'Paid as', 'Amount per hour');
      await dialog(page).getByLabel('Rate', { exact: true }).fill('1700');
      // The example is worked out by the server: 2.5 h x 1,700.
      await expect(dialog(page).locator('.preview__total')).toContainText('4,250');
      await dialog(page).getByLabel('Policy name').fill(POLICY);
      await dialog(page).getByRole('button', { name: 'Create policy' }).click();
      await expect(page.getByText(`Overtime policy "${POLICY}" created successfully.`)).toBeVisible(
        { timeout: 15_000 },
      );
      await expect(policyRow(page)).toContainText('1,700 per hour');
    });

    await step('A second policy for the same company and dates is refused', async () => {
      await openDialog(page, 'Add policy');
      await choose(page, 'Company', COMPANY);
      await dialog(page).getByLabel('Start date').fill('2025-03-15');
      await dialog(page).getByLabel('Rate', { exact: true }).fill('1700');
      await dialog(page).getByLabel('Policy name').fill(`${POLICY} again`);
      await dialog(page).getByRole('button', { name: 'Create policy' }).click();
      await expect(
        dialog(page)
          .getByText(/Another version of this group is in force in that period/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    const reason = `${RUN_ID} inventory`;
    await step('Overtime inside the shift is refused; 20:00 to 22:30 is entered', async () => {
      await page.goto('/attendance/overtime');
      await loaded(page);
      const option = page.getByRole('option', { name: new RegExp(`\\(${EMPLOYEE_CODE}\\)`) });
      await expect(async () => {
        if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape');
        if (await dialog(page).isVisible()) {
          // Opened before the people were loaded: open it again.
          await dialog(page).getByRole('button', { name: 'Cancel' }).click();
          await expect(dialog(page)).toHaveCount(0);
        }
        await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
        await dialogFocused(page);
        await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
        await expect(option).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await option.click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      const date = dialog(page).getByRole('textbox', { name: 'Date', exact: true });
      const add = dialog(page).getByRole('button', { name: 'Add overtime entry' });
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
      const overlap = dialog(page)
        .getByText(/Overtime cannot overlap the shift/)
        .first();
      const taken = dialog(page)
        .getByText(/already recorded/)
        .first();
      // A day without an entry yet: the approved entries of earlier runs stay.
      const used = await api<{ items: { date: string }[] }>(
        page,
        'GET',
        `/api/overtime-records/query?employeeId=${EMPLOYEE_ID}&dateFrom=2025-03-01&dateTo=2025-03-31&pageSize=100`,
      );
      const day = weekdaysOfPeriod().find((d) => !used.json.items.some((o) => o.date === d));
      expect(day, `a free weekday in ${PERIOD.name}`).toBeTruthy();
      await date.fill(day!);
      await dialog(page).getByLabel('Overtime start').fill('10:00');
      await dialog(page).getByLabel('Overtime end').fill('12:00');
      await add.click();
      await expect(overlap.or(taken)).toBeVisible({ timeout: 15_000 });
      await expect(overlap).toBeVisible();

      await dialog(page).getByLabel('Overtime start').fill('20:00');
      await dialog(page).getByLabel('Overtime end').fill('22:30');
      await add.click();
      await expect(page.getByText(/Overtime entry for .* added (.*)./)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step(
      'The approver approves it (the decision is sent after the Undo window)',
      async () => {
        await page.getByRole('searchbox', { name: 'Search employee or reason' }).fill(reason);
        await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
        const sent = page.waitForResponse(
          (r) => r.request().method() === 'POST' && /overtime-records\/\d+\/approve/.test(r.url()),
          { timeout: 30_000 },
        );
        await rows(page)
          .first()
          .getByRole('button', { name: /^Approve overtime for/ })
          .click();
        expect((await sent).ok(), 'the approval is saved').toBe(true);
      },
    );

    await step(`Payroll creates and processes ${PERIOD.name}`, async () => {
      await page.goto('/payroll/processing');
      await openDialog(page, 'New payroll period');
      const shown = dialog(page).locator('.year strong');
      for (let year = Number(await shown.innerText()); year > PERIOD.year; year--) {
        await dialog(page).getByRole('button', { name: 'Previous year' }).click();
        await expect(shown).toHaveText(String(year - 1));
      }
      const tile = dialog(page).getByRole('radio', {
        name: new RegExp(`^${PERIOD.month} ${PERIOD.year},`),
      });
      await tile.click();
      await expect(tile).toHaveAttribute('aria-checked', 'true');
      createdPeriod = true;
      await dialog(page).getByRole('button', { name: 'Create period' }).click();
      await expect(page.getByText(`${PERIOD.name} created as a draft.`)).toBeVisible();
      await (await periodRow(page)).getByRole('button', { name: `Process ${PERIOD.name}` }).click();
      await page.getByRole('button', { name: 'Process payroll' }).first().click();
      await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
      await expect(
        page.getByText(`${PERIOD.name} processed. Review the payslips, then approve.`),
      ).toBeVisible({ timeout: 30_000 });
    });
    const runId = /\/payroll\/processing\/(\d+)$/.exec(page.url())![1];

    await step('The payslip pays 1,700 per hour and shows how the entry was paid', async () => {
      await page.goto(`/payroll/payslips?run=${runId}`);
      await loaded(page);
      await page.getByRole('searchbox', { name: 'Employee name or code' }).fill(EMPLOYEE_CODE);
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(rows(page).first()).toContainText(EMPLOYEE_CODE);
      await rows(page).first().click();
      const sheet = page.getByRole('article', { name: /^Payslip, / });
      await expect(sheet.getByRole('row', { name: /Overtime pay .* × 1700/ })).toBeVisible({
        timeout: 15_000,
      });
      const details = page.getByRole('region', { name: 'Overtime details' });
      await expect(
        details.getByRole('row').filter({ hasText: POLICY }).filter({ hasText: '2h 30m' }).first(),
      ).toContainText('4,250.00');
    });

    await step('The policy is in use: it is revised or ended, not edited or deleted', async () => {
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      await policyRow(page).click();
      await dialogFocused(page);
      await expect(dialog(page)).toContainText('can’t be edited');
      await expect(dialog(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
      await expect(dialog(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
      const policies = await api<(Versioned & { name: string })[]>(
        page,
        'GET',
        '/api/overtime-policies',
      );
      const policy = policies.json.find((p) => p.name === POLICY)!;
      const refused = await api(page, 'DELETE', `/api/overtime-policies/${policy.id}`, {
        rowVersion: policy.rowVersion,
      });
      expect(refused.status, 'the server refuses too').toBe(409);
      await dialog(page).getByRole('button', { name: 'Close' }).first().click();
    });

    await step('Payroll returns the period to draft and deletes it', async () => {
      await (await periodRow(page)).getByRole('button', { name: `Review ${PERIOD.name}` }).click();
      await page.getByRole('button', { name: 'Return to draft' }).click();
      await dialogFocused(page);
      await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
      await expect(page.getByText(`${PERIOD.name} returned to draft.`)).toBeVisible();
      const row = await periodRow(page);
      const sent = page.waitForResponse(
        (r) => r.request().method() === 'DELETE' && r.url().includes('/api/payroll-runs/'),
        { timeout: 30_000 },
      );
      await row.getByRole('button', { name: `Delete ${PERIOD.name}` }).click();
      expect((await sent).ok(), 'the period is deleted').toBe(true);
      createdPeriod = false;
    });

    await step('The policy is unused again and can be deleted', async () => {
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      await policyRow(page).click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Delete' }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Overtime policy "${POLICY}" deleted.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(policyRow(page)).toHaveCount(0);
    });
  },
);

// ---- OTP-RS-02 to OTP-RS-04: rules of a policy, without payroll --------------------------------

/** The days of a month of 2024 on the given weekdays (0 = Sunday), as yyyy-MM-dd. */
function daysOf2024(month: number, weekdays: readonly number[]): string[] {
  const days: string[] = [];
  for (
    let d = new Date(Date.UTC(2024, month - 1, 1));
    d.getUTCMonth() === month - 1;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    if (weekdays.includes(d.getUTCDay())) days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

/** Tuesday to Thursday: a working day with working days before and after it. */
const MIDWEEK = [2, 3, 4];
/** A day off for EMP007 on the General Shift (Mon-Fri) and on Support Rotational (Mon-Sat). */
const REST_DAY = [0];

/** Days of the month on which EMP007 has no overtime entry yet (one entry per person and date). */
async function freeDays(
  page: Page,
  month: number,
  weekdays: readonly number[],
  count: number,
): Promise<string[]> {
  const all = daysOf2024(month, weekdays);
  const used = await api<{ items: { date: string }[] }>(
    page,
    'GET',
    `/api/overtime-records/query?employeeId=${EMPLOYEE_ID}&dateFrom=${all[0]}&dateTo=${all.at(-1)}&pageSize=100`,
  );
  const free = all.filter((d) => !used.json.items.some((o) => o.date === d));
  expect(free.length, `${count} days of 2024-${month} without overtime of EMP007`).toBeGreaterThan(
    count - 1,
  );
  return free.slice(0, count);
}

/** What the request form learns about the policy of EMP007 on a date. */
async function limitsOn(page: Page, date: string) {
  const answer = await api<Record<string, unknown>>(
    page,
    'GET',
    `/api/overtime-records/limits?employeeId=${EMPLOYEE_ID}&date=${date}`,
  );
  expect(answer.status, answer.text).toBe(200);
  return answer.json;
}

/** Adds a policy for the company of EMP007 over the dates; `rules` sets what differs. */
async function addCompanyPolicy(
  page: Page,
  name: string,
  from: string,
  to: string,
  rules: () => Promise<void>,
) {
  await page.goto('/payroll/overtime-policies');
  await openDialog(page, 'Add policy');
  await dialog(page).getByLabel('Policy name').fill(name);
  await choose(page, 'Company', COMPANY);
  await dialog(page).getByLabel('Start date').fill(from);
  await dialog(page).getByLabel('End date').fill(to);
  // A new policy starts at an amount per hour; these start from x1.5 of the hourly rate.
  await choose(page, 'Paid as', 'Times the hourly rate');
  await dialog(page).getByLabel('Rate', { exact: true }).fill('1.5');
  await rules();
  await dialog(page).getByRole('button', { name: 'Create policy' }).click();
  await expect(page.getByText(`Overtime policy "${name}" created successfully.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('row', { name: `${name}, open details` })).toBeVisible();
}

/** Opens a policy's details from the list. */
async function openPolicy(page: Page, name: string) {
  await page.goto('/payroll/overtime-policies');
  await listLoaded(page);
  await page.getByRole('row', { name: `${name}, open details` }).click();
  await dialogFocused(page);
  await expect(dialog(page).getByRole('heading', { name })).toBeVisible();
}

/** Deletes an unused policy from its details, after the confirmation. */
async function deletePolicy(page: Page, name: string) {
  await openPolicy(page, name);
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(alertDialog(page)).toContainText(name);
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(`Overtime policy "${name}" deleted.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('row', { name: `${name}, open details` })).toHaveCount(0);
}

/** Opens Add overtime once the people are loaded, and chooses EMP007. */
async function addOvertimeForEmployee(page: Page) {
  await page.goto('/attendance/overtime');
  await loaded(page);
  const option = page.getByRole('option', { name: new RegExp(`\\(${EMPLOYEE_CODE}\\)`) });
  await expect(async () => {
    if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape');
    if (await dialog(page).isVisible()) {
      // Opened before the people were loaded: open it again.
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
    await dialogFocused(page);
    await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
    await expect(option).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await option.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

async function fillOvertime(page: Page, date: string, start: string, end: string) {
  await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(date);
  await dialog(page).getByLabel('Overtime start').fill(start);
  await dialog(page).getByLabel('Overtime end').fill(end);
}

/** Deletes this run's pending entries with the reason, each after the confirmation. */
async function deleteOvertime(page: Page, reason: string, count: number) {
  await page.goto('/attendance/overtime');
  await loaded(page);
  await page.getByRole('searchbox', { name: 'Search employee or reason' }).fill(reason);
  await expect(rows(page)).toHaveCount(count, { timeout: 15_000 });
  for (let left = count; left > 0; left--) {
    await rows(page).first().locator('.who').click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(alertDialog(page)).toContainText('Delete overtime entry?');
    const sent = page.waitForResponse(
      (r) => r.request().method() === 'DELETE' && r.url().includes('/api/overtime-records/'),
      { timeout: 30_000 },
    );
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    expect((await sent).ok(), 'the entry is deleted').toBe(true);
    await expect(rows(page)).toHaveCount(left - 1, { timeout: 15_000 });
  }
}

const INTERNS = `${RUN_ID} interns x1.5 then x2`;

// PAY-44, PAY-54 (a, c on the screen, d); mock: "validates after Save only, ends and deletes ..."
test(
  'OTP-RS-02: a policy for interns from 2030 is checked, ended and deleted after a confirmation',
  flow(
    'OTP-RS-02',
    'Payroll looks at the policies by status (PAY-44): the policy for everyone is in force with ' +
      'no end, and it cannot be ended (PAY-54 c). A second policy for everyone is refused ' +
      '(PAY-54 a). A policy for interns from 2030 pays x1.5 for the first 2 hours and x2 after; ' +
      'the form refuses a range without a rate and a rate above x100 before anything is sent, ' +
      'and the server refuses x101 too (PAY-54 d). Payroll ends the policy, cancels the first ' +
      'delete confirmation and deletes it with the second.',
  ),
  async ({ page }) => {
    test.slow();
    const internRow = page.getByRole('row', { name: `${INTERNS}, open details` });
    // The status tabs became the Status select of the Filter drawer ("Upcoming (1)").
    const status = (name: string) => new RegExp(`^${name} \\(\\d+\\)$`);
    const tab = (name: string) =>
      chooseFilter(page, 'Status', name === 'All' ? 'All' : status(name));

    await step('The policy for everyone is in force with no end, and cannot be ended', async () => {
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      const everyone = page.getByRole('row', { name: 'Default, open details' });
      await expect(everyone).toContainText('Everyone');
      await expect(everyone).toContainText('×1.5');
      await expect(everyone).toContainText('No end date');
      await expect(everyone).toContainText('Current');
      await openFilterDrawer(page);
      await openSelect(filterDrawer(page).getByRole('combobox', { name: 'Status', exact: true }));
      const choices = page.getByRole('listbox').getByRole('option');
      await expect(choices.first()).toBeVisible();
      await expect(choices).toHaveText([
        'All',
        status('Current'),
        status('Upcoming'),
        status('Ended'),
      ]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await closeFilterDrawer(page);
      await everyone.click();
      await dialogFocused(page);
      // Every rule in plain words.
      await expect(dialog(page)).toContainText('One request');
      await expect(dialog(page)).toContainText('15 min to 12 h');
      await expect(dialog(page).getByRole('button', { name: 'End', exact: true })).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Close' }).first().click();
      await expect(dialog(page)).toHaveCount(0);
      const policies = await api<
        {
          companyId: number | null;
          jobGradeId: number | null;
          employmentType: string | null;
          effectiveTo: string | null;
        }[]
      >(page, 'GET', '/api/overtime-policies');
      expect(
        policies.json.filter(
          (p) =>
            p.employmentType === 'Intern' &&
            p.companyId === null &&
            p.jobGradeId === null &&
            (p.effectiveTo === null || p.effectiveTo >= '2030-01-01'),
        ),
        'no policy for interns is in force in 2030 yet',
      ).toEqual([]);
    });

    await step('A second policy for everyone is refused', async () => {
      await openDialog(page, 'Add policy');
      await dialog(page).getByLabel('Policy name').fill(INTERNS);
      await dialog(page).getByLabel('Start date').fill('2030-01-01');
      // A new policy starts at an amount per hour; this one pays a multiple.
      await choose(page, 'Paid as', 'Times the hourly rate');
      await dialog(page).getByLabel('Rate', { exact: true }).fill('1.5');
      await dialog(page).getByRole('button', { name: 'Create policy' }).click();
      await expect(dialog(page).getByRole('alert').first()).toContainText(
        'Another version of this group is in force in that period.',
      );
    });

    let sent: Record<string, unknown> = {};
    await step(
      'Interns get x1.5 for 2 hours, then x2; a missing rate and x101 are refused first',
      async () => {
        await choose(page, 'Employment type', 'Intern');
        await dialog(page).getByRole('button', { name: 'Add a range' }).click();
        const save = dialog(page).getByRole('button', { name: 'Create policy' });
        await save.click();
        await expect(dialog(page).getByText('Enter a rate of 0 or more.')).toBeVisible();
        const second = dialog(page).getByLabel('Rate', { exact: true }).last();
        await expect(second).toBeFocused(); // the field the message is about
        await second.fill('101');
        await save.click();
        await expect(dialog(page).getByText('A multiple is at most 100.')).toBeVisible();
        await second.fill('2');
        const request = page.waitForRequest(
          (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/overtime-policies',
        );
        await save.click();
        sent = (await request).postDataJSON() as Record<string, unknown>;
        await expect(
          page.getByText(`Overtime policy "${INTERNS}" created successfully.`),
        ).toBeVisible({ timeout: 15_000 });
        await expect(internRow).toContainText('×1.5 up to 2 h, then ×2');
        await expect(internRow).toContainText('Upcoming');
      },
    );

    await step('It is under Upcoming and found by its name, not under Current', async () => {
      await tab('Upcoming');
      await expect(internRow).toBeVisible();
      await expect(page.getByRole('row', { name: 'Default, open details' })).toHaveCount(0);
      await tab('Current');
      await expect(internRow).toHaveCount(0);
      await tab('All');
      await page.getByRole('searchbox', { name: 'Search by policy or group' }).fill(RUN_ID);
      await expect(rows(page)).toHaveCount(1);
      await expect(internRow).toBeVisible();
    });

    await step('Payroll ends it on 2030-06-30 (the last day is asked first)', async () => {
      await internRow.click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'End', exact: true }).click();
      const end = page.getByRole('dialog', { name: 'End overtime policy?' });
      await expect(end).toBeVisible();
      await dialogFocused(page);
      await end.getByLabel('End date (last day)').fill('2030-06-30');
      await end.getByRole('button', { name: 'End policy' }).click();
      await expect(page.getByText(`Overtime policy "${INTERNS}" ends on 2030-06-30.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('The server refuses a rate above x100 as well', async () => {
      // The body the screen sent, with x101 and dates after the ended policy.
      const body = {
        ...sent,
        name: `${RUN_ID} x101`,
        effectiveFrom: '2031-01-01',
        effectiveTo: null,
        rates: (sent['rates'] as Record<string, unknown>[]).map((r) => ({ ...r, value: 101 })),
      };
      const refused = await api(page, 'POST', '/api/overtime-policies', body);
      expect(refused.status, refused.text).toBe(400);
      expect(refused.text).toContain('a multiple at most 100');
    });

    await step('Cancel on the delete confirmation keeps the policy', async () => {
      await openPolicy(page, INTERNS);
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(alertDialog(page)).toContainText('Delete overtime policy?');
      await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(internRow).toBeVisible();
    });

    await step('Delete, confirmed, removes it', () => deletePolicy(page, INTERNS));
  },
);

const LIMITS = `${RUN_ID} 30 to 240 min`;

// ATT-75, ATT-32, ATT-74 (c), PAY-58 (day off)
test(
  'OTP-RS-03: a company policy allows overtime requests of 30 to 240 minutes only',
  flow(
    'OTP-RS-03',
    'How short and how long one overtime request may be is a rule of the policy, not of the ' +
      'program (ATT-75). A policy for APEX Technologies in July 2024 allows 30 to 240 minutes. ' +
      'For EMP007 on a July date the request form turns red at 29 and 241 minutes and sends ' +
      'nothing; the server refuses both too; 30 minutes on a working day and 240 minutes on a ' +
      'Sunday, which has no shift to overlap (ATT-74 c, PAY-58), are filed. A second entry on ' +
      'the same day is refused (ATT-32). Outside July the policy for everyone (15 minutes to 12 ' +
      'hours) applies. The pending entries and the policy are deleted after a confirmation.',
  ),
  async ({ page }) => {
    test.slow();
    const reason = `${RUN_ID} limits`;
    const message = 'Duration must be between 30 and 240 minutes.';

    await step('Payroll adds the policy: requests of 30 to 240 minutes in July 2024', async () => {
      await addCompanyPolicy(page, LIMITS, '2024-07-01', '2024-07-31', async () => {
        await dialog(page).getByLabel('Shortest request').fill('30');
        await dialog(page).getByLabel('Longest request').fill('240');
      });
      await openPolicy(page, LIMITS);
      await expect(dialog(page)).toContainText('30 min to 4 h');
      await dialog(page).getByRole('button', { name: 'Close' }).first().click();
      await expect(dialog(page)).toHaveCount(0);
    });

    const [weekday, other] = await freeDays(page, 7, MIDWEEK, 2);
    const [restDay] = await freeDays(page, 7, REST_DAY, 1);

    await step('The request form learns the limits of the date, nothing more', async () => {
      expect(await limitsOn(page, weekday)).toEqual({
        minMinutes: 30,
        maxMinutes: 240,
        isEligible: true,
        promptAfterCheckOut: true,
        showMissingRequest: true,
        promptMinMinutes: 30,
      });
      // June is not covered: the policy for everyone applies.
      expect(await limitsOn(page, '2024-06-12')).toEqual({
        minMinutes: 15,
        maxMinutes: 720,
        isEligible: true,
        promptAfterCheckOut: expect.any(Boolean),
        showMissingRequest: expect.any(Boolean),
        promptMinMinutes: expect.any(Number),
      });
    });

    await step('29 and 241 minutes turn the total red and send nothing', async () => {
      let posts = 0;
      const count = (r: { method(): string; url(): string }) => {
        if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/overtime-records') posts++;
      };
      page.on('request', count);
      await addOvertimeForEmployee(page);
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
      const total = dialog(page).locator('.total');
      const add = dialog(page).getByRole('button', { name: 'Add overtime entry' });
      for (const end of ['20:29', '00:01']) {
        await fillOvertime(page, weekday, '20:00', end);
        await expect(total).toHaveAttribute('data-state', 'bad');
        await expect(total).toContainText(message);
        await add.click();
        await expect(dialog(page).locator('mat-error').filter({ hasText: message })).toBeVisible();
      }
      page.off('request', count);
      expect(posts, 'no request is sent').toBe(0);

      await fillOvertime(page, weekday, '20:00', '20:30');
      await expect(total).toHaveAttribute('data-state', 'ok');
      await expect(total).toContainText('0.5 h');
      await add.click();
      await expect(page.getByText(/Overtime entry for .* added \(0\.5 h\)\./)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('The server refuses 29 and 241 minutes as well', async () => {
      for (const endTime of ['20:29', '00:01']) {
        const refused = await api(page, 'POST', '/api/overtime-records', {
          employeeId: EMPLOYEE_ID,
          date: other,
          startTime: '20:00',
          endTime,
          reason,
        });
        expect(refused.status, refused.text).toBe(400);
        expect(refused.text).toMatch(/(Overtime|Duration) must be between 30 and 240 minutes\./);
      }
    });

    await step(
      'A second entry that day is refused; 240 minutes on a Sunday are filed',
      async () => {
        await addOvertimeForEmployee(page);
        await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
        const add = dialog(page).getByRole('button', { name: 'Add overtime entry' });
        await fillOvertime(page, weekday, '21:00', '22:00');
        await add.click();
        await expect(
          dialog(page)
            .getByText(/already recorded/i)
            .first(),
        ).toBeVisible({ timeout: 15_000 });

        // A rest day has no shift to overlap: 10:00 to 14:00 is fine.
        await fillOvertime(page, restDay, '10:00', '14:00');
        await expect(dialog(page).locator('.total')).toContainText('4.0 h');
        await add.click();
        await expect(page.getByText(/Overtime entry for .* added \(4\.0 h\)\./)).toBeVisible({
          timeout: 15_000,
        });
      },
    );

    await step('The two pending entries are deleted after a confirmation', () =>
      deleteOvertime(page, reason, 2),
    );

    await step('The unused policy is deleted', () => deletePolicy(page, LIMITS));
  },
);

const NOT_PAID = `${RUN_ID} not paid`;
const SALARY_LIMIT = `${RUN_ID} basic up to 1`;

// ATT-76, PAY-55 (what the request form learns)
test(
  'OTP-RS-04: overtime of a group that is not paid can still be filed, and says so',
  flow(
    'OTP-RS-04',
    'A company may decide that its people earn no overtime pay for a time (ATT-76). With ' +
      '"Overtime is paid" switched off for APEX Technologies in August 2024, the request form ' +
      'for EMP007 on an August date says the entry will not be paid, and filing still works. ' +
      'A salary limit ("Only up to this basic salary", September 2024) stays private: the form ' +
      'says nothing and the server answers only the shortest and longest request and whether ' +
      'the policy pays (PAY-55). The entry and both policies are deleted.',
  ),
  async ({ page }) => {
    test.slow();
    const reason = `${RUN_ID} not paid`;
    const notPaid = dialog(page).getByText(/does not pay overtime to this employee/);

    await step('Payroll adds a policy that pays no overtime in August 2024', async () => {
      await addCompanyPolicy(page, NOT_PAID, '2024-08-01', '2024-08-31', async () => {
        const paid = dialog(page).getByRole('switch', { name: 'Overtime is paid' });
        await paid.click();
        await expect(paid).toHaveAttribute('aria-checked', 'false');
        await expect(dialog(page).getByLabel('Only up to this basic salary')).toHaveCount(0);
      });
      await openPolicy(page, NOT_PAID);
      await expect(dialog(page)).toContainText('Nobody in this group');
      await dialog(page).getByRole('button', { name: 'Close' }).first().click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('And one that pays only up to a basic salary of 1 in September 2024', () =>
      addCompanyPolicy(page, SALARY_LIMIT, '2024-09-01', '2024-09-30', async () => {
        await dialog(page).getByLabel('Only up to this basic salary').fill('1');
      }),
    );

    const [august] = await freeDays(page, 8, MIDWEEK, 1);
    const [september] = daysOf2024(9, MIDWEEK);

    await step(
      'The server tells the form whether the policy pays, never the salary limit',
      async () => {
        expect(await limitsOn(page, august)).toEqual({
          minMinutes: 15,
          maxMinutes: 720,
          isEligible: false,
        });
        expect(await limitsOn(page, september)).toEqual({
          minMinutes: 15,
          maxMinutes: 720,
          isEligible: true,
        });
      },
    );

    await step(
      'The form says an August entry will not be paid; September says nothing',
      async () => {
        await addOvertimeForEmployee(page);
        await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
        await fillOvertime(page, august, '20:00', '22:00');
        await expect(notPaid).toBeVisible();
        await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(september);
        await expect(notPaid).toHaveCount(0);
        await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(august);
        await expect(notPaid).toBeVisible();
      },
    );

    await step('The August entry can still be filed', async () => {
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      await expect(page.getByText(/Overtime entry for .* added \(2\.0 h\)\./)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('The pending entry is deleted after a confirmation', () =>
      deleteOvertime(page, reason, 1),
    );

    await step('Both unused policies are deleted', async () => {
      await deletePolicy(page, NOT_PAID);
      await deletePolicy(page, SALARY_LIMIT);
    });
  },
);

// ---- OTP-RS-05 to OTP-RS-08: what payroll pays under a policy, and who approves -----------------

/**
 * EMP005 Daniel Carter of APEX Technologies, the employee of PAY-45 and PAY-52, works the General
 * Shift (09:00 to 18:00, Monday to Friday) in the chosen months: freeMonths checks it in his work
 * schedule. (EMP007's earlier days follow a shift change of 2026-12-17 in the local data.)
 */
const WORKER_CODE = 'EMP005';
const WORKER_ID = 5;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

interface Month {
  year: number;
  monthName: string;
  /** The period's name, as payroll shows it ("March 2025"). */
  name: string;
  first: string;
  last: string;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function monthAt(year: number, month: number): Month {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const y = first.getUTCFullYear();
  const m = first.getUTCMonth();
  return {
    year: y,
    monthName: MONTH_NAMES[m],
    name: `${MONTH_NAMES[m]} ${y}`,
    first: isoDay(first),
    last: isoDay(new Date(Date.UTC(y, m + 1, 0))),
  };
}

function addDays(day: string, count: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return isoDay(d);
}

const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** The days of the month on the given weekdays (0 = Sunday). */
function daysIn(month: Month, weekdays: readonly number[]): string[] {
  const days: string[] = [];
  for (let d = month.first; d <= month.last; d = addDays(d, 1)) {
    if (weekdays.includes(weekdayOf(d))) days.push(d);
  }
  return days;
}

const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];

/** Amounts of a payslip line: rounded once, to 2 decimals. */
const round2 = (value: number) => Math.round(value * 100) / 100;
/** An hourly rate the way a payslip line's basis writes it ("12692.31", "15000"). */
const plain = (value: number) => String(round2(value));
/** The later of some dates (yyyy-MM-dd), empty ones ignored. */
const latest = (...days: (string | null)[]) =>
  days
    .filter((d): d is string => !!d)
    .sort()
    .at(-1)!;

interface PolicyDto extends Versioned {
  name: string;
  companyId: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  isDefault: boolean;
  isUsed: boolean;
  lastUsedOn: string | null;
  isEligible: boolean;
  maxBasicSalary: number | null;
  minutesSource: string;
  thresholdMinutes: number;
  dailyCapMinutes: number | null;
  weeklyCapMinutes: number | null;
  monthlyCapMinutes: number | null;
  divisorMethod: string | null;
  divisorValue: number | null;
  hoursMethod: string;
  hoursPerDay: number;
  roundingMode: string;
  roundingMinutes: number;
  nightStart: string | null;
  nightEnd: string | null;
  nightRateType: string | null;
  nightRateValue: number | null;
  lateApproval: string;
  rates: {
    dayType: string;
    fromMinutes: number;
    toMinutes: number | null;
    rateType: string;
    value: number;
  }[];
}

interface Employee {
  id: number;
  employeeCode: string;
  companyId: number;
  joiningDate: string;
  exitDate: string | null;
  employmentStatus: string;
  shiftId: number | null;
  shiftSince: string | null;
  rotationPatternId: number | null;
}

interface PayLine {
  code: string;
  name: string;
  amount: number;
  basis: string;
}

interface PayslipDto {
  id: number;
  employeeId: number;
  basicSalary: number;
  workingDays: number;
  overtimeMinutes: number;
  earnings: PayLine[];
}

interface OvertimeRow {
  overtimeRecordId: number;
  policyName: string;
  date: string;
  kind: string;
  dayType: string;
  approvedMinutes: number;
  minutes: number;
  rateValue: number | null;
  hourlyRate: number | null;
  amount: number;
  note: string | null;
}

interface RunDto extends Versioned {
  periodName: string;
  status: string;
  startDate: string;
}

/** Months this run took (March 2025 is OTP-RS-01's), and the periods it created. */
const reservedMonths = new Set<string>([PERIOD.name]);
const createdRuns = new Set<string>();

/**
 * `count` months in a row, newest first from February 2025 back to `from`, that nobody uses: no
 * payroll period, no overtime entry of anybody, no holiday and no group policy (other than the one
 * for everyone) within a week before or after; with `punchesOf`, no attendance record of that
 * employee either; and EMP005 works the General Shift in them. Approved entries of earlier runs
 * stay forever, so each run takes new months.
 */
async function freeMonths(
  page: Page,
  count: number,
  options: { from: string; accept?: (months: Month[]) => boolean; punchesOf?: number },
): Promise<Month[]> {
  const runs = (await api<RunDto[]>(page, 'GET', '/api/payroll-runs')).json.map(
    (r) => r.periodName,
  );
  const holidays = (await api<{ date: string }[]>(page, 'GET', '/api/holidays')).json;
  const groups = (await api<PolicyDto[]>(page, 'GET', '/api/overtime-policies')).json.filter(
    (p) => !p.isDefault,
  );
  for (let back = 0; back < 120; back++) {
    const months = Array.from({ length: count }, (_, i) =>
      monthAt(2025, 2 - back - (count - 1) + i),
    );
    if (months[0].first < options.from) break;
    if (months.some((m) => runs.includes(m.name) || reservedMonths.has(m.name))) continue;
    if (options.accept && !options.accept(months)) continue;
    const from = addDays(months[0].first, -7);
    const to = addDays(months[count - 1].last, 7);
    if (holidays.some((h) => h.date >= from && h.date <= to)) continue;
    if (groups.some((p) => p.effectiveFrom <= to && (p.effectiveTo ?? '9999-12-31') >= from)) {
      continue;
    }
    const overtime = await api<{ total: number }>(
      page,
      'GET',
      `/api/overtime-records/query?dateFrom=${from}&dateTo=${to}&pageSize=1`,
    );
    if (overtime.json.total > 0) continue;
    if (options.punchesOf) {
      const records = await api<{ total: number }>(
        page,
        'GET',
        `/api/attendance-records/query?employeeId=${options.punchesOf}&dateFrom=${from}&dateTo=${to}&pageSize=1`,
      );
      if (records.json.total > 0) continue;
    }
    if (!(await generalShiftIn(page, months)).has(WORKER_ID)) continue;
    months.forEach((m) => reservedMonths.add(m.name));
    return months;
  }
  throw new Error(`No ${count} free month(s) left after ${options.from}: reseed the database.`);
}

async function companyId(page: Page, name: string): Promise<number> {
  const companies = await api<{ id: number; name: string }[]>(page, 'GET', '/api/companies');
  const company = companies.json.find((c) => c.name === name);
  expect(company, `the company ${name}`).toBeTruthy();
  return company!.id;
}

/** EMP005 of APEX Technologies. Where his shift stands today does not matter, see below. */
async function generalShiftEmployee(page: Page): Promise<Employee> {
  const found = await api<{ items: Employee[] }>(
    page,
    'GET',
    `/api/employees/query?search=${WORKER_CODE}&pageSize=5`,
  );
  const me = found.json.items.find((e) => e.employeeCode === WORKER_CODE)!;
  expect(me.id).toBe(WORKER_ID);
  expect(me.companyId).toBe(await companyId(page, COMPANY));
  return me;
}

interface WorkWeek {
  rows: { employeeId: number; cells: { date: string; kind: string; shiftId: number | null }[] }[];
  shifts: { id: number; startTime: string; endTime: string }[];
}

type ScheduleCell = WorkWeek['rows'][number]['cells'][number];
type ScheduleShift = WorkWeek['shifts'][number];

/**
 * The employees whose work schedule (Attendance > Work Schedules, with its shift timeline and
 * rotations) fits `fits` on every day of the months. A shift or rotation change of today does not
 * reach back to these months.
 */
async function scheduledIn(
  page: Page,
  months: Month[],
  fits: (cell: ScheduleCell, shift: ScheduleShift | undefined) => boolean,
): Promise<Set<number>> {
  const fine = new Map<number, boolean>();
  for (const month of months) {
    const firstMonday = addDays(month.first, -((weekdayOf(month.first) + 6) % 7));
    for (let monday = firstMonday; monday <= month.last; monday = addDays(monday, 7)) {
      const week = (
        await api<WorkWeek>(page, 'GET', `/api/attendance/schedule?weekStart=${monday}`)
      ).json;
      const shifts = new Map(week.shifts.map((s) => [s.id, s]));
      for (const row of week.rows) {
        const good = row.cells
          .filter((c) => c.date >= month.first && c.date <= month.last)
          .every((c) => fits(c, c.shiftId === null ? undefined : shifts.get(c.shiftId)));
        fine.set(row.employeeId, (fine.get(row.employeeId) ?? true) && good);
      }
    }
  }
  return new Set([...fine].filter(([, good]) => good).map(([id]) => id));
}

/**
 * The employees with 09:00 to 18:00 on every weekday of the months and the weekends off: the
 * kinds of day and the shift overlap of the tests below rely on it.
 */
function generalShiftIn(page: Page, months: Month[]): Promise<Set<number>> {
  return scheduledIn(page, months, (cell, shift) => {
    if ([0, 6].includes(weekdayOf(cell.date))) return cell.kind === 'Off';
    return (
      cell.kind === 'Shift' &&
      !!shift?.startTime.startsWith('09:00') &&
      !!shift?.endTime.startsWith('18:00')
    );
  });
}

/**
 * The employees who work a day shift ending by 18:00 on every weekday of the months (weekends
 * are not looked at): an entry from 18:00 to 20:00 on a weekday is then a normal day's overtime
 * outside the shift.
 */
function weekdayShiftIn(page: Page, months: Month[]): Promise<Set<number>> {
  return scheduledIn(page, months, (cell, shift) => {
    if ([0, 6].includes(weekdayOf(cell.date))) return true;
    return (
      cell.kind === 'Shift' &&
      !!shift &&
      shift.startTime < shift.endTime &&
      shift.endTime.slice(0, 5) <= '18:00'
    );
  });
}

/** Files an overtime entry through the API: a precondition of the payroll rule under test. */
async function fileOvertime(
  page: Page,
  employeeId: number,
  date: string,
  start: string,
  end: string,
  reason: string,
): Promise<Versioned> {
  const filed = await api<Versioned>(page, 'POST', '/api/overtime-records', {
    employeeId,
    date,
    startTime: start,
    endTime: end,
    reason,
  });
  expect(filed.status, `overtime of ${date} ${start}-${end}: ${filed.text}`).toBeLessThan(300);
  return filed.json;
}

async function approveOvertime(page: Page, entry: Versioned) {
  const approved = await api(page, 'POST', `/api/overtime-records/${entry.id}/approve`, {
    rowVersion: entry.rowVersion,
  });
  expect(approved.status, approved.text).toBe(200);
}

/** The processing list, searched down to the one period. */
async function runRow(page: Page, name: string): Promise<Locator> {
  await page.goto('/payroll/processing');
  await listLoaded(page);
  await page.getByRole('searchbox', { name: 'Search by period' }).fill(name);
  await expect(periodRows(page)).toHaveCount(1, { timeout: 15_000 });
  const row = periodRows(page).filter({ hasText: name });
  await expect(row).toHaveCount(1);
  return row;
}

/** The review page's heading: the period's name and its status. */
const runHeading = (page: Page) => page.getByRole('heading', { level: 1 });

/** Payroll creates the period as a draft and processes it; returns the run's id. */
async function createAndProcess(page: Page, month: Month): Promise<number> {
  await page.goto('/payroll/processing');
  await openDialog(page, 'New payroll period');
  const shown = dialog(page).locator('.year strong');
  for (let year = Number(await shown.innerText()); year > month.year; year--) {
    await dialog(page).getByRole('button', { name: 'Previous year' }).click();
    await expect(shown).toHaveText(String(year - 1));
  }
  await expect(shown).toHaveText(String(month.year));
  const tile = dialog(page).getByRole('radio', {
    name: new RegExp(`^${month.monthName} ${month.year},`),
  });
  await tile.click();
  await expect(tile).toHaveAttribute('aria-checked', 'true');
  createdRuns.add(month.name);
  await dialog(page).getByRole('button', { name: 'Create period' }).click();
  await expect(page.getByText(`${month.name} created as a draft.`)).toBeVisible();
  await (
    await runRow(page, month.name)
  )
    .getByRole('button', { name: `Process ${month.name}` })
    .click();
  await expect(runHeading(page)).toContainText(`${month.name} payroll`, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Process payroll' }).first().click();
  await expect(dialog(page)).toContainText(`Process ${month.name} payroll?`);
  await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
  await expect(
    page.getByText(`${month.name} processed. Review the payslips, then approve.`),
  ).toBeVisible({ timeout: 30_000 });
  return Number(/\/payroll\/processing\/(\d+)$/.exec(page.url())![1]);
}

async function openRun(page: Page, runId: number, name: string) {
  await page.goto(`/payroll/processing/${runId}`);
  await expect(runHeading(page)).toContainText(`${name} payroll`, { timeout: 15_000 });
  await loaded(page);
}

/** Return to draft (Pending approval) or Reopen (Approved), through the confirmation. */
async function returnToDraft(
  page: Page,
  runId: number,
  name: string,
  action: 'Return to draft' | 'Reopen',
) {
  await openRun(page, runId, name);
  await page.getByRole('button', { name: action }).click();
  await dialogFocused(page);
  await alertDialog(page).getByRole('button', { name: action }).click();
  await expect(page.getByText(`${name} returned to draft.`)).toBeVisible({ timeout: 15_000 });
}

async function deleteRun(page: Page, name: string) {
  const row = await runRow(page, name);
  await expect(row).toContainText('Draft');
  const sent = page.waitForResponse(
    (r) => r.request().method() === 'DELETE' && r.url().includes('/api/payroll-runs/'),
    { timeout: 30_000 },
  );
  await row.getByRole('button', { name: `Delete ${name}` }).click();
  expect((await sent).ok(), `${name} is deleted`).toBe(true);
  createdRuns.delete(name);
}

/** The notes of the run's processing (its warnings), opened as a user would. */
async function processingNotes(page: Page, runId: number, name: string): Promise<Locator> {
  await openRun(page, runId, name);
  const box = page.locator('details').filter({ hasText: /from processing/ });
  await box.locator('summary').click();
  return box.getByRole('listitem');
}

async function payslipOf(page: Page, runId: number, employeeId: number): Promise<PayslipDto> {
  const found = await api<{ items: { id: number }[] }>(
    page,
    'GET',
    `/api/payslips/query?runId=${runId}&employeeId=${employeeId}&pageSize=5`,
  );
  expect(found.json.items, `one payslip of employee ${employeeId}`).toHaveLength(1);
  return (await api<PayslipDto>(page, 'GET', `/api/payslips/${found.json.items[0].id}`)).json;
}

async function overtimeRowsOf(page: Page, payslipId: number): Promise<OvertimeRow[]> {
  return (await api<OvertimeRow[]>(page, 'GET', `/api/payslips/${payslipId}/overtime`)).json;
}

const overtimeLines = (payslip: PayslipDto) => payslip.earnings.filter((l) => l.code === 'OT');

/** Each row of one entry as "Kind DayType minutes xRate". */
const shapeOf = (all: OvertimeRow[], entry: Versioned) =>
  all
    .filter((r) => r.overtimeRecordId === entry.id)
    .map((r) => `${r.kind} ${r.dayType} ${r.minutes} x${r.rateValue ?? '-'}`);

/** Opens the employee's payslip of the run as payroll does: the sheet and its Overtime details. */
async function openPayslip(page: Page, runId: number, code: string) {
  await page.goto(`/payroll/payslips?run=${runId}`);
  await loaded(page);
  await page.getByRole('searchbox', { name: 'Employee name or code' }).fill(code);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(code);
  await rows(page).first().click();
  const sheet = page.getByRole('article', { name: /^Payslip, / });
  await expect(sheet).toContainText(code, { timeout: 15_000 });
  return { sheet, details: page.getByRole('region', { name: 'Overtime details' }) };
}

/** The line of the payslip sheet with that name and basis. */
const sheetLine = (sheet: Locator, name: string, basis: string) =>
  sheet.getByRole('row').filter({ hasText: name }).filter({ hasText: basis });

async function addHoliday(
  page: Page,
  date: string,
  name: string,
  type: string,
  company: number | null,
) {
  const added = await api(page, 'POST', '/api/holidays', {
    date,
    name,
    type,
    companyId: company,
  });
  expect(added.status, added.text).toBeLessThan(300);
}

async function deleteRunHolidays(page: Page) {
  const all = await api<(Versioned & { name: string })[]>(page, 'GET', '/api/holidays');
  for (const holiday of all.json.filter((h) => h.name.startsWith(RUN_ID))) {
    const removed = await api(page, 'DELETE', `/api/holidays/${holiday.id}`, {
      rowVersion: holiday.rowVersion,
    });
    expect(removed.status, removed.text).toBeLessThan(300);
  }
}

/**
 * The policy for everyone as the database holds it, checked to be one a normal-day entry of 2
 * hours is paid by in full: eligible, approved time, no threshold, rounding or caps, and one
 * normal-day range. Its rate is whatever the administrators set (the seed has x1.5 of basic /
 * (working days x 8)); the tests below work the pay out from it.
 */
async function policyForEveryone(page: Page): Promise<PolicyDto> {
  const everyone = (await api<PolicyDto[]>(page, 'GET', '/api/overtime-policies')).json.filter(
    (p) => p.isDefault,
  );
  expect(everyone).toHaveLength(1);
  expect(everyone[0]).toMatchObject({
    isEligible: true,
    maxBasicSalary: null,
    minutesSource: 'Approved',
    thresholdMinutes: 0,
    roundingMode: 'None',
    dailyCapMinutes: null,
    weeklyCapMinutes: null,
    monthlyCapMinutes: null,
    nightStart: null,
  });
  const normal = everyone[0].rates.filter((r) => r.dayType === 'Normal');
  expect(normal.map((r) => `${r.fromMinutes}-${r.toMinutes ?? ''}`)).toEqual(['0-']);
  return everyone[0];
}

/** The row value, hourly rate, payslip basis and amount of a normal day's minutes under it. */
function paidByEveryone(policy: PolicyDto, payslip: PayslipDto, minutes: number) {
  const [rate] = policy.rates.filter((r) => r.dayType === 'Normal');
  const hours = plain(round2(minutes / 60));
  if (rate.rateType === 'FixedPerHour') {
    return {
      value: rate.value,
      hourly: null,
      basis: `${hours} h × ${plain(rate.value)}`,
      amount: round2((rate.value * minutes) / 60),
    };
  }
  expect(rate.rateType, 'the normal-day rate of the policy for everyone').toBe('Multiplier');
  expect(policy.hoursMethod).toBe('Fixed');
  expect(['ActualWorkingDays', 'FixedDays']).toContain(policy.divisorMethod);
  const days = policy.divisorMethod === 'FixedDays' ? policy.divisorValue! : payslip.workingDays;
  const divisor = days * policy.hoursPerDay;
  return {
    value: rate.value,
    hourly: payslip.basicSalary / divisor,
    basis: `${hours} h × ${plain(round2(payslip.basicSalary / divisor))} × ${plain(rate.value)}`,
    amount: round2((payslip.basicSalary * minutes * rate.value) / (divisor * 60)),
  };
}

/** The versions of a policy, oldest first. */
async function policyNamed(page: Page, name: string): Promise<PolicyDto[]> {
  const all = await api<PolicyDto[]>(page, 'GET', '/api/overtime-policies');
  return all.json
    .filter((p) => p.name === name)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

const TIERS = `${RUN_ID} tiers, days and night`;

// PAY-46, PAY-47, PAY-49, PAY-52
test(
  'OTP-RS-05: tiers, rest days, holidays and night pay; another company keeps the policy for everyone',
  flow(
    'OTP-RS-05',
    'A company pays longer overtime more, and rest days, public holidays and night hours more ' +
      'again; the rules are one policy. Payroll adds it for APEX Technologies for one month: ' +
      'basic ÷ (26 days × 8 h), ×1.5 for the first 2 hours and ×2 after, ×2 on a rest day, ×3 ' +
      'on a public holiday, minutes rounded down to 15, and 0.25 × the hourly rate extra from ' +
      '22:00 to 06:00. Payroll processes the month. EMP005 is paid 150 of 160 minutes (PAY-46), ' +
      '4 h of 4 h 10 min on a Saturday at ×2 and 3 h on a public holiday at ×3, while a company ' +
      'holiday of APEX Logistics stays a normal day for him (PAY-47); the night minutes earn a ' +
      'premium line and are not counted twice (PAY-49). An employee of APEX Logistics in the ' +
      'same run is paid under the policy for everyone (PAY-52). The period, the policy and the ' +
      'holidays are removed again.',
  ),
  async ({ page }) => {
    test.setTimeout(600_000);
    const reason = `${RUN_ID} tiers`;
    let other!: Employee;
    let month!: Month;
    let logistics = 0;
    let everyone!: PolicyDto;

    await step(
      'Preconditions: EMP005, an employee of APEX Logistics and a free month',
      async () => {
        await page.goto('/payroll/overtime-policies');
        await listLoaded(page);
        const me = await generalShiftEmployee(page);
        logistics = await companyId(page, 'APEX Logistics');
        const staff = await api<{ items: Employee[] }>(
          page,
          'GET',
          `/api/employees/query?companyId=${logistics}&pageSize=100`,
        );
        const current = staff.json.items
          .filter((e) => e.exitDate === null && e.employmentStatus === 'Active')
          .sort((a, b) => a.joiningDate.localeCompare(b.joiningDate));
        expect(current.length, 'current employees of APEX Logistics').toBeGreaterThan(0);
        [month] = await freeMonths(page, 1, {
          from: latest(me.joiningDate, current[0].joiningDate),
        });
        // Any day shift ending by 18:00 will do: the warehouse shifts of APEX Logistics too.
        const working = await weekdayShiftIn(page, [month]);
        other = current.filter((e) => e.joiningDate <= month.first && working.has(e.id))[0];
        expect(
          other,
          `an employee of APEX Logistics on a day shift ending by 18:00 in ${month.name}`,
        ).toBeTruthy();
        // The pay of the other company is worked out below from the rules of Default.
        everyone = await policyForEveryone(page);
      },
    );

    await step('Payroll adds the policy: tiers, kinds of day, rounding and night', async () => {
      await addCompanyPolicy(page, TIERS, month.first, month.last, async () => {
        await choose(page, 'Divided by', 'A fixed number of days');
        await dialog(page).getByLabel('Days', { exact: true }).fill('26');
        await expect(dialog(page).getByLabel('Hours a day')).toHaveValue('8');
        const every = dialog(page).getByRole('group', { name: 'Every day' });
        await every.getByRole('button', { name: 'Add a range' }).click();
        await expect(every.getByLabel('Up to')).toHaveValue('120');
        await every.getByLabel('Rate', { exact: true }).last().fill('2');
        // The other kinds of day start as a copy of the normal day.
        await dialog(page).getByRole('switch', { name: 'Same rate every day' }).click();
        for (const [kind, rate] of [
          ['Rest day', '2'],
          ['Public holiday', '3'],
        ]) {
          const group = dialog(page).getByRole('group', { name: kind });
          await group
            .getByRole('button', { name: /^Remove the range/ })
            .last()
            .click();
          await expect(group.getByLabel('Rate', { exact: true })).toHaveCount(1);
          await group.getByLabel('Rate', { exact: true }).fill(rate);
        }
        await choose(page, 'Rounding', 'Down');
        await dialog(page).getByLabel('Round to').fill('15');
        await dialog(page).getByRole('switch', { name: 'Extra pay for overtime at night' }).click();
        await dialog(page).getByLabel('Night starts').fill('22:00');
        await dialog(page).getByLabel('Night ends').fill('06:00');
        await choose(page, 'Extra pay', 'Times the hourly rate');
        await dialog(page).getByLabel('Extra rate').fill('0.25');
      });
      const [saved] = await policyNamed(page, TIERS);
      expect(saved).toMatchObject({
        divisorMethod: 'FixedDays',
        divisorValue: 26,
        hoursPerDay: 8,
        roundingMode: 'Down',
        roundingMinutes: 15,
        nightRateType: 'Multiplier',
        nightRateValue: 0.25,
      });
      expect(saved.nightStart).toMatch(/^22:00/);
      expect(saved.nightEnd).toMatch(/^06:00/);
      const rates = (dayType: string) =>
        saved.rates
          .filter((r) => r.dayType === dayType)
          .map((r) => `${r.fromMinutes}-${r.toMinutes ?? ''} x${r.value}`);
      expect(rates('Normal')).toEqual(['0-120 x1.5', '120- x2']);
      expect(rates('RestDay')).toEqual(['0- x2']);
      expect(rates('PublicHoliday')).toEqual(['0- x3']);
      expect(rates('CompanyHoliday')).toEqual(['0-120 x1.5', '120- x2']);
    });

    const weekdays = daysIn(month, MONDAY_TO_FRIDAY);
    const day = {
      tiers: weekdays[0],
      logisticsHoliday: weekdays[1],
      publicHoliday: weekdays[2],
      evening: weekdays[4],
      morning: weekdays[6],
      other: weekdays[8],
      saturday: daysIn(month, [6])[0],
    };

    await step('HR marks a public holiday and a company holiday of APEX Logistics', async () => {
      // Preconditions, through the API: the holiday screen pages one year at a time.
      await addHoliday(page, day.publicHoliday, `${RUN_ID} public holiday`, 'Public', null);
      await addHoliday(page, day.logisticsHoliday, `${RUN_ID} Logistics day`, 'Company', logistics);
    });

    const entries: Record<string, Versioned> = {};
    await step('The overtime is filed and approved', async () => {
      const plan: [string, number, string, string, string][] = [
        ['tiers', WORKER_ID, day.tiers, '18:00', '20:40'],
        ['logisticsHoliday', WORKER_ID, day.logisticsHoliday, '18:00', '20:00'],
        ['publicHoliday', WORKER_ID, day.publicHoliday, '10:00', '13:00'],
        ['saturday', WORKER_ID, day.saturday, '10:00', '14:10'],
        ['evening', WORKER_ID, day.evening, '20:00', '01:00'],
        ['morning', WORKER_ID, day.morning, '04:00', '07:00'],
        ['other', other.id, day.other, '18:00', '20:00'],
      ];
      for (const [key, employeeId, date, start, end] of plan) {
        entries[key] = await fileOvertime(page, employeeId, date, start, end, reason);
        await approveOvertime(page, entries[key]);
      }
    });

    const runId = await step(`Payroll creates and processes ${month.name}`, () =>
      createAndProcess(page, month),
    );

    let hourly = '';
    await step('EMP005: each entry is paid by its tier, kind of day and night window', async () => {
      const payslip = await payslipOf(page, runId, WORKER_ID);
      const basic = payslip.basicSalary;
      const all = await overtimeRowsOf(page, payslip.id);
      // PAY-46: 160 minutes, rounded down to 150: 120 at x1.5 and 30 at x2.
      expect(shapeOf(all, entries['tiers'])).toEqual([
        'Overtime Normal 120 x1.5',
        'Overtime Normal 30 x2',
      ]);
      const tiers = all.filter((r) => r.overtimeRecordId === entries['tiers'].id);
      expect(tiers[0].approvedMinutes).toBe(160);
      expect(tiers[0].note).toBe('Rounded from 160 minutes.');
      expect(tiers[0].hourlyRate).toBeCloseTo(basic / 208, 3);
      expect(tiers[0].amount).toBeCloseTo((basic * 120 * 1.5) / (208 * 60), 3);
      expect(tiers[1].amount).toBeCloseTo((basic * 30 * 2) / (208 * 60), 3);
      // PAY-47: a Saturday is a rest day, the public holiday counts, Logistics' day does not.
      expect(shapeOf(all, entries['saturday'])).toEqual(['Overtime RestDay 240 x2']);
      expect(all.find((r) => r.overtimeRecordId === entries['saturday'].id)!.note).toBe(
        'Rounded from 250 minutes.',
      );
      expect(shapeOf(all, entries['publicHoliday'])).toEqual(['Overtime PublicHoliday 180 x3']);
      expect(shapeOf(all, entries['logisticsHoliday'])).toEqual(['Overtime Normal 120 x1.5']);
      // PAY-49: the minutes inside 22:00 to 06:00 earn the premium on top.
      expect(shapeOf(all, entries['evening'])).toEqual([
        'Overtime Normal 120 x1.5',
        'Overtime Normal 180 x2',
        'NightPremium Normal 180 x0.25',
      ]);
      expect(shapeOf(all, entries['morning'])).toEqual([
        'Overtime Normal 120 x1.5',
        'Overtime Normal 60 x2',
        'NightPremium Normal 120 x0.25',
      ]);
      // The night minutes are not counted twice: 150 + 120 + 180 + 240 + 300 + 180.
      expect(payslip.overtimeMinutes).toBe(1170);

      hourly = plain(basic / 208);
      const expected = [
        ['Overtime – Normal day', `8 h × ${hourly} × 1.5`, 480, 1.5],
        ['Overtime – Normal day', `4.5 h × ${hourly} × 2`, 270, 2],
        ['Overtime – Rest day', `4 h × ${hourly} × 2`, 240, 2],
        ['Overtime – Public holiday', `3 h × ${hourly} × 3`, 180, 3],
        ['Overtime night premium', `5 h × ${hourly} × 0.25`, 300, 0.25],
      ] as const;
      const lines = overtimeLines(payslip);
      expect(lines.map((l) => `${l.name} | ${l.basis}`).sort()).toEqual(
        expected.map(([name, basis]) => `${name} | ${basis}`).sort(),
      );
      for (const [name, basis, minutes, rate] of expected) {
        const line = lines.find((l) => l.name === name && l.basis === basis)!;
        expect(line.amount, `${name} ${basis}`).toBeCloseTo(
          round2((basic * minutes * rate) / (208 * 60)),
          2,
        );
      }
    });

    await step('The payslip shows the lines and how each entry was paid', async () => {
      const { sheet, details } = await openPayslip(page, runId, WORKER_CODE);
      for (const [name, basis] of [
        ['Overtime – Normal day', `8 h × ${hourly} × 1.5`],
        ['Overtime – Normal day', `4.5 h × ${hourly} × 2`],
        ['Overtime – Rest day', `4 h × ${hourly} × 2`],
        ['Overtime – Public holiday', `3 h × ${hourly} × 3`],
        ['Overtime night premium', `5 h × ${hourly} × 0.25`],
      ]) {
        await expect(sheetLine(sheet, name, basis)).toBeVisible();
      }
      await expect(details.getByText('Rounded from 160 minutes.')).toBeVisible();
      await expect(details.getByText('Rounded from 250 minutes.')).toBeVisible();
      await expect(details.getByRole('row').filter({ hasText: 'Night premium' })).toHaveCount(2);
      await expect(details.getByRole('row').filter({ hasText: 'Public holiday' })).toHaveCount(1);
      await expect(details.getByRole('row').filter({ hasText: 'Rest day' })).toHaveCount(1);
    });

    await step('PAY-52: APEX Logistics is paid under the policy for everyone', async () => {
      const payslip = await payslipOf(page, runId, other.id);
      const all = await overtimeRowsOf(page, payslip.id);
      const paid = paidByEveryone(everyone, payslip, 120);
      expect(all.map((r) => `${r.policyName} ${r.kind} ${r.minutes} x${r.rateValue}`)).toEqual([
        `Default Overtime 120 x${paid.value}`,
      ]);
      const lines = overtimeLines(payslip);
      expect(lines.map((l) => `${l.name} | ${l.basis}`)).toEqual([`Overtime pay | ${paid.basis}`]);
      expect(lines[0].amount).toBeCloseTo(paid.amount, 2);
    });

    await step('Payroll returns the period to draft and deletes it', async () => {
      await returnToDraft(page, runId, month.name, 'Return to draft');
      await deleteRun(page, month.name);
    });

    await step('The unused policy and the two holidays are deleted', async () => {
      await deletePolicy(page, TIERS);
      await deleteRunHolidays(page);
    });
  },
);

const CAPS = `${RUN_ID} caps 2 h, 5 h a week, 10 h a month`;

// PAY-48
test(
  'OTP-RS-06: caps per entry, week and month cut overtime in date order, across payslips too',
  flow(
    'OTP-RS-06',
    'A company caps paid overtime: at most 2 hours per entry, 5 hours a week (Monday to Sunday) ' +
      'and 10 hours a calendar month, at 1,000 an hour. EMP005 works more than that in a month ' +
      'that starts mid-week. Payroll processes that month: the entries are cut in date order ' +
      'and the details say why ("Over the daily cap." / weekly / monthly); the run warns about ' +
      'the minutes that were not paid. Then the month before is processed: the week that runs ' +
      'into the next month counts what that payslip already paid. Both periods and the policy ' +
      'are removed again.',
  ),
  async ({ page }) => {
    test.setTimeout(600_000);
    const reason = `${RUN_ID} caps`;
    let before!: Month;
    let month!: Month;

    await step('Preconditions: EMP005 and two free months; the later starts mid-week', async () => {
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      const me = await generalShiftEmployee(page);
      [before, month] = await freeMonths(page, 2, {
        from: me.joiningDate,
        // Tuesday to Thursday: the 1st and the 2nd share a week with days of the month before.
        accept: ([, later]) => [2, 3, 4].includes(weekdayOf(later.first)),
      });
    });

    await step('Payroll adds the policy: 1,000 an hour with three caps', () =>
      addCompanyPolicy(page, CAPS, before.first, month.last, async () => {
        await choose(page, 'Paid as', 'Amount per hour');
        await dialog(page).getByLabel('Rate', { exact: true }).fill('1000');
        await dialog(page).getByLabel('Paid at most per entry').fill('120');
        await dialog(page).getByLabel('Paid at most a week').fill('300');
        await dialog(page).getByLabel('Paid at most a month').fill('600');
      }),
    );

    // The week of the 1st starts in the month before; the next weeks are inside the month.
    const first = month.first;
    const weekStart = addDays(first, -((weekdayOf(first) + 6) % 7));
    const monday2 = addDays(weekStart, 7);
    const plan: [string, string, string][] = [
      ['first', first, '20:00'],
      ['second', addDays(first, 1), '20:00'],
      ['long', monday2, '21:00'],
      ['tuesday', addDays(monday2, 1), '20:00'],
      ['weekCapped', addDays(monday2, 2), '20:00'],
      ['monthCapped', addDays(monday2, 7), '20:00'],
      ['before', weekStart, '20:00'],
    ];
    const entries: Record<string, Versioned> = {};
    await step('Seven entries of EMP005 from 18:00 are filed and approved', async () => {
      for (const [key, date, end] of plan) {
        entries[key] = await fileOvertime(page, WORKER_ID, date, '18:00', end, reason);
        await approveOvertime(page, entries[key]);
      }
    });

    const runId = await step(`Payroll processes ${month.name} first`, () =>
      createAndProcess(page, month),
    );

    await step('The entries are cut in date order: per entry, then week, then month', async () => {
      const payslip = await payslipOf(page, runId, WORKER_ID);
      const all = await overtimeRowsOf(page, payslip.id);
      const paid = (key: string) => {
        const row = all.find((r) => r.overtimeRecordId === entries[key].id)!;
        return `${row.approvedMinutes}>${row.minutes} ${row.note ?? ''}`.trim();
      };
      expect(paid('first')).toBe('120>120');
      expect(paid('second')).toBe('120>120');
      expect(paid('long')).toBe('180>120 Over the daily cap.');
      expect(paid('tuesday')).toBe('120>120');
      expect(paid('weekCapped')).toBe('120>60 Over the weekly cap.');
      expect(paid('monthCapped')).toBe('120>60 Over the monthly cap.');
      expect(all.some((r) => r.overtimeRecordId === entries['before'].id)).toBe(false);
      expect(overtimeLines(payslip).map((l) => `${l.name} | ${l.basis} | ${l.amount}`)).toEqual([
        'Overtime pay | 10 h × 1000 | 10000',
      ]);
      const notes = await processingNotes(page, runId, month.name);
      await expect(
        notes.filter({
          hasText: `${WORKER_CODE}: 180 approved overtime minutes over a cap were not paid.`,
        }),
      ).toHaveCount(1);
      const { details } = await openPayslip(page, runId, WORKER_CODE);
      for (const cap of ['daily', 'weekly', 'monthly']) {
        await expect(details.getByText(`Over the ${cap} cap.`)).toBeVisible();
      }
    });

    const beforeId = await step(`Payroll processes ${before.name} after it`, () =>
      createAndProcess(page, before),
    );

    await step('The shared week counts what the later payslip already paid', async () => {
      const payslip = await payslipOf(page, beforeId, WORKER_ID);
      const all = await overtimeRowsOf(page, payslip.id);
      const row = all.find((r) => r.overtimeRecordId === entries['before'].id)!;
      // 240 of the 300 minutes of that week are on the later payslip: 60 are left.
      expect(`${row.approvedMinutes}>${row.minutes} ${row.note}`).toBe(
        '120>60 Over the weekly cap.',
      );
      expect(overtimeLines(payslip).map((l) => `${l.name} | ${l.basis} | ${l.amount}`)).toEqual([
        'Overtime pay | 1 h × 1000 | 1000',
      ]);
      const notes = await processingNotes(page, beforeId, before.name);
      await expect(
        notes.filter({
          hasText: `${WORKER_CODE}: 60 approved overtime minutes over a cap were not paid.`,
        }),
      ).toHaveCount(1);
    });

    await step('Both periods return to draft and are deleted; then the policy', async () => {
      await returnToDraft(page, beforeId, before.name, 'Return to draft');
      await deleteRun(page, before.name);
      await returnToDraft(page, runId, month.name, 'Return to draft');
      await deleteRun(page, month.name);
      await deletePolicy(page, CAPS);
    });
  },
);

const PUNCHES = `${RUN_ID} at most the punched time`;

// PAY-56, PAY-51
test(
  'OTP-RS-07: the punched time limits the pay; a used policy is revised from a later date only',
  flow(
    'OTP-RS-07',
    'A company pays only overtime that the punches prove: "Approved, at most the punched time", ' +
      'at 1,000 an hour. EMP005 checked out at 19:00 on one day (an approved adjustment makes ' +
      'the attendance record) and has no punches on another; 18:00 to 20:00 is approved on both. ' +
      'Payroll processes the month: the first entry pays 60 minutes ("Reduced to the punched ' +
      'time."), the second nothing ("No matching punches.") and the run warns about it (PAY-56). ' +
      'The policy is now used, so payroll revises it to 2,000: a first day on or before the last ' +
      'overtime on a payslip is refused, a later one creates a version with the same group and ' +
      'end while the old one ends the day before, and the payslip does not change (PAY-51). The ' +
      'period and both versions (the newest first) are removed again.',
  ),
  async ({ page }) => {
    test.setTimeout(600_000);
    const reason = `${RUN_ID} punches`;
    let month!: Month;

    await step('Preconditions: EMP005 and a free month without his attendance', async () => {
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      const me = await generalShiftEmployee(page);
      [month] = await freeMonths(page, 1, {
        from: me.joiningDate,
        punchesOf: WORKER_ID,
      });
    });

    await step('Payroll adds the policy: 1,000 an hour, at most the punched time', () =>
      addCompanyPolicy(page, PUNCHES, month.first, month.last, async () => {
        await choose(page, 'Paid as', 'Amount per hour');
        await dialog(page).getByLabel('Rate', { exact: true }).fill('1000');
        await choose(page, 'Time that counts', 'Approved, at most the punched time');
      }),
    );

    const weekdays = daysIn(month, MONDAY_TO_FRIDAY);
    const punched = weekdays[0];
    const unpunched = weekdays[3];
    await step(`EMP005 worked 09:00 to 19:00 on ${punched} (an approved adjustment)`, async () => {
      // A precondition, through the API: the adjustment screens are tested in attendance.flow.
      const filed = await api<Versioned>(page, 'POST', '/api/attendance-adjustments', {
        employeeId: WORKER_ID,
        date: punched,
        requestedCheckIn: '09:00',
        requestedCheckOut: '19:00',
        requestedStatus: null,
        reason,
      });
      expect(filed.status, filed.text).toBeLessThan(300);
      const approved = await api(
        page,
        'POST',
        `/api/attendance-adjustments/${filed.json.id}/approve`,
        { rowVersion: filed.json.rowVersion },
      );
      expect(approved.status, approved.text).toBe(200);
      const records = await api<{
        items: { date: string; checkIn: string | null; checkOut: string | null }[];
      }>(
        page,
        'GET',
        `/api/attendance-records/query?employeeId=${WORKER_ID}&dateFrom=${month.first}&dateTo=${month.last}&pageSize=50`,
      );
      expect(
        records.json.items.map(
          (r) => `${r.date} ${r.checkIn?.slice(0, 5)}-${r.checkOut?.slice(0, 5)}`,
        ),
      ).toEqual([`${punched} 09:00-19:00`]);
    });

    const entries: Versioned[] = [];
    await step('18:00 to 20:00 is approved on both days', async () => {
      for (const date of [punched, unpunched]) {
        const entry = await fileOvertime(page, WORKER_ID, date, '18:00', '20:00', reason);
        await approveOvertime(page, entry);
        entries.push(entry);
      }
    });

    const runId = await step(`Payroll processes ${month.name}`, () =>
      createAndProcess(page, month),
    );

    let before: { rows: OvertimeRow[]; lines: PayLine[] } = { rows: [], lines: [] };
    await step('Only the punched hour is paid, and the run says so', async () => {
      const payslip = await payslipOf(page, runId, WORKER_ID);
      const all = await overtimeRowsOf(page, payslip.id);
      const of = (entry: Versioned) => {
        const row = all.find((r) => r.overtimeRecordId === entry.id)!;
        return `${row.kind} ${row.minutes} ${row.amount} ${row.note}`;
      };
      expect(of(entries[0])).toBe('Overtime 60 1000 Reduced to the punched time.');
      expect(of(entries[1])).toBe('None 0 0 No matching punches.');
      expect(overtimeLines(payslip).map((l) => `${l.name} | ${l.basis} | ${l.amount}`)).toEqual([
        'Overtime pay | 1 h × 1000 | 1000',
      ]);
      before = { rows: all, lines: overtimeLines(payslip) };
      const notes = await processingNotes(page, runId, month.name);
      await expect(
        notes.filter({
          hasText: `${WORKER_CODE}: 1 overtime entries have no matching punches and were not paid.`,
        }),
      ).toHaveCount(1);
      const { details } = await openPayslip(page, runId, WORKER_CODE);
      await expect(details.getByText('Reduced to the punched time.')).toBeVisible();
      await expect(details.getByText('No matching punches.')).toBeVisible();
      await expect(details.getByRole('row').filter({ hasText: 'Not paid' })).toHaveCount(1);
    });

    let lastUsed = '';
    await step('Revise: a first day on the last overtime on a payslip is refused', async () => {
      const [used] = await policyNamed(page, PUNCHES);
      expect(used.isUsed).toBe(true);
      lastUsed = used.lastUsedOn!;
      expect(lastUsed).toBe(unpunched);
      await openPolicy(page, PUNCHES);
      await expect(dialog(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Revise' }).click();
      await expect(page.getByRole('heading', { name: 'Revise overtime policy' })).toBeVisible();
      await dialogFocused(page);
      await expect(
        dialog(page).getByText(`After ${lastUsed}, the last overtime on a payslip`),
      ).toBeVisible();
      await dialog(page).getByLabel('Start date').fill(lastUsed);
      await dialog(page).getByLabel('Rate', { exact: true }).fill('2000');
      await dialog(page).getByRole('button', { name: 'Create new version' }).click();
      await expect(
        dialog(page)
          .getByText(new RegExp(`Must be after ${lastUsed}\\.`))
          .first(),
      ).toBeVisible({ timeout: 15_000 });
    });

    const newFrom = addDays(unpunched, 1);
    await step(
      'A later first day creates the new version; the old one ends the day before',
      async () => {
        await dialog(page).getByLabel('Start date').fill(newFrom);
        await dialog(page).getByRole('button', { name: 'Create new version' }).click();
        await expect(
          page.getByText(`Overtime policy "${PUNCHES}" revised successfully.`),
        ).toBeVisible({ timeout: 15_000 });
        const versions = await policyNamed(page, PUNCHES);
        const company = versions[0].companyId;
        expect(
          versions.map(
            (v) =>
              `${v.companyId} ${v.effectiveFrom}..${v.effectiveTo} ` +
              `${v.rates[0].rateType} ${v.rates[0].value} used=${v.isUsed}`,
          ),
        ).toEqual([
          `${company} ${month.first}..${addDays(newFrom, -1)} FixedPerHour 1000 used=true`,
          `${company} ${newFrom}..${month.last} FixedPerHour 2000 used=false`,
        ]);
        await expect(page.getByRole('row', { name: `${PUNCHES}, open details` })).toHaveCount(2);
      },
    );

    await step('The payslip already made does not change', async () => {
      const payslip = await payslipOf(page, runId, WORKER_ID);
      expect(await overtimeRowsOf(page, payslip.id)).toEqual(before.rows);
      expect(overtimeLines(payslip)).toEqual(before.lines);
    });

    await step('The period is removed; the newest version first, then the first one', async () => {
      await returnToDraft(page, runId, month.name, 'Return to draft');
      await deleteRun(page, month.name);
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      // The list shows the newest version of a group first.
      await page
        .getByRole('row', { name: `${PUNCHES}, open details` })
        .first()
        .click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(alertDialog(page)).toContainText('takes over its end date');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Overtime policy "${PUNCHES}" deleted.`)).toBeVisible({
        timeout: 15_000,
      });
      const left = await policyNamed(page, PUNCHES);
      expect(left.map((v) => `${v.effectiveFrom}..${v.effectiveTo}`)).toEqual([
        `${month.first}..${month.last}`,
      ]);
      await deletePolicy(page, PUNCHES);
    });
  },
);

const LATE = `${RUN_ID} late approvals`;
const PAYROLL_ROLE = `RS Payroll ${RUN_ID}`;
const ROLE_SEARCH = /Search roles/;
const USER_SEARCH = /Search by name or email/;

/** A fresh browser without HR's session, signed in with the account's throwaway password. */
async function signInAs(
  browser: Browser,
  baseURL: string,
  email: string,
  password: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await blockWebFonts(page);
  await page.goto('/login');
  await page.getByLabel('Email, employee ID or phone').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  return { context, page };
}

/**
 * HR gives the first current employee without an account (never EMP005) an account with the
 * payroll role and the password; returns the name and the e-mail to sign in with.
 */
async function createAccount(
  page: Page,
  password: string,
): Promise<{ person: string; email: string }> {
  await page.goto('/settings/users');
  await listLoaded(page);
  await openDialog(page, 'Add user');
  await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
  const first = page
    .getByRole('option')
    .filter({ hasNotText: `(${WORKER_CODE})` })
    .first();
  await expect(first).toBeVisible();
  const person = (await first.innerText()).trim().replace(/\s*\(EMP\d+\)$/, '');
  await first.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await chooseInDialog(page, 'Role', PAYROLL_ROLE);
  // A throwaway password, generated for this run and never printed; the account is deleted below.
  await dialog(page).getByLabel('Initial password').fill(password);
  await dialog(page).getByRole('button', { name: 'Create user' }).click();
  await expect(page.getByText(`User "${person}" created successfully.`)).toBeVisible();
  const found = await api<{ items: { email: string; displayName: string }[] }>(
    page,
    'GET',
    `/api/users/query?search=${encodeURIComponent(person)}&pageIndex=0&pageSize=5`,
  );
  const account = found.json.items.find((u) => u.displayName === person);
  expect(account, `the account of ${person}`).toBeTruthy();
  return { person, email: account!.email };
}

/** A workflow command on a run, sent by whoever is signed in on the page. */
async function runCommand(page: Page, name: string, command: 'process' | 'approve') {
  const runs = await api<RunDto[]>(page, 'GET', '/api/payroll-runs');
  const run = runs.json.find((r) => r.periodName === name);
  expect(run, name).toBeTruthy();
  return api<RunDto>(page, 'POST', `/api/payroll-runs/${run!.id}/${command}`, {
    rowVersion: run!.rowVersion,
  });
}

// PAY-50, PAY-53, PAY-57
test(
  'OTP-RS-08: late approvals, return to draft in order, and whoever set the policy does not approve',
  flow(
    'OTP-RS-08',
    'Overtime is sometimes approved after its month was processed and approved; the policy ' +
      'decides whether it is left out with a warning or paid in the next payroll (PAY-50). HR ' +
      '(Su Myat Noe) sets a policy for one month of APEX Technologies and processes that month; ' +
      'a second payroll user approves it. HR then approves an entry of EMP005 of that month and ' +
      'processes the next one: under "Not paid, with a warning" the run warns and pays nothing; ' +
      'under "Paid in the next payroll", processed by a third payroll user, the entry is paid ' +
      'with the basic and working days of its own month. While the later period holds that ' +
      'overtime, the earlier one cannot return to draft (PAY-53). HR changed the policy, so HR ' +
      'may not approve the later run, nor may whoever processed it; the second user may ' +
      '(PAY-57). Everything returns to draft in order and is deleted with the policy, the two ' +
      'accounts and their role.',
  ),
  async ({ page, browser }, testInfo) => {
    test.setTimeout(900_000);
    const lateReason = `${RUN_ID} approved late`;
    const baseURL = String(testInfo.project.use.baseURL);
    let earlier!: Month;
    let later!: Month;
    const people: string[] = [];
    const sessions: BrowserContext[] = [];
    let preparer!: Page;
    let approver!: Page;

    await step(
      'Preconditions: EMP005 and two free months with different working days',
      async () => {
        await page.goto('/payroll/overtime-policies');
        await listLoaded(page);
        const me = await generalShiftEmployee(page);
        [earlier, later] = await freeMonths(page, 2, {
          from: me.joiningDate,
          accept: ([a, b]) =>
            daysIn(a, MONDAY_TO_FRIDAY).length !== daysIn(b, MONDAY_TO_FRIDAY).length,
        });
      },
    );

    try {
      await step(`HR creates the role "${PAYROLL_ROLE}" and two payroll accounts`, async () => {
        await page.goto('/settings/roles');
        await listLoaded(page);
        await openDialog(page, 'Add role');
        await dialog(page).getByLabel('Role name').fill(PAYROLL_ROLE);
        await dialog(page).getByRole('button', { name: 'Create role' }).click();
        await expect(page.getByText(`Role "${PAYROLL_ROLE}" created successfully.`)).toBeVisible();
        await rowMenu(await findRow(page, ROLE_SEARCH, PAYROLL_ROLE), 'Edit permissions');
        await loaded(page);
        for (const label of [
          'Dashboard View',
          'Payroll View',
          'Payroll Create',
          'Payroll Edit',
          'Payroll Approve',
        ]) {
          await page.getByRole('checkbox', { name: label, exact: true }).check();
        }
        await page.getByRole('button', { name: 'Save permissions' }).click();
        await expect(page.getByText(`Permissions of ${PAYROLL_ROLE} saved.`)).toBeVisible();
        for (const which of ['preparer', 'approver']) {
          const password = randomBytes(18).toString('base64url');
          const { person, email } = await createAccount(page, password);
          people.push(person);
          const signedIn = await signInAs(browser, baseURL, email, password);
          sessions.push(signedIn.context);
          if (which === 'preparer') preparer = signedIn.page;
          else approver = signedIn.page;
        }
      });

      await step('HR adds a policy for the earlier month: late approvals are not paid', () =>
        addCompanyPolicy(page, LATE, earlier.first, earlier.last, async () => {
          await expect(
            dialog(page).getByRole('combobox', { name: 'Approved after its month was processed' }),
          ).toContainText('Not paid, with a warning');
        }),
      );

      const lateDay = daysIn(earlier, MONDAY_TO_FRIDAY)[2];
      const ownDay = daysIn(later, MONDAY_TO_FRIDAY)[2];
      let lateEntry!: Versioned;
      let ownEntry!: Versioned;
      await step('EMP005 files overtime in both months; the later one is approved', async () => {
        lateEntry = await fileOvertime(page, WORKER_ID, lateDay, '18:00', '20:00', lateReason);
        ownEntry = await fileOvertime(
          page,
          WORKER_ID,
          ownDay,
          '18:00',
          '20:00',
          `${RUN_ID} in its month`,
        );
        await approveOvertime(page, ownEntry);
      });

      const earlierId = await step(`HR processes ${earlier.name}`, () =>
        createAndProcess(page, earlier),
      );

      await step(`The second payroll user approves ${earlier.name}`, async () => {
        const approved = await runCommand(approver, earlier.name, 'approve');
        expect(approved.status, approved.text).toBe(200);
        expect(approved.json.status).toBe('Approved');
        await openRun(page, earlierId, earlier.name);
        await expect(runHeading(page)).toContainText(/Approved/);
      });

      await step(`HR approves the ${earlier.name} entry only now`, async () => {
        await page.goto('/attendance/overtime');
        await loaded(page);
        await page.getByRole('searchbox', { name: 'Search employee or reason' }).fill(lateReason);
        await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
        const sent = page.waitForResponse(
          (r) => r.request().method() === 'POST' && /overtime-records\/\d+\/approve/.test(r.url()),
          { timeout: 30_000 },
        );
        await rows(page)
          .first()
          .getByRole('button', { name: /^Approve overtime for/ })
          .click();
        expect((await sent).ok(), 'the approval is saved').toBe(true);
      });

      const laterId = await step(
        `HR processes ${later.name}: the late entry is left out with a warning`,
        async () => {
          const id = await createAndProcess(page, later);
          const notes = await processingNotes(page, id, later.name);
          await expect(
            notes.filter({
              hasText:
                `${WORKER_CODE}: 1 overtime entries approved after their period was ` +
                'processed were not paid.',
            }),
          ).toHaveCount(1);
          const payslip = await payslipOf(page, id, WORKER_ID);
          const all = await overtimeRowsOf(page, payslip.id);
          expect(all.map((r) => r.overtimeRecordId)).toEqual([ownEntry.id]);
          return id;
        },
      );

      await step(`HR returns ${later.name} to draft`, () =>
        returnToDraft(page, laterId, later.name, 'Return to draft'),
      );

      await step('HR changes the unused policy: paid in the next payroll', async () => {
        await openPolicy(page, LATE);
        await dialog(page).getByRole('button', { name: 'Edit' }).click();
        await expect(page.getByRole('heading', { name: 'Edit overtime policy' })).toBeVisible();
        await expect(dialog(page)).toHaveCount(1);
        await dialogFocused(page);
        await choose(page, 'Approved after its month was processed', 'Paid in the next payroll');
        await dialog(page).getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText(`Overtime policy "${LATE}" updated successfully.`)).toBeVisible(
          { timeout: 15_000 },
        );
        const [saved] = await policyNamed(page, LATE);
        expect(saved.lateApproval).toBe('NextPeriod');
      });

      await step(
        `The third payroll user processes ${later.name}: the late entry is paid with its own month`,
        async () => {
          const processed = await runCommand(preparer, later.name, 'process');
          expect(processed.status, processed.text).toBe(200);
          expect(processed.json.status).toBe('Pending Approval');
          const notes = await processingNotes(page, laterId, later.name);
          await expect(
            notes.filter({
              hasText: `${WORKER_CODE}: 1 overtime entries of earlier periods are paid in this run.`,
            }),
          ).toHaveCount(1);
          const own = await payslipOf(page, earlierId, WORKER_ID);
          const now = await payslipOf(page, laterId, WORKER_ID);
          expect(own.workingDays).not.toBe(now.workingDays);
          const all = await overtimeRowsOf(page, now.id);
          const late = all.find((r) => r.overtimeRecordId === lateEntry.id)!;
          expect(`${late.policyName} ${late.date} ${late.minutes}`).toBe(`${LATE} ${lateDay} 120`);
          // The basic and working days of the entry's own month, not of this period.
          const ownDivisor = own.workingDays * 8;
          expect(late.hourlyRate).toBeCloseTo(own.basicSalary / ownDivisor, 3);
          expect(late.amount).toBeCloseTo((own.basicSalary * 120 * 1.5) / (ownDivisor * 60), 3);
          const current = all.find((r) => r.overtimeRecordId === ownEntry.id)!;
          expect(current.policyName).toBe('Default');
          // Paid by the policy for everyone with the basic and working days of this period.
          const byEveryone = paidByEveryone(await policyForEveryone(page), now, 120);
          if (byEveryone.hourly === null) expect(current.hourlyRate).toBeNull();
          else expect(current.hourlyRate).toBeCloseTo(byEveryone.hourly, 3);
          expect(current.amount).toBeCloseTo(byEveryone.amount, 2);
          const { details } = await openPayslip(page, laterId, WORKER_CODE);
          await expect(details.getByRole('row').filter({ hasText: LATE })).toHaveCount(1);
        },
      );

      await step(
        `${earlier.name} cannot return to draft while ${later.name} holds its overtime`,
        async () => {
          await openRun(page, earlierId, earlier.name);
          await page.getByRole('button', { name: 'Reopen' }).click();
          await dialogFocused(page);
          await alertDialog(page).getByRole('button', { name: 'Reopen' }).click();
          await expect(
            page
              .getByText(
                `${later.name} holds overtime of ${earlier.name}. ` +
                  `Return ${later.name} to draft first.`,
              )
              .first(),
          ).toBeVisible({ timeout: 15_000 });
          await openRun(page, earlierId, earlier.name);
          await expect(runHeading(page)).toContainText(/Approved/);
        },
      );

      await step('HR set the policy and may not approve; nor may whoever processed', async () => {
        await openRun(page, laterId, later.name);
        await page.getByRole('button', { name: 'Approve payroll' }).click();
        await expect(dialog(page)).toContainText(`Approve ${later.name} payroll?`);
        await dialog(page).getByRole('button', { name: 'Approve payroll' }).click();
        await expect(
          page
            .getByText(
              'You set an overtime policy this payroll uses, so someone else must approve it.',
            )
            .first(),
        ).toBeVisible({ timeout: 15_000 });
        await openRun(page, laterId, later.name);
        await expect(runHeading(page)).toContainText(/Pending approval/i);
        const own = await runCommand(preparer, later.name, 'approve');
        expect(own.status, own.text).toBe(409);
        expect(own.text).toContain('You processed this payroll period, so you cannot approve it.');
      });

      await step('The second payroll user may approve it', async () => {
        const approved = await runCommand(approver, later.name, 'approve');
        expect(approved.status, approved.text).toBe(200);
        await openRun(page, laterId, later.name);
        await expect(runHeading(page)).toContainText(/Approved/);
      });

      await step('Returning the later period first works; then the earlier one', async () => {
        await returnToDraft(page, laterId, later.name, 'Reopen');
        await deleteRun(page, later.name);
        await returnToDraft(page, earlierId, earlier.name, 'Reopen');
        await deleteRun(page, earlier.name);
        await deletePolicy(page, LATE);
      });
    } finally {
      for (const context of sessions) await context.close();
    }

    await step('HR deletes both accounts, then the role', async () => {
      for (const person of people) {
        await page.goto('/settings/users');
        await listLoaded(page);
        await rowMenu(await findRow(page, USER_SEARCH, person), 'Delete');
        await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
        await expect(page.getByText(`User "${person}" deleted.`)).toBeVisible();
      }
      await page.goto('/settings/roles');
      await listLoaded(page);
      await rowMenu(await findRow(page, ROLE_SEARCH, PAYROLL_ROLE), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Role "${PAYROLL_ROLE}" deleted.`)).toBeVisible();
    });
  },
);

/** Removes what OTP-RS-05 to 08 left after a stop half-way, through the API, as HR. */
async function cleanUpPayrollTests(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ storageState: SESSION_FILE, baseURL });
  const page = await context.newPage();
  try {
    await blockWebFonts(page);
    await page.goto('/payroll/processing');
    await loaded(page);
    // The later periods first: an earlier one cannot return while a later one holds its overtime.
    const runs = ((await api<RunDto[]>(page, 'GET', '/api/payroll-runs')).json ?? [])
      .filter((r) => createdRuns.has(r.periodName) && r.status !== 'Paid')
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
    for (const run of runs) {
      let version = run.rowVersion;
      if (run.status !== 'Draft') {
        const back = await api<Versioned>(
          page,
          'POST',
          `/api/payroll-runs/${run.id}/return-to-draft`,
          { rowVersion: version, reason: `${RUN_ID} clean-up` },
        );
        version = back.json?.rowVersion ?? version;
      }
      await api(page, 'DELETE', `/api/payroll-runs/${run.id}`, { rowVersion: version });
    }
    const pending = await api<{ items: (Versioned & { reason: string })[] }>(
      page,
      'GET',
      `/api/attendance-adjustments/query?search=${RUN_ID}&status=Pending&pageSize=100`,
    );
    for (const adjustment of pending.json?.items ?? []) {
      if (adjustment.reason.includes(RUN_ID)) {
        await api(page, 'DELETE', `/api/attendance-adjustments/${adjustment.id}`, {
          rowVersion: adjustment.rowVersion,
        });
      }
    }
    const holidays = await api<(Versioned & { name: string })[]>(page, 'GET', '/api/holidays');
    for (const holiday of (holidays.json ?? []).filter((h) => h.name.startsWith(RUN_ID))) {
      await api(page, 'DELETE', `/api/holidays/${holiday.id}`, { rowVersion: holiday.rowVersion });
    }
    const roles = await api<(Versioned & { name: string })[]>(page, 'GET', '/api/roles');
    for (const role of (roles.json ?? []).filter((r) => r.name === PAYROLL_ROLE)) {
      const users = await api<{ items: Versioned[] }>(
        page,
        'GET',
        `/api/users/query?roleId=${role.id}&pageIndex=0&pageSize=50`,
      );
      for (const user of users.json?.items ?? []) {
        await api(page, 'DELETE', `/api/users/${user.id}`, { rowVersion: user.rowVersion });
      }
      await api(page, 'DELETE', `/api/roles/${role.id}`, { rowVersion: role.rowVersion });
    }
  } finally {
    await context.close();
  }
}
