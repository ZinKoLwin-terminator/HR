import { Browser, expect, Locator, Page, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  alertDialog,
  blockWebFonts,
  dialog,
  dialogFocused,
  flow,
  futureWeekdays,
  listLoaded,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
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
 *    PAY-RS-07 does the same with April 2025 (March 2025 belongs to the overtime-policy flows).
 *  - No salary of a seed employee is changed or deleted: refusals are tried only where the system
 *    refuses before it changes anything (her own salary, outside her band).
 * A safety net (afterAll) removes this run's periods, salary assignment, structure and component
 * if a test stopped half-way: a forgotten Draft period would block processing of every later month.
 *
 * The screens: salary components are grouped in an Earnings and a Deductions table, salary
 * structures are cards, and a component, structure or salary row opens its details on a click,
 * where Edit and Delete sit. A period is processed, approved and returned to draft on its own
 * review page (/payroll/processing/<id>); the period list only offers Process, Review, View and
 * Delete per row. Deleting a draft period is sent when the Undo window of its message has passed.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 14.
 */

const EMPLOYEE_CODE = 'EMP006';
const PERSON = 'Hnin Ei Phyu';
/** Six characters of the run id, for codes with a short maximum length (structure code: 10). */
const SHORT = RUN_ID.slice(-6);
const COMPONENT = { code: `C-${SHORT}`, name: `RS Site allowance ${SHORT}` };
const STRUCTURE = { code: `S-${SHORT}`, name: `RS Field staff ${SHORT}` };
const TAX = /Sample income tax/;
/** Two months of 2025: the payroll screen offers the current and earlier years. */
const EARLIER = { year: 2025, month: 'January', name: 'January 2025' };
const LATER = { year: 2025, month: 'February', name: 'February 2025' };
/** The period of PAY-RS-07 (March 2025 belongs to the overtime-policy flows). */
const APRIL = { year: 2025, month: 'April', name: 'April 2025' };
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
async function searchRow(
  page: Page,
  searchLabel: string | RegExp,
  text: string,
  rowsOf: (page: Page) => Locator = rows,
): Promise<Locator> {
  await page.getByRole('searchbox', { name: searchLabel }).fill(text);
  await expect(rowsOf(page).filter({ hasText: text })).toHaveCount(1, { timeout: 15_000 });
  await expect(rowsOf(page)).toHaveCount(1, { timeout: 15_000 });
  return rowsOf(page).filter({ hasText: text });
}

/**
 * Rows of the payroll periods table (processing and history). Both screens also have a chart with
 * a table alternative, so the shared `rows` would count those rows too.
 */
const periodRows = (page: Page) =>
  page
    .getByRole('table', { name: 'Payroll periods', exact: true })
    .locator('tbody > tr:has(> td):not(:has(> td[colspan]))');

/** Reads an amount such as "MMK 1,234,567.89" (any currency format) as a number. */
const amount = (text: string) => Number(text.replace(/[^\d.-]/g, ''));

const SEARCH_CODE = 'Search by code or name';
const SEARCH_PERIOD = 'Search by period';
const SEARCH_SALARY = 'Search by name, employee ID or remarks';

/** Opens a record's details from its row (or card button) and waits for the dialog. */
async function openDetails(page: Page, opener: Locator) {
  await opener.click();
  await expect(dialog(page)).toBeVisible();
  await dialogFocused(page);
}

/** Deletes from the open details dialog after the "permanently removed" confirmation. */
async function deleteFromDetails(page: Page, button: string, toast: string | RegExp) {
  await dialog(page).getByRole('button', { name: button, exact: true }).click();
  await expect(alertDialog(page)).toContainText('permanently removed');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(toast).first()).toBeVisible({ timeout: 15_000 });
}

/** A salary structure's card on the structures page. */
const card = (page: Page, name: string) => page.getByRole('article', { name });

/** Opens a structure's details from its card (searched by code). */
async function openStructure(page: Page) {
  await page.goto('/payroll/salary-structures');
  await loaded(page);
  await page.getByRole('searchbox', { name: SEARCH_CODE }).fill(STRUCTURE.code);
  await expect(page.getByRole('article')).toHaveCount(1, { timeout: 15_000 });
  await openDetails(page, card(page, STRUCTURE.name).getByRole('button', { name: 'View details' }));
}

/** The period list, searched for one period; returns its row. */
async function periodRow(page: Page, name: string): Promise<Locator> {
  await page.goto('/payroll/processing');
  await listLoaded(page);
  return searchRow(page, SEARCH_PERIOD, name, periodRows);
}

/** Creates a draft period for a month of 2025 in the "New payroll period" dialog. */
async function createPeriod(page: Page, p: { year: number; month: string; name: string }) {
  await openDialog(page, 'New payroll period');
  await choosePeriodMonth(page, p.year, p.month);
  await dialog(page).getByRole('button', { name: 'Create period' }).click();
  await expect(page.getByText(`${p.name} created as a draft.`)).toBeVisible();
  createdPeriods.add(p.name);
  await expect(await searchRow(page, SEARCH_PERIOD, p.name, periodRows)).toContainText('Draft');
}

/** Moves the dialog to the year and picks the month tile. */
async function choosePeriodMonth(page: Page, year: number, month: string) {
  const shown = dialog(page).locator('.year strong');
  // One year per click, waiting for each: reading the year again too early would click twice.
  for (let shownYear = Number(await shown.innerText()); shownYear > year; shownYear--) {
    await dialog(page).getByRole('button', { name: 'Previous year' }).click();
    await expect(shown).toHaveText(String(shownYear - 1));
  }
  await expect(shown).toHaveText(String(year));
  const tile = monthTile(page, month, year);
  await tile.click();
  await expect(tile).toHaveAttribute('aria-checked', 'true');
}

const monthTile = (page: Page, month: string, year: number) =>
  dialog(page).getByRole('radio', { name: new RegExp(`^${month} ${year},`) });

/** Deletes a draft period from its row; the delete is sent once its Undo window has passed. */
async function deletePeriod(page: Page, name: string) {
  const row = await periodRow(page, name);
  const sent = page.waitForResponse(
    (r) => r.request().method() === 'DELETE' && r.url().includes('/api/payroll-runs/'),
    { timeout: 30_000 },
  );
  await row.getByRole('button', { name: `Delete ${name}` }).click();
  await expect(page.getByText(`${name} deleted.`)).toBeVisible();
  expect((await sent).ok(), 'the period is deleted').toBe(true);
  createdPeriods.delete(name);
}

/** Opens a period's review page from its row (Process, Review or View). */
async function openRun(page: Page, name: string, action: 'Process' | 'Review' | 'View') {
  const row = await periodRow(page, name);
  await row.getByRole('button', { name: `${action} ${name}` }).click();
  await expect(page).toHaveURL(/\/payroll\/processing\/\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${name} payroll`, {
    timeout: 15_000,
  });
}

/** The status shown in the review page's heading. */
const runStatus = (page: Page) => page.getByRole('heading', { level: 1 });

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

/**
 * Sends a request the screens do not offer (an approval of a draft, a change of a processed
 * period) to show that the API refuses it; returns the status and the answer's text (the message).
 */
async function refusal(
  page: Page,
  method: string,
  path: string,
  body: unknown,
): Promise<{ status: number; text: string }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const response = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json', 'X-XSRF-TOKEN': xsrf },
        body: JSON.stringify(body),
      });
      return { status: response.status, text: await response.text() };
    },
    { method, path, body },
  );
}

/** Processes the draft open on its review page, through the confirmation dialog. */
async function processPeriod(page: Page, name: string) {
  await page.getByRole('button', { name: 'Process payroll' }).first().click();
  await expect(dialog(page)).toContainText(`Process ${name} payroll?`);
  await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
  await expect(page.getByText(`${name} processed. Review the payslips, then approve.`)).toBeVisible(
    {
      timeout: 30_000,
    },
  );
  await expect(runStatus(page)).toContainText(/Pending approval/i);
}

/** Replaces the browser print dialog with a counter (from the next page load on). */
async function countPrints(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number; print: () => void };
    w.__printCalls = 0;
    w.print = () => {
      w.__printCalls++;
    };
  });
}

const printCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls);

/** The salary assignment of an employee that applies on a day (the latest one starting by then). */
async function salaryOn(page: Page, employeeId: number, day: string): Promise<number> {
  const all = await api<{ items: { basicSalary: number; effectiveFrom: string }[] }>(
    page,
    'GET',
    `/api/salary-assignments/query?employeeId=${employeeId}&pageSize=50`,
  );
  const applying = (all.json?.items ?? [])
    .filter((a) => a.effectiveFrom <= day)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  expect(
    applying.length,
    `a salary assignment of employee ${employeeId} on ${day}`,
  ).toBeGreaterThan(0);
  return applying[0].basicSalary;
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
    'PAY-RS-01',
    'Salary components are the building blocks of pay: allowances (earnings) and deductions, as ' +
      'a fixed amount or a percentage. The amount must be above zero, a percentage cannot ' +
      'exceed 100, and each code is unique. A component that a salary structure uses cannot be ' +
      'deleted, because the structure (and the employees on it) depend on it.',
  ),
  async ({ page }) => {
    const create = () => dialog(page).getByRole('button', { name: 'Create component' }).click();

    await step('Payroll opens Salary components and starts a new allowance', async () => {
      await page.goto('/payroll/salary-components');
      await openDialog(page, 'Add component');
      await dialog(page).getByLabel('Code').fill(COMPONENT.code);
      await dialog(page).getByLabel('Component name').fill(COMPONENT.name);
      await dialog(page)
        .getByRole('radio', { name: /^Earning/ })
        .check();
    });

    await step('A percentage of 120% of basic is refused (at most 100)', async () => {
      await dialog(page)
        .getByRole('radio', { name: /^% of basic/ })
        .check();
      await dialog(page).getByLabel('Percentage').fill('120');
      await create();
      await expect(
        dialog(page)
          .getByText(/can’t be more than 100|cannot exceed 100/)
          .first(),
      ).toBeVisible();
    });

    await step('A fixed amount of 0 is refused (must be above zero)', async () => {
      await dialog(page)
        .getByRole('radio', { name: /^Fixed amount/ })
        .check();
      await dialog(page).getByLabel('Monthly amount').fill('0');
      await create();
      await expect(
        dialog(page)
          .getByText(/more than 0|greater than (0|zero)/)
          .first(),
      ).toBeVisible();
    });

    await step('The code HOUSING is already used and is refused', async () => {
      await dialog(page).getByLabel('Monthly amount').fill('25000');
      await dialog(page).getByLabel('Code').fill('HOUSING');
      await create();
      await expect(
        dialog(page)
          .getByText(/already uses this code|already exists/)
          .first(),
      ).toBeVisible();
    });

    await step(`Payroll saves "${COMPONENT.name}" as a fixed 25000 allowance`, async () => {
      await dialog(page).getByLabel('Code').fill(COMPONENT.code);
      await create();
      await expect(
        page.getByText(`Salary component "${COMPONENT.name}" created successfully.`),
      ).toBeVisible();
      const row = await searchRow(page, SEARCH_CODE, COMPONENT.code);
      await expect(page.getByRole('table', { name: /Earnings/ })).toContainText(COMPONENT.name);
      await expect(row).toContainText('Fixed');
      await expect(row).toContainText('25,000');
      await expect(row).toContainText('Active');
    });

    await step('The Housing allowance, which structures use, cannot be deleted', async () => {
      const housing = await searchRow(page, SEARCH_CODE, 'HOUSING');
      await openDetails(page, housing);
      await expect(dialog(page)).toContainText('Used in salary structures');
      await expect(dialog(page).getByRole('button', { name: 'Delete', exact: true })).toHaveCount(
        0,
      );
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
    });
  },
);

// PAY-05, PAY-06, PAY-07 (own data)
test(
  'PAY-RS-02: a salary structure needs an earning; its components are then protected',
  flow(
    'PAY-RS-02',
    'A salary structure is the set of components a group of employees receives, like a set ' +
      'menu. It must contain at least one earning: a structure of deductions only makes no ' +
      'sense. Once the structure uses the new allowance, that allowance can no longer be ' +
      'deleted.',
  ),
  async ({ page }) => {
    const create = () => dialog(page).getByRole('button', { name: 'Create structure' }).click();

    await step('Payroll tries a structure with only the income tax: refused', async () => {
      await page.goto('/payroll/salary-structures');
      await loaded(page);
      // The form gets the components when it opens; opened too early, it has none: reopen it.
      await expect(async () => {
        if (await dialog(page).isVisible()) {
          await dialog(page).getByRole('button', { name: 'Cancel' }).click();
          await expect(dialog(page)).toHaveCount(0);
        }
        await page.getByRole('button', { name: 'Add structure' }).click();
        await expect(dialog(page).getByRole('checkbox', { name: TAX })).toBeVisible({
          timeout: 3_000,
        });
      }).toPass({ timeout: 30_000 });
      await dialogFocused(page);
      await dialog(page).getByLabel('Code').fill(STRUCTURE.code);
      await dialog(page).getByLabel('Structure name').fill(STRUCTURE.name);
      await dialog(page).getByRole('checkbox', { name: TAX }).check();
      await create();
      await expect(
        dialog(page)
          .getByText(/at least one earning/i)
          .first(),
      ).toBeVisible();
    });

    await step(`Payroll adds "${COMPONENT.name}" and saves the structure`, async () => {
      await dialog(page)
        .getByRole('checkbox', { name: new RegExp(COMPONENT.name) })
        .check();
      await create();
      await expect(
        page.getByText(`Salary structure "${STRUCTURE.name}" created successfully.`),
      ).toBeVisible();
      await page.getByRole('searchbox', { name: SEARCH_CODE }).fill(STRUCTURE.code);
      await expect(page.getByRole('article')).toHaveCount(1, { timeout: 15_000 });
      await expect(card(page, STRUCTURE.name)).toContainText(COMPONENT.name);
      await expect(card(page, STRUCTURE.name)).toContainText('Sample income tax');
    });

    await step('The allowance used by the structure can no longer be deleted', async () => {
      await page.goto('/payroll/salary-components');
      await openDetails(page, await searchRow(page, SEARCH_CODE, COMPONENT.code));
      await expect(dialog(page)).toContainText(STRUCTURE.name);
      await expect(dialog(page).getByRole('button', { name: 'Delete', exact: true })).toHaveCount(
        0,
      );
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
    });
  },
);

// PAY-08, PAY-09, PAY-10, PAY-11, PAY-07 (structure in use)
test(
  'PAY-RS-03: a planned raise must fit the grade band; the setup is removed afterwards',
  flow(
    'PAY-RS-03',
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

    /**
     * Opens "Assign salary" and chooses Hnin Ei Phyu. The form gets the list of people when it
     * opens; if it opened before the page had them from the API, it is opened again.
     */
    const start = async () => {
      const option = page.getByRole('option', { name: `${PERSON} · ${EMPLOYEE_CODE}` });
      await loaded(page);
      await expect(async () => {
        if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape');
        if (await dialog(page).isVisible()) {
          await dialog(page).getByRole('button', { name: 'Cancel' }).click();
          await expect(dialog(page)).toHaveCount(0);
        }
        await page.getByRole('button', { name: 'Assign salary', exact: true }).click();
        await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
        await dialogFocused(page);
        await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
        await expect(option).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await option.click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await dialog(page)
        .getByRole('radio', { name: new RegExp(STRUCTURE.name) })
        .check();
    };
    const fill = async (basic: string, from: string) => {
      await dialog(page).getByLabel('Monthly basic salary').fill(basic);
      await dialog(page).getByLabel('Effective from').fill(from);
      await dialog(page).getByRole('button', { name: 'Save salary' }).click();
    };

    await step('HR starts a salary assignment for Hnin Ei Phyu on the new structure', async () => {
      await page.goto('/payroll/employee-salaries');
      await start();
      await dialog(page).getByRole('textbox', { name: 'Remarks' }).fill(remarks);
    });

    await step('A basic salary of 5,000,000, above her G6 band, is refused', async () => {
      await fill('5000000', effective);
      // The form warns at once; the server's refusal (in the banner) is the one to wait for.
      await expect(dialog(page).getByText('Above the G6 band').first()).toBeVisible();
      await expect(dialog(page).locator('.banner')).toContainText(
        'Basic salary must be within the G6 band',
        { timeout: 15_000 },
      );
    });

    await step('A salary starting before she joined (2017-01-01) is refused', async () => {
      await fill('3000000', '2017-01-01');
      // The form warns at once ("on or after" the joining date); the server refuses the save.
      await expect(dialog(page).getByText('Must be on or after 2017-02-20.').first()).toBeVisible();
      await expect(dialog(page).locator('.banner')).toContainText(
        'The salary cannot start before the joining date.',
        { timeout: 15_000 },
      );
    });

    await step(`HR saves 3,000,000 from ${effective}; it is listed as Scheduled`, async () => {
      await fill('3000000', effective);
      await expect(page.getByText(`Salary of ${PERSON} scheduled from`)).toBeVisible();
      await page
        .getByRole('group', { name: 'Rows' })
        .getByRole('button', { name: /^All history/ })
        .click();
      const row = await searchRow(page, SEARCH_SALARY, RUN_ID);
      await expect(row).toContainText(PERSON);
      await expect(row).toContainText(EMPLOYEE_CODE);
      await expect(row).toContainText(STRUCTURE.name);
      await expect(row).toContainText('Scheduled');
    });

    await step('A second salary for her starting on the same date is refused', async () => {
      await start();
      await fill('3100000', effective);
      await expect(
        dialog(page).getByText('This employee already has a salary starting on that date.').first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('The structure used by the planned salary cannot be deleted', async () => {
      await openStructure(page);
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(
        page.getByText(/cannot be deleted because it is used by 1 /).first(),
      ).toBeVisible();
    });

    await step(
      'Clean-up: HR removes the planned salary, the structure and the allowance',
      async () => {
        await page.goto('/payroll/employee-salaries');
        await page
          .getByRole('group', { name: 'Rows' })
          .getByRole('button', { name: /^All history/ })
          .click();
        await openDetails(page, await searchRow(page, SEARCH_SALARY, RUN_ID));
        await deleteFromDetails(page, 'Delete this row', /Salary row ".*" deleted\./);
        await openStructure(page);
        await deleteFromDetails(page, 'Delete', `Salary structure "${STRUCTURE.name}" deleted.`);
        await page.goto('/payroll/salary-components');
        await openDetails(page, await searchRow(page, SEARCH_CODE, COMPONENT.code));
        await deleteFromDetails(page, 'Delete', `Salary component "${COMPONENT.name}" deleted.`);
      },
    );
  },
);

// PAY-14, PAY-15
test(
  'PAY-RS-04: a payroll period cannot be in the future, repeat a month or be paid before it starts',
  flow(
    'PAY-RS-04',
    'Payroll is run once per month for a month that has started. The new-period form does not ' +
      'offer next month or a month that already has a period, and the system refuses a pay ' +
      'date before the period starts. Nothing is saved.',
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
      await openDialog(page, 'New payroll period');
      await expect(dialog(page).locator('.year strong')).toHaveText(String(now.getFullYear()));
    });

    if (next.getFullYear() === now.getFullYear()) {
      await step(`A period for next month (${monthName(next)}) is not offered`, async () => {
        await expect(monthTile(page, monthName(next), now.getFullYear())).toBeDisabled();
        await expect(dialog(page).getByRole('button', { name: 'Next year' })).toBeDisabled();
      });
    }

    // Not the current month: early in a month its period does not exist yet.
    const taken = (
      await api<(Run & { year: number; month: number })[]>(page, 'GET', '/api/payroll-runs')
    ).json.find((r) => r.year === now.getFullYear());
    if (taken) {
      await step(`A second period for ${taken.periodName} is not offered`, async () => {
        const month = monthName(new Date(taken.year, taken.month - 1, 1));
        await expect(monthTile(page, month, taken.year)).toBeDisabled();
      });
    }

    await step('A March 2025 period paid on 15 February 2025 is refused', async () => {
      await choosePeriodMonth(page, 2025, 'March');
      await dialog(page).getByLabel('Pay date').fill('2025-02-15');
      await dialog(page).getByLabel('Pay date').dispatchEvent('change');
      await dialog(page).getByRole('button', { name: 'Create period' }).click();
      await expect(
        dialog(page)
          .getByText(/before the period starts|on or after the period start/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('No period was saved', async () => {
      expect(writes.every((status) => status.startsWith('4'))).toBe(true);
      await page.getByRole('searchbox', { name: SEARCH_PERIOD }).fill('March 2025');
      await loaded(page);
      await expect(periodRows(page).filter({ hasText: 'March 2025' })).toHaveCount(0);
    });
  },
);

// PAY-13, PAY-16, PAY-17, PAY-18, PAY-21, PAY-23, PAY-24, PAY-25, PAY-27, PAY-36
test(
  'PAY-RS-05: process a period, review payslips, refuse self-approval, return to draft, delete',
  flow(
    'PAY-RS-05',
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
    let runId = '';
    let payslipUrl = '';
    let ownPayslipId = '';

    /** Processes the period on its review page; returns the message shown. */
    const processRun = async () => {
      await page.getByRole('button', { name: 'Process payroll' }).first().click();
      await expect(dialog(page)).toContainText(`Process ${LATER.name} payroll?`);
      await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    };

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
      const row = await searchRow(page, SEARCH_PERIOD, LATER.name, periodRows);
      await expect(row.getByRole('button', { name: `Process ${LATER.name}` })).toBeVisible();
      await expect(row.getByRole('button', { name: `Delete ${LATER.name}` })).toBeVisible();
      await expect(row.getByRole('button', { name: /^Review|^View/ })).toHaveCount(0);
      await openRun(page, LATER.name, 'Process');
      runId = /\/payroll\/processing\/(\d+)$/.exec(page.url())![1];
      await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible();
      await processRun();
      await expect(
        page.getByText(`Finish ${EARLIER.name} (Draft) before processing ${LATER.name}.`).first(),
      ).toBeVisible();
      await expect(runStatus(page)).toContainText('Draft');
    });

    await step(`Payroll deletes the unneeded draft ${EARLIER.name}`, async () => {
      await deletePeriod(page, EARLIER.name);
      await page.getByRole('searchbox', { name: SEARCH_PERIOD }).fill(EARLIER.name);
      await expect(periodRows(page).filter({ hasText: EARLIER.name })).toHaveCount(0);
    });

    await step(`Payroll processes ${LATER.name}; it waits for approval`, async () => {
      await openRun(page, LATER.name, 'Process');
      await processRun();
      await expect(
        page.getByText(`${LATER.name} processed. Review the payslips, then approve.`),
      ).toBeVisible({ timeout: 30_000 });
      await expect(runStatus(page)).toContainText(/Pending approval/i);
      await expect(page.getByRole('button', { name: 'Approve payroll' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Return to draft' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Process payroll' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Mark as paid' })).toHaveCount(0);
      const row = await periodRow(page, LATER.name);
      await expect(row).toContainText(/Pending approval/i);
      await expect(row.getByRole('button', { name: `Review ${LATER.name}` })).toBeVisible();
      await expect(row.getByRole('button', { name: /^Process|^Delete/ })).toHaveCount(0);
    });

    await step('The same person tries to approve the run and is refused', async () => {
      await openRun(page, LATER.name, 'Review');
      await page.getByRole('button', { name: 'Approve payroll' }).click();
      await expect(dialog(page)).toContainText(`Approve ${LATER.name} payroll?`);
      await dialog(page).getByRole('button', { name: 'Approve payroll' }).click();
      await expect(
        page
          .getByText(
            'You processed this payroll period, so you cannot approve it. Another approver must do it.',
          )
          .first(),
      ).toBeVisible();
      await expect(runStatus(page)).toContainText(/Pending approval/i);
    });

    await step('The review shows the totals: gross − deductions = net', async () => {
      const totals = page.getByRole('region', { name: 'Payroll totals (sample)' });
      await expect(totals).toBeVisible({ timeout: 15_000 });
      const stat = async (label: string) =>
        amount(
          await totals
            .locator('.total')
            .filter({ has: page.locator('.total__label', { hasText: new RegExp(`^${label}$`) }) })
            .locator('.total__value')
            .innerText(),
        );
      expect(await stat('Payslips')).toBeGreaterThan(0);
      const gross = await stat('Gross pay');
      const deductions = await stat('Deductions');
      const net = await stat('Net pay');
      // The review shows each total rounded to whole kyat, so a sum of two rounded figures may
      // differ from the rounded total by 1.
      expect(Math.abs(gross - deductions - net), 'net = gross − deductions').toBeLessThanOrEqual(1);
      expect(
        Math.abs((await stat('Basic salary')) + (await stat('Allowances & OT')) - gross),
        'gross = basic + allowances',
      ).toBeLessThanOrEqual(1);
    });

    /** Opens a payslip of this run from the Payslips screen. */
    const openPayslip = async (code: string) => {
      await page.goto(`/payroll/payslips?run=${runId}`);
      await loaded(page);
      await expect(page.getByRole('radio', { checked: true })).toContainText('Feb 2025');
      await page.getByRole('searchbox', { name: 'Employee name or code' }).fill(code);
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(rows(page).first()).toContainText(code);
      await rows(page).first().click();
      await expect(page).toHaveURL(/\/payroll\/payslips\/\d+$/);
    };

    await step("Su Myat Noe's own payslip in this run is noted for later", async () => {
      await openPayslip('EMP002');
      ownPayslipId = /(\d+)$/.exec(page.url())![1];
    });

    await step("Hnin Ei Phyu's payslip adds up and masks the bank account", async () => {
      await openPayslip(EMPLOYEE_CODE);
      payslipUrl = new URL(page.url()).pathname;
      const sheet = page.getByRole('article', { name: `Payslip, ${PERSON}, ${LATER.name}` });
      await expect(sheet).toBeVisible({ timeout: 15_000 });
      await expect(sheet.locator('.title__period')).toHaveText(LATER.name);
      await expect(sheet).toContainText(EMPLOYEE_CODE);
      await expect(sheet).toContainText('generated for demonstration only');
      const daysPaid = sheet
        .locator('dt', { hasText: 'Days paid' })
        .locator('xpath=following-sibling::dd');
      await expect(daysPaid).toHaveText('28 / 28');
      const bank = sheet
        .locator('dt', { hasText: 'Bank account' })
        .locator('xpath=following-sibling::dd');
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
      const net = amount(await sheet.locator('.net__amount').innerText());
      expect(
        Math.abs(earnings.total - deductions.total - net),
        'net = gross − deductions',
      ).toBeLessThan(0.02);
    });

    await step('Payroll history lists the processed period', async () => {
      await page.goto('/payroll/history');
      await loaded(page);
      await expect(periodRows(page).filter({ hasText: LATER.name })).toHaveCount(1, {
        timeout: 15_000,
      });
    });

    await step('My Payslips does not show the unapproved payslip to Su Myat Noe', async () => {
      await page.goto('/my/payslips');
      await listLoaded(page);
      await expect(periodRows(page).filter({ hasText: LATER.name })).toHaveCount(0);
      await page.goto(`/my/payslips/${ownPayslipId}`);
      await expect(page.getByText('Payslip not found')).toBeVisible({ timeout: 15_000 });
    });

    await step(`Payroll returns ${LATER.name} to draft with a reason`, async () => {
      await openRun(page, LATER.name, 'Review');
      await page.getByRole('button', { name: 'Return to draft' }).click();
      await dialogFocused(page);
      await expect(alertDialog(page)).toContainText('will be removed');
      await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} recheck overtime`);
      await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
      await expect(page.getByText(`${LATER.name} returned to draft.`)).toBeVisible();
      await expect(runStatus(page)).toContainText('Draft');
    });

    await step('Its payslips are gone and it has left the payroll history', async () => {
      await page.goto(payslipUrl);
      await expect(page.getByText('Payslip not found')).toBeVisible({ timeout: 15_000 });
      await page.goto('/payroll/history');
      await loaded(page);
      await expect(periodRows(page).first()).toBeVisible({ timeout: 15_000 });
      await expect(periodRows(page).filter({ hasText: LATER.name })).toHaveCount(0);
    });

    await step(`Clean-up: Payroll deletes the draft ${LATER.name}`, async () => {
      await deletePeriod(page, LATER.name);
    });
  },
);

// PAY-22, PAY-23, PAY-34
test(
  'PAY-RS-06: a paid period is final; My Payslips shows only released payslips',
  flow(
    'PAY-RS-06',
    'Once a period is paid it is final: it cannot be edited, reprocessed, returned to draft or ' +
      'deleted, only viewed. Each employee sees their own payslips of approved and paid ' +
      'periods in My Payslips, newest first, with the bank account masked and a print button. ' +
      'Nothing is changed.',
  ),
  async ({ page }) => {
    let paid = '';
    await step('Payroll opens a paid period: only View is offered', async () => {
      await page.goto('/payroll/processing');
      await listLoaded(page);
      const row = periodRows(page).filter({ hasText: 'Paid' }).first();
      await expect(row).toBeVisible();
      paid = (await row.locator('a.period').innerText()).trim();
      await expect(row.getByRole('button')).toHaveCount(1);
      await expect(row.getByRole('button', { name: `View ${paid}` })).toBeVisible();
      await row.getByRole('button', { name: `View ${paid}` }).click();
      await expect(page.getByRole('heading', { level: 1 })).toContainText(`${paid} payroll`);
      for (const action of [
        'Process payroll',
        'Approve payroll',
        'Return to draft',
        'Reopen',
        'Mark as paid',
      ]) {
        await expect(page.getByRole('button', { name: action })).toHaveCount(0);
      }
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
      const bank = sheet
        .locator('dt', { hasText: 'Bank account' })
        .locator('xpath=following-sibling::dd');
      await expect(bank).toHaveText(/[•*]{4,}\s?\d{4}$/);
      await expect(page.getByRole('button', { name: /Print payslip/ })).toBeVisible();
    });
  },
);

// PAY-13, PAY-18, PAY-23, PAY-26, PAY-29, PAY-41, PAY-42, PAY-43, PRN-05, PAY-21
test(
  'PAY-RS-07: a processed period is locked and not yet released; payslips print and download; Undo keeps a draft',
  flow(
    'PAY-RS-07',
    'A period can be approved only once it has been processed (PAY-18). Once processed it is ' +
      'locked: it cannot be changed, processed again or deleted until it is returned to draft ' +
      '(PAY-23). Its payslips are not released: the Payslips screen marks the period "Pending ' +
      'approval", warns that the payslips can change and employees cannot see them, and every ' +
      'payslip reads "Not released" (PAY-41, PAY-42). Only people employed in the month get a ' +
      'payslip: whoever joined after April 2025 has none (PAY-29), and a mid-month joiner is paid ' +
      'for her calendar days only (PAY-26). Payroll can print all payslips, one per page in ' +
      'employee-code order (PRN-05), and download one as a PDF or several as a ZIP (PAY-43). ' +
      'Returning to draft asks first; Cancel keeps the run as it is, and a reason is optional ' +
      '(PAY-21). Deleting a draft can be undone. The test runs on April 2025, which it creates ' +
      'and deletes; it never approves or pays it.',
  ),
  async ({ page }) => {
    test.slow();
    let runId = 0;
    let count = 0;
    const runPath = () => `/api/payroll-runs/${runId}`;
    const current = async () =>
      (
        await api<Run & { payDate: string; employeeCount: number; totalNet: number }>(
          page,
          'GET',
          runPath(),
        )
      ).json;
    const payslipSearch = page.getByRole('searchbox', { name: 'Employee name or code' });
    /** Searches the payslips of the period and waits for the server's answer. */
    const searchPayslips = async (text: string) => {
      const answered = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/payslips/query' &&
          new URL(r.url()).searchParams.get('search') === text,
      );
      await payslipSearch.fill(text);
      expect((await answered).ok()).toBe(true);
      await loaded(page);
    };

    await step(`Payroll creates the period ${APRIL.name}`, async () => {
      await page.goto('/payroll/processing');
      await listLoaded(page);
      const existing = (await api<Run[]>(page, 'GET', '/api/payroll-runs')).json.map(
        (r) => r.periodName,
      );
      expect(
        existing,
        `${APRIL.name} must not exist yet (a leftover of an earlier run? delete it first)`,
      ).not.toContain(APRIL.name);
      await createPeriod(page, APRIL);
      await openRun(page, APRIL.name, 'Process');
      runId = Number(/\/payroll\/processing\/(\d+)$/.exec(page.url())![1]);
    });

    await step(
      'PAY-18: a draft cannot be approved (not offered, and the API refuses)',
      async () => {
        await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Approve payroll' })).toHaveCount(0);
        const run = await current();
        const refused = await refusal(page, 'POST', `${runPath()}/approve`, {
          rowVersion: run.rowVersion,
        });
        expect(refused.status, refused.text).toBe(409);
        expect(refused.text).toContain(
          'Only a period pending approval can be approved (this one is Draft).',
        );
        expect((await current()).status).toBe('Draft');
      },
    );

    await step(`Payroll processes ${APRIL.name}; it waits for approval`, async () => {
      await processPeriod(page, APRIL.name);
      count = (await current()).employeeCount;
      expect(count, 'payslips in the run').toBeGreaterThan(0);
    });

    await step(
      'PAY-23: the processed period cannot be changed, reprocessed or deleted',
      async () => {
        const run = await current();
        const change = await refusal(page, 'PUT', runPath(), {
          year: APRIL.year,
          month: 4,
          payDate: run.payDate,
          rowVersion: run.rowVersion,
        });
        expect(change.status, change.text).toBe(409);
        expect(change.text).toContain(
          'Only a draft period can be changed. Return it to draft first.',
        );
        const again = await refusal(page, 'POST', `${runPath()}/process`, {
          rowVersion: run.rowVersion,
        });
        expect(again.status, again.text).toBe(409);
        expect(again.text).toContain(
          'Only a draft period can be processed (this one is Pending Approval).',
        );
        const removed = await refusal(page, 'DELETE', runPath(), { rowVersion: run.rowVersion });
        expect(removed.status, removed.text).toBe(409);
        expect(removed.text).toContain('Only a draft period can be deleted.');
        const after = await current();
        expect(after.status).toBe('Pending Approval');
        expect(after.employeeCount).toBe(count);
      },
    );

    await step(
      'PRN-05: Print payslips prints one payslip per employee, in employee-code order',
      async () => {
        await countPrints(page);
        await page.reload();
        await expect(runStatus(page)).toContainText(/Pending approval/i, { timeout: 15_000 });
        await loaded(page);
        const print = page.getByRole('button', { name: 'Print payslips' });
        await expect(print).toBeEnabled({ timeout: 15_000 });
        await print.click();
        await expect.poll(() => printCalls(page)).toBe(1);
        const sheets = page.locator('app-payslip-sheet.print-only article.payslip');
        await expect(sheets).toHaveCount(count);
        const labels = await sheets.evaluateAll((all) =>
          all.map((e) => e.getAttribute('aria-label') ?? ''),
        );
        expect(labels.every((label) => label.endsWith(`, ${APRIL.name}`))).toBe(true);
        const codes = await sheets.evaluateAll((all) =>
          all.map((e) => /EMP\d{3}/.exec(e.textContent ?? '')?.[0] ?? ''),
        );
        expect(new Set(codes).size, 'one payslip per employee').toBe(count);
        expect(codes).toEqual([...codes].sort());
      },
    );

    await step(
      'PAY-41, PAY-42: Payslips shows the period as pending and not released',
      async () => {
        await page.goto(`/payroll/payslips?run=${runId}`);
        await loaded(page);
        const card = page.getByRole('radio', { checked: true });
        await expect(card).toContainText('Apr 2025', { timeout: 15_000 });
        await expect(card).toContainText('Pending approval');
        const banner = page.getByRole('status').filter({ hasText: 'pending approval' });
        await expect(banner).toContainText(
          `${APRIL.name} is pending approval. These payslips can change and employees can’t see them yet.`,
        );
        await expect(banner.getByRole('link', { name: 'Open payroll run' })).toHaveAttribute(
          'href',
          `/payroll/processing/${runId}`,
        );
        const totals = page.getByRole('region', { name: 'Period totals (sample)' });
        await expect(
          totals.locator('.total').filter({ hasText: 'Payslips' }).locator('.total__value'),
        ).toHaveText(String(count));
        await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
        const shown = await rows(page).count();
        await expect(rows(page).filter({ hasText: 'Not released' })).toHaveCount(shown);
        await expect(rows(page).filter({ hasText: /Released|Viewed by employee/ })).toHaveCount(0);
      },
    );

    await step('PAY-43: three selected payslips download as one ZIP of three PDFs', async () => {
      const codes: string[] = [];
      for (let i = 0; i < 3; i++) {
        codes.push(/EMP\d{3}/.exec(await rows(page).nth(i).innerText())![0]);
        await rows(page).nth(i).getByRole('checkbox').check();
      }
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download 3 PDFs' }).click();
      const file = await download;
      expect(file.suggestedFilename()).toBe('payslips-2025-04.zip');
      const bytes = await readFile(await file.path());
      expect(bytes.subarray(0, 2).toString('latin1'), 'a ZIP archive').toBe('PK');
      const names = new Set(bytes.toString('latin1').match(/payslip-2025-04-EMP\d{3}\.pdf/g));
      expect([...names].sort()).toEqual(codes.map((c) => `payslip-2025-04-${c}.pdf`).sort());
    });

    await step('PAY-29: people who joined after April 2025 have no payslip in it', async () => {
      // EMP052 joined on 2 June 2025, EMP056 on 12 January 2026.
      for (const code of ['EMP052', 'EMP056']) {
        await searchPayslips(code);
        await expect(rows(page)).toHaveCount(0);
        await expect(page.getByText('No payslips found')).toBeVisible();
      }
    });

    await step('PAY-26: Khaing Zar Chi, who joined on 7 April, is paid 24 of 30 days', async () => {
      await searchPayslips('EMP051');
      await expect(rows(page)).toHaveCount(1);
      await rows(page).first().click();
      await expect(page).toHaveURL(/\/payroll\/payslips\/\d+$/);
      const payslipId = Number(/(\d+)$/.exec(page.url())![1]);
      const payslip = await api<{ employeeId: number; employeeCode: string }>(
        page,
        'GET',
        `/api/payslips/${payslipId}`,
      );
      expect(payslip.json.employeeCode).toBe('EMP051');
      const monthly = await salaryOn(page, payslip.json.employeeId, '2025-04-30');
      const sheet = page.getByRole('article', { name: `Payslip, Khaing Zar Chi, ${APRIL.name}` });
      await expect(sheet).toBeVisible({ timeout: 15_000 });
      await expect(
        sheet.locator('dt', { hasText: 'Days paid' }).locator('xpath=following-sibling::dd'),
      ).toHaveText('24 / 30');
      const basic = sheet.getByRole('table', { name: 'Earnings' }).locator('tbody tr').first();
      await expect(basic).toContainText('Prorated, 24 of 30 days');
      expect(
        Math.abs(amount(await basic.locator('td.num').innerText()) - (monthly * 24) / 30),
        'basic = monthly basic × 24 / 30',
      ).toBeLessThan(0.01);
    });

    await step('PAY-43: her payslip downloads as a PDF named by period and code', async () => {
      const download = page.waitForEvent('download');
      await page
        .getByRole('button', { name: 'Download PDF of the payslip for Khaing Zar Chi' })
        .click();
      const file = await download;
      expect(file.suggestedFilename()).toBe('payslip-2025-04-EMP051.pdf');
      const bytes = await readFile(await file.path());
      expect(bytes.subarray(0, 5).toString('latin1'), 'a PDF document').toBe('%PDF-');
    });

    await step('Payroll starts Return to draft and cancels: nothing changes', async () => {
      await page.goto(`/payroll/processing/${runId}`);
      await expect(runStatus(page)).toContainText(/Pending approval/i, { timeout: 15_000 });
      await page.getByRole('button', { name: 'Return to draft' }).click();
      await dialogFocused(page);
      await expect(alertDialog(page)).toContainText(
        `The payslips for ${APRIL.name} will be removed`,
      );
      await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(runStatus(page)).toContainText(/Pending approval/i);
      const run = await current();
      expect(run.status).toBe('Pending Approval');
      expect(run.employeeCount).toBe(count);
    });

    await step(
      'PAY-21: Payroll returns it to draft without a reason; totals go to zero',
      async () => {
        await page.getByRole('button', { name: 'Return to draft' }).click();
        await dialogFocused(page);
        await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
        await expect(page.getByText(`${APRIL.name} returned to draft.`)).toBeVisible();
        await expect(runStatus(page)).toContainText('Draft');
        const run = await current();
        expect(run.status).toBe('Draft');
        expect(run.employeeCount).toBe(0);
        expect(run.totalNet).toBe(0);
      },
    );

    await step('Payroll deletes the draft, then presses Undo: the period stays', async () => {
      const row = await periodRow(page, APRIL.name);
      await row.getByRole('button', { name: `Delete ${APRIL.name}` }).click();
      await expect(periodRows(page).filter({ hasText: APRIL.name })).toHaveCount(0);
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(periodRows(page).filter({ hasText: APRIL.name })).toHaveCount(1);
      expect((await current()).status, 'the period still exists').toBe('Draft');
    });

    await step(`Clean-up: Payroll deletes the draft ${APRIL.name}`, async () => {
      await deletePeriod(page, APRIL.name);
      const gone = await refusal(page, 'GET', runPath(), undefined);
      expect(gone.status).toBe(404);
    });
  },
);

// PAY-38, PAY-39, PAY-12, PAY-28
test(
  'PAY-RS-08: nobody sets their own salary; a single salary row cannot be deleted; the profile shows the salary',
  flow(
    'PAY-RS-08',
    'Nobody changes their own salary, whatever their rights: Su Myat Noe (HR Administrator) ' +
      'cannot give herself a salary. The system says so before it looks at the amount, so even ' +
      'a basic far above her band is answered with "You cannot change your own salary." ' +
      '(PAY-38, PAY-39). An employee needs at least one salary: Sai Htoo Aung, who has a single ' +
      'salary row, is offered Edit but not Delete, while Hnin Ei Phyu with two rows is offered ' +
      'both (PAY-12). The Salary tab of her profile shows the current salary from the server: ' +
      'gross = basic + allowances, net = gross − deductions, and her place in the G6 band ' +
      '(PAY-28). Nothing is saved; no seed salary is changed.',
  ),
  async ({ page }) => {
    const remarks = `${RUN_ID} own salary`;

    await step(
      'Su Myat Noe tries to give herself 99,000,000: refused as her own salary',
      async () => {
        await page.goto('/payroll/employee-salaries');
        await loaded(page);
        const option = page.getByRole('option', { name: 'Su Myat Noe · EMP002' });
        await expect(async () => {
          if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape');
          if (await dialog(page).isVisible()) {
            await dialog(page).getByRole('button', { name: 'Cancel' }).click();
            await expect(dialog(page)).toHaveCount(0);
          }
          await page.getByRole('button', { name: 'Assign salary', exact: true }).click();
          await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
          await dialogFocused(page);
          await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
          await expect(option).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 30_000 });
        await option.click();
        await expect(page.getByRole('listbox')).toHaveCount(0);
        await dialog(page)
          .getByRole('radiogroup', { name: 'Salary structure' })
          .getByRole('radio')
          .first()
          .check();
        await dialog(page).getByLabel('Monthly basic salary').fill('99000000');
        await dialog(page).getByLabel('Effective from').fill(futureWeekdays(1)[0]);
        await dialog(page).getByRole('textbox', { name: 'Remarks' }).fill(remarks);
        const sent = page.waitForResponse(
          (r) =>
            r.request().method() === 'POST' &&
            new URL(r.url()).pathname === '/api/salary-assignments',
        );
        await dialog(page).getByRole('button', { name: 'Save salary' }).click();
        const answer = await sent;
        expect(answer.status(), 'refused before the band rule (409, not 400)').toBe(409);
        const banner = dialog(page).locator('.banner');
        await expect(banner).toContainText('You cannot change your own salary.');
        await expect(banner).not.toContainText('band');
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
      },
    );

    await step('Nothing was saved', async () => {
      const saved = await api<{ items: unknown[] }>(
        page,
        'GET',
        `/api/salary-assignments/query?search=${RUN_ID}&pageSize=50`,
      );
      expect(saved.json.items).toHaveLength(0);
    });

    await step(
      'PAY-12: Sai Htoo Aung has one salary row: Edit is offered, Delete is not',
      async () => {
        await page.goto('/payroll/employee-salaries');
        await listLoaded(page);
        await openDetails(page, await searchRow(page, SEARCH_SALARY, 'EMP056'));
        await expect(dialog(page)).toContainText('Sai Htoo Aung');
        await expect(dialog(page).getByRole('button', { name: 'Edit this row' })).toBeVisible();
        await expect(dialog(page).getByRole('button', { name: 'Delete this row' })).toHaveCount(0);
        await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
        await expect(dialog(page)).toHaveCount(0);
      },
    );

    await step('Hnin Ei Phyu, with two salary rows, is offered Delete (not used)', async () => {
      await openDetails(page, await searchRow(page, SEARCH_SALARY, EMPLOYEE_CODE));
      await expect(dialog(page)).toContainText(PERSON);
      await expect(dialog(page).getByRole('button', { name: 'Delete this row' })).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step("PAY-28: Hnin Ei Phyu's profile shows her current salary", async () => {
      const found = await api<{ items: { id: number; employeeCode: string }[] }>(
        page,
        'GET',
        `/api/employees/query?search=${EMPLOYEE_CODE}&pageSize=10`,
      );
      const id = found.json.items.find((e) => e.employeeCode === EMPLOYEE_CODE)!.id;
      const today = new Date().toISOString().slice(0, 10);
      const basic = await salaryOn(page, id, today);

      await page.goto(`/employees/${id}`);
      await expect(page.getByText(EMPLOYEE_CODE).first()).toBeVisible({ timeout: 15_000 });
      await page.getByRole('tab', { name: 'Salary' }).click();
      await expect(page.getByText('sample data').first()).toBeVisible({ timeout: 15_000 });
      const table = page.getByRole('table', { name: 'Monthly salary breakdown' });
      const value = async (name: RegExp) =>
        amount(await table.getByRole('row', { name }).locator('td').innerText());
      const shownBasic = await value(/^Basic salary/);
      const allowances = await value(/^Allowances/);
      const gross = await value(/^Gross salary/);
      const deductions = await value(/Tax and contributions/);
      const net = await value(/Net salary/);
      expect(shownBasic, 'basic = her current salary assignment').toBeCloseTo(basic, 2);
      expect(Math.abs(shownBasic + allowances - gross), 'gross = basic + allowances').toBeLessThan(
        0.02,
      );
      expect(Math.abs(gross - deductions - net), 'net = gross − deductions').toBeLessThan(0.02);
      await expect(page.getByText(/through the G6 band/)).toBeVisible();
    });
  },
);
