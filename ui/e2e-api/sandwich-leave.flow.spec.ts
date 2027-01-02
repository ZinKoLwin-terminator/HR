import { Browser, expect, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  chooseOption,
  commandSent,
  dialog,
  dialogFocused,
  findRow,
  flow,
  loaded,
  openDialog,
  requireWrites,
  RUN_ID,
  step,
  typedDate,
} from './helpers';
import { call, employeeIdOf, todayIso, Versioned } from './payroll-support';
import { SESSION_FILE } from './session';

/**
 * The sandwich rule on the real system (UI → API → local database), signed in as an HR Administrator
 * (docs/modules/sandwich-leave.md). The tests switch the rule of Hnin Ei Phyu's company on, and the
 * Sandwich rule of Casual leave, and use a Friday and the Monday after it next year that are free.
 *
 * What was there before is read first and put back at the end (afterAll), also when a test stops
 * half-way: this run's leave is cancelled, then the leave type and the company's rule are as they
 * were. Leave that was approved before the run is not touched by any of this. Only cancelled
 * applications stay (their reason carries the run id).
 */
const CODE = 'EMP006';
const PERSON = 'Hnin Ei Phyu';
const TYPE = /^Casual leave/i;
const YEAR = new Date().getFullYear() + 1;

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

interface Rule extends Versioned {
  companyId: number | null;
  holidayEnabled: boolean;
  weekendEnabled: boolean;
  exemptFromDays: number | null;
  effectiveFrom: string;
}
interface LeaveType extends Versioned {
  name: string;
  isPaid: boolean;
  sandwichRule: boolean;
}
interface Application extends Versioned {
  applicationNo: string;
  employeeId: number;
  status: string;
  startDate: string | null;
  endDate: string | null;
  reason: string | null;
  unpaidDays: { date: string; outcome: string; reason: string | null }[];
}

/** What the run found, to put back at the end. */
interface Before {
  employeeId: number;
  companyId: number;
  companyName: string;
  rule: Rule | null;
  type: LeaveType;
}
let before: Before | null = null;

async function get<T>(page: Page, path: string): Promise<T> {
  const answer = await call<T>(page, 'GET', path);
  expect(answer.status, `GET ${path}: ${answer.text}`).toBe(200);
  return answer.json;
}

const ownRule = async (page: Page, companyId: number) =>
  (await get<Rule[]>(page, '/api/sandwich-leave-rules')).find((r) => r.companyId === companyId) ??
  null;
const casualType = async (page: Page) =>
  (await get<LeaveType[]>(page, '/api/leave-types')).find((t) => TYPE.test(t.name))!;

const applicationsOf = async (page: Page, query: string) =>
  (await get<{ items: Application[] }>(page, `/api/leave-applications/query?pageSize=100&${query}`))
    .items;

/** One application of this run as the server stores it now. */
async function stored(page: Page, applicationNo: string): Promise<Application> {
  const found = await applicationsOf(page, `search=${applicationNo}`);
  expect(found.map((a) => a.applicationNo)).toEqual([applicationNo]);
  return found[0];
}
const outcomes = async (page: Page, applicationNo: string) =>
  (await stored(page, applicationNo)).unpaidDays.map((d) => `${d.date} ${d.outcome}`);

/** Casual leave days taken next year. */
async function taken(page: Page): Promise<number> {
  const balances = await get<{ leaveTypeId: number; taken: number }[]>(
    page,
    `/api/leave/balances?employeeId=${before!.employeeId}&year=${YEAR}`,
  );
  return balances.find((b) => b.leaveTypeId === before!.type.id)!.taken;
}

// ---- Setting the rule, and putting everything back -----------------------------------------------

/** Turns the rule and the leave type's switch on in their screens, unless they are on already. */
async function switchOn(page: Page) {
  await page.goto('/leave/sandwich');
  await expect(page.getByRole('heading', { name: 'Sandwich leave', level: 1 })).toBeVisible();
  await loaded(page);
  if (!before) {
    const employeeId = await employeeIdOf(page, CODE);
    const { companyId } = await get<{ companyId: number }>(page, `/api/employees/${employeeId}`);
    const company = await get<{ name: string }>(page, `/api/companies/${companyId}`);
    before = {
      employeeId,
      companyId,
      companyName: company.name,
      rule: await ownRule(page, companyId),
      type: await casualType(page),
    };
  }
  const { companyId, companyName } = before;

  await step(`HR turns the sandwich rule on for ${companyName}`, async () => {
    if (await ownRule(page, companyId)) {
      await page
        .getByRole('button', { name: `Open the rule for ${companyName}`, exact: true })
        .click();
    } else {
      await page.getByRole('button', { name: 'New rule' }).click();
      await chooseOption(page.getByRole('combobox', { name: 'Select company' }), companyName);
    }
    const weekends = page.getByRole('switch', { name: /^Weekends/ });
    await expect(weekends).toBeEnabled();
    for (const toggle of [page.getByRole('switch', { name: /^Holidays/ }), weekends]) {
      if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
      await expect(toggle).toHaveAttribute('aria-checked', 'true');
    }
    const long = page.getByLabel('Long leave stays paid from');
    if ((await long.inputValue()) !== '5') await long.fill('5');
    const from = page.getByLabel('From date');
    if ((await from.inputValue()) !== typedDate(todayIso())) {
      await from.fill(typedDate(todayIso()));
      await from.blur();
    }
    const save = page.getByRole('button', { name: 'Save rule' });
    if (await save.isEnabled()) {
      await save.click();
      await expect(page.getByText('Sandwich leave rule saved.')).toBeVisible();
    }
    expect(await ownRule(page, companyId)).toMatchObject({
      holidayEnabled: true,
      weekendEnabled: true,
      exemptFromDays: 5,
      effectiveFrom: todayIso(),
    });
  });

  await step('HR makes Casual leave follow the rule', async () => {
    if ((await casualType(page)).sandwichRule) return;
    await page.goto('/leave/types');
    await loaded(page);
    await page.locator('tr.type-row').filter({ hasText: before!.type.name }).click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Edit leave type' }).click();
    const toggle = dialog(page).getByRole('switch', { name: 'Sandwich rule' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await dialogFocused(page);
    await toggle.click();
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(
      page.getByText(`Leave type "${before!.type.name}" updated successfully.`),
    ).toBeVisible();
    expect((await casualType(page)).sandwichRule).toBe(true);
  });
}

/** Cancels what this run left open, then restores the leave type and the rule. */
async function putBack(page: Page) {
  for (const a of await applicationsOf(page, `search=${encodeURIComponent(RUN_ID)}`)) {
    if (!a.reason?.includes(RUN_ID)) continue;
    // A cancellation can change the leave next to it, so read the row version again.
    const now = await stored(page, a.applicationNo);
    const body = { rowVersion: now.rowVersion, remarks: `${RUN_ID} clean-up` };
    if (now.status === 'Draft') {
      const gone = await call(page, 'DELETE', `/api/leave-applications/${a.id}`, body);
      expect.soft(gone.status, `delete ${a.applicationNo}: ${gone.text}`).toBe(204);
    } else if (now.status === 'Submitted' || now.status === 'Approved') {
      const gone = await call(page, 'POST', `/api/leave-applications/${a.id}/cancel`, body);
      expect.soft(gone.status, `cancel ${a.applicationNo}: ${gone.text}`).toBe(200);
    }
  }

  const type = await casualType(page);
  if (type.sandwichRule !== before!.type.sandwichRule) {
    const saved = await call(page, 'PUT', `/api/leave-types/${type.id}`, {
      ...type,
      sandwichRule: before!.type.sandwichRule,
    });
    expect.soft(saved.status, `the leave type as it was: ${saved.text}`).toBe(200);
  }

  const rule = await ownRule(page, before!.companyId);
  if (!rule) return;
  const path = `/api/sandwich-leave-rules/${rule.id}`;
  const restored = before!.rule
    ? await call(page, 'PUT', path, { ...before!.rule, rowVersion: rule.rowVersion })
    : await call(page, 'DELETE', path, { rowVersion: rule.rowVersion });
  expect.soft(restored.status, `the rule as it was: ${restored.text}`).toBeLessThan(300);
}

test.afterAll(async ({ browser }: { browser: Browser }, testInfo) => {
  if (!before) return;
  const context = await browser.newContext({
    storageState: SESSION_FILE,
    baseURL: String(testInfo.project.use.baseURL),
  });
  try {
    const page = await context.newPage();
    await blockWebFonts(page);
    await page.goto('/leave/applications');
    await loaded(page);
    await putBack(page);
  } finally {
    await context.close();
  }
});

// ---- The screens ---------------------------------------------------------------------------------

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, days: number) =>
  iso(new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000));
/** "5 Mar", as the screens show a date. */
const short = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** A Friday and the Monday after it, next year, with no holiday and no other leave near them. */
async function freeWeekend(page: Page): Promise<{ friday: string; monday: string }> {
  const holidays = await get<{ date: string }[]>(page, '/api/holidays');
  const leave = (
    await applicationsOf(
      page,
      `employeeId=${before!.employeeId}&dateFrom=${YEAR}-01-01&dateTo=${YEAR}-12-31`,
    )
  ).filter((a) => a.startDate && ['Submitted', 'Approved', 'Draft'].includes(a.status));
  for (let day = `${YEAR}-02-01`; day < `${YEAR}-11-01`; day = addDays(day, 1)) {
    if (new Date(`${day}T00:00:00Z`).getUTCDay() !== 5) continue;
    const [from, to] = [addDays(day, -7), addDays(day, 10)];
    if (holidays.some((h) => h.date >= from && h.date <= to)) continue;
    if (leave.some((a) => a.startDate! <= to && a.endDate! >= from)) continue;
    return { friday: day, monday: addDays(day, 3) };
  }
  throw new Error(`No free weekend found for ${PERSON} in ${YEAR}.`);
}

/** HR submits casual leave; `warned` are the dates the form must name as possibly unpaid. */
async function request(
  page: Page,
  first: string,
  last: string,
  reason: string,
  warned: string[],
): Promise<string> {
  await page.goto('/leave/applications');
  await openDialog(page, 'Apply for leave');
  await chooseInDialog(page, 'Employee', `${PERSON} (${CODE})`);
  await dialog(page).getByRole('radio', { name: TYPE }).click();
  // The form asks the server which days become unpaid; wait for the answer about these dates.
  const answer = page.waitForResponse(
    (r) =>
      r.url().includes('/api/leave-applications/unpaid-days') &&
      r.url().includes(`startDate=${first}`) &&
      r.url().includes(`endDate=${last}`),
  );
  await dialog(page).getByLabel('First day').fill(typedDate(first));
  await dialog(page).getByLabel('Last day').fill(typedDate(last));
  expect((await answer).ok()).toBe(true);
  const notice = dialog(page).locator('app-unpaid-days-notice');
  await expect(notice.getByRole('listitem')).toHaveText(warned.map((d) => new RegExp(short(d))));
  await dialog(page).getByLabel('Reason').fill(`${RUN_ID} ${reason}`);
  await dialog(page).getByRole('button', { name: 'Submit request' }).click();
  const sent = page.getByText(/LV-\d{4}-\d+ submitted for approval\./);
  await expect(sent).toBeVisible({ timeout: 15_000 });
  return /LV-\d{4}-\d+/.exec(await sent.innerText())![0];
}

/** The approver approves the request, after seeing `days` days become unpaid. */
async function approve(page: Page, applicationNo: string, days: number) {
  // The queue opens on another request first: wait for the answer about this one.
  const { id } = await stored(page, applicationNo);
  const preview = page.waitForResponse((r) =>
    r.url().endsWith(`/api/leave-applications/${id}/unpaid-days`),
  );
  await page.goto('/leave/approvals');
  await page.getByRole('searchbox', { name: /Search by name/ }).fill(applicationNo);
  const card = page.locator('button.q', { hasText: PERSON });
  await expect(card).toHaveCount(1, { timeout: 15_000 });
  await card.click();
  const panel = page.locator('section.panel');
  await expect(panel).toContainText(applicationNo);
  await preview;
  const notice = panel.locator('app-unpaid-days-notice');
  if (days) await expect(notice).toContainText(`${days} days will become unpaid when you approve`);
  else {
    await loaded(page);
    await expect(notice).toHaveText('');
  }
  const sent = commandSent(page, 'approve');
  await panel.getByRole('button', { name: 'Approve', exact: true }).click();
  expect((await sent).ok(), `${applicationNo} is approved`).toBe(true);
}

/** Opens the application's details and returns its panel of unpaid days. */
async function details(page: Page, applicationNo: string) {
  await page.goto('/leave/applications');
  await loaded(page);
  await chooseOption(page.getByRole('combobox', { name: 'Leave dates' }), 'All dates');
  const row = await findRow(page, /Search by name/, applicationNo);
  await row.click();
  await expect(dialog(page)).toContainText(applicationNo);
  await dialogFocused(page);
  return dialog(page).locator('app-unpaid-days-panel');
}

async function cancel(page: Page, applicationNo: string) {
  await details(page, applicationNo);
  const sent = commandSent(page, 'cancel');
  await dialog(page).getByRole('button', { name: 'Cancel leave' }).click();
  await dialogFocused(page);
  await alertDialog(page).getByRole('button', { name: 'Cancel leave' }).click();
  expect((await sent).ok(), `${applicationNo} is cancelled`).toBe(true);
}

// ---- The flows -----------------------------------------------------------------------------------

test(
  'LV-RS-14: two requests around a weekend become unpaid, and paid again after a cancellation',
  flow(
    'LV-RS-14',
    'The company does not pay leave on both sides of a weekend. An employee asks for a Friday, and ' +
      'later for the Monday after it. Friday alone is paid leave; when the Monday is approved too, ' +
      'both days become unpaid and the leave balance is not used. The form and the approver see it ' +
      'before. When the Monday is cancelled, the Friday is paid leave again.',
  ),
  async ({ page }) => {
    test.setTimeout(240_000);
    await switchOn(page);
    const { friday, monday } = await freeWeekend(page);
    const start = await taken(page);

    const first = await step('The Friday is requested and approved: paid', async () => {
      const no = await request(page, friday, friday, 'sandwich Friday', []);
      await approve(page, no, 0);
      expect(await outcomes(page, no)).toEqual([]);
      expect(await taken(page)).toBe(start + 1);
      return no;
    });

    const second = await step('The Monday makes both days unpaid', async () => {
      const no = await request(page, monday, monday, 'sandwich Monday', [friday, monday]);
      await approve(page, no, 2);
      expect(await outcomes(page, no)).toEqual([`${monday} Unpaid`]);
      expect(await outcomes(page, first)).toEqual([`${friday} Unpaid`]);
      expect(await taken(page), 'unpaid days do not use the balance').toBe(start);
      await expect(await details(page, first)).toContainText('unpaid, deducted by payroll');
      return no;
    });

    await step('The Monday is cancelled: the Friday is paid again', async () => {
      await cancel(page, second);
      expect(await outcomes(page, first)).toEqual([]);
      expect(await taken(page)).toBe(start + 1);
      await expect(await details(page, first)).toContainText('None.');
    });

    await step('The Friday is cancelled: the balance is where it started', async () => {
      await cancel(page, first);
      expect(await taken(page)).toBe(start);
    });
  },
);

test(
  'LV-RS-15: an approver keeps a day paid, with a reason',
  flow(
    'LV-RS-15',
    'One request covers the Friday and the Monday, so both days are unpaid. There was a family ' +
      'emergency: the approver keeps the Monday paid. That needs a reason, which the system ' +
      'keeps with the name of the approver. The day then uses the leave balance. Working the days ' +
      'out again does not undo the decision.',
  ),
  async ({ page }) => {
    test.setTimeout(180_000);
    await switchOn(page);
    const { friday, monday } = await freeWeekend(page);
    const start = await taken(page);
    const no = await step('One request over the weekend is approved: 2 days unpaid', async () => {
      const no = await request(page, friday, monday, 'sandwich weekend', [friday, monday]);
      await approve(page, no, 2);
      expect(await outcomes(page, no)).toEqual([`${friday} Unpaid`, `${monday} Unpaid`]);
      return no;
    });

    await step('The server refuses to keep a day paid without a reason', async () => {
      const { id, rowVersion } = await stored(page, no);
      const refused = await call(page, 'POST', `/api/leave-applications/${id}/waive-unpaid-days`, {
        rowVersion,
        dates: [monday],
        reason: ' ',
      });
      expect(refused.status, refused.text).toBe(400);
    });

    await step('The approver keeps the Monday paid', async () => {
      const panel = await details(page, no);
      await panel
        .getByRole('button', { name: new RegExp(`^Keep .*\\b${short(monday)}\\b.* paid$`) })
        .click();
      const ask = page.getByRole('dialog', { name: 'Keep this day paid?' });
      await dialogFocused(page);
      await ask.getByRole('button', { name: 'Keep paid' }).click();
      await expect(ask.getByText('Reason is required.')).toBeVisible();
      await ask.getByLabel('Reason').fill(`${RUN_ID} family emergency`);
      await ask.getByRole('button', { name: 'Keep paid' }).click();
      await expect(page.getByText('The day stays paid.')).toBeVisible();
      await expect(panel).toContainText(/kept paid by .+: RS-\S+ family emergency/);
      expect(await outcomes(page, no)).toEqual([`${friday} Unpaid`, `${monday} Waived`]);
      expect(await taken(page), 'the paid day uses the balance').toBe(start + 1);

      await panel.getByRole('button', { name: 'Work out again' }).click();
      await expect(page.getByText('The unpaid days were worked out again.')).toBeVisible();
      expect(await outcomes(page, no)).toEqual([`${friday} Unpaid`, `${monday} Waived`]);
    });

    await step('The leave is cancelled: the balance is where it started', async () => {
      await cancel(page, no);
      expect(await taken(page)).toBe(start);
    });
  },
);
