import { Browser, expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  commandSent,
  dialog,
  dialogFocused,
  flow,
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
 * Attendance flows on the real system (UI → API → local database), signed in as Su Myat Noe
 * (EMP002, HR Administrator).
 *
 * Every test creates its own records (shift codes, a fictional new hire, a holiday, requests whose
 * reason carries the run id) and removes them where the business allows it. Some records cannot
 * be removed by design and stay behind:
 *  - decided adjustments and overtime entries (they are the audit trail),
 *  - the attendance record of EMP006 that an approved adjustment touched: the test puts its times
 *    back with a second approved adjustment, but the source stays "Manual" with the remark
 *    "Adjusted (ADJ-nnnn)",
 *  - Su Myat Noe's own check-in for the day the suite runs (a punch cannot be undone).
 * A safety net (afterAll) deletes this run's shifts, holiday, new hire and pending requests, and
 * cancels the shift move it scheduled for Hnin Ei Phyu, if a test stopped half-way.
 *
 * The screens: shifts, holidays, adjustments and overtime open a record's details on a click, and
 * its actions (Edit, Delete, Approve, Reject) sit in the details or, for a pending request, on the
 * row itself. An approval is sent to the API only when the Undo window of its message has passed.
 * Attendance Records shows periods counted back from today (at most the last 30 days or last
 * month), so the tests pick their days within the last 30 days.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 9. In API mode the server stamps punches
 * and decides "today" in Asia/Yangon, so `page.clock` has no effect here.
 */

const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const EMPLOYEE_CODE = 'EMP006';
const PERSON = 'Hnin Ei Phyu';
/** Six characters of the run id, for codes with a short maximum length (shift code: 10). */
const SHORT = RUN_ID.slice(-6);
const DAY_SHIFT = { code: `D-${SHORT}`, name: `RS Day Shift ${SHORT}` };
const NIGHT_SHIFT = { code: `N-${SHORT}`, name: `RS Night Shift ${SHORT}` };
const CREW_SHIFT = { code: `W-${SHORT}`, name: `RS Weekend Crew ${SHORT}` };
const MOVE_SHIFT = { code: `M-${SHORT}`, name: `RS Early Shift ${SHORT}` };
/** The signed-in HR Administrator, for the flows about her own requests. */
const ME = { option: 'Su Myat Noe (EMP002)', code: 'EMP002', name: 'Su Myat Noe' };
const HIRE = {
  code: `AT-${SHORT}`,
  first: 'Fictional',
  last: `Worker ${SHORT}`,
  get name() {
    return `${this.first} ${this.last}`;
  },
};
const HOLIDAY = `RS Test Holiday ${RUN_ID}`;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

// ---------------------------------------------------------------------------------------------
// Helpers for this module
// ---------------------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, days: number) => {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
};
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const startOfToday = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};
/** The first day the Attendance Records list can show ("Last 30 days"). */
const recordsFrom = () => isoDate(addDays(startOfToday(), -29));
/** A date as the records list shows it: "Thu, 5 Nov". */
const listDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  const month = d.toLocaleString('en-US', { month: 'short' });
  return `${day}, ${d.getDate()} ${month}`;
};

/** Monday of the current week (the Work Schedules page starts its weeks on Monday). */
function mondayOfThisWeek(): Date {
  const today = startOfToday();
  return addDays(today, -((today.getDay() + 6) % 7));
}

/** Weekdays (Tuesday to Thursday) of an earlier year in a shuffled order, as yyyy-MM-dd. */
function pastWeekdays(year: number, count = 15): string[] {
  const days: string[] = [];
  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    if ([2, 3, 4].includes(d.getDay())) days.push(isoDate(d));
  }
  for (let i = days.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [days[i], days[j]] = [days[j], days[i]];
  }
  return days.slice(0, count);
}

/**
 * Calls the API from inside the signed-in app (the session cookie and the anti-forgery token come
 * from the browser). Used only to look up test data, for the clean-up safety net and to show that
 * the server itself refuses what a screen does not offer (ATT-RS-09); every business action in the
 * tests goes through the screens.
 */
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

interface Paged<T> {
  items: T[];
  total: number;
}
interface RecordRow {
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  status: string;
}
interface RequestRow {
  id: number;
  date: string;
  status: string;
  reason: string;
  rowVersion: string;
}

/** The id of an employee (Hnin Ei Phyu unless another code is given), for the look-ups. */
async function employeeId(page: Page, code = EMPLOYEE_CODE): Promise<number> {
  const people = await api<Paged<{ id: number; employeeCode: string }>>(
    page,
    'GET',
    `/api/employees/query?search=${code}&pageSize=5`,
  );
  return people.json.items.find((e) => e.employeeCode === code)!.id;
}

/**
 * Days of an employee (Hnin Ei Phyu unless another code is given) with a check-in and check-out
 * and no pending adjustment, newest first.
 */
async function daysOf(page: Page, status: string, code = EMPLOYEE_CODE): Promise<RecordRow[]> {
  const id = await employeeId(page, code);
  const records = await api<Paged<RecordRow>>(
    page,
    'GET',
    `/api/attendance-records/query?employeeId=${id}&status=${status}&dateFrom=${recordsFrom()}` +
      `&pageSize=100&sort=date:desc`,
  );
  const pending = await api<Paged<RequestRow>>(
    page,
    'GET',
    `/api/attendance-adjustments/query?employeeId=${id}&status=Pending&pageSize=100`,
  );
  const busy = new Set(pending.json.items.map((r) => r.date));
  const today = isoDate(new Date());
  // A worked holiday is recalculated as Present, never Late, when an adjustment is applied: such a
  // day could not be put back the way it was, so it is never chosen.
  const holidays = await api<{ date: string }[]>(
    page,
    'GET',
    `/api/holidays?dateFrom=${recordsFrom()}&dateTo=${today}`,
  );
  const holiday = new Set((holidays.json ?? []).map((h) => h.date));
  return records.json.items.filter(
    (r) =>
      r.checkIn &&
      r.checkOut &&
      r.date < today &&
      r.date >= recordsFrom() &&
      !busy.has(r.date) &&
      !holiday.has(r.date),
  );
}

/**
 * Days of 2024 (a year no payroll period can cover any more) on the given weekdays (0 = Sunday)
 * on which the employee has no overtime entry yet, in a shuffled order. Days next to a holiday are
 * left out, so the shift-overlap rule sees ordinary days around the date.
 */
async function freeOvertimeDays(page: Page, code: string, weekdays: number[]): Promise<string[]> {
  const id = await employeeId(page, code);
  const taken = await api<Paged<{ date: string }>>(
    page,
    'GET',
    `/api/overtime-records/query?employeeId=${id}&dateFrom=2024-01-01&dateTo=2024-12-31` +
      '&pageSize=200',
  );
  const holidays = await api<{ date: string }[]>(
    page,
    'GET',
    '/api/holidays?dateFrom=2023-12-31&dateTo=2025-01-01',
  );
  const used = new Set((taken.json?.items ?? []).map((o) => o.date));
  const near = new Set(
    (holidays.json ?? []).flatMap((h) => {
      const d = new Date(`${h.date}T00:00:00`);
      return [-1, 0, 1].map((n) => isoDate(addDays(d, n)));
    }),
  );
  const days: string[] = [];
  for (let d = new Date(2024, 0, 2); d.getFullYear() === 2024; d = addDays(d, 1)) {
    const iso = isoDate(d);
    if (weekdays.includes(d.getDay()) && !used.has(iso) && !near.has(iso)) days.push(iso);
  }
  for (let i = days.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [days[i], days[j]] = [days[j], days[i]];
  }
  return days;
}

/** Records every approve or reject command the page sends (for the Undo flows). */
function decisionsSent(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/(approve|reject)$/.test(new URL(r.url()).pathname)) {
      sent.push(new URL(r.url()).pathname);
    }
  });
  return sent;
}

/**
 * Types into the list's search box and waits until the only row left is the one that shows the
 * text. (The shared `findRow` only waits for one row, so after an earlier search that also left
 * one row it can return the old row before the new search has answered.)
 */
async function searchRow(page: Page, searchLabel: string | RegExp, text: string): Promise<Locator> {
  await page.getByRole('searchbox', { name: searchLabel }).fill(text);
  await expect(rows(page).filter({ hasText: text })).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  return rows(page).filter({ hasText: text });
}

/** Picks a status tab (Pending, Approved, Rejected, All) of the adjustments or overtime list. */
async function statusTab(page: Page, tab: string) {
  const button = page.getByRole('group', { name: 'Status' }).getByRole('button', {
    name: new RegExp(`^${tab}`),
  });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Opens Attendance Records for the last 30 days, searched for one employee, and returns the row
 * of the given day (paging on when it is not on the first page).
 */
async function recordOf(page: Page, code: string, date: string): Promise<Locator> {
  await page.goto('/attendance/records');
  await listLoaded(page);
  await openSelect(page.getByRole('combobox', { name: 'Period' }));
  await page.getByRole('option', { name: 'Last 30 days', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search name or code' }).fill(code);
  await expect(rows(page).first()).toContainText(code, { timeout: 15_000 });
  await expect(rows(page).filter({ hasNotText: code })).toHaveCount(0, { timeout: 15_000 });
  const row = rows(page).filter({ hasText: listDate(date) });
  await expect(async () => {
    if ((await row.count()) === 0) await page.getByRole('button', { name: 'Next page' }).click();
    await expect(row).toHaveCount(1, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  return row;
}

/**
 * Opens an Add form and chooses Hnin Ei Phyu (or another employee). The form gets the list of
 * people when it opens; if it opened before the page had them from the API, it is closed and
 * opened again.
 */
async function openFormFor(page: Page, buttonName: string, employee = EMPLOYEE) {
  const option = page.getByRole('option', { name: employee, exact: true });
  await loaded(page);
  await expect(async () => {
    if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape');
    if (await dialog(page).isVisible()) {
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    }
    await page.getByRole('button', { name: buttonName, exact: true }).click();
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
    await dialogFocused(page);
    await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
    await expect(option).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await option.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Opens a row's details dialog. */
async function openDetails(page: Page, row: Locator) {
  await row.click();
  await expect(dialog(page)).toBeVisible();
  await dialogFocused(page);
}

/** The open details dialog offers (or does not offer) the given buttons; then it is closed. */
async function expectActions(page: Page, offered: string[], notOffered: string[]) {
  // The action bar at the bottom (the header has its own Close icon button).
  const actions = dialog(page).locator('mat-dialog-actions');
  for (const name of offered) {
    await expect(actions.getByRole('button', { name, exact: true })).toBeVisible();
  }
  for (const name of notOffered) {
    await expect(actions.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
}

/**
 * Deletes a record from its details dialog after the "permanently removed" confirmation and waits
 * for the message.
 */
async function deleteFromDetails(page: Page, row: Locator, toast: string | RegExp) {
  await openDetails(page, row);
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(alertDialog(page)).toContainText('permanently removed');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(toast).first()).toBeVisible({ timeout: 15_000 });
}

interface ShiftInput {
  code: string;
  name: string;
  start: string;
  end: string;
  /** Days to add to or remove from the default Monday–Friday. */
  toggleDays?: string[];
}

/** Fills the shift form in the open dialog. A shift that ends before it starts runs overnight. */
async function fillShift(page: Page, s: ShiftInput) {
  await dialog(page).getByLabel('Shift code').fill(s.code);
  await dialog(page).getByLabel('Shift name').fill(s.name);
  await dialog(page).getByLabel('Start time').fill(s.start);
  await dialog(page).getByLabel('End time').fill(s.end);
  await toggleDays(page, s.toggleDays ?? []);
}

/** Switches working days on or off with the day buttons of the shift form. */
async function toggleDays(page: Page, days: string[]) {
  const group = dialog(page).getByRole('group', { name: /Working days/ });
  for (const day of days) {
    const button = group.getByRole('button', { name: day, exact: true });
    const before = await button.getAttribute('aria-pressed');
    await button.click();
    await expect(button).not.toHaveAttribute('aria-pressed', before ?? 'false');
  }
}

async function createShift(page: Page, s: ShiftInput) {
  await page.goto('/attendance/shifts');
  await openDialog(page, 'Add shift');
  await fillShift(page, s);
  await dialog(page).getByRole('button', { name: 'Create shift' }).click();
  await expect(page.getByText(`Shift "${s.name}" created successfully.`)).toBeVisible();
}

/** The adjustment form: employee and date chosen, the recorded day looked up. */
async function startAdjustment(
  page: Page,
  date: string,
  recorded: 'found' | 'none' = 'found',
  employee = EMPLOYEE,
) {
  await openFormFor(page, 'Add adjustment', employee);
  await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(date);
  await expect(dialog(page).locator('.recorded')).toHaveAttribute('data-state', recorded, {
    timeout: 15_000,
  });
}

/** Approves a pending request from its row and waits until the approval reached the API. */
async function approveFromRow(page: Page, row: Locator, button: RegExp, toast: RegExp) {
  const sent = commandSent(page, 'approve');
  await row.getByRole('button', { name: button }).click();
  await expect(page.getByText(toast).first()).toBeVisible();
  expect((await sent).ok(), 'the approval is accepted').toBe(true);
}

/**
 * Waits on Check In / Out until her recent records have arrived. The big button follows today's
 * record and reads "Check in" until then, even when she has already checked in; a click in that
 * moment punches whatever the button has become.
 */
async function dayShown(page: Page) {
  await expect(
    page
      .getByRole('table', { name: /Recent attendance/ })
      .locator('tbody tr')
      .first(),
  ).toBeVisible({ timeout: 15_000 });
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
    await page.goto('/attendance/overview');
    await loaded(page);
    // Pending requests of this run (decided ones are the record and stay).
    for (const kind of ['attendance-adjustments', 'overtime-records']) {
      const found = await api<Paged<RequestRow>>(
        page,
        'GET',
        `/api/${kind}/query?search=${RUN_ID}&pageSize=100`,
      );
      for (const r of found.json?.items ?? []) {
        if (r.status === 'Pending' && r.reason.includes(RUN_ID)) {
          await api(page, 'DELETE', `/api/${kind}/${r.id}`, { rowVersion: r.rowVersion });
        }
      }
    }
    const holidays = await api<{ id: number; name: string; rowVersion: string }[]>(
      page,
      'GET',
      '/api/holidays',
    );
    for (const h of holidays.json ?? []) {
      if (h.name === HOLIDAY) {
        await api(page, 'DELETE', `/api/holidays/${h.id}`, { rowVersion: h.rowVersion });
      }
    }
    const hires = await api<Paged<{ id: number; employeeCode: string; rowVersion: string }>>(
      page,
      'GET',
      `/api/employees/query?search=${HIRE.code}&pageSize=10`,
    );
    for (const e of hires.json?.items ?? []) {
      if (e.employeeCode === HIRE.code) {
        await api(page, 'DELETE', `/api/employees/${e.id}`, { rowVersion: e.rowVersion });
      }
    }
    const shifts = await api<{ id: number; code: string; rowVersion: string }[]>(
      page,
      'GET',
      '/api/shifts',
    );
    // A move of Hnin Ei Phyu to this run's shift that is still scheduled (ATT-RS-12) must never
    // be applied: assigning her current shift again cancels it and changes nothing else.
    const moveShift = (shifts.json ?? []).find((s) => s.code === MOVE_SHIFT.code);
    if (moveShift) {
      const people = await api<
        Paged<{ id: number; employeeCode: string; shiftId: number; nextShiftId: number | null }>
      >(page, 'GET', `/api/employees/query?search=${EMPLOYEE_CODE}&pageSize=5`);
      const her = people.json?.items.find((e) => e.employeeCode === EMPLOYEE_CODE);
      if (her && her.nextShiftId === moveShift.id) {
        await api(page, 'POST', '/api/employees/shift-assignments', {
          employeeIds: [her.id],
          shiftId: her.shiftId,
          effectiveFrom: isoDate(addDays(new Date(), 1)),
        });
      }
    }
    const ours = [DAY_SHIFT.code, NIGHT_SHIFT.code, CREW_SHIFT.code, MOVE_SHIFT.code];
    for (const s of shifts.json ?? []) {
      if (ours.includes(s.code)) {
        await api(page, 'DELETE', `/api/shifts/${s.id}`, { rowVersion: s.rowVersion });
      }
    }
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Check-in location (geofence): helpers and their safety net (ATT-RS-13 to ATT-RS-15)
// ---------------------------------------------------------------------------------------------

/** Su Myat Noe's own branch: its location check decides whether her punches are checked. */
const HQ = { code: 'YGN-HQ', name: 'Yangon Head Office' };
/** A clearly fictional site in the open Pacific Ocean, far from any real place of work. */
const SITE = { latitude: 5, longitude: -150 };
/** Browser positions (accuracy in metres). NEAR is about 56 m north of the site, FAR 1.1 km. */
const NEAR = { latitude: 5.0005, longitude: -150, accuracy: 10 };
const FAR = { latitude: 5.01, longitude: -150, accuracy: 10 };
const RADIUS = 150;

interface Geofence {
  geofenceMode: string;
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusMeters: number;
}
interface BranchRow extends Geofence {
  id: number;
  companyId: number;
  code: string;
  name: string;
  type: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  country: string;
  managerEmployeeId: number | null;
  openedDate: string;
  rowVersion: string;
}
interface LocationRow {
  employeeCode: string;
  employeeName: string;
  kind: string;
  channel: string;
  attemptedAtUtc: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  branchName: string;
  distanceMeters: number | null;
  verdict: string;
  accepted: boolean;
}

/** The location settings of the seed: no check, no coordinates, the default radius. */
const SEED_GEOFENCE: Geofence = {
  geofenceMode: 'Off',
  latitude: null,
  longitude: null,
  geofenceRadiusMeters: 150,
};

/** The settings of Yangon Head Office before this run changed them, for the tests and the net. */
let hqBefore: Geofence | null = null;

const geofenceOf = (b: Geofence): Geofence => ({
  geofenceMode: b.geofenceMode,
  latitude: b.latitude === null ? null : Number(b.latitude),
  longitude: b.longitude === null ? null : Number(b.longitude),
  geofenceRadiusMeters: b.geofenceRadiusMeters,
});

/** How the branch page shows the check: "Off", or "Enforce · 150 m". */
const checkText = (g: Geofence) =>
  g.geofenceMode === 'Off' ? 'Off' : `${g.geofenceMode} · ${g.geofenceRadiusMeters} m`;

/** Great-circle distance from the site in whole metres, as the server works it out. */
function metresFromSite(p: { latitude: number; longitude: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(p.latitude - SITE.latitude) / 2) ** 2 +
    Math.cos(rad(SITE.latitude)) *
      Math.cos(rad(p.latitude)) *
      Math.sin(rad(p.longitude - SITE.longitude) / 2) ** 2;
  return Math.round(2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(a))));
}

async function headOffice(page: Page): Promise<BranchRow> {
  const all = await api<BranchRow[]>(page, 'GET', '/api/branches');
  return all.json.find((b) => b.code === HQ.code)!;
}

/**
 * Notes the location settings of Yangon Head Office once per run. A branch still on this suite's
 * fictional site was left behind by an earlier run that could not put it back: the seed's settings
 * are the ones to restore then.
 */
async function rememberHeadOffice(page: Page): Promise<BranchRow> {
  const hq = await headOffice(page);
  if (!hqBefore) {
    const now = geofenceOf(hq);
    const leftOver = now.latitude === SITE.latitude && now.longitude === SITE.longitude;
    hqBefore = leftOver ? SEED_GEOFENCE : now;
  }
  return hq;
}

/** The body of `PUT /api/branches/{id}`: the branch as it is, with other location settings. */
const branchUpdate = (b: BranchRow, g: Geofence) => ({
  companyId: b.companyId,
  code: b.code,
  name: b.name,
  type: b.type,
  email: b.email,
  phone: b.phone,
  address: b.address,
  city: b.city,
  country: b.country,
  managerEmployeeId: b.managerEmployeeId,
  openedDate: b.openedDate,
  rowVersion: b.rowVersion,
  ...g,
});

/** The value shown beside a label in the overview of the branch page. */
const branchDetail = (page: Page, label: string) =>
  page.locator(`div:has(> dt:text-is("${label}")) > dd`);

/**
 * Sets the location check of Yangon Head Office on its edit page and saves it, the way HR does it.
 * Coordinates are typed first, so the check can be turned on or off without a required-field stop.
 */
async function setLocationCheck(page: Page, id: number, g: Geofence) {
  const form = page.locator('form.edit');
  const saveBar = page.getByRole('region', { name: 'Save' });
  await page.goto(`/organization/branches/${id}/edit`);
  await expect(saveBar).toBeVisible({ timeout: 15_000 });
  await form.getByLabel('Latitude').fill(g.latitude === null ? '' : String(g.latitude));
  await form.getByLabel('Longitude').fill(g.longitude === null ? '' : String(g.longitude));
  await form.getByLabel('Allowed radius (metres)').fill(String(g.geofenceRadiusMeters));
  await openSelect(form.getByRole('combobox', { name: 'Location check' }));
  await page.getByRole('option', { name: g.geofenceMode, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await saveBar.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(`Branch "${HQ.name}" updated successfully.`).first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page).toHaveURL(new RegExp(`/organization/branches/${id}$`));
  await expect(branchDetail(page, 'Attendance location check')).toHaveText(checkText(g));
}

/** Puts the location settings of Yangon Head Office back through its edit page and checks them. */
async function restoreHeadOffice(page: Page) {
  const hq = await headOffice(page);
  await setLocationCheck(page, hq.id, hqBefore!);
  expect(geofenceOf(await headOffice(page)), 'the settings are as they were').toEqual(hqBefore);
}

/** The newest location row of an employee and how many there are. */
async function newestLocation(page: Page, employeeId: number) {
  const found = await api<Paged<LocationRow>>(
    page,
    'GET',
    `/api/attendance/punch-locations/query?employeeId=${employeeId}&pageSize=1`,
  );
  return { total: found.json.total, newest: found.json.items[0] as LocationRow | undefined };
}

/** Her latest attendance records exactly as the API returns them, to show that nothing changed. */
async function latestRecords(page: Page, employeeId: number): Promise<string> {
  const found = await api(
    page,
    'GET',
    `/api/attendance-records/query?employeeId=${employeeId}&pageSize=3&sort=date:desc`,
  );
  return found.text;
}

/** A punch sent straight to the server, as the web application sends it. */
const punchRequest = (
  page: Page,
  employeeId: number,
  kind: 'CheckIn' | 'CheckOut',
  p: { latitude: number; longitude: number; accuracy: number },
) =>
  api(page, 'POST', '/api/attendance/punches', {
    employeeId,
    kind,
    location: {
      latitude: p.latitude,
      longitude: p.longitude,
      accuracyMeters: p.accuracy,
      isMocked: false,
    },
  });

/** "3 Dec 2026, 07:42": the When column of the Location log, in the browser's time zone. */
const shownWhen = (page: Page, utc: string) =>
  page.evaluate((iso) => {
    const d = new Date(iso);
    const two = (n: number) => String(n).padStart(2, '0');
    const month = d.toLocaleString('en-US', { month: 'short' });
    return `${d.getDate()} ${month} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
  }, utc);

/** Opens the Location log filtered on one result and returns its newest row. */
async function locationLog(page: Page, result: string): Promise<Locator> {
  await page.goto('/attendance/punch-locations');
  await loaded(page);
  await expect(
    page.getByText('Kept for 90 days unless the server is set otherwise.').first(),
  ).toBeVisible();
  await openSelect(page.getByRole('combobox', { name: 'Result' }));
  await page.getByRole('option', { name: result, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await loaded(page);
  await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
  await expect(rows(page).filter({ hasNotText: result })).toHaveCount(0, { timeout: 15_000 });
  return rows(page).first();
}

// Safety net: puts Yangon Head Office's location settings back if a test stopped half-way.
test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1' || !hqBefore) return;
  const before = hqBefore;
  const context = await browser.newContext({
    storageState: SESSION_FILE,
    baseURL: String(testInfo.project.use.baseURL),
  });
  const page = await context.newPage();
  try {
    await blockWebFonts(page);
    await page.goto('/attendance/overview');
    await loaded(page);
    const hq = await headOffice(page);
    if (JSON.stringify(geofenceOf(hq)) !== JSON.stringify(before)) {
      const put = await api(page, 'PUT', `/api/branches/${hq.id}`, branchUpdate(hq, before));
      if (put.status >= 400)
        console.error(`Could not restore ${HQ.code}: ${put.status} ${put.text}`);
    }
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

// ATT-01, ATT-02, ATT-03, ATT-04, ATT-05, ATT-08
test(
  'ATT-RS-01: HR sets up a day shift and a night shift; the shift rules are enforced',
  flow(
    'ATT-RS-01',
    'Before anyone can clock in, HR defines working hours as shifts: start and end time, an ' +
      'unpaid break, a grace period for late arrivals and the working days. A shift cannot end at ' +
      'the moment it starts; one that ends before it starts runs overnight and ends the next ' +
      'morning. It needs at least one working day, and its code must be unique. A shift that ' +
      'employees work on cannot be deleted, while an unused one can.',
  ),
  async ({ page }) => {
    test.slow();
    const search = 'Search by code or name';

    await step('HR opens Shift management and sees the existing General Shift', async () => {
      await page.goto('/attendance/shifts');
      const general = await searchRow(page, search, 'General Shift');
      await expect(general).toContainText('09:00 – 18:00');
      await expect(general).toContainText('Mon–Fri');
    });

    await step(
      'A shift that ends before it starts is overnight; one that ends when it starts is refused',
      async () => {
        await openDialog(page, 'Add shift');
        await fillShift(page, { ...DAY_SHIFT, start: '18:00', end: '09:00' });
        await dialog(page).getByLabel('Shift name').click();
        await expect(dialog(page).getByText('Overnight · ends next day')).toBeVisible();
        await dialog(page).getByLabel('End time').fill('18:00');
        await dialog(page).getByLabel('Shift name').click();
        await expect(
          dialog(page).getByText('End time must be different from the start time.'),
        ).toBeVisible();
      },
    );

    await step('HR removes every working day and the form asks for at least one', async () => {
      await fillShift(page, { ...DAY_SHIFT, start: '08:00', end: '16:00', toggleDays: WEEKDAYS });
      await expect(dialog(page).getByText('Overnight · ends next day')).toBeHidden();
      await dialog(page).getByRole('button', { name: 'Create shift' }).click();
      await expect(dialog(page).getByText('Choose at least one working day.')).toBeVisible();
      await expect(dialog(page)).toBeVisible();
    });

    await step('HR reuses the code of the General Shift and the system refuses it', async () => {
      await toggleDays(page, WEEKDAYS);
      await dialog(page).getByLabel('Shift code').fill('GEN');
      await dialog(page).getByRole('button', { name: 'Create shift' }).click();
      await expect(
        dialog(page)
          .getByText(/already exists/)
          .first(),
      ).toBeVisible();
    });

    await step(
      'HR creates the day shift 08:00–16:00 with a 60-minute break and 10 minutes grace',
      async () => {
        await dialog(page).getByLabel('Shift code').fill(DAY_SHIFT.code);
        await dialog(page).getByLabel('Late grace period').fill('10');
        await dialog(page).getByLabel('Unpaid break').fill('60');
        await dialog(page).getByRole('button', { name: 'Create shift' }).click();
        await expect(
          page.getByText(`Shift "${DAY_SHIFT.name}" created successfully.`),
        ).toBeVisible();
        const row = await searchRow(page, search, DAY_SHIFT.code);
        await expect(row).toContainText('08:00 – 16:00');
        await expect(row).toContainText('Mon–Fri');
        await expect(row).toContainText('10 min');
        await expect(row).toContainText('60 min');
      },
    );

    await step('HR creates a night shift 22:00–06:00 that ends the next morning', async () => {
      await openDialog(page, 'Add shift');
      await fillShift(page, { ...NIGHT_SHIFT, start: '22:00', end: '06:00' });
      await expect(dialog(page).getByText('Overnight · ends next day')).toBeVisible();
      await expect(dialog(page).getByText(/End time must be different/)).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Create shift' }).click();
      await expect(
        page.getByText(`Shift "${NIGHT_SHIFT.name}" created successfully.`),
      ).toBeVisible();
      const row = await searchRow(page, search, NIGHT_SHIFT.code);
      await expect(row).toContainText('22:00 – 06:00');
      await expect(row).toContainText('+1 day');
      await expect(row).toContainText('Overnight');
    });

    await step('HR changes the grace period; the shift code cannot be changed', async () => {
      await openDetails(page, await searchRow(page, search, DAY_SHIFT.code));
      await dialog(page).getByRole('button', { name: 'Edit shift' }).click();
      await expect(dialog(page).getByLabel('Shift code')).toBeDisabled();
      // The edit dialog focuses Shift name; typing earlier could land in the wrong field.
      await expect(dialog(page).getByLabel('Shift name')).toBeFocused();
      await dialog(page).getByLabel('Late grace period').fill('15');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(`Shift "${DAY_SHIFT.name}" updated successfully.`)).toBeVisible();
      await expect(await searchRow(page, search, DAY_SHIFT.code)).toContainText('15 min');
    });

    await step('HR tries to delete the General Shift that employees work on: refused', async () => {
      const general = await searchRow(page, search, 'General Shift');
      await openDetails(page, general);
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(/cannot be deleted because it is used by/).first()).toBeVisible();
      await expect(general).toBeVisible();
    });

    await step('HR deletes the two unused test shifts after confirming', async () => {
      await deleteFromDetails(
        page,
        await searchRow(page, search, NIGHT_SHIFT.code),
        `Shift "${NIGHT_SHIFT.name}" deleted.`,
      );
      await deleteFromDetails(
        page,
        await searchRow(page, search, DAY_SHIFT.code),
        `Shift "${DAY_SHIFT.name}" deleted.`,
      );
      await page.getByRole('searchbox', { name: search }).fill(SHORT);
      await expect(page.getByText('No shifts match the search.')).toBeVisible();
      await expect(rows(page).filter({ hasText: SHORT })).toHaveCount(0);
    });
  },
);

// ATT-06, ATT-09, ATT-10, ATT-37, ATT-38, ATT-41, ATT-08 (own data)
test(
  'ATT-RS-02: a new hire is put on a Monday–Saturday shift; the roster shows it and a holiday',
  flow(
    'ATT-RS-02',
    'HR hires a (fictional) warehouse worker and puts him on a new shift that also works on ' +
      'Saturday. The weekly roster (Work Schedules) shows his shift times from Monday to ' +
      'Saturday and "Off" on Sunday. When HR adds a company holiday, the roster shows the ' +
      'holiday instead; one date can hold only one holiday. Attendance is personal: HR cannot ' +
      'punch in on behalf of the new hire. A shift that someone works on cannot be deleted. At ' +
      'the end HR removes the holiday, the hire and the shift.',
  ),
  async ({ page }) => {
    test.slow();
    let hireId = 0;
    await step(`HR creates the shift "${CREW_SHIFT.name}", 07:00–15:00, Monday–Saturday`, () =>
      createShift(page, { ...CREW_SHIFT, start: '07:00', end: '15:00', toggleDays: ['Saturday'] }),
    );

    await step(`HR registers the new hire ${HIRE.name} (${HIRE.code}), joining today`, async () => {
      await page.goto('/employees/new');
      await expect(page.getByRole('heading', { level: 1, name: 'Add employee' })).toBeVisible();
      await loaded(page);
      const choose = async (name: string, option: string) => {
        await openSelect(page.getByRole('combobox', { name, exact: true }));
        await page.getByRole('option', { name: option, exact: true }).click();
        await expect(page.getByRole('listbox')).toHaveCount(0);
      };
      await page.getByLabel('First name').fill(HIRE.first);
      await page.getByLabel('Last name').fill(HIRE.last);
      await page
        .getByRole('radiogroup', { name: 'Gender' })
        .getByRole('radio', { name: 'Male', exact: true })
        .click();
      await page.getByLabel('Date of birth').fill('1995-05-05');
      await choose('Marital status', 'Single');
      await page.getByLabel('Nationality').fill('Myanmar');
      await page.getByLabel('National ID / passport no.').fill(`RS/${SHORT}(N)000000`);
      await page.getByLabel('Work email').fill(`rs.${SHORT.toLowerCase()}@apexhorizon.example`);
      await page.getByLabel('Mobile phone').fill('+95 9 000 000 000');
      await page.getByLabel('Address line 1').fill('No. 1, Fictional Road');
      await page.getByLabel('City').fill('Yangon');
      await page.getByLabel('Country').fill('Myanmar');
      // Emergency contact: "Full name" and "Phone" (exact, so not "Mobile phone").
      await page.getByRole('textbox', { name: 'Full name', exact: true }).fill('Fictional Contact');
      await choose('Relationship', 'Father');
      await page.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 000 000 001');
      await page.getByLabel('Employee code').fill(HIRE.code);
      await choose('Company', 'APEX Technologies');
      await choose('Branch', 'Yangon Head Office');
      await choose('Department', 'Human Resources');
      await choose('Position', 'HR Executive');
      await page.getByLabel('Bank name').fill('Fictional Bank');
      await page.getByLabel('Account holder name').fill(HIRE.name.toUpperCase());
      await page.getByLabel('Account number').fill('000011112222');
      await page.getByRole('button', { name: 'Create employee' }).click();
      await expect(page.getByText(`Employee "${HIRE.name}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page).toHaveURL(/\/employees\/\d+$/);
      hireId = Number(/\/employees\/(\d+)$/.exec(page.url())![1]);
    });

    await step('HR assigns the new shift to the new hire in Shift Assignment', async () => {
      await page.goto('/attendance/shift-assignment');
      const row = await searchRow(page, 'Search name or code', HIRE.code);
      await row.getByRole('checkbox').check();
      const bar = page.getByRole('region', { name: 'Assign shift to selected employees' });
      await expect(bar).toContainText('1 employee selected');
      await openSelect(bar.getByRole('combobox', { name: 'Assign shift' }));
      await page.getByRole('option', { name: `${CREW_SHIFT.name} · 07:00–15:00` }).click();
      await bar.getByRole('button', { name: 'Assign to 1 employee' }).click();
      await expect(
        page.getByText(`1 employee moves to ${CREW_SHIFT.name} from today`).first(),
      ).toBeVisible();
      await expect(bar).toHaveCount(0);
      await expect(row).toContainText(CREW_SHIFT.name);
    });

    const monday = mondayOfThisWeek();
    const hireRow = (p: Page) =>
      p
        .getByRole('region', { name: 'Weekly schedule' })
        .locator('tr.person-row')
        .filter({ hasText: HIRE.name });
    const cells = (p: Page) => hireRow(p).locator('td .cell');

    await step(
      'Work Schedules shows his shift Monday to Saturday and "Off" on Sunday',
      async () => {
        await page.goto('/attendance/schedules');
        await expect(hireRow(page)).toHaveCount(1, { timeout: 15_000 });
        await expect(hireRow(page)).toContainText(CREW_SHIFT.name);
        await expect(cells(page)).toHaveCount(7);
        // Monday to Saturday are working days (a public holiday may replace one of them).
        for (let i = 0; i < 6; i++) {
          const cell = cells(page).nth(i);
          if ((await cell.getAttribute('data-kind')) === 'Holiday') continue;
          await expect(cell).toHaveAttribute('data-kind', 'Shift');
          await expect(cell.locator('.cell__main')).toHaveText('07:00 – 15:00');
        }
        // Saturday is a working day of this shift; Sunday is not.
        await expect(cells(page).nth(6)).toHaveAttribute('data-kind', 'Off');
        await expect(cells(page).nth(6)).toHaveText('Off');
      },
    );

    const sunday = isoDate(addDays(monday, 6));
    const holidayRow = (p: Page) => p.locator('button.row').filter({ hasText: HOLIDAY });
    const openHolidayYear = async () => {
      await page.goto('/attendance/holidays');
      await loaded(page);
      // The holiday calendar shows one year: this week's Sunday may already be in the next one.
      if (sunday.slice(0, 4) !== String(new Date().getFullYear())) {
        await page.getByRole('button', { name: 'Next year' }).click();
      }
    };

    await step(`HR adds the company holiday "${HOLIDAY}" on Sunday ${sunday}`, async () => {
      await openHolidayYear();
      await page.getByRole('button', { name: 'Add holiday' }).click();
      await dialogFocused(page);
      await dialog(page).getByLabel('Holiday name').fill(HOLIDAY);
      await dialog(page)
        .getByRole('radio', { name: /Company holiday/ })
        .check();
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(sunday);
      await dialog(page).getByRole('button', { name: 'Create holiday' }).click();
      await expect(page.getByText(`Holiday "${HOLIDAY}" created successfully.`)).toBeVisible();
      await expect(holidayRow(page)).toHaveCount(1);
      await expect(holidayRow(page)).toContainText('Company');
    });

    await step('A second holiday on the same date is refused', async () => {
      await page.getByRole('button', { name: 'Add holiday' }).click();
      await dialogFocused(page);
      await dialog(page).getByLabel('Holiday name').fill(`${HOLIDAY} duplicate`);
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(sunday);
      await dialog(page).getByRole('button', { name: 'Create holiday' }).click();
      await expect(
        dialog(page)
          .getByText(new RegExp(`already exists on ${sunday}|Date must be unique|already`))
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('Work Schedules now shows the holiday on Sunday instead of "Off"', async () => {
      await page.goto('/attendance/schedules');
      await expect(hireRow(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(cells(page).nth(6)).toHaveAttribute('data-kind', 'Holiday');
      await expect(cells(page).nth(6).locator('.cell__main')).toHaveText(HOLIDAY);
    });

    await step('HR tries to check in on behalf of the new hire and is refused', async () => {
      await page.goto('/attendance/check-in');
      await loaded(page);
      const hire = page.getByRole('option', { name: `${HIRE.name} (${HIRE.code})` });
      // The list of people loads from the API: open the picker again if it opened too early.
      await expect(async () => {
        if (!(await hire.isVisible())) {
          await page.keyboard.press('Escape');
          await openSelect(page.getByRole('combobox', { name: /acting as/ }));
        }
        await expect(hire).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 20_000 });
      await hire.click();
      await expect(
        page
          .getByRole('list', { name: "Today's shift" })
          .getByText(`${CREW_SHIFT.name} · 07:00 – 15:00`),
      ).toBeVisible();
      const checkIn = page.locator('button.big');
      await expect(checkIn).toHaveText(/Check in/);
      await expect(checkIn).toBeEnabled();
      await checkIn.click();
      // A 403 is announced twice: by the HTTP interceptor and by the page (both say the same).
      await expect(
        page.getByText('You can only record your own attendance.').first(),
      ).toBeVisible();
      await expect(
        page.getByRole('table', { name: /Recent attendance/ }).locator('tbody tr'),
        'no attendance record was opened for the new hire',
      ).toHaveCount(0);
    });

    await step('HR tries to delete the shift while the new hire works on it: refused', async () => {
      await page.goto('/attendance/shifts');
      await openDetails(page, await searchRow(page, 'Search by code or name', CREW_SHIFT.code));
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(
        page.getByText(/cannot be deleted because it is used by 1 /).first(),
      ).toBeVisible();
    });

    await step('Clean-up: HR removes the holiday, the new hire and the shift', async () => {
      await openHolidayYear();
      await deleteFromDetails(page, holidayRow(page), `Holiday "${HOLIDAY}" deleted.`);
      await expect(holidayRow(page)).toHaveCount(0);
      await page.goto(`/employees/${hireId}`);
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Delete employee' }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Employee "${HIRE.name}" deleted.`).first()).toBeVisible();
      await page.goto('/attendance/shifts');
      await deleteFromDetails(
        page,
        await searchRow(page, 'Search by code or name', CREW_SHIFT.code),
        `Shift "${CREW_SHIFT.name}" deleted.`,
      );
    });
  },
);

// ATT-38 (display). Formerly a known app bug (test.fail): in API mode the list showed "Shift #<id>"
// instead of the shift name. The redesign (8b80eeb) names the shift from the shifts it loads
// (shift-assignment.component.ts, shiftOf), so the test now passes and the marker was removed.
test(
  "ATT-RS-08: Shift Assignment names each employee's current shift",
  flow(
    'ATT-RS-08',
    'Before HR moves people to another shift, the Shift Assignment list shows the shift each ' +
      'employee works on now, by name (for example "General Shift"), so HR can see who is on ' +
      'which shift and filter by it. Nothing is changed.',
  ),
  async ({ page }) => {
    await step('HR opens Shift Assignment and looks up Hnin Ei Phyu', async () => {
      await page.goto('/attendance/shift-assignment');
      await listLoaded(page);
    });
    await step('Her row names her shift: General Shift', async () => {
      const row = await searchRow(page, 'Search name or code', EMPLOYEE_CODE);
      await expect(row).toContainText('General Shift');
    });
  },
);

// ATT-77, ATT-81, ATT-83, ATT-84, ATT-85. It runs before ATT-RS-03 on purpose: only a check-in
// that the day can still take is location-checked, so the Enforce refusal can be seen only before
// Su Myat Noe checks in for the day. Later the same day it shows ATT-83 instead.
test(
  'ATT-RS-13: under Enforce a web check-in is refused and logged, and her day does not change',
  flow(
    'ATT-RS-13',
    'Where a branch turns its location check to Enforce, a check-in must come from the mobile ' +
      "app: the web application cannot vouch for a position. HR sets Su Myat Noe's own branch " +
      '(Yangon Head Office) to Enforce at a fictional site at sea with a 150 m radius. Her ' +
      'Check In / Out screen then offers no web check-in and says why, and the server refuses a ' +
      'web check-in sent anyway, even 56 m from the site (inside the radius). The refused attempt ' +
      'is logged for HR (Location log: "Web not allowed", Refused), and her attendance does not ' +
      'change. A position off the globe is refused before anything else. On a day she has ' +
      'already checked in, a check-in is refused by the attendance rules and its location is not ' +
      'looked at (nothing is logged). Then HR puts the branch back exactly as it was.',
  ),
  async ({ page }) => {
    test.slow();
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation(NEAR);
    const punch = page.locator('button.big');
    let hqId = 0;
    let me = 0;

    await step("HR notes the location settings of Su Myat Noe's own branch", async () => {
      await page.goto('/attendance/overview');
      await loaded(page);
      hqId = (await rememberHeadOffice(page)).id;
      me = (await api<{ employeeId: number }>(page, 'GET', '/api/auth/me')).json.employeeId;
      expect(await employeeId(page, ME.code)).toBe(me);
      const her = await api<Paged<{ employeeCode: string; branchId: number }>>(
        page,
        'GET',
        `/api/employees/query?search=${ME.code}&pageSize=5`,
      );
      expect(her.json.items.find((e) => e.employeeCode === ME.code)?.branchId).toBe(hqId);
    });

    await step(`HR turns the check of ${HQ.name} to Enforce at a fictional site, 150 m`, () =>
      setLocationCheck(page, hqId, {
        geofenceMode: 'Enforce',
        ...SITE,
        geofenceRadiusMeters: RADIUS,
      }),
    );

    await step('Her punch policy is Enforce; the site is named, never where it is', async () => {
      const policy = await api(page, 'GET', '/api/attendance/punch-location-policy');
      expect(policy.json).toEqual({
        mode: 'Enforce',
        webCheckInAllowed: false,
        maxAccuracyMeters: 100,
        sites: [{ name: HQ.name, radiusMeters: RADIUS }],
      });
    });

    await step('Su Myat Noe opens Check In / Out: it says her location is recorded', async () => {
      await page.goto('/attendance/check-in');
      await loaded(page);
      await expect(
        page
          .getByRole('note')
          .filter({ hasText: 'Your branch records your location when you check in and out.' }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(punch).not.toHaveText(/Saving/);
      await dayShown(page);
    });

    const recordsBefore = await latestRecords(page, me);
    const logBefore = await newestLocation(page, me);

    await step(
      'A position off the globe (latitude 91) is refused before anything else',
      async () => {
        const answer = await punchRequest(page, me, 'CheckIn', { ...NEAR, latitude: 91 });
        expect(answer.status, answer.text).toBe(400);
        expect(answer.text).toContain('The location is not valid.');
        expect((await newestLocation(page, me)).total, 'nothing is logged').toBe(logBefore.total);
      },
    );

    const notCheckedIn = /Check in/.test(await punch.innerText());
    if (notCheckedIn) {
      await step('No web check-in is offered, and the screen says the app is needed', async () => {
        await expect(punch).toBeDisabled();
        await expect(
          page.getByText(
            'Check-in at your branch needs the mobile app, because your location is checked.',
          ),
        ).toBeVisible();
      });

      await step('A web check-in sent anyway, 56 m from the site, is refused', async () => {
        expect(metresFromSite(NEAR)).toBe(56);
        const answer = await punchRequest(page, me, 'CheckIn', NEAR);
        expect(answer.status, answer.text).toBe(400);
        expect(answer.text).toContain('Check-in at your branch needs the mobile app.');
      });

      await step('The refused attempt is logged; her attendance is unchanged', async () => {
        const log = await newestLocation(page, me);
        expect(log.total, 'one new location row').toBe(logBefore.total + 1);
        expect(log.newest).toMatchObject({
          employeeCode: ME.code,
          kind: 'CheckIn',
          channel: 'Web',
          verdict: 'Web not allowed',
          accepted: false,
          branchName: HQ.name,
          distanceMeters: 56,
          accuracyMeters: 10,
          latitude: NEAR.latitude,
          longitude: NEAR.longitude,
        });
        expect(await latestRecords(page, me), 'the attendance records').toBe(recordsBefore);

        await step('HR finds it in the Location log under "Web not allowed", Refused', async () => {
          const when = await shownWhen(page, log.newest!.attemptedAtUtc);
          const row = await locationLog(page, 'Web not allowed');
          await expect(row).toContainText(when);
          await expect(row).toContainText(ME.name);
          await expect(row).toContainText(ME.code);
          await expect(row).toContainText('Check in');
          await expect(row).toContainText('Web');
          await expect(row).toContainText('Refused');
          await expect(row).toContainText(HQ.name);
          await expect(row).toContainText('56 m away');
          await expect(row).toContainText('±10 m');
        });
      });
    } else {
      await step('She has already checked in today; check-out stays possible', async () => {
        await expect(punch).toHaveText(/Check out|Done for today|On leave today/);
        await expect(
          page.getByText('Check-in at your branch needs the mobile app', { exact: false }),
        ).toHaveCount(0);
      });

      await step('A second check-in is refused by the attendance rules, not logged', async () => {
        const answer = await punchRequest(page, me, 'CheckIn', NEAR);
        expect(answer.status, answer.text).toBe(409);
        expect(answer.text).toMatch(/Already checked in at|You are on approved leave/);
        expect((await newestLocation(page, me)).total, 'nothing is logged').toBe(logBefore.total);
        expect(await latestRecords(page, me), 'the attendance records').toBe(recordsBefore);
      });
    }

    await step(`HR puts the location settings of ${HQ.name} back as they were`, () =>
      restoreHeadOffice(page),
    );
  },
);

// ATT-11, ATT-15, ATT-16
test(
  'ATT-RS-03: Su Myat Noe checks in for today; late minutes count from the shift start',
  flow(
    'ATT-RS-03',
    'Each employee records their own arrival with Check in. The server stamps the time (Asia/' +
      'Yangon), not the browser. Arriving after the shift start plus the grace period is Late, ' +
      'and the late minutes are counted from the shift start. On a holiday or a day off of the ' +
      'shift the arrival is Present instead. Check out is not possible before checking in, and ' +
      'nobody checks in twice on one day. A punch cannot be undone, so this test checks in only ' +
      'once per day (when Su Myat Noe has not checked in yet) and never checks out: her open ' +
      'record for today stays in the database.',
  ),
  async ({ page }) => {
    // One button follows the day: Check in (or "Check in anyway" on a day off) → Check out.
    const punch = page.locator('button.big');
    const todayCard = page.locator('section.today');
    let shiftStart = 0;
    let grace = 0;

    await step('Su Myat Noe opens Check In / Out and sees her shift and its grace', async () => {
      await page.goto('/attendance/check-in');
      await loaded(page);
      await expect(page.getByRole('combobox', { name: /acting as/ })).toContainText('Su Myat Noe');
      const shift = page.getByRole('list', { name: "Today's shift" });
      await expect(shift).toContainText(/\d{2}:\d{2} – \d{2}:\d{2}/);
      await expect(shift).toContainText(/Grace \d+ min/);
      // textContent: the pills style their text (innerText would follow the CSS).
      const text = ((await shift.textContent()) ?? '').replace(/\s+/g, ' ');
      shiftStart = toMinutes(/(\d{2}:\d{2}) – \d{2}:\d{2}/.exec(text)![1]);
      grace = Number(/Grace (\d+) min/.exec(text)![1]);
      await expect(punch).not.toHaveText(/Saving/);
      // Test fix (2026-12-03): the button follows today's record, which arrives after the
      // page has rendered; reading it earlier saw "Check in" while she was already checked in.
      await dayShown(page);
    });

    const alreadyIn = !/Check in/.test(await punch.innerText());
    if (alreadyIn) {
      await step('She has already checked in today, so the test does not punch again', async () => {
        await expect(punch).toHaveText(/Check out|Done for today|On leave today/);
      });
    } else {
      await step('Before checking in, Check out is not offered', async () => {
        await expect(page.getByRole('button', { name: /Check out/ })).toHaveCount(0);
      });

      await step('She checks in; the system judges the arrival against her shift', async () => {
        const dayOff = await page.locator('p.day-off').isVisible();
        await punch.click();
        const toast = page.getByText(/Su Myat Noe checked in at \d{2}:\d{2}[^.]*\./).first();
        await expect(toast).toBeVisible({ timeout: 15_000 });
        const text = await toast.innerText();
        const time = /checked in at (\d{2}:\d{2})/.exec(text)![1];
        const now = toMinutes(time);
        if (dayOff) {
          expect(text, 'a holiday or day off is recorded as Present').toMatch(
            /worked on a (holiday|weekend|day off).*recorded as Present/,
          );
        } else if (now > shiftStart + grace) {
          const late = Number(/marked late \((\d+) min\)/.exec(text)?.[1]);
          // Counted from the shift start, not from the end of the grace period. The server and
          // the browser read the same clock, but may sit on either side of a minute boundary.
          expect(Math.abs(late - (now - shiftStart)), `late minutes in "${text}"`).toBeLessThan(2);
          await expect(todayCard).toContainText('Checked in late');
        } else {
          expect(text).not.toContain('marked late');
          await expect(todayCard).toContainText('Checked in');
          await expect(todayCard).not.toContainText('Checked in late');
        }
      });
    }

    await step('A second check-in is not offered; she can only check out now', async () => {
      await expect(punch).toHaveText(/Check out|Done for today|On leave today/);
      await expect(page.getByRole('button', { name: /^Check in/ })).toHaveCount(0);
      const recent = page.getByRole('table', { name: /Recent attendance/ }).locator('tbody tr');
      await expect(recent.first()).toBeVisible();
      await expect(recent.first()).not.toContainText(/^\s*—\s*$/);
    });
  },
);

// ATT-21, ATT-24, ATT-25, ATT-27, ATT-28
test(
  'ATT-RS-04: an approved adjustment corrects a late arrival; the record is then restored',
  flow(
    'ATT-RS-04',
    'Hnin Ei Phyu says the badge reader logged her late on a day she was on time. HR files an ' +
      'attendance adjustment with the correct check-in time. Only one pending request per ' +
      'employee and day is allowed. When the approver approves it, the attendance record takes ' +
      'the new time, its status is recalculated (Late becomes Present), the source becomes ' +
      'Manual and the remark names the adjustment. A decided request cannot be decided or ' +
      'deleted again. To leave the data as it was, HR then files and approves a second ' +
      'adjustment with the original time. When she has no late day left in the last 30 days, ' +
      'HR first makes one from an ordinary present day (an hour later check-in) and puts that ' +
      'day back at the end.',
  ),
  async ({ page }) => {
    test.slow();
    const search = 'Search employee or reason';
    let date = '';
    let original = '';
    let checkOut = '';
    /** The present check-in to put back at the end, when the test made its own late day. */
    let present = '';

    /** Files an adjustment of the check-in of `day` and approves it at once. */
    const setCheckIn = async (day: string, time: string, why: string) => {
      await page.goto('/attendance/adjustments');
      await startAdjustment(page, day);
      await dialog(page).getByLabel('Correct check-in').fill(time);
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(why);
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      await expect(page.getByText(/ADJ-\d{4} submitted for approval\./)).toBeVisible();
      await approveFromRow(
        page,
        await searchRow(page, search, why),
        /^Approve ADJ-/,
        /approved and applied\./,
      );
    };

    await step('HR finds a recent late day of Hnin Ei Phyu in the attendance records', async () => {
      await page.goto('/attendance/records');
      await listLoaded(page);
      let [day] = await daysOf(page, 'Late');
      if (!day) {
        await step('No late day is left: HR makes one from an ordinary present day', async () => {
          const [ordinary] = await daysOf(page, 'Present');
          expect(
            ordinary,
            'a present day in the last 30 days with no pending request',
          ).toBeTruthy();
          const [h, m] = ordinary.checkIn!.split(':').map(Number);
          const late = `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
          expect(late < ordinary.checkOut!, 'an hour later is still before her check-out').toBe(
            true,
          );
          await setCheckIn(ordinary.date, late, `${RUN_ID} prepare a late day`);
          present = ordinary.checkIn!;
          day = { ...ordinary, checkIn: late, status: 'Late' };
        });
      }
      date = day.date;
      original = day.checkIn!;
      checkOut = day.checkOut!;
      const row = await recordOf(page, EMPLOYEE_CODE, date);
      await expect(row).toContainText('Late');
      await expect(row).toContainText(original);
    });

    const reason = `${RUN_ID} badge reader missed her on-time arrival`;
    let adj = '';
    await step('HR files an adjustment: check-in 08:55 for that day', async () => {
      await page.goto('/attendance/adjustments');
      await startAdjustment(page, date);
      await expect(dialog(page).locator('.recorded')).toContainText(`${original} – ${checkOut}`);
      await dialog(page).getByLabel('Correct check-in').fill('08:55');
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      const created = page.getByText(/ADJ-\d{4} submitted for approval\./);
      await expect(created).toBeVisible();
      adj = /ADJ-\d{4}/.exec(await created.innerText())![0];
      const row = await searchRow(page, search, reason);
      await expect(row).toContainText(`${original} – ${checkOut}`);
      await expect(row).toContainText(`08:55 – ${checkOut}`);
      await expect(row.getByRole('button', { name: `Approve ${adj} for ${PERSON}` })).toBeVisible();
    });

    await step('A second request for the same employee and day is refused', async () => {
      await startAdjustment(page, date);
      await expect(dialog(page)).toContainText('A pending request already exists');
      await dialog(page).getByLabel('Correct check-in').fill('08:50');
      await dialog(page)
        .getByRole('textbox', { name: 'Reason', exact: true })
        .fill(`${RUN_ID} duplicate`);
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      await expect(dialog(page).locator('.banner')).toContainText(/pending request already exists/);
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step(`The approver approves ${adj} and it is applied`, async () => {
      await approveFromRow(
        page,
        await searchRow(page, search, reason),
        new RegExp(`^Approve ${adj}`),
        new RegExp(`${adj} for ${PERSON} approved and applied\\.`),
      );
    });

    await step('A decided request can no longer be decided or deleted', async () => {
      await statusTab(page, 'Approved');
      const row = await searchRow(page, search, reason);
      await expect(row).toContainText('Approved');
      await expect(row.getByRole('button', { name: /^Approve|^Reject/ })).toHaveCount(0);
      await openDetails(page, row);
      await expect(dialog(page)).toContainText(/Approved by/);
      await expectActions(page, ['Close'], ['Approve', 'Reject', 'Delete', 'Edit']);
    });

    await step('The attendance record now shows 08:55, Present, source Manual', async () => {
      const row = await recordOf(page, EMPLOYEE_CODE, date);
      await expect(row).toContainText('08:55');
      await expect(row).toContainText('Present');
      await row.click();
      await expect(dialog(page)).toContainText('Manual');
      await expect(dialog(page)).toContainText(`Adjusted (${adj})`);
      await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
    });

    await step(
      `HR restores the original check-in ${original} with a second adjustment`,
      async () => {
        await page.goto('/attendance/adjustments');
        await startAdjustment(page, date);
        await dialog(page).getByLabel('Correct check-in').fill(original);
        await dialog(page)
          .getByRole('textbox', { name: 'Reason', exact: true })
          .fill(`${RUN_ID} restore the original time`);
        await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
        await expect(page.getByText(/ADJ-\d{4} submitted for approval\./)).toBeVisible();
        await approveFromRow(
          page,
          await searchRow(page, search, `${RUN_ID} restore`),
          /^Approve ADJ-/,
          /approved and applied\./,
        );
        const record = await recordOf(page, EMPLOYEE_CODE, date);
        await expect(record).toContainText(original);
        await expect(record).toContainText('Late');
      },
    );

    if (present) {
      await step(`HR puts back the present check-in ${present} of the prepared day`, async () => {
        await setCheckIn(date, present, `${RUN_ID} back to the present time`);
        const record = await recordOf(page, EMPLOYEE_CODE, date);
        await expect(record).toContainText(present);
        await expect(record).toContainText('Present');
      });
    }
  },
);

// ATT-22, ATT-23, ATT-26, adjustment needs a change, delete of a pending request
test(
  'ATT-RS-05: adjustment requests are checked; a rejection needs a reason and changes nothing',
  flow(
    'ATT-RS-05',
    'An adjustment corrects the attendance of a past day, so the system refuses a future date ' +
      'and a request that changes nothing. A day with no attendance record at all can be ' +
      'requested too, but only with both a check-in and a check-out time: it is saved as Pending ' +
      'with no recorded times (approval would create the record). The approver ' +
      'may reject a request but must say why; the record stays as it was. A request that is ' +
      'still pending can be withdrawn (deleted) after confirmation.',
  ),
  async ({ page }) => {
    test.slow();
    const search = 'Search employee or reason';
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/') && r.method() !== 'GET') writes.push(r.method());
    });
    let present: RecordRow[] = [];
    let noRecordDay = '';

    await step('HR picks two ordinary days of Hnin Ei Phyu from the records', async () => {
      await page.goto('/attendance/adjustments');
      await loaded(page);
      present = await daysOf(page, 'Present');
      expect(present.length, 'two present days without a pending request').toBeGreaterThan(1);
      // A past working weekday (Tuesday to Thursday, no holiday) after she joined, with no
      // attendance record and no pending request: first before her first record, else a gap
      // between her first record and last week.
      const id = await employeeId(page);
      const people = await api<Paged<{ employeeCode: string; joiningDate: string }>>(
        page,
        'GET',
        `/api/employees/query?search=${EMPLOYEE_CODE}&pageSize=5`,
      );
      const joined = people.json.items.find((e) => e.employeeCode === EMPLOYEE_CODE)!.joiningDate;
      const first = await api<Paged<RecordRow>>(
        page,
        'GET',
        `/api/attendance-records/query?employeeId=${id}&pageSize=1&sort=date:asc`,
      );
      const firstRecord = new Date(`${first.json.items[0].date}T00:00:00`);
      const lastWeek = addDays(startOfToday(), -7);
      const holidays = await api<{ date: string }[]>(
        page,
        'GET',
        `/api/holidays?dateFrom=${joined}&dateTo=${isoDate(lastWeek)}`,
      );
      const off = new Set((holidays.json ?? []).map((h) => h.date));
      const free = async (d: Date): Promise<boolean> => {
        const day = isoDate(d);
        if (![2, 3, 4].includes(d.getDay()) || day <= joined || off.has(day)) return false;
        const range = `employeeId=${id}&dateFrom=${day}&dateTo=${day}&pageSize=1`;
        const records = await api<Paged<RecordRow>>(
          page,
          'GET',
          `/api/attendance-records/query?${range}`,
        );
        const requests = await api<Paged<RequestRow>>(
          page,
          'GET',
          `/api/attendance-adjustments/query?${range}&status=Pending`,
        );
        return records.json.total === 0 && requests.json.total === 0;
      };
      const candidates: Date[] = [];
      for (let back = 1; back <= 60; back++) candidates.push(addDays(firstRecord, -back));
      for (let d = addDays(firstRecord, 1); d < lastWeek; d = addDays(d, 1)) candidates.push(d);
      for (const d of candidates) {
        if (await free(d)) {
          noRecordDay = isoDate(d);
          break;
        }
      }
      expect(noRecordDay, 'a past working day of hers without a record').not.toBe('');
    });

    await step('A request for tomorrow is refused: the date cannot be in the future', async () => {
      await openFormFor(page, 'Add adjustment');
      await dialog(page)
        .getByRole('textbox', { name: 'Date', exact: true })
        .fill(isoDate(addDays(new Date(), 1)));
      await dialog(page).getByLabel('Correct check-in').fill('09:00');
      await dialog(page).getByLabel('Correct check-out').fill('18:00');
      await dialog(page)
        .getByRole('textbox', { name: 'Reason', exact: true })
        .fill(`${RUN_ID} future`);
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      await expect(dialog(page).getByText('Date cannot be in the future.')).toBeVisible();
      await expect(dialog(page)).toBeVisible();
      expect(writes, 'nothing is sent for a future date').toEqual([]);
    });

    const missingDay = `${RUN_ID} missing day: forgot both punches`;
    await step(
      `A request for ${noRecordDay}, a day with no attendance record, needs both times`,
      async () => {
        const before = writes.length;
        await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(noRecordDay);
        await expect(dialog(page).locator('.recorded')).toHaveAttribute('data-state', 'none', {
          timeout: 15_000,
        });
        await expect(dialog(page).locator('.recorded')).toContainText(
          'No record: one is created on approval',
        );
        await dialog(page).getByLabel('Correct check-in').fill('09:00');
        await dialog(page).getByLabel('Correct check-out').fill('');
        await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(missingDay);
        await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
        await expect(
          dialog(page)
            .getByText(
              'A day without an attendance record needs both a check-in and a check-out time.',
            )
            .first(),
        ).toBeVisible();
        expect(writes.length, 'nothing is sent with only a check-in').toBe(before);
      },
    );

    await step(
      `With both times the request for ${noRecordDay} is saved as Pending, with no recorded times`,
      async () => {
        await dialog(page).getByLabel('Correct check-out').fill('18:00');
        await expect(dialog(page).locator('.effect-box')).toContainText(
          'Creates the attendance record',
        );
        await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
        await expect(page.getByText(/ADJ-\d{4} submitted for approval\./)).toBeVisible();
        const row = await searchRow(page, search, missingDay);
        await expect(row).toContainText('no check-in – no check-out');
        await expect(row).toContainText('09:00');
        await expect(row).toContainText('18:00');
        const id = await employeeId(page);
        const saved = await api<
          Paged<RequestRow & { currentCheckIn: string | null; currentCheckOut: string | null }>
        >(
          page,
          'GET',
          `/api/attendance-adjustments/query?employeeId=${id}&dateFrom=${noRecordDay}` +
            `&dateTo=${noRecordDay}&status=Pending&pageSize=5`,
        );
        const request = saved.json.items.find((r) => r.reason === missingDay)!;
        expect(request).toMatchObject({ currentCheckIn: null, currentCheckOut: null });
        // Withdrawn again, so the day stays without a record.
        await openDetails(page, row);
        await deleteFromDetails(page, row, /ADJ-\d{4} deleted\./);
        await expect(rows(page).filter({ hasText: missingDay })).toHaveCount(0);
      },
    );

    await step('A request that changes nothing is refused', async () => {
      const before = writes.length;
      // The corrected times start from the recorded ones: unchanged, the request changes nothing.
      await startAdjustment(page, present[0].date);
      await expect(dialog(page).getByLabel('Correct check-in')).toHaveValue(present[0].checkIn!);
      await dialog(page)
        .getByRole('textbox', { name: 'Reason', exact: true })
        .fill(`${RUN_ID} nothing`);
      await expect(dialog(page).getByText(/Nothing changes yet/)).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      await expect(dialog(page)).toBeVisible();
      expect(writes.length, 'nothing is sent for a request without a change').toBe(before);
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    const rejected = `${RUN_ID} reject: device log shows the recorded time`;
    await step(
      `HR files a request for ${present[0]?.date ?? 'a present day'} (check-out 19:30)`,
      async () => {
        await startAdjustment(page, present[0].date);
        await dialog(page).getByLabel('Correct check-out').fill('19:30');
        await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(rejected);
        await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
        await expect(page.getByText(/ADJ-\d{4} submitted for approval\./)).toBeVisible();
        const row = await searchRow(page, search, rejected);
        await expect(row.getByRole('button', { name: /^Reject ADJ-/ })).toBeVisible();
      },
    );

    await step('The approver tries to reject without a reason and is stopped', async () => {
      const row = await searchRow(page, search, rejected);
      await row.getByRole('button', { name: /^Reject ADJ-/ }).click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Reject', exact: true }).click();
      await expect(dialog(page).getByText('Add a reason so the employee knows why.')).toBeVisible();
    });

    await step('The approver rejects it with a reason; the record is unchanged', async () => {
      await dialog(page)
        .getByPlaceholder('Shown to the employee')
        .fill(`${RUN_ID} the device log confirms the recorded time`);
      await dialog(page).getByRole('button', { name: 'Reject', exact: true }).click();
      await expect(page.getByText(/ADJ-\d{4} for .* rejected\./).first()).toBeVisible();
      await statusTab(page, 'Rejected');
      await expect(await searchRow(page, search, rejected)).toContainText('Rejected');
      const record = await recordOf(page, EMPLOYEE_CODE, present[0].date);
      await expect(record).toContainText(present[0].checkOut!);
      await expect(record).not.toContainText('19:30');
    });

    const withdrawn = `${RUN_ID} withdraw: filed by mistake`;
    await step('HR files another request and withdraws it while it is pending', async () => {
      await page.goto('/attendance/adjustments');
      await startAdjustment(page, present[1].date);
      await dialog(page)
        .getByRole('group', { name: 'Day' })
        .getByRole('button', { name: 'Half day' })
        .click();
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(withdrawn);
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      await expect(page.getByText(/ADJ-\d{4} submitted for approval\./)).toBeVisible();
      const row = await searchRow(page, search, withdrawn);
      await openDetails(page, row);
      await expectActions(page, ['Approve', 'Reject', 'Delete'], ['Edit']);
      await deleteFromDetails(page, row, /ADJ-\d{4} deleted\./);
      await expect(rows(page).filter({ hasText: withdrawn })).toHaveCount(0);
    });
  },
);

// ATT-29, ATT-30, ATT-31, ATT-32, ATT-33
test(
  'ATT-RS-06: overtime is entered within limits, approved or rejected, one entry per day',
  flow(
    'ATT-RS-06',
    'Overtime is paid only after approval. HR enters the overtime an employee worked: it must ' +
      'last between 15 minutes and 12 hours (the limits of the default overtime policy; it may ' +
      'cross midnight), it may not overlap the shift, and an employee has at most ' +
      'one overtime entry per day, even when an earlier one was rejected. The approver approves ' +
      'one entry and rejects another with a reason. Decided entries stay as the record; only a ' +
      'pending entry can be deleted. The test uses days of 2024, a year no payroll period can ' +
      'cover any more, so the approved hours never reach a payslip.',
  ),
  async ({ page }) => {
    test.slow();
    const search = 'Search employee or reason';
    const days = pastWeekdays(2024);
    const used: string[] = [];
    const reasonBox = () => dialog(page).getByRole('textbox', { name: 'Reason', exact: true });

    /** Enters overtime on the first free day; returns the day. */
    async function enter(start: string, end: string, reason: string): Promise<string> {
      await openFormFor(page, 'Add overtime');
      await reasonBox().fill(reason);
      await dialog(page).getByLabel('Overtime start').fill(start);
      await dialog(page).getByLabel('Overtime end').fill(end);
      const created = page.getByText(/Overtime entry for .* added \(.*\)\./);
      const taken = dialog(page)
        .getByText(/already recorded/)
        .first();
      for (const day of days.filter((d) => !used.includes(d))) {
        used.push(day);
        await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(day);
        await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
        await expect(created.or(taken)).toBeVisible({ timeout: 15_000 });
        if (await created.isVisible()) return day;
      }
      throw new Error('No free day for overtime found in 2024.');
    }

    await step('HR opens Overtime', async () => {
      await page.goto('/attendance/overtime');
      await loaded(page);
    });

    await step('14 minutes of overtime is refused (minimum 15 minutes)', async () => {
      await openFormFor(page, 'Add overtime');
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(days[0]);
      await reasonBox().fill(`${RUN_ID} too short`);
      await dialog(page).getByLabel('Overtime start').fill('18:00');
      await dialog(page).getByLabel('Overtime end').fill('18:14');
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      await expect(
        dialog(page)
          .getByText(/between 15 minutes and 12 hours/)
          .first(),
      ).toBeVisible();
    });

    await step('12 hours and 1 minute across midnight is refused (maximum 12 hours)', async () => {
      await dialog(page).getByLabel('Overtime start').fill('22:00');
      await dialog(page).getByLabel('Overtime end').fill('10:01');
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      await expect(
        dialog(page)
          .getByText(/between 15 minutes and 12 hours/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    const boundary = `${RUN_ID} boundary 15 minutes`;
    await step('Exactly 15 minutes is accepted; the pending entry is then deleted', async () => {
      await enter('18:00', '18:15', boundary);
      const row = await searchRow(page, search, boundary);
      await expect(row).toContainText('18:00 – 18:15');
      await expect(row.getByRole('button', { name: /^Approve overtime for/ })).toBeVisible();
      await deleteFromDetails(page, row, /Overtime entry for .* deleted\./);
      await expect(rows(page).filter({ hasText: boundary })).toHaveCount(0);
    });

    const approved = `${RUN_ID} stock count after closing`;
    let approvedDay = '';
    await step(
      'HR enters 18:00–20:00 (2 hours) for Hnin Ei Phyu; it waits as Pending',
      async () => {
        approvedDay = await enter('18:00', '20:00', approved);
        const row = await searchRow(page, search, approved);
        await expect(row).toContainText('18:00 – 20:00');
        await expect(row).toContainText('2.0 h');
        await expect(row.getByRole('button', { name: /^Approve overtime for/ })).toBeVisible();
      },
    );

    await step('A second entry for the same employee and day is refused', async () => {
      await openFormFor(page, 'Add overtime');
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(approvedDay);
      await dialog(page).getByLabel('Overtime start').fill('18:00');
      await dialog(page).getByLabel('Overtime end').fill('19:00');
      await reasonBox().fill(`${RUN_ID} again`);
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      await expect(
        dialog(page)
          .getByText(/Overtime is already recorded for this employee on that date/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('The approver approves the 2 hours', async () => {
      await approveFromRow(
        page,
        await searchRow(page, search, approved),
        /^Approve overtime for/,
        new RegExp(`Overtime for ${PERSON} approved\\.`),
      );
      await statusTab(page, 'Approved');
      const row = await searchRow(page, search, approved);
      await expect(row).toContainText('Approved');
      await openDetails(page, row);
      await expectActions(page, ['Close'], ['Approve', 'Reject', 'Delete', 'Edit']);
    });

    const rejected = `${RUN_ID} weekend cleaning, not pre-approved`;
    let rejectedDay = '';
    await step(
      'HR enters 3 hours on another day; the approver must give a reason to reject',
      async () => {
        // From the shift end: overtime may not overlap the shift (09:00 to 18:00 on a weekday).
        rejectedDay = await enter('18:00', '21:00', rejected);
        const row = await searchRow(page, search, rejected);
        await row.getByRole('button', { name: /^Reject overtime for/ }).click();
        await dialogFocused(page);
        await dialog(page).getByRole('button', { name: 'Reject', exact: true }).click();
        await expect(
          dialog(page).getByText('Add a reason so the employee knows why.'),
        ).toBeVisible();
        await dialog(page)
          .getByPlaceholder('Shown to the employee')
          .fill(`${RUN_ID} not agreed in advance`);
        await dialog(page).getByRole('button', { name: 'Reject', exact: true }).click();
        await expect(page.getByText(`Overtime for ${PERSON} rejected.`).first()).toBeVisible();
        await statusTab(page, 'Rejected');
        await expect(await searchRow(page, search, rejected)).toContainText('Rejected');
      },
    );

    await step('The rejected day still blocks a new entry for that day', async () => {
      await openFormFor(page, 'Add overtime');
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(rejectedDay);
      await dialog(page).getByLabel('Overtime start').fill('18:00');
      await dialog(page).getByLabel('Overtime end').fill('19:00');
      await reasonBox().fill(`${RUN_ID} try again`);
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      await expect(
        dialog(page)
          .getByText(/Overtime is already recorded for this employee on that date/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });
  },
);

// ATT-19, ATT-20, ATT-35, exceptions
test(
  'ATT-RS-07: the dashboard adds up, and the records and exception lists filter correctly',
  flow(
    'ATT-RS-07',
    'Managers read attendance through the dashboard and the lists. For any working day the ' +
      'people expected at work (Scheduled) are exactly those who came (Present, Late or Half ' +
      'day), those absent and those on approved leave, and the attendance rate is the share of ' +
      'the people expected to check in (scheduled and not on leave) who came. The records list ' +
      'narrows to late arrivals, and the exception lists show late arrivals and early ' +
      'departures. Nothing is changed.',
  ),
  async ({ page }) => {
    const summary = page.getByRole('region', { name: 'Attendance summary' });
    /** The figure of a summary card (the first number: "12 / 14" is 12). */
    const value = async (kind: string) =>
      Number(
        /\d+/.exec(await summary.locator(`.kpi[data-kind="${kind}"] .kpi__value`).innerText())![0],
      );

    await step('HR opens the attendance dashboard for 19 November 2026', async () => {
      await page.goto('/attendance/overview');
      await loaded(page);
      const date = page.getByRole('textbox', { name: 'Date', exact: true });
      await date.fill('2026-11-19');
      await date.dispatchEvent('change');
      await expect(
        page.getByRole('button', { name: /^Choose date, Thu, 19 Nov 2026/ }),
      ).toBeVisible();
      await loaded(page);
      await expect(summary).toBeVisible();
      await expect(page.locator('.page[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
    });

    await step('Scheduled = checked in (present, late, half day) + absent + on leave', async () => {
      const scheduled = await value('scheduled');
      const checkedIn = await value('present');
      const absent = await value('absent');
      const onLeave = await value('leave');
      expect(scheduled).toBeGreaterThan(0);
      expect(checkedIn + absent + onLeave).toBe(scheduled);
      expect(await value('late')).toBeLessThanOrEqual(checkedIn);
      const expected = scheduled - onLeave;
      const rate = Math.round((checkedIn / expected) * 100);
      await expect(page.locator('.rate__value')).toHaveText(`${rate}%`);
      await expect(page.locator('.rate__sub')).toHaveText(
        `${checkedIn} of ${expected} expected checked in`,
      );
    });

    await step('The records list filtered to Late shows only late arrivals', async () => {
      await page.goto('/attendance/records');
      await listLoaded(page);
      await openSelect(page.getByRole('combobox', { name: 'Period' }));
      await page.getByRole('option', { name: 'Last 30 days', exact: true }).click();
      const late = page
        .getByRole('group', { name: 'Status' })
        .getByRole('button', { name: /^Late/ });
      await late.click();
      await expect(late).toHaveAttribute('aria-pressed', 'true');
      await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
      await expect(rows(page).filter({ hasNotText: 'Late' })).toHaveCount(0, { timeout: 15_000 });
    });

    await step('The exception lists show late arrivals and early departures', async () => {
      await page.goto('/attendance/exceptions');
      await expect(page.getByRole('tab', { name: /Late arrivals/, selected: true })).toBeVisible();
      await listLoaded(page);
      await expect(page.getByRole('columnheader', { name: 'Late by' })).toBeVisible();
      await expect(rows(page).filter({ hasNot: page.locator('.delay--late') })).toHaveCount(0);
      await page.getByRole('tab', { name: /Early departures/ }).click();
      await expect(page.getByRole('columnheader', { name: 'Early by' })).toBeVisible();
    });
  },
);

// ATT-47, ATT-40, ATT-43 (no Edit on a pending request)
test(
  'ATT-RS-09: Su Myat Noe cannot approve or reject her own adjustment or overtime',
  flow(
    'ATT-RS-09',
    'Nobody decides their own request (ATT-47, ATT-40). Su Myat Noe, the signed-in HR ' +
      'Administrator who may approve everyone else, files an attendance adjustment and an ' +
      'overtime entry for herself. Her own pending rows offer no Approve or Reject, and their ' +
      'details offer only Delete (a pending request is never edited). When she approves her own ' +
      'request anyway, the server refuses it: "You cannot decide your own request." Both ' +
      'requests stay Pending until she withdraws them after a confirmation. The overtime uses a ' +
      'day of 2024, which no payroll period can cover any more.',
  ),
  async ({ page }) => {
    test.slow();
    const search = 'Search employee or reason';
    const adjReason = `${RUN_ID} own request: forgot to check out`;
    const otReason = `${RUN_ID} own overtime: month-end processing`;
    let day: RecordRow | undefined;

    /** Approves her own pending request directly on the server, which must refuse it. */
    async function approveOwn(kind: string, reason: string) {
      const found = await api<Paged<RequestRow>>(
        page,
        'GET',
        `/api/${kind}/query?search=${encodeURIComponent(RUN_ID)}&pageSize=50`,
      );
      const request = found.json.items.find((r) => r.reason === reason);
      expect(request, 'her pending request').toBeTruthy();
      const answer = await api(page, 'POST', `/api/${kind}/${request!.id}/approve`, {
        rowVersion: request!.rowVersion,
      });
      expect(answer.status, `approving her own request is refused: ${answer.text}`).toBe(409);
      expect(answer.text).toContain('You cannot decide your own request.');
      const again = await api<Paged<RequestRow>>(
        page,
        'GET',
        `/api/${kind}/query?search=${encodeURIComponent(RUN_ID)}&pageSize=50`,
      );
      expect(again.json.items.find((r) => r.id === request!.id)?.status).toBe('Pending');
    }

    await step('Su Myat Noe picks a recent day of her own attendance record', async () => {
      await page.goto('/attendance/adjustments');
      await loaded(page);
      day = (await daysOf(page, 'Present', ME.code))[0] ?? (await daysOf(page, 'Late', ME.code))[0];
      expect(
        day,
        'a day of hers in the last 30 days with times and no pending request',
      ).toBeTruthy();
    });

    await step('She files an adjustment of her own check-out for that day', async () => {
      await startAdjustment(page, day!.date, 'found', ME.option);
      await dialog(page)
        .getByLabel('Correct check-out')
        .fill(day!.checkOut === '19:00' ? '19:10' : '19:00');
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(adjReason);
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      await expect(page.getByText(/ADJ-\d{4} submitted for approval\./)).toBeVisible();
    });

    await step(
      'Her own pending row offers no Approve or Reject; the details offer only Delete',
      async () => {
        const row = await searchRow(page, search, adjReason);
        await expect(row).toContainText('Pending');
        await expect(row.getByRole('button', { name: /^(Approve|Reject) ADJ-/ })).toHaveCount(0);
        await openDetails(page, row);
        await expectActions(page, ['Delete', 'Close'], ['Approve', 'Reject', 'Edit']);
      },
    );

    await step('The server refuses her approval of her own adjustment; it stays Pending', () =>
      approveOwn('attendance-adjustments', adjReason),
    );

    await step('She withdraws her adjustment after confirming', async () => {
      const row = await searchRow(page, search, adjReason);
      await deleteFromDetails(page, row, /ADJ-\d{4} deleted\./);
      await expect(rows(page).filter({ hasText: adjReason })).toHaveCount(0);
    });

    await step(
      'She enters one hour of overtime for herself (18:00–19:00 on a 2024 weekday)',
      async () => {
        await page.goto('/attendance/overtime');
        await loaded(page);
        const [free] = await freeOvertimeDays(page, ME.code, [2, 3, 4]);
        await openFormFor(page, 'Add overtime', ME.option);
        await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(free);
        await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(otReason);
        await dialog(page).getByLabel('Overtime start').fill('18:00');
        await dialog(page).getByLabel('Overtime end').fill('19:00');
        await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
        await expect(page.getByText(/Overtime entry for .* added \(.*\)\./)).toBeVisible({
          timeout: 15_000,
        });
      },
    );

    await step(
      'Her own overtime row offers no Approve or Reject; the details offer only Delete',
      async () => {
        const row = await searchRow(page, search, otReason);
        await expect(row).toContainText('Pending');
        await expect(row.getByRole('button', { name: /^(Approve|Reject) overtime/ })).toHaveCount(
          0,
        );
        await openDetails(page, row);
        await expectActions(page, ['Delete', 'Close'], ['Approve', 'Reject', 'Edit']);
      },
    );

    await step('The server refuses her approval of her own overtime; it stays Pending', () =>
      approveOwn('overtime-records', otReason),
    );

    await step('She withdraws her overtime entry after confirming', async () => {
      const row = await searchRow(page, search, otReason);
      await deleteFromDetails(page, row, /Overtime entry for .* deleted\./);
      await expect(rows(page).filter({ hasText: otReason })).toHaveCount(0);
    });
  },
);

// ATT-72 (undo an adjustment approval), withdraw a pending request
test(
  'ATT-RS-10: an approval undone within its message is never sent; the record stays as it was',
  flow(
    'ATT-RS-10',
    'An approver who approves an adjustment by mistake can take it back with Undo while the ' +
      'message is shown (ATT-72). The approval is sent to the server only when that window has ' +
      'passed, so after Undo nothing is sent: the request is Pending again and the attendance ' +
      'record keeps its times. HR then withdraws the request after a confirmation.',
  ),
  async ({ page }) => {
    test.slow();
    const search = 'Search employee or reason';
    const reason = `${RUN_ID} undo: approved by mistake`;
    const sent = decisionsSent(page);
    let day: RecordRow | undefined;
    let adj = '';

    await step("HR files an adjustment of Hnin Ei Phyu's check-out for a recent day", async () => {
      await page.goto('/attendance/adjustments');
      await loaded(page);
      [day] = await daysOf(page, 'Present');
      expect(day, 'a present day in the last 30 days with no pending request').toBeTruthy();
      await startAdjustment(page, day!.date);
      await dialog(page)
        .getByLabel('Correct check-out')
        .fill(day!.checkOut === '19:45' ? '19:50' : '19:45');
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
      await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
      const created = page.getByText(/ADJ-\d{4} submitted for approval\./);
      await expect(created).toBeVisible();
      adj = /ADJ-\d{4}/.exec(await created.innerText())![0];
    });

    await step('The approver approves it and presses Undo in the message', async () => {
      const row = await searchRow(page, search, reason);
      await row.getByRole('button', { name: new RegExp(`^Approve ${adj} for`) }).click();
      await expect(
        page.getByText(`${adj} for ${PERSON} approved and applied.`).first(),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(
        page.getByText(`Approval of ${adj} undone. It is pending again.`).first(),
      ).toBeVisible();
      await expect(
        row.getByRole('button', { name: new RegExp(`^Approve ${adj} for`) }),
      ).toBeVisible();
    });

    await step('Nothing was sent: the request is still Pending on the server', async () => {
      await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 20_000 });
      expect(sent, 'no approve or reject command was sent').toEqual([]);
      const found = await api<Paged<RequestRow>>(
        page,
        'GET',
        `/api/attendance-adjustments/query?search=${encodeURIComponent(RUN_ID)}&pageSize=50`,
      );
      expect(found.json.items.find((r) => r.reason === reason)?.status).toBe('Pending');
    });

    await step('The attendance record keeps its recorded times', async () => {
      const record = await recordOf(page, EMPLOYEE_CODE, day!.date);
      await expect(record).toContainText(day!.checkIn!);
      await expect(record).toContainText(day!.checkOut!);
    });

    await step('HR withdraws the request after confirming', async () => {
      await page.goto('/attendance/adjustments');
      const row = await searchRow(page, search, reason);
      await deleteFromDetails(page, row, `${adj} deleted.`);
      await expect(rows(page).filter({ hasText: reason })).toHaveCount(0);
      expect(sent, 'still no decision was sent').toEqual([]);
    });
  },
);

// ATT-74, ATT-70, ATT-68
test(
  'ATT-RS-11: overtime may not overlap the shift; on a rest day it may, and an approval can be undone',
  flow(
    'ATT-RS-11',
    'Overtime is time worked outside the shift (ATT-74). For Hnin Ei Phyu, on the General Shift ' +
      '(09:00 to 18:00, Monday to Friday), the server refuses overtime on a working day that ' +
      'starts before the shift ends (17:00 to 19:00) or that runs into the next working day ' +
      'shift (22:00 to 09:30). A Saturday is a rest day with no shift to overlap, so 10:00 to ' +
      '12:00 is accepted. The form shows the shift end and a live total (ATT-70). The approver ' +
      'approves the entry and takes it back with Undo: nothing is sent and it stays Pending ' +
      '(ATT-68). HR then deletes the pending entry after a confirmation. The days are in 2024, ' +
      'which no payroll period can cover any more.',
  ),
  async ({ page }) => {
    test.slow();
    const search = 'Search employee or reason';
    const reason = `${RUN_ID} overlap check`;
    const weekendReason = `${RUN_ID} Saturday stock count`;
    const overlap = 'Overtime cannot overlap the shift (09:00 to 18:00).';
    const sent = decisionsSent(page);
    let weekday = '';
    let saturday = '';
    const created = () =>
      page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' &&
          /^\/api\/overtime-records\/?$/.test(new URL(r.url()).pathname),
        { timeout: 15_000 },
      );

    await step('HR opens Add overtime for Hnin Ei Phyu on a 2024 weekday', async () => {
      await page.goto('/attendance/overtime');
      await loaded(page);
      [weekday] = await freeOvertimeDays(page, EMPLOYEE_CODE, [2, 3, 4]);
      [saturday] = await freeOvertimeDays(page, EMPLOYEE_CODE, [6]);
      expect(weekday && saturday, 'free days in 2024').toBeTruthy();
      await openFormFor(page, 'Add overtime');
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(weekday);
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
    });

    await step('The form shows her shift end and a live total (18:00–19:42 is 1.7 h)', async () => {
      await expect(dialog(page)).toContainText('Shift ends at 18:00');
      await dialog(page).getByLabel('Overtime start').fill('18:00');
      await dialog(page).getByLabel('Overtime end').fill('19:42');
      await expect(dialog(page)).toContainText('1.7 h of overtime');
    });

    await step('17:00–19:00 starts inside the shift and the server refuses it', async () => {
      await dialog(page).getByLabel('Overtime start').fill('17:00');
      await dialog(page).getByLabel('Overtime end').fill('19:00');
      const answer = created();
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      expect((await answer).status(), 'refused by the server').toBe(400);
      await expect(dialog(page).getByText(overlap).first()).toBeVisible();
    });

    await step('22:00–09:30 runs into the next working day shift and is refused', async () => {
      await dialog(page).getByLabel('Overtime start').fill('22:00');
      await dialog(page).getByLabel('Overtime end').fill('09:30');
      await expect(dialog(page)).toContainText('(ends next day)');
      const answer = created();
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      expect((await answer).status(), 'refused by the server').toBe(400);
      await expect(dialog(page).getByText(overlap).first()).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('On a 2024 Saturday, a rest day, 10:00–12:00 is accepted', async () => {
      await openFormFor(page, 'Add overtime');
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(saturday);
      await dialog(page).getByRole('textbox', { name: 'Reason', exact: true }).fill(weekendReason);
      await dialog(page).getByLabel('Overtime start').fill('10:00');
      await dialog(page).getByLabel('Overtime end').fill('12:00');
      const answer = created();
      await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
      expect((await answer).ok(), 'accepted by the server').toBe(true);
      await expect(page.getByText(/Overtime entry for .* added \(.*\)\./)).toBeVisible();
      const row = await searchRow(page, search, weekendReason);
      await expect(row).toContainText('10:00 – 12:00');
      await expect(row).toContainText('2.0 h');
    });

    await step('The approver approves it and presses Undo: it is Pending again', async () => {
      const row = await searchRow(page, search, weekendReason);
      await row.getByRole('button', { name: /^Approve overtime for/ }).click();
      await expect(page.getByText(`Overtime for ${PERSON} approved.`).first()).toBeVisible();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(
        page.getByText(`Approval for ${PERSON} undone. It is pending again.`).first(),
      ).toBeVisible();
      await expect(row.getByRole('button', { name: /^Approve overtime for/ })).toBeVisible();
      await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 20_000 });
      expect(sent, 'no approve or reject command was sent').toEqual([]);
      const found = await api<Paged<RequestRow>>(
        page,
        'GET',
        `/api/overtime-records/query?search=${encodeURIComponent(RUN_ID)}&pageSize=50`,
      );
      expect(found.json.items.find((r) => r.reason === weekendReason)?.status).toBe('Pending');
    });

    await step('HR deletes the pending entry after confirming', async () => {
      const row = await searchRow(page, search, weekendReason);
      await deleteFromDetails(page, row, /Overtime entry for .* deleted\./);
      await expect(rows(page).filter({ hasText: weekendReason })).toHaveCount(0);
    });
  },
);

// ATT-58, ATT-56, ATT-54, ATT-63, ATT-62, ATT-59 (b)
test(
  'ATT-RS-12: HR schedules a shift move for next week, sees it on the roster, then cancels it',
  flow(
    'ATT-RS-12',
    'HR can move an employee to another shift from a later date. Choosing the shift she is ' +
      'already on changes nothing (ATT-58), and a start date in the past is refused by the ' +
      'server (ATT-56). With a start a week ahead she stays on her current shift; the list ' +
      'announces "Moves to ..." (ATT-54) and the weekly roster switches to the new shift on the ' +
      'start date (ATT-63). A shift that a scheduled move names cannot be deleted, although ' +
      'nobody works on it yet (ATT-62). Assigning her current shift again cancels the move and ' +
      'changes nothing else (ATT-59); then the unused shift can be deleted.',
  ),
  async ({ page }) => {
    test.slow();
    const bar = page.getByRole('region', { name: 'Assign shift to selected employees' });
    const startsOn = page.getByRole('textbox', { name: 'Starts on' });
    const start = addDays(startOfToday(), 7);
    const typed = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    const general = /^General Shift · /;
    const early = `${MOVE_SHIFT.name} · 06:00–14:00`;
    const assignment = () =>
      page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' &&
          new URL(r.url()).pathname === '/api/employees/shift-assignments',
        { timeout: 15_000 },
      );
    const her = () => searchRow(page, 'Search name or code', EMPLOYEE_CODE);
    const chooseShift = async (option: string | RegExp) => {
      await openSelect(bar.getByRole('combobox', { name: 'Assign shift' }));
      await page.getByRole('option', { name: option }).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
    };
    let since = '';

    await step(`HR creates "${MOVE_SHIFT.name}", 06:00–14:00, every day of the week`, () =>
      createShift(page, {
        ...MOVE_SHIFT,
        start: '06:00',
        end: '14:00',
        toggleDays: ['Saturday', 'Sunday'],
      }),
    );

    await step('Choosing the General Shift she is already on changes nothing', async () => {
      await page.goto('/attendance/shift-assignment');
      const row = await her();
      await expect(row).toContainText('General Shift');
      await expect(row).not.toContainText('Moves to');
      since = (await row.locator('.since').innerText()).trim();
      await row.getByRole('checkbox').check();
      await expect(bar).toContainText('1 employee selected');
      await chooseShift(general);
      await expect(bar).toContainText('1 skipped, already on it');
      await expect(bar.getByRole('button', { name: 'Assign to 0 employees' })).toBeDisabled();
    });

    await step('A start date in the past (yesterday) is refused by the server', async () => {
      await chooseShift(early);
      await expect(bar).toContainText('Now: 1 on General Shift');
      await startsOn.fill(typed(addDays(startOfToday(), -1)));
      await startsOn.press('Tab');
      const answer = assignment();
      await bar.getByRole('button', { name: 'Assign to 1 employee' }).click();
      expect((await answer).status(), 'refused by the server').toBe(400);
      await expect(bar.getByRole('alert')).toHaveText('The start date cannot be before today.');
      await expect(bar).toContainText('1 employee selected');
      const row = await her();
      await expect(row).not.toContainText('Moves to');
      await expect(row).not.toContainText('Updated');
    });

    await step('HR moves her to the new shift from a week ahead', async () => {
      await startsOn.fill(typed(start));
      await startsOn.press('Tab');
      await expect(bar.getByRole('alert')).toHaveCount(0);
      const answer = assignment();
      await bar.getByRole('button', { name: 'Assign to 1 employee' }).click();
      expect((await answer).ok(), 'the move is accepted').toBe(true);
      await expect(
        page.getByText(`1 employee moves to ${MOVE_SHIFT.name} from `).first(),
      ).toBeVisible();
      await expect(bar).toHaveCount(0);
      const row = await her();
      await expect(row).toContainText('General Shift');
      await expect(row).toContainText(new RegExp(`Moves to ${MOVE_SHIFT.name} on \\S`));
      await expect(row).toContainText('Updated');
    });

    await step(
      'Work Schedules for next week switches to the new shift on the start date',
      async () => {
        await page.goto('/attendance/schedules');
        await loaded(page);
        const label = page.locator('.week-label');
        await expect(label).not.toBeEmpty();
        const thisWeek = await label.innerText();
        await page.getByRole('button', { name: 'Next week' }).click();
        await expect(label).not.toHaveText(thisWeek);
        await loaded(page);
        await page.getByRole('searchbox', { name: 'Search employee' }).fill(PERSON);
        const row = page
          .getByRole('region', { name: 'Weekly schedule' })
          .locator('tr.person-row')
          .filter({ hasText: PERSON });
        await expect(row).toHaveCount(1, { timeout: 15_000 });
        await expect(row).toContainText(MOVE_SHIFT.name);
        const cells = row.locator('td .cell');
        await expect(cells).toHaveCount(7);
        const first = (start.getDay() + 6) % 7;
        for (let i = 0; i < 7; i++) {
          const cell = cells.nth(i);
          const kind = await cell.getAttribute('data-kind');
          // A holiday or approved leave takes the day whatever the shift.
          if (kind === 'Holiday' || kind === 'Leave') continue;
          if (i >= first) {
            expect(kind, `day ${i + 1} of the week is on the new shift`).toBe('Shift');
            await expect(cell.locator('.cell__main')).toHaveText('06:00 – 14:00');
          } else {
            await expect(cell.locator('.cell__main')).not.toHaveText('06:00 – 14:00');
          }
        }
      },
    );

    await step('HR tries to delete the shift the scheduled move names: refused', async () => {
      await page.goto('/attendance/shifts');
      await openDetails(page, await searchRow(page, 'Search by code or name', MOVE_SHIFT.code));
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(alertDialog(page)).toContainText('permanently removed');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(
        page.getByText(/cannot be deleted because it is used by 1 shift assignment/).first(),
      ).toBeVisible();
    });

    await step('HR assigns her current General Shift again: the move is cancelled', async () => {
      await page.goto('/attendance/shift-assignment');
      const row = await her();
      await row.getByRole('checkbox').check();
      await chooseShift(general);
      await expect(bar).toContainText('Now: 1 on General Shift');
      await expect(bar).not.toContainText('skipped');
      const answer = assignment();
      await bar.getByRole('button', { name: 'Assign to 1 employee' }).click();
      expect((await answer).ok(), 'the cancellation is accepted').toBe(true);
      await expect(page.getByText('1 scheduled move cancelled').first()).toBeVisible();
      const after = await her();
      await expect(after).toContainText('General Shift');
      await expect(after).not.toContainText('Moves to');
      await expect(after.locator('.since')).toHaveText(since);
    });

    await step('Clean-up: the shift nobody uses any more is deleted after confirming', async () => {
      await page.goto('/attendance/shifts');
      await deleteFromDetails(
        page,
        await searchRow(page, 'Search by code or name', MOVE_SHIFT.code),
        `Shift "${MOVE_SHIFT.name}" deleted.`,
      );
    });
  },
);

// ATT-77, ATT-82, ATT-85
test(
  'ATT-RS-14: under Monitor a punch outside the radius is accepted and logged as Outside',
  flow(
    'ATT-RS-14',
    'Monitor is the trial mode of the location check: positions are checked and logged, and ' +
      "nobody is refused. HR sets Su Myat Noe's own branch to Monitor at a fictional site at sea " +
      '(150 m). She makes the next punch her day allows (normally the check-out after ATT-RS-03) ' +
      'from Check In / Out with the browser 1.1 km away. The punch is accepted as usual, and HR ' +
      'sees it in the Location log as "Outside", accepted, with the closest site, the distance ' +
      'and the accuracy. A punch cannot be undone, so the test punches only while she has one ' +
      'left today. Then HR puts the branch back exactly as it was.',
  ),
  async ({ page }) => {
    test.slow();
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation(FAR);
    const punch = page.locator('button.big');
    let hqId = 0;
    let me = 0;

    await step("HR notes the location settings of Su Myat Noe's own branch", async () => {
      await page.goto('/attendance/overview');
      await loaded(page);
      hqId = (await rememberHeadOffice(page)).id;
      me = (await api<{ employeeId: number }>(page, 'GET', '/api/auth/me')).json.employeeId;
    });

    await step(`HR turns the check of ${HQ.name} to Monitor at a fictional site, 150 m`, () =>
      setLocationCheck(page, hqId, {
        geofenceMode: 'Monitor',
        ...SITE,
        geofenceRadiusMeters: RADIUS,
      }),
    );

    await step('Her punch policy is Monitor: web check-in stays allowed', async () => {
      const policy = await api(page, 'GET', '/api/attendance/punch-location-policy');
      expect(policy.json).toEqual({
        mode: 'Monitor',
        webCheckInAllowed: true,
        maxAccuracyMeters: 100,
        sites: [{ name: HQ.name, radiusMeters: RADIUS }],
      });
    });

    await step('Su Myat Noe opens Check In / Out: it says her location is recorded', async () => {
      await page.goto('/attendance/check-in');
      await loaded(page);
      await expect(
        page
          .getByRole('note')
          .filter({ hasText: 'Your branch records your location when you check in and out.' }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(punch).not.toHaveText(/Saving/);
      await dayShown(page);
    });

    const label = await punch.innerText();
    const kind = /Check out/.test(label) ? 'CheckOut' : /Check in/.test(label) ? 'CheckIn' : null;
    if (kind) {
      const logBefore = await newestLocation(page, me);
      const words = kind === 'CheckOut' ? 'checked out' : 'checked in';

      await step(`She punches 1.1 km from the site: accepted, nobody is refused`, async () => {
        await expect(punch).toBeEnabled();
        await punch.click();
        await expect(
          page.getByText(new RegExp(`${ME.name} ${words} at \\d{2}:\\d{2}`)).first(),
        ).toBeVisible({ timeout: 15_000 });
        await expect(punch).toHaveText(kind === 'CheckOut' ? /Done for today/ : /Check out/);
      });

      await step(
        'The punch is logged as Outside, with the site, distance and accuracy',
        async () => {
          expect(metresFromSite(FAR)).toBe(1112);
          const log = await newestLocation(page, me);
          expect(log.total, 'one new location row').toBe(logBefore.total + 1);
          expect(log.newest).toMatchObject({
            employeeCode: ME.code,
            kind,
            channel: 'Web',
            verdict: 'Outside',
            accepted: true,
            branchName: HQ.name,
            distanceMeters: 1112,
            accuracyMeters: 10,
            latitude: FAR.latitude,
            longitude: FAR.longitude,
          });

          await step('HR finds it in the Location log under "Outside", not refused', async () => {
            const when = await shownWhen(page, log.newest!.attemptedAtUtc);
            const row = await locationLog(page, 'Outside');
            await expect(row).toContainText(when);
            await expect(row).toContainText(ME.name);
            await expect(row).toContainText(kind === 'CheckOut' ? 'Check out' : 'Check in');
            await expect(row).toContainText('Web');
            await expect(row).toContainText(HQ.name);
            await expect(row).toContainText('1112 m away');
            await expect(row).toContainText('±10 m');
            await expect(row).not.toContainText('Refused');
          });
        },
      );
    } else {
      await step('She has no punch left today, so nothing is punched or logged', async () => {
        await expect(punch).toHaveText(/Done for today|On leave today/);
        await expect(punch).toBeDisabled();
      });
    }

    await step(`HR puts the location settings of ${HQ.name} back as they were`, () =>
      restoreHeadOffice(page),
    );
  },
);

// ATT-78, ATT-79
test(
  'ATT-RS-15: the branch location fields are checked; a change is discarded only after confirming',
  flow(
    'ATT-RS-15',
    'HR edits the "Attendance location" of Yangon Head Office. With the check on, latitude and ' +
      'longitude are both required (and one without the other never), and the allowed radius ' +
      'is a whole number of metres from 30 to 5,000. The form shows each problem and sends ' +
      'nothing. Cancel asks before throwing the changes away: Keep editing keeps them, Discard ' +
      'changes leaves the branch as it was. The server refuses the same values when they are ' +
      'sent directly, and the branch does not change (same row version).',
  ),
  async ({ page }) => {
    const form = page.locator('form.edit');
    const box = (key: string) => form.locator(`app-form-field[data-field="${key}"]`);
    const saveBar = page.getByRole('region', { name: 'Save' });
    const radius = form.getByLabel('Allowed radius (metres)');
    const updates: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'PUT' && new URL(r.url()).pathname.startsWith('/api/branches/')) {
        updates.push(r.url());
      }
    });
    let hq = {} as BranchRow;

    await step(`HR opens the edit page of ${HQ.name}`, async () => {
      await page.goto('/organization/branches');
      await listLoaded(page);
      hq = await rememberHeadOffice(page);
      await page.goto(`/organization/branches/${hq.id}/edit`);
      await expect(saveBar).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('heading', { name: 'Attendance location' })).toBeVisible();
    });

    await step(
      'She turns the check to Monitor without coordinates: both are required',
      async () => {
        await form.getByLabel('Latitude').fill('');
        await form.getByLabel('Longitude').fill('');
        await openSelect(form.getByRole('combobox', { name: 'Location check' }));
        await page.getByRole('option', { name: 'Monitor', exact: true }).click();
        await expect(page.getByRole('listbox')).toHaveCount(0);
        // Formerly an app bug (found and fixed 2026-12-03): the shared form field ignored `hintFor`,
        // so the hint per mode never showed. Soft, so the rest of the form rules are still checked.
        await expect
          .soft(box('geofenceMode'), 'the hint of the chosen mode')
          .toContainText('Positions are logged; nobody is refused');
        await saveBar.getByRole('button', { name: 'Save changes' }).click();
        await expect(box('latitude')).toContainText('Required for the location check');
        await expect(box('longitude')).toContainText('Required for the location check');
      },
    );

    await step('With the latitude only, the longitude is still required', async () => {
      await form.getByLabel('Latitude').fill(String(SITE.latitude));
      await expect(box('latitude')).not.toContainText('Required for the location check');
      await expect(box('longitude')).toContainText('Required for the location check');
    });

    await step('The radius must be a whole number of metres from 30 to 5,000', async () => {
      for (const value of ['20', '5001']) {
        await radius.fill(value);
        await expect(box('geofenceRadiusMeters')).toContainText(
          'Allowed radius (metres) must be between 30 and 5000.',
        );
      }
      await radius.fill('30.5');
      await expect(box('geofenceRadiusMeters')).toContainText('Use a whole number');
      await radius.fill('5001');
      await saveBar.getByRole('button', { name: 'Save changes' }).click();
      await expect(saveBar).toContainText('2 fields need your attention');
      expect(updates, 'nothing is sent').toEqual([]);
    });

    await step('Cancel asks first; Keep editing keeps what she typed', async () => {
      await saveBar.getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
      await alertDialog(page).getByRole('button', { name: 'Keep editing' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/edit$/);
      await expect(radius).toHaveValue('5001');
    });

    await step('Discard changes leaves without saving: the branch is as it was', async () => {
      await saveBar.getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).toHaveURL(new RegExp(`/organization/branches/${hq.id}$`));
      await expect(branchDetail(page, 'Attendance location check')).toHaveText(
        checkText(geofenceOf(hq)),
      );
      const now = await headOffice(page);
      expect(now.rowVersion, 'not saved').toBe(hq.rowVersion);
      expect(updates, 'nothing is sent').toEqual([]);
    });

    await step('The server refuses the same rules sent directly; nothing changes', async () => {
      const kept = geofenceOf(hq);
      const refusals: [Geofence, string][] = [
        [{ ...kept, geofenceRadiusMeters: 10 }, 'Radius must be between 30 and 5000 metres.'],
        [
          { ...kept, geofenceMode: 'Off', latitude: SITE.latitude, longitude: null },
          'Longitude is required.',
        ],
        [
          { ...kept, geofenceMode: 'Off', latitude: 95, longitude: SITE.longitude },
          'Latitude must be between -90 and 90.',
        ],
      ];
      for (const [values, message] of refusals) {
        const answer = await api(page, 'PUT', `/api/branches/${hq.id}`, branchUpdate(hq, values));
        expect(answer.status, answer.text).toBe(400);
        expect(answer.text).toContain(message);
      }
      const now = await headOffice(page);
      expect(now.rowVersion, 'not saved').toBe(hq.rowVersion);
      expect(geofenceOf(now)).toEqual(geofenceOf(hq));
    });
  },
);
