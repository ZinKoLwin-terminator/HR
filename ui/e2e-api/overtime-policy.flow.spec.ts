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
 * A safety net (afterAll) removes this run's period and policy if the test stopped half-way.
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
): Promise<{ status: number; json: T }> {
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
    const policies = await api<(Versioned & { name: string })[]>(
      page,
      'GET',
      '/api/overtime-policies',
    );
    for (const policy of policies.json ?? []) {
      if (policy.name === POLICY) {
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
