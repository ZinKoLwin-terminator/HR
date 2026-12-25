import { Browser, expect, Locator, Page, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  alertDialog,
  blockWebFonts,
  dialog,
  dialogFocused,
  flow,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
  rows,
  RUN_ID,
  step,
  typedMonth,
} from './helpers';
import {
  chooseFilter,
  closeFilterDrawer,
  closeTryIt,
  filterDrawer,
  openFilterDrawer,
  openRuleForAllCompanies,
  openTryItDrawer,
  showRowsPerPage,
  summaryValue,
} from './list-layout-b';
import { call, employeeIdOf, todayIso, Versioned } from './payroll-support';
import {
  approvePeriod,
  readSplitNote,
  removeApprover,
  removePeriod,
  signInApprover,
} from './real-world-support';
import { SESSION_FILE } from './session';

/**
 * Payroll flows of the monthly pay items and the rules around payroll (UI → API → local database),
 * signed in as Su Myat Noe (EMP002, HR Administrator): pay items, the attendance bonus, Cash and
 * Bank payslips, salary proration, the payslip sheet and its export, the salary components screen
 * and pay item components in a structure. All money is demonstration data. The ids are PAY-59 to
 * PAY-84, PAY-86 and PAY-87 of docs/E2E-TEST-SCENARIOS.md section 14 (PAY-31 and PAY-40 run with PAY-75 and PAY-76).
 *
 * What the tests leave as they found it:
 *  - The current month's period (December 2026 in the seed) is a Draft. PAY-RS-13 and
 *    PAY-RS-20 process it and return it to draft; nobody approves it or marks it as paid.
 *  - October 2025 (PAY-RS-14), November and December 2025 (PAY-RS-18, PAY-RS-19) are created,
 *    processed, returned to draft and deleted. November is approved by a throwaway account, never
 *    paid.
 *  - Every pay item, account change, company rule and fictional employee of a test is removed at
 *    its end; a safety net (afterAll) removes them after a stop half-way.
 * What stays: the rule for all companies of the attendance bonus and of the salary proration
 * cannot be deleted ("Turn it off instead"), so each test that needs one creates it on the first
 * run, reuses it on later runs and turns it off (inactive) at its end. Inactive rules change
 * nothing: the generator pays nobody and payroll prorates by calendar days, as without a rule.
 *
 * The seed's pay item components are used: DIFF-PLUS "Pay difference (+)", DIFF-MINUS "Pay
 * difference (-)" and ATT-BONUS "Attendance bonus" (in no salary structure).
 */

const SHORT = RUN_ID.slice(-6);
const OWN_CODE = 'EMP002';
const ITEM_EMPLOYEE = { code: 'EMP056', name: 'Sai Htoo Aung' };
const PLUS = { code: 'DIFF-PLUS', name: 'Pay difference (+)' };
const MINUS = { code: 'DIFF-MINUS', name: 'Pay difference (-)' };
const BONUS = { code: 'ATT-BONUS', name: 'Attendance bonus' };
/** The counts beside the Payslips title. */
const PAYSLIP_TOTALS = 'Period totals (sample)';
/** The fictional employee without a salary of PAY-RS-13 (PAY-40, PAY-64). */
const NEWCOMER = { code: `PY-${SHORT}`, first: 'Fictional', last: `Newcomer ${SHORT}` };
/** EMP053 Ingyin Thwe is paid in cash and has no bank account (PAY-75, PAY-76). */
const CASH_NO_ACCOUNT = { code: 'EMP053', name: 'Ingyin Thwe' };
const CASH_WITH_ACCOUNT = { code: 'EMP038', name: 'Bo Bo Han' };
/** EMP055 Myat Noe Khin joined on 6 October 2025, a 31-day month (PAY-78). */
const JOINER = { code: 'EMP055', name: 'Myat Noe Khin', joined: '2025-10-06' };
const OCTOBER = { year: 2025, month: 'October', name: 'October 2025' };
/** The raise of PAY-RS-18: between two periods of 2025 that no other test uses. */
const RAISED = { code: 'EMP006', name: 'Hnin Ei Phyu', basic: 2_800_000, from: '2025-12-01' };
const NOVEMBER = { year: 2025, month: 11, name: 'November 2025', end: '2025-11-30' };
const DECEMBER = { year: 2025, month: 12, name: 'December 2025', end: '2025-12-31' };
/** PAY-RS-19: the same raise, inside December 2025 (typed with a wrong date first). */
const MID_MONTH = { from: '2025-12-15', lastOldDay: '14 Dec 2025', corrected: '2025-12-01' };
const COMPONENT = { code: `PC-${SHORT}`, name: `RS Tool allowance ${SHORT}` };
const STRUCTURE = { code: `PS-${SHORT}`, name: `RS Workshop ${SHORT}` };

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
const [THIS_YEAR, THIS_MONTH] = todayIso().split('-').map(Number);
const THIS_PERIOD = `${MONTH_NAMES[THIS_MONTH - 1]} ${THIS_YEAR}`;

/** What the safety net must undo. */
const state = {
  createdPeriods: new Set<string>(),
  /** The current month's run, if a test processed it and has not returned it yet. */
  processedCurrent: 0,
  /** EMP053's payment method was switched to Bank. */
  switchedCash: false,
  /** Company rules of this run, by kind ('bonus-policies', 'proration-policies'). */
  companyRules: [] as { kind: string; id: number }[],
  /** Shared rules this run activated and must turn off. */
  sharedRules: new Set<string>(),
  /** PAY-RS-18 and PAY-RS-19: the salary row of the raise; PAY-RS-18: the approver's account. */
  raiseId: 0,
  approverId: 0,
  /** Generated items HR edited: they turn Manual and keep no run id, so they are deleted by id. */
  editedItems: new Set<number>(),
};

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

interface Run extends Versioned {
  periodName: string;
  status: string;
  year: number;
  month: number;
  employeeCount: number;
  warnings: string[];
  totalNet: number;
}

interface PayItem extends Versioned {
  employeeId: number;
  employeeCode: string;
  year: number;
  month: number;
  componentId: number;
  componentCode: string;
  amount: number;
  note: string;
  locked: boolean;
  source: string;
  countedDays: number | null;
}

interface PayLine {
  code: string;
  name: string;
  amount: number;
  basis: string;
}

interface Payslip {
  id: number;
  employeeId: number;
  employeeCode: string;
  basicSalary: number;
  /** How the basic was made of two salaries; null when one salary covers the month. */
  basicNote: string | null;
  grossSalary: number;
  totalDeductions: number;
  netSalary: number;
  earnings: PayLine[];
  deductions: PayLine[];
  paymentMethod: string;
  bankName: string | null;
  accountMasked: string | null;
}

interface Component extends Versioned {
  code: string;
  name: string;
  type: string;
  status: string;
}

/** Reads an amount such as "MMK 1,234,567.89" (any currency format) as a number. */
const amount = (text: string) => Number(text.replace(/[^\d.-]/g, ''));

const runs = async (page: Page) => (await call<Run[]>(page, 'GET', '/api/payroll-runs')).json;

async function runNamed(page: Page, name: string): Promise<Run> {
  const run = (await runs(page)).find((r) => r.periodName === name);
  expect(run, name).toBeTruthy();
  return run!;
}

async function componentOf(page: Page, code: string): Promise<Component> {
  const all = await call<Component[]>(page, 'GET', '/api/salary-components');
  const found = all.json.find((c) => c.code === code);
  expect(found, `salary component ${code}`).toBeTruthy();
  return found!;
}

async function itemsOf(page: Page, year: number, month: number): Promise<PayItem[]> {
  const found = await call<{ items: PayItem[] }>(
    page,
    'GET',
    `/api/pay-items/query?year=${year}&month=${month}&pageSize=500`,
  );
  return found.json.items;
}

async function deleteItem(page: Page, item: Versioned) {
  const current = await call<Versioned>(page, 'GET', `/api/pay-items/${item.id}`);
  if (current.status === 404) return;
  const gone = await call(page, 'DELETE', `/api/pay-items/${item.id}`, {
    rowVersion: current.json.rowVersion,
  });
  expect(gone.status, `pay item ${item.id} is deleted: ${gone.text}`).toBe(204);
}

/** The salary assignment that applies to an employee on a day (the latest one by then). */
async function basicOn(page: Page, employeeId: number, day: string): Promise<number> {
  const all = await call<{ items: { basicSalary: number; effectiveFrom: string }[] }>(
    page,
    'GET',
    `/api/salary-assignments/query?employeeId=${employeeId}&pageSize=50`,
  );
  const applying = all.json.items
    .filter((a) => a.effectiveFrom <= day)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  expect(applying.length, `a salary of employee ${employeeId} on ${day}`).toBeGreaterThan(0);
  return applying[0].basicSalary;
}

/** Deletes one salary row (an employee always keeps at least one). */
async function deleteSalaryRow(page: Page, id: number) {
  const row = await call<Versioned>(page, 'GET', `/api/salary-assignments/${id}`);
  if (row.status === 404) return;
  const gone = await call(page, 'DELETE', `/api/salary-assignments/${id}`, {
    rowVersion: row.json.rowVersion,
  });
  expect(gone.status, `salary row ${id} is deleted: ${gone.text}`).toBe(204);
}

async function payslipOf(page: Page, runId: number, employeeId: number): Promise<Payslip> {
  const found = await call<{ items: { id: number }[] }>(
    page,
    'GET',
    `/api/payslips/query?runId=${runId}&employeeId=${employeeId}&pageSize=5`,
  );
  expect(found.json.items, `one payslip of employee ${employeeId}`).toHaveLength(1);
  return (await call<Payslip>(page, 'GET', `/api/payslips/${found.json.items[0].id}`)).json;
}

/** The Pay Items screen on a month (yyyy-MM), loaded. */
async function openPayItems(page: Page, month = todayIso().slice(0, 7)) {
  await page.goto('/payroll/pay-items');
  await expect(page.getByRole('heading', { name: 'Pay items', level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  // The month filter is a text field that shows and takes MM/yyyy; it loads the month as soon as
  // a complete month is typed.
  const field = page.getByRole('textbox', { name: 'Month', exact: true });
  if ((await field.inputValue()) !== typedMonth(month)) {
    await field.fill(typedMonth(month));
    await field.blur();
  }
  await loaded(page);
  // The list pages by 10 rows: show up to 100, so this run's items are on the page.
  await showRowsPerPage(page);
  await loaded(page);
}

/**
 * A count of the month's totals beside the page title ("Items", "Earnings", "Deductions"), shown
 * as "label value" pairs since the list workspace layout ("+25,000" for earnings).
 */
const tile = (page: Page, label: RegExp) =>
  page
    .getByRole('region', { name: 'Totals of the month' })
    .locator('.summary__item')
    .filter({ has: page.locator('.summary__label', { hasText: label }) })
    .locator('.summary__value');

/**
 * openDialog of helpers.ts, without waiting for a row: a month may have no pay items yet. Clicks
 * again if the first click came before the screen was ready.
 */
async function openDialogOnAnyList(page: Page, buttonName: string) {
  await loaded(page);
  await expect(async () => {
    if (!(await dialog(page).isVisible())) {
      await page.getByRole('button', { name: buttonName }).click();
    }
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await dialogFocused(page);
}

/** Opens Add item and fills it in; does not save. */
async function fillPayItem(
  page: Page,
  item: { code: string; name: string; component: string; amount: string; note?: string },
) {
  await openDialogOnAnyList(page, 'Add item');
  const picker = dialog(page).getByRole('combobox', { name: 'Employee' });
  await picker.fill(item.code);
  await page.getByRole('option', { name: new RegExp(`^${item.code} · ${item.name}`) }).click();
  await chooseComponent(page, item.component);
  await dialog(page)
    .getByLabel(/^Amount/)
    .fill(item.amount);
  if (item.note !== undefined) await dialog(page).getByLabel('Note (internal)').fill(item.note);
}

async function chooseComponent(page: Page, code: string) {
  await openSelect(dialog(page).getByRole('combobox', { name: 'Component' }));
  await page.getByRole('option', { name: new RegExp(`\\(${code}\\)`) }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** The row of an employee's item of a component on the Pay Items screen. */
const itemRow = (page: Page, code: string, component: string) =>
  rows(page).filter({ hasText: code }).filter({ hasText: component });

/** The review page of a run by id. */
async function openRun(page: Page, id: number, name: string) {
  await page.goto(`/payroll/processing/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${name} payroll`, {
    timeout: 15_000,
  });
  await loaded(page);
}

/** Processes the draft open on its review page. */
async function processRun(page: Page, name: string) {
  await page.getByRole('button', { name: 'Process payroll' }).first().click();
  await expect(dialog(page)).toContainText(`Process ${name} payroll?`);
  await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
  await expect(page.getByText(`${name} processed. Review the payslips, then approve.`)).toBeVisible(
    { timeout: 60_000 },
  );
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i);
}

/** Returns the run open on its review page to draft. */
async function returnToDraft(page: Page, name: string) {
  await page.getByRole('button', { name: 'Return to draft' }).click();
  await dialogFocused(page);
  await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
  await expect(page.getByText(`${name} returned to draft.`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Draft');
}

/** The notes of processing on the review page, opened. */
async function processingNotes(page: Page): Promise<string[]> {
  const box = page.locator('details').filter({ hasText: /from processing/ });
  await box.locator('summary').click();
  return box.getByRole('listitem').allInnerTexts();
}

/** Payroll opens one payslip of the run from the Payslips screen; returns the sheet. */
async function openPayslip(page: Page, runId: number, code: string): Promise<Locator> {
  await page.goto(`/payroll/payslips?run=${runId}`);
  await loaded(page);
  await page.getByRole('searchbox', { name: 'Employee name or code' }).fill(code);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(code);
  await rows(page).first().click();
  const sheet = page.getByRole('article', { name: /^Payslip, / });
  await expect(sheet).toContainText(code, { timeout: 15_000 });
  return sheet;
}

/** The value after a label of the payslip sheet's details ("Payment", "Bank account"). */
const detail = (sheet: Locator, label: string) =>
  sheet.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd');

/** Generates (save false: preview) the attendance bonus of a month through the API. */
async function bonusPreview(page: Page, year = THIS_YEAR, month = THIS_MONTH) {
  return call<{
    provisional: boolean;
    rows: {
      employeeId: number;
      code: string;
      leave: number;
      absent: number;
      notEmployed: number;
      count: number;
      amount: number;
      action: string;
      disputed: boolean;
    }[];
    notes: string[];
  }>(page, 'POST', '/api/pay-items/generate-attendance-bonus', { year, month, save: false });
}

interface Rule extends Versioned {
  companyId: number | null;
  isActive: boolean;
  effectiveFrom: string;
  [key: string]: unknown;
}

const rulesOf = async (page: Page, kind: string) =>
  (await call<Rule[]>(page, 'GET', `/api/${kind}`)).json ?? [];

/** Turns a rule off through the API (the shared rule cannot be deleted). */
async function turnOff(page: Page, kind: string, rule: Rule) {
  const { id, rowVersion, ...rest } = rule;
  const saved = await call(page, 'PUT', `/api/${kind}/${id}`, {
    ...rest,
    isActive: false,
    rowVersion,
  });
  expect(saved.status, `${kind} #${id} is turned off: ${saved.text}`).toBe(200);
}

async function companyNameOf(page: Page, id: number): Promise<string> {
  const all = await call<{ id: number; name: string }[]>(page, 'GET', '/api/companies');
  return all.json.find((c) => c.id === id)!.name;
}

/** Switches the "Active" toggle of a rule form to the wanted state. */
async function setActive(page: Page, on: boolean) {
  const toggle = page.getByRole('switch');
  if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', String(on));
}

/** Chooses an option of a mat-select on the page by its label. */
async function choose(page: Page, label: string, option: string | RegExp) {
  await openSelect(page.getByRole('combobox', { name: label, exact: true }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

// ---------------------------------------------------------------------------------------------
// Safety net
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
    await page.goto('/payroll/pay-items');
    await loaded(page);
    for (const run of await runs(page)) {
      const created = state.createdPeriods.has(run.periodName);
      if (!created && run.id !== state.processedCurrent) continue;
      if (run.status === 'Paid') continue;
      let version = run.rowVersion;
      if (run.status !== 'Draft') {
        const back = await call<Versioned>(
          page,
          'POST',
          `/api/payroll-runs/${run.id}/return-to-draft`,
          {
            rowVersion: version,
            reason: `${RUN_ID} clean-up`,
          },
        );
        version = back.json?.rowVersion ?? version;
      }
      if (created)
        await call(page, 'DELETE', `/api/payroll-runs/${run.id}`, { rowVersion: version });
    }
    if (state.approverId) await removeApprover(page, state.approverId);
    if (state.raiseId) await deleteSalaryRow(page, state.raiseId);
    // Pay items of this run: a note with the run id, generated attendance bonus items, edited ones.
    const all = await call<{ items: PayItem[] }>(page, 'GET', '/api/pay-items/query?pageSize=500');
    for (const item of all.json?.items ?? []) {
      if (
        item.note?.includes(RUN_ID) ||
        item.source === 'AttendanceBonus' ||
        state.editedItems.has(item.id)
      ) {
        await deleteItem(page, item);
      }
    }
    for (const rule of state.companyRules) {
      const current = (await rulesOf(page, rule.kind)).find((r) => r.id === rule.id);
      if (current) {
        await call(page, 'DELETE', `/api/${rule.kind}/${rule.id}`, {
          rowVersion: current.rowVersion,
        });
      }
    }
    for (const kind of state.sharedRules) {
      const shared = (await rulesOf(page, kind)).find((r) => r.companyId === null);
      if (shared?.isActive) await turnOff(page, kind, shared);
    }
    if (state.switchedCash) {
      const id = await employeeIdOf(page, CASH_NO_ACCOUNT.code);
      const current = await call<Record<string, unknown>>(page, 'GET', `/api/employees/${id}`);
      await call(page, 'PUT', `/api/employees/${id}`, { ...current.json, paymentMethod: 'Cash' });
    }
    const newcomer = await call<{ items: (Versioned & { employeeCode: string })[] }>(
      page,
      'GET',
      `/api/employees/query?search=${NEWCOMER.code}&pageSize=5`,
    );
    for (const e of newcomer.json?.items ?? []) {
      if (e.employeeCode === NEWCOMER.code) {
        await call(page, 'DELETE', `/api/employees/${e.id}`, { rowVersion: e.rowVersion });
      }
    }
    for (const kind of ['salary-structures', 'salary-components']) {
      const list = await call<(Versioned & { code: string })[]>(page, 'GET', `/api/${kind}`);
      for (const item of list.json ?? []) {
        if (item.code === STRUCTURE.code || item.code === COMPONENT.code) {
          await call(page, 'DELETE', `/api/${kind}/${item.id}`, { rowVersion: item.rowVersion });
        }
      }
    }
    const adjustments = await call<{ items: (Versioned & { reason: string })[] }>(
      page,
      'GET',
      `/api/attendance-adjustments/query?search=${RUN_ID}&status=Pending&pageSize=50`,
    );
    for (const a of adjustments.json?.items ?? []) {
      if (a.reason.includes(RUN_ID)) {
        await call(page, 'DELETE', `/api/attendance-adjustments/${a.id}`, {
          rowVersion: a.rowVersion,
        });
      }
    }
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------------------------------------
// PAY-RS-11: pay items
// ---------------------------------------------------------------------------------------------

// PAY-59, PAY-60, PAY-61
test(
  'PAY-RS-11: HR adds a pay item of the current month; one per component, with checked amounts',
  flow(
    'PAY-RS-11',
    'Pay items are one-off earnings and deductions of a month, per employee and component (a ' +
      'back pay, a correction). HR adds a "Pay difference (+)" of 25,000 for Sai Htoo Aung in ' +
      'the current month: the row shows the component, an Earning badge and +25,000, and the ' +
      'totals of the month grow (PAY-59). An employee has one item per component and month; a ' +
      'second one is refused, another component is fine (PAY-60). The amount is above 0, at ' +
      'most 1,000,000,000 with 2 decimals; the note holds 200 characters; only active ' +
      'components are offered; a month before the employee joined is refused; the employee of ' +
      'a saved item cannot change (PAY-61). HR deletes the items at the end.',
  ),
  async ({ page }) => {
    test.slow();
    const note = `${RUN_ID} sample back pay`;
    let before = { items: 0, earnings: 0 };

    await step(
      'Preconditions: the current month is a Draft and has none of these items',
      async () => {
        await openPayItems(page);
        const run = (await runs(page)).find((r) => r.year === THIS_YEAR && r.month === THIS_MONTH);
        expect(run?.status ?? 'none', 'the current month is not processed').not.toMatch(
          /Pending|Approved|Paid/,
        );
        const leftovers = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
          (i) => i.employeeCode === ITEM_EMPLOYEE.code,
        );
        expect(leftovers, `no pay item of ${ITEM_EMPLOYEE.code} this month yet`).toHaveLength(0);
        before = {
          items: amount(await tile(page, /^Items$/).innerText()),
          earnings: amount(await tile(page, /^Earnings/).innerText()),
        };
      },
    );

    await step(
      'PAY-61: amounts of 0, 1.005 and 1,000,000,001 are refused at the field',
      async () => {
        await fillPayItem(page, {
          code: ITEM_EMPLOYEE.code,
          name: ITEM_EMPLOYEE.name,
          component: PLUS.code,
          amount: '0',
        });
        await expect(dialog(page)).toContainText('Earning: added to gross pay.');
        const save = dialog(page).getByRole('button', { name: 'Add item' });
        const field = dialog(page).getByLabel(/^Amount/);
        for (const [value, message] of [
          ['0', 'Enter an amount greater than 0 and at most 1,000,000,000.'],
          ['1.005', 'Use at most 2 decimals.'],
          ['1000000001', 'Enter an amount greater than 0 and at most 1,000,000,000.'],
        ]) {
          await field.fill(value);
          await save.click();
          await expect(dialog(page).getByText(message)).toBeVisible();
        }
      },
    );

    await step(
      'PAY-61: the note keeps 200 characters; inactive components are not offered',
      async () => {
        const long = `${note} ${'x'.repeat(240)}`;
        await dialog(page).getByLabel('Note (internal)').fill(long);
        expect(await dialog(page).getByLabel('Note (internal)').inputValue()).toHaveLength(200);
        await openSelect(dialog(page).getByRole('combobox', { name: 'Component' }));
        await expect(page.getByRole('option', { name: /\(PENSION\)/ })).toHaveCount(0);
        await expect(page.getByRole('option', { name: /\(DIFF-MINUS\)/ })).toHaveCount(1);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('listbox')).toHaveCount(0);
      },
    );

    await step('PAY-61: a month before he joined (December 2025) is refused', async () => {
      await dialog(page).getByLabel('Note (internal)').fill(note);
      await dialog(page)
        .getByLabel(/^Amount/)
        .fill('25000');
      await dialog(page).getByLabel('Month').fill('2025-12');
      await dialog(page).getByRole('button', { name: 'Add item' }).click();
      await expect(dialog(page).getByRole('alert')).toContainText('not employed', {
        timeout: 15_000,
      });
    });

    await step(`PAY-59: HR adds +25,000 "${PLUS.name}" for ${ITEM_EMPLOYEE.name}`, async () => {
      await dialog(page).getByLabel('Month').fill(todayIso().slice(0, 7));
      await dialog(page).getByRole('button', { name: 'Add item' }).click();
      await expect(page.getByText('Pay item added.')).toBeVisible({ timeout: 15_000 });
      await expect(dialog(page)).toHaveCount(0);
      const row = itemRow(page, ITEM_EMPLOYEE.code, PLUS.name);
      await expect(row).toHaveCount(1, { timeout: 15_000 });
      await expect(row).toContainText(ITEM_EMPLOYEE.name);
      await expect(row).toContainText('Earning');
      await expect(row).toContainText('+25,000');
      await expect(row).toContainText(note);
      await expect(tile(page, /^Items$/)).toHaveText(String(before.items + 1));
      expect(amount(await tile(page, /^Earnings/).innerText())).toBe(before.earnings + 25000);
    });

    await step('PAY-60: a second "Pay difference (+)" for him this month is refused', async () => {
      await fillPayItem(page, {
        code: ITEM_EMPLOYEE.code,
        name: ITEM_EMPLOYEE.name,
        component: PLUS.code,
        amount: '1000',
        note,
      });
      await dialog(page).getByRole('button', { name: 'Add item' }).click();
      await expect(
        dialog(page)
          .getByText('This employee already has an item of this component in that month.')
          .first(),
      ).toBeVisible({ timeout: 15_000 });
    });

    await step('PAY-60: another component of the same month is accepted', async () => {
      await chooseComponent(page, MINUS.code);
      await expect(dialog(page)).toContainText('Deduction: taken off net pay.');
      await dialog(page)
        .getByLabel(/^Amount/)
        .fill('700');
      await dialog(page).getByRole('button', { name: 'Add item' }).click();
      await expect(page.getByText('Pay item added.')).toBeVisible({ timeout: 15_000 });
      const row = itemRow(page, ITEM_EMPLOYEE.code, MINUS.name);
      await expect(row).toHaveCount(1, { timeout: 15_000 });
      await expect(row).toContainText('Deduction');
      await expect(row).toContainText('−700');
    });

    await step('PAY-61: an inactive component is refused by the API too', async () => {
      const pension = await componentOf(page, 'PENSION');
      expect(pension.status).toBe('Inactive');
      const refused = await call(page, 'POST', '/api/pay-items', {
        employeeId: await employeeIdOf(page, ITEM_EMPLOYEE.code),
        year: THIS_YEAR,
        month: THIS_MONTH,
        componentId: pension.id,
        amount: 100,
        note,
      });
      expect(refused.status, refused.text).toBe(400);
      expect(refused.text).toContain('Choose an active salary component.');
    });

    await step('PAY-61: editing an item shows the employee by name only', async () => {
      const row = itemRow(page, ITEM_EMPLOYEE.code, PLUS.name);
      await row
        .getByRole('button', { name: `Actions for pay item of ${ITEM_EMPLOYEE.name}` })
        .click();
      await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
      await expect(dialog(page).getByRole('heading', { name: 'Edit pay item' })).toBeVisible();
      await expect(dialog(page)).toContainText(`${ITEM_EMPLOYEE.name} (${ITEM_EMPLOYEE.code})`);
      await expect(dialog(page).getByRole('combobox', { name: 'Employee' })).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('Clean-up: HR deletes both items after confirming', async () => {
      for (const component of [PLUS.name, MINUS.name]) {
        const row = itemRow(page, ITEM_EMPLOYEE.code, component);
        await row
          .getByRole('button', { name: `Actions for pay item of ${ITEM_EMPLOYEE.name}` })
          .click();
        await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
        await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
        await expect(page.getByText('Pay item deleted.').first()).toBeVisible({ timeout: 15_000 });
        await expect(itemRow(page, ITEM_EMPLOYEE.code, component)).toHaveCount(0);
      }
      await expect(tile(page, /^Items$/)).toHaveText(String(before.items));
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-12: attendance bonus
// ---------------------------------------------------------------------------------------------

// PAY-67, PAY-68, PAY-69, PAY-70 (seed data), PAY-71, PAY-72, PAY-74, PAY-82 (bonus rules)
test(
  'PAY-RS-12: an attendance bonus rule pays by days counted; generated items are previewed, kept when HR edits them',
  flow(
    'PAY-RS-12',
    'The attendance bonus pays a monthly bonus by the days counted (approved leave, absence and ' +
      'working days before joining): 0 days 60,000, 0.5 to 1 day 30,000, 1.5 days or more ' +
      'nothing. HR sets the rule for all companies (PAY-67); wrong tiers, amounts and a second ' +
      'rule for the same scope are refused (PAY-68). On Pay Items HR generates the current ' +
      'month: a provisional preview lists each employee with the days and the bonus, and only ' +
      '"Save bonus" writes the items; generating again changes nothing (PAY-69, PAY-70). An ' +
      'item HR edits is kept as entered, a deleted one comes back as new (PAY-71). An excluded ' +
      "grade gets nothing and loses its item; HR's own row is never changed (PAY-72). A pending " +
      'adjustment on an absent day marks the row "Disputed" (PAY-74). At the end the items and ' +
      'the adjustment are deleted and the rule is turned off (it cannot be deleted).',
  ),
  async ({ page }) => {
    test.setTimeout(600_000);
    const currency = 'MMK';
    let excludedFirst = '';
    let bonusComponentId = 0;

    await step('Preconditions: no attendance bonus item of the current month yet', async () => {
      await page.goto('/payroll/attendance-bonus');
      await loaded(page);
      // No rule is open when the page opens: open the rule for all companies.
      await openRuleForAllCompanies(page);
      bonusComponentId = (await componentOf(page, BONUS.code)).id;
      const leftovers = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
        (i) => i.componentId === bonusComponentId,
      );
      expect(
        leftovers,
        'attendance bonus items of this month (leftovers? delete them)',
      ).toHaveLength(0);
    });

    await step('PAY-67: HR sets the rule for all companies, from the current month', async () => {
      await expect(page.getByRole('heading', { name: 'Attendance bonus', level: 1 })).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(
        'All companies',
      );
      await page.getByLabel('From month').fill(todayIso().slice(0, 7));
      await choose(page, 'Pay as component', `${BONUS.name} (${BONUS.code})`);
      // Exclude the first grade of the list (the excluded grade of the scenario).
      await openSelect(page.getByRole('combobox', { name: 'Excluded job grades' }));
      const options = page.getByRole('option');
      // Start from no excluded grade (a later run finds the earlier choice).
      for (const option of await options.all()) {
        if ((await option.getAttribute('aria-selected')) === 'true') await option.click();
      }
      excludedFirst = (await options.first().innerText()).trim();
      await options.first().click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      // Three tiers: 0, 0.5 and 1.5 days (a new rule starts with them).
      const from = page.getByLabel('From days');
      const bonus = page.getByLabel(`Bonus (${currency})`);
      while ((await from.count()) > 3) {
        await page.getByRole('button', { name: `Remove tier ${await from.count()}` }).click();
      }
      while ((await from.count()) < 3) await page.getByRole('button', { name: 'Add tier' }).click();
      for (const [i, [days, value]] of [
        ['0', '60000'],
        ['0.5', '30000'],
        ['1.5', '0'],
      ].entries()) {
        await from.nth(i).fill(days);
        await bonus.nth(i).fill(value);
      }
      await setActive(page, true);
      state.sharedRules.add('bonus-policies');
    });

    await step(
      'PAY-67: the tiers read 0 days, 0.5–1 day, 1.5+ days; 1 day pays 30,000',
      async () => {
        const hints = page.locator('.tier mat-hint');
        await expect(hints).toHaveText(['0 days', '0.5–1 day', '1.5+ days']);
        // The sample is in the "Try it" drawer, for the rule open on the page.
        const tryIt = await openTryItDrawer(page);
        await tryIt.getByRole('spinbutton', { name: 'Days counted' }).fill('1');
        await expect(tryIt.locator('.result')).toHaveText(
          `1 day counted is in the tier 0.5–1 day → ${currency} 30,000`,
        );
        await closeTryIt(page);
      },
    );

    await step('PAY-68: wrong tiers and amounts are refused at their fields', async () => {
      const from = page.getByLabel('From days');
      const bonus = page.getByLabel(`Bonus (${currency})`);
      const save = page.getByRole('button', { name: 'Save rule' });
      const checks: [Locator, string, string][] = [
        [from.nth(0), '1', 'The first tier starts at 0 days.'],
        [from.nth(1), '0.25', 'Enter 0 to 31 days in steps of 0.5.'],
        [from.nth(1), '0', 'Must be more than the tier above.'],
        [bonus.nth(0), '-1', 'Enter 0 or more (0 = no bonus).'],
        [bonus.nth(0), '1.234', 'Use at most 2 decimals.'],
      ];
      const good: Record<string, string> = {};
      for (const [field, value, message] of checks) {
        const before = await field.inputValue();
        good[message] = before;
        await field.fill(value);
        await save.click();
        await expect(page.getByText(message).first()).toBeVisible();
        await field.fill(before);
      }
      await expect(page.getByRole('alert')).toContainText('Please fix the highlighted fields.');
    });

    await step('PAY-67: HR saves the rule; the rules table lists it', async () => {
      await page.getByRole('button', { name: 'Save rule' }).click();
      await expect(page.getByText('Attendance bonus rule saved.')).toBeVisible({ timeout: 15_000 });
      const shared = ruleCards(page).filter({ hasText: 'All companies' });
      await expect(shared).toContainText('Active');
      await expect(shared).toContainText(`3 tiers, up to ${currency} 60,000`);
      await expect(shared).toContainText(SHOWN);
    });

    await step(
      'PAY-68: by API, a deduction component and a second rule for all companies are refused',
      async () => {
        const shared = (await rulesOf(page, 'bonus-policies')).find((r) => r.companyId === null)!;
        const { id, rowVersion, ...body } = shared;
        void id;
        void rowVersion;
        const deduction = await componentOf(page, 'TAX');
        const wrong = await call(page, 'PUT', `/api/bonus-policies/${shared.id}`, {
          ...body,
          salaryComponentId: deduction.id,
          rowVersion: shared.rowVersion,
        });
        expect(wrong.status, wrong.text).toBe(400);
        // The API words it differently from the screen's (mock) 'Choose an active earning component.'.
        expect(wrong.text).toContain('Choose an earning component.');
        const second = await call(page, 'POST', '/api/bonus-policies', {
          ...body,
          companyId: null,
        });
        expect(second.status, second.text).toBe(400);
        expect(second.text).toContain('An attendance bonus rule already exists for this scope.');
        const removal = await call(page, 'DELETE', `/api/bonus-policies/${shared.id}`, {
          rowVersion: shared.rowVersion,
        });
        expect(removal.status, removal.text).toBe(409);
        expect(removal.text).toContain(
          'The rule for every company cannot be deleted. Turn it off instead.',
        );
      },
    );

    await step(
      'PAY-67: a company starts from the shared rule, inactive, until saved there',
      async () => {
        const company = await companyNameOf(page, 1);
        await choose(page, 'Applies to', new RegExp(`^${company}`));
        await expect(page.getByText('Follows All companies until saved here')).toBeVisible();
        await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
        await expect(page.getByLabel('From days')).toHaveCount(3);
        await expect(page.getByRole('button', { name: 'Remove own rule' })).toHaveCount(0);
        await choose(page, 'Applies to', 'All companies');
        await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
      },
    );

    let previewRows: Awaited<ReturnType<typeof bonusPreview>>['json']['rows'] = [];
    await step(
      'PAY-69: HR generates the current month: a provisional preview, nothing saved',
      async () => {
        await openPayItems(page);
        await page.getByRole('button', { name: 'Generate attendance bonus' }).click();
        await expect(
          dialog(page).getByRole('heading', { name: /^Generate attendance bonus/ }),
        ).toBeVisible();
        const table = dialog(page).getByRole('table', { name: 'Attendance bonus to generate' });
        await expect(table.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
        await expect(dialog(page).getByText('Provisional')).toBeVisible();
        previewRows = (await bonusPreview(page)).json.rows;
        await expect(table.locator('tbody tr')).toHaveCount(previewRows.length);
        expect(
          (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
            (i) => i.componentId === bonusComponentId,
          ),
        ).toHaveLength(0);
      },
    );

    await step(
      'PAY-70, PAY-72: days add up, the tiers decide the bonus; the own row is not changed',
      async () => {
        const tierOf = (days: number) => (days === 0 ? 60000 : days <= 1 ? 30000 : 0);
        const counted = previewRows.filter((r) => !['Excluded', 'Own'].includes(r.action));
        expect(counted.length).toBeGreaterThan(0);
        for (const r of counted) {
          expect(r.count, `${r.code}: days = leave + absent + not employed`).toBe(
            r.leave + r.absent + r.notEmployed,
          );
          expect(r.amount, `${r.code}: bonus by the tiers`).toBe(tierOf(r.count));
        }
        // People who joined during the month count the working days before joining.
        const joiners = await call<{ items: { employeeCode: string; joiningDate: string }[] }>(
          page,
          'GET',
          '/api/employees/query?pageSize=500',
        );
        const firstOfMonth = `${todayIso().slice(0, 8)}01`;
        for (const j of joiners.json.items.filter(
          (e) => e.joiningDate > `${todayIso().slice(0, 8)}03`,
        )) {
          const row = previewRows.find((r) => r.code === j.employeeCode);
          if (row && row.action !== 'Excluded') {
            expect(row.notEmployed, `${j.employeeCode} joined on ${j.joiningDate}`).toBeGreaterThan(
              0,
            );
          }
        }
        expect(firstOfMonth).toBeTruthy();
        const own = previewRows.find((r) => r.code === OWN_CODE);
        expect(own?.action, 'HR’s own row').toBe('Own');
        const ownRow = dialog(page).getByRole('row').filter({ hasText: OWN_CODE });
        await expect(ownRow).toContainText('Your own: not changed');
        expect(previewRows.some((r) => r.action === 'Excluded')).toBe(true);
        await expect(
          dialog(page).getByRole('row').filter({ hasText: 'Excluded job grade' }).first(),
        ).toBeVisible();
        expect(excludedFirst).not.toBe('');
      },
    );

    await step(
      'PAY-69: HR saves the bonus; the items show "Generated" with the days in the note',
      async () => {
        const changes = previewRows.filter((r) =>
          ['New', 'Updated', 'Removed'].includes(r.action),
        ).length;
        expect(changes, 'new items to save').toBeGreaterThan(0);
        await dialog(page).getByRole('button', { name: 'Save bonus' }).click();
        await expect(
          page.getByText(`Attendance bonus saved: ${changes} change${changes === 1 ? '' : 's'}.`),
        ).toBeVisible({ timeout: 30_000 });
        const saved = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
          (i) => i.componentId === bonusComponentId,
        );
        expect(saved.length).toBe(previewRows.filter((r) => r.action === 'New').length);
        for (const item of saved) {
          expect(item.source).toBe('AttendanceBonus');
          expect(item.note).toMatch(/^Attendance bonus: [\d.]+ day\(s\)/);
        }
        await chooseFilter(page, 'Component', BONUS.name);
        await loaded(page);
        await expect(rows(page).filter({ hasText: 'Generated' }).first()).toBeVisible({
          timeout: 15_000,
        });
      },
    );

    await step('PAY-69: generating again changes nothing', async () => {
      const again = (await bonusPreview(page)).json.rows;
      expect(again.filter((r) => ['New', 'Updated', 'Removed'].includes(r.action))).toHaveLength(0);
      await page.getByRole('button', { name: 'Generate attendance bonus' }).click();
      await expect(dialog(page).getByText(/^\s*0 changes for \d+ employees/)).toBeVisible({
        timeout: 30_000,
      });
      // The screen keeps Save on while any employee is Excluded (by job grade), even with 0 changes.
      const save = dialog(page).getByRole('button', { name: 'Save bonus' });
      if (again.some((r) => r.action === 'Excluded')) await expect(save).toBeEnabled();
      else await expect(save).toBeDisabled();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    let edited!: PayItem;
    let removed!: PayItem;
    await step('PAY-71: HR edits one generated item and deletes another', async () => {
      const saved = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
        (i) => i.componentId === bonusComponentId && i.employeeCode !== OWN_CODE,
      );
      expect(saved.length).toBeGreaterThanOrEqual(2);
      // The first two rows shown (the list is paged), as the API has them.
      const shownCodes = (await rows(page).allInnerTexts())
        .map((t) => /EMP\d{3}/.exec(t)?.[0])
        .filter((c): c is string => !!c);
      const byCode = (code: string) => saved.find((i) => i.employeeCode === code);
      [edited, removed] = shownCodes
        .map(byCode)
        .filter((i): i is PayItem => !!i)
        .slice(0, 2);
      expect(removed, 'two generated items on the first page').toBeTruthy();
      state.editedItems.add(edited.id);
      const editRow = rows(page).filter({ hasText: edited.employeeCode });
      await editRow.getByRole('button', { name: /^Actions for pay item of / }).click();
      await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
      await expect(dialog(page)).toContainText('Made by the attendance bonus');
      await dialog(page)
        .getByLabel(/^Amount/)
        .fill(String(edited.amount + 1));
      await dialog(page).getByRole('button', { name: 'Save item' }).click();
      await expect(page.getByText('Pay item saved.')).toBeVisible({ timeout: 15_000 });
      await expect(rows(page).filter({ hasText: edited.employeeCode })).not.toContainText(
        'Generated',
      );
      const removeRow = rows(page).filter({ hasText: removed.employeeCode });
      await removeRow.getByRole('button', { name: /^Actions for pay item of / }).click();
      await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText('Pay item deleted.').first()).toBeVisible({ timeout: 15_000 });
    });

    await step(
      'PAY-71: the preview keeps the edited item and brings the deleted one back as new',
      async () => {
        await page.getByRole('button', { name: 'Generate attendance bonus' }).click();
        const table = dialog(page).getByRole('table', { name: 'Attendance bonus to generate' });
        await expect(table.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
        await expect(table.getByRole('row').filter({ hasText: edited.employeeCode })).toContainText(
          'Kept: entered by HR',
        );
        await expect(
          table.getByRole('row').filter({ hasText: removed.employeeCode }),
        ).toContainText('New');
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
        const item = (await call<PayItem>(page, 'GET', `/api/pay-items/${edited.id}`)).json;
        expect(item.source, 'the edited item is entered by HR now').not.toBe('AttendanceBonus');
        expect(item.amount).toBe(edited.amount + 1);
      },
    );

    await step(
      'PAY-74: a pending adjustment on an absent day marks the row "Disputed"',
      async () => {
        const absent = previewRows.filter(
          (r) => r.absent > 0 && !['Own', 'Excluded'].includes(r.action),
        );
        expect(absent.length, 'someone absent this month').toBeGreaterThan(0);
        const yesterday = new Date(`${todayIso()}T00:00:00Z`);
        yesterday.setUTCDate(yesterday.getUTCDate() - 1);
        const last = yesterday.toISOString().slice(0, 10);
        const first = `${todayIso().slice(0, 8)}01`;
        let disputedCode = '';
        for (const candidate of absent.slice(0, 5)) {
          const records = await call<{ items: { date: string; checkIn: string | null }[] }>(
            page,
            'GET',
            `/api/attendance-records/query?employeeId=${candidate.employeeId}&dateFrom=${first}&dateTo=${last}&pageSize=100`,
          );
          const checkedIn = new Set(
            records.json.items.filter((r) => r.checkIn).map((r) => r.date.slice(0, 10)),
          );
          const days: string[] = [];
          for (
            let d = new Date(`${first}T00:00:00Z`);
            d.toISOString().slice(0, 10) <= last;
            d.setUTCDate(d.getUTCDate() + 1)
          ) {
            const iso = d.toISOString().slice(0, 10);
            if (![0, 6].includes(d.getUTCDay()) && !checkedIn.has(iso)) days.push(iso);
          }
          for (const day of days.slice(0, 3)) {
            const filed = await call<Versioned>(page, 'POST', '/api/attendance-adjustments', {
              employeeId: candidate.employeeId,
              date: day,
              requestedCheckIn: '09:00',
              requestedCheckOut: '18:00',
              requestedStatus: null,
              reason: `${RUN_ID} bonus dispute`,
            });
            if (filed.status >= 300) continue;
            const now = (await bonusPreview(page)).json.rows.find(
              (r) => r.employeeId === candidate.employeeId,
            );
            if (now?.disputed) {
              disputedCode = candidate.code;
              break;
            }
            await call(page, 'DELETE', `/api/attendance-adjustments/${filed.json.id}`, {
              rowVersion: filed.json.rowVersion,
            });
          }
          if (disputedCode) break;
        }
        expect(disputedCode, 'a pending adjustment on a day counted as absent').not.toBe('');
        await page.getByRole('button', { name: 'Generate attendance bonus' }).click();
        const row = dialog(page)
          .getByRole('table', { name: 'Attendance bonus to generate' })
          .getByRole('row')
          .filter({ hasText: disputedCode });
        await expect(row).toContainText('Disputed', { timeout: 30_000 });
        await expect(row).toContainText('A leave request or adjustment is undecided');
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
        const pending = await call<{ items: (Versioned & { reason: string })[] }>(
          page,
          'GET',
          `/api/attendance-adjustments/query?search=${RUN_ID}&status=Pending&pageSize=50`,
        );
        for (const a of pending.json.items.filter((x) => x.reason.includes(RUN_ID))) {
          const gone = await call(page, 'DELETE', `/api/attendance-adjustments/${a.id}`, {
            rowVersion: a.rowVersion,
          });
          expect(gone.status, gone.text).toBeLessThan(300);
        }
      },
    );

    await step(
      'PAY-72: excluding the grade of an employee with a bonus removes the item on save',
      async () => {
        const withItem = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).find(
          (i) =>
            i.componentId === bonusComponentId &&
            i.source === 'AttendanceBonus' &&
            i.id !== removed.id,
        );
        expect(withItem, 'a generated item').toBeTruthy();
        const employee = await call<{ jobGradeId: number }>(
          page,
          'GET',
          `/api/employees/${withItem!.employeeId}`,
        );
        const grades = await call<{ id: number; code: string; name: string }[]>(
          page,
          'GET',
          '/api/job-grades',
        );
        const grade = grades.json.find((g) => g.id === employee.json.jobGradeId)!;
        await page.goto('/payroll/attendance-bonus');
        await loaded(page);
        // No rule is open when the page opens: open the rule for all companies.
        await openRuleForAllCompanies(page);
        await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(
          'All companies',
          {
            timeout: 15_000,
          },
        );
        await openSelect(page.getByRole('combobox', { name: 'Excluded job grades' }));
        const option = page.getByRole('option', { name: `${grade.name} (${grade.code})` });
        if ((await option.getAttribute('aria-selected')) !== 'true') await option.click();
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Save rule' }).click();
        await expect(page.getByText('Attendance bonus rule saved.')).toBeVisible({
          timeout: 15_000,
        });

        await openPayItems(page);
        await page.getByRole('button', { name: 'Generate attendance bonus' }).click();
        const row = dialog(page)
          .getByRole('table', { name: 'Attendance bonus to generate' })
          .getByRole('row')
          .filter({ hasText: withItem!.employeeCode });
        await expect(row).toContainText('Excluded job grade', { timeout: 30_000 });
        await expect(row.locator('td').nth(5)).toHaveText('0');
        await dialog(page).getByRole('button', { name: 'Save bonus' }).click();
        await expect(page.getByText(/Attendance bonus saved: \d+ changes?\./)).toBeVisible({
          timeout: 30_000,
        });
        const gone = await call(page, 'GET', `/api/pay-items/${withItem!.id}`);
        expect(gone.status, 'the excluded employee’s generated item is removed').toBe(404);
      },
    );

    await step('Clean-up: HR deletes the bonus items and turns the rule off', async () => {
      for (const item of (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
        (i) => i.componentId === bonusComponentId,
      )) {
        await deleteItem(page, item);
      }
      await page.goto('/payroll/attendance-bonus');
      await loaded(page);
      // No rule is open when the page opens: open the rule for all companies.
      await openRuleForAllCompanies(page);
      await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'true', {
        timeout: 15_000,
      });
      await setActive(page, false);
      await page.getByRole('button', { name: 'Save rule' }).click();
      await expect(page.getByText('Attendance bonus rule saved.')).toBeVisible({ timeout: 15_000 });
      const shared = (await rulesOf(page, 'bonus-policies')).find((r) => r.companyId === null)!;
      expect(shared.isActive).toBe(false);
      state.sharedRules.delete('bonus-policies');
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-13: the current month processed with pay items, Cash and Bank, and the lock
// ---------------------------------------------------------------------------------------------

/** Creates a fictional employee with no salary through the API (placement copied from EMP006). */
async function hireNewcomer(page: Page): Promise<number> {
  const model = await call<{
    companyId: number;
    branchId: number;
    departmentId: number;
    sectionId: number | null;
    positionId: number;
    jobGradeId: number;
  }>(page, 'GET', `/api/employees/${await employeeIdOf(page, 'EMP006')}`);
  const m = model.json;
  const answer = await call<{ id: number }>(page, 'POST', '/api/employees', {
    employeeCode: NEWCOMER.code,
    firstName: NEWCOMER.first,
    lastName: NEWCOMER.last,
    gender: 'Female',
    workEmail: `${NEWCOMER.code.toLowerCase()}@apexhorizon.example`,
    photoUrl: null,
    companyId: m.companyId,
    branchId: m.branchId,
    departmentId: m.departmentId,
    sectionId: m.sectionId,
    positionId: m.positionId,
    jobGradeId: m.jobGradeId,
    managerId: null,
    shiftId: null,
    employmentType: 'Full-time',
    joiningDate: '2025-01-06',
    probationEndDate: null,
    employmentStatus: 'Active',
    dateOfBirth: '1996-06-06',
    maritalStatus: 'Single',
    nationality: 'Myanmar',
    nationalId: `RS/${NEWCOMER.code}(N)000000`,
    personalEmail: null,
    phone: '+95 9 000 000 000',
    alternatePhone: null,
    address: {
      line1: 'No. 1, Fictional Road',
      line2: '',
      city: 'Yangon',
      state: '',
      postalCode: '',
      country: 'Myanmar',
    },
    emergencyContact: {
      name: 'Fictional Contact',
      relationship: 'Mother',
      phone: '+95 9 000 000 001',
    },
    paymentMethod: 'Cash',
  });
  expect(answer.status, `the fictional employee ${NEWCOMER.code}: ${answer.text}`).toBe(201);
  return JSON.parse(answer.text).id as number;
}

/** Switches an employee's payment method through the API (as a caller with employees:EditBank). */
async function setPaymentMethod(page: Page, code: string, method: 'Bank' | 'Cash') {
  const id = await employeeIdOf(page, code);
  const current = await call<Record<string, unknown>>(page, 'GET', `/api/employees/${id}`);
  expect(current.status, current.text).toBe(200);
  const saved = await call(page, 'PUT', `/api/employees/${id}`, {
    ...current.json,
    paymentMethod: method,
  });
  expect(saved.status, `${code} paid by ${method}: ${saved.text}`).toBe(200);
}

// PAY-62, PAY-63, PAY-64, PAY-73 (lock), PAY-75, PAY-76, PAY-31, PAY-40
test(
  'PAY-RS-13: the current month is processed with pay items, Cash payslips and warnings; processed items are locked',
  flow(
    'PAY-RS-13',
    'HR enters pay items for the current month and processes it. Sai Htoo Aung’s payslip ends ' +
      'its earnings with "Pay difference (+)" 25,000 and its deductions with "Pay difference ' +
      '(-)" 700, both "Monthly item", not prorated, without the note (PAY-62). Pay items never ' +
      'block the run: a deduction above the gross pay or above half of it, and an item of a ' +
      'person who gets no payslip, are warnings naming the employee by code only (PAY-64, ' +
      'PAY-40). A fictional employee with no salary is skipped with a warning (PAY-40). Bo Bo ' +
      'Han and Ingyin Thwe chose Cash: their payslips are Cash, without bank details, tagged ' +
      'Cash and counted in the cash note (PAY-75). Switched to Bank without a bank account, ' +
      'Ingyin Thwe is paid in cash with a warning (PAY-76, PAY-31). Once processed, the month’s ' +
      'pay items and the attendance bonus are locked until the period returns to draft (PAY-63, ' +
      'PAY-73). Everything is undone: the period returns to draft, the items and the employee ' +
      'are deleted and Ingyin Thwe is paid in cash again.',
  ),
  async ({ page }) => {
    test.setTimeout(600_000);
    const note = `${RUN_ID} pay difference`;
    let current!: Run;
    const ids: Record<string, number> = {};
    const created: Versioned[] = [];

    await step('Preconditions: the current month is a Draft; the people of the test', async () => {
      await openPayItems(page);
      current = await runNamed(page, THIS_PERIOD);
      expect(current.status, `${THIS_PERIOD} must be a Draft`).toBe('Draft');
      const earlierOpen = (await runs(page)).filter(
        (r) => r.id !== current.id && ['Draft', 'Pending Approval'].includes(r.status),
      );
      expect(
        earlierOpen.map((r) => r.periodName),
        'no other open period',
      ).toEqual([]);
      for (const code of [
        ITEM_EMPLOYEE.code,
        'EMP006',
        'EMP009',
        CASH_NO_ACCOUNT.code,
        CASH_WITH_ACCOUNT.code,
      ]) {
        ids[code] = await employeeIdOf(page, code);
      }
      const bank = await call(
        page,
        'GET',
        `/api/employees/${ids[CASH_NO_ACCOUNT.code]}/bank-account`,
      );
      expect([404, 204], `${CASH_NO_ACCOUNT.code} has no bank account`).toContain(bank.status);
    });

    await step(`HR adds a fictional employee ${NEWCOMER.code} without a salary (API)`, async () => {
      ids[NEWCOMER.code] = await hireNewcomer(page);
    });

    await step(
      'PAY-76: Ingyin Thwe is switched to Bank, without a bank account (API)',
      async () => {
        state.switchedCash = true;
        await setPaymentMethod(page, CASH_NO_ACCOUNT.code, 'Bank');
      },
    );

    await step('HR enters the pay items of the month', async () => {
      const plus = await componentOf(page, PLUS.code);
      const minus = await componentOf(page, MINUS.code);
      const basic9 = await basicOn(page, ids['EMP009'], todayIso());
      await fillPayItem(page, {
        code: ITEM_EMPLOYEE.code,
        name: ITEM_EMPLOYEE.name,
        component: PLUS.code,
        amount: '25000',
        note,
      });
      await dialog(page).getByRole('button', { name: 'Add item' }).click();
      await expect(page.getByText('Pay item added.')).toBeVisible({ timeout: 15_000 });
      // The others through the API: the screen was tested in PAY-RS-11.
      for (const [employee, component, value] of [
        [ITEM_EMPLOYEE.code, minus.id, 700],
        ['EMP006', minus.id, 999_999_999],
        ['EMP009', minus.id, Math.round(basic9 * 0.7)],
        [NEWCOMER.code, plus.id, 1000],
      ] as const) {
        const saved = await call<Versioned>(page, 'POST', '/api/pay-items', {
          employeeId: ids[employee],
          year: THIS_YEAR,
          month: THIS_MONTH,
          componentId: component,
          amount: value,
          note,
        });
        expect(saved.status, `${employee}: ${saved.text}`).toBe(201);
        created.push(saved.json);
      }
      const mine = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).find(
        (i) => i.employeeCode === ITEM_EMPLOYEE.code && i.componentCode === PLUS.code,
      )!;
      created.push(mine);
    });

    await step(`HR processes ${THIS_PERIOD}`, async () => {
      await openRun(page, current.id, THIS_PERIOD);
      state.processedCurrent = current.id;
      await processRun(page, THIS_PERIOD);
    });

    let notes: string[] = [];
    await step('PAY-64, PAY-40, PAY-76: the warnings name the employees by code only', async () => {
      notes = await processingNotes(page);
      const expected = [
        `${NEWCOMER.code} has no salary assignment and was skipped.`,
        `${NEWCOMER.code} has 1 pay item(s) this month but no payslip: the items were not paid.`,
        'EMP006 has a negative net pay: the deductions are more than the gross pay. Check the pay items before approving.',
        'EMP009 has deductions of more than half of the gross pay. Check the pay items before approving.',
        `${CASH_NO_ACCOUNT.code}: the payment method is Bank but there is no bank account; the payslip is marked Cash.`,
      ];
      for (const text of expected) expect(notes, text).toContain(text);
      for (const name of [
        NEWCOMER.last,
        'Hnin Ei Phyu',
        CASH_NO_ACCOUNT.name,
        CASH_WITH_ACCOUNT.name,
      ]) {
        expect(notes.join('\n'), `no warning names ${name}`).not.toContain(name);
      }
      expect(notes.join('\n'), 'nobody who chose Cash is warned about').not.toContain(
        CASH_WITH_ACCOUNT.code,
      );
    });

    await step(
      'PAY-75, PAY-31: Bo Bo Han and Ingyin Thwe are paid in cash, counted in the note',
      async () => {
        const cashSlips: Payslip[] = [];
        for (const code of [CASH_WITH_ACCOUNT.code, CASH_NO_ACCOUNT.code]) {
          const slip = await payslipOf(page, current.id, ids[code]);
          expect(slip.paymentMethod, code).toBe('Cash');
          expect(slip.bankName, code).toBeNull();
          expect(slip.accountMasked, code).toBeNull();
          cashSlips.push(slip);
        }
        const all = await call<{ items: { paymentMethod: string }[] }>(
          page,
          'GET',
          `/api/payslips/query?runId=${current.id}&pageSize=500`,
        );
        const cash = all.json.items.filter((p) => p.paymentMethod === 'Cash').length;
        expect(cash).toBeGreaterThanOrEqual(2);
        const cashNote =
          cash === 1
            ? '1 payslip is paid in cash (payment method Cash, or no usable bank account).'
            : `${cash} payslips are paid in cash (payment method Cash, or no usable bank account).`;
        expect(notes).toContain(cashNote);
        await expect(page.getByTestId('cash-summary')).toContainText(
          `${cash} payslip${cash === 1 ? ' is' : 's are'} paid in cash`,
        );
        await expect(page.getByTestId('cash-summary')).toContainText(
          'left out of the bank transfer file',
        );
        for (const person of [CASH_WITH_ACCOUNT.name, CASH_NO_ACCOUNT.name]) {
          await page
            .getByRole('searchbox', { name: 'Search by employee name or code' })
            .fill(person);
          const row = page.getByRole('row', { name: new RegExp(`^${person}, net`) });
          await expect(row.locator('.tag', { hasText: 'Cash' })).toBeVisible();
        }
      },
    );

    await step('PAY-75: the payslip sheet says "Cash" and shows no bank account', async () => {
      const sheet = await openPayslip(page, current.id, CASH_NO_ACCOUNT.code);
      await expect(detail(sheet, 'Payment')).toHaveText('Cash');
      await expect(sheet.locator('dt', { hasText: 'Bank account' })).toHaveCount(0);
    });

    await step(
      'PAY-62: Sai Htoo Aung’s payslip ends with both pay items, "Monthly item"',
      async () => {
        const slip = await payslipOf(page, current.id, ids[ITEM_EMPLOYEE.code]);
        const lastEarning = slip.earnings.at(-1)!;
        expect(`${lastEarning.name} | ${lastEarning.basis} | ${lastEarning.amount}`).toBe(
          `${PLUS.name} | Monthly item | 25000`,
        );
        const lastDeduction = slip.deductions.at(-1)!;
        expect(`${lastDeduction.name} | ${lastDeduction.basis} | ${lastDeduction.amount}`).toBe(
          `${MINUS.name} | Monthly item | 700`,
        );
        const sheet = await openPayslip(page, current.id, ITEM_EMPLOYEE.code);
        const earnings = sheet.getByRole('table', { name: 'Earnings' }).locator('tbody tr');
        await expect(earnings.nth((await earnings.count()) - 2)).toContainText(PLUS.name);
        await expect(earnings.nth((await earnings.count()) - 2)).toContainText('Monthly item');
        await expect(sheet).not.toContainText(note);
      },
    );

    await step(
      'PAY-63: the month’s pay items are locked, on the screen and in the API',
      async () => {
        await openPayItems(page);
        const lock = `Pay items of ${THIS_PERIOD} are locked (Pending Approval). Return the period to draft first.`;
        await expect(page.getByRole('status').filter({ hasText: 'are locked' })).toContainText(
          lock,
        ); // after a lock icon
        await expect(page.getByRole('button', { name: 'Add item' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: /^Actions for pay item/ })).toHaveCount(0);
        await expect(
          itemRow(page, ITEM_EMPLOYEE.code, PLUS.name).getByLabel('Locked'),
        ).toBeVisible();
        const refused = await call(page, 'POST', '/api/pay-items', {
          employeeId: ids['EMP006'],
          year: THIS_YEAR,
          month: THIS_MONTH,
          componentId: (await componentOf(page, PLUS.code)).id,
          amount: 10,
          note,
        });
        expect(refused.status, refused.text).toBe(409);
        expect(refused.text).toContain(lock);
      },
    );

    await step(
      'PAY-73: the attendance bonus is not offered and cannot be saved; the preview works',
      async () => {
        await expect(page.getByRole('button', { name: 'Generate attendance bonus' })).toHaveCount(
          0,
        );
        const save = await call(page, 'POST', '/api/pay-items/generate-attendance-bonus', {
          year: THIS_YEAR,
          month: THIS_MONTH,
          save: true,
        });
        expect(save.status, save.text).toBe(409);
        expect(save.text).toContain(`Pay items of ${THIS_PERIOD} are locked`);
        expect((await bonusPreview(page)).status).toBe(200);
        const next =
          THIS_MONTH === 12 ? { y: THIS_YEAR + 1, m: 1 } : { y: THIS_YEAR, m: THIS_MONTH + 1 };
        const future = await bonusPreview(page, next.y, next.m);
        expect(future.status, future.text).toBe(400);
        expect(future.text).toContain('Choose the current or an earlier month.');
      },
    );

    await step(`HR returns ${THIS_PERIOD} to draft; the items can change again`, async () => {
      await openRun(page, current.id, THIS_PERIOD);
      await returnToDraft(page, THIS_PERIOD);
      state.processedCurrent = 0;
      expect((await runNamed(page, THIS_PERIOD)).status).toBe('Draft');
      await openPayItems(page);
      await expect(page.getByRole('button', { name: 'Add item' })).toBeVisible();
      const row = itemRow(page, ITEM_EMPLOYEE.code, PLUS.name);
      await row
        .getByRole('button', { name: `Actions for pay item of ${ITEM_EMPLOYEE.name}` })
        .click();
      await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText('Pay item deleted.').first()).toBeVisible({ timeout: 15_000 });
    });

    await step('Clean-up: the items, the fictional employee and Ingyin Thwe’s Cash', async () => {
      for (const item of created) await deleteItem(page, item);
      const newcomer = await call<Versioned>(page, 'GET', `/api/employees/${ids[NEWCOMER.code]}`);
      const gone = await call(page, 'DELETE', `/api/employees/${ids[NEWCOMER.code]}`, {
        rowVersion: newcomer.json.rowVersion,
      });
      expect(gone.status, gone.text).toBe(204);
      await setPaymentMethod(page, CASH_NO_ACCOUNT.code, 'Cash');
      state.switchedCash = false;
      expect(
        (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter((i) => i.note?.includes(RUN_ID)),
      ).toHaveLength(0);
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-14: salary proration
// ---------------------------------------------------------------------------------------------

/** The proration page, loaded, on a scope. */
async function openProration(page: Page) {
  await page.goto('/payroll/salary-proration');
  await expect(page.getByRole('heading', { name: 'Salary proration', level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await loaded(page);
  // No rule is open when the page opens: open the rule for all companies.
  await openRuleForAllCompanies(page);
  await expect(page.getByRole('combobox', { name: 'Applies to' })).toBeVisible({ timeout: 15_000 });
}

const fixedDays = (page: Page) => page.getByLabel('Days in the fixed month');

/**
 * The saved rules of a policy page, one card each since the list workspace layout (a table
 * before). The open rule's card says "Shown beside" (the form sits beside the cards now).
 */
const rulesPanel = (page: Page) => page.getByRole('region', { name: 'Rules', exact: true });
const ruleCards = (page: Page) => rulesPanel(page).getByRole('listitem');
const SHOWN = 'Shown beside';

/** The API's answer to saving a proration rule (POST adds one, PUT changes one). Start before the click. */
const ruleSaved = (page: Page, method: 'POST' | 'PUT') =>
  page.waitForResponse(
    (r) =>
      r.request().method() === method &&
      new URL(r.url()).pathname.startsWith('/api/proration-policies'),
    { timeout: 30_000 },
  );

// PAY-77, PAY-78, PAY-79, PAY-82
test(
  'PAY-RS-14: salary proration by days employed: the rule, its checks, its table, and a joiner paid by it',
  flow(
    'PAY-RS-14',
    'A part month (joining or leaving) is prorated by the rule of the company, else the rule for ' +
      'all companies, else calendar days. HR sets "Days employed ÷ fixed days" on a 30-day ' +
      'month for all companies and tries it: a joiner employed the 27th to the 31st is paid 4 ' +
      'of 30 days, a leaver the 1st to the 5th 5 of 30 (PAY-77). Days outside 28 to 31, no ' +
      'month, an unknown method and a second rule for all companies are refused, and the rule ' +
      'for all companies cannot be deleted (PAY-79). A company rule from next month is listed ' +
      'after it as "not started yet"; Open shows a rule, and unsaved changes lock the table ' +
      '(PAY-82). With the company rule from October 2025, Myat Noe Khin, who joined on 6 October, ' +
      'is paid 25 of 30 days and her Fixed allowance says "5 of 30 days not employed"; a full ' +
      'month is paid in full (PAY-78). Everything is undone; the shared rule is turned off.',
  ),
  async ({ page }) => {
    test.setTimeout(600_000);
    const currency = 'MMK';
    let companyId = 0;
    let companyName = '';
    let runId = 0;
    const nextMonth = (() => {
      const d = new Date(Date.UTC(THIS_YEAR, THIS_MONTH, 1));
      return d.toISOString().slice(0, 7);
    })();

    await step(
      'Preconditions: October 2025 has no period; the joiner and her company',
      async () => {
        await openProration(page);
        expect((await runs(page)).map((r) => r.periodName)).not.toContain(OCTOBER.name);
        const joiner = await call<{ companyId: number; joiningDate: string }>(
          page,
          'GET',
          `/api/employees/${await employeeIdOf(page, JOINER.code)}`,
        );
        expect(joiner.json.joiningDate).toBe(JOINER.joined);
        companyId = joiner.json.companyId;
        companyName = await companyNameOf(page, companyId);
        const own = (await rulesOf(page, 'proration-policies')).find(
          (r) => r.companyId === companyId,
        );
        expect(
          own,
          `${companyName} has no own proration rule yet (leftover? remove it)`,
        ).toBeFalsy();
      },
    );

    await step(
      'PAY-77: HR sets days employed ÷ 30 for all companies, from the current month',
      async () => {
        await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(
          'All companies',
        );
        await page.getByLabel('From month').fill(todayIso().slice(0, 7));
        await choose(page, 'Prorate a part month by', 'Days employed ÷ fixed days');
        await fixedDays(page).fill('30');
        await setActive(page, true);
        state.sharedRules.add('proration-policies');
        await expect(page.locator('.formula')).toHaveText(
          'Basic paid = basic salary × days employed ÷ 30 (at most the full salary)',
        );
      },
    );

    await step('PAY-77: Try it: a joiner is paid 4 of 30 days, a leaver 5 of 30', async () => {
      // The sample is in the "Try it" drawer, for the rule open on the page.
      const tryIt = await openTryItDrawer(page);
      await tryIt.getByLabel(`Basic salary (${currency})`).fill('330000');
      await tryIt.getByLabel('Days in the month').fill('31');
      await tryIt.getByLabel('Days employed').fill('5');
      await expect(tryIt.getByRole('combobox', { name: 'Part month', exact: true })).toContainText(
        'Joined in the month',
      );
      await expect(tryIt.locator('.result')).toHaveText(
        `330,000 × 4 ÷ 30 = ${currency} 44,000 basic`,
      );
      await choose(page, 'Part month', 'Left in the month');
      await expect(tryIt.locator('.result')).toHaveText(
        `330,000 × 5 ÷ 30 = ${currency} 55,000 basic`,
      );
      await closeTryIt(page);
    });

    await step('PAY-79: 27, 32 and no days, and no month, are refused', async () => {
      const save = page.getByRole('button', { name: 'Save rule' });
      for (const value of ['27', '32', '']) {
        await fixedDays(page).fill(value);
        await save.click();
        await expect(page.getByText('Enter the days from 28 to 31.')).toBeVisible();
      }
      await fixedDays(page).fill('30');
      await page.getByLabel('From month').fill('');
      await save.click();
      await expect(page.getByText('Choose a month.')).toBeVisible();
      await page.getByLabel('From month').fill(todayIso().slice(0, 7));
    });

    await step(
      'PAY-77: HR saves the rule; the rules table reads "days employed ÷ 30"',
      async () => {
        await page.getByRole('button', { name: 'Save rule' }).click();
        await expect(page.getByText('Proration rule saved.')).toBeVisible({ timeout: 15_000 });
        const shared = ruleCards(page).filter({ hasText: 'All companies' });
        await expect(shared).toContainText('Part months: days employed ÷ 30');
        await expect(shared).toContainText('Active');
      },
    );

    await step(
      'PAY-79: by API, an unknown method, a second shared rule and deleting it are refused',
      async () => {
        const shared = (await rulesOf(page, 'proration-policies')).find(
          (r) => r.companyId === null,
        )!;
        const weekly = await call(page, 'POST', '/api/proration-policies', {
          companyId: companyId,
          isActive: true,
          effectiveFrom: `${todayIso().slice(0, 7)}-01`,
          method: 'Weekly',
          fixedDays: 30,
        });
        expect(weekly.status, weekly.text).toBe(400);
        expect(weekly.text).toContain('Choose how a part month is prorated.');
        expect(weekly.text).toContain('Choose CalendarDays, FixedDays or DaysEmployed.');
        const second = await call(page, 'POST', '/api/proration-policies', {
          companyId: null,
          isActive: true,
          effectiveFrom: `${todayIso().slice(0, 7)}-01`,
          method: 'DaysEmployed',
          fixedDays: 30,
        });
        expect(second.status, second.text).toBe(400);
        expect(second.text).toContain('A proration rule already exists for this scope.');
        const removal = await call(page, 'DELETE', `/api/proration-policies/${shared.id}`, {
          rowVersion: shared.rowVersion,
        });
        expect(removal.status, removal.text).toBe(409);
        expect(removal.text).toContain(
          'The rule for every company cannot be deleted. Turn it off instead.',
        );
      },
    );

    await step(
      `PAY-82: HR saves a rule of ${companyName} from next month; the table lists both`,
      async () => {
        await choose(page, 'Applies to', new RegExp(`^${companyName}`));
        await expect(page.getByText('Follows All companies until saved here')).toBeVisible();
        await page.getByLabel('From month').fill(nextMonth);
        await setActive(page, true);
        // The toast of the shared rule's save can still be showing: wait for this save itself.
        const saved = ruleSaved(page, 'POST');
        await page.getByRole('button', { name: 'Save rule' }).click();
        expect((await saved).ok(), 'the rule is saved').toBe(true);
        await expect(page.getByText('Proration rule saved.').first()).toBeVisible({
          timeout: 15_000,
        });
        const own = (await rulesOf(page, 'proration-policies')).find(
          (r) => r.companyId === companyId,
        )!;
        state.companyRules.push({ kind: 'proration-policies', id: own.id });
        const lines = ruleCards(page);
        await expect(lines.first()).toContainText('All companies');
        const mine = lines.filter({ hasText: companyName });
        await expect(mine).toContainText('not started yet');
        await expect(mine).toContainText(SHOWN);
      },
    );

    await step(
      'PAY-82: Open shows another rule; unsaved changes ask before they are discarded',
      async () => {
        const table = rulesPanel(page);
        await table.getByRole('button', { name: 'Open the rule for All companies' }).click();
        await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(
          'All companies',
        );
        await expect(ruleCards(page).first()).toContainText(SHOWN);
        // Since the list workspace layout (b4f9468) unsaved changes no longer disable the other
        // rules' Open buttons: Open asks first, and Cancel keeps the change.
        await fixedDays(page).fill('29');
        const open = table.getByRole('button', { name: `Open the rule for ${companyName}` });
        await open.click();
        await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
        await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(
          'All companies',
        );
        await expect(fixedDays(page)).toHaveValue('29');
        await page.getByRole('button', { name: 'Reset' }).click();
        await expect(fixedDays(page)).toHaveValue('30');
        await open.click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(companyName);
      },
    );

    await step(
      `PAY-78: ${companyName}'s rule starts in October 2025; HR processes October 2025`,
      async () => {
        await page.getByLabel('From month').fill('2025-10');
        const saved = ruleSaved(page, 'PUT');
        await page.getByRole('button', { name: 'Save rule' }).click();
        expect((await saved).ok(), 'the rule is saved').toBe(true);
        await expect(page.getByText('Proration rule saved.').first()).toBeVisible({
          timeout: 15_000,
        });
        await page.goto('/payroll/processing');
        await openDialog(page, 'New payroll period');
        const shown = dialog(page).locator('.year strong');
        for (let year = Number(await shown.innerText()); year > OCTOBER.year; year--) {
          await dialog(page).getByRole('button', { name: 'Previous year' }).click();
          await expect(shown).toHaveText(String(year - 1));
        }
        const tileOf = dialog(page).getByRole('radio', {
          name: new RegExp(`^${OCTOBER.month} ${OCTOBER.year},`),
        });
        await tileOf.click();
        await expect(tileOf).toHaveAttribute('aria-checked', 'true');
        state.createdPeriods.add(OCTOBER.name);
        await dialog(page).getByRole('button', { name: 'Create period' }).click();
        await expect(page.getByText(`${OCTOBER.name} created as a draft.`)).toBeVisible();
        runId = (await runNamed(page, OCTOBER.name)).id;
        await openRun(page, runId, OCTOBER.name);
        await processRun(page, OCTOBER.name);
      },
    );

    await step('PAY-78: Myat Noe Khin is paid 25 of 30 days; her Fixed allowance too', async () => {
      const id = await employeeIdOf(page, JOINER.code);
      const monthly = await basicOn(page, id, '2025-10-31');
      const slip = await payslipOf(page, runId, id);
      expect(slip.basicSalary, 'basic = monthly × 25 ÷ 30').toBeCloseTo((monthly * 25) / 30, 2);
      const fixed = slip.earnings.find((l) => /days not employed/.test(l.basis));
      expect(fixed, 'a Fixed earning prorated on the same days').toBeTruthy();
      expect(fixed!.basis).toContain('5 of 30 days not employed');
      const sheet = await openPayslip(page, runId, JOINER.code);
      await expect(sheet).toContainText('5 of 30 days not employed');
    });

    await step('PAY-78: a full month is paid in full', async () => {
      const id = await employeeIdOf(page, 'EMP006');
      const slip = await payslipOf(page, runId, id);
      expect(slip.basicSalary).toBe(await basicOn(page, id, '2025-10-31'));
    });

    await step('Clean-up: October 2025, the company rule and the shared rule', async () => {
      await openRun(page, runId, OCTOBER.name);
      await returnToDraft(page, OCTOBER.name);
      const run = await runNamed(page, OCTOBER.name);
      const gone = await call(page, 'DELETE', `/api/payroll-runs/${run.id}`, {
        rowVersion: run.rowVersion,
      });
      expect(gone.status, gone.text).toBe(204);
      state.createdPeriods.delete(OCTOBER.name);

      await openProration(page);
      await choose(page, 'Applies to', new RegExp(`^${companyName}`));
      await page.getByRole('button', { name: 'Remove own rule' }).click();
      await alertDialog(page).getByRole('button', { name: 'Remove' }).click();
      await expect(page.getByText('Rule removed.')).toBeVisible({ timeout: 15_000 });
      state.companyRules = state.companyRules.filter((r) => r.kind !== 'proration-policies');
      await expect(page.getByText('Follows All companies until saved here')).toBeVisible();

      await choose(page, 'Applies to', 'All companies');
      await setActive(page, false);
      await page.getByRole('button', { name: 'Save rule' }).click();
      await expect(page.getByText('Proration rule saved.')).toBeVisible({ timeout: 15_000 });
      const shared = (await rulesOf(page, 'proration-policies')).find((r) => r.companyId === null)!;
      expect(shared.isActive).toBe(false);
      state.sharedRules.delete('proration-policies');
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-15: the payslip sheet and its export
// ---------------------------------------------------------------------------------------------

type ExcelJSModule = typeof import('exceljs');
async function excel(): Promise<ExcelJSModule> {
  const module = await import('exceljs');
  return ((module as { default?: ExcelJSModule }).default ?? module) as ExcelJSModule;
}

// PAY-80, PAY-81
test(
  'PAY-RS-15: payslips of a paid month as a sheet: columns, totals, sorting, filters, a kept choice and an Excel export',
  flow(
    'PAY-RS-15',
    'Payroll reads the payslips of a month like its payroll spreadsheet: one row per payslip, ' +
      'one column per earning and deduction, the totals and a "Total (n)" row; sorting, a ' +
      'department filter and a name search narrow it, and the heading and totals follow. A row ' +
      'opens the payslip, and the choice of Table or Sheet is kept after a reload (PAY-80). ' +
      'Export Excel writes the sheet as shown, filters included (PAY-81). The latest paid month ' +
      'is used; nothing is changed.',
  ),
  async ({ page }) => {
    let paid!: Run;
    await step(
      'Payroll opens the payslips of the latest paid month: the sheet is the default',
      async () => {
        await page.goto('/payroll/processing');
        await loaded(page);
        paid = (await runs(page))
          .filter((r) => r.status === 'Paid')
          .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))[0];
        expect(paid, 'a paid period').toBeTruthy();
        await page.evaluate(() => localStorage.removeItem('hrms.payslips.view'));
        await page.goto(`/payroll/payslips?run=${paid.id}`);
        await loaded(page);
        const sheet = page.getByRole('radio', { name: 'Sheet' });
        await expect(sheet).toHaveAttribute('aria-checked', 'true', { timeout: 15_000 });
        await expect(rows(page)).toHaveCount(paid.employeeCount, { timeout: 15_000 });
      },
    );

    await step('PAY-80: the columns, a row per payslip and the "Total (n)" row', async () => {
      const grid = page.getByRole('region', { name: `Payslips, ${paid.periodName}` });
      const headers = (await grid.locator('thead th').allInnerTexts()).map((h) =>
        h.replace(/\s+\S+$/, '').trim(),
      );
      for (const h of [
        'No.',
        'ID',
        'Name',
        'Department',
        'Position',
        'Basic',
        'Days employed',
        'Unpaid leave days',
        'Total before deductions',
        'Total deductions',
        'Total after deductions',
      ]) {
        expect(
          headers.some((x) => x.startsWith(h)),
          `column ${h}`,
        ).toBe(true);
      }
      expect(headers.indexOf('Housing allowance'), 'an earning column').toBeGreaterThan(
        headers.findIndex((x) => x.startsWith('Unpaid leave days')),
      );
      await expect(grid.locator('tfoot')).toContainText(`Total (${paid.employeeCount})`);
      await expect(summaryValue(page, PAYSLIP_TOTALS, 'Payslips')).toHaveText(
        String(paid.employeeCount),
      );
    });

    let department = '';
    let shown = 0;
    await step(
      'PAY-80: sorting, a department filter and a name search narrow the sheet',
      async () => {
        const grid = page.getByRole('region', { name: `Payslips, ${paid.periodName}` });
        await grid.getByRole('button', { name: /^Name/ }).click();
        await expect(grid.locator('thead th').filter({ hasText: 'Name' }).first()).toHaveAttribute(
          'aria-sort',
          'ascending',
        );
        const names = await grid.locator('tbody tr td:nth-child(3)').allInnerTexts();
        expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
        department = (
          await grid.locator('tbody tr').first().locator('td').nth(3).innerText()
        ).trim();
        await chooseFilter(page, 'Department', department);
        await loaded(page);
        await expect
          .poll(async () => (await rows(page).allInnerTexts()).every((t) => t.includes(department)))
          .toBe(true);
        shown = await rows(page).count();
        expect(shown).toBeLessThan(paid.employeeCount);
        await expect(summaryValue(page, PAYSLIP_TOTALS, 'Payslips found')).toHaveText(
          String(shown),
        );
        const net = amount(await summaryValue(page, PAYSLIP_TOTALS, 'Net').innerText());
        const sumNet = await call<{ items: { netSalary: number; departmentName: string }[] }>(
          page,
          'GET',
          `/api/payslips/query?runId=${paid.id}&pageSize=500`,
        );
        const expected = sumNet.json.items
          .filter((p) => p.departmentName === department)
          .reduce((s, p) => s + p.netSalary, 0);
        expect(Math.abs(net - expected), 'the Net total follows the filter').toBeLessThan(1);
      },
    );

    await step('PAY-81: Export Excel writes the sheet as shown', async () => {
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export Excel' }).click();
      const file = await downloading;
      const slug = paid.periodName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      expect(file.suggestedFilename()).toBe(`payslips-${slug}.xlsx`);
      await expect(page.getByText(`Exported ${shown} payslips to Excel.`)).toBeVisible();
      const book = new (await excel()).Workbook();
      await book.xlsx.load((await readFile(await file.path())) as never);
      const ws = book.getWorksheet('Payslips')!;
      const texts: string[] = [];
      ws.eachRow((row) => texts.push(String(row.values)));
      const dataRows = texts.filter((t) => t.includes(department));
      expect(dataRows.length, 'one row per shown payslip').toBe(shown);
    });

    await step('PAY-81: a search with no match disables the export', async () => {
      await page.getByRole('searchbox', { name: 'Employee name or code' }).fill(`zz-${RUN_ID}`);
      await expect(page.getByText('No payslips found')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Export Excel' })).toBeDisabled();
      await page.getByRole('searchbox', { name: 'Employee name or code' }).fill('');
    });

    await step('PAY-80: a row opens the payslip', async () => {
      await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
      const code = /EMP\d{3}/.exec(await rows(page).first().innerText())![0];
      await rows(page).first().click();
      await expect(page).toHaveURL(/\/payroll\/payslips\/\d+$/);
      await expect(page.getByRole('article', { name: /^Payslip, / })).toContainText(code, {
        timeout: 15_000,
      });
    });

    await step(
      'PAY-80, PAY-81: the Table choice is kept after a reload; Export is for the sheet only',
      async () => {
        await page.goto(`/payroll/payslips?run=${paid.id}`);
        await loaded(page);
        await page.getByRole('radio', { name: 'Table' }).click();
        await expect(page.getByRole('button', { name: 'Export Excel' })).toHaveCount(0);
        await page.reload();
        await loaded(page);
        await expect(page.getByRole('radio', { name: 'Table' })).toHaveAttribute(
          'aria-checked',
          'true',
          { timeout: 15_000 },
        );
        await page.getByRole('radio', { name: 'Sheet' }).click();
        await page.reload();
        await expect(page.getByRole('radio', { name: 'Sheet' })).toHaveAttribute(
          'aria-checked',
          'true',
          { timeout: 15_000 },
        );
      },
    );
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-16: the salary components screen and pay item components in a structure
// ---------------------------------------------------------------------------------------------

/** A component row on the Salary components screen, searched by code. */
async function componentRow(page: Page, code: string): Promise<Locator> {
  await page.getByRole('searchbox', { name: 'Search by code or name' }).fill(code);
  const row = page.locator('tr.sc-row').filter({ hasText: code });
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  return row;
}

// PAY-83, PAY-84
test(
  'PAY-RS-16: the salary components screen shows pay item components and inactive ones; a structure warns before adding a pay item component',
  flow(
    'PAY-RS-16',
    'Salary components are tried on a sample basic: gross, deductions and net follow it. A ' +
      'component in no structure, such as "Pay difference (+)", is paid only as pay items and ' +
      'is not counted. A component a structure uses can be turned off; it then warns that ' +
      'payroll skips it until it is on again (PAY-83). In a structure, a component that pay ' +
      'items use shows how many and warns that its own value would be paid to everyone; Save ' +
      'asks first: Go back keeps the form, Add anyway saves. An inactive component that is not ' +
      'chosen cannot be ticked (PAY-84). The test makes its own component, structure and pay ' +
      'item and deletes them.',
  ),
  async ({ page }) => {
    test.slow();
    let item!: Versioned;

    await step('Setup: a pay item of "Pay difference (+)" this month (API)', async () => {
      await page.goto('/payroll/salary-components');
      await loaded(page);
      const created = await call<Versioned>(page, 'POST', '/api/pay-items', {
        employeeId: await employeeIdOf(page, ITEM_EMPLOYEE.code),
        year: THIS_YEAR,
        month: THIS_MONTH,
        componentId: (await componentOf(page, PLUS.code)).id,
        amount: 5000,
        note: `${RUN_ID} pay item component`,
      });
      expect(created.status, created.text).toBe(201);
      item = created.json;
    });

    await step('PAY-83: the totals follow each sample basic', async () => {
      await page.goto('/payroll/salary-components');
      await loaded(page);
      // The sample basic is a select in the Filter drawer. The summary beside the title shows
      // "Net on <basic>", with the gross and the deductions in its tooltip.
      await openFilterDrawer(page);
      await openSelect(
        filterDrawer(page).getByRole('combobox', { name: 'Sample basic salary', exact: true }),
      );
      await expect(page.getByRole('listbox').getByRole('option').first()).toBeVisible();
      const basics = (await page.getByRole('listbox').getByRole('option').allInnerTexts()).map(
        (t) => t.trim(),
      );
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await closeFilterDrawer(page);
      expect(basics.length, 'sample basics').toBeGreaterThan(1);
      const seen = new Set<string>();
      for (const basic of basics) {
        await chooseFilter(page, 'Sample basic salary', basic);
        const net = summaryValue(page, 'Salary components summary', `Net on ${basic}`);
        await expect(net).toBeVisible();
        await net.hover();
        const tooltip = page.locator('.mat-mdc-tooltip');
        await expect(tooltip).toContainText(/Gross .* deductions /);
        seen.add(`${await tooltip.innerText()} → net ${await net.innerText()}`);
        await page.mouse.move(0, 0);
        await expect(tooltip).toHaveCount(0);
      }
      expect(seen.size, 'gross, deductions and net change with the basic').toBe(basics.length);
    });

    await step(
      'PAY-83: "Pay difference (+)" is paid as pay items only and is not counted',
      async () => {
        const row = await componentRow(page, PLUS.code);
        await expect(row).toContainText('Pay items only');
        await expect(row).toContainText('Not used');
        await row.click();
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page)).toContainText('In no salary structure: paid only as pay items');
        await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
        await expect(dialog(page)).toHaveCount(0);
      },
    );

    await step('Setup: HR adds a component and a structure that uses it', async () => {
      await page.getByRole('searchbox', { name: 'Search by code or name' }).fill('');
      await openDialog(page, 'Add component');
      await dialog(page).getByLabel('Code').fill(COMPONENT.code);
      await dialog(page).getByLabel('Component name').fill(COMPONENT.name);
      await dialog(page)
        .getByRole('radio', { name: /^Earning/ })
        .check();
      await dialog(page)
        .getByRole('radio', { name: /^Fixed amount/ })
        .check();
      await dialog(page).getByLabel('Monthly amount').fill('12000');
      await dialog(page).getByRole('button', { name: 'Create component' }).click();
      await expect(
        page.getByText(`Salary component "${COMPONENT.name}" created successfully.`),
      ).toBeVisible();

      await page.goto('/payroll/salary-structures');
      await loaded(page);
      await expect(async () => {
        if (await dialog(page).isVisible()) {
          await dialog(page).getByRole('button', { name: 'Cancel' }).click();
          await expect(dialog(page)).toHaveCount(0);
        }
        await page.getByRole('button', { name: 'Add structure' }).click();
        await expect(
          dialog(page).getByRole('checkbox', { name: new RegExp(COMPONENT.name) }),
        ).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await dialogFocused(page);
      await dialog(page).getByLabel('Code').fill(STRUCTURE.code);
      await dialog(page).getByLabel('Structure name').fill(STRUCTURE.name);
      await dialog(page)
        .getByRole('checkbox', { name: new RegExp(COMPONENT.name) })
        .check();
      await dialog(page).getByRole('button', { name: 'Create structure' }).click();
      await expect(
        page.getByText(`Salary structure "${STRUCTURE.name}" created successfully.`),
      ).toBeVisible();
    });

    await step('PAY-83: the component is used in 1 structure; turned off, it warns', async () => {
      await page.goto('/payroll/salary-components');
      await loaded(page);
      let row = await componentRow(page, COMPONENT.code);
      await expect(row).toContainText('1 structure');
      await row.click();
      await expect(dialog(page)).toBeVisible();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Edit' }).click();
      await expect(dialog(page).getByRole('button', { name: 'Save changes' })).toBeVisible();
      // Status is the Active slide toggle of the form.
      const active = dialog(page).getByRole('switch', { name: 'Active' });
      await expect(active).toHaveAttribute('aria-checked', 'true');
      await active.click();
      await expect(active).toHaveAttribute('aria-checked', 'false');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(
        page.getByText(`Salary component "${COMPONENT.name}" updated successfully.`),
      ).toBeVisible();
      await expect(dialog(page)).toHaveCount(0);
      row = await componentRow(page, COMPONENT.code);
      await expect(row).toContainText('Inactive');
      await row.click();
      await expect(dialog(page)).toContainText(
        'Inactive, but still in 1 salary structure. Payroll runs skip it until it is turned on again.',
      );
      await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step(
      'PAY-84: in the structure, a pay item component warns; Save asks first',
      async () => {
        await page.goto('/payroll/salary-structures');
        await loaded(page);
        await page.getByRole('searchbox', { name: 'Search by code or name' }).fill(STRUCTURE.code);
        await expect(page.getByRole('article')).toHaveCount(1, { timeout: 15_000 });
        await page
          .getByRole('article', { name: STRUCTURE.name })
          .getByRole('button', { name: 'View details' })
          .click();
        await expect(dialog(page)).toBeVisible();
        await dialogFocused(page);
        await dialog(page).getByRole('button', { name: 'Edit' }).click();
        const plus = dialog(page).getByRole('checkbox', { name: new RegExp(`${PLUS.code}`) });
        await expect(plus).toBeVisible({ timeout: 15_000 });
        await expect(
          dialog(page).locator('label.pick').filter({ hasText: PLUS.code }),
        ).toContainText(/used in \d+ pay items?/);
        // The inactive PENSION, not in the structure, cannot be ticked.
        const pension = dialog(page).locator('label.pick').filter({ hasText: 'PENSION' });
        await expect(pension).toContainText('inactive, turn it on in Salary components');
        await expect(pension.getByRole('checkbox')).toBeDisabled();
        await plus.check();
        await expect(
          dialog(page).getByRole('note').filter({ hasText: 'A pay item component' }),
        ).toContainText('A pay item component: in a structure its own value');
        await dialog(page).getByRole('button', { name: 'Save changes' }).click();
        await expect(alertDialog(page)).toContainText('Add pay item components?');
        await alertDialog(page).getByRole('button', { name: 'Go back' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(plus).toBeChecked();
        await dialog(page).getByRole('button', { name: 'Save changes' }).click();
        await alertDialog(page).getByRole('button', { name: 'Add anyway' }).click();
        await expect(
          page.getByText(`Salary structure "${STRUCTURE.name}" updated successfully.`),
        ).toBeVisible({ timeout: 15_000 });
        const saved = (
          await call<{ code: string; componentIds: number[] }[]>(
            page,
            'GET',
            '/api/salary-structures',
          )
        ).json.find((s) => s.code === STRUCTURE.code)!;
        expect(saved.componentIds).toContain((await componentOf(page, PLUS.code)).id);
      },
    );

    await step('Clean-up: the structure, the component and the pay item', async () => {
      for (const kind of ['salary-structures', 'salary-components']) {
        const list = await call<(Versioned & { code: string })[]>(page, 'GET', `/api/${kind}`);
        const mine = list.json.find(
          (x) => x.code === (kind === 'salary-structures' ? STRUCTURE.code : COMPONENT.code),
        )!;
        const gone = await call(page, 'DELETE', `/api/${kind}/${mine.id}`, {
          rowVersion: mine.rowVersion,
        });
        expect(gone.status, gone.text).toBe(204);
      }
      await deleteItem(page, item);
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-17: pay items from Excel
// ---------------------------------------------------------------------------------------------

/** Reads the sheets of an .xlsx written by the API (Open XML SDK parts; see excel.flow.spec.ts). */
async function readSheets(file: Buffer): Promise<{ name: string; rows: string[][] }[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(file);
  const part = async (name: string) => (await zip.file(name)?.async('string')) ?? '';
  const unescape = (t: string) =>
    t
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&apos;', "'")
      .replaceAll('&amp;', '&');
  const texts = (xml: string) =>
    [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)]
      .map((m) => unescape(m[1]))
      .join('');
  const shared = [
    ...(await part('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g),
  ].map((m) => texts(m[1]));
  const targets = new Map(
    [...(await part('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map(
      (m) => [/Id="([^"]+)"/.exec(m[0])![1], /Target="([^"]+)"/.exec(m[0])![1]] as const,
    ),
  );
  const sheets: { name: string; rows: string[][] }[] = [];
  for (const m of (await part('xl/workbook.xml')).matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)) {
    const name = unescape(/name="([^"]*)"/.exec(m[0])![1]);
    const target = targets.get(/r:id="([^"]+)"/.exec(m[0])![1])!;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const rowsOf: string[][] = [];
    for (const row of (await part(path)).matchAll(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g)) {
      const cells: string[] = [];
      for (const cell of row[0].matchAll(
        /<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
      )) {
        const type = /t="(\w+)"/.exec(cell[1])?.[1];
        const value = /<(?:\w+:)?v>([^<]*)<\/(?:\w+:)?v>/.exec(cell[2] ?? '')?.[1] ?? '';
        cells.push(
          type === 's'
            ? shared[Number(value)]
            : type === 'inlineStr'
              ? texts(cell[2] ?? '')
              : unescape(value),
        );
      }
      rowsOf.push(cells);
    }
    sheets.push({ name, rows: rowsOf });
  }
  return sheets;
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Uploads and validates a pay items file; returns the review the API sent to the screen. */
async function uploadPayItems(page: Page, name: string, file: Buffer) {
  await page.goto('/data-exchange/import?module=pay-items');
  await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Continue to upload' }).click();
  await expect(page.getByText('Upload your Excel file')).toBeVisible();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name, mimeType: XLSX, buffer: file });
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByText('All columns match the template')).toBeVisible({ timeout: 15_000 });
  // The validate answer passes through unchanged; a copy of its body is kept (reading it from
  // the response event is unreliable once the wizard moves on).
  let body = '';
  await page.route(
    '**/imports/pay-items/validate',
    async (route) => {
      const response = await route.fetch();
      body = await response.text();
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Validate file' }).click();
  await expect.poll(() => body.length, { timeout: 15_000 }).toBeGreaterThan(0);
  const preview = (body ? JSON.parse(body) : { rows: [] }) as {
    rows: { rowNumber: number; values: Record<string, string> }[];
  };
  await expect(page.getByRole('heading', { name: 'Review before importing' })).toBeVisible({
    timeout: 15_000,
  });
  return preview;
}

/** Imports the valid rows and waits for the result. */
async function importValid(page: Page) {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('Confirm the import')).toBeVisible();
  await page.getByRole('radio', { name: /Import valid rows only/ }).check();
  await page.getByRole('button', { name: 'Import now' }).click();
  await expect(page.getByText(/^Import completed/).first()).toBeVisible({ timeout: 30_000 });
}

const count = (page: Page, label: string) => page.locator('.counts div').filter({ hasText: label });

// PAY-66
test(
  'PAY-RS-17: pay items come from Excel: a template with the component codes, masked amounts, insert then update, a locked month refused',
  flow(
    'PAY-RS-17',
    'HR can enter the pay items of a month from Excel. The template lists the active component ' +
      'codes on a sheet of their own. The review shows "••••" for the amounts (pay is private). ' +
      'The first import adds the item; a second file with a new amount and a blank note updates ' +
      'the same item (key: employee code, year, month and component code) and keeps the note. A ' +
      'row for a month whose payroll is past draft (a paid month) is refused with the lock ' +
      'message. Export lists the month. The item is deleted at the end.',
  ),
  async ({ page }) => {
    test.slow();
    const note = `${RUN_ID} from Excel`;
    let headers: string[] = [];
    const paid = async () =>
      (await runs(page))
        .filter((r) => r.status === 'Paid')
        .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))[0];

    await step('Preconditions: no item of Sai Htoo Aung this month', async () => {
      await openPayItems(page);
      const left = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
        (i) => i.employeeCode === ITEM_EMPLOYEE.code,
      );
      expect(left).toHaveLength(0);
    });

    await step('The template has the columns and a "Component codes" sheet', async () => {
      await page.goto('/data-exchange/import?module=pay-items');
      await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download template' }).click();
      const file = await downloading;
      const sheets = await readSheets(await readFile(await file.path()));
      const data = sheets.find((s) => s.rows[0]?.includes('Employee Code'))!;
      headers = data.rows[0];
      expect(headers).toEqual(
        expect.arrayContaining([
          'Employee Code',
          'Year',
          'Month',
          'Component Code',
          'Amount',
          'Note',
        ]),
      );
      const codes = sheets.find((s) => s.name === 'Component codes');
      expect(codes, 'a "Component codes" sheet').toBeTruthy();
      const flat = codes!.rows.flat();
      expect(flat).toContain(PLUS.code);
      expect(flat).not.toContain('PENSION');
    });

    const book = async (lines: Record<string, string | number | null>[]) => {
      const wb = new (await excel()).Workbook();
      const ws = wb.addWorksheet('Pay items');
      ws.addRow(headers);
      for (const line of lines) ws.addRow(headers.map((h) => line[h] ?? null));
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    const lastPaid = await paid();

    await step(
      'The first file: the amount is masked in the review; the paid month is refused',
      async () => {
        const review = await uploadPayItems(
          page,
          `rs-pay-items-${SHORT}.xlsx`,
          await book([
            {
              'Employee Code': ITEM_EMPLOYEE.code,
              Year: THIS_YEAR,
              Month: THIS_MONTH,
              'Component Code': PLUS.code,
              Amount: 12345,
              Note: note,
            },
            {
              'Employee Code': ITEM_EMPLOYEE.code,
              Year: lastPaid.year,
              Month: lastPaid.month,
              'Component Code': PLUS.code,
              Amount: 500,
              Note: note,
            },
          ]),
        );
        // The review table shows only the first four key columns (Employee Code, Year, Month,
        // Component Code), so Amount is not on the screen at all; the API masks it in the review.
        expect(review.rows.map((r) => r.values['amount'])).toEqual(['••••', '••••']);
        expect(JSON.stringify(review)).not.toContain('12345');
        await expect(page.getByText('12345')).toHaveCount(0);
        await expect(
          page.getByText(`Pay items of ${lastPaid.periodName} are locked`).first(),
        ).toBeVisible();
        await importValid(page);
        await expect(count(page, 'Inserted')).toContainText('1');
        const items = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
          (i) => i.employeeCode === ITEM_EMPLOYEE.code,
        );
        expect(items.map((i) => `${i.componentCode} ${i.amount} ${i.note}`)).toEqual([
          `${PLUS.code} 12345 ${note}`,
        ]);
        const inPaid = (await itemsOf(page, lastPaid.year, lastPaid.month)).filter((i) =>
          i.note?.includes(RUN_ID),
        );
        expect(inPaid).toHaveLength(0);
      },
    );

    await step('The second file updates the same item and keeps the note', async () => {
      await uploadPayItems(
        page,
        `rs-pay-items-${SHORT}-2.xlsx`,
        await book([
          {
            'Employee Code': ITEM_EMPLOYEE.code,
            Year: THIS_YEAR,
            Month: THIS_MONTH,
            'Component Code': PLUS.code,
            Amount: 23456,
            Note: null,
          },
        ]),
      );
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByText('Confirm the import')).toBeVisible();
      await page.getByRole('button', { name: 'Import now' }).click();
      await expect(page.getByText(/^Import completed/).first()).toBeVisible({ timeout: 30_000 });
      await expect(count(page, 'Updated')).toContainText('1');
      const items = (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter(
        (i) => i.employeeCode === ITEM_EMPLOYEE.code,
      );
      expect(items.map((i) => `${i.componentCode} ${i.amount} ${i.note}`)).toEqual([
        `${PLUS.code} 23456 ${note}`,
      ]);
    });

    await step('Export of the month lists the item', async () => {
      await openPayItems(page);
      await page.getByRole('button', { name: 'Export' }).click();
      await expect(
        dialog(page).getByRole('heading', { name: /^Export .+ to Excel$/ }),
      ).toBeVisible();
      const downloading = page.waitForEvent('download');
      await dialog(page).getByRole('button', { name: 'Export to Excel' }).click();
      const file = await downloading;
      const sheets = await readSheets(await readFile(await file.path()));
      const data = sheets.find((s) => s.rows[0]?.includes('Employee Code'))!;
      const code = data.rows[0].indexOf('Employee Code');
      const component = data.rows[0].indexOf('Component Code');
      const line = data.rows
        .slice(1)
        .find((r) => r[code] === ITEM_EMPLOYEE.code && r[component] === PLUS.code);
      expect(line, 'the imported item is exported').toBeTruthy();
    });

    await step('Clean-up: HR deletes the imported item', async () => {
      for (const item of (await itemsOf(page, THIS_YEAR, THIS_MONTH)).filter((i) =>
        i.note?.includes(RUN_ID),
      )) {
        await deleteItem(page, item);
      }
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-18: a raise between two months
// ---------------------------------------------------------------------------------------------

// PAY-10, PAY-19, PAY-24 as one story
test(
  'PAY-RS-18: a raise from the 1st of the next month: the old month keeps the old salary',
  flow(
    'PAY-RS-18',
    'Hnin Ei Phyu gets a raise from 1 December 2025. HR does not change the old salary row but ' +
      'adds a new one with the date the raise starts; payroll takes, for each month, the last row ' +
      'that has started by the end of that month. So November is paid with the old basic and ' +
      'December with the new one, although the raise was already entered when November was ' +
      'processed. Months go in order: December cannot be processed while November still waits ' +
      'for approval, and whoever processed November may not approve it, so a second person (a ' +
      'throwaway HR Officer) does. After December is processed the November payslip is ' +
      'unchanged. The test then removes both periods, the salary row and the account; nothing is ' +
      'marked as paid and the salary of today never changes.',
  ),
  async ({ page, browser }, testInfo) => {
    test.setTimeout(600_000);
    let employeeId = 0;
    let oldBasic = 0;
    let todayBasic = 0;
    let structure = '';
    let november = 0;
    let december = 0;

    /** The basic salary on her payslip of a run, as the payslip sheet shows it. */
    const basicOnSheet = async (runId: number) => {
      const sheet = await openPayslip(page, runId, RAISED.code);
      const line = sheet.getByRole('table', { name: 'Earnings' }).locator('tbody tr').first();
      await expect(line).toContainText('Basic salary');
      return amount(await line.locator('td.num').innerText());
    };
    const create = async (p: typeof NOVEMBER) => {
      const made = await call<Run>(page, 'POST', '/api/payroll-runs', {
        year: p.year,
        month: p.month,
      });
      expect(made.status, made.text).toBe(201);
      state.createdPeriods.add(p.name);
      return made.json.id;
    };

    await step('Preconditions: both months are free; the salary before the raise', async () => {
      await page.goto('/payroll/employee-salaries');
      await loaded(page);
      const all = await runs(page);
      for (const p of [NOVEMBER, DECEMBER]) {
        expect(
          all.map((r) => r.periodName),
          `${p.name} must not exist yet (a leftover? delete it first)`,
        ).not.toContain(p.name);
      }
      expect(
        all.filter((r) => r.year <= 2025 && ['Draft', 'Pending Approval'].includes(r.status)),
        'no earlier period is unfinished',
      ).toEqual([]);
      employeeId = await employeeIdOf(page, RAISED.code);
      oldBasic = await basicOn(page, employeeId, NOVEMBER.end);
      todayBasic = await basicOn(page, employeeId, todayIso());
      expect(oldBasic, 'the raise is above the old basic').toBeLessThan(RAISED.basic);
      const hers = await call<{ items: { structureId: number; effectiveFrom: string }[] }>(
        page,
        'GET',
        `/api/salary-assignments/query?employeeId=${employeeId}&pageSize=50`,
      );
      const current = hers.json.items
        .filter((a) => a.effectiveFrom <= NOVEMBER.end)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
      const structures = await call<{ id: number; name: string }[]>(
        page,
        'GET',
        '/api/salary-structures',
      );
      structure = structures.json.find((s) => s.id === current.structureId)!.name;
    });

    await step(`HR adds a salary row for ${RAISED.name} from ${RAISED.from}`, async () => {
      const option = page.getByRole('option', { name: `${RAISED.name} · ${RAISED.code}` });
      // The form gets the list of people when it opens: open it again if they were not there yet.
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
        .getByRole('radio', { name: new RegExp(structure) })
        .check();
      await dialog(page).getByLabel('Monthly basic salary').fill(String(RAISED.basic));
      await dialog(page).getByLabel('Effective from').fill(RAISED.from);
      await dialog(page).getByRole('textbox', { name: 'Remarks' }).fill(`${RUN_ID} raise`);
      const answer = page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' &&
          new URL(r.url()).pathname === '/api/salary-assignments',
      );
      await dialog(page).getByRole('button', { name: 'Save salary' }).click();
      expect((await answer).status(), 'the salary row is saved').toBe(201);
      const found = await call<{ items: Versioned[] }>(
        page,
        'GET',
        `/api/salary-assignments/query?employeeId=${employeeId}&search=${RUN_ID}&pageSize=5`,
      );
      expect(found.json.items).toHaveLength(1);
      state.raiseId = found.json.items[0].id;
      expect(await basicOn(page, employeeId, NOVEMBER.end), 'November: the old row').toBe(oldBasic);
      expect(await basicOn(page, employeeId, DECEMBER.end), 'December: the new').toBe(RAISED.basic);
      expect(await basicOn(page, employeeId, todayIso()), 'today').toBe(todayBasic);
    });

    await step('HR processes November 2025: the payslip has the old basic', async () => {
      november = await create(NOVEMBER);
      await openRun(page, november, NOVEMBER.name);
      await processRun(page, NOVEMBER.name);
      expect((await payslipOf(page, november, employeeId)).basicSalary).toBe(oldBasic);
      expect(await basicOnSheet(november)).toBe(oldBasic);
    });

    await step('December cannot be processed while November waits for approval', async () => {
      december = await create(DECEMBER);
      const run = await runNamed(page, DECEMBER.name);
      const refused = await call(page, 'POST', `/api/payroll-runs/${december}/process`, {
        rowVersion: run.rowVersion,
      });
      expect(refused.status, refused.text).toBe(409);
      expect(refused.text).toContain(
        'Finish November 2025 (Pending Approval) before processing December 2025.',
      );
    });

    await step('A second person approves November', async () => {
      const baseURL = String(testInfo.project.use.baseURL);
      const approver = await signInApprover(page, browser, baseURL, [RAISED.code]);
      state.approverId = approver.id;
      try {
        await approvePeriod(approver.page, november, NOVEMBER.name);
      } finally {
        await approver.context.close();
      }
    });

    await step('HR processes December 2025: the payslip has the new basic', async () => {
      await openRun(page, december, DECEMBER.name);
      await processRun(page, DECEMBER.name);
      expect((await payslipOf(page, december, employeeId)).basicSalary).toBe(RAISED.basic);
      expect(await basicOnSheet(december)).toBe(RAISED.basic);
    });

    await step('The November payslip still shows the old basic', async () => {
      expect(await basicOnSheet(november)).toBe(oldBasic);
    });

    await step('Clean-up: December, November, the salary row and the account', async () => {
      // The later month first, as a real correction would go.
      await removePeriod(page, december, `${RUN_ID} clean-up`);
      state.createdPeriods.delete(DECEMBER.name);
      await removePeriod(page, november, `${RUN_ID} clean-up`);
      state.createdPeriods.delete(NOVEMBER.name);
      await deleteSalaryRow(page, state.raiseId);
      state.raiseId = 0;
      await removeApprover(page, state.approverId);
      state.approverId = 0;
      expect(await basicOn(page, employeeId, DECEMBER.end)).toBe(oldBasic);
      expect(await basicOn(page, employeeId, todayIso())).toBe(todayBasic);
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-19: a raise inside a month
// ---------------------------------------------------------------------------------------------

// PAY-86
test(
  'PAY-RS-19: a raise from the 15th splits the month by days; a corrected date pays it in full',
  flow(
    'PAY-RS-19',
    'Hnin Ei Phyu gets a raise in the middle of December 2025. HR adds a new salary row from the ' +
      '15th; the old row stays and ends on the 14th. Payroll pays each salary for its own days: ' +
      '14 of 31 days on the old basic and 17 of 31 on the new one. The payslip shows both parts ' +
      'under Basic salary, and allowances in percent follow that basic. Then HR finds that the ' +
      'date was wrong, the raise starts on the 1st: the period goes back to draft, HR corrects ' +
      'the row and processes again, and the whole month is paid with the new basic. The test ' +
      'removes the period and the salary row; nothing is approved or paid and the salary of ' +
      'today never changes.',
  ),
  async ({ page }) => {
    test.setTimeout(300_000);
    let employeeId = 0;
    let colleagueId = 0;
    let oldBasic = 0;
    let todayBasic = 0;
    let december = 0;
    /** Housing allowance as a share of the basic, on the payslip of the split month. */
    let housingShare = 0;

    /** Her salary details on Employee Salaries. */
    const openSalary = async () => {
      await page.goto('/payroll/employee-salaries');
      await loaded(page);
      await page
        .getByRole('searchbox', { name: 'Search by name, employee ID or remarks' })
        .fill(RAISED.code);
      await expect(page.locator('tr.salary-row')).toHaveCount(1, { timeout: 15_000 });
      await page.locator('tr.salary-row').click();
      await expect(dialog(page)).toBeVisible();
      await dialogFocused(page);
    };
    /** The Basic salary line of the payslip sheet. */
    const basicLine = async () => {
      const sheet = await openPayslip(page, december, RAISED.code);
      const line = sheet.getByRole('table', { name: 'Earnings' }).locator('tbody tr').first();
      await expect(line).toContainText('Basic salary');
      return line;
    };

    await step('Preconditions: December 2025 is free; the salary before the raise', async () => {
      await page.goto('/payroll/employee-salaries');
      await loaded(page);
      const all = await runs(page);
      expect(
        all.map((r) => r.periodName),
        `${DECEMBER.name} must not exist yet (a leftover? delete it first)`,
      ).not.toContain(DECEMBER.name);
      expect(
        all.filter((r) => r.year <= 2025 && ['Draft', 'Pending Approval'].includes(r.status)),
        'no earlier period is unfinished',
      ).toEqual([]);
      employeeId = await employeeIdOf(page, RAISED.code);
      colleagueId = await employeeIdOf(page, 'EMP005');
      oldBasic = await basicOn(page, employeeId, DECEMBER.end);
      expect(await basicOn(page, employeeId, NOVEMBER.end), 'one salary in December').toBe(
        oldBasic,
      );
      todayBasic = await basicOn(page, employeeId, todayIso());
      expect(oldBasic, 'the raise is above the old basic').toBeLessThan(RAISED.basic);
    });

    await step(
      `HR revises the salary from ${MID_MONTH.from}: the form says it splits`,
      async () => {
        await openSalary();
        await dialog(page).getByRole('button', { name: 'Revise salary' }).click();
        await expect(dialog(page).getByRole('heading', { name: 'Revise salary' })).toBeVisible();
        await dialog(page).getByLabel('Monthly basic salary').fill(String(RAISED.basic));
        await dialog(page).getByLabel('Effective from').fill(MID_MONTH.from);
        await dialog(page).getByRole('textbox', { name: 'Remarks' }).fill(`${RUN_ID} raise`);
        await expect(
          dialog(page).getByText(
            `${oldBasic.toLocaleString('en-US')} applies until ${MID_MONTH.lastOldDay}.`,
          ),
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          dialog(page).getByText(
            `Payroll splits that month by days: the old salary to ${MID_MONTH.lastOldDay}`,
          ),
        ).toBeVisible();
        const answer = page.waitForResponse(
          (r) =>
            r.request().method() === 'POST' &&
            new URL(r.url()).pathname === '/api/salary-assignments',
        );
        await dialog(page).getByRole('button', { name: 'Save salary' }).click();
        expect((await answer).status(), 'the salary row is saved').toBe(201);
        const found = await call<{ items: Versioned[] }>(
          page,
          'GET',
          `/api/salary-assignments/query?employeeId=${employeeId}&search=${RUN_ID}&pageSize=5`,
        );
        expect(found.json.items).toHaveLength(1);
        state.raiseId = found.json.items[0].id;
        expect(await basicOn(page, employeeId, '2025-12-14'), 'the 14th: the old row').toBe(
          oldBasic,
        );
        expect(await basicOn(page, employeeId, todayIso()), 'today').toBe(todayBasic);
      },
    );

    await step('HR processes December 2025: each salary for its own days', async () => {
      const made = await call<Run>(page, 'POST', '/api/payroll-runs', {
        year: DECEMBER.year,
        month: DECEMBER.month,
      });
      expect(made.status, made.text).toBe(201);
      state.createdPeriods.add(DECEMBER.name);
      december = made.json.id;
      await openRun(page, december, DECEMBER.name);
      await expect(
        page.getByText(/\b1 salary change in the month will be split by days/),
      ).toBeVisible({ timeout: 15_000 });
      await processRun(page, DECEMBER.name);

      const slip = await payslipOf(page, december, employeeId);
      expect(slip.basicNote, 'the payslip says how the basic was made').toBeTruthy();
      const split = readSplitNote(slip.basicNote!);
      expect(split.parts.map((p) => p.basic)).toEqual([oldBasic, RAISED.basic]);
      expect(split.parts[0].days).toBe(14);
      expect(split.parts[0].days + split.parts[1].days, 'the whole month').toBe(split.parts[0].of);
      expect(slip.basicSalary).toBeCloseTo(split.pay, 2);
      expect(slip.earnings.map((l) => l.code)).not.toContain('BASIC');
      housingShare = slip.earnings.find((l) => l.code === 'HOUSING')!.amount / slip.basicSalary;
      // A colleague with one salary in the month has no such note.
      expect((await payslipOf(page, december, colleagueId)).basicNote).toBeNull();
    });

    await step('The review tags the payslip; the sheet shows both salaries', async () => {
      await page
        .getByRole('searchbox', { name: 'Search by employee name or code' })
        .fill(RAISED.code);
      const row = page.locator('tr.slip-row');
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('Salary changed');
      const slip = await payslipOf(page, december, employeeId);
      const line = await basicLine();
      await expect(line).toContainText(slip.basicNote!);
      expect(amount(await line.locator('td.num').innerText())).toBe(slip.basicSalary);
    });

    await step('The date was wrong: back to draft, HR corrects the row to the 1st', async () => {
      await openRun(page, december, DECEMBER.name);
      await returnToDraft(page, DECEMBER.name);
      await openSalary();
      await dialog(page)
        .locator('.tl__card')
        .filter({ hasText: RAISED.basic.toLocaleString('en-US') })
        .click();
      await dialog(page).getByRole('button', { name: 'Edit this row' }).click();
      await expect(dialog(page).getByRole('heading', { name: 'Edit salary row' })).toBeVisible();
      await dialog(page).getByLabel('Effective from').fill(MID_MONTH.corrected);
      const answer = page.waitForResponse(
        (r) =>
          r.request().method() === 'PUT' &&
          new URL(r.url()).pathname === `/api/salary-assignments/${state.raiseId}`,
      );
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      expect((await answer).ok(), 'the row is corrected').toBe(true);
    });

    await step('Processed again: the whole month with the new basic, no split', async () => {
      await openRun(page, december, DECEMBER.name);
      await processRun(page, DECEMBER.name);
      const slip = await payslipOf(page, december, employeeId);
      expect(slip.basicSalary).toBe(RAISED.basic);
      expect(slip.basicNote).toBeNull();
      expect(
        slip.earnings.find((l) => l.code === 'HOUSING')!.amount / slip.basicSalary,
        'the allowance in percent followed the split basic',
      ).toBeCloseTo(housingShare, 4);
      const line = await basicLine();
      await expect(line).toContainText('Monthly');
      expect(amount(await line.locator('td.num').innerText())).toBe(RAISED.basic);
    });

    await step('Clean-up: December and the salary row', async () => {
      await removePeriod(page, december, `${RUN_ID} clean-up`);
      state.createdPeriods.delete(DECEMBER.name);
      await deleteSalaryRow(page, state.raiseId);
      state.raiseId = 0;
      expect(await basicOn(page, employeeId, DECEMBER.end)).toBe(oldBasic);
      expect(await basicOn(page, employeeId, todayIso())).toBe(todayBasic);
    });
  },
);

// ---------------------------------------------------------------------------------------------
// PAY-RS-20: days without a check-out
// ---------------------------------------------------------------------------------------------

/** The most dates the warning names; the rest are counted. */
const MAX_NAMED_DATES = 10;

/** The days of a range with a check-in but no check-out, not on leave, by employee id, in order. */
async function openDaysOf(page: Page, from: string, to: string) {
  const open = new Map<number, string[]>();
  const pageSize = 200;
  for (let pageIndex = 0; ; pageIndex++) {
    const found = await call<{
      items: {
        employeeId: number;
        date: string;
        checkIn: string | null;
        checkOut: string | null;
        status: string;
      }[];
    }>(
      page,
      'GET',
      `/api/attendance-records/query?dateFrom=${from}&dateTo=${to}` +
        `&pageIndex=${pageIndex}&pageSize=${pageSize}`,
    );
    expect(found.status, found.text).toBe(200);
    for (const r of found.json.items) {
      if (!r.checkIn || r.checkOut || r.status === 'On Leave') continue;
      open.set(r.employeeId, [...(open.get(r.employeeId) ?? []), r.date].sort());
    }
    if (found.json.items.length < pageSize) return open;
  }
}

/**
 * Gives one past absent day of the month a check-in only, through an approved adjustment (a day
 * that has a record may be corrected with one time). The adjustment and the record stay.
 */
async function makeOpenDay(page: Page, from: string, today: string) {
  const absent = await call<{
    items: { employeeId: number; employeeCode: string; date: string }[];
  }>(
    page,
    'GET',
    `/api/attendance-records/query?status=Absent&dateFrom=${from}&dateTo=${today}&pageSize=200`,
  );
  const pending = await call<{ items: { employeeId: number; date: string }[] }>(
    page,
    'GET',
    `/api/attendance-adjustments/query?status=Pending&dateFrom=${from}&dateTo=${today}&pageSize=200`,
  );
  // Nobody decides a request of their own, and a day has one pending request at most.
  const day = absent.json.items.find(
    (r) =>
      r.date < today &&
      r.employeeCode !== OWN_CODE &&
      !pending.json.items.some((a) => a.employeeId === r.employeeId && a.date === r.date),
  );
  expect(day, 'a past absent day of the month to turn into an open day').toBeTruthy();
  const filed = await call<Versioned>(page, 'POST', '/api/attendance-adjustments', {
    employeeId: day!.employeeId,
    date: day!.date,
    requestedCheckIn: '09:00',
    requestedCheckOut: null,
    requestedStatus: null,
    reason: `${RUN_ID} check-in only (PAY-87)`,
  });
  expect(filed.status, filed.text).toBe(201);
  const approved = await call(
    page,
    'POST',
    `/api/attendance-adjustments/${filed.json.id}/approve`,
    { rowVersion: filed.json.rowVersion, remarks: `${RUN_ID} PAY-87` },
  );
  expect(approved.status, approved.text).toBe(200);
}

// PAY-87
test(
  'PAY-RS-20: processing names the days with a check-in but no check-out',
  flow(
    'PAY-RS-20',
    'Some people checked in on a past day of the current month and never checked out. HR ' +
      'processes the month: nobody is refused or left out for it, and the notes of processing ' +
      'name each of them by code with the dates (at most ten, then how many more), so HR can ' +
      'check the attendance before approving. Today is not named, because people are still at ' +
      'work. The period then returns to draft. The test uses the open days the database already ' +
      'has; when there are none, an approved adjustment gives one absent day a check-in only, ' +
      'and that record and its adjustment stay.',
  ),
  async ({ page }) => {
    test.setTimeout(300_000);
    const today = todayIso();
    const monthStart = `${today.slice(0, 7)}-01`;
    let current!: Run;
    let open!: Map<number, string[]>;

    await step('Preconditions: a Draft month that has past days without a check-out', async () => {
      await page.goto('/payroll/processing');
      await loaded(page);
      current = await runNamed(page, THIS_PERIOD);
      expect(current.status, `${THIS_PERIOD} must be a Draft`).toBe('Draft');
      expect(
        (await runs(page))
          .filter((r) => r.id !== current.id && ['Draft', 'Pending Approval'].includes(r.status))
          .map((r) => r.periodName),
        'no other open period',
      ).toEqual([]);
      const hasPastDay = () => [...open.values()].flat().some((date) => date < today);
      open = await openDaysOf(page, monthStart, today);
      if (!hasPastDay()) {
        await makeOpenDay(page, monthStart, today);
        open = await openDaysOf(page, monthStart, today);
      }
      expect(hasPastDay(), 'a day before today with a check-in but no check-out').toBe(true);
    });

    await step(`HR processes ${THIS_PERIOD}`, async () => {
      await openRun(page, current.id, THIS_PERIOD);
      state.processedCurrent = current.id;
      await processRun(page, THIS_PERIOD);
    });

    await step('PAY-87: the notes name exactly those people and days, and not today', async () => {
      const slips: { employeeId: number; employeeCode: string }[] = [];
      for (let pageIndex = 0; ; pageIndex++) {
        const found = await call<{ items: typeof slips }>(
          page,
          'GET',
          `/api/payslips/query?runId=${current.id}&pageIndex=${pageIndex}&pageSize=200`,
        );
        expect(found.status, found.text).toBe(200);
        slips.push(...found.json.items);
        if (found.json.items.length < 200) break;
      }
      const expected = slips.flatMap(({ employeeId, employeeCode }) => {
        const dates = (open.get(employeeId) ?? []).filter((date) => date < today);
        if (dates.length === 0) return [];
        const more =
          dates.length > MAX_NAMED_DATES
            ? ` and ${dates.length - MAX_NAMED_DATES} more day(s)`
            : '';
        return [
          `${employeeCode}: no check-out on ${dates.slice(0, MAX_NAMED_DATES).join(', ')}${more}. ` +
            'Paid as worked; check the attendance before approving.',
        ];
      });
      expect(expected.length, 'someone with an open day is paid').toBeGreaterThan(0);
      const notes = (await processingNotes(page)).filter((n) => n.includes('no check-out on'));
      expect(notes.sort()).toEqual(expected.sort());
    });

    await step(`HR returns ${THIS_PERIOD} to draft`, async () => {
      await returnToDraft(page, THIS_PERIOD);
      state.processedCurrent = 0;
      const after = await runNamed(page, THIS_PERIOD);
      expect(after.status).toBe('Draft');
      expect(after.warnings).toEqual([]);
    });
  },
);
