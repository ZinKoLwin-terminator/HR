import { Locator, Page } from '@playwright/test';
import { dialogFocused } from '../fixtures';
import {
  PEOPLE,
  activeFilters,
  chooseFilter,
  closeFilterDrawer,
  dialog,
  expect,
  filterDrawer,
  openFilterDrawer,
  openMenu,
  startAs,
  test,
} from './helpers';

/*
 * Flow 3: shifts, check-in, attendance corrections and overtime (normal flow only).
 * Su Myat Noe (HR Administrator) creates a shift (it sets the working hours), assigns it to two
 * employees, schedules a shift move and a rotation for next week, and reads the work schedule.
 * Sai Htoo Aung checks in and out (Present, or Late after the grace period). A wrong check-in of
 * Hnin Ei Phyu is corrected with an adjustment: Pending → Approved, and the record changes. Extra
 * hours go in as overtime: Pending → Approved (paid in Flow 4); a second entry stays Pending.
 * Guide: Flow 3 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md), quick path step 3 (Data C).
 */

test.skip(({ isMobile }) => isMobile, 'The normal flows are recorded on desktop');
// A step that cannot act fails within 15 s instead of waiting for the 10-minute test timeout.
test.use({ actionTimeout: 15_000 });

const rows = (page: Page) => page.locator('tr.mat-mdc-row');
const assignBar = (page: Page) =>
  page.getByRole('region', { name: 'Assign shift to selected employees' });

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
/** "Tue, 15 Dec", as the attendance records list shows a date. */
const listDate = (d: Date) =>
  `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${d.getDate()} ` +
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
    d.getMonth()
  ];

/**
 * Chooses an option of a Material select inside `scope`. It is opened by its arrow end: a centred
 * click can land on the floating label. A select does not open while its list is still loading
 * (the employee pickers load every employee first), so the click is repeated until it opens.
 */
async function choose(page: Page, scope: Locator | Page, name: string, option: string | RegExp) {
  const select = scope.getByRole('combobox', { name, exact: true });
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error(`${name} is not visible`);
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) {
      await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
    }
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('option', { name: option }).click();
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

/** One employee's 7 days on the weekly schedule: the shift name, or the kind (Off, Holiday, Leave). */
async function weekOf(page: Page, code: string, name: string): Promise<string[]> {
  await page.getByRole('searchbox', { name: 'Search employee' }).fill(code);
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

test('Flow 3: shifts, check-in, adjustment and overtime', async ({ page }) => {
  await startAs(page, PEOPLE.suMyatNoe);
  const monday = nextMonday();
  let adjustedDay: Date | null = null;
  let adjustmentNo = '';

  await test.step('Su Myat Noe looks at the shifts and creates TST-DAY, 08:00–16:00, Monday to Friday', async () => {
    await openMenu(page, 'Attendance', 'Shift Management');
    const shiftRows = page.locator('tr.shift-row');
    await expect(shiftRows.filter({ hasText: 'General Shift' })).toContainText('09:00 – 18:00');

    await page.getByRole('button', { name: 'Add shift' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Shift code').fill('TST-DAY');
    await dialog(page).getByLabel('Shift name').fill('Test Day Shift');
    await dialog(page).getByLabel('Start time').fill('08:00');
    await dialog(page).getByLabel('End time').fill('16:00');
    await dialog(page).getByLabel('Unpaid break').fill('60');
    await dialog(page).getByLabel('Late grace period').fill('10');
    await dialog(page).getByRole('button', { name: 'Mon – Fri' }).click();
    await dialog(page).getByRole('button', { name: 'Create shift' }).click();
    await expect(page.getByText('Shift "Test Day Shift" created successfully.')).toBeVisible();
    const created = shiftRows.filter({ hasText: 'Test Day Shift' });
    await expect(created).toContainText('08:00 – 16:00');
    await expect(created).toContainText('Mon–Fri');
  });

  await test.step('She assigns TST-DAY to two employees at once; Work Schedules shows it', async () => {
    await openMenu(page, 'Attendance', 'Shift Assignment');
    await expect(rows(page).first()).toBeVisible();
    await selectEmployee(page, 'EMP046');
    await selectEmployee(page, 'EMP047');
    await expect(assignBar(page)).toContainText('2 employees selected');
    await choose(page, assignBar(page), 'Assign shift', /^Test Day Shift/);
    await assignBar(page).getByRole('button', { name: 'Assign to 2 employees' }).click();
    await expect(page.getByText(/2 employees move to Test Day Shift/)).toBeVisible();

    await openMenu(page, 'Attendance', 'Work Schedules');
    await page.getByRole('button', { name: 'Next week' }).click();
    for (const [code, name] of [
      ['EMP046', 'Hein Thant Zin'],
      ['EMP047', 'Lwin Mar Htwe'],
    ]) {
      const week = await weekOf(page, code, name);
      // Monday to Friday on the new shift (a holiday or approved leave would show instead).
      expect(week.slice(0, 5).filter((d) => d === 'Test Day Shift').length).toBeGreaterThan(0);
      week.slice(0, 5).forEach((d) => expect(['Test Day Shift', 'Holiday', 'Leave']).toContain(d));
    }
  });

  await test.step('She moves one employee to Warehouse Morning from next Monday; the current shift stays until then', async () => {
    await openMenu(page, 'Attendance', 'Shift Assignment');
    await selectEmployee(page, 'EMP048');
    await choose(page, assignBar(page), 'Assign shift', /^Warehouse Morning/);
    await startsOn(page, monday);
    await assignBar(page).getByRole('button', { name: 'Assign to 1 employee' }).click();
    await expect(
      page.getByText(`1 employee moves to Warehouse Morning from ${iso(monday)}`),
    ).toBeVisible();
    await expect(rows(page).first()).toContainText(`Moves to Warehouse Morning on ${iso(monday)}`);

    await openMenu(page, 'Attendance', 'Work Schedules');
    await page.getByRole('button', { name: 'Next week' }).click();
    const week = await weekOf(page, 'EMP048', 'Aung Myo Oo');
    expect(week).toContain('Warehouse Morning');
  });

  await test.step('She looks at the rotation patterns and gives one employee 4ON2OFF from next Monday', async () => {
    await openMenu(page, 'Attendance', 'Rotation Patterns');
    const patterns = page.locator('tr.pattern-row');
    await expect(patterns.filter({ hasText: '7A7B' })).toHaveCount(1);
    await expect(patterns.filter({ hasText: '4ON2OFF' })).toHaveCount(1);

    await openMenu(page, 'Attendance', 'Shift Assignment');
    await selectEmployee(page, 'EMP045');
    await assignBar(page).getByRole('button', { name: 'Rotation', exact: true }).click();
    await choose(page, assignBar(page), 'Rotation pattern', /^4ON2OFF ·/);
    await startsOn(page, monday);
    await assignBar(page).getByRole('button', { name: 'Assign to 1 employee' }).click();
    await expect(
      page.getByText(`1 employee moves to rotation 4ON2OFF · Four on, two off from ${iso(monday)}`),
    ).toBeVisible();

    // From next Monday: Support Rotational 4 days, Off 2 days, and round again (holidays and
    // approved leave come first).
    await openMenu(page, 'Attendance', 'Work Schedules');
    await page.getByRole('button', { name: 'Next week' }).click();
    const week = await weekOf(page, 'EMP045', 'Wint Yee Mon');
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
    // The shift cards became the Shift select of the Filter drawer, with the counts beside the title.
    await expect(
      page.getByRole('region', { name: 'Shift assignment summary' }).getByText('No shift yet'),
    ).toBeVisible();
    await chooseFilter(page, 'Shift', /^No shift yet/);
    await expect(activeFilters(page)).toContainText('No shift yet');
    await expect(rows(page).filter({ hasNotText: 'No shift assigned' })).toHaveCount(0);
  });

  await test.step('Sai Htoo Aung checks in (Present, or Late after the grace period) and later checks out', async () => {
    await openMenu(page, 'Attendance', 'Check In / Out');
    // The demo picks whose punch it records (the real app punches as the signed-in employee).
    // Its list fills in with the shifts: wait for today's shift before opening it.
    await expect(page.getByRole('list', { name: "Today's shift" })).toContainText(
      /\d{2}:\d{2} – \d{2}:\d{2}/,
    );
    await choose(page, page, 'Demo · acting as', 'Sai Htoo Aung (EMP056)');
    await expect(page.getByRole('combobox', { name: 'Demo · acting as' })).toHaveText(
      'Sai Htoo Aung (EMP056)',
    );
    const action = page.locator('button.big');
    // "Check in anyway" on a holiday or a day off: then it is always Present, with no late minutes.
    await expect(action).toHaveText(/Check in/);
    await action.click();
    const checkedIn = page.getByText(/Sai Htoo Aung checked in at \d{2}:\d{2}/);
    await expect(checkedIn).toBeVisible();
    const checkInTime = /\d{2}:\d{2}/.exec(await checkedIn.innerText())![0];
    const today = page.locator('.today');
    await expect(today).toContainText(/Checked in|Checked in late/);
    await expect(action).toHaveText(/Check out/);

    // Times are whole minutes and a check-out must come after the check-in: wait until the
    // clock on the screen has moved on to the next minute.
    await expect(page.locator('.clock__hm')).not.toHaveText(checkInTime, { timeout: 65_000 });
    await action.click();
    await expect(page.getByText(/Sai Htoo Aung checked out at \d{2}:\d{2}/)).toBeVisible();
    await expect(action).toHaveText(/Done for today/);
    await expect(today).toContainText(/Present|Late/);
  });

  await test.step('Attendance Records filtered by Late, then Late & Early', async () => {
    await openMenu(page, 'Attendance', 'Attendance Records');
    await page.getByRole('combobox', { name: 'Period' }).click();
    await page.getByRole('option', { name: 'Last 30 days', exact: true }).click();
    // The status chips became the Status select of the Filter drawer (the period stays in the toolbar).
    await chooseFilter(page, 'Status', /^Late\b/);
    await expect(activeFilters(page)).toContainText('Late');
    const recordRows = page.locator('tr.row');
    await expect(recordRows.first()).toBeVisible();
    await expect(recordRows.filter({ hasNotText: 'Late' })).toHaveCount(0);

    // Late & Early: the two tabs became the Exception select of the Filter drawer.
    await openMenu(page, 'Attendance', 'Late & Early');
    await expect(page.getByRole('columnheader', { name: 'Late by' })).toBeVisible();
    await chooseFilter(page, 'Exception', /^Early departures/);
    await expect(page.getByRole('columnheader', { name: 'Early by' })).toBeVisible();
  });

  await test.step('She requests a check-in correction to 09:05 for Hnin Ei Phyu on a past day: Pending', async () => {
    await openMenu(page, 'Attendance', 'Adjustments');
    await page.getByRole('button', { name: 'Add adjustment' }).click();
    await dialogFocused(page);
    await choose(page, dialog(page), 'Employee', 'Hnin Ei Phyu (EMP006)');
    // The latest earlier day that has a record with both times and no pending request.
    const recorded = dialog(page).locator('.recorded');
    const date = dialog(page).getByRole('textbox', { name: 'Date', exact: true });
    for (let back = 2; back <= 20 && !adjustedDay; back++) {
      await date.fill('');
      await expect(recorded).toHaveAttribute('data-state', 'idle');
      await date.fill(iso(daysFromToday(-back)));
      await expect(recorded).toHaveAttribute('data-state', /found|none/);
      const usable =
        /\d{2}:\d{2} – \d{2}:\d{2}\s*(Present|Late)/.test(await recorded.innerText()) &&
        !/09:05 –/.test(await recorded.innerText()) &&
        (await dialog(page).getByText('A pending request already exists').count()) === 0;
      if (usable) adjustedDay = daysFromToday(-back);
    }
    expect(adjustedDay, 'a recorded working day of Hnin Ei Phyu').not.toBeNull();
    await dialog(page).getByLabel('Correct check-in').fill('09:05');
    await dialog(page)
      .getByRole('textbox', { name: 'Reason' })
      .fill('Card reader missed the punch');
    await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
    const submitted = page.getByText(/ADJ-\d{4} submitted for approval\./);
    await expect(submitted).toBeVisible();
    adjustmentNo = /ADJ-\d{4}/.exec(await submitted.innerText())![0];

    await page.getByRole('searchbox', { name: /Search employee or reason/ }).fill('card reader');
    const request = page.locator('tr.adj-row').filter({ hasText: 'Card reader missed the punch' });
    await expect(request).toHaveCount(1);
    await expect(request).toContainText('09:05');
    // The list shows Pending (the Status filter of the Filter drawer, shown as a chip).
    await expect(activeFilters(page)).toContainText('Pending');
  });

  await test.step('She approves the adjustment; the record shows check-in 09:05 and "Adjusted (ADJ-…)"', async () => {
    const request = page.locator('tr.adj-row').filter({ hasText: 'Card reader missed the punch' });
    await request.getByRole('button', { name: `Approve ${adjustmentNo}` }).click();
    await expect(
      page.getByText(`${adjustmentNo} for Hnin Ei Phyu approved and applied.`),
    ).toBeVisible();
    // The approval is sent when the Undo toast closes.
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 15_000 });
    await expect(request).toHaveCount(0); // no longer pending

    await openMenu(page, 'Attendance', 'Attendance Records');
    await page.getByRole('combobox', { name: 'Period' }).click();
    await page.getByRole('option', { name: 'Last 30 days', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search name or code' }).fill('EMP006');
    // The days-off switch is in the Filter drawer.
    await openFilterDrawer(page);
    await filterDrawer(page).getByRole('checkbox', { name: 'Hide days off & holidays' }).uncheck();
    await closeFilterDrawer(page);
    const record = page.getByRole('row', {
      name: `Open attendance of Hnin Ei Phyu on ${listDate(adjustedDay!)}`,
    });
    await expect(record).toContainText('09:05');
    await record.click();
    await expect(dialog(page)).toContainText(`Adjusted (${adjustmentNo})`);
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await test.step('She adds overtime for Sai Htoo Aung today, 18:00–20:00 (2.0 h, Pending), and approves it', async () => {
    await openMenu(page, 'Attendance', 'Overtime');
    // Wait until the list shows names (not "Employee #12"): the employees have loaded. The form
    // takes the employee list as it is when it opens, and opened earlier its picker stays empty.
    await expect(page.locator('tr.ot-row').first()).toBeVisible();
    await expect(page.locator('tr.ot-row', { hasText: /Employee #\d+/ })).toHaveCount(0);
    const today = iso(new Date());
    await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
    await dialogFocused(page);
    await choose(page, dialog(page), 'Employee', 'Sai Htoo Aung (EMP056)');
    await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(today);
    await dialog(page).getByLabel('Overtime start').fill('18:00');
    await dialog(page).getByLabel('Overtime end').fill('20:00');
    await expect(dialog(page)).toContainText('2.0 h of overtime');
    await dialog(page).getByRole('textbox', { name: 'Reason' }).fill('Month-end report');
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(page.getByText('Overtime entry for Sai Htoo Aung added (2.0 h).')).toBeVisible();

    const entry = page.getByRole('row', { name: `Sai Htoo Aung, ${today}, open details` });
    await expect(entry).toContainText('2.0 h');
    await entry.getByRole('button', { name: 'Approve overtime for Sai Htoo Aung' }).click();
    await expect(page.getByText('Overtime for Sai Htoo Aung approved.')).toBeVisible();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 15_000 });

    // The status tabs became the Status select of the Filter drawer.
    await chooseFilter(page, 'Status', /^Approved/);
    await expect(entry).toContainText('Approved');
  });

  await test.step('She adds a second overtime entry for Sai Htoo Aung and leaves it Pending', async () => {
    const yesterday = iso(daysFromToday(-1));
    await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
    await dialogFocused(page);
    await choose(page, dialog(page), 'Employee', 'Sai Htoo Aung (EMP056)');
    await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(yesterday);
    await dialog(page).getByLabel('Overtime start').fill('18:00');
    await dialog(page).getByLabel('Overtime end').fill('20:00');
    await dialog(page).getByRole('textbox', { name: 'Reason' }).fill('System upgrade support');
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(page.getByText('Overtime entry for Sai Htoo Aung added (2.0 h).')).toBeVisible();

    await chooseFilter(page, 'Status', /^Pending/);
    await expect(
      page.getByRole('row', { name: `Sai Htoo Aung, ${yesterday}, open details` }),
    ).toBeVisible();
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
});
