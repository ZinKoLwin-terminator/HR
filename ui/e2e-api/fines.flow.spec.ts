import { Browser, expect, Page, test } from '@playwright/test';
import {
  activeFilters,
  alertDialog,
  blockWebFonts,
  chooseFilter,
  chooseInDialog,
  closeTryIt,
  dialog,
  dialogFocused,
  findRow,
  flow,
  listLoaded,
  loaded,
  openDialog,
  openMenu,
  openSelect,
  openTryIt,
  requireWrites,
  RUN_ID,
  rowMenu,
  rows,
  step,
  summaryItem,
} from './helpers';
import { employeeIdOf } from './payroll-support';
import { approvePeriod, removeApprover, removePeriod, signInApprover } from './real-world-support';
import { SESSION_FILE } from './session';

/**
 * Fines on the real system (UI → API → local database), signed in as Su Myat Noe (EMP002, HR
 * Administrator). SAMPLE rules, not legal advice; all money is demonstration data.
 *
 * FIN-RS-01 creates a manual fine type of this run (code FN-..., with an approval number, so payroll
 * deducts it). FIN-RS-02 to 05 fine Hnin Ei Phyu (EMP006) with it and delete every fine again
 * (a decided fine is first taken back to pending); FIN-RS-06 deletes the type. FIN-RS-04 gives
 * APEX Technologies an attendance rule of its own in Preview mode (which never makes fines) and
 * removes it again: the seeded rule for every company and the seeded attendance type `LATE` are
 * only read. FIN-RS-05 creates April 2025, processes it, returns it to draft and deletes it; it never
 * approves or pays a period.
 *
 * A safety net (afterAll) returns this run's April 2025 to draft and deletes it, deletes the fines
 * of this run's type (taking decided ones back to pending first), the type and the company rule, if
 * a test stopped half-way.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 19.
 */

const SHORT = RUN_ID.slice(-6);
const TYPE = { code: `FN-${SHORT}`, name: `RS Uniform ${SHORT}`, approval: `LD-${RUN_ID}` };
const EMPLOYEE_CODE = 'EMP006';
const PERSON = 'Hnin Ei Phyu';
const ME_CODE = 'EMP002';
/** The company that gets an attendance rule of its own (FIN-RS-04), and a month of late days. */
const COMPANY = { id: 1, name: 'APEX Technologies' };
const LATE_MONTH = { value: '2026-11', from: '2026-11-01' };
/** The payroll period of FIN-RS-05 (PAY-RS-07 uses it too; both create and delete it). */
const APRIL = { year: 2025, month: 4, name: 'April 2025', day: '2025-04-15' };
/** The tiers FIN-RS-04 saves: the seeded ones, with the last one a fixed amount. */
/**
 * FIN-RS-07: three more types of this run, all deleted again: one that drops what is above the
 * monthly limit, one that carries it over, and one without an approval number (never deducted).
 */
const LIMIT_TYPES = {
  drop: { code: `FD-${SHORT}`, name: `RS Drop ${SHORT}`, carryOver: false, approval: true },
  carry: { code: `FC-${SHORT}`, name: `RS Carry ${SHORT}`, carryOver: true, approval: true },
  unapproved: {
    code: `FX-${SHORT}`,
    name: `RS No approval ${SHORT}`,
    carryOver: false,
    approval: false,
  },
};
/** The payroll period of FIN-RS-07 (no other spec uses it; created and deleted again). */
const JUNE = { year: 2025, month: 6, name: 'June 2025', to: '2025-06-30' };
/** FIN-RS-08: a type that carries over, and the two months a big fine is paid in. */
const LOSS_TYPE = { code: `FL-${SHORT}`, name: `RS Lost laptop ${SHORT}` };
const JULY = { year: 2025, month: 7, name: 'July 2025', day: '2025-07-10', end: '2025-07-31' };
const AUGUST = { year: 2025, month: 8, name: 'August 2025', end: '2025-08-31' };
/** The monthly limit FIN-RS-07 and FIN-RS-08 give the company: 10 % of basic, for staff (manual) fines. */
const CAP_PERCENT = 10;
const TIERS = [
  { from: 1, amount: 1000 },
  { from: 16, amount: 2000 },
  { from: 31, amount: 5000 },
  { from: 61, amount: 9000 },
];

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

interface Versioned {
  id: number;
  rowVersion: string;
}
interface FineTypeDto extends Versioned {
  code: string;
  name: string;
}
interface FineDto extends Versioned {
  employeeId: number;
  employeeCode: string;
  fineTypeId: number;
  date: string;
  amount: number;
  reason: string;
  state: string;
  remaining: number;
  charged: number;
  dropped: number;
}
interface FinePolicyDto extends Versioned {
  companyId: number | null;
  mode: string;
  effectiveFrom: string;
  capPercent: number | null;
  tiers: { fromMinutes: number; method: string; value: number }[];
}
interface Run extends Versioned {
  periodName: string;
  status: string;
}
interface PayLine {
  code: string;
  name: string;
  amount: number;
  basis: string;
}

/** Calls the API from inside the signed-in app: preconditions, refusals and the safety net. */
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

/** Today in the browser, as yyyy-MM-dd (the forms default to it). */
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The day after today, as yyyy-MM-dd. */
const tomorrowIso = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Reads "1,234" or "MMK 1,234.00" as a number. */
const amount = (text: string) => Number(text.replace(/[^\d.-]/g, ''));

/** This run's fine type, if it exists. */
async function findType(page: Page, code = TYPE.code): Promise<FineTypeDto | undefined> {
  const types = await api<FineTypeDto[]>(page, 'GET', '/api/fine-types');
  return types.json?.find((t) => t.code === code);
}

/**
 * Makes sure this run's fine type exists: FIN-RS-01 creates it on the screen; a later test run on
 * its own creates it through the API with the same values.
 */
async function ensureType(page: Page): Promise<FineTypeDto> {
  await page.goto('/fines/types');
  await loaded(page);
  const existing = await findType(page);
  if (existing) return existing;
  const created = await api<FineTypeDto>(page, 'POST', '/api/fine-types', {
    code: TYPE.code,
    name: TYPE.name,
    defaultAmount: 3000,
    carryOver: false,
    approvalReference: TYPE.approval,
    approvalDate: todayIso(),
    description: null,
    status: 'Active',
  });
  expect(created.status, created.text).toBe(201);
  return created.json;
}

/** This run's fines, of every month. */
async function finesOfType(page: Page, typeId: number): Promise<FineDto[]> {
  const result = await api<{ items: FineDto[] }>(
    page,
    'GET',
    `/api/fines/query?fineTypeId=${typeId}&pageSize=200`,
  );
  return result.json?.items ?? [];
}

/** Opens Staff fines on a month (yyyy-MM), showing only fines of this run's type. */
async function openStaffFines(page: Page, month: string, typeName = TYPE.name) {
  await page.goto('/fines/staff');
  await loaded(page);
  await page.getByLabel('Month', { exact: true }).fill(month);
  // The Fine type filter is a select in the Filter drawer.
  await chooseFilter(page, 'Fine type', typeName);
  await loaded(page);
}

/** The row of a fine in the Staff fines list, found by its reason (which carries the run id). */
const fineRow = (page: Page, reason: string) => rows(page).filter({ hasText: reason });

/** A state's count in the Staff fines summary (over the month, type and search shown). */
const stateCount = (page: Page, state: string) =>
  summaryItem(page, state, 'Staff fines summary').locator('.summary__value');

/** Opens the action menu of a fine and chooses an action. */
async function fineAction(page: Page, reason: string, action: string) {
  await fineRow(page, reason)
    .getByRole('button', { name: /^Actions for fine of/ })
    .click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}

/** Opens the Add fine form (Staff fines must be open). */
async function openAddFine(page: Page) {
  await page.getByRole('button', { name: 'Add fine', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await dialogFocused(page);
}

async function pickEmployee(page: Page, code: string) {
  await dialog(page).getByRole('combobox', { name: 'Employee' }).fill(code);
  await page.getByRole('option', { name: new RegExp(code) }).click();
}

/** HR fines Hnin Ei Phyu with this run's type; the amount starts at the type's default, 3,000. */
async function addFine(page: Page, reason: string, date?: string) {
  await step(`HR fines ${PERSON} with ${TYPE.name}: "${reason}"`, async () => {
    await openAddFine(page);
    await pickEmployee(page, EMPLOYEE_CODE);
    await chooseInDialog(page, 'Fine type', TYPE.name);
    await expect(dialog(page).getByLabel(/^Amount/)).toHaveValue('3000');
    if (date) await dialog(page).getByLabel('Date', { exact: true }).fill(date);
    await dialog(page).getByLabel('Reason').fill(reason);
    await dialog(page).getByRole('button', { name: 'Add fine' }).click();
    await expect(page.getByText('Fine added. Approve it to deduct it.')).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await expect(fineRow(page, reason)).toHaveCount(1, { timeout: 15_000 });
    await expect(fineRow(page, reason)).toContainText('Pending');
  });
}

/** Deletes a pending fine from its menu, after the confirmation (Cancel first, if asked). */
async function deleteFine(page: Page, reason: string, cancelFirst = false) {
  if (cancelFirst) {
    await fineAction(page, reason, 'Delete');
    await dialogFocused(page);
    await expect(alertDialog(page)).toContainText('Delete fine?');
    await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(alertDialog(page)).toHaveCount(0);
    await expect(fineRow(page, reason)).toHaveCount(1);
  }
  await fineAction(page, reason, 'Delete');
  await dialogFocused(page);
  await expect(alertDialog(page)).toContainText('will be permanently removed');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Fine deleted.')).toBeVisible();
  await expect(fineRow(page, reason)).toHaveCount(0, { timeout: 15_000 });
}

/** Takes a decided fine back to pending from its menu. */
async function backToPending(page: Page, reason: string) {
  await fineAction(page, reason, 'Back to pending');
  await expect(page.getByText('Fine is pending again.')).toBeVisible();
  await expect(fineRow(page, reason)).toContainText('Pending');
}

/** Enters a reason in the Reject / Waive prompt and confirms it. */
async function decideWithReason(page: Page, title: string, button: string, reason: string) {
  const prompt = dialog(page).filter({ hasText: title });
  await expect(prompt).toBeVisible();
  await dialogFocused(page);
  await prompt.getByLabel('Reason').fill(reason);
  await prompt.getByRole('button', { name: button, exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
}

/** Records every call that would change data, so a test can show that nothing was sent. */
function trackWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/') && r.method() !== 'GET') writes.push(`${r.method()} ${r.url()}`);
  });
  return writes;
}

/** Navigates inside the app through the sidebar (the unsaved-changes guard only sees that). */
async function openMenuLink(page: Page, group: string, link: string) {
  // The module ribbon, then the module's sidebar (or its Overview page).
  await openMenu(page, group, link);
}

/** The attendance policy screen, loaded from the API. */
async function openPolicy(page: Page) {
  await page.goto('/fines/attendance-policy');
  await expect(page.getByRole('heading', { name: 'Fine policy' })).toBeVisible();
  await loaded(page);
  await expect(page.getByRole('button', { name: 'Save rule' })).toBeVisible({ timeout: 15_000 });
}

async function chooseScope(page: Page, option: string) {
  // No rule is open when the page opens: the select is then named "Select company".
  await openSelect(page.getByRole('combobox', { name: /^(Applies to|Select company)$/ }));
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** The fine the saved tiers give a late day, before free days and the limit. */
function tierAmount(minutes: number): number {
  return [...TIERS].reverse().find((t) => minutes >= t.from)?.amount ?? 0;
}

/** Whether this run created April 2025 / the company rule: the safety net touches no other. */
let createdPeriod = false;
let createdRule = false;
/** FIN-RS-07's period, and the company whose own rule the safety net removes. */
let createdJune = false;
/** FIN-RS-08's periods (the later one last) and the approver's account. */
const createdMonths: string[] = [];
let approverId = 0;
let ruleCompanyId = COMPANY.id;

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  await cleanUp(browser, String(testInfo.project.use.baseURL));
});

async function cleanUp(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ storageState: SESSION_FILE, baseURL });
  const page = await context.newPage();
  try {
    await blockWebFonts(page);
    await page.goto('/fines/types');
    await loaded(page);
    // The period first: a fine it charged can be taken back to pending only after the draft.
    for (const period of [
      createdPeriod ? APRIL.name : '',
      createdJune ? JUNE.name : '',
      ...[...createdMonths].reverse(),
    ]) {
      if (!period) continue;
      const runs = await api<Run[]>(page, 'GET', '/api/payroll-runs');
      const run = runs.json?.find((r) => r.periodName === period);
      if (run && run.status !== 'Paid') {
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
    }
    if (approverId) await removeApprover(page, approverId);
    for (const { code } of [TYPE, ...Object.values(LIMIT_TYPES), LOSS_TYPE]) {
      const type = await findType(page, code);
      if (!type) continue;
      for (const fine of await finesOfType(page, type.id)) {
        let version = fine.rowVersion;
        if (fine.state !== 'Pending') {
          const reopened = await api<Versioned>(page, 'POST', `/api/fines/${fine.id}/reopen`, {
            rowVersion: version,
          });
          version = reopened.json?.rowVersion ?? version;
        }
        await api(page, 'DELETE', `/api/fines/${fine.id}`, { rowVersion: version });
      }
      const fresh = await findType(page, code);
      if (fresh)
        await api(page, 'DELETE', `/api/fine-types/${fresh.id}`, { rowVersion: fresh.rowVersion });
    }
    if (createdRule) {
      const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
      const own = policies.json?.find((p) => p.companyId === ruleCompanyId);
      if (own)
        await api(page, 'DELETE', `/api/fine-policies/${own.id}`, { rowVersion: own.rowVersion });
    }
  } finally {
    await context.close();
  }
}

// ---- Tests ---------------------------------------------------------------------------------

// FIN-01, FIN-02, FIN-03, FIN-04 (the menu only)
test(
  'FIN-RS-01: HR adds a fine type with its labour approval; a half approval and a duplicate code are refused',
  flow(
    'FIN-RS-01',
    'A fine is always of a type. The attendance type comes with the system and is never deleted; ' +
      'HR adds the other kinds (for example a missing uniform) with a short unique code, which ' +
      'payslips show as FINE-<code>. SAMPLE rules: payroll deducts a type only once it carries the ' +
      'labour department’s approval, so the approval number and its date are entered together or ' +
      'not at all (FIN-01). A new type starts with a default amount (FIN-02), and a code that is ' +
      'already used is refused (FIN-03). The type stays for the next tests of this run.',
  ),
  async ({ page }) => {
    await step(
      'Fine types lists the seeded Late fine, which has no approval and no Delete',
      async () => {
        await page.goto('/fines/types');
        await listLoaded(page);
        const late = await findRow(page, /Search fine types/, 'Late fine');
        await expect(late).toContainText('LATE');
        await expect(late).toContainText('Attendance');
        await late.getByRole('button', { name: 'Actions for Late fine' }).click();
        await expect(page.getByRole('menuitem').first()).toBeVisible();
        await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        expect(await findType(page), `${TYPE.code} must not exist yet`).toBeUndefined();
      },
    );

    await step('FIN-01: an approval number without its date is refused in the form', async () => {
      const writes = trackWrites(page);
      await page.getByRole('searchbox', { name: /Search fine types/ }).fill('');
      await openDialog(page, 'Add fine type');
      await dialog(page).getByLabel('Code').fill(TYPE.code);
      await dialog(page).getByLabel('Fine name').fill(TYPE.name);
      await dialog(page).getByLabel('Default amount').fill('3000');
      await dialog(page).getByLabel('Approval number').fill(TYPE.approval);
      await dialog(page).getByRole('button', { name: 'Create fine type' }).click();
      await expect(dialog(page).getByText('Enter the approval date as well.')).toBeVisible();
      await expect(dialog(page).getByText('Please correct the highlighted fields.')).toBeVisible();
      expect(writes, 'nothing is sent').toEqual([]);
    });

    await step(
      'FIN-02: with the date, the type is created and listed with its approval',
      async () => {
        await dialog(page).getByLabel('Approval date').fill(todayIso());
        await dialog(page).getByRole('button', { name: 'Create fine type' }).click();
        await expect(
          page.getByText(`Fine type "${TYPE.name}" created successfully.`),
        ).toBeVisible();
        await expect(dialog(page)).toHaveCount(0);
        const row = await findRow(page, /Search fine types/, TYPE.code);
        await expect(row).toContainText(TYPE.name);
        await expect(row).toContainText('Manual');
        await expect(row).toContainText('3,000');
        await expect(row).toContainText('Dropped');
        await expect(row).toContainText(TYPE.approval);
        await expect(row).toContainText('Active');
      },
    );

    await step('FIN-03: a second type with the same code is refused by the API', async () => {
      await page.getByRole('searchbox', { name: /Search fine types/ }).fill('');
      await openDialog(page, 'Add fine type');
      await dialog(page).getByLabel('Code').fill(TYPE.code);
      await dialog(page).getByLabel('Fine name').fill(`${TYPE.name} copy`);
      await dialog(page).getByRole('button', { name: 'Create fine type' }).click();
      await expect(
        dialog(page).getByText(`Fine code "${TYPE.code}" already exists.`),
      ).toBeVisible();
      await expect(dialog(page).getByText('Fine code must be unique.')).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      const types = await api<FineTypeDto[]>(page, 'GET', '/api/fine-types');
      expect(types.json.filter((t) => t.code === TYPE.code)).toHaveLength(1);
    });
  },
);

// FIN-14, FIN-15, FIN-17, FIN-18, FIN-19, FIN-20
test(
  'FIN-RS-02: HR fines an employee, approves, waives and deletes it; My Fines shows only one’s own',
  flow(
    'FIN-RS-02',
    'HR enters a fine for an employee: it starts at the type’s default amount and is Pending ' +
      '(FIN-14). One person may enter and approve a fine of someone else (FIN-15); payroll deducts ' +
      'only approved fines. Staff fines totals the month by employee (FIN-19). A fine can be waived ' +
      'with a reason, even after approval (FIN-17), and a decision can be taken back, so it is ' +
      'pending again. Only a pending fine is deleted, after a confirmation; Cancel keeps it ' +
      '(FIN-18). My Fines shows the signed-in person their own fines only: HR does not see the ' +
      'employee’s fine there (FIN-20).',
  ),
  async ({ page }) => {
    const reason = `${RUN_ID} no uniform`;
    const month = todayIso().slice(0, 7);
    await ensureType(page);

    await step('Staff fines shows this month, filtered to the run’s type', async () => {
      await openStaffFines(page, month);
      await expect(page.getByText('No fines match.')).toBeVisible();
    });

    await addFine(page, reason);

    await step(
      'FIN-15: HR approves the fine; it is Approved with 3,000 still to deduct',
      async () => {
        await fineAction(page, reason, 'Approve');
        await expect(page.getByText('1 fine(s) approved.')).toBeVisible();
        const row = fineRow(page, reason);
        await expect(row).toContainText('Approved');
        await expect(row).toContainText(EMPLOYEE_CODE);
        await expect(row).toContainText('3,000');
        // The state counts moved from the state buttons to the summary beside the title.
        await expect(stateCount(page, 'Approved')).toHaveText('1');
      },
    );

    await step(
      'FIN-19: By staff shows her one fine of 3,000, and her name filters the list',
      async () => {
        await page.getByRole('button', { name: 'By staff' }).click();
        const staff = page.getByRole('region', { name: 'Fines by staff' });
        const her = staff.locator('tbody tr', { hasText: EMPLOYEE_CODE });
        await expect(her).toHaveCount(1, { timeout: 15_000 });
        await expect(staff.locator('tbody tr')).toHaveCount(1);
        const cells = her.locator('td');
        await expect(cells.nth(2)).toHaveText('1');
        await expect(cells.nth(3)).toHaveText('0');
        await expect(cells.nth(4)).toHaveText('3,000');
        await expect(cells.nth(6)).toHaveText('3,000');
        await her.getByRole('button', { name: PERSON }).click();
        // Her name is an Employee filter, shown as a chip under the title.
        await expect(page.getByRole('button', { name: 'Remove Employee filter' })).toBeVisible();
        await expect(activeFilters(page)).toContainText(new RegExp(`Employee:\\s*${PERSON}`));
        await expect(fineRow(page, reason)).toHaveCount(1, { timeout: 15_000 });
      },
    );

    await step('FIN-20: My Fines of Su Myat Noe does not list Hnin Ei Phyu’s fine', async () => {
      await page.goto('/my/fines');
      await expect(page.getByRole('heading', { name: 'My fines' })).toBeVisible();
      await loaded(page);
      await expect(
        page
          .getByRole('region', { name: 'My fines', exact: true })
          .or(page.getByText('No fines', { exact: true })),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(reason)).toHaveCount(0);
      const mine = await api<{ items: { reason: string }[] }>(
        page,
        'GET',
        '/api/me/fines?pageSize=100',
      );
      expect(mine.status).toBe(200);
      expect(mine.json.items.map((f) => f.reason)).not.toContain(reason);
    });

    await step('FIN-17: HR waives the approved fine with a reason', async () => {
      await openStaffFines(page, month);
      await expect(fineRow(page, reason)).toHaveCount(1, { timeout: 15_000 });
      await fineAction(page, reason, 'Waive');
      await decideWithReason(page, 'Waive this fine?', 'Waive', `${RUN_ID} flooded road`);
      await expect(page.getByText('Fine waived.')).toBeVisible();
      const row = fineRow(page, reason);
      await expect(row).toContainText('Waived');
      await expect(row).toContainText(`${RUN_ID} flooded road (Su Myat Noe)`);
    });

    await step('HR takes the waiver back: the fine is pending again', async () => {
      await backToPending(page, reason);
    });

    await step(
      'FIN-18: HR deletes the pending fine after confirming (Cancel keeps it)',
      async () => {
        await deleteFine(page, reason, true);
        const type = await findType(page);
        expect((await finesOfType(page, type!.id)).map((f) => f.reason)).not.toContain(reason);
      },
    );
  },
);

// FIN-12, FIN-13, FIN-16, FIN-18
test(
  'FIN-RS-03: nobody fines themselves; bad values are refused; a rejected fine needs a reason and is not deleted',
  flow(
    'FIN-RS-03',
    'A fine needs an employee, a type, a date that is not in the future, an amount above 0 and a ' +
      'reason; the form and the API refuse anything else and save nothing (FIN-12). Nobody changes ' +
      'or decides their own fines, so HR cannot fine herself (FIN-13). Rejecting a fine needs a ' +
      'reason, shown with the decision; a decided fine is not changed or deleted until it is taken ' +
      'back to pending (FIN-16); then it is deleted after a confirmation (FIN-18).',
  ),
  async ({ page }) => {
    const reason = `${RUN_ID} wrong badge`;
    const month = todayIso().slice(0, 7);
    const type = await ensureType(page);
    await openStaffFines(page, month);

    await step('FIN-12: the empty form names every missing field and sends nothing', async () => {
      const writes = trackWrites(page);
      await openAddFine(page);
      await dialog(page).getByRole('button', { name: 'Add fine' }).click();
      await expect(dialog(page).getByText('Choose an employee from the list.')).toBeVisible();
      await expect(dialog(page).getByText('Choose a fine type.')).toBeVisible();
      await expect(dialog(page).getByText('Must be greater than 0.')).toBeVisible();
      await expect(
        dialog(page).getByText('Give a reason of at most 200 characters.'),
      ).toBeVisible();
      await pickEmployee(page, EMPLOYEE_CODE);
      await chooseInDialog(page, 'Fine type', TYPE.name);
      await dialog(page).getByLabel('Date', { exact: true }).fill(tomorrowIso());
      await dialog(page).getByLabel('Reason').fill(reason);
      await dialog(page).getByRole('button', { name: 'Add fine' }).click();
      await expect(dialog(page).getByText('The date cannot be in the future.')).toBeVisible();
      expect(writes, 'nothing is sent').toEqual([]);
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step(
      'FIN-13: HR fines herself (EMP002): the API refuses and nothing is saved',
      async () => {
        await openAddFine(page);
        await pickEmployee(page, ME_CODE);
        await chooseInDialog(page, 'Fine type', TYPE.name);
        await dialog(page).getByLabel('Reason').fill(`${RUN_ID} own fine`);
        const answer = page.waitForResponse(
          (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/fines',
        );
        await dialog(page).getByRole('button', { name: 'Add fine' }).click();
        expect((await answer).status()).toBe(409);
        await expect(dialog(page).getByRole('alert')).toHaveText(
          'You cannot change or decide your own fines.',
        );
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
        const fines = await finesOfType(page, type.id);
        expect(fines.filter((f) => f.employeeCode === ME_CODE)).toEqual([]);
      },
    );

    await addFine(page, reason);

    await step(
      'FIN-12: the API refuses an amount of 0 and a future date, and saves nothing',
      async () => {
        const fine = (await finesOfType(page, type.id)).find((f) => f.reason === reason)!;
        const refused = await api(page, 'POST', '/api/fines', {
          employeeId: fine.employeeId,
          fineTypeId: type.id,
          date: tomorrowIso(),
          amount: 0,
          reason: `${RUN_ID} bad values`,
        });
        expect(refused.status, refused.text).toBe(400);
        expect(refused.text).toContain('Must be greater than 0.');
        expect(refused.text).toContain('The date cannot be in the future.');
        const own = await api(page, 'POST', '/api/fines', {
          employeeId: 2,
          fineTypeId: type.id,
          date: todayIso(),
          amount: 1000,
          reason: `${RUN_ID} own fine`,
        });
        expect(own.status, own.text).toBe(409);
        const after = await finesOfType(page, type.id);
        expect(after.map((f) => f.reason)).toEqual([reason]);
      },
    );

    await step('FIN-16: Reject needs a reason; with one the fine is Rejected', async () => {
      await fineAction(page, reason, 'Reject');
      const prompt = dialog(page).filter({ hasText: 'Reject this fine?' });
      await dialogFocused(page);
      await prompt.getByRole('button', { name: 'Reject', exact: true }).click();
      await expect(prompt.getByText('Reason is required.')).toBeVisible();
      await decideWithReason(page, 'Reject this fine?', 'Reject', `${RUN_ID} wrong person`);
      await expect(page.getByText('Fine rejected.')).toBeVisible();
      const row = fineRow(page, reason);
      await expect(row).toContainText('Rejected');
      await expect(row).toContainText(`${RUN_ID} wrong person (Su Myat Noe)`);
    });

    await step(
      'FIN-16: a rejected fine offers no Edit or Delete, and the API refuses DELETE',
      async () => {
        await fineRow(page, reason)
          .getByRole('button', { name: /^Actions for fine of/ })
          .click();
        await expect(page.getByRole('menuitem', { name: 'Back to pending' })).toBeVisible();
        await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toHaveCount(0);
        await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        const fine = (await finesOfType(page, type.id)).find((f) => f.reason === reason)!;
        const refused = await api(page, 'DELETE', `/api/fines/${fine.id}`, {
          rowVersion: fine.rowVersion,
        });
        expect(refused.status, refused.text).toBe(409);
        expect(refused.text).toContain(
          'Only a pending fine can be deleted (this one is Rejected).',
        );
      },
    );

    await step('HR takes the rejection back and deletes the fine after confirming', async () => {
      await backToPending(page, reason);
      await deleteFine(page, reason);
      expect(await finesOfType(page, type.id)).toEqual([]);
    });
  },
);

// FIN-06, FIN-07, FIN-08, FIN-09, FIN-10, FIN-25
test(
  'FIN-RS-04: a company gets its own attendance rule in Preview; generating shows fines and makes none; the rule is removed',
  flow(
    'FIN-RS-04',
    'Late arrivals are fined by a rule: tiers by minutes late, free days and a monthly limit. ' +
      'One rule covers every company, and a company can have its own. Making fines (On) needs a ' +
      'monthly limit (FIN-06), and each tier starts later than the one above (FIN-07). Try it shows ' +
      'what a late day costs (FIN-08). Leaving the changed form asks first (FIN-25). In Preview the ' +
      'rule only shows: generating the month lists each late day with the tier’s fine and keeps ' +
      'nothing (FIN-10). Removing the company’s rule asks first; the company then follows the rule ' +
      'for every company again, which is never touched (FIN-09).',
  ),
  async ({ page }) => {
    let shared = '';
    let finesBefore = 0;

    await step(
      'The rule for every company is read; APEX Technologies has none of its own',
      async () => {
        await openPolicy(page);
        const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
        expect(
          policies.json.filter((p) => p.companyId === COMPANY.id),
          `${COMPANY.name} must not have a rule yet`,
        ).toEqual([]);
        shared = JSON.stringify(policies.json.find((p) => p.companyId === null));
        expect(shared).toBeTruthy();
        const fines = await api<{ total: number }>(
          page,
          'GET',
          `/api/fines/query?dateFrom=${LATE_MONTH.from}&dateTo=2026-11-30&pageSize=1`,
        );
        finesBefore = fines.json.total;
      },
    );

    await step(
      `HR chooses ${COMPANY.name}; its form starts from the shared rule, Off`,
      async () => {
        await chooseScope(page, COMPANY.name);
        await expect(page.getByText('Follows All companies until saved here')).toBeVisible();
        await expect(page.getByRole('combobox', { name: 'Mode' })).toContainText('Off');
        await expect(page.getByLabel('From minute')).toHaveCount(4);
      },
    );

    await step('FIN-08: Try it shows 5,000 for 45 minutes late', async () => {
      // The sample calculator is in the "Try it" drawer, for the open rule.
      const tryIt = await openTryIt(page);
      await tryIt.getByRole('spinbutton', { name: 'Minutes late' }).fill('45');
      await expect(tryIt.getByText(/5,000 \(31–60 min: 5,000\), before free days/)).toBeVisible();
      await closeTryIt(page);
    });

    await step('FIN-06: mode On without a monthly limit is refused in the form', async () => {
      const writes = trackWrites(page);
      await openSelect(page.getByRole('combobox', { name: 'Mode' }));
      await page.getByRole('option', { name: 'On', exact: true }).click();
      await page.getByLabel('Effective from').fill(LATE_MONTH.from);
      // The form starts from the shared rule, which may have a limit: clear it.
      await page.getByLabel('Staff fine limit a month (% of basic)').clear();
      await page.getByRole('button', { name: 'Save rule' }).click();
      await expect(page.getByText('Required before fines can be made.')).toBeVisible();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Please fix the highlighted fields.' }),
      ).toBeVisible();
      expect(writes, 'nothing is sent').toEqual([]);
    });

    await step(
      'FIN-25: another scope asks first, and leaving asks first; Cancel and Keep editing stay',
      async () => {
        // Since the list workspace redesign the scope is no longer locked while the form has
        // changes: opening another rule asks before it discards them.
        await chooseScope(page, 'All companies');
        await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
        await expect(alertDialog(page)).toContainText('Opening another rule discards them.');
        await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(
          COMPANY.name,
        );
        await expect(page.getByRole('combobox', { name: 'Mode' })).toContainText('On');
        await openMenuLink(page, 'Fines', 'Staff Fines');
        await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
        await alertDialog(page).getByRole('button', { name: 'Keep editing' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(page).toHaveURL(/\/fines\/attendance-policy$/);
      },
    );

    await step('FIN-07: a tier that starts before the one above is refused', async () => {
      await page.getByRole('button', { name: 'Add tier' }).click();
      await expect(page.getByLabel('From minute')).toHaveCount(5);
      await page.getByLabel('From minute').nth(4).fill('50');
      await openSelect(page.getByRole('combobox', { name: 'Mode' }));
      await page.getByRole('option', { name: 'Preview', exact: true }).click();
      await page.getByRole('button', { name: 'Save rule' }).click();
      await expect(page.getByText('Must be later than the tier above.')).toBeVisible();
      await page.getByRole('button', { name: 'Remove tier 5' }).click();
      await expect(page.getByLabel('From minute')).toHaveCount(4);
    });

    await step('FIN-09: HR saves a Preview rule whose last tier is a fixed 9,000', async () => {
      await openSelect(page.getByRole('combobox', { name: 'Fine', exact: true }).nth(3));
      await page.getByRole('option', { name: 'Fixed amount', exact: true }).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await page
        .getByLabel(/^Amount \(/)
        .nth(3)
        .fill('9000');
      const tryIt = await openTryIt(page);
      await tryIt.getByRole('spinbutton', { name: 'Minutes late' }).fill('70');
      await expect(tryIt.getByText(/9,000 \(61\+ min: 9,000\)/)).toBeVisible();
      await closeTryIt(page);
      await page.getByRole('button', { name: 'Save rule' }).click();
      createdRule = true;
      await expect(page.getByText('Fine policy saved.')).toBeVisible();
      await expect(page.getByText('This company has its own rule')).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Applies to' })).toContainText(
        `${COMPANY.name} (own rule)`,
      );
      const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
      const own = policies.json.find((p) => p.companyId === COMPANY.id)!;
      expect(own.mode).toBe('Preview');
      expect(own.effectiveFrom).toBe(LATE_MONTH.from);
      expect(own.capPercent).toBeNull();
      expect(own.tiers.map((t) => [t.fromMinutes, t.method, t.value])).toEqual(
        TIERS.map((t) => [t.from, 'Fixed', t.amount]),
      );
      expect(JSON.stringify(policies.json.find((p) => p.companyId === null))).toBe(shared);
    });

    await step(
      'FIN-10: generating November 2026 shows the company’s late days and keeps none',
      async () => {
        await page.goto('/fines/staff');
        await loaded(page);
        await page.getByLabel('Month', { exact: true }).fill(LATE_MONTH.value);
        await page.getByRole('button', { name: 'Generate attendance fines' }).click();
        await expect(dialog(page)).toContainText(`Generate attendance fines · ${LATE_MONTH.value}`);
        const table = dialog(page).getByRole('table', { name: 'Attendance fines to generate' });
        await expect(table).toBeVisible({ timeout: 30_000 });
        const lines = table.locator('tbody tr');
        const count = await lines.count();
        expect(count, 'late days of the company in November 2026').toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
          const cells = lines.nth(i).locator('td');
          const minutes = amount(await cells.nth(2).innerText());
          await expect(cells.nth(4)).toContainText('Preview only');
          const fine = (await cells.nth(3).innerText()).split('\n')[0];
          expect(amount(fine), `${minutes} min late`).toBe(tierAmount(minutes));
        }
        await expect(dialog(page).getByRole('button', { name: 'Save fines' })).toBeDisabled();
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
        const fines = await api<{ total: number }>(
          page,
          'GET',
          `/api/fines/query?dateFrom=${LATE_MONTH.from}&dateTo=2026-11-30&pageSize=1`,
        );
        expect(fines.json.total, 'no fine was made').toBe(finesBefore);
      },
    );

    await step(
      'FIN-09: HR removes the company’s rule after confirming (Cancel keeps it)',
      async () => {
        await openPolicy(page);
        await chooseScope(page, `${COMPANY.name} (own rule)`);
        await page.getByRole('button', { name: 'Remove own rule' }).click();
        await dialogFocused(page);
        await expect(alertDialog(page)).toContainText('Remove this company’s rule?');
        await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(page.getByText('This company has its own rule')).toBeVisible();
        await page.getByRole('button', { name: 'Remove own rule' }).click();
        await dialogFocused(page);
        await alertDialog(page).getByRole('button', { name: 'Remove' }).click();
        await expect(page.getByText('Rule removed.')).toBeVisible();
        await expect(page.getByText('Follows All companies until saved here')).toBeVisible();
        const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
        expect(policies.json.filter((p) => p.companyId === COMPANY.id)).toEqual([]);
        expect(JSON.stringify(policies.json.find((p) => p.companyId === null))).toBe(shared);
        createdRule = false;
      },
    );
  },
);

// FIN-21
test(
  'FIN-RS-05: payroll deducts an approved fine as FINE-<code>, locks it while processed and gives it back with the draft',
  flow(
    'FIN-RS-05',
    'Processing a payroll period deducts the approved fines that are due up to its end, one ' +
      'payslip line per type, coded FINE-<code>, within the monthly limit. While a period holds ' +
      'the fine, Staff fines shows it "In payroll" and it cannot be waived or taken back. Returning ' +
      'the period to draft gives the fine back: it is Approved again with the whole amount still to ' +
      'deduct. The test fines Hnin Ei Phyu 3,000 on 15 April 2025, creates April 2025, processes it, ' +
      'returns it to draft and deletes it; it never approves or pays the period.',
  ),
  async ({ page }) => {
    test.slow();
    const reason = `${RUN_ID} lost locker key`;
    const type = await ensureType(page);
    let runId = 0;

    await step(`${APRIL.name} is free: no period exists for it yet`, async () => {
      const runs = await api<Run[]>(page, 'GET', '/api/payroll-runs');
      expect(
        runs.json.map((r) => r.periodName),
        `${APRIL.name} must not exist yet (a leftover of an earlier run? delete it first)`,
      ).not.toContain(APRIL.name);
    });

    await step('HR fines Hnin Ei Phyu for 15 April 2025 and approves it', async () => {
      await openStaffFines(page, '2025-04');
      await addFine(page, reason, APRIL.day);
      await fineAction(page, reason, 'Approve');
      await expect(page.getByText('1 fine(s) approved.')).toBeVisible();
      await expect(fineRow(page, reason)).toContainText('Approved');
    });

    await step(`Payroll creates ${APRIL.name} and processes it`, async () => {
      const created = await api<Run>(page, 'POST', '/api/payroll-runs', {
        year: APRIL.year,
        month: APRIL.month,
      });
      expect(created.status, created.text).toBe(201);
      createdPeriod = true;
      runId = created.json.id;
      await page.goto(`/payroll/processing/${runId}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(`${APRIL.name} payroll`, {
        timeout: 15_000,
      });
      await page.getByRole('button', { name: 'Process payroll' }).first().click();
      await expect(dialog(page)).toContainText(`Process ${APRIL.name} payroll?`);
      await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
      await expect(
        page.getByText(`${APRIL.name} processed. Review the payslips, then approve.`),
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i);
    });

    await step(`FIN-21: her payslip deducts the fine as FINE-${TYPE.code}`, async () => {
      const payslips = await api<{ items: { id: number; deductions: PayLine[] }[] }>(
        page,
        'GET',
        `/api/payslips/query?runId=${runId}&search=${EMPLOYEE_CODE}&pageSize=5`,
      );
      expect(payslips.json.items, `one payslip of ${EMPLOYEE_CODE}`).toHaveLength(1);
      const payslip = payslips.json.items[0];
      const line = payslip.deductions.find((l) => l.code === `FINE-${TYPE.code}`);
      expect(line, `a FINE-${TYPE.code} line`).toEqual({
        code: `FINE-${TYPE.code}`,
        name: TYPE.name,
        amount: 3000,
        basis: '1 fine(s)',
      });
      await page.goto(`/payroll/payslips/${payslip.id}`);
      const sheet = page.getByRole('article', { name: `Payslip, ${PERSON}, ${APRIL.name}` });
      await expect(sheet).toBeVisible({ timeout: 15_000 });
      const deduction = sheet
        .getByRole('table', { name: 'Deductions' })
        .locator('tbody tr', { hasText: TYPE.name });
      await expect(deduction).toContainText('1 fine(s)');
      expect(amount(await deduction.locator('td.num').innerText())).toBe(3000);
    });

    await step(
      'FIN-21: the fine is In payroll, offers no action, and cannot be waived or reopened',
      async () => {
        await openStaffFines(page, '2025-04');
        const row = fineRow(page, reason);
        await expect(row).toContainText('In payroll', { timeout: 15_000 });
        await expect(row.getByRole('button', { name: /^Actions for fine of/ })).toHaveCount(0);
        await expect(stateCount(page, 'In payroll')).toHaveText('1');
        const fine = (await finesOfType(page, type.id)).find((f) => f.reason === reason)!;
        expect(fine.remaining).toBe(0);
        for (const command of ['waive', 'reopen']) {
          const refused = await api(page, 'POST', `/api/fines/${fine.id}/${command}`, {
            rowVersion: fine.rowVersion,
            reason: `${RUN_ID} try`,
          });
          expect(refused.status, `${command}: ${refused.text}`).toBe(409);
          expect(refused.text).toContain(
            'This fine is in a payroll period. Return the period to draft first.',
          );
        }
      },
    );

    await step(
      `Payroll returns ${APRIL.name} to draft: the fine is Approved again, 3,000 to deduct`,
      async () => {
        await page.goto(`/payroll/processing/${runId}`);
        await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i, {
          timeout: 15_000,
        });
        await page.getByRole('button', { name: 'Return to draft' }).click();
        await dialogFocused(page);
        await expect(alertDialog(page)).toContainText(
          `The payslips for ${APRIL.name} will be removed`,
        );
        await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
        await expect(page.getByText(`${APRIL.name} returned to draft.`)).toBeVisible();
        await openStaffFines(page, '2025-04');
        const row = fineRow(page, reason);
        await expect(row).toContainText('Approved', { timeout: 15_000 });
        await expect(row).toContainText('3,000');
        const fine = (await finesOfType(page, type.id)).find((f) => f.reason === reason)!;
        expect(fine.state).toBe('Approved');
        expect(fine.remaining).toBe(3000);
      },
    );

    await step(
      'Clean-up: the fine goes back to pending and is deleted; the period is deleted',
      async () => {
        await backToPending(page, reason);
        await deleteFine(page, reason);
        const run = (await api<Run>(page, 'GET', `/api/payroll-runs/${runId}`)).json;
        expect(run.status).toBe('Draft');
        const removed = await api(page, 'DELETE', `/api/payroll-runs/${runId}`, {
          rowVersion: run.rowVersion,
        });
        expect(removed.status, removed.text).toBe(204);
        createdPeriod = false;
      },
    );
  },
);

// FIN-05
test(
  'FIN-RS-06: a fine type in use is not deleted; once unused it is deleted after confirmation',
  flow(
    'FIN-RS-06',
    'A fine keeps its type, so a type that any fine uses cannot be deleted (FIN-05); HR can ' +
      'deactivate it instead. Once no fine uses it, HR deletes it after a confirmation; Cancel ' +
      'keeps it. This removes the type FIN-RS-01 created.',
  ),
  async ({ page }) => {
    const reason = `${RUN_ID} keep the type`;
    const month = todayIso().slice(0, 7);
    await ensureType(page);
    await openStaffFines(page, month);
    await addFine(page, reason);

    /** Asks for the delete of the type from its menu and confirms it. */
    const deleteType = async () => {
      const row = await findRow(page, /Search fine types/, TYPE.code);
      await rowMenu(row, 'Delete');
      await dialogFocused(page);
      await expect(alertDialog(page)).toContainText('Delete fine type?');
      await expect(alertDialog(page)).toContainText(`"${TYPE.name}" will be permanently removed`);
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    };

    await step('HR deletes the type a pending fine uses: refused, the type stays', async () => {
      await page.goto('/fines/types');
      await listLoaded(page);
      const answer = page.waitForResponse(
        (r) => r.request().method() === 'DELETE' && r.url().includes('/api/fine-types/'),
      );
      await deleteType();
      expect((await answer).status()).toBe(409);
      await expect(
        page.getByText(
          `"${TYPE.name}" cannot be deleted because it is used by 1 fine(s). Deactivate it instead.`,
        ),
      ).toBeVisible();
      expect(await findType(page), 'the type is still there').toBeDefined();
    });

    await step('HR deletes the fine', async () => {
      await openStaffFines(page, month);
      await deleteFine(page, reason);
    });

    await step('HR cancels the delete of the unused type: it stays', async () => {
      await page.goto('/fines/types');
      await listLoaded(page);
      const row = await findRow(page, /Search fine types/, TYPE.code);
      await rowMenu(row, 'Delete');
      await dialogFocused(page);
      await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(row).toBeVisible();
    });

    await step('FIN-05: HR deletes the unused type after confirming', async () => {
      await deleteType();
      await expect(page.getByText(`Fine type "${TYPE.name}" deleted.`)).toBeVisible();
      await expect(rows(page).filter({ hasText: TYPE.code })).toHaveCount(0, { timeout: 15_000 });
      expect(await findType(page)).toBeUndefined();
    });
  },
);

/** Rounds money to cents, as the API does. */
const round2 = (value: number) => Math.round(value * 100) / 100;

// FIN-22 (a manual type without approval: the rule is the same for every type), FIN-23 (staff
// fines only; the late-fine part needs attendance fines, which the real system cannot remove)
test(
  'FIN-RS-07: payroll keeps staff fines within the monthly limit, carries or drops the rest, and skips a type without approval',
  flow(
    'FIN-RS-07',
    'SAMPLE rules. Payroll deducts only fines whose type carries an approval number: an approved ' +
      'fine of a type without one is not deducted, and processing says so (FIN-22). Staff ' +
      '(manual) fines are deducted only up to the monthly limit of the company’s rule (a share ' +
      'of basic, and never more than the pay leaves); what is above it is carried over to later ' +
      'months for a type that carries over, and dropped for one that does not (FIN-23). The test ' +
      'gives Hnin Ei Phyu’s company a Preview rule with a 10 % limit, fines her in June 2025 with ' +
      'a carry-over type (far above the limit), a drop type and a type without approval, ' +
      'processes June 2025, returns it to draft (which gives every fine back) and deletes the ' +
      'period, the fines, the types and the rule. It never approves or pays the period.',
  ),
  async ({ page }) => {
    test.slow();
    const types: Record<keyof typeof LIMIT_TYPES, FineTypeDto> = {} as never;
    const fines: Record<keyof typeof LIMIT_TYPES, number> = {} as never;
    const big = 9_000_000;
    const amounts = { carry: big, drop: 1000, unapproved: 1000 };
    const days = { carry: '2025-06-10', unapproved: '2025-06-11', drop: '2025-06-12' };
    let employeeId = 0;
    let runId = 0;
    let limit = 0;

    await step('June 2025, the company rule and her earlier fines are free', async () => {
      await page.goto('/fines/types');
      await loaded(page);
      const runs = await api<Run[]>(page, 'GET', '/api/payroll-runs');
      expect(
        runs.json.map((r) => r.periodName),
        `${JUNE.name} must not exist yet (a leftover of an earlier run? delete it first)`,
      ).not.toContain(JUNE.name);
      const lookup = await api<{ items: { id: number; employeeCode: string }[] }>(
        page,
        'GET',
        `/api/employees/lookup?pageIndex=0&pageSize=20&search=${EMPLOYEE_CODE}`,
      );
      employeeId = lookup.json.items.find((e) => e.employeeCode === EMPLOYEE_CODE)!.id;
      const employee = await api<{ companyId: number }>(
        page,
        'GET',
        `/api/employees/${employeeId}`,
      );
      expect(employee.status, employee.text).toBe(200);
      ruleCompanyId = employee.json.companyId;
      const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
      expect(
        policies.json.filter((p) => p.companyId === ruleCompanyId),
        'her company must not have a rule of its own yet',
      ).toEqual([]);
      // Payroll takes every approved fine due up to the end of the period, in date order.
      const earlier = await api<{ items: FineDto[] }>(
        page,
        'GET',
        `/api/fines/query?employeeId=${employeeId}&dateTo=${JUNE.to}&pageSize=200`,
      );
      expect(
        earlier.json.items.filter((f) => f.state === 'Approved' && f.remaining > 0),
        `${EMPLOYEE_CODE} must have no approved fine still to deduct up to June 2025`,
      ).toEqual([]);
    });

    await step(
      `Her company gets a Preview rule with a ${CAP_PERCENT} % monthly limit; three fine types are added`,
      async () => {
        const rule = await api(page, 'POST', '/api/fine-policies', {
          companyId: ruleCompanyId,
          mode: 'Preview',
          effectiveFrom: '2025-06-01',
          freeOccurrences: 0,
          capPercent: CAP_PERCENT,
          tiers: [{ fromMinutes: 1, method: 'Fixed', value: 1000 }],
        });
        expect(rule.status, rule.text).toBe(201);
        createdRule = true;
        for (const [key, t] of Object.entries(LIMIT_TYPES) as [
          keyof typeof LIMIT_TYPES,
          (typeof LIMIT_TYPES)[keyof typeof LIMIT_TYPES],
        ][]) {
          const created = await api<FineTypeDto>(page, 'POST', '/api/fine-types', {
            code: t.code,
            name: t.name,
            defaultAmount: 1000,
            carryOver: t.carryOver,
            approvalReference: t.approval ? `LD-${RUN_ID}` : null,
            approvalDate: t.approval ? todayIso() : null,
            description: null,
            status: 'Active',
          });
          expect(created.status, created.text).toBe(201);
          types[key] = created.json;
        }
      },
    );

    await step('FIN-22: the type without approval reads "Missing: not deducted"', async () => {
      await page.goto('/fines/types');
      await listLoaded(page);
      const row = await findRow(page, /Search fine types/, LIMIT_TYPES.unapproved.code);
      await expect(row).toContainText('Missing: not deducted');
    });

    await step('HR fines her with the three types in June 2025 and approves them', async () => {
      for (const key of ['carry', 'unapproved', 'drop'] as const) {
        const created = await api<FineDto>(page, 'POST', '/api/fines', {
          employeeId,
          fineTypeId: types[key].id,
          date: days[key],
          amount: amounts[key],
          reason: `${RUN_ID} ${key}`,
        });
        expect(created.status, created.text).toBe(201);
        fines[key] = created.json.id;
      }
      const approved = await api<{ approved: number }>(page, 'POST', '/api/fines/approve', {
        ids: Object.values(fines),
      });
      expect(approved.status, approved.text).toBe(200);
      expect(approved.json.approved).toBe(3);
      await openStaffFines(page, '2025-06', LIMIT_TYPES.unapproved.name);
      const note = page
        .getByRole('note')
        .filter({ hasText: 'Not deducted yet, because the type has no approval number:' });
      await expect(note).toContainText(LIMIT_TYPES.unapproved.name);
      await expect(fineRow(page, `${RUN_ID} unapproved`)).toContainText('Approved', {
        timeout: 15_000,
      });
    });

    await step(`Payroll creates ${JUNE.name} and processes it`, async () => {
      const created = await api<Run>(page, 'POST', '/api/payroll-runs', {
        year: JUNE.year,
        month: JUNE.month,
      });
      expect(created.status, created.text).toBe(201);
      createdJune = true;
      runId = created.json.id;
      await page.goto(`/payroll/processing/${runId}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(`${JUNE.name} payroll`, {
        timeout: 15_000,
      });
      await page.getByRole('button', { name: 'Process payroll' }).first().click();
      await expect(dialog(page)).toContainText(`Process ${JUNE.name} payroll?`);
      await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
      await expect(
        page.getByText(`${JUNE.name} processed. Review the payslips, then approve.`),
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i);
    });

    await step(
      'FIN-22: processing notes that the fine of the type without approval was not deducted',
      async () => {
        const notes = page.locator('details.banner--warn');
        await notes.locator('summary').click();
        await expect(notes.getByRole('listitem')).toContainText([
          `1 approved fine(s) of type ${LIMIT_TYPES.unapproved.code} were not deducted: the type has no approval number.`,
        ]);
      },
    );

    await step(
      `FIN-22, FIN-23: her payslip deducts staff fines only up to ${CAP_PERCENT} % of basic`,
      async () => {
        const payslips = await api<{
          items: {
            id: number;
            basicSalary: number;
            grossSalary: number;
            totalDeductions: number;
            deductions: PayLine[];
          }[];
        }>(page, 'GET', `/api/payslips/query?runId=${runId}&search=${EMPLOYEE_CODE}&pageSize=5`);
        expect(payslips.json.items, `one payslip of ${EMPLOYEE_CODE}`).toHaveLength(1);
        const payslip = payslips.json.items[0];
        const fineLines = payslip.deductions.filter((l) => l.code.startsWith('FINE-'));
        const carry = fineLines.find((l) => l.code === `FINE-${LIMIT_TYPES.carry.code}`);
        expect(carry, `a FINE-${LIMIT_TYPES.carry.code} line`).toBeDefined();
        const others = payslip.totalDeductions - carry!.amount;
        limit = round2(
          Math.max(
            0,
            Math.min((payslip.basicSalary * CAP_PERCENT) / 100, payslip.grossSalary - others),
          ),
        );
        expect(limit, 'the limit is above 0 and below the carry-over fine').toBeGreaterThan(0);
        expect(limit).toBeLessThan(big);
        expect(carry).toEqual({
          code: `FINE-${LIMIT_TYPES.carry.code}`,
          name: LIMIT_TYPES.carry.name,
          amount: limit,
          basis: '1 fine(s)',
        });
        expect(
          fineLines.map((l) => l.code),
          'the drop type got nothing (limit used up) and the unapproved type is skipped',
        ).toEqual([`FINE-${LIMIT_TYPES.carry.code}`]);
        await page.goto(`/payroll/payslips/${payslip.id}`);
        const sheet = page.getByRole('article', { name: `Payslip, ${PERSON}, ${JUNE.name}` });
        await expect(sheet).toBeVisible({ timeout: 15_000 });
        const deductions = sheet.getByRole('table', { name: 'Deductions' });
        await expect(
          deductions.locator('tbody tr', { hasText: LIMIT_TYPES.carry.name }),
        ).toContainText('1 fine(s)');
        await expect(
          deductions.locator('tbody tr', { hasText: LIMIT_TYPES.drop.name }),
        ).toHaveCount(0);
        await expect(
          deductions.locator('tbody tr', { hasText: LIMIT_TYPES.unapproved.name }),
        ).toHaveCount(0);
      },
    );

    await step(
      'FIN-23: the carry-over fine keeps the rest to deduct; the drop fine is dropped',
      async () => {
        const byId = async (id: number) =>
          (await api<FineDto>(page, 'GET', `/api/fines/${id}`)).json;
        const carry = await byId(fines.carry);
        expect(carry).toMatchObject({
          state: 'In payroll',
          charged: limit,
          dropped: 0,
          remaining: round2(big - limit),
        });
        const drop = await byId(fines.drop);
        expect(drop).toMatchObject({ charged: 0, dropped: 1000, remaining: 0 });
        const unapproved = await byId(fines.unapproved);
        expect(unapproved).toMatchObject({
          state: 'Approved',
          charged: 0,
          dropped: 0,
          remaining: 1000,
        });
        await openStaffFines(page, '2025-06', LIMIT_TYPES.carry.name);
        await expect(fineRow(page, `${RUN_ID} carry`)).toContainText('In payroll', {
          timeout: 15_000,
        });
      },
    );

    await step(`${JUNE.name} returns to draft: every fine is whole again`, async () => {
      const run = (await api<Run>(page, 'GET', `/api/payroll-runs/${runId}`)).json;
      const back = await api<Run>(page, 'POST', `/api/payroll-runs/${runId}/return-to-draft`, {
        rowVersion: run.rowVersion,
        reason: `${RUN_ID} test`,
      });
      expect(back.status, back.text).toBe(200);
      for (const key of ['carry', 'drop', 'unapproved'] as const) {
        const fine = (await api<FineDto>(page, 'GET', `/api/fines/${fines[key]}`)).json;
        expect(fine, key).toMatchObject({
          state: 'Approved',
          charged: 0,
          dropped: 0,
          remaining: amounts[key],
        });
      }
    });

    await step('Clean-up: period, fines, types and the rule are deleted', async () => {
      const run = (await api<Run>(page, 'GET', `/api/payroll-runs/${runId}`)).json;
      expect(run.status).toBe('Draft');
      const removed = await api(page, 'DELETE', `/api/payroll-runs/${runId}`, {
        rowVersion: run.rowVersion,
      });
      expect(removed.status, removed.text).toBe(204);
      createdJune = false;
      for (const id of Object.values(fines)) {
        const fine = (await api<FineDto>(page, 'GET', `/api/fines/${id}`)).json;
        const reopened = await api<Versioned>(page, 'POST', `/api/fines/${id}/reopen`, {
          rowVersion: fine.rowVersion,
        });
        expect(reopened.status, reopened.text).toBe(200);
        const deleted = await api(page, 'DELETE', `/api/fines/${id}`, {
          rowVersion: reopened.json.rowVersion,
        });
        expect(deleted.status, deleted.text).toBe(204);
      }
      for (const t of Object.values(LIMIT_TYPES)) {
        const type = (await findType(page, t.code))!;
        const deleted = await api(page, 'DELETE', `/api/fine-types/${type.id}`, {
          rowVersion: type.rowVersion,
        });
        expect(deleted.status, deleted.text).toBe(204);
      }
      const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
      const own = policies.json.find((p) => p.companyId === ruleCompanyId)!;
      const shared = JSON.stringify(policies.json.find((p) => p.companyId === null));
      const deleted = await api(page, 'DELETE', `/api/fine-policies/${own.id}`, {
        rowVersion: own.rowVersion,
      });
      expect(deleted.status, deleted.text).toBe(204);
      createdRule = false;
      const after = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
      expect(after.json.filter((p) => p.companyId === ruleCompanyId)).toEqual([]);
      expect(JSON.stringify(after.json.find((p) => p.companyId === null))).toBe(shared);
    });
  },
);

// FIN-21 and FIN-23 (carry over) as one story over two payroll months
test(
  'FIN-RS-08: a fine above the monthly limit is paid over two months',
  flow(
    'FIN-RS-08',
    'SAMPLE rules. Hnin Ei Phyu loses a company laptop in July 2025 and is fined one and a half ' +
      'times the most that may be deducted in a month (10 % of basic in her company’s rule). The ' +
      'fine type carries over, so nothing is dropped and not everything is taken at once: the ' +
      'July payslip deducts exactly the limit, the fine shows the rest as still to deduct, and ' +
      'the August payslip deducts that rest. After that nothing remains. July must be approved ' +
      'by a second person before August can be processed. When August goes back to draft only ' +
      'the August part returns to the fine; when July goes back too, the fine is whole again. ' +
      'The test removes everything and never marks a month as paid.',
  ),
  async ({ page, browser }, testInfo) => {
    test.setTimeout(600_000);
    const reason = `${RUN_ID} lost laptop`;
    let employeeId = 0;
    let limit = 0;
    let fineAmount = 0;
    let rest = 0;
    let fineId = 0;
    let july = 0;
    let august = 0;

    const theFine = async () => (await api<FineDto>(page, 'GET', `/api/fines/${fineId}`)).json;
    /** Payroll creates the month and processes it on its review page. */
    const processMonth = async (p: { year: number; month: number; name: string }) => {
      const created = await api<Run>(page, 'POST', '/api/payroll-runs', {
        year: p.year,
        month: p.month,
      });
      expect(created.status, created.text).toBe(201);
      createdMonths.push(p.name);
      await page.goto(`/payroll/processing/${created.json.id}`);
      const heading = page.getByRole('heading', { level: 1 });
      await expect(heading).toContainText(`${p.name} payroll`, { timeout: 15_000 });
      await page.getByRole('button', { name: 'Process payroll' }).first().click();
      await expect(dialog(page)).toContainText(`Process ${p.name} payroll?`);
      await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
      await expect(
        page.getByText(`${p.name} processed. Review the payslips, then approve.`),
      ).toBeVisible({ timeout: 60_000 });
      await expect(heading).toContainText(/Pending approval/i);
      return created.json.id;
    };
    /** Opens her payslip of a run and returns what it deducts for the lost laptop. */
    const deducted = async (runId: number, period: string) => {
      const found = await api<{ items: { id: number }[] }>(
        page,
        'GET',
        `/api/payslips/query?runId=${runId}&search=${EMPLOYEE_CODE}&pageSize=5`,
      );
      expect(found.json.items, `one payslip of ${EMPLOYEE_CODE}`).toHaveLength(1);
      await page.goto(`/payroll/payslips/${found.json.items[0].id}`);
      const sheet = page.getByRole('article', { name: `Payslip, ${PERSON}, ${period}` });
      await expect(sheet).toBeVisible({ timeout: 15_000 });
      const line = sheet
        .getByRole('table', { name: 'Deductions' })
        .locator('tbody tr', { hasText: LOSS_TYPE.name });
      await expect(line).toHaveCount(1);
      return amount(await line.locator('td.num').innerText());
    };

    await step('July and August 2025 are free; the limit is 10 % of her basic', async () => {
      await page.goto('/fines/types');
      await loaded(page);
      const runs = await api<Run[]>(page, 'GET', '/api/payroll-runs');
      for (const p of [JULY, AUGUST]) {
        expect(
          runs.json.map((r) => r.periodName),
          `${p.name} must not exist yet (a leftover? delete it first)`,
        ).not.toContain(p.name);
      }
      employeeId = await employeeIdOf(page, EMPLOYEE_CODE);
      const employee = await api<{ companyId: number }>(
        page,
        'GET',
        `/api/employees/${employeeId}`,
      );
      expect(employee.status, employee.text).toBe(200);
      ruleCompanyId = employee.json.companyId;
      const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
      expect(
        policies.json.filter((p) => p.companyId === ruleCompanyId),
        'her company must not have a rule of its own yet',
      ).toEqual([]);
      const earlier = await api<{ items: FineDto[] }>(
        page,
        'GET',
        `/api/fines/query?employeeId=${employeeId}&dateTo=${AUGUST.end}&pageSize=200`,
      );
      expect(
        earlier.json.items.filter((f) => f.state === 'Approved' && f.remaining > 0),
        `${EMPLOYEE_CODE} must have no approved fine still to deduct up to August 2025`,
      ).toEqual([]);
      const salaries = await api<{ items: { basicSalary: number; effectiveFrom: string }[] }>(
        page,
        'GET',
        `/api/salary-assignments/query?employeeId=${employeeId}&pageSize=50`,
      );
      const basicOn = (day: string) =>
        salaries.json.items
          .filter((s) => s.effectiveFrom <= day)
          .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0].basicSalary;
      expect(basicOn(JULY.end), 'the same basic in both months').toBe(basicOn(AUGUST.end));
      limit = round2((basicOn(JULY.end) * CAP_PERCENT) / 100);
      fineAmount = round2(limit * 1.5);
      rest = round2(fineAmount - limit);
    });

    await step('Her company has the 10 % rule; the fine type carries over', async () => {
      const rule = await api(page, 'POST', '/api/fine-policies', {
        companyId: ruleCompanyId,
        mode: 'Preview',
        effectiveFrom: '2025-07-01',
        freeOccurrences: 0,
        capPercent: CAP_PERCENT,
        tiers: [{ fromMinutes: 1, method: 'Fixed', value: 1000 }],
      });
      expect(rule.status, rule.text).toBe(201);
      createdRule = true;
      const type = await api<FineTypeDto>(page, 'POST', '/api/fine-types', {
        ...LOSS_TYPE,
        defaultAmount: 1000,
        carryOver: true,
        approvalReference: `LD-${RUN_ID}`,
        approvalDate: todayIso(),
        description: null,
        status: 'Active',
      });
      expect(type.status, type.text).toBe(201);
    });

    await step(`HR fines ${PERSON} for the laptop and approves the fine`, async () => {
      await openStaffFines(page, '2025-07', LOSS_TYPE.name);
      await openAddFine(page);
      await pickEmployee(page, EMPLOYEE_CODE);
      await chooseInDialog(page, 'Fine type', LOSS_TYPE.name);
      await dialog(page)
        .getByLabel(/^Amount/)
        .fill(String(fineAmount));
      await dialog(page).getByLabel('Date', { exact: true }).fill(JULY.day);
      await dialog(page).getByLabel('Reason').fill(reason);
      await dialog(page).getByRole('button', { name: 'Add fine' }).click();
      await expect(page.getByText('Fine added. Approve it to deduct it.')).toBeVisible();
      await expect(fineRow(page, reason)).toContainText('Pending', { timeout: 15_000 });
      await fineAction(page, reason, 'Approve');
      await expect(fineRow(page, reason)).toContainText('Approved', { timeout: 15_000 });
      const type = (await findType(page, LOSS_TYPE.code))!;
      const [fine] = await finesOfType(page, type.id);
      fineId = fine.id;
      expect(fine).toMatchObject({ amount: fineAmount, state: 'Approved', remaining: fineAmount });
    });

    await step('July 2025 deducts exactly the monthly limit', async () => {
      july = await processMonth(JULY);
      expect(await deducted(july, JULY.name)).toBe(limit);
      expect(await theFine()).toMatchObject({ charged: limit, dropped: 0, remaining: rest });
    });

    await step('A second person approves July', async () => {
      const baseURL = String(testInfo.project.use.baseURL);
      const approver = await signInApprover(page, browser, baseURL, [EMPLOYEE_CODE]);
      approverId = approver.id;
      try {
        await approvePeriod(approver.page, july, JULY.name);
      } finally {
        await approver.context.close();
      }
    });

    await step('August 2025 deducts the rest; nothing remains', async () => {
      august = await processMonth(AUGUST);
      expect(await deducted(august, AUGUST.name)).toBe(rest);
      expect(await theFine()).toMatchObject({
        state: 'In payroll',
        charged: fineAmount,
        dropped: 0,
        remaining: 0,
      });
      await openStaffFines(page, '2025-07', LOSS_TYPE.name);
      await expect(fineRow(page, reason)).toContainText('In payroll', { timeout: 15_000 });
    });

    await step('August goes back to draft: only the August part returns to the fine', async () => {
      await removePeriod(page, august, `${RUN_ID} test`);
      createdMonths.pop();
      expect(await theFine()).toMatchObject({ charged: limit, remaining: rest });
    });

    await step('July goes back to draft too: the fine is whole again', async () => {
      await removePeriod(page, july, `${RUN_ID} test`);
      createdMonths.pop();
      expect(await theFine()).toMatchObject({
        state: 'Approved',
        charged: 0,
        remaining: fineAmount,
      });
    });

    await step('Clean-up: the fine, its type, the rule and the account', async () => {
      await openStaffFines(page, '2025-07', LOSS_TYPE.name);
      await backToPending(page, reason);
      await deleteFine(page, reason);
      const type = (await findType(page, LOSS_TYPE.code))!;
      const typeGone = await api(page, 'DELETE', `/api/fine-types/${type.id}`, {
        rowVersion: type.rowVersion,
      });
      expect(typeGone.status, typeGone.text).toBe(204);
      const policies = await api<FinePolicyDto[]>(page, 'GET', '/api/fine-policies');
      const own = policies.json.find((p) => p.companyId === ruleCompanyId)!;
      const ruleGone = await api(page, 'DELETE', `/api/fine-policies/${own.id}`, {
        rowVersion: own.rowVersion,
      });
      expect(ruleGone.status, ruleGone.text).toBe(204);
      createdRule = false;
      await removeApprover(page, approverId);
      approverId = 0;
    });
  },
);
