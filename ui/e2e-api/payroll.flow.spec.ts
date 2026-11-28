import { Browser, expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  flow,
  futureWeekdays,
  listLoaded,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Payroll flows on the real system (UI → API → local database), signed in as Su Myat Noe (EMP002,
 * HR Administrator). All money is demonstration data.
 *
 * Every test creates its own records (codes and remarks carry the run id) and deletes them at the
 * end. Irreversible steps are never taken:
 *  - No payroll period is approved or marked as paid. The existing periods (May to November 2026)
 *    are Paid and final, so the processing flow runs on two periods of 2025 that the test creates
 *    itself, processes, returns to draft and deletes. Approval is attempted only to show that the
 *    person who processed a run cannot approve it (separation of duties); a second account would
 *    be needed to approve, and an approved period could only be returned to draft again.
 * A safety net (afterAll) removes this run's periods, salary assignment, structure and component
 * if a test stopped half-way: a forgotten Draft period would block processing of every later month.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 14.
 */

const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const EMPLOYEE_CODE = 'EMP006';
/** Six characters of the run id, for codes with a short maximum length (structure code: 10). */
const SHORT = RUN_ID.slice(-6);
const COMPONENT = { code: `C-${SHORT}`, name: `RS Site allowance ${SHORT}` };
const STRUCTURE = { code: `S-${SHORT}`, name: `RS Field staff ${SHORT}` };
const TAX = 'Sample income tax · Deduction · 5% of gross';
/** Two months of 2025: the payroll screen offers the current and the previous year only. */
const EARLIER = { year: '2025', month: 'January', name: 'January 2025' };
const LATER = { year: '2025', month: 'February', name: 'February 2025' };
/** Periods this run created; only these are touched by the safety net. */
const createdPeriods = new Set<string>();

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

// ---------------------------------------------------------------------------------------------
// Helpers for this module
// ---------------------------------------------------------------------------------------------

/**
 * Calls the API from inside the signed-in app (the session cookie and the anti-forgery token come
 * from the browser). Used only to check preconditions and for the clean-up safety net; every
 * business action in the tests goes through the screens.
 */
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

interface Run {
  id: number;
  periodName: string;
  status: string;
  rowVersion: string;
}

/**
 * Types into the list's search box and waits until the only row left is the one that shows the
 * text. (The shared `findRow` only waits for one row, so after an earlier search that also left
 * one row it can return the old row before the new search has answered.)
 */
async function searchRow(page: Page, searchLabel: RegExp, text: string): Promise<Locator> {
  await page.getByRole('searchbox', { name: searchLabel }).fill(text);
  await expect(rows(page).filter({ hasText: text })).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  return rows(page).filter({ hasText: text });
}

/** Reads an amount such as "MMK 1,234,567.89" (any currency format) as a number. */
const amount = (text: string) => Number(text.replace(/[^\d.-]/g, ''));

/** The row menu offers (or does not offer) the given actions. */
async function expectMenu(row: Locator, offered: string[], notOffered: string[]) {
  const page = row.page();
  await row.getByRole('button', { name: /^Actions for/ }).click();
  for (const name of offered) {
    await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible();
  }
  for (const name of notOffered) {
    await expect(page.getByRole('menuitem', { name, exact: true })).toHaveCount(0);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Deletes a list row after the "permanently removed" confirmation and waits for the toast. */
async function deleteRow(page: Page, row: Locator, toast: string | RegExp) {
  await rowMenu(row, 'Delete');
  await expect(alertDialog(page)).toContainText('permanently removed');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(toast)).toBeVisible();
}

const SEARCH_PERIOD = /Search by period/;

async function createPeriod(page: Page, p: { year: string; month: string; name: string }) {
  await openDialog(page, 'Add payroll period');
  await chooseInDialog(page, 'Year', p.year);
  await chooseInDialog(page, 'Month', p.month);
  await dialog(page).getByRole('button', { name: 'Create payroll period' }).click();
  await expect(page.getByText(`Payroll period "${p.name}" created successfully.`)).toBeVisible();
  createdPeriods.add(p.name);
  await expect(await searchRow(page, SEARCH_PERIOD, p.name)).toContainText('Draft');
}

/** Sums the amount column of a payslip table (Earnings or Deductions), without the total row. */
async function lines(table: Locator): Promise<{ items: number; total: number }> {
  const body = table.locator('tbody tr');
  await expect(body.last()).toBeVisible();
  let items = 0;
  const count = await body.count();
  for (let i = 0; i < count - 1; i++) {
    const cell = body.nth(i).locator('td.num');
    if ((await cell.count()) === 0) continue; // "No deductions"
    items += amount(await cell.innerText());
  }
  return { items, total: amount(await body.last().locator('td.num').innerText()) };
}

// ---------------------------------------------------------------------------------------------
// Safety net: removes what this run created if a test stopped half-way
// ---------------------------------------------------------------------------------------------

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
    const runs = await api<Run[]>(page, 'GET', '/api/payroll-runs');
    for (const run of runs.json ?? []) {
      if (!createdPeriods.has(run.periodName) || run.status === 'Paid') continue;
      let version = run.rowVersion;
      if (run.status !== 'Draft') {
        const back = await api<Run>(page, 'POST', `/api/payroll-runs/${run.id}/return-to-draft`, {
          rowVersion: version,
          reason: `${RUN_ID} clean-up`,
        });
        version = back.json?.rowVersion ?? version;
      }
      await api(page, 'DELETE', `/api/payroll-runs/${run.id}`, { rowVersion: version });
    }
    const assignments = await api<{
      items: { id: number; remarks: string | null; rowVersion: string }[];
    }>(page, 'GET', `/api/salary-assignments/query?search=${RUN_ID}&pageSize=50`);
    for (const a of assignments.json?.items ?? []) {
      if (a.remarks?.includes(RUN_ID)) {
        await api(page, 'DELETE', `/api/salary-assignments/${a.id}`, { rowVersion: a.rowVersion });
      }
    }
    for (const kind of ['salary-structures', 'salary-components']) {
      const all = await api<{ id: number; code: string; rowVersion: string }[]>(
        page,
        'GET',
        `/api/${kind}`,
      );
      for (const item of all.json ?? []) {
        if (item.code === STRUCTURE.code || item.code === COMPONENT.code) {
          await api(page, 'DELETE', `/api/${kind}/${item.id}`, { rowVersion: item.rowVersion });
        }
      }
    }
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

// PAY-01, PAY-02, PAY-03, PAY-04, PAY-07
test(
  'PAY-RS-01: HR adds a salary component; amounts, percentages and codes are checked',
  flow(
    'Salary components are the building blocks of pay: allowances (earnings) and deductions, as ' +
      'a fixed amount or a percentage. The amount must be above zero, a percentage cannot ' +
      'exceed 100, and each code is unique. A component that a salary structure uses cannot be ' +
      'deleted, because the structure (and the employees on it) depend on it.',
  ),
  async ({ page }) => {
    await step('Payroll opens Salary components and starts a new allowance', async () => {
      await page.goto('/payroll/salary-components');
      await openDialog(page, 'Add salary component');
      await dialog(page).getByLabel('Code').fill(COMPONENT.code);
      await dialog(page).getByLabel('Component name').fill(COMPONENT.name);
      await chooseInDialog(page, 'Type', 'Earning (allowance)');
    });

    await step('A percentage of 120% of basic is refused (at most 100)', async () => {
      await chooseInDialog(page, 'Calculation', '% of basic salary');
      await dialog(page).getByLabel('Amount or percentage').fill('120');
      await dialog(page).getByRole('button', { name: 'Create salary component' }).click();
      await expect(
        dialog(page)
          .getByText(/percentage up to 100|cannot exceed 100/)
          .first(),
      ).toBeVisible();
    });

    await step('A fixed amount of 0 is refused (must be above zero)', async () => {
      await chooseInDialog(page, 'Calculation', 'Fixed amount');
      await dialog(page).getByLabel('Amount or percentage').fill('0');
      await dialog(page).getByRole('button', { name: 'Create salary component' }).click();
      await expect(
        dialog(page)
          .getByText(/greater than (0|zero)/)
          .first(),
      ).toBeVisible();
    });

    await step('The code HOUSING is already used and is refused', async () => {
      await dialog(page).getByLabel('Amount or percentage').fill('25000');
      await dialog(page).getByLabel('Code').fill('HOUSING');
      await dialog(page).getByRole('button', { name: 'Create salary component' }).click();
      await expect(
        dialog(page)
          .getByText(/already exists/)
          .first(),
      ).toBeVisible();
    });

    await step(`Payroll saves "${COMPONENT.name}" as a fixed 25000 allowance`, async () => {
      await dialog(page).getByLabel('Code').fill(COMPONENT.code);
      await dialog(page).getByRole('button', { name: 'Create salary component' }).click();
      await expect(
        page.getByText(`Salary component "${COMPONENT.name}" created successfully.`),
      ).toBeVisible();
      const row = await searchRow(page, /Search by code or name/, COMPONENT.code);
      await expect(row).toContainText('Fixed 25000');
      await expect(row).toContainText('Earning');
      await expect(row).toContainText('Active');
    });

    await step('Deleting the Housing allowance, which structures use, is refused', async () => {
      const housing = await searchRow(page, /Search by code or name/, 'HOUSING');
      await rowMenu(housing, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(
        page.getByText(/cannot be deleted because it is used by \d+ salary structure/),
      ).toBeVisible();
      await expect(housing).toBeVisible();
    });
  },
);

// PAY-05, PAY-06, PAY-07 (own data)
test(
  'PAY-RS-02: a salary structure needs an earning; its components are then protected',
  flow(
    'A salary structure is the set of components a group of employees receives, like a set ' +
      'menu. It must contain at least one earning: a structure of deductions only makes no ' +
      'sense. Once the structure uses the new allowance, that allowance can no longer be ' +
      'deleted.',
  ),
  async ({ page }) => {
    await step('Payroll tries a structure with only the income tax: refused', async () => {
      await page.goto('/payroll/salary-structures');
      await openDialog(page, 'Add salary structure');
      await dialog(page).getByLabel('Code').fill(STRUCTURE.code);
      await dialog(page).getByLabel('Structure name').fill(STRUCTURE.name);
      await openSelect(dialog(page).getByRole('combobox', { name: 'Components' }));
      await page.getByRole('option', { name: TAX }).click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Create salary structure' }).click();
      await expect(
        dialog(page)
          .getByText(/at least one earning/i)
          .first(),
      ).toBeVisible();
    });

    await step(`Payroll adds "${COMPONENT.name}" and saves the structure`, async () => {
      await openSelect(dialog(page).getByRole('combobox', { name: 'Components' }));
      await page.getByRole('option', { name: `${COMPONENT.name} · Earning · Fixed 25000` }).click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Create salary structure' }).click();
      await expect(
        page.getByText(`Salary structure "${STRUCTURE.name}" created successfully.`),
      ).toBeVisible();
      const row = await searchRow(page, /Search by code or name/, STRUCTURE.code);
      await expect(row).toContainText(COMPONENT.name);
      await expect(row).toContainText('Sample income tax');
    });

    await step('The allowance used by the structure can no longer be deleted', async () => {
      await page.goto('/payroll/salary-components');
      const row = await searchRow(page, /Search by code or name/, COMPONENT.code);
      await rowMenu(row, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(
        page.getByText(/cannot be deleted because it is used by 1 salary structure/),
      ).toBeVisible();
    });
  },
);

// PAY-08, PAY-09, PAY-10, PAY-11, PAY-07 (structure in use)
test(
  'PAY-RS-03: a planned raise must fit the grade band; the setup is removed afterwards',
  flow(
    'HR plans a raise for Hnin Ei Phyu (grade G6, band 2,800,000 – 4,200,000, joined ' +
      '2017-02-20) from a date next year, on the new structure. The basic salary must lie in her ' +
      'grade band, a salary cannot start before she joined, and she can have only one salary ' +
      'starting on a given date. A future row is shown as "Scheduled" and does not change ' +
      'payroll until that date. While the planned salary uses the structure, the structure ' +
      'cannot be deleted. Finally HR removes the planned salary, the structure and the allowance.',
  ),
  async ({ page }) => {
    test.slow();
    const effective = futureWeekdays(1)[0];
    const remarks = `${RUN_ID} planned raise`;

    const fill = async (basic: string, from: string) => {
      await dialog(page).getByLabel('Monthly basic salary (sample)').fill(basic);
      await dialog(page).getByLabel('Effective from').fill(from);
      await dialog(page).getByRole('button', { name: 'Create salary assignment' }).click();
    };

    await step('HR starts a salary assignment for Hnin Ei Phyu on the new structure', async () => {
      await page.goto('/payroll/employee-salaries');
      await openDialog(page, 'Add salary assignment');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await chooseInDialog(page, 'Salary structure', STRUCTURE.name);
      await dialog(page).getByLabel('Remarks').fill(remarks);
    });

    await step('A basic salary of 5,000,000, above her G6 band, is refused', async () => {
      await fill('5000000', effective);
      await expect(
        dialog(page)
          .getByText(/Basic salary must be within the G6 band/)
          .first(),
      ).toBeVisible();
    });

    await step('A salary starting before she joined (2017-01-01) is refused', async () => {
      await fill('3000000', '2017-01-01');
      await expect(
        dialog(page).getByText('The salary cannot start before the joining date.').first(),
      ).toBeVisible();
    });

    await step(`HR saves 3,000,000 from ${effective}; it is listed as Scheduled`, async () => {
      await fill('3000000', effective);
      await expect(page.getByText(/Salary assignment ".*" created successfully\./)).toBeVisible();
      const row = await searchRow(page, /Search by remarks/, RUN_ID);
      await expect(row).toContainText(EMPLOYEE);
      await expect(row).toContainText(STRUCTURE.name);
      await expect(row).toContainText('Scheduled');
    });

    await step('A second salary for her starting on the same date is refused', async () => {
      await openDialog(page, 'Add salary assignment');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await chooseInDialog(page, 'Salary structure', STRUCTURE.name);
      await fill('3100000', effective);
      await expect(
        dialog(page).getByText('This employee already has a salary starting on that date.').first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    await step('The structure used by the planned salary cannot be deleted', async () => {
      await page.goto('/payroll/salary-structures');
      const row = await searchRow(page, /Search by code or name/, STRUCTURE.code);
      await rowMenu(row, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(/cannot be deleted because it is used by 1 /)).toBeVisible();
    });

    await step(
      'Clean-up: HR removes the planned salary, the structure and the allowance',
      async () => {
        await page.goto('/payroll/employee-salaries');
        await deleteRow(
          page,
          await searchRow(page, /Search by remarks/, RUN_ID),
          /Salary assignment ".*" deleted\./,
        );
        await page.goto('/payroll/salary-structures');
        await deleteRow(
          page,
          await searchRow(page, /Search by code or name/, STRUCTURE.code),
          `Salary structure "${STRUCTURE.name}" deleted.`,
        );
        await page.goto('/payroll/salary-components');
        await deleteRow(
          page,
          await searchRow(page, /Search by code or name/, COMPONENT.code),
          `Salary component "${COMPONENT.name}" deleted.`,
        );
      },
    );
  },
);

// PAY-14, PAY-15
test(
  'PAY-RS-04: a payroll period cannot be in the future, repeat a month or be paid before it starts',
  flow(
    'Payroll is run once per month for a month that has started. The system refuses a period ' +
      'for next month, a second period for a month that already has one, and a pay date before ' +
      'the period starts. Nothing is saved.',
  ),
  async ({ page }) => {
    const writes: string[] = [];
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const monthName = (d: Date) => d.toLocaleString('en-US', { month: 'long' });

    page.on('response', (r) => {
      if (r.url().includes('/api/payroll-runs') && r.request().method() !== 'GET') {
        writes.push(`${r.status()}`);
      }
    });

    await step('Payroll opens Payroll processing and starts a new period', async () => {
      await page.goto('/payroll/processing');
      await openDialog(page, 'Add payroll period');
    });

    if (next.getFullYear() === now.getFullYear()) {
      await step(`A period for next month (${monthName(next)}) is refused`, async () => {
        await chooseInDialog(page, 'Year', String(now.getFullYear()));
        await chooseInDialog(page, 'Month', monthName(next));
        await dialog(page).getByRole('button', { name: 'Create payroll period' }).click();
        await expect(
          dialog(page)
            .getByText(/current or an earlier month|cannot be in the future/)
            .first(),
        ).toBeVisible();
      });
    }

    await step(
      `A second period for ${monthName(now)} ${now.getFullYear()} is refused`,
      async () => {
        await chooseInDialog(page, 'Year', String(now.getFullYear()));
        await chooseInDialog(page, 'Month', monthName(now));
        await dialog(page).getByRole('button', { name: 'Create payroll period' }).click();
        await expect(
          dialog(page)
            .getByText(/already exists/)
            .first(),
        ).toBeVisible();
      },
    );

    await step('A March 2025 period paid on 15 February 2025 is refused', async () => {
      await chooseInDialog(page, 'Year', '2025');
      await chooseInDialog(page, 'Month', 'March');
      await dialog(page).getByLabel('Pay date').fill('2025-02-15');
      await dialog(page).getByRole('button', { name: 'Create payroll period' }).click();
      await expect(
        dialog(page)
          .getByText(/before the period starts|on or after the period start/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    await step('No period was saved', async () => {
      expect(writes.every((status) => status.startsWith('4'))).toBe(true);
      await page.getByRole('searchbox', { name: SEARCH_PERIOD }).fill('March 2025');
      await loaded(page);
      await expect(rows(page).filter({ hasText: 'March 2025' })).toHaveCount(0);
    });
  },
);

// PAY-13, PAY-16, PAY-17, PAY-18, PAY-21, PAY-23, PAY-24, PAY-25, PAY-27, PAY-36
test(
  'PAY-RS-05: process a period, review payslips, refuse self-approval, return to draft, delete',
  flow(
    'Payroll runs month by month: an earlier month that is still open blocks a later one. ' +
      'Processing a Draft creates a payslip for everyone employed in the month and moves the ' +
      'period to Pending Approval; payslips add up (gross = basic + earnings, net = gross − ' +
      'deductions) and show only the last digits of the bank account. Two people are needed: ' +
      'whoever processed the run may not approve it. Employees see a payslip in My Payslips ' +
      'only after approval. If something is wrong, the run is returned to draft, which removes ' +
      'its payslips. The test runs on two periods of 2025 that it creates itself, never ' +
      'approves or pays them (both would need a second person and are final steps), and ' +
      'deletes them at the end.',
  ),
  async ({ page }) => {
    test.slow();
    let payslipUrl = '';
    let ownPayslipId = '';

    await step(`Payroll creates the periods ${EARLIER.name} and ${LATER.name}`, async () => {
      await page.goto('/payroll/processing');
      await listLoaded(page);
      const existing = (await api<Run[]>(page, 'GET', '/api/payroll-runs')).json.map(
        (r) => r.periodName,
      );
      for (const p of [EARLIER, LATER]) {
        expect(
          existing,
          `${p.name} must not exist yet (a leftover of an earlier run? delete it first)`,
        ).not.toContain(p.name);
      }
      await createPeriod(page, EARLIER);
      await createPeriod(page, LATER);
    });

    await step(`Processing ${LATER.name} is refused while ${EARLIER.name} is open`, async () => {
      const row = await searchRow(page, SEARCH_PERIOD, LATER.name);
      await expectMenu(row, ['Process payroll', 'Edit', 'Delete'], ['Approve', 'Return to draft']);
      await rowMenu(row, 'Process payroll');
      await expect(dialog(page)).toContainText(`everyone employed in ${LATER.name}`);
      await dialog(page).getByRole('button', { name: 'Process', exact: true }).click();
      await expect(
        page.getByText(`Finish ${EARLIER.name} (Draft) before processing ${LATER.name}.`),
      ).toBeVisible();
      await expect(row).toContainText('Draft');
    });

    await step(`Payroll deletes the unneeded draft ${EARLIER.name}`, async () => {
      await deleteRow(
        page,
        await searchRow(page, SEARCH_PERIOD, EARLIER.name),
        `Payroll period "${EARLIER.name}" deleted.`,
      );
      createdPeriods.delete(EARLIER.name);
    });

    await step(`Payroll processes ${LATER.name}; it waits for approval`, async () => {
      const row = await searchRow(page, SEARCH_PERIOD, LATER.name);
      await rowMenu(row, 'Process payroll');
      await dialog(page).getByRole('button', { name: 'Process', exact: true }).click();
      await expect(
        page.getByText(
          `${LATER.name} processed. Review the payslips and any warnings, then approve.`,
        ),
      ).toBeVisible({ timeout: 30_000 });
      await expect(row).toContainText('Pending Approval');
      await expectMenu(
        row,
        ['Review', 'Approve', 'Return to draft'],
        ['Process payroll', 'Edit', 'Delete', 'Mark as paid (sample)'],
      );
    });

    await step('The same person tries to approve the run and is refused', async () => {
      const row = await searchRow(page, SEARCH_PERIOD, LATER.name);
      await rowMenu(row, 'Approve');
      await expect(dialog(page)).toContainText(`Approve ${LATER.name}`);
      await dialog(page).getByRole('button', { name: 'Approve' }).click();
      await expect(
        page.getByText(
          'You processed this payroll period, so you cannot approve it. Another approver must do it.',
        ),
      ).toBeVisible();
      await expect(row).toContainText('Pending Approval');
    });

    await step('The review shows the totals: gross − deductions = net', async () => {
      const row = await searchRow(page, SEARCH_PERIOD, LATER.name);
      await rowMenu(row, 'Review');
      await expect(page).toHaveURL(/\/payroll\/processing\/\d+$/);
      await expect(
        page.getByRole('heading', { level: 1, name: `Payroll review · ${LATER.name}` }),
      ).toBeVisible();
      const totals = page.getByRole('region', { name: 'Payroll totals (sample)' });
      await expect(totals).toBeVisible({ timeout: 15_000 });
      const stat = async (label: string) =>
        amount(
          await totals
            .locator('app-stat-card')
            .filter({ hasText: label })
            .locator('.stat__value')
            .innerText(),
        );
      expect(await stat('Employees paid')).toBeGreaterThan(0);
      const gross = await stat('Gross salary');
      const deductions = await stat('Deductions');
      const net = await stat('Net salary');
      expect(Math.abs(gross - deductions - net), 'net = gross − deductions').toBeLessThan(1);
      expect(
        Math.abs((await stat('Basic salary')) + (await stat('Allowances & overtime')) - gross),
      ).toBeLessThan(1);
    });

    await step("Su Myat Noe's own payslip in this run is noted for later", async () => {
      await page.getByRole('searchbox', { name: /Search by employee name or code/ }).fill('EMP002');
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await rows(page).first().click();
      await expect(page).toHaveURL(/\/payroll\/payslips\/\d+$/);
      ownPayslipId = /(\d+)$/.exec(page.url())![1];
      await page.goBack();
    });

    await step("Hnin Ei Phyu's payslip adds up and masks the bank account", async () => {
      await page
        .getByRole('searchbox', { name: /Search by employee name or code/ })
        .fill(EMPLOYEE_CODE);
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await rows(page).first().click();
      await expect(page).toHaveURL(/\/payroll\/payslips\/\d+$/);
      payslipUrl = new URL(page.url()).pathname;
      const sheet = page.getByRole('article', { name: `Payslip, Hnin Ei Phyu, ${LATER.name}` });
      await expect(sheet).toBeVisible({ timeout: 15_000 });
      await expect(sheet).toContainText('SAMPLE PAYSLIP');
      await expect(sheet.getByRole('heading', { level: 1 })).toHaveText(`Payslip · ${LATER.name}`);
      await expect(sheet).toContainText(EMPLOYEE_CODE);
      await expect(sheet).toContainText('28 of 28 calendar days');
      const bank = sheet.locator('dt', { hasText: 'Bank' }).locator('xpath=following-sibling::dd');
      await expect(bank, 'only the last four digits are shown').toHaveText(/[•*]{4,}\s?\d{4}$/);
      const earnings = await lines(sheet.getByRole('table', { name: 'Earnings' }));
      const deductions = await lines(sheet.getByRole('table', { name: 'Deductions' }));
      expect(Math.abs(earnings.items - earnings.total), 'gross = basic + earnings').toBeLessThan(
        0.02,
      );
      expect(
        Math.abs(deductions.items - deductions.total),
        'total deductions = sum of deductions',
      ).toBeLessThan(0.02);
      const net = amount(await sheet.getByRole('region', { name: 'Net salary' }).innerText());
      expect(
        Math.abs(earnings.total - deductions.total - net),
        'net = gross − deductions',
      ).toBeLessThan(0.02);
    });

    await step('Payroll history lists the processed period', async () => {
      await page.goto('/payroll/history');
      await listLoaded(page);
      await expect(rows(page).filter({ hasText: LATER.name })).toHaveCount(1);
    });

    await step('My Payslips does not show the unapproved payslip to Su Myat Noe', async () => {
      await page.goto('/my/payslips');
      await listLoaded(page);
      await expect(rows(page).filter({ hasText: LATER.name })).toHaveCount(0);
      await page.goto(`/my/payslips/${ownPayslipId}`);
      await expect(page.getByText('Payslip not found')).toBeVisible({ timeout: 15_000 });
    });

    await step(`Payroll returns ${LATER.name} to draft with a reason`, async () => {
      await page.goto('/payroll/processing');
      const row = await searchRow(page, SEARCH_PERIOD, LATER.name);
      await rowMenu(row, 'Return to draft');
      await dialogFocused(page);
      await expect(alertDialog(page)).toContainText('will be removed');
      await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} recheck overtime`);
      await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
      await expect(page.getByText(`${LATER.name} returned to draft.`)).toBeVisible();
      await expect(row).toContainText('Draft');
    });

    await step('Its payslips are gone and it has left the payroll history', async () => {
      await page.goto(payslipUrl);
      await expect(page.getByText('Payslip not found')).toBeVisible({ timeout: 15_000 });
      await page.goto('/payroll/history');
      await listLoaded(page);
      await expect(rows(page).filter({ hasText: LATER.name })).toHaveCount(0);
    });

    await step(`Clean-up: Payroll deletes the draft ${LATER.name}`, async () => {
      await page.goto('/payroll/processing');
      await deleteRow(
        page,
        await searchRow(page, SEARCH_PERIOD, LATER.name),
        `Payroll period "${LATER.name}" deleted.`,
      );
      createdPeriods.delete(LATER.name);
    });
  },
);

// PAY-22, PAY-23, PAY-34
test(
  'PAY-RS-06: a paid period is final; My Payslips shows only released payslips',
  flow(
    'Once a period is paid it is final: it cannot be edited, reprocessed, returned to draft or ' +
      'deleted, only reviewed. Each employee sees their own payslips of approved and paid ' +
      'periods in My Payslips, newest first, with the bank account masked and a print button. ' +
      'Nothing is changed.',
  ),
  async ({ page }) => {
    let paid = '';
    await step('Payroll opens a paid period: only Review is offered', async () => {
      await page.goto('/payroll/processing');
      await listLoaded(page);
      const row = rows(page).filter({ hasText: 'Paid' }).first();
      await expect(row).toBeVisible();
      paid = (await row.locator('td').first().innerText()).trim();
      await expectMenu(
        row,
        ['Review'],
        [
          'Edit',
          'Delete',
          'Process payroll',
          'Approve',
          'Mark as paid (sample)',
          'Return to draft',
        ],
      );
    });

    await step(
      `Su Myat Noe opens My Payslips and sees released periods such as ${paid}`,
      async () => {
        await page.goto('/my/payslips');
        await expect(page.getByRole('heading', { level: 1, name: 'My payslips' })).toBeVisible();
        await listLoaded(page);
        await expect(rows(page).filter({ hasText: paid })).toHaveCount(1);
        await expect(rows(page).filter({ hasText: 'Draft' })).toHaveCount(0);
      },
    );

    await step('She opens her latest payslip: her own, masked, printable', async () => {
      await rows(page).first().click();
      await expect(page).toHaveURL(/\/my\/payslips\/\d+$/);
      const sheet = page.getByRole('article', { name: /^Payslip, Su Myat Noe, / });
      await expect(sheet).toBeVisible({ timeout: 15_000 });
      await expect(sheet).toContainText('EMP002');
      const bank = sheet.locator('dt', { hasText: 'Bank' }).locator('xpath=following-sibling::dd');
      await expect(bank).toHaveText(/[•*]{4,}\s?\d{4}$/);
      await expect(page.getByRole('button', { name: /Print payslip/ })).toBeVisible();
    });
  },
);
