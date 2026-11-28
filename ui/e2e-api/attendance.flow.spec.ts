import { Browser, expect, Locator, Page, test } from '@playwright/test';
import { closeFilters, openFilters } from '../e2e/filters';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  flow,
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
 * A safety net (afterAll) deletes this run's shifts, holiday, new hire and pending requests if a
 * test stopped half-way.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 9. In API mode the server stamps punches
 * and decides "today" in Asia/Yangon, so `page.clock` has no effect here.
 */

const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const EMPLOYEE_CODE = 'EMP006';
/** Six characters of the run id, for codes with a short maximum length (shift code: 10). */
const SHORT = RUN_ID.slice(-6);
const DAY_SHIFT = { code: `D-${SHORT}`, name: `RS Day Shift ${SHORT}` };
const NIGHT_SHIFT = { code: `N-${SHORT}`, name: `RS Night Shift ${SHORT}` };
const CREW_SHIFT = { code: `W-${SHORT}`, name: `RS Weekend Crew ${SHORT}` };
const HIRE = {
  code: `AT-${SHORT}`,
  first: 'Fictional',
  last: `Worker ${SHORT}`,
  get name() {
    return `${this.first} ${this.last}`;
  },
};
const HOLIDAY = `RS Test Holiday ${RUN_ID}`;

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

/** Monday of the current week (the Work Schedules page starts its weeks on Monday). */
function mondayOfThisWeek(): Date {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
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
 * from the browser). Used only to look up test data and for the clean-up safety net; every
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

/** Chooses an option in one of the list's filters (inside the filter popup). */
async function filterBy(page: Page, name: string, option: string) {
  await openFilters(page);
  await openSelect(page.getByRole('dialog', { name: 'Filters' }).getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: true }).click();
  await closeFilters(page);
}

/** Opens Attendance Records narrowed to one employee and one day; returns that day's row. */
async function recordOf(page: Page, code: string, date: string): Promise<Locator> {
  await page.goto('/attendance/records');
  await listLoaded(page);
  await openFilters(page);
  const popup = page.getByRole('dialog', { name: 'Filters' });
  await popup.getByLabel('From', { exact: true }).fill(date);
  await popup.getByLabel('To', { exact: true }).fill(date);
  await closeFilters(page);
  return searchRow(page, /Search by employee name or code/, code);
}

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

interface ShiftInput {
  code: string;
  name: string;
  start: string;
  end: string;
  night?: boolean;
  /** Days to add to or remove from the default Monday–Friday. */
  toggleDays?: string[];
}

/** Fills the shift form in the open dialog. */
async function fillShift(page: Page, s: ShiftInput) {
  await dialog(page).getByLabel('Shift code').fill(s.code);
  await dialog(page).getByLabel('Shift name').fill(s.name);
  await dialog(page).getByLabel('Start time').fill(s.start);
  await dialog(page).getByLabel('End time').fill(s.end);
  if (s.night)
    await dialog(page)
      .getByRole('switch', { name: /Night shift/ })
      .click();
  if (s.toggleDays?.length) {
    await openSelect(dialog(page).getByRole('combobox', { name: 'Working days' }));
    for (const day of s.toggleDays) await page.getByRole('option', { name: day }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
  }
}

async function createShift(page: Page, s: ShiftInput) {
  await page.goto('/attendance/shifts');
  await openDialog(page, 'Add shift');
  await fillShift(page, s);
  await dialog(page).getByRole('button', { name: 'Create shift' }).click();
  await expect(page.getByText(`Shift "${s.name}" created successfully.`)).toBeVisible();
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
    const ours = [DAY_SHIFT.code, NIGHT_SHIFT.code, CREW_SHIFT.code];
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
// Tests
// ---------------------------------------------------------------------------------------------

// ATT-01, ATT-02, ATT-03, ATT-04, ATT-05, ATT-08
test(
  'ATT-RS-01: HR sets up a day shift and a night shift; the shift rules are enforced',
  flow(
    'Before anyone can clock in, HR defines working hours as shifts: start and end time, an ' +
      'unpaid break, a grace period for late arrivals and the working days. A day shift must end ' +
      'after it starts (only a night shift may end the next morning), it needs at least one ' +
      'working day, and its code must be unique. A shift that employees work on cannot be ' +
      'deleted, while an unused one can.',
  ),
  async ({ page }) => {
    test.slow();
    await step('HR opens Shift management and sees the existing General Shift', async () => {
      await page.goto('/attendance/shifts');
      const general = await searchRow(page, /Search by code or name/, 'General Shift');
      await expect(general).toContainText('09:00 – 18:00');
      await expect(general).toContainText('Mon–Fri');
    });

    await step('HR enters a day shift that ends before it starts and is stopped', async () => {
      await openDialog(page, 'Add shift');
      await fillShift(page, { ...DAY_SHIFT, start: '18:00', end: '09:00' });
      await dialog(page).getByLabel('Shift name').click();
      await expect(
        dialog(page).getByText(
          'End time must be after the start time, or mark the shift as a night shift.',
        ),
      ).toBeVisible();
    });

    await step('HR removes every working day and the form asks for at least one', async () => {
      await dialog(page).getByLabel('End time').fill('16:00');
      await fillShift(page, {
        ...DAY_SHIFT,
        start: '08:00',
        end: '16:00',
        toggleDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      });
      await dialog(page).getByRole('button', { name: 'Create shift' }).click();
      await expect(dialog(page).getByText('Working days is required.')).toBeVisible();
      await expect(dialog(page)).toBeVisible();
    });

    await step('HR reuses the code of the General Shift and the system refuses it', async () => {
      await openSelect(dialog(page).getByRole('combobox', { name: 'Working days' }));
      for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) {
        await page.getByRole('option', { name: day }).click();
      }
      await page.keyboard.press('Escape');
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
        await dialog(page).getByLabel('Late grace period (minutes)').fill('10');
        await dialog(page).getByLabel('Unpaid break (minutes)').fill('60');
        await dialog(page).getByRole('button', { name: 'Create shift' }).click();
        await expect(
          page.getByText(`Shift "${DAY_SHIFT.name}" created successfully.`),
        ).toBeVisible();
        const row = await searchRow(page, /Search by code or name/, DAY_SHIFT.code);
        await expect(row).toContainText('08:00 – 16:00');
        await expect(row).toContainText('Mon–Fri');
      },
    );

    await step('HR creates a night shift 22:00–06:00 that ends the next morning', async () => {
      await openDialog(page, 'Add shift');
      await fillShift(page, { ...NIGHT_SHIFT, start: '22:00', end: '06:00', night: true });
      await expect(dialog(page).getByText(/End time must be after the start time/)).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Create shift' }).click();
      await expect(
        page.getByText(`Shift "${NIGHT_SHIFT.name}" created successfully.`),
      ).toBeVisible();
      const row = await searchRow(page, /Search by code or name/, NIGHT_SHIFT.code);
      await expect(row).toContainText('22:00 – 06:00 (+1 day)');
    });

    await step('HR changes the grace period; the shift code cannot be changed', async () => {
      const row = await searchRow(page, /Search by code or name/, DAY_SHIFT.code);
      await rowMenu(row, 'Edit');
      await dialogFocused(page);
      await expect(dialog(page).getByLabel('Shift code')).toBeDisabled();
      await dialog(page).getByLabel('Late grace period (minutes)').fill('15');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(`Shift "${DAY_SHIFT.name}" updated successfully.`)).toBeVisible();
    });

    await step('HR tries to delete the General Shift that employees work on: refused', async () => {
      const general = await searchRow(page, /Search by code or name/, 'General Shift');
      await rowMenu(general, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(/cannot be deleted because it is used by/)).toBeVisible();
      await expect(general).toBeVisible();
    });

    await step('HR deletes the two unused test shifts after confirming', async () => {
      await deleteRow(
        page,
        await searchRow(page, /Search by code or name/, NIGHT_SHIFT.code),
        `Shift "${NIGHT_SHIFT.name}" deleted.`,
      );
      await deleteRow(
        page,
        await searchRow(page, /Search by code or name/, DAY_SHIFT.code),
        `Shift "${DAY_SHIFT.name}" deleted.`,
      );
      await page.getByRole('searchbox', { name: /Search by code or name/ }).fill(SHORT);
      await expect(rows(page).filter({ hasText: SHORT })).toHaveCount(0);
    });
  },
);

// ATT-06, ATT-09, ATT-10, ATT-37, ATT-38, ATT-41, ATT-08 (own data)
test(
  'ATT-RS-02: a new hire is put on a Monday–Saturday shift; the roster shows it and a holiday',
  flow(
    'HR hires a (fictional) warehouse worker and puts him on a new shift that also works on ' +
      'Saturday. The weekly roster (Work Schedules) shows his shift times from Monday to ' +
      'Saturday and "Off" on Sunday. When HR adds a company holiday, the roster shows the ' +
      'holiday instead; one date can hold only one holiday. Attendance is personal: HR cannot ' +
      'punch in on behalf of the new hire. A shift that someone works on cannot be deleted. At ' +
      'the end HR removes the holiday, the hire and the shift.',
  ),
  async ({ page }) => {
    test.slow();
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
      await choose('Gender', 'Male');
      await page.getByLabel('Date of birth').fill('1995-05-05');
      await choose('Marital status', 'Single');
      await page.getByLabel('Nationality').fill('Myanmar');
      await page.getByLabel('National ID / passport no.').fill(`RS/${SHORT}(N)000000`);
      await page.getByLabel('Work email').fill(`rs.${SHORT.toLowerCase()}@apexhorizon.example`);
      await page.getByLabel('Mobile phone').fill('+95 9 000 000 000');
      await page.getByLabel('Address line 1').fill('No. 1, Fictional Road');
      await page.getByLabel('City').fill('Yangon');
      await page.getByLabel('Country').fill('Myanmar');
      await page.getByLabel('Contact name').fill('Fictional Contact');
      await choose('Relationship', 'Father');
      await page.getByLabel('Contact phone').fill('+95 9 000 000 001');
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
    });

    await step('HR assigns the new shift to the new hire in Shift Assignment', async () => {
      await page.goto('/attendance/shift-assignment');
      const row = await searchRow(page, /Search by employee code or name/, HIRE.code);
      await row.getByRole('checkbox').check();
      await expect(page.getByText('1 employee selected')).toBeVisible();
      await openSelect(page.getByRole('combobox', { name: 'Assign shift' }));
      await page.getByRole('option', { name: `${CREW_SHIFT.name} (07:00–15:00)` }).click();
      await page.getByRole('button', { name: 'Assign to selected' }).click();
      await expect(page.getByText(`${CREW_SHIFT.name} assigned to 1 employee.`)).toBeVisible();
      await expect(page.getByText('0 employees selected')).toBeVisible();
      // The "Current shift" column shows "Shift #<id>" in API mode (ATT-RS-08, known app bug),
      // so the assignment is checked on Work Schedules, which names the shift.
    });

    const monday = mondayOfThisWeek();
    const hireRow = (p: Page) =>
      p
        .getByRole('region', { name: 'Weekly schedule' })
        .locator('tbody tr')
        .filter({ hasText: HIRE.name });
    const cells = (p: Page) => hireRow(p).locator('td .chip');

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
          await expect(cell).toHaveText('07:00–15:00');
        }
        // Saturday is a working day of this shift; Sunday is not.
        await expect(cells(page).nth(6)).toHaveAttribute('data-kind', 'Off');
        await expect(cells(page).nth(6)).toHaveText('Off');
      },
    );

    const sunday = isoDate(addDays(monday, 6));
    await step(`HR adds the company holiday "${HOLIDAY}" on Sunday ${sunday}`, async () => {
      await page.goto('/attendance/holidays');
      await openDialog(page, 'Add holiday');
      await dialog(page).getByLabel('Date').fill(sunday);
      await dialog(page).getByLabel('Holiday name').fill(HOLIDAY);
      await chooseInDialog(page, 'Type', 'Company');
      await dialog(page).getByRole('button', { name: 'Create holiday' }).click();
      await expect(
        page.getByText(`Holiday "${HOLIDAY} (${sunday})" created successfully.`),
      ).toBeVisible();
      await expect(await searchRow(page, /Search by name/, HOLIDAY)).toContainText('Company');
    });

    await step('A second holiday on the same date is refused', async () => {
      await openDialog(page, 'Add holiday');
      await dialog(page).getByLabel('Date').fill(sunday);
      await dialog(page).getByLabel('Holiday name').fill(`${HOLIDAY} duplicate`);
      await dialog(page).getByRole('button', { name: 'Create holiday' }).click();
      await expect(
        dialog(page)
          .getByText(new RegExp(`already exists on ${sunday}|Date must be unique`))
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    await step('Work Schedules now shows the holiday on Sunday instead of "Off"', async () => {
      await page.goto('/attendance/schedules');
      await expect(hireRow(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(cells(page).nth(6)).toHaveAttribute('data-kind', 'Holiday');
      await expect(cells(page).nth(6)).toHaveText(HOLIDAY);
    });

    await step('HR tries to check in on behalf of the new hire and is refused', async () => {
      await page.goto('/attendance/check-in');
      await loaded(page);
      const hire = page.getByRole('option', { name: `${HIRE.name} (${HIRE.code})` });
      // The list of people loads from the API: open the picker again if it opened too early.
      await expect(async () => {
        if (!(await hire.isVisible())) {
          await page.keyboard.press('Escape');
          await openSelect(page.getByRole('combobox', { name: 'Acting as (demo)' }));
        }
        await expect(hire).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 20_000 });
      await hire.click();
      await expect(page.getByText(`${CREW_SHIFT.name} · 07:00 – 15:00`)).toBeVisible();
      const checkIn = page.getByRole('button', { name: 'Check in', exact: true });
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
      const row = await searchRow(page, /Search by code or name/, CREW_SHIFT.code);
      await rowMenu(row, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(/cannot be deleted because it is used by 1 /)).toBeVisible();
    });

    await step('Clean-up: HR removes the holiday, the new hire and the shift', async () => {
      await page.goto('/attendance/holidays');
      await deleteRow(
        page,
        await searchRow(page, /Search by name/, HOLIDAY),
        `Holiday "${HOLIDAY} (${sunday})" deleted.`,
      );
      await page.goto('/employees/list');
      const hire = await searchRow(page, /Search by employee code/, HIRE.code);
      await deleteRow(page, hire, `Employee "${HIRE.name}" deleted.`);
      await page.goto('/attendance/shifts');
      await deleteRow(
        page,
        await searchRow(page, /Search by code or name/, CREW_SHIFT.code),
        `Shift "${CREW_SHIFT.name}" deleted.`,
      );
    });
  },
);

// ATT-38 (display). Known app bug, hence test.fail(): in API mode the Shift Assignment list shows
// "Shift #<id>" instead of the shift name. ui/src/app/api-services/employees/employee-api.mapper.ts
// (toListItem) still builds `shiftName: \`Shift #${dto.shiftId}\`` ("No HTTP shift adapter yet"),
// although the page already loads the shifts through the HTTP adapter. Remove test.fail() once fixed.
test(
  "ATT-RS-08: Shift Assignment names each employee's current shift",
  flow(
    'Before HR moves people to another shift, the Shift Assignment list shows the shift each ' +
      'employee works on now, by name (for example "General Shift"), so HR can see who is on ' +
      'which shift and filter by it. Nothing is changed.',
  ),
  async ({ page }) => {
    test.fail(true, 'App bug: the Current shift column shows "Shift #<id>" in API mode.');
    await step('HR opens Shift Assignment and looks up Hnin Ei Phyu', async () => {
      await page.goto('/attendance/shift-assignment');
      await listLoaded(page);
    });
    await step('Her row names her shift: General Shift', async () => {
      const row = await searchRow(page, /Search by employee code or name/, EMPLOYEE_CODE);
      await expect(row).toContainText('General Shift');
    });
  },
);

// ATT-11, ATT-15, ATT-16
test(
  'ATT-RS-03: Su Myat Noe checks in for today; late minutes count from the shift start',
  flow(
    'Each employee records their own arrival with Check in. The server stamps the time (Asia/' +
      'Yangon), not the browser. Arriving after the shift start plus the grace period is Late, ' +
      'and the late minutes are counted from the shift start. On a holiday or a day off of the ' +
      'shift the arrival is Present instead. Check out is not possible before checking in, and ' +
      'nobody checks in twice on one day. A punch cannot be undone, so this test checks in only ' +
      'once per day (when Su Myat Noe has not checked in yet) and never checks out: her open ' +
      'record for today stays in the database.',
  ),
  async ({ page }) => {
    const checkIn = page.getByRole('button', { name: 'Check in', exact: true });
    const checkOut = page.getByRole('button', { name: 'Check out', exact: true });
    const heading = page.locator('#punch-heading');
    let shiftStart = 0;
    let grace = 0;

    await step('Su Myat Noe opens Check In / Out and sees her shift and its grace', async () => {
      await page.goto('/attendance/check-in');
      await loaded(page);
      await expect(page.getByRole('combobox', { name: 'Acting as (demo)' })).toContainText(
        'Su Myat Noe',
      );
      const shift = page.locator('p.shift');
      await expect(shift).toHaveText(/\d{2}:\d{2} – \d{2}:\d{2} · grace \d+ min/);
      const [, start, minutes] = /(\d{2}:\d{2}) – \d{2}:\d{2} · grace (\d+) min/.exec(
        await shift.innerText(),
      )!;
      shiftStart = toMinutes(start);
      grace = Number(minutes);
      await expect(heading).not.toBeEmpty();
    });

    const alreadyIn = !(await checkIn.isEnabled());
    if (alreadyIn) {
      await step('She has already checked in today, so the test does not punch again', async () => {
        await expect(heading).toHaveText(/Checked in at \d{2}:\d{2}|Day complete/);
      });
    } else {
      await step('Before checking in, Check out is not offered', async () => {
        await expect(checkOut).toBeDisabled();
      });

      await step('She checks in; the system judges the arrival against her shift', async () => {
        const dayOff = await page.locator('p.day-off').isVisible();
        await checkIn.click();
        const toast = page.getByText(/^Su Myat Noe checked in at \d{2}:\d{2}.*\.$/);
        await expect(toast).toBeVisible({ timeout: 15_000 });
        const text = await toast.innerText();
        const time = /checked in at (\d{2}:\d{2})/.exec(text)![1];
        const now = toMinutes(time);
        if (dayOff) {
          expect(text, 'a holiday or day off is recorded as Present').toMatch(
            /worked on a (holiday|weekend), recorded as Present/,
          );
        } else if (now > shiftStart + grace) {
          const late = Number(/marked late \((\d+) min\)/.exec(text)?.[1]);
          // Counted from the shift start, not from the end of the grace period. The server and
          // the browser read the same clock, but may sit on either side of a minute boundary.
          expect(Math.abs(late - (now - shiftStart)), `late minutes in "${text}"`).toBeLessThan(2);
          await expect(page.locator('.state-status')).toContainText('Late');
        } else {
          expect(text).not.toContain('marked late');
          await expect(page.locator('.state-status')).toContainText('Present');
        }
      });
    }

    await step('A second check-in is not offered; she can only check out now', async () => {
      await expect(heading).toHaveText(/Checked in at \d{2}:\d{2}|Day complete/);
      await expect(checkIn).toBeDisabled();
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
    'Hnin Ei Phyu says the badge reader logged her late on a day she was on time. HR files an ' +
      'attendance adjustment with the correct check-in time. Only one pending request per ' +
      'employee and day is allowed. When the approver approves it, the attendance record takes ' +
      'the new time, its status is recalculated (Late becomes Present), the source becomes ' +
      'Manual and the remark names the adjustment. A decided request cannot be decided, ' +
      'changed or deleted again. To leave the data as it was, HR then files and approves a ' +
      'second adjustment with the original time.',
  ),
  async ({ page }) => {
    test.slow();
    let date = '';
    let original = '';
    let checkOut = '';

    await step('HR finds a late day of Hnin Ei Phyu in the attendance records', async () => {
      await page.goto('/attendance/records');
      await listLoaded(page);
      const people = await api<Paged<{ id: number; employeeCode: string }>>(
        page,
        'GET',
        `/api/employees/query?search=${EMPLOYEE_CODE}&pageSize=5`,
      );
      const id = people.json.items.find((e) => e.employeeCode === EMPLOYEE_CODE)!.id;
      const late = await api<Paged<RecordRow>>(
        page,
        'GET',
        `/api/attendance-records/query?employeeId=${id}&status=Late&pageSize=100`,
      );
      const pending = await api<Paged<RequestRow>>(
        page,
        'GET',
        `/api/attendance-adjustments/query?employeeId=${id}&status=Pending&pageSize=100`,
      );
      const busy = new Set(pending.json.items.map((r) => r.date));
      const today = isoDate(new Date());
      const day = late.json.items.find(
        (r) => r.checkIn && r.checkOut && r.date < today && !busy.has(r.date),
      );
      expect(day, 'a late day with check-in and check-out and no pending request').toBeTruthy();
      date = day!.date;
      original = day!.checkIn!;
      checkOut = day!.checkOut!;
      const row = await recordOf(page, EMPLOYEE_CODE, date);
      await expect(row).toContainText('Late');
      await expect(row).toContainText(original);
    });

    const reason = `${RUN_ID} badge reader missed her on-time arrival`;
    let adj = '';
    await step('HR files an adjustment: check-in 08:55 for that day', async () => {
      await page.goto('/attendance/adjustments');
      await openDialog(page, 'Add adjustment request');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page).getByLabel('Date to correct').fill(date);
      await dialog(page).getByLabel('Correct check-in').fill('08:55');
      await dialog(page).getByLabel('Reason').fill(reason);
      await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
      const created = page.getByText(/Adjustment request "ADJ-\d{4}" created successfully\./);
      await expect(created).toBeVisible();
      adj = /ADJ-\d{4}/.exec(await created.innerText())![0];
      const row = await searchRow(page, /Search by reason/, reason);
      await expect(row).toContainText('Pending');
      await expect(row).toContainText(`${original} – ${checkOut}`);
      await expect(row).toContainText(`08:55 – ${checkOut}`);
    });

    await step('A second request for the same employee and day is refused', async () => {
      await openDialog(page, 'Add adjustment request');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page).getByLabel('Date to correct').fill(date);
      await dialog(page).getByLabel('Correct check-in').fill('08:50');
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} duplicate`);
      await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
      await expect(
        dialog(page)
          .getByText(/A pending request already exists/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    await step(`The approver approves ${adj} and it is applied`, async () => {
      const row = await searchRow(page, /Search by reason/, reason);
      await rowMenu(row, 'Approve and apply');
      await expect(dialog(page)).toContainText('Apply the requested times');
      await dialog(page).getByRole('button', { name: 'Approve' }).click();
      await expect(
        page.getByText(`${adj} approved and applied to the attendance record.`),
      ).toBeVisible();
      await expect(row).toContainText('Approved');
    });

    await step('A decided request can no longer be decided, edited or deleted', async () => {
      const row = await searchRow(page, /Search by reason/, reason);
      await expectMenu(row, [], ['Approve and apply', 'Reject', 'Edit', 'Delete']);
    });

    await step('The attendance record now shows 08:55, Present, source Manual', async () => {
      const row = await recordOf(page, EMPLOYEE_CODE, date);
      await expect(row).toContainText('08:55');
      await expect(row).toContainText('Present');
      await expect(row).toContainText('Manual');
      await row.click();
      await expect(dialog(page)).toContainText(`Adjusted (${adj})`);
      await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
    });

    await step(
      `HR restores the original check-in ${original} with a second adjustment`,
      async () => {
        await page.goto('/attendance/adjustments');
        await openDialog(page, 'Add adjustment request');
        await chooseInDialog(page, 'Employee', EMPLOYEE);
        await dialog(page).getByLabel('Date to correct').fill(date);
        await dialog(page).getByLabel('Correct check-in').fill(original);
        await dialog(page).getByLabel('Reason').fill(`${RUN_ID} restore the original time`);
        await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
        await expect(page.getByText(/Adjustment request "ADJ-\d{4}" created/)).toBeVisible();
        const row = await searchRow(page, /Search by reason/, `${RUN_ID} restore`);
        await rowMenu(row, 'Approve and apply');
        await dialog(page).getByRole('button', { name: 'Approve' }).click();
        await expect(page.getByText(/approved and applied to the attendance record/)).toBeVisible();
        const record = await recordOf(page, EMPLOYEE_CODE, date);
        await expect(record).toContainText(original);
        await expect(record).toContainText('Late');
      },
    );
  },
);

// ATT-22, ATT-23, ATT-26, adjustment needs a change, delete of a pending request
test(
  'ATT-RS-05: adjustment requests are checked; a rejection needs a reason and changes nothing',
  flow(
    'An adjustment corrects an existing attendance record of a past day, so the system refuses ' +
      'a future date, a day with no record, and a request that changes nothing. The approver ' +
      'may reject a request but must say why; the record stays as it was. A request that is ' +
      'still pending can be withdrawn (deleted) after confirmation.',
  ),
  async ({ page }) => {
    test.slow();
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/') && r.method() !== 'GET') writes.push(r.method());
    });
    let present: RecordRow[] = [];
    let noRecordDay = '';

    await step('HR picks two ordinary days of Hnin Ei Phyu from the records', async () => {
      await page.goto('/attendance/adjustments');
      await listLoaded(page);
      const people = await api<Paged<{ id: number; employeeCode: string }>>(
        page,
        'GET',
        `/api/employees/query?search=${EMPLOYEE_CODE}&pageSize=5`,
      );
      const id = people.json.items.find((e) => e.employeeCode === EMPLOYEE_CODE)!.id;
      const records = await api<Paged<RecordRow>>(
        page,
        'GET',
        `/api/attendance-records/query?employeeId=${id}&status=Present&pageSize=100&sort=date:asc`,
      );
      const pending = await api<Paged<RequestRow>>(
        page,
        'GET',
        `/api/attendance-adjustments/query?employeeId=${id}&status=Pending&pageSize=100`,
      );
      const busy = new Set(pending.json.items.map((r) => r.date));
      present = records.json.items.filter((r) => r.checkIn && r.checkOut && !busy.has(r.date));
      expect(present.length, 'two present days without a pending request').toBeGreaterThan(1);
      // A Tuesday well before the first record: there is nothing to correct on it.
      const first = new Date(`${records.json.items[0].date}T00:00:00`);
      let d = addDays(first, -35);
      while (d.getDay() !== 2) d = addDays(d, 1);
      noRecordDay = isoDate(d);
    });

    await step('A request for tomorrow is refused: the date cannot be in the future', async () => {
      await openDialog(page, 'Add adjustment request');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page)
        .getByLabel('Date to correct')
        .fill(isoDate(addDays(new Date(), 1)));
      await dialog(page).getByLabel('Correct check-in').fill('09:00');
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} future`);
      await expect(
        dialog(page).getByText('Date to correct cannot be in the future.'),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
      await expect(dialog(page)).toBeVisible();
      expect(writes, 'nothing is sent for a future date').toEqual([]);
    });

    await step(
      `A request for ${noRecordDay}, a day with no attendance record, is refused`,
      async () => {
        await dialog(page).getByLabel('Date to correct').fill(noRecordDay);
        await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
        await expect(
          dialog(page)
            .getByText('There is no attendance record for this employee on that date.')
            .first(),
        ).toBeVisible();
      },
    );

    await step('A request that changes nothing is refused', async () => {
      await dialog(page).getByLabel('Date to correct').fill(present[0].date);
      await dialog(page).getByLabel('Correct check-in').fill('');
      await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
      await expect(
        dialog(page).getByText('Enter a time or choose a status.').first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    const rejected = `${RUN_ID} reject: device log shows the recorded time`;
    await step(
      `HR files a request for ${present[0]?.date ?? 'a present day'} (check-out 19:30)`,
      async () => {
        await openDialog(page, 'Add adjustment request');
        await chooseInDialog(page, 'Employee', EMPLOYEE);
        await dialog(page).getByLabel('Date to correct').fill(present[0].date);
        await dialog(page).getByLabel('Correct check-out').fill('19:30');
        await dialog(page).getByLabel('Reason').fill(rejected);
        await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
        await expect(page.getByText(/Adjustment request "ADJ-\d{4}" created/)).toBeVisible();
        await expect(await searchRow(page, /Search by reason/, rejected)).toContainText('Pending');
      },
    );

    await step('The approver tries to reject without a reason and is stopped', async () => {
      await rowMenu(await searchRow(page, /Search by reason/, rejected), 'Reject');
      await dialogFocused(page);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(alertDialog(page).getByText('Reason for rejection is required.')).toBeVisible();
    });

    await step('The approver rejects it with a reason; the record is unchanged', async () => {
      await alertDialog(page)
        .getByLabel('Reason for rejection')
        .fill(`${RUN_ID} the device log confirms the recorded time`);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(page.getByText(/ADJ-\d{4} rejected\./)).toBeVisible();
      await expect(await searchRow(page, /Search by reason/, rejected)).toContainText('Rejected');
      const record = await recordOf(page, EMPLOYEE_CODE, present[0].date);
      await expect(record).toContainText(present[0].checkOut!);
      await expect(record).not.toContainText('19:30');
    });

    const withdrawn = `${RUN_ID} withdraw: filed by mistake`;
    await step('HR files another request and withdraws it while it is pending', async () => {
      await page.goto('/attendance/adjustments');
      await openDialog(page, 'Add adjustment request');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page).getByLabel('Date to correct').fill(present[1].date);
      await chooseInDialog(page, 'Set status (optional)', 'Present');
      await dialog(page).getByLabel('Reason').fill(withdrawn);
      await dialog(page).getByRole('button', { name: 'Create adjustment request' }).click();
      await expect(page.getByText(/Adjustment request "ADJ-\d{4}" created/)).toBeVisible();
      const row = await searchRow(page, /Search by reason/, withdrawn);
      await expectMenu(row, ['Approve and apply', 'Reject', 'Delete'], ['Edit']);
      await deleteRow(page, row, /Adjustment request "ADJ-\d{4}" deleted\./);
      await page.getByRole('searchbox', { name: /Search by reason/ }).fill(withdrawn);
      await expect(rows(page).filter({ hasText: withdrawn })).toHaveCount(0);
    });
  },
);

// ATT-29, ATT-30, ATT-31, ATT-32, ATT-33
test(
  'ATT-RS-06: overtime is entered within limits, approved or rejected, one entry per day',
  flow(
    'Overtime is paid only after approval. HR enters the overtime an employee worked: it must ' +
      'last between 15 minutes and 12 hours (it may cross midnight), and an employee has at most ' +
      'one overtime entry per day, even when an earlier one was rejected. The approver approves ' +
      'one entry and rejects another with a reason. Decided entries stay as the record; only a ' +
      'pending entry can be deleted. The test uses days of 2024, a year no payroll period can ' +
      'cover any more, so the approved hours never reach a payslip.',
  ),
  async ({ page }) => {
    test.slow();
    const days = pastWeekdays(2024);
    const used: string[] = [];

    /** Enters overtime on the first free day; returns the day. */
    async function enter(start: string, end: string, reason: string): Promise<string> {
      await openDialog(page, 'Add overtime entry');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page).getByLabel('Reason').fill(reason);
      await dialog(page).getByLabel('Overtime start').fill(start);
      await dialog(page).getByLabel('Overtime end').fill(end);
      const created = page.getByText(/Overtime entry "OT-\d{4} · .*" created successfully\./);
      const taken = dialog(page)
        .getByText(/already recorded/)
        .first();
      for (const day of days.filter((d) => !used.includes(d))) {
        used.push(day);
        await dialog(page).getByLabel('Date', { exact: true }).fill(day);
        await dialog(page).getByRole('button', { name: 'Create overtime entry' }).click();
        await expect(created.or(taken)).toBeVisible({ timeout: 15_000 });
        if (await created.isVisible()) return day;
      }
      throw new Error('No free day for overtime found in 2024.');
    }

    await step('HR opens Overtime', async () => {
      await page.goto('/attendance/overtime');
      await listLoaded(page);
    });

    await step('14 minutes of overtime is refused (minimum 15 minutes)', async () => {
      await openDialog(page, 'Add overtime entry');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page).getByLabel('Date', { exact: true }).fill(days[0]);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} too short`);
      await dialog(page).getByLabel('Overtime start').fill('18:00');
      await dialog(page).getByLabel('Overtime end').fill('18:14');
      await dialog(page).getByRole('button', { name: 'Create overtime entry' }).click();
      await expect(
        dialog(page)
          .getByText(/between 15 minutes and 12 hours/)
          .first(),
      ).toBeVisible();
    });

    await step('12 hours and 1 minute across midnight is refused (maximum 12 hours)', async () => {
      await dialog(page).getByLabel('Overtime start').fill('22:00');
      await dialog(page).getByLabel('Overtime end').fill('10:01');
      await dialog(page).getByRole('button', { name: 'Create overtime entry' }).click();
      await expect(
        dialog(page)
          .getByText(/between 15 minutes and 12 hours/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    const boundary = `${RUN_ID} boundary 15 minutes`;
    await step('Exactly 15 minutes is accepted; the pending entry is then deleted', async () => {
      await enter('18:00', '18:15', boundary);
      const row = await searchRow(page, /Search by reason/, boundary);
      await expect(row).toContainText('18:00 – 18:15');
      await expect(row).toContainText('Pending');
      await deleteRow(page, row, /Overtime entry "OT-\d{4} · .*" deleted\./);
    });

    const approved = `${RUN_ID} stock count after closing`;
    let approvedDay = '';
    await step(
      'HR enters 18:00–20:00 (2 hours) for Hnin Ei Phyu; it waits as Pending',
      async () => {
        approvedDay = await enter('18:00', '20:00', approved);
        const row = await searchRow(page, /Search by reason/, approved);
        await expect(row).toContainText('18:00 – 20:00');
        await expect(row).toContainText('2.0 h');
        await expect(row).toContainText('Pending');
      },
    );

    await step('A second entry for the same employee and day is refused', async () => {
      await openDialog(page, 'Add overtime entry');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page).getByLabel('Date', { exact: true }).fill(approvedDay);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} again`);
      await dialog(page).getByRole('button', { name: 'Create overtime entry' }).click();
      await expect(
        dialog(page)
          .getByText(/Overtime is already recorded for this employee on that date/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    await step('The approver approves the 2 hours', async () => {
      const row = await searchRow(page, /Search by reason/, approved);
      await rowMenu(row, 'Approve');
      await expect(dialog(page)).toContainText('Approve 2.0 h of overtime');
      await dialog(page).getByRole('button', { name: 'Approve' }).click();
      await expect(page.getByText(`Overtime for ${EMPLOYEE} approved.`)).toBeVisible();
      await expect(row).toContainText('Approved');
      await expectMenu(row, [], ['Approve', 'Reject', 'Delete', 'Edit']);
    });

    const rejected = `${RUN_ID} weekend cleaning, not pre-approved`;
    let rejectedDay = '';
    await step(
      'HR enters 3 hours on another day; the approver must give a reason to reject',
      async () => {
        rejectedDay = await enter('17:00', '20:00', rejected);
        const row = await searchRow(page, /Search by reason/, rejected);
        await rowMenu(row, 'Reject');
        await dialogFocused(page);
        await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
        await expect(
          alertDialog(page).getByText('Reason for rejection is required.'),
        ).toBeVisible();
        await alertDialog(page)
          .getByLabel('Reason for rejection')
          .fill(`${RUN_ID} not agreed in advance`);
        await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
        await expect(page.getByText(`Overtime for ${EMPLOYEE} rejected.`)).toBeVisible();
        await expect(row).toContainText('Rejected');
      },
    );

    await step('The rejected day still blocks a new entry for that day', async () => {
      await openDialog(page, 'Add overtime entry');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await dialog(page).getByLabel('Date', { exact: true }).fill(rejectedDay);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} try again`);
      await dialog(page).getByRole('button', { name: 'Create overtime entry' }).click();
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
    'Managers read attendance through the dashboard and the lists. For any working day the ' +
      'people expected at work (Scheduled) are exactly those who came (Present, Late or Half ' +
      'day), those absent and those on approved leave, and the attendance rate is the share who ' +
      'came. The records list narrows to late arrivals, and the exception lists show late ' +
      'arrivals and early departures. Nothing is changed.',
  ),
  async ({ page }) => {
    const value = async (label: string) => {
      const card = page
        .getByRole('region', { name: 'Attendance summary' })
        .locator('app-stat-card')
        .filter({ hasText: label });
      return Number((await card.locator('.stat__value').innerText()).replace(/[^\d]/g, ''));
    };

    await step('HR opens the attendance dashboard for 19 November 2026', async () => {
      await page.goto('/attendance/overview');
      await loaded(page);
      const date = page.getByLabel('Date', { exact: true });
      await date.fill('2026-11-19');
      await date.dispatchEvent('change');
      await expect(page.getByRole('note')).toContainText('November 19, 2026');
      await loaded(page);
      await expect(page.getByRole('region', { name: 'Attendance summary' })).toBeVisible();
    });

    await step('Scheduled = checked in (present, late, half day) + absent + on leave', async () => {
      const scheduled = await value('Scheduled');
      const checkedIn = await value('Checked in');
      const absent = await value('Absent');
      const onLeave = await value('On leave');
      expect(scheduled).toBeGreaterThan(0);
      expect(checkedIn + absent + onLeave).toBe(scheduled);
      expect(await value('Late')).toBeLessThanOrEqual(checkedIn);
      const rate = Math.round((checkedIn / scheduled) * 1000) / 10;
      await expect(
        page.getByRole('region', { name: 'Attendance summary' }).getByText(/% attendance rate/),
      ).toHaveText(new RegExp(`^${rate}(\\.0)?% attendance rate$`));
    });

    await step('The records list filtered to Late shows only late arrivals', async () => {
      await page.goto('/attendance/records');
      await listLoaded(page);
      await filterBy(page, 'Status', 'Late');
      await expect(page.getByLabel('Active filters')).toContainText('Late');
      await expect(rows(page).first()).toBeVisible();
      await expect(rows(page).filter({ hasNotText: 'Late' })).toHaveCount(0);
    });

    await step('The exception lists show late arrivals and early departures', async () => {
      await page.goto('/attendance/exceptions');
      await expect(page.getByRole('tab', { name: 'Late arrivals', selected: true })).toBeVisible();
      await listLoaded(page);
      await expect(rows(page).filter({ hasNotText: 'Late' })).toHaveCount(0);
      await page.getByRole('tab', { name: 'Early departures' }).click();
      await expect(page.getByRole('columnheader', { name: 'Left early by' })).toBeVisible();
    });
  },
);
