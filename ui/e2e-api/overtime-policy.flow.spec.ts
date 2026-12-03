import { Browser, expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  dialog,
  dialogFocused,
  flow,
  listLoaded,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
  RUN_ID,
  rows,
  step,
} from './helpers';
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
const SATURDAY = [6];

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
    const tab = (name: string) => page.getByRole('button', { name: new RegExp(`^${name} \\d+$`) });

    await step('The policy for everyone is in force with no end, and cannot be ended', async () => {
      await page.goto('/payroll/overtime-policies');
      await listLoaded(page);
      const everyone = page.getByRole('row', { name: 'Default, open details' });
      await expect(everyone).toContainText('Everyone');
      await expect(everyone).toContainText('×1.5');
      await expect(everyone).toContainText('No end date');
      await expect(everyone).toContainText('Current');
      for (const name of ['All', 'Current', 'Upcoming', 'Ended']) {
        await expect(tab(name)).toBeVisible();
      }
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
      await tab('Upcoming').click();
      await expect(internRow).toBeVisible();
      await expect(page.getByRole('row', { name: 'Default, open details' })).toHaveCount(0);
      await tab('Current').click();
      await expect(internRow).toHaveCount(0);
      await tab('All').click();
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
      'Saturday, which has no shift to overlap (ATT-74 c, PAY-58), are filed. A second entry on ' +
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
    const [saturday] = await freeDays(page, 7, SATURDAY, 1);

    await step('The request form learns the limits of the date, nothing more', async () => {
      expect(await limitsOn(page, weekday)).toEqual({
        minMinutes: 30,
        maxMinutes: 240,
        isEligible: true,
      });
      // June is not covered: the policy for everyone applies.
      expect(await limitsOn(page, '2024-06-12')).toEqual({
        minMinutes: 15,
        maxMinutes: 720,
        isEligible: true,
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
      'A second entry that day is refused; 240 minutes on a Saturday are filed',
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
        await fillOvertime(page, saturday, '10:00', '14:00');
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
