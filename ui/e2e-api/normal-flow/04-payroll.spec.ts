/**
 * Flow 4 on the real system: monthly payroll and payslips (normal flow).
 *
 * A. Su Myat Noe (HR Administrator, the saved session) looks at the pay set-up (components,
 *    structures, overtime policies, proration, attendance bonus), adds a test allowance and gives
 *    EMP056 Sai Htoo Aung a salary of 800,000 from the 1st of the month. EMP006 Hnin Ei Phyu gets
 *    a raise from the 16th: payroll splits her month by days.
 * B. The month's changes: two days of unpaid leave (approved), an overtime entry (pending), a pay
 *    item, the generated attendance bonus and an Excel import that updates the pay item.
 * C. Su Myat Noe processes the Draft period (Draft -> Pending Approval) and checks the payslips;
 *    her own approval is refused (whoever processed may not approve). A Payroll Officer approves
 *    it (-> Approved): Mark as paid is offered but NEVER pressed, because Paid is final. Su Myat
 *    Noe finds her own payslip in My Payslips and prints it, then reopens the period (-> Draft).
 *
 * The month is the period that is Draft in the database (December 2026 in the seed); June to
 * November 2026 stay Paid. Only one flow may process it at a time: run this spec and
 * 09-fines.spec.ts one after the other.
 *
 * People: the Payroll Officer is a throwaway account (starter role "Payroll Officer") given to a
 * current employee without an account, so the name in the video is not May Thu Kyaw; it is deleted
 * at the end.
 *
 * Differences from the guide on the real system:
 *  - Overtime: a decided (approved or rejected) entry can never be deleted, so Sai Htoo Aung's
 *    entry stays Pending and is deleted at the end; his payslip shows that pending overtime is not
 *    paid. Overtime pay with the Default policy is checked on the payslip of a colleague whose
 *    overtime in the month is already approved in the database.
 *  - The attendance bonus rule for all companies is off in this database: the flow turns it on
 *    and turns it back off at the end.
 *  - Mark as paid is never pressed; the period is reopened instead (the guide's advice).
 *
 * What it leaves in the database: the cancelled unpaid leave application of EMP056 (submitted
 * leave cannot be deleted, only cancelled), the deleted throwaway account's history, the
 * activity log, notifications sent on approval, and the temporal history of every changed row.
 * Everything else is removed: the period is Draft again (re-processable), the pay items, the
 * generated attendance bonus items, the salaries of EMP056 and EMP006, the overtime entry and the test
 * allowance are deleted, and the attendance bonus rule is restored. Records carry "NF04" and the
 * run id; leftovers of an interrupted run of this spec are removed at its start.
 *
 * Guide: Flow 4
 */
import { Locator, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { dialogFocused, loaded, rows, typedMonth } from '../helpers';
import { call, todayIso, Versioned } from '../payroll-support';
import { readSplitNote } from '../real-world-support';
import { SESSION_FILE } from '../session';
import {
  chooseFilter,
  closeTryIt,
  dialog,
  endPeople,
  expect,
  openMenu,
  openTryIt,
  personWithRole,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

type ExcelJSModule = typeof import('exceljs');
async function excelLib(): Promise<ExcelJSModule> {
  const module = await import('exceljs');
  return ((module as { default?: ExcelJSModule }).default ?? module) as ExcelJSModule;
}

/**
 * The API writes its templates with the Open XML SDK (prefixed parts), which exceljs cannot read:
 * the sheets are read straight from the parts, as in payroll-items.flow.spec.ts.
 */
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

/** Marks every record of this spec: "NF04" finds leftovers of earlier runs, the run id this run. */
const MARK = 'NF04';
const TAG = `${MARK} ${RUN_ID}`;
const SHORT = RUN_ID.slice(-6);
const COMPONENT = { code: `TST-${SHORT}`, name: `Test allowance ${SHORT}` };
const SAI = { code: 'EMP056', name: 'Sai Htoo Aung' };
/** Gets a raise from the 16th of the month (grade G6, band 2,800,000 to 4,200,000). */
const HNIN = { code: 'EMP006', name: 'Hnin Ei Phyu', basic: 3_000_000 };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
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

interface Run extends Versioned {
  periodName: string;
  year: number;
  month: number;
  status: string;
  approvedBy: string | null;
}
interface PayItem extends Versioned {
  employeeCode: string;
  componentCode: string;
  amount: number;
  note: string | null;
  source: string;
}
interface BonusRule extends Versioned {
  companyId: number | null;
  isActive: boolean;
  [key: string]: unknown;
}

/** What the clean-up must undo; filled as the flow goes. */
const state = {
  /** The month's run id once this flow has processed it (returned to draft at the end). */
  processedRunId: 0,
  /** The shared attendance bonus rule as it was before the flow turned it on. */
  bonusBefore: null as BonusRule | null,
  /** Attendance bonus items of the month that existed before the flow generated any. */
  bonusItemsBefore: new Set<number>(),
};

// ------------------------------------------------------------------------------- date helpers

const two = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${two(m)}-${two(d)}`;
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const isWeekday = (day: string) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

// --------------------------------------------------------------------------------- API helpers

async function draftRun(page: Page): Promise<Run> {
  const runs = (await call<Run[]>(page, 'GET', '/api/payroll-runs')).json;
  const open = runs.filter((r) => r.status !== 'Paid');
  expect(open.length, 'exactly one period that is not Paid (December 2026 in the seed)').toBe(1);
  return open[0];
}

async function employeeOf(page: Page, code: string): Promise<{ id: number; fullName: string }> {
  const found = await call<{ items: { id: number; employeeCode: string; fullName: string }[] }>(
    page,
    'GET',
    `/api/employees/query?search=${encodeURIComponent(code)}&pageSize=10`,
  );
  const employee = found.json.items.find((e) => e.employeeCode === code);
  expect(employee, `employee ${code}`).toBeTruthy();
  return employee!;
}

async function itemsOf(page: Page, year: number, month: number): Promise<PayItem[]> {
  return (
    await call<{ items: PayItem[] }>(
      page,
      'GET',
      `/api/pay-items/query?year=${year}&month=${month}&pageSize=500`,
    )
  ).json.items;
}

async function deleteById(page: Page, path: string) {
  const current = await call<Versioned>(page, 'GET', path);
  if (current.status === 404) return;
  const gone = await call(page, 'DELETE', path, { rowVersion: current.json.rowVersion });
  expect(gone.status, `DELETE ${path}: ${gone.text}`).toBeLessThan(300);
}

/**
 * Returns the month's period to draft (if this flow, or an interrupted run of it, left it Pending
 * Approval or Approved) and removes the records of this spec: by the run's state after the flow,
 * by the "NF04" mark for leftovers of an earlier run. Never touches a Paid period.
 */
async function cleanUp(page: Page) {
  const runs = (await call<Run[]>(page, 'GET', '/api/payroll-runs')).json ?? [];
  const month = runs.find((r) => r.status !== 'Paid');
  if (month && month.status !== 'Draft') {
    const back = await call(page, 'POST', `/api/payroll-runs/${month.id}/return-to-draft`, {
      rowVersion: month.rowVersion,
      reason: `${TAG} clean-up`,
    });
    expect(back.status, `return ${month.periodName} to draft: ${back.text}`).toBe(200);
  }
  state.processedRunId = 0;
  const sai = await employeeOf(page, SAI.code);
  if (month) {
    for (const item of await itemsOf(page, month.year, month.month)) {
      const generated = item.source === 'AttendanceBonus' && !state.bonusItemsBefore.has(item.id);
      if (item.note?.includes(MARK) || generated) {
        await deleteById(page, `/api/pay-items/${item.id}`);
      }
    }
  }
  for (const who of [sai, await employeeOf(page, HNIN.code)]) {
    const salaries = await call<{ items: (Versioned & { remarks: string | null })[] }>(
      page,
      'GET',
      `/api/salary-assignments/query?employeeId=${who.id}&pageSize=50`,
    );
    for (const s of salaries.json.items.filter((a) => a.remarks?.includes(MARK))) {
      await deleteById(page, `/api/salary-assignments/${s.id}`);
    }
  }
  const leave = await call<{
    items: (Versioned & { reason: string; status: string; startDate: string })[];
  }>(page, 'GET', `/api/leave-applications/query?employeeId=${sai.id}&pageSize=100`);
  for (const l of leave.json.items.filter((a) => a.reason?.includes(MARK))) {
    if (l.status === 'Draft') await deleteById(page, `/api/leave-applications/${l.id}`);
    else if (l.status === 'Submitted' || (l.status === 'Approved' && l.startDate > todayIso())) {
      const cancelled = await call(page, 'POST', `/api/leave-applications/${l.id}/cancel`, {
        rowVersion: l.rowVersion,
        remarks: `${TAG} clean-up`,
      });
      expect(cancelled.status, `cancel leave ${l.id}: ${cancelled.text}`).toBe(200);
    }
  }
  const overtime = await call<{ items: (Versioned & { reason: string; status: string })[] }>(
    page,
    'GET',
    `/api/overtime-records/query?employeeId=${sai.id}&pageSize=200`,
  );
  for (const o of overtime.json.items.filter(
    (r) => r.reason.includes(MARK) && r.status === 'Pending',
  )) {
    await deleteById(page, `/api/overtime-records/${o.id}`);
  }
  const components = await call<(Versioned & { code: string; name: string })[]>(
    page,
    'GET',
    '/api/salary-components',
  );
  for (const c of components.json.filter(
    (x) => /^TST-[A-Z0-9]{6}$/.test(x.code) && /^Test allowance [A-Z0-9]{6}$/.test(x.name),
  )) {
    await deleteById(page, `/api/salary-components/${c.id}`);
  }
  if (state.bonusBefore) {
    const shared = (await call<BonusRule[]>(page, 'GET', '/api/bonus-policies')).json.find(
      (r) => r.id === state.bonusBefore!.id,
    );
    if (shared) {
      const { id, rowVersion, ...before } = state.bonusBefore;
      void rowVersion;
      const restored = await call(page, 'PUT', `/api/bonus-policies/${id}`, {
        ...before,
        rowVersion: shared.rowVersion,
      });
      expect(restored.status, `restore the attendance bonus rule: ${restored.text}`).toBe(200);
    }
    state.bonusBefore = null;
  }
}

// ------------------------------------------------------------------------------- screen helpers

/** Opens a Material select by its arrow end (the label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

/** Chooses an option of a select in the dialog; opens it again if it opened before its options. */
async function chooseInDialog(page: Page, name: string, option: string | RegExp) {
  const choice = page.getByRole('option', { name: option }).first();
  await expect(async () => {
    if (!(await page.getByRole('listbox').isVisible())) {
      await openSelect(dialog(page).getByRole('combobox', { name }));
    }
    await expect(choice).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await choice.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Types an employee code into an employee picker and takes the only option. */
async function pickEmployeeOption(page: Page, input: Locator, code: string) {
  await input.fill(code);
  const options = page.getByRole('option');
  await expect(options).toHaveText([new RegExp(`^\\s*${code} ·`)]);
  await options.first().click();
  await expect(input).toHaveValue(new RegExp(`^${code} ·`));
}

/**
 * Clicks a button that opens a dialog, again if the screen was not ready for the first click.
 * With `ready` (a part of the form that comes from the API, such as its choices), a form opened
 * before its data had loaded is cancelled and opened again.
 */
async function openDialogBy(page: Page, button: Locator, ready?: (form: Locator) => Locator) {
  await expect(async () => {
    if (ready && (await dialog(page).isVisible())) {
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    if (!(await dialog(page).isVisible())) await button.click();
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
    if (ready) await expect(ready(dialog(page))).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await dialogFocused(page);
}

/** Opens a payslip of the month from Payroll > Payslips (Table view); returns the sheet. */
async function openPayslipOf(page: Page, period: string, code: string, name: string) {
  await openMenu(page, 'Payroll', 'Payslips');
  await expect(page.getByRole('heading', { name: 'Payslips', level: 1 })).toBeVisible();
  await loaded(page);
  // The period buttons became the Payroll period select of the toolbar (it shows the chosen one).
  await expect(page.getByRole('combobox', { name: 'Payroll period' })).toContainText(
    period.slice(0, 3),
  );
  // The sheet is the default view; the person links are in the table.
  await page.getByRole('radio', { name: 'Table' }).click();
  await page.getByRole('searchbox', { name: /Employee name or code/ }).fill(code);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await page.locator('.person__name').filter({ hasText: name }).first().click();
  const sheet = page.getByRole('article', { name: new RegExp(`^Payslip, ${name}, `) });
  await expect(sheet).toContainText(code, { timeout: 15_000 });
  return sheet;
}

/**
 * Opens the month's period on Payroll Processing by its name in the periods table. (An approved
 * period's row offers only "Mark as paid", which this flow never presses.)
 */
async function openPeriod(page: Page, period: string) {
  await openMenu(page, 'Payroll', 'Payroll Processing');
  await loaded(page);
  await page
    .getByRole('table', { name: 'Payroll periods', exact: true })
    .locator('tbody tr')
    .filter({ hasText: period })
    .getByRole('link', { name: period, exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${period} payroll`, {
    timeout: 15_000,
  });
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
    await endPeople(page, testInfo);
    await cleanUp(page);
  } finally {
    await context.close();
  }
});

test('Flow 4: payroll, from the pay set-up to an approved period and My Payslips', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(20 * 60_000);
  // Printing opens the browser's print dialog: count the requests instead.
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number; print: () => void };
    w.__printCalls = 0;
    w.print = () => {
      w.__printCalls++;
    };
  });

  let run!: Run;
  let period = '';
  let unpaid = { from: '', to: '' };
  let overtimeDay = '';
  /** Days of the month with overtime of EMP056 that is approved in the database (by the seed). */
  let approvedDays: string[] = [];
  let leaveNo = '';
  let colleague = { code: '', name: '', day: '' };
  /** EMP006's basic salary before the raise, as the form shows it. */
  let oldBasic = 0;

  try {
    await test.step('Su Myat Noe opens the app (her saved session)', async () => {
      await page.goto('/dashboard');
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    });

    await test.step('Preconditions: the Draft period, free days of Sai Htoo Aung, no leftovers', async () => {
      await cleanUp(page);
      run = await draftRun(page);
      expect(run.status, `${run.periodName} is a Draft`).toBe('Draft');
      period = run.periodName;
      const today = todayIso();
      const first = isoOf(run.year, run.month, 1);
      const last = addDays(
        isoOf(run.month === 12 ? run.year + 1 : run.year, (run.month % 12) + 1, 1),
        -1,
      );
      expect(today >= first && today <= last, `today (${today}) is in ${period}`).toBe(true);

      const sai = await employeeOf(page, SAI.code);
      const holidays = (
        await call<{ date: string; companyId: number | null }[]>(
          page,
          'GET',
          `/api/holidays?year=${run.year}`,
        )
      ).json
        .filter((h) => h.companyId === null || h.companyId === 1)
        .map((h) => h.date);
      const working = (day: string) => isWeekday(day) && !holidays.includes(day);
      const leave = (
        await call<{ items: { startDate: string; endDate: string; status: string }[] }>(
          page,
          'GET',
          `/api/leave-applications/query?employeeId=${sai.id}&pageSize=100`,
        )
      ).json.items.filter((l) => ['Submitted', 'Approved', 'Draft'].includes(l.status));
      const onLeave = (day: string) => leave.some((l) => l.startDate <= day && l.endDate >= day);
      // Two working days in a row after today (approved leave that has not started can be cancelled).
      for (let day = addDays(today, 1); addDays(day, 1) <= last; day = addDays(day, 1)) {
        const next = addDays(day, 1);
        if (working(day) && working(next) && !onLeave(day) && !onLeave(next)) {
          unpaid = { from: day, to: next };
          break;
        }
      }
      // In the first days of a month there is no day yet whose overtime could be entered.
      test.skip(
        !Array.from({ length: Number(today.slice(8)) - 1 }, (_, i) => addDays(first, i)).some(
          working,
        ),
        `no working day of ${period} is over yet: run the flow later in the month`,
      );
      expect(unpaid.from, `two free working days of ${SAI.code} after today in ${period}`).not.toBe(
        '',
      );

      const overtime = (
        await call<{ items: { date: string; status: string }[] }>(
          page,
          'GET',
          `/api/overtime-records/query?employeeId=${sai.id}&pageSize=200`,
        )
      ).json.items;
      approvedDays = overtime
        .filter((o) => o.status === 'Approved' && o.date >= first && o.date <= last)
        .map((o) => o.date);
      for (let day = addDays(today, -1); day >= first; day = addDays(day, -1)) {
        if (working(day) && !overtime.some((o) => o.date === day) && !onLeave(day)) {
          overtimeDay = day;
          break;
        }
      }
      expect(
        overtimeDay,
        `a past working day of ${period} without overtime of ${SAI.code}`,
      ).not.toBe('');

      const sharedBonus = (await call<BonusRule[]>(page, 'GET', '/api/bonus-policies')).json.find(
        (r) => r.companyId === null,
      );
      expect(sharedBonus, 'the attendance bonus rule for all companies').toBeTruthy();
      state.bonusBefore = sharedBonus!;
      state.bonusItemsBefore = new Set(
        (await itemsOf(page, run.year, run.month))
          .filter((i) => i.source === 'AttendanceBonus')
          .map((i) => i.id),
      );
    });

    // ---------------------------------------------------------------- A. Set-up: the pay structure

    await test.step(`A1. Look at the salary components and structures, add ${COMPONENT.code}`, async () => {
      await openMenu(page, 'Payroll', 'Salary Structures');
      await expect(page.getByRole('article', { name: /Staff/ }).first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByRole('article', { name: /Management/ }).first()).toBeVisible();
      await expect(page.getByRole('article', { name: /Executive/ }).first()).toBeVisible();

      await openMenu(page, 'Payroll', 'Salary Components');
      await expect(page.getByRole('heading', { name: 'Salary components' })).toBeVisible();
      await expect(page.getByRole('row', { name: 'Housing allowance, open details' })).toBeVisible({
        timeout: 15_000,
      });

      await openDialogBy(page, page.getByRole('button', { name: 'Add component' }));
      await dialog(page).getByLabel('Code').fill(COMPONENT.code);
      await dialog(page).getByLabel('Component name').fill(COMPONENT.name);
      await dialog(page)
        .getByRole('radio', { name: /^Earning/ })
        .check();
      await dialog(page)
        .getByRole('radio', { name: /^Fixed/ })
        .check();
      await dialog(page).getByLabel('Monthly amount').fill('25000');
      await dialog(page).getByRole('button', { name: 'Create component' }).click();
      await expect(
        page.getByText(`Salary component "${COMPONENT.name}" created successfully.`),
      ).toBeVisible();
      await expect(
        page.getByRole('row', { name: `${COMPONENT.name}, open details` }),
      ).toBeVisible();
    });

    await test.step('A2. Try it on a salary: amounts follow the basic, pay items are not counted', async () => {
      const housing = page.getByRole('row', { name: 'Housing allowance, open details' });
      // The sample basic salary became a select in the Filter drawer.
      await chooseFilter(page, 'Sample basic salary', '1,000,000');
      await expect(housing).toContainText('100,000');
      await chooseFilter(page, 'Sample basic salary', '500,000');
      await expect(housing).toContainText('50,000');
      await expect(
        page.getByRole('row', { name: 'Pay difference (+), open details' }),
      ).toContainText('Pay items only');
    });

    await test.step(`A3. Give ${SAI.code} ${SAI.name} a salary: STAFF, 800,000, from the 1st`, async () => {
      await openMenu(page, 'Payroll', 'Employee Salaries');
      await expect(page.getByRole('heading', { name: 'Employee salaries' })).toBeVisible();
      // The people and structures the form offers are loaded with the list.
      await expect(page.locator('tr.salary-row').first()).toBeVisible({ timeout: 15_000 });
      await openDialogBy(
        page,
        page.getByRole('button', { name: 'Assign salary', exact: true }),
        (form) => form.getByRole('radio', { name: /Staff/ }),
      );
      await chooseInDialog(page, 'Employee', new RegExp(SAI.code));
      await dialog(page).getByRole('radio', { name: /Staff/ }).check();
      await dialog(page).getByLabel('Monthly basic salary').fill('800000');
      await dialog(page)
        .getByLabel('Effective from')
        .fill(isoOf(run.year, run.month, 1));
      await expect(dialog(page).getByText(/Must stay inside the G\d band/)).toBeVisible();
      await dialog(page).getByRole('textbox', { name: 'Remarks' }).fill(`Pay review (${TAG})`);
      await dialog(page).getByRole('button', { name: 'Save salary' }).click();
      await expect(page.getByText(`Salary of ${SAI.name} saved.`)).toBeVisible();
    });

    await test.step(`A3. Raise ${HNIN.code} ${HNIN.name} to 3,000,000 from the 16th, with Revise salary`, async () => {
      await page
        .getByRole('searchbox', { name: 'Search by name, employee ID or remarks' })
        .fill(HNIN.code);
      await expect(page.locator('tr.salary-row')).toHaveCount(1, { timeout: 15_000 });
      await page.locator('tr.salary-row').click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Revise salary' }).click();
      await expect(dialog(page).getByRole('heading', { name: 'Revise salary' })).toBeVisible();
      await dialog(page).getByLabel('Monthly basic salary').fill(String(HNIN.basic));
      await dialog(page)
        .getByLabel('Effective from')
        .fill(isoOf(run.year, run.month, 16));
      await dialog(page).getByRole('textbox', { name: 'Remarks' }).fill(`Raise (${TAG})`);
      // The old row is not changed: it ends the day before, and payroll pays each for its days.
      await expect(dialog(page).getByText(/Payroll splits that month by days/)).toBeVisible();
      // "Before" comes from a preview that follows the date: wait until it is the one for the 16th.
      const monthName = new Date(run.year, run.month - 1, 15).toLocaleString('en-US', {
        month: 'short',
      });
      await expect(
        dialog(page).getByText(`applies until 15 ${monthName} ${run.year}`),
      ).toBeVisible();
      const before = dialog(page).locator('.change__col').first().locator('strong');
      oldBasic = Number((await before.innerText()).replace(/\D/g, ''));
      expect(oldBasic).toBeGreaterThan(0);
      expect(oldBasic).not.toBe(HNIN.basic);
      await dialog(page).getByRole('button', { name: 'Save salary' }).click();
      await expect(
        page.getByText(new RegExp(`Salary of ${HNIN.name} (saved|scheduled)`)),
      ).toBeVisible();
    });

    await test.step('A4. Look at the overtime policies and try 1,700 per hour (then Cancel)', async () => {
      await openMenu(page, 'Payroll', 'Overtime Policies');
      const defaultPolicy = page.getByRole('row', { name: 'Default, open details' });
      await expect(defaultPolicy).toContainText('Everyone', { timeout: 15_000 });

      await openDialogBy(page, page.getByRole('button', { name: 'Add policy' }));
      await chooseInDialog(page, 'Company', 'APEX Technologies');
      await chooseInDialog(page, 'Paid as', 'Amount per hour');
      await dialog(page).getByLabel('Rate', { exact: true }).fill('1700');
      // What it pays for 2 h 30 min: 2.5 × 1,700.
      await expect(dialog(page).locator('.preview__total')).toContainText('4,250');
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    await test.step('A5. Try the salary proration: 330,000 for 4 days of 30 is 44,000', async () => {
      await openMenu(page, 'Payroll', 'Salary Proration');
      // The sample moved into the "Try it" drawer, for the open rule.
      const tryIt = await openTryIt(page);
      await tryIt.getByLabel(/Basic salary/).fill('330000');
      await tryIt.getByLabel('Days in the month').fill('30');
      await tryIt.getByLabel('Days employed').fill('4');
      await expect(tryIt.locator('.result')).toContainText('44,000');
      await closeTryIt(page);
    });

    await test.step('A6. Try the attendance bonus: 1 day counted pays 30,000', async () => {
      await openMenu(page, 'Payroll', 'Attendance Bonus');
      // The sample moved into the "Try it" drawer, for the open rule.
      const tryIt = await openTryIt(page);
      await tryIt.getByLabel('Days counted').fill('1');
      await expect(tryIt.locator('.result')).toContainText('30,000');
      await closeTryIt(page);
    });

    await test.step('A6. The rule for all companies is off here: Su Myat Noe turns it on', async () => {
      // The real database keeps it off between test runs; it is turned off again at the end.
      const toggle = page.getByRole('switch');
      if ((await toggle.getAttribute('aria-checked')) !== 'true') {
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('button', { name: 'Save rule' }).click();
        await expect(page.getByText('Attendance bonus rule saved.')).toBeVisible();
      }
      // The rules are a list of cards now, not a table.
      await expect(
        page
          .getByRole('region', { name: 'Rules' })
          .getByRole('listitem')
          .filter({ hasText: 'All companies' }),
      ).toContainText('Active');
    });

    // ----------------------------------------------------- B. The month's changes (pay items)

    await test.step(`B1. ${SAI.code} takes 2 days of unpaid leave this month, approved`, async () => {
      await openMenu(page, 'Leave Management', 'Leave Applications');
      await openDialogBy(page, page.getByRole('button', { name: 'Apply for leave' }));
      await chooseInDialog(page, 'Employee', `${SAI.name} (${SAI.code})`);
      await dialog(page)
        .getByRole('radio', { name: /Unpaid leave/i })
        .click();
      await dialog(page).getByLabel('First day').fill(unpaid.from);
      await dialog(page).getByLabel('Last day').fill(unpaid.to);
      await expect(dialog(page).locator('.summary strong')).toHaveText('2');
      await dialog(page).getByLabel('Reason').fill(`Family matter (${TAG})`);
      await dialog(page).getByRole('button', { name: 'Submit request' }).click();
      const submitted = page.getByText(/LV-\d{4}-\d{4} submitted for approval\./);
      await expect(submitted).toBeVisible({ timeout: 15_000 });
      leaveNo = /LV-\d{4}-\d{4}/.exec(await submitted.innerText())![0];

      await openMenu(page, 'Leave Management', 'Leave Approvals');
      await page.getByRole('searchbox', { name: /Search by name/ }).fill(leaveNo);
      // He has another request waiting (the seed's): open this one by its id.
      const sai = await employeeOf(page, SAI.code);
      const mine = (
        await call<{ items: { id: number; applicationNo: string }[] }>(
          page,
          'GET',
          `/api/leave-applications/query?employeeId=${sai.id}&pageSize=100`,
        )
      ).json.items.find((l) => l.applicationNo === leaveNo);
      expect(mine, leaveNo).toBeTruthy();
      await page.locator(`button.q[data-id="${mine!.id}"]`).click();
      const panel = page.locator('section.panel');
      await expect(panel).toContainText(leaveNo);
      await panel.getByPlaceholder('Shown to the employee').fill('OK');
      const sent = page.waitForResponse(
        (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/approve'),
        { timeout: 30_000 },
      );
      await panel.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(
        page.getByText(new RegExp(`leave for ${SAI.name} approved\\.`, 'i')),
      ).toBeVisible();
      // The decision is sent when the Undo toast closes.
      expect((await sent).ok(), 'the approval reaches the server').toBe(true);
    });

    await test.step(`B1. ${SAI.code} files overtime 18:00–20:00; it waits for approval`, async () => {
      await openMenu(page, 'Attendance', 'Overtime');
      await loaded(page);
      const option = page.getByRole('option', { name: new RegExp(`\\(${SAI.code}\\)`) });
      await expect(async () => {
        if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape');
        if (await dialog(page).isVisible()) {
          // Opened before the people were loaded: open it again.
          await dialog(page).getByRole('button', { name: 'Cancel' }).click();
          await expect(page.getByRole('dialog')).toHaveCount(0);
        }
        await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
        await dialogFocused(page);
        await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
        await expect(option).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await option.click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(overtimeDay);
      await dialog(page).getByLabel('Overtime start').fill('18:00');
      await dialog(page).getByLabel('Overtime end').fill('20:00');
      await expect(dialog(page)).toContainText('2.0 h of overtime');
      await dialog(page)
        .getByRole('textbox', { name: 'Reason', exact: true })
        .fill(`Month-end processing (${TAG})`);
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      await expect(page.getByText(new RegExp(`Overtime entry for ${SAI.name} added`))).toBeVisible({
        timeout: 15_000,
      });
      // A decided entry can never be deleted on the real system: this one stays pending, still
      // offering Approve and Reject.
      await page.getByRole('searchbox', { name: 'Search employee or reason' }).fill(TAG);
      const entry = page.getByRole('row', { name: `${SAI.name}, ${overtimeDay}, open details` });
      await expect(
        entry.getByRole('button', { name: `Approve overtime for ${SAI.name}` }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        entry.getByRole('button', { name: `Reject overtime for ${SAI.name}` }),
      ).toBeVisible();
    });

    await test.step(`B2. Add a pay item: ${SAI.code}, Pay difference (+), 50,000`, async () => {
      await openMenu(page, 'Payroll', 'Pay Items');
      await expect(page.getByRole('heading', { name: 'Pay items', level: 1 })).toBeVisible();
      // The month filter shows MM/yyyy.
      await expect(page.getByRole('textbox', { name: 'Month', exact: true })).toHaveValue(
        typedMonth(`${run.year}-${two(run.month)}`),
      );
      await loaded(page);
      // The components the form offers are loaded with the page (the Component select of the
      // Filter drawer lists them).
      await chooseFilter(page, 'Component', 'Pay difference (+)');
      await chooseFilter(page, 'Component', 'All');
      await openDialogBy(page, page.getByRole('button', { name: 'Add item' }));
      await pickEmployeeOption(
        page,
        dialog(page).getByRole('combobox', { name: 'Employee' }),
        SAI.code,
      );
      await chooseInDialog(page, 'Component', /^Pay difference \(\+\)/);
      await dialog(page)
        .getByLabel(/^Amount/)
        .fill('50000');
      await dialog(page).getByLabel('Note (internal)').fill(`Back pay (${TAG})`);
      await dialog(page).getByRole('button', { name: 'Add item' }).click();
      await expect(page.getByText('Pay item added.')).toBeVisible();
      await expect(
        page
          .getByRole('table', { name: 'Pay items' })
          .getByRole('row')
          .filter({ hasText: SAI.name })
          .filter({ hasText: 'Pay difference (+)' }),
      ).toContainText('+50,000');
    });

    await test.step('B3. Generate the attendance bonus: preview first, then save', async () => {
      await page.getByRole('button', { name: 'Generate attendance bonus' }).click();
      const preview = dialog(page).getByRole('table', { name: 'Attendance bonus to generate' });
      await expect(preview).toBeVisible({ timeout: 30_000 });
      // The preview saves nothing.
      expect(
        (await itemsOf(page, run.year, run.month)).filter(
          (i) => i.source === 'AttendanceBonus' && !state.bonusItemsBefore.has(i.id),
        ),
      ).toHaveLength(0);
      await dialog(page).getByRole('button', { name: 'Save bonus' }).click();
      await expect(page.getByText(/Attendance bonus saved: \d+ changes?\./)).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        page.getByRole('table', { name: 'Pay items' }).getByText('Generated').first(),
      ).toBeVisible({ timeout: 15_000 });
    });

    await test.step('B4. Excel: download the pay items template and import an update', async () => {
      await page.getByRole('link', { name: 'Import' }).click();
      await expect(page).toHaveURL(/\/data-exchange\/import\?module=pay-items/);
      await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download template' }).click();
      const template = await readSheets(await readFile(await (await downloadPromise).path()));
      expect(template.map((s) => s.name)).toEqual(expect.arrayContaining(['Component codes']));
      const headers = template.find((s) => s.rows[0]?.includes('Employee Code'))!.rows[0];
      expect(headers).toEqual(
        expect.arrayContaining(['Employee Code', 'Year', 'Month', 'Component Code']),
      );

      // The same key (EMP056, this month, DIFF-PLUS) with a new amount: an update, not a new item.
      const row: Record<string, string | number> = {
        'Employee Code': SAI.code,
        Year: run.year,
        Month: run.month,
        'Component Code': 'DIFF-PLUS',
        Amount: 55000,
        Note: `Corrected amount (${TAG})`,
      };
      const upload = new (await excelLib()).Workbook();
      const sheet = upload.addWorksheet('Pay items');
      sheet.addRow(headers);
      sheet.addRow(headers.map((h) => row[h] ?? null));
      await page.getByRole('button', { name: 'Continue to upload' }).click();
      await page
        .locator('input[type=file]')
        .first()
        .setInputFiles({
          name: `pay-items-${MONTH_NAMES[run.month - 1].toLowerCase()}.xlsx`,
          mimeType: XLSX,
          buffer: Buffer.from(await upload.xlsx.writeBuffer()),
        });
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(page.getByText('All columns match the template')).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('button', { name: 'Validate file' }).click();
      // The review shows the key columns; the amount stays hidden.
      await expect(page.getByRole('heading', { name: 'Review before importing' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText('55000')).toHaveCount(0);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByText('Confirm the import')).toBeVisible();
      await page.getByRole('button', { name: 'Import now' }).click();
      await expect(page.getByText(/^Import completed/).first()).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.counts div').filter({ hasText: 'Updated' })).toContainText('1');
      await expect(page.locator('.counts div').filter({ hasText: 'Inserted' })).toContainText('0');

      // Back on Pay Items, only EMP056's items: the imported amount replaced the old one.
      await openMenu(page, 'Payroll', 'Pay Items');
      await loaded(page);
      // The Employee filter is a select in the Filter drawer ("EMP056 · Sai Htoo Aung").
      await chooseFilter(page, 'Employee', new RegExp(`^${SAI.code} ·`));
      const diff = page
        .getByRole('table', { name: 'Pay items' })
        .getByRole('row')
        .filter({ hasText: 'Pay difference (+)' });
      await expect(diff).toHaveCount(1, { timeout: 15_000 });
      await expect(diff).toContainText('+55,000');
      const items = (await itemsOf(page, run.year, run.month)).filter(
        (i) => i.employeeCode === SAI.code && i.componentCode === 'DIFF-PLUS',
      );
      expect(items.map((i) => i.amount)).toEqual([55000]);
    });

    // --------------------------------------------------------- C. Process, review, approve

    await test.step('C1. Process this month’s Draft period: it becomes Pending Approval', async () => {
      await openMenu(page, 'Payroll', 'Payroll Processing');
      await page.getByRole('button', { name: 'Open and process' }).click();
      await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(
        page.getByText(/\d+ salary changes? in the month will be split by days/),
      ).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Process payroll' }).first().click();
      await expect(dialog(page)).toContainText(`Process ${period} payroll?`);
      await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
      state.processedRunId = run.id;
      await expect(
        page.getByText(`${period} processed. Review the payslips, then approve.`),
      ).toBeVisible({
        timeout: 60_000,
      });
      await expect(page.getByRole('heading', { level: 1 })).toContainText(`${period} payroll`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i);
      await expect(page.locator('tr.slip-row').first()).toBeVisible();
    });

    await test.step('C2. The month’s pay items are locked now', async () => {
      await openMenu(page, 'Payroll', 'Pay Items');
      await expect(page.getByRole('status').filter({ hasText: 'are locked' })).toContainText(
        `Pay items of ${period} are locked (Pending Approval)`,
        { timeout: 15_000 },
      );
      await expect(page.getByRole('button', { name: 'Add item' })).toHaveCount(0);
    });

    await test.step(`C3. Open ${SAI.code}’s payslip: the new basic, unpaid leave and the pay item`, async () => {
      const sheet = await openPayslipOf(page, period, SAI.code, SAI.name);
      await expect(sheet.getByRole('row', { name: /^Basic salary/ })).toContainText('800,000');
      await expect(sheet.getByRole('row', { name: /^Unpaid leave 2 day\(s\)/ })).toBeVisible();
      await expect(
        sheet.getByRole('row', { name: /^Pay difference \(\+\) Monthly item/ }),
      ).toContainText('55,000');
      await expect(sheet.getByRole('row', { name: /^Gross pay/ })).toBeVisible();
      await expect(sheet.getByRole('row', { name: /^Total deductions/ })).toBeVisible();
      await expect(sheet.getByRole('region', { name: 'Net pay' })).toBeVisible();
      // Only approved overtime is paid: the seed's, if any; never the entry of this flow (pending).
      await expect(sheet.getByRole('row', { name: /^Overtime pay/ })).toHaveCount(
        approvedDays.length ? 1 : 0,
      );
      const details = page.getByRole('region', { name: 'Overtime details' });
      for (const day of approvedDays) await expect(details.getByText(day)).toBeVisible();
      await expect(details.getByText(overtimeDay)).toHaveCount(0);
    });

    await test.step(`C3. Open ${HNIN.code}’s payslip: 15 days on the old basic, the rest on the new one`, async () => {
      const sheet = await openPayslipOf(page, period, HNIN.code, HNIN.name);
      const line = sheet.getByRole('row', { name: /^Basic salary/ });
      const split = readSplitNote(await line.locator('.basis').innerText());
      expect(split.parts.map((p) => p.basic)).toEqual([oldBasic, HNIN.basic]);
      expect(split.parts[0].days).toBe(15);
      expect(split.parts[0].days + split.parts[1].days, 'the whole month').toBe(split.parts[0].of);
      const paid = Number((await line.locator('td.num').innerText()).replace(/[^\d.]/g, ''));
      expect(paid).toBeCloseTo(split.pay, 2);
    });

    await test.step('C3. Approved overtime is paid by its policy: a colleague’s payslip', async () => {
      // Approved overtime cannot be undone on the real system, so the flow does not approve any:
      // a colleague whose overtime of the month is already approved in the database shows it.
      const approved = (
        await call<{ items: { employeeId: number; date: string; status: string }[] }>(
          page,
          'GET',
          `/api/overtime-records/query?status=Approved&dateFrom=${isoOf(run.year, run.month, 1)}&dateTo=${todayIso()}&pageSize=200`,
        )
      ).json.items.filter((o) => o.status === 'Approved' && o.employeeId !== 2);
      expect(approved.length, `approved overtime in ${period}`).toBeGreaterThan(0);
      const employee = await call<{ employeeCode: string; fullName: string }>(
        page,
        'GET',
        `/api/employees/${approved[0].employeeId}`,
      );
      colleague = {
        code: employee.json.employeeCode,
        name: employee.json.fullName,
        day: approved[0].date,
      };
      const sheet = await openPayslipOf(page, period, colleague.code, colleague.name);
      await expect(sheet.getByRole('row', { name: /^Overtime pay/ })).toBeVisible();
      const entry = page
        .getByRole('region', { name: 'Overtime details' })
        .getByRole('row')
        .filter({ hasText: colleague.day });
      await expect(entry).toContainText('Default');
    });

    await test.step('C4. Cash payslips: EMP038 and EMP053 are paid in cash', async () => {
      const boBoHan = await openPayslipOf(page, period, 'EMP038', 'Bo Bo Han');
      await expect(boBoHan).toContainText('Payment: Cash.');
      await expect(boBoHan.getByText('Bank account')).toHaveCount(0);
      const ingyinThwe = await openPayslipOf(page, period, 'EMP053', 'Ingyin Thwe');
      await expect(ingyinThwe).toContainText('Payment: Cash.');
      await expect(ingyinThwe.getByText('Bank account')).toHaveCount(0);
    });

    await test.step('C5. Payslips: the Sheet view with its Total row, Excel, then the Table view', async () => {
      await openMenu(page, 'Payroll', 'Payslips');
      await loaded(page);
      await page.getByRole('searchbox', { name: /Employee name or code/ }).fill('');
      await page.getByRole('radio', { name: 'Sheet' }).click();
      const grid = page.getByRole('region', { name: `Payslips, ${period}` });
      await expect(grid.getByRole('row', { name: /^Total \(\d+\)/ })).toBeVisible({
        timeout: 15_000,
      });
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export Excel' }).click();
      expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
      // The table shows who can see the payslip: nobody yet, the period is not approved.
      await page.getByRole('radio', { name: 'Table' }).click();
      await expect(page.getByText('Not released').first()).toBeVisible({ timeout: 15_000 });
    });

    await test.step('C5. Su Myat Noe tries to approve: refused, she processed it', async () => {
      await openPeriod(page, period);
      await page.getByRole('button', { name: 'Approve payroll' }).click();
      await expect(dialog(page)).toContainText(`Approve ${period} payroll?`);
      await dialog(page).getByRole('button', { name: 'Approve payroll' }).click();
      await expect(
        page
          .getByText(
            'You processed this payroll period, so you cannot approve it. Another approver must do it.',
          )
          .first(),
      ).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i);
    });

    let officerName = '';
    let officerPage!: Page;
    await test.step('C6. A Payroll Officer signs in and approves the period', async () => {
      const officer = await personWithRole(page, browser, testInfo, 'Payroll Officer', {
        except: ['EMP002', SAI.code, 'EMP038', 'EMP053', 'EMP006', colleague.code],
      });
      officerName = officer.name;
      officerPage = officer.page;
      const p = officer.page;
      await openMenu(p, 'Payroll', 'Payroll Processing');
      await loaded(p);
      await p
        .getByRole('table', { name: 'Payroll periods', exact: true })
        .locator('tbody tr')
        .filter({ hasText: 'Pending Approval' })
        .getByRole('button', { name: /^(View|Review|Open)/ })
        .first()
        .click();
      await expect(p.getByRole('heading', { level: 1 })).toContainText(`${period} payroll`, {
        timeout: 15_000,
      });
      await p.getByRole('button', { name: 'Approve payroll' }).click();
      await dialog(p).getByRole('button', { name: 'Approve payroll' }).click();
      await expect(p.getByText(/approved\./).first()).toBeVisible({ timeout: 15_000 });
      await expect(
        p.getByRole('status').filter({ hasText: `Approved by ${officerName} on` }),
      ).toBeVisible();
      const now = (await call<Run>(page, 'GET', `/api/payroll-runs/${run.id}`)).json;
      expect(now.status).toBe('Approved');
      expect(now.approvedBy).toBe(officerName);
    });

    await test.step('C7. Mark as paid is offered now; the test never presses it (Paid is final)', async () => {
      const p = officerPage;
      await expect(p.getByRole('heading', { level: 1 })).toContainText('Approved');
      await expect(p.getByRole('button', { name: 'Mark as paid' })).toBeVisible();
      await expect(p.getByRole('button', { name: 'Reopen' })).toBeVisible();
    });

    await test.step('C8. Payroll History shows the processed periods', async () => {
      await openMenu(page, 'Payroll', 'Payroll History');
      await expect(page.getByRole('heading', { name: 'Payroll history' })).toBeVisible();
      await expect(page.getByRole('button', { name: new RegExp(`^${period}`) })).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('button', { name: 'Table', exact: true }).click();
      await expect(page.getByRole('table', { name: /per period/ })).toContainText(period);
    });

    await test.step('C9. Su Myat Noe opens My Payslips and prints her payslip', async () => {
      await openMenu(page, '', 'My Payslips');
      await expect(page.getByRole('heading', { name: 'My payslips' })).toBeVisible();
      await loaded(page);
      await expect(rows(page).first()).toContainText(period, { timeout: 15_000 });
      await rows(page).first().click();
      await expect(page.getByRole('article', { name: /^Payslip, Su Myat Noe, / })).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('button', { name: /^Print payslip for / }).click();
      await expect
        .poll(() =>
          page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls),
        )
        .toBe(1);
    });

    await test.step('C10. Su Myat Noe reopens the period instead of paying it: Draft again', async () => {
      await openPeriod(page, period);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Approved');
      await page.getByRole('button', { name: 'Reopen' }).click();
      await dialogFocused(page);
      const prompt = page.getByRole('alertdialog');
      await expect(prompt).toContainText(`The payslips for ${period} will be removed`);
      await prompt.getByLabel('Reason (optional)').fill(`Practice run only (${TAG})`);
      await prompt.getByRole('button', { name: 'Reopen' }).click();
      await expect(page.getByText(`${period} returned to draft.`)).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Draft');
      state.processedRunId = 0;
      expect((await call<Run>(page, 'GET', `/api/payroll-runs/${run.id}`)).json.status).toBe(
        'Draft',
      );
    });

    await test.step('Clean-up: the month’s changes are removed and the bonus rule restored', async () => {
      await cleanUp(page);
      const sai = await employeeOf(page, SAI.code);
      const items = await itemsOf(page, run.year, run.month);
      expect(items.filter((i) => i.note?.includes(MARK))).toHaveLength(0);
      expect(
        items.filter((i) => i.source === 'AttendanceBonus' && !state.bonusItemsBefore.has(i.id)),
      ).toHaveLength(0);
      for (const who of [sai, await employeeOf(page, HNIN.code)]) {
        const salaries = await call<{ items: { remarks: string | null }[] }>(
          page,
          'GET',
          `/api/salary-assignments/query?employeeId=${who.id}&pageSize=50`,
        );
        expect(salaries.json.items.filter((s) => s.remarks?.includes(MARK))).toHaveLength(0);
      }
      const leave = await call<{ items: { reason: string; status: string }[] }>(
        page,
        'GET',
        `/api/leave-applications/query?employeeId=${sai.id}&pageSize=100`,
      );
      expect(leave.json.items.filter((l) => l.reason?.includes(TAG)).map((l) => l.status)).toEqual([
        'Cancelled',
      ]);
      const after = await draftRun(page);
      expect(after.status).toBe('Draft');
      expect(after.id).toBe(run.id);
    });
  } finally {
    await endPeople(page, testInfo);
  }
});
