import { Browser, expect, Page, test } from '@playwright/test';
import {
  blockWebFonts,
  chooseInDialog,
  chooseOption,
  commandSent,
  dialog,
  dialogFocused,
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
 * Until when leave may be submitted (the apply cutoff of a leave type) on the real system (UI → API → local database), signed in
 * as the HR Administrator Su Myat Noe. HR may submit late for someone else but not for themselves, so both sides of the rule show
 * with one account.
 *
 * The tests change "Employees can apply" of Annual leave. What it was is read first and put back at the end (afterAll), also
 * when a test stops half-way; this run's leave is cancelled or deleted. No request is approved, so attendance and payroll do not
 * change. The days are chosen relative to today, so the tests do not depend on the date or the time they run.
 */
const MY_CODE = 'EMP002';
const ME = 'Su Myat Noe (EMP002)';
const OTHER_CODE = 'EMP006';
const OTHER = 'Hnin Ei Phyu (EMP006)';
/** Annual leave is granted up front. Casual leave accrues by the month: in January there is not a whole day of it. */
const TYPE = /^Annual leave/i;

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

interface LeaveType extends Versioned {
  name: string;
  applyCutoffMinutes: number | null;
}
interface Application extends Versioned {
  applicationNo: string;
  employeeId: number;
  status: string;
  startDate: string | null;
  endDate: string | null;
  reason: string | null;
}

/** The leave type as the run found it, to put back at the end. */
let before: LeaveType | null = null;

async function get<T>(page: Page, path: string): Promise<T> {
  const answer = await call<T>(page, 'GET', path);
  expect(answer.status, `GET ${path}: ${answer.text}`).toBe(200);
  return answer.json;
}

const cutoffType = async (page: Page) =>
  (await get<LeaveType[]>(page, '/api/leave-types')).find((t) => TYPE.test(t.name))!;

const applicationsOf = async (page: Page, query: string) =>
  (await get<{ items: Application[] }>(page, `/api/leave-applications/query?pageSize=100&${query}`))
    .items;

/** The applications of this run with this reason, as the server stores them now. */
const mine = async (page: Page, reason = '') =>
  (await applicationsOf(page, `search=${encodeURIComponent(RUN_ID)}`)).filter((a) =>
    a.reason?.includes(`${RUN_ID} ${reason}`.trim()),
  );

// ---- Putting everything back ---------------------------------------------------------------------

async function withdraw(page: Page, a: Application) {
  const body = { rowVersion: a.rowVersion, remarks: `${RUN_ID} clean-up` };
  const draft = a.status === 'Draft';
  if (!draft && a.status !== 'Submitted') return;
  const gone = draft
    ? await call(page, 'DELETE', `/api/leave-applications/${a.id}`, body)
    : await call(page, 'POST', `/api/leave-applications/${a.id}/cancel`, body);
  expect.soft(gone.status, `${a.applicationNo}: ${gone.text}`).toBe(draft ? 204 : 200);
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
    await page.goto('/leave/types');
    await loaded(page);
    const type = await cutoffType(page);
    if (type.applyCutoffMinutes !== before.applyCutoffMinutes) {
      const saved = await call(page, 'PUT', `/api/leave-types/${type.id}`, {
        ...type,
        applyCutoffMinutes: before.applyCutoffMinutes,
      });
      expect.soft(saved.status, `the leave type as it was: ${saved.text}`).toBe(200);
    }
    for (const a of await mine(page)) await withdraw(page, a);
  } finally {
    await context.close();
  }
});

// ---- Days ----------------------------------------------------------------------------------------

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Days from today: from `first` to `last`, in that order (`range(-1, -60)` goes back). */
const range = (first: number, last: number) =>
  Array.from({ length: Math.abs(last - first) + 1 }, (_, i) =>
    addDays(todayIso(), first + Math.sign(last - first) * i),
  );

/** The first of `days` that is a working day on which every employee is free and has annual leave left. */
async function freeDay(page: Page, codes: string[], days: string[]): Promise<string | null> {
  const holidays = new Set(
    (await get<{ date: string }[]>(page, '/api/holidays')).map((h) => h.date),
  );
  const { id: typeId } = await cutoffType(page);
  const [from, to] = [days[0], days[days.length - 1]].sort();
  let free = days.filter(
    (d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) && !holidays.has(d),
  );
  for (const code of codes) {
    const id = await employeeIdOf(page, code);
    const leave = (
      await applicationsOf(page, `employeeId=${id}&dateFrom=${from}&dateTo=${to}`)
    ).filter((a) => a.startDate && ['Submitted', 'Approved'].includes(a.status));
    free = free.filter((d) => !leave.some((a) => a.startDate! <= d && a.endDate! >= d));
    for (const year of new Set(free.map((d) => d.slice(0, 4)))) {
      const balances = await get<{ leaveTypeId: number; available: number }[]>(
        page,
        `/api/leave/balances?employeeId=${id}&year=${year}`,
      );
      if ((balances.find((b) => b.leaveTypeId === typeId)?.available ?? 0) < 1) {
        free = free.filter((d) => !d.startsWith(year));
      }
    }
  }
  return free[0] ?? null;
}

// ---- The screens ---------------------------------------------------------------------------------

const hours = (page: Page) => dialog(page).getByRole('spinbutton', { name: /^Hours/ });

/** HR sets "Employees can apply" of Annual leave; `minutes` is what the server must store. */
async function setCutoff(page: Page, option: string, minutes: number | null, inHours?: string) {
  await page.goto('/leave/types');
  await loaded(page);
  before ??= await cutoffType(page);
  if ((await cutoffType(page)).applyCutoffMinutes === minutes) return;
  await page.locator('tr.type-row').filter({ hasText: before.name }).click();
  await dialogFocused(page);
  await dialog(page).getByRole('button', { name: 'Edit leave type' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Save changes' })).toBeVisible();
  await dialogFocused(page);
  await chooseOption(dialog(page).getByRole('combobox', { name: 'Employees can apply' }), option);
  if (inHours) await hours(page).fill(inHours);
  else await expect(hours(page)).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  // The first save after the API started takes seconds.
  await expect(page.getByText(`Leave type "${before.name}" updated successfully.`)).toBeVisible({
    timeout: 15_000,
  });
  expect((await cutoffType(page)).applyCutoffMinutes).toBe(minutes);
}

/** Fills the request form for one day and sends it; returns the status of the submit call. */
async function request(page: Page, employee: string, day: string, reason: string): Promise<number> {
  await page.goto('/leave/applications');
  await openDialog(page, 'Apply for leave');
  await chooseInDialog(page, 'Employee', employee);
  await dialog(page).getByRole('radio', { name: TYPE }).click();
  await dialog(page).getByLabel('First day').fill(typedDate(day));
  await dialog(page).getByLabel('Last day').fill(typedDate(day));
  await expect(dialog(page).locator('.summary strong')).toHaveText('1');
  await dialog(page).getByLabel('Reason').fill(`${RUN_ID} ${reason}`);
  const sent = commandSent(page, 'submit');
  await dialog(page).getByRole('button', { name: 'Submit request' }).click();
  return (await sent).status();
}

async function accepted(page: Page, employee: string, day: string, reason: string) {
  expect(await request(page, employee, day, reason)).toBe(200);
  await expect(page.getByText(/LV-\d{4}-\d+ submitted for approval\./)).toBeVisible();
  const [stored] = await mine(page, reason);
  expect(stored).toMatchObject({ status: 'Submitted', startDate: day });
  await withdraw(page, stored);
}

/** The server refuses the request, naming the deadline day; it stays a draft. */
async function refused(page: Page, day: string, reason: string, deadlineDay: string) {
  expect(await request(page, ME, day, reason)).toBe(400);
  await expect(dialog(page).locator('.banner')).toContainText(
    new RegExp(`must be requested before \\d{2}:\\d{2} on ${typedDate(deadlineDay)}\\.`),
  );
  const [stored] = await mine(page, reason);
  expect(stored).toMatchObject({ status: 'Draft', startDate: day });
  await withdraw(page, stored);
}

// ---- The flows -----------------------------------------------------------------------------------

test(
  'LV-RS-16: once the shift has started the day can no longer be requested, except through HR',
  flow(
    'LV-RS-16',
    'The company wants leave requested before the shift starts. HR sets Annual leave to "Until the ' +
      'shift starts". A day that has passed is refused, and the message names the time it had to be ' +
      'requested by. A coming day is accepted. When an employee could not apply in time, HR submits ' +
      'the same past day for them. HR has no such exception for their own leave.',
  ),
  async ({ page }) => {
    test.setTimeout(300_000);
    await step('HR lets employees apply for annual leave until the shift starts', async () => {
      await setCutoff(page, 'Until the shift starts', 0);
      await expect(dialog(page)).toHaveCount(0);
    });
    const past = await freeDay(page, [MY_CODE, OTHER_CODE], range(-1, -60));
    const coming = await freeDay(page, [MY_CODE], range(1, 60));
    expect(past, 'a free working day in the last 60 days, with annual leave left').toBeTruthy();
    expect(coming, 'a free working day in the next 60 days, with annual leave left').toBeTruthy();

    await step(`A past day (${past}) of their own is refused`, () =>
      refused(page, past!, 'own past day', past!),
    );
    await step(`A coming day (${coming}) is accepted`, () =>
      accepted(page, ME, coming!, 'own coming day'),
    );
    await step(`HR submits the past day for ${OTHER}`, () =>
      accepted(page, OTHER, past!, 'late through HR'),
    );
  },
);

test(
  'LV-RS-17: the deadline moves with the hours HR sets, and no limit accepts the day',
  flow(
    'LV-RS-17',
    'HR wants annual leave requested 7 days ahead and sets "Until some hours before the shift" to ' +
      '168 hours. A day later this week is refused: it had to be requested a week before. More than ' +
      '7 days is not allowed, in the form and on the server. Without a limit the same day is accepted.',
  ),
  async ({ page }) => {
    test.setTimeout(300_000);
    await step('HR asks for annual leave 168 hours before the shift', () =>
      setCutoff(page, 'Until some hours before the shift', -7 * 24 * 60, '168'),
    );

    await step('More than 7 days is refused, in the form and by the server', async () => {
      await page.goto('/leave/types');
      await loaded(page);
      await page.locator('tr.type-row').filter({ hasText: before!.name }).click();
      await dialogFocused(page);
      await expect(dialog(page)).toContainText('Apply by: 168 hours before shift start');
      await dialog(page).getByRole('button', { name: 'Edit leave type' }).click();
      await expect(hours(page)).toHaveValue('168');
      await dialogFocused(page);
      await hours(page).fill('169');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(hours(page)).toHaveAttribute('aria-invalid', 'true');
      const type = await cutoffType(page);
      const answer = await call(page, 'PUT', `/api/leave-types/${type.id}`, {
        ...type,
        applyCutoffMinutes: -10_081,
      });
      expect(answer.status, answer.text).toBe(400);
      expect((await cutoffType(page)).applyCutoffMinutes).toBe(-10_080);
    });

    // Up to 6 days ahead, the time a week before the shift has passed whatever the time is now.
    const soon = await freeDay(page, [MY_CODE], range(1, 6));
    test.skip(!soon, 'No free working day in the next 6 days (holidays, leave or no balance).');
    await step(`Leave on ${soon} is too late now`, () =>
      refused(page, soon!, 'inside 7 days', addDays(soon!, -7)),
    );

    await step('Without a limit the same day is accepted', async () => {
      await setCutoff(page, 'Any time (no limit)', null);
      await accepted(page, ME, soon!, 'no limit');
    });
  },
);
