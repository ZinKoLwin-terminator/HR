/**
 * Flow 3 on the real system: shifts, check-in, attendance corrections and overtime (normal flow).
 *
 * Su Myat Noe (HR Administrator, the saved session) creates a shift (it sets the working hours),
 * assigns it to two employees at once, schedules a shift move and a rotation for next week, and
 * reads the work schedule. She opens Check In / Out, filters the records by Late and looks at Late
 * & Early. She requests a check-in correction to 09:05 for EMP006 Hnin Ei Phyu on a past day
 * (Pending) and approves it; she adds overtime for EMP056 Sai Htoo Aung today, 18:00-20:00
 * (2.0 h, Pending) and approves it; a second entry stays Pending. Last she reads the attendance
 * dashboard.
 *
 * Only Su Myat Noe acts in this flow, so no throwaway account is made.
 *
 * Differences from the guide and the mock flow on the real system (nothing here can be undone
 * once it is saved, so the flow takes the path that leaves nothing behind):
 *  - The shift is "Test Day Shift <tag>" (code TST-<tag>): a TST-DAY shift may already exist.
 *  - Shift assignment, the shift move and the rotation are given to two fictional employees this
 *    run registers through the API (codes N3A-<tag> and N3B-<tag>, General Shift, paid in cash),
 *    not to seed employees EMP045 to EMP048, whose shift history would change for good. They have
 *    no attendance, so they are deleted at the end with their assignments.
 *  - Check In / Out: on the real system a punch is the signed-in person's own (Su Myat Noe), and
 *    a punch can never be removed. The flow reads the screen (today's shift, the day-off note on
 *    a weekend or holiday, the button) and does not press it.
 *  - A decided adjustment or overtime entry can never be deleted, and an approved one changes the
 *    record or the December payroll. Both approvals are made and then taken back with Undo within
 *    their message: nothing is sent, the request is Pending again and the record keeps its time.
 *    The pending requests are then deleted (the adjustment withdrawn from its details).
 *
 * What it leaves in the database: the activity log and the temporal history of the rows it
 * created and deleted (the two employees, their shift assignments, the requests). Everything else
 * is removed at the end (and at the start, for an interrupted run): the pending adjustment and
 * overtime entries (reasons carry "NF03" and the run id), the two employees and the shift.
 *
 * Guide: Flow 3
 */
import { Locator, Page } from '@playwright/test';
import { alertDialog, dialogFocused, loaded, rows } from '../helpers';
import { call, employeeIdOf, todayIso, Versioned } from '../payroll-support';
import { SESSION_FILE } from '../session';
import {
  activeFilters,
  chooseFilter,
  dialog,
  expect as baseExpect,
  openMenu,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
// Set here, not with test.setTimeout() inside the test: the time after the test (saving the
// videos and the trace) then gets the same limit.
test.describe.configure({ timeout: 480_000 });
test.use({ actionTimeout: 15_000 });

/** Screens load from the API: the checks wait up to 15 s. */
const expect = baseExpect.configure({ timeout: 15_000 });

/** Marks the flow's records: "NF03" finds leftovers of earlier runs, the run id this run's. */
const MARK = 'NF03';
/** Six characters of the run id: a shift code has at most 10. */
const SHORT = RUN_ID.slice(-6);
const SHIFT = { code: `TST-${SHORT}`, name: `Test Day Shift ${SHORT}` };
const WORKERS = (['A', 'B'] as const).map((letter) => ({
  code: `N3${letter}-${SHORT}`,
  first: 'Fictional',
  last: `Shift Worker ${letter} ${SHORT}`,
  name: `Fictional Shift Worker ${letter} ${SHORT}`,
}));
const HNIN = { code: 'EMP006', name: 'Hnin Ei Phyu', option: 'Hnin Ei Phyu (EMP006)' };
const SAI = { code: 'EMP056', name: 'Sai Htoo Aung', option: 'Sai Htoo Aung (EMP056)' };
const ADJUST_REASON = `Card reader missed the punch (${MARK} ${RUN_ID})`;
const OVERTIME_REASON = `Month-end report (${MARK} ${RUN_ID})`;
const SECOND_OVERTIME_REASON = `System upgrade support (${MARK} ${RUN_ID})`;

interface EmployeeRow extends Versioned {
  employeeCode: string;
}
interface RequestRow extends Versioned {
  status: string;
  reason: string;
}
interface RecordRow {
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  status: string;
  remarks: string;
}

const p2 = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const daysFromToday = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
};
/** The Monday of next week (always after today). */
const nextMonday = () => daysFromToday(7 - ((new Date().getDay() + 6) % 7));
/** dd/MM/yyyy, the datepicker's typing format. */
const typed = (d: Date) => iso(d).split('-').reverse().join('/');

const assignBar = (page: Page) =>
  page.getByRole('region', { name: 'Assign shift to selected employees' });

/**
 * Chooses an option of a Material select inside `scope`. It is opened by its arrow end (a centred
 * click can land on the floating label) and again until its list opens: a select does not open
 * while its options are still loading from the API.
 */
async function choose(page: Page, scope: Locator | Page, name: string, option: string | RegExp) {
  const select = scope.getByRole('combobox', { name, exact: true });
  await select.waitFor();
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) {
      const box = await select.boundingBox();
      if (!box) throw new Error(`${name} is not visible`);
      await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
    }
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Clicks a button that opens a dialog, again if the screen was not ready for the first click. */
async function openDialogBy(page: Page, button: Locator) {
  await expect(async () => {
    if (!(await dialog(page).isVisible())) await button.click();
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await dialogFocused(page);
}

/**
 * Opens an Add form and chooses the employee. The form takes the list of people as it is when it
 * opens; opened before the page had them from the API, it is closed and opened again.
 */
async function openFormFor(page: Page, button: string, employee: string) {
  const option = page.getByRole('option', { name: employee, exact: true });
  await loaded(page);
  await expect(async () => {
    if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape');
    if (await dialog(page).isVisible()) {
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    }
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
    await dialogFocused(page);
    const select = dialog(page).getByRole('combobox', { name: 'Employee' });
    const box = await select.boundingBox();
    if (!box) throw new Error('Employee is not visible');
    await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
    await expect(option).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await option.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Selects one employee on Shift Assignment (the selection is kept across searches). */
async function selectEmployee(page: Page, code: string) {
  await page.getByRole('searchbox', { name: 'Search name or code' }).fill(code);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText(code);
  await rows(page).first().getByRole('checkbox').check();
}

/** Types the date the assignment starts on. */
async function startsOn(page: Page, date: Date) {
  const input = assignBar(page).getByRole('textbox', { name: 'Starts on' });
  await input.fill(typed(date));
  await input.press('Tab');
}

/** Work Schedules on next week. */
async function openNextWeek(page: Page) {
  await openMenu(page, 'Attendance', 'Work Schedules');
  await loaded(page);
  const label = page.locator('.week-label');
  await expect(label).not.toBeEmpty();
  const before = await label.innerText();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(label).not.toHaveText(before);
  await loaded(page);
}

/** One employee's 7 days on the weekly schedule: the shift name, or the kind (Off, Holiday, Leave). */
async function weekOf(page: Page, name: string): Promise<string[]> {
  await page.getByRole('searchbox', { name: 'Search employee' }).fill(name);
  const person = page.getByRole('region', { name: 'Weekly schedule' }).locator('tr.person-row');
  await expect(person).toHaveCount(1);
  await expect(person).toContainText(name); // the debounced search has answered
  const cells = person.locator('td .cell');
  await expect(cells).toHaveCount(7);
  const week: string[] = [];
  for (let i = 0; i < 7; i++) {
    const kind = await cells.nth(i).getAttribute('data-kind');
    week.push(
      kind === 'Shift' ? (await cells.nth(i).locator('.cell__sub').innerText()).trim() : kind!,
    );
  }
  return week;
}

/** The Attendance > Dashboard page (other modules have a "Dashboard" page too). */
async function openAttendanceDashboard(page: Page) {
  await openMenu(page, 'Attendance', 'Dashboard');
}

/** Records every approve or reject command the page sends (for the Undo steps). */
function decisionsSent(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/(approve|reject)$/.test(new URL(r.url()).pathname)) {
      sent.push(new URL(r.url()).pathname);
    }
  });
  return sent;
}

/** Hnin Ei Phyu's recorded working days (both times, not a holiday, no pending request), newest first. */
async function recordedDays(page: Page): Promise<RecordRow[]> {
  const id = await employeeIdOf(page, HNIN.code);
  const from = iso(daysFromToday(-29));
  const today = todayIso();
  const records = await call<{ items: RecordRow[] }>(
    page,
    'GET',
    `/api/attendance-records/query?employeeId=${id}&dateFrom=${from}&dateTo=${today}` +
      '&pageSize=100&sort=date:desc',
  );
  const pending = await call<{ items: { date: string }[] }>(
    page,
    'GET',
    `/api/attendance-adjustments/query?employeeId=${id}&status=Pending&pageSize=100`,
  );
  const holidays = await call<{ date: string }[]>(
    page,
    'GET',
    `/api/holidays?dateFrom=${from}&dateTo=${today}`,
  );
  const busy = new Set(pending.json.items.map((r) => r.date));
  const holiday = new Set(holidays.json.map((h) => h.date));
  return records.json.items.filter(
    (r) =>
      r.checkIn &&
      r.checkOut &&
      r.checkIn !== '09:05' &&
      ['Present', 'Late'].includes(r.status) &&
      r.date < today &&
      !busy.has(r.date) &&
      !holiday.has(r.date),
  );
}

async function recordOn(page: Page, code: string, date: string): Promise<RecordRow | undefined> {
  const id = await employeeIdOf(page, code);
  const found = await call<{ items: RecordRow[] }>(
    page,
    'GET',
    `/api/attendance-records/query?employeeId=${id}&dateFrom=${date}&dateTo=${date}&pageSize=5`,
  );
  return found.json.items[0];
}

async function requestsOfFlow(page: Page, kind: string): Promise<RequestRow[]> {
  const found = await call<{ items: RequestRow[] }>(
    page,
    'GET',
    `/api/${kind}/query?search=${encodeURIComponent(`${MARK} RS-`)}&pageSize=100`,
  );
  return (found.json?.items ?? []).filter((r) => r.reason.includes(`(${MARK} RS-`));
}

async function workersOfFlow(page: Page): Promise<EmployeeRow[]> {
  const found = await call<{ items: EmployeeRow[] }>(
    page,
    'GET',
    '/api/employees/query?search=N3&pageSize=50',
  );
  return (found.json?.items ?? []).filter((e) => /^N3[AB]-[A-Z0-9]{6}$/.test(e.employeeCode));
}

/**
 * Registers a fictional employee straight through the API: the test data of the shift steps (the
 * hire screens are Flow 1's). The placement is copied from Hnin Ei Phyu; General Shift, cash.
 */
async function hireByApi(page: Page, worker: (typeof WORKERS)[number]) {
  const model = (
    await call<{
      companyId: number;
      branchId: number;
      departmentId: number;
      sectionId: number | null;
      positionId: number;
      jobGradeId: number;
    }>(page, 'GET', `/api/employees/${await employeeIdOf(page, HNIN.code)}`)
  ).json;
  const general = (
    await call<{ id: number; code: string }[]>(page, 'GET', '/api/shifts')
  ).json.find((s) => s.code === 'GEN');
  expect(general, 'the General Shift').toBeTruthy();
  const answer = await call(page, 'POST', '/api/employees', {
    employeeCode: worker.code,
    firstName: worker.first,
    lastName: worker.last,
    gender: 'Male',
    workEmail: `${worker.code.toLowerCase()}@apexhorizon.example`,
    photoUrl: null,
    companyId: model.companyId,
    branchId: model.branchId,
    departmentId: model.departmentId,
    sectionId: model.sectionId,
    positionId: model.positionId,
    jobGradeId: model.jobGradeId,
    managerId: null,
    shiftId: general!.id,
    employmentType: 'Full-time',
    joiningDate: '2025-01-06',
    probationEndDate: null,
    employmentStatus: 'Active',
    dateOfBirth: '1995-05-05',
    maritalStatus: 'Single',
    nationality: 'Myanmar',
    nationalId: `${MARK}/${worker.code}(N)000000`,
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
      relationship: 'Father',
      phone: '+95 9 000 000 001',
    },
    // Paid in cash: a fictional employee needs no bank account.
    paymentMethod: 'Cash',
  });
  expect(answer.status, `the fictional employee ${worker.code}: ${answer.text}`).toBe(201);
}

/**
 * Removes what this flow creates, by its marks, so leftovers of an interrupted run go too: the
 * pending adjustments and overtime entries, the fictional employees (their assignments, the
 * scheduled move and the rotation go with them) and the shift.
 */
async function cleanUp(page: Page) {
  for (const kind of ['attendance-adjustments', 'overtime-records']) {
    for (const r of await requestsOfFlow(page, kind)) {
      if (r.status !== 'Pending') continue;
      const gone = await call(page, 'DELETE', `/api/${kind}/${r.id}`, { rowVersion: r.rowVersion });
      expect(gone.status, `delete ${kind} ${r.id}: ${gone.text}`).toBeLessThan(300);
    }
  }
  for (const worker of await workersOfFlow(page)) {
    const gone = await call(page, 'DELETE', `/api/employees/${worker.id}`, {
      rowVersion: worker.rowVersion,
    });
    expect(gone.status, `delete employee ${worker.employeeCode}: ${gone.text}`).toBeLessThan(300);
  }
  const shifts = await call<(Versioned & { code: string; name: string })[]>(
    page,
    'GET',
    '/api/shifts',
  );
  for (const s of (shifts.json ?? []).filter(
    (s) => /^TST-[A-Z0-9]{6}$/.test(s.code) && s.name.startsWith('Test Day Shift '),
  )) {
    const gone = await call(page, 'DELETE', `/api/shifts/${s.id}`, { rowVersion: s.rowVersion });
    expect(gone.status, `delete shift ${s.code}: ${gone.text}`).toBeLessThan(300);
  }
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
    await cleanUp(page);
  } finally {
    await context.close();
  }
});

test('Flow 3: shifts, check-in, adjustment and overtime', async ({ page }) => {
  const monday = nextMonday();
  const [workerA, workerB] = WORKERS;
  const sent = decisionsSent(page);
  let adjusted: RecordRow | undefined;
  let adjustmentNo = '';

  await test.step('Su Myat Noe opens the app (her saved session)', async () => {
    await page.goto('/dashboard');
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  });

  await test.step('Preconditions: leftovers are removed; two fictional employees on General Shift are registered', async () => {
    await cleanUp(page);
    for (const worker of WORKERS) await hireByApi(page, worker);
    // The clean-up finds them by their codes.
    expect((await workersOfFlow(page)).map((e) => e.employeeCode).sort()).toEqual(
      WORKERS.map((w) => w.code),
    );
  });

  await test.step(`She looks at the shifts and creates ${SHIFT.code}, 08:00–16:00, Monday to Friday`, async () => {
    await openMenu(page, 'Attendance', 'Shift Management');
    await loaded(page);
    const shiftRows = page.locator('tr.shift-row');
    await expect(shiftRows.filter({ hasText: 'General Shift' })).toContainText('09:00 – 18:00');

    await openDialogBy(page, page.getByRole('button', { name: 'Add shift' }));
    await dialog(page).getByLabel('Shift code').fill(SHIFT.code);
    await dialog(page).getByLabel('Shift name').fill(SHIFT.name);
    await dialog(page).getByLabel('Start time').fill('08:00');
    await dialog(page).getByLabel('End time').fill('16:00');
    await dialog(page).getByLabel('Unpaid break').fill('60');
    await dialog(page).getByLabel('Late grace period').fill('10');
    await dialog(page).getByRole('button', { name: 'Mon – Fri' }).click();
    await dialog(page).getByRole('button', { name: 'Create shift' }).click();
    await expect(page.getByText(`Shift "${SHIFT.name}" created successfully.`)).toBeVisible();
    const created = shiftRows.filter({ hasText: SHIFT.name });
    await expect(created).toContainText('08:00 – 16:00');
    await expect(created).toContainText('Mon–Fri');
  });

  await test.step(`She assigns ${SHIFT.code} to two employees at once; Work Schedules shows it`, async () => {
    await openMenu(page, 'Attendance', 'Shift Assignment');
    await loaded(page);
    await expect(rows(page).first()).toBeVisible();
    await selectEmployee(page, workerA.code);
    await selectEmployee(page, workerB.code);
    await expect(assignBar(page)).toContainText('2 employees selected');
    await choose(page, assignBar(page), 'Assign shift', new RegExp(`^${SHIFT.name}`));
    await assignBar(page).getByRole('button', { name: 'Assign to 2 employees' }).click();
    await expect(page.getByText(new RegExp(`2 employees move to ${SHIFT.name}`))).toBeVisible();

    await openNextWeek(page);
    for (const worker of WORKERS) {
      const week = await weekOf(page, worker.name);
      // Monday to Friday on the new shift (a holiday would show instead).
      expect(week.slice(0, 5).filter((d) => d === SHIFT.name).length).toBeGreaterThan(0);
      week.slice(0, 5).forEach((d) => expect([SHIFT.name, 'Holiday']).toContain(d));
    }
  });

  await test.step('She moves one employee to Warehouse Morning from next Monday; the current shift stays until then', async () => {
    await openMenu(page, 'Attendance', 'Shift Assignment');
    await loaded(page);
    await selectEmployee(page, workerA.code);
    await choose(page, assignBar(page), 'Assign shift', /^Warehouse Morning/);
    await startsOn(page, monday);
    await assignBar(page).getByRole('button', { name: 'Assign to 1 employee' }).click();
    await expect(
      page.getByText(`1 employee moves to Warehouse Morning from ${iso(monday)}`),
    ).toBeVisible();
    await expect(rows(page).first()).toContainText(SHIFT.name);
    await expect(rows(page).first()).toContainText(`Moves to Warehouse Morning on ${iso(monday)}`);

    await openNextWeek(page);
    const week = await weekOf(page, workerA.name);
    expect(week).toContain('Warehouse Morning');
  });

  await test.step('She looks at the rotation patterns and gives the other employee 4ON2OFF from next Monday', async () => {
    await openMenu(page, 'Attendance', 'Rotation Patterns');
    await loaded(page);
    const patterns = page.locator('tr.pattern-row');
    await expect(patterns.filter({ hasText: '7A7B' })).toHaveCount(1);
    await expect(patterns.filter({ hasText: '4ON2OFF' })).toHaveCount(1);

    await openMenu(page, 'Attendance', 'Shift Assignment');
    await loaded(page);
    await selectEmployee(page, workerB.code);
    await assignBar(page).getByRole('button', { name: 'Rotation', exact: true }).click();
    await choose(page, assignBar(page), 'Rotation pattern', /^4ON2OFF ·/);
    await startsOn(page, monday);
    await assignBar(page).getByRole('button', { name: 'Assign to 1 employee' }).click();
    await expect(
      page.getByText(`1 employee moves to rotation 4ON2OFF · Four on, two off from ${iso(monday)}`),
    ).toBeVisible();

    // From next Monday: Support Rotational 4 days, Off 2 days, and round again (holidays and
    // approved leave come first).
    await openNextWeek(page);
    const week = await weekOf(page, workerB.name);
    const cycle = [
      'Support Rotational',
      'Support Rotational',
      'Support Rotational',
      'Support Rotational',
      'Off',
      'Off',
      'Support Rotational',
    ];
    week.forEach((d, i) => {
      if (d !== 'Holiday' && d !== 'Leave') expect(d, `day ${i + 1}`).toBe(cycle[i]);
    });
  });

  await test.step('The "No shift yet" filter lists only employees who have no shift', async () => {
    await openMenu(page, 'Attendance', 'Shift Assignment');
    await loaded(page);
    // The shift cards became the Shift select of the Filter drawer, with the counts beside the title.
    await expect(
      page.getByRole('region', { name: 'Shift assignment summary' }).getByText('No shift yet'),
    ).toBeVisible();
    await chooseFilter(page, 'Shift', /^No shift yet/);
    await expect(activeFilters(page)).toContainText('No shift yet');
    await loaded(page);
    await expect(rows(page).filter({ hasNotText: 'No shift assigned' })).toHaveCount(0);
  });

  await test.step('Check In / Out shows her shift and the punch button (a punch is never removed, so it is not pressed)', async () => {
    await openMenu(page, 'Attendance', 'Check In / Out');
    await expect(page.getByRole('heading', { level: 1, name: 'Check in / out' })).toBeVisible();
    // The real app punches as the signed-in employee, Su Myat Noe (General Shift).
    await expect(page.getByRole('list', { name: "Today's shift" })).toContainText(
      /\d{2}:\d{2} – \d{2}:\d{2}/,
    );
    await expect(
      page
        .getByRole('table', { name: /Recent attendance/ })
        .locator('tbody tr')
        .first(),
    ).toBeVisible();
    const action = page.locator('button.big');
    await expect(action).toHaveText(/Check in anyway|Check in|Check out|Done for today/);
    // On a weekend or holiday the note says so and the button reads "Check in anyway": a check-in
    // that day is always Present, never late.
    if (/Check in anyway/.test(await action.innerText())) {
      await expect(page.getByRole('note').first()).toContainText(/Holiday:|Not a scheduled day\./);
    }
  });

  await test.step('Attendance Records filtered by Late, then Late & Early', async () => {
    await openMenu(page, 'Attendance', 'Attendance Records');
    await loaded(page);
    await choose(page, page, 'Period', 'Last 30 days');
    // The status chips became the Status select of the Filter drawer (the period stays in the toolbar).
    await chooseFilter(page, 'Status', /^Late\b/);
    await expect(activeFilters(page)).toContainText('Late');
    await loaded(page);
    const recordRows = page.locator('tr.row');
    await expect(recordRows.first()).toBeVisible();
    await expect(recordRows.filter({ hasNotText: 'Late' })).toHaveCount(0);

    // Late & Early: the two tabs became the Exception select of the Filter drawer.
    await openMenu(page, 'Attendance', 'Late & Early');
    await loaded(page);
    await expect(page.getByRole('columnheader', { name: 'Late by' })).toBeVisible();
    await chooseFilter(page, 'Exception', /^Early departures/);
    await expect(page.getByRole('columnheader', { name: 'Early by' })).toBeVisible();
  });

  await test.step('She requests a check-in correction to 09:05 for Hnin Ei Phyu on a past day: Pending', async () => {
    [adjusted] = await recordedDays(page);
    expect(adjusted, 'a recorded working day of Hnin Ei Phyu in the last 30 days').toBeTruthy();
    await openMenu(page, 'Attendance', 'Adjustments');
    await openFormFor(page, 'Add adjustment', HNIN.option);
    await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(adjusted!.date);
    const recorded = dialog(page).locator('.recorded');
    await expect(recorded).toHaveAttribute('data-state', 'found');
    await expect(recorded).toContainText(`${adjusted!.checkIn} – ${adjusted!.checkOut}`);
    await dialog(page).getByLabel('Correct check-in').fill('09:05');
    await dialog(page).getByRole('textbox', { name: 'Reason' }).fill(ADJUST_REASON);
    await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
    const submitted = page.getByText(/ADJ-\d{4} submitted for approval\./);
    await expect(submitted).toBeVisible();
    adjustmentNo = /ADJ-\d{4}/.exec(await submitted.innerText())![0];

    await page.getByRole('searchbox', { name: /Search employee or reason/ }).fill(ADJUST_REASON);
    const request = page.locator('tr.adj-row').filter({ hasText: ADJUST_REASON });
    await expect(request).toHaveCount(1);
    await expect(request).toContainText('09:05');
    // The list shows Pending (the Status filter of the Filter drawer, shown as a chip).
    await expect(activeFilters(page)).toContainText('Pending');
  });

  await test.step('She approves it, then takes it back with Undo (a decided adjustment is final): still Pending, the record unchanged', async () => {
    const request = page.locator('tr.adj-row').filter({ hasText: ADJUST_REASON });
    await request.getByRole('button', { name: new RegExp(`^Approve ${adjustmentNo}`) }).click();
    await expect(
      page.getByText(`${adjustmentNo} for ${HNIN.name} approved and applied.`).first(),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(
      page.getByText(`Approval of ${adjustmentNo} undone. It is pending again.`).first(),
    ).toBeVisible();
    await expect(
      request.getByRole('button', { name: new RegExp(`^Approve ${adjustmentNo}`) }),
    ).toBeVisible();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 20_000 });
    expect(sent, 'no approve or reject command was sent').toEqual([]);
    const record = await recordOn(page, HNIN.code, adjusted!.date);
    expect([record?.checkIn, record?.checkOut]).toEqual([adjusted!.checkIn, adjusted!.checkOut]);
  });

  await test.step('She withdraws the pending adjustment from its details', async () => {
    const request = page.locator('tr.adj-row').filter({ hasText: ADJUST_REASON });
    await request.click();
    await expect(dialog(page)).toBeVisible();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(alertDialog(page)).toContainText('permanently removed');
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(`${adjustmentNo} deleted.`).first()).toBeVisible();
    await expect(request).toHaveCount(0);
  });

  await test.step('She adds overtime for Sai Htoo Aung today, 18:00–20:00 (2.0 h, Pending), approves it and takes it back with Undo', async () => {
    const today = todayIso();
    await openMenu(page, 'Attendance', 'Overtime');
    await openFormFor(page, 'Add overtime', SAI.option);
    await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(today);
    await dialog(page).getByLabel('Overtime start').fill('18:00');
    await dialog(page).getByLabel('Overtime end').fill('20:00');
    await expect(dialog(page)).toContainText('2.0 h of overtime');
    await dialog(page).getByRole('textbox', { name: 'Reason' }).fill(OVERTIME_REASON);
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(page.getByText(`Overtime entry for ${SAI.name} added (2.0 h).`)).toBeVisible();

    await page.getByRole('searchbox', { name: /Search employee or reason/ }).fill(OVERTIME_REASON);
    const entry = page.getByRole('row', { name: `${SAI.name}, ${today}, open details` });
    await expect(entry).toContainText('2.0 h');
    await expect(entry).toContainText('18:00 – 20:00');
    await entry.getByRole('button', { name: `Approve overtime for ${SAI.name}` }).click();
    await expect(page.getByText(`Overtime for ${SAI.name} approved.`).first()).toBeVisible();
    // An approved entry is final and would be paid in the Draft December payroll.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(
      page.getByText(`Approval for ${SAI.name} undone. It is pending again.`).first(),
    ).toBeVisible();
    await expect(
      entry.getByRole('button', { name: `Approve overtime for ${SAI.name}` }),
    ).toBeVisible();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 20_000 });
    expect(sent, 'no approve or reject command was sent').toEqual([]);
  });

  await test.step('She adds a second overtime entry for Sai Htoo Aung (yesterday) and leaves it Pending', async () => {
    const yesterday = iso(daysFromToday(-1));
    await openFormFor(page, 'Add overtime', SAI.option);
    await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(yesterday);
    await dialog(page).getByLabel('Overtime start').fill('18:00');
    await dialog(page).getByLabel('Overtime end').fill('20:00');
    await dialog(page).getByRole('textbox', { name: 'Reason' }).fill(SECOND_OVERTIME_REASON);
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(page.getByText(`Overtime entry for ${SAI.name} added (2.0 h).`)).toBeVisible();

    await page
      .getByRole('searchbox', { name: /Search employee or reason/ })
      .fill(`(${MARK} ${RUN_ID})`);
    // The status tabs became the Status select of the Filter drawer.
    await chooseFilter(page, 'Status', /^Pending/);
    await expect(
      page.getByRole('row', { name: `${SAI.name}, ${yesterday}, open details` }),
    ).toBeVisible();
    const both = await requestsOfFlow(page, 'overtime-records');
    expect(both.filter((r) => r.reason.includes(RUN_ID)).map((r) => r.status)).toEqual([
      'Pending',
      'Pending',
    ]);
  });

  await test.step('Attendance Dashboard: today’s present, late, absent and on-leave counts and the attendance rate', async () => {
    await openAttendanceDashboard(page);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Attendance dashboard' }),
    ).toBeVisible();
    const summary = page.getByRole('region', { name: 'Attendance summary' });
    for (const label of ['Checked in', 'Late', 'Absent', 'On leave']) {
      await expect(summary.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'Attendance rate', exact: true })).toBeVisible();
  });

  await test.step('Clean-up: the pending overtime, the two employees and the shift are removed', async () => {
    await cleanUp(page);
    expect(await workersOfFlow(page)).toHaveLength(0);
    for (const kind of ['attendance-adjustments', 'overtime-records']) {
      expect((await requestsOfFlow(page, kind)).filter((r) => r.reason.includes(RUN_ID))).toEqual(
        [],
      );
    }
    const shifts = (await call<{ code: string }[]>(page, 'GET', '/api/shifts')).json;
    expect(shifts.filter((s) => s.code === SHIFT.code)).toHaveLength(0);
  });
});
