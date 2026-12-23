import { Page } from '@playwright/test';
import { dialogFocused, expect, openModulePage, test } from './fixtures';
import { closeFilters, openFilters } from './filters';

const rows = (page: Page) => page.locator('tr.mat-mdc-row');
/** Rows of Attendance records and Late & early (a custom table). */
const recordRows = (page: Page) => page.locator('tr.row');
const dialog = (page: Page) => page.getByRole('dialog');
const confirmDialog = (page: Page) => page.getByRole('alertdialog');
const shiftRows = (page: Page) => page.locator('tr.shift-row');
/** The pager's "Showing 1 – 10 of 42 records". */
const pagerRange = (page: Page) => page.locator('app-list-pager .pager__range');
/** The chips of the applied Filter drawer filters, under the title. */
const activeFilters = (page: Page) => page.getByRole('group', { name: 'Active filters' });
/** A count beside the title, e.g. "Waiting" in the "Overtime summary". */
const summaryCount = (page: Page, summary: string, label: string) =>
  page
    .getByRole('region', { name: summary })
    .locator('.summary__item', { hasText: label })
    .locator('.summary__value');
/** Opens a shift's details dialog from the list, then runs one of its actions. */
async function shiftAction(page: Page, name: string, action: 'Edit shift' | 'Delete') {
  await shiftRows(page).filter({ hasText: name }).click();
  await dialog(page).getByRole('button', { name: action, exact: true }).click();
}

/**
 * Chooses an option in a page filter: in the Filter drawer when the drawer holds the select,
 * otherwise in the toolbar (the date filters stay there).
 */
async function choose(page: Page, name: string, option: string | RegExp, exact = true) {
  const drawer = page.getByRole('dialog', { name: 'Filters' });
  // Let the page render its toolbar first (the Filter button, or the select itself).
  await expect(
    page
      .getByRole('button', { name: 'Toggle filters' })
      .or(page.getByRole('combobox', { name }))
      .first(),
  ).toBeVisible();
  if (await openFilters(page)) {
    const select = drawer.getByRole('combobox', { name });
    // The drawer's selects are named by their labels just after it renders.
    const inDrawer = await select.waitFor({ timeout: 3000 }).then(
      () => true,
      () => false,
    );
    if (inDrawer) {
      await select.click();
      await page.getByRole('option', { name: option, exact }).click();
      await closeFilters(page);
      return;
    }
    await closeFilters(page);
  }
  // Material's label receives the click (and opens the select); Playwright's hit-test would refuse it.
  await page.getByRole('combobox', { name }).click({ force: true });
  await page.getByRole('option', { name: option, exact }).click();
}

/** Same, but for a dropdown inside the open dialog (page filters can share the label). */
async function chooseInDialog(page: Page, name: string, option: string | RegExp, exact = true) {
  await expect(dialog(page)).toBeVisible();
  await dialogFocused(page);
  await dialog(page).getByRole('combobox', { name }).click();
  await page.getByRole('option', { name: option, exact }).click();
}
/**
 * The first request row with Approve / Reject. The signed-in demo user (EMP002) cannot decide their
 * own requests, so their rows have none.
 */
const decidableRow = (page: Page, rowClass: 'ot-row' | 'adj-row') =>
  page.locator(`tr.${rowClass}:has(.decide__approve)`).first();

const localIso = (daysAgo: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

test.describe('attendance dashboard', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('shows the day, its rate, charts and lists, and moves between days', async ({ page }) => {
    await page.goto('/attendance/dashboard');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Attendance dashboard' }),
    ).toBeVisible();

    const summary = page.getByRole('region', { name: 'Attendance summary' });
    await expect(summary.getByText('Scheduled')).toBeVisible();
    await expect(summary.getByText('Checked in')).toBeVisible();
    await expect(summary.getByText('Absent')).toBeVisible();
    for (const name of [
      'Attendance rate',
      'By department',
      'Last 14 days',
      'Late arrivals',
      'On leave or half day',
    ]) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Today' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Next day' })).toBeDisabled();
    const scheduled = async () =>
      Number(await summary.locator('.kpi').first().locator('.kpi__value').innerText());

    // The chart: 14 days ending today. Open the latest earlier day somebody worked.
    const columns = page.getByRole('group', { name: 'Last 14 days' }).getByRole('button');
    await expect(columns).toHaveCount(14);
    await expect(columns.last()).toHaveAttribute('aria-pressed', 'true');
    const labels = await columns.evaluateAll((els) =>
      els.map((e) => e.getAttribute('aria-label') ?? ''),
    );
    let worked = 12;
    while (worked > 0 && !/\d+ scheduled/.test(labels[worked])) worked--;
    await columns.nth(worked).click();
    await expect(page.getByRole('button', { name: 'Today' })).toBeEnabled();
    await expect(columns.last()).toHaveAttribute('aria-label', labels[worked]);
    expect(await scheduled()).toBeGreaterThan(0);
    await expect(page.locator('.rate__value')).toHaveText(/^\d+%$/);
    await expect(page.locator('.dept').first()).toBeVisible();

    // Keyboard: arrow to the previous day and open it.
    const before = labels[worked - 1];
    await columns.last().focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(columns.last()).toHaveAttribute('aria-label', before);

    // A past Sunday: nobody works, so a banner offers the Saturday (or latest working day) before.
    const sunday = new Date();
    do {
      sunday.setDate(sunday.getDate() - 1);
    } while (sunday.getDay() !== 0);
    const p = (n: number) => String(n).padStart(2, '0');
    // The stepper's hidden date field takes dd/MM/yyyy and opens the day as soon as it is complete.
    const dateInput = page.getByLabel('Date', { exact: true });
    await dateInput.fill(
      `${p(sunday.getDate())}/${p(sunday.getMonth() + 1)}/${sunday.getFullYear()}`,
    );
    const banner = page.getByRole('note');
    await expect(banner).toContainText("Sunday isn't a working day for most shifts.");
    expect(await scheduled()).toBe(0);
    await expect(page.getByText('Nobody was scheduled on this day.')).toBeVisible();
    await banner.getByRole('button', { name: /^Show / }).click();
    await expect(banner).toBeHidden();
    expect(await scheduled()).toBeGreaterThan(0);
  });
});

test.describe('attendance records', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('filters by department, status and period, pages and opens a record', async ({ page }) => {
    const period = page.getByRole('combobox', { name: 'Period' });
    const choosePeriod = async (name: string) => {
      await period.click();
      await page.getByRole('option', { name, exact: true }).click();
    };

    await page.goto('/attendance/records');
    await expect(period).toContainText('Today');
    await choosePeriod('Last 30 days');
    await expect(recordRows(page)).toHaveCount(10);
    await expect(pagerRange(page)).toContainText(/Showing\s+1\s*–\s*10\s+of\s+\d+\s+records/);
    // Every filter but the period is in the Filter drawer.
    await openFilters(page);
    await expect(page.getByRole('checkbox', { name: 'Hide days off & holidays' })).toBeChecked();
    await choose(page, 'Department', 'Engineering');
    await expect(recordRows(page).filter({ hasNotText: 'Engineering' })).toHaveCount(0);

    await choose(page, 'Status', /^Late\b/);
    await expect(activeFilters(page)).toContainText('Late');
    await expect(recordRows(page).first()).toBeVisible();
    await expect(recordRows(page).filter({ hasNotText: 'Late' })).toHaveCount(0);

    await activeFilters(page).getByRole('button', { name: 'Clear all filters' }).click();
    await expect(activeFilters(page)).toHaveCount(0);
    // Back to today. A custom range opens the calendar; a typed start date applies once it is
    // closed (the range ends today).
    await choosePeriod('Today');
    await expect(period).toContainText('Today');
    await choosePeriod('Custom range');
    await expect(page.getByRole('dialog').locator('mat-calendar')).toBeVisible();
    // Material ignores Escape while the calendar is still animating open: press it again until
    // the calendar has closed, instead of guessing how long the animation takes.
    await expect(async () => {
      await page.keyboard.press('Escape');
      await expect(page.locator('mat-calendar')).toHaveCount(0, { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    const start = new Date();
    start.setDate(start.getDate() - 29);
    const p2 = (n: number) => String(n).padStart(2, '0');
    const from = page.getByRole('textbox', { name: 'Date from' });
    await from.fill(`${p2(start.getDate())}/${p2(start.getMonth() + 1)}/${start.getFullYear()}`);
    await from.blur();
    await page.getByRole('button', { name: 'Page 2', exact: true }).click();
    await expect(pagerRange(page)).toContainText(/Showing\s+11\s*–\s*20\s+of/);

    await page.getByRole('searchbox', { name: 'Search name or code' }).fill('carter');
    await expect(recordRows(page).first()).toContainText('Daniel Carter');
    await expect(recordRows(page).filter({ hasNotText: 'Daniel Carter' })).toHaveCount(0);

    // A row opens the read-only record dialog by keyboard.
    await recordRows(page).first().focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toContainText('Daniel Carter');
    await expect(dialog(page)).toContainText('Check-in');
    await expect(dialog(page)).toContainText('Grace period');
    await expect(dialog(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(dialog(page)).toHaveCount(0);
  });

  test('switches between late arrivals and early departures', async ({ page }) => {
    await page.goto('/attendance/exceptions');
    const summary = 'Late arrivals & early departures summary';
    await expect(summaryCount(page, summary, 'Late arrivals')).toHaveText(/^\d+$/);
    await expect(summaryCount(page, summary, 'Early departures')).toHaveText(/^\d+$/);
    await expect(recordRows(page).first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Late by' })).toBeVisible();
    await expect(pagerRange(page)).toContainText('late arrivals');

    // The delay and the view are in the Filter drawer.
    await choose(page, 'Minimum delay', '30 min+');
    await expect(activeFilters(page)).toContainText('30 min+');
    await expect(page.locator('.delay').filter({ hasText: /^([0-9]|[12][0-9]) min$/ })).toHaveCount(
      0,
    );

    await choose(page, 'Exception', /^Early departures/);
    await expect(page).toHaveURL(/view=early/);
    await expect(page.getByRole('columnheader', { name: 'Early by' })).toBeVisible();
    await expect(pagerRange(page)).toContainText('early departures');

    await choose(page, 'Exception', /^Late arrivals/);
    await expect(page).not.toHaveURL(/view=early/);
    await expect(page.getByRole('columnheader', { name: 'Late by' })).toBeVisible();

    await page.goto('/attendance/exceptions?view=early');
    await expect(page.getByRole('columnheader', { name: 'Early by' })).toBeVisible();
  });
});

test.describe('check in / check out', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('shows the clock, shift and recent attendance, and records a punch when available', async ({
    page,
  }) => {
    await page.goto('/attendance/check-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Check in / out' })).toBeVisible();
    await expect(page.locator('.clock__hm')).toHaveText(/^\d{2}:\d{2}$/);
    await expect(page.getByText(/General Shift · 09:00 – 18:00/)).toBeVisible();
    await expect(
      page.getByRole('table', { name: /Recent attendance/ }).locator('tbody tr'),
    ).toHaveCount(8);

    // One button whose label follows the day (depends on the day the tests run): perform it.
    const action = page.locator('button.big');
    const label = (await action.textContent()) ?? '';
    if (/Check out/.test(label)) {
      await action.click();
      await expect(page.getByText(/checked out at \d{2}:\d{2}/)).toBeVisible();
      await expect(action).toHaveText(/Done for today/);
      await expect(action).toBeDisabled();
    } else if (/Check in/.test(label)) {
      await action.click();
      await expect(page.getByText(/checked in at \d{2}:\d{2}/)).toBeVisible();
      await expect(action).toHaveText(/Check out/);
      await expect(action).toBeEnabled();
    } else {
      await expect(action).toHaveText(/Done for today|On leave today/);
      await expect(action).toBeDisabled();
    }
  });

  // ATT-51: working on a holiday is Present, never Late, and the screen says why.
  test('says that today is a holiday and records a late arrival as Present', async ({ page }) => {
    // 2026-11-20 is the sample holiday "Company Foundation Day"; 11:59 is long after 09:00 + 15 min.
    await page.clock.install({ time: new Date('2026-11-20T11:59:00') });
    await page.goto('/attendance/check-in');
    await expect(page.getByRole('note')).toContainText('Holiday: Company Foundation Day.');
    await expect(page.locator('.ring__label')).toHaveText('Holiday');
    await expect(page.locator('.hint')).toContainText('recorded as Present with no late minutes');

    await page.getByRole('button', { name: 'Check in anyway' }).click();
    await expect(
      page.getByText(/checked in at \d{2}:\d{2} — worked on a holiday, recorded as Present\./),
    ).toBeVisible();
    await expect(page.locator('.today')).toContainText('Recorded as Present');
    await expect(page.locator('.today')).not.toContainText('Late');
  });
});

test.describe('shift management', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('validates times, creates, edits and deletes a shift; protects assigned shifts', async ({
    page,
  }) => {
    // One long flow (about 15 steps, 14-26 s on an idle machine): triple the timeout under load.
    test.slow();
    await page.goto('/attendance/shifts');
    await expect(shiftRows(page)).toHaveCount(5);
    await expect(shiftRows(page).filter({ hasText: 'General Shift' })).toContainText(
      '09:00 – 18:00',
    );
    await expect(shiftRows(page).filter({ hasText: 'General Shift' })).toContainText('Mon–Fri');

    await page.getByRole('button', { name: 'Add shift' }).click();
    // Type only once the dialog has moved focus to its first field (see dialogFocused).
    await dialogFocused(page);
    await dialog(page).getByLabel('Shift code').fill('EVE');
    await dialog(page).getByLabel('Shift name').fill('Evening Support');
    await dialog(page).getByLabel('Start time').fill('18:00');
    await dialog(page).getByLabel('End time').fill('09:00');
    await dialog(page).getByLabel('Shift name').click();
    // An end time before the start time is an overnight shift (ends the next morning).
    await expect(dialog(page).getByText('Overnight · ends next day')).toBeVisible();
    await dialog(page).getByLabel('End time').fill('18:00');
    await dialog(page).getByLabel('Shift name').click();
    await expect(
      dialog(page).getByText(/End time must be different from the start time/),
    ).toBeVisible();
    await dialog(page).getByLabel('End time').fill('22:00');
    await expect(dialog(page).getByText('Overnight · ends next day')).toBeHidden();

    // Working days: remove Friday
    await dialog(page).getByRole('button', { name: 'Friday' }).click();

    await dialog(page).getByRole('button', { name: 'Create shift' }).click();
    await expect(page.getByText('Shift "Evening Support" created successfully.')).toBeVisible();
    await expect(shiftRows(page).filter({ hasText: 'Evening Support' })).toContainText('Mon–Thu');
    await expect(shiftRows(page)).toHaveCount(6);

    // Edit: the code is locked
    await shiftAction(page, 'Evening Support', 'Edit shift');
    await expect(dialog(page).getByLabel('Shift code')).toBeDisabled();
    // Wait for the dialog's initial focus (first enabled field). Filling earlier races with it: the
    // dialog moves focus to Shift name after fill focused the grace field, so "20" landed in the name.
    await expect(dialog(page).getByLabel('Shift name')).toBeFocused();
    await dialog(page).getByLabel('Late grace period').fill('20');
    await expect(dialog(page).getByLabel('Late grace period')).toHaveValue('20');
    await expect(dialog(page).getByLabel('Shift name')).toHaveValue('Evening Support');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Shift "Evening Support" updated successfully.')).toBeVisible();

    // Duplicate code is refused by the data rules
    await page.getByRole('button', { name: 'Add shift' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Shift code').fill('GEN');
    await dialog(page).getByLabel('Shift name').fill('Copy');
    await dialog(page).getByRole('button', { name: 'Create shift' }).click();
    await expect(dialog(page).getByText('Shift code "GEN" already exists.').first()).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    // Assigned shifts cannot be deleted; unused ones can
    await shiftAction(page, 'General Shift', 'Delete');
    await confirmDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/assigned employee\(s\)/)).toBeVisible();
    await shiftAction(page, 'Evening Support', 'Delete');
    await confirmDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Shift "Evening Support" deleted.')).toBeVisible();
    await expect(shiftRows(page)).toHaveCount(5);
  });
});

test.describe('shift assignment', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('assigns a shift to several employees at once', async ({ page }) => {
    await page.goto('/attendance/shift-assignment');
    await expect(rows(page).first()).toBeVisible();
    // The selection bar only appears once employees are selected.
    await expect(
      page.getByRole('region', { name: 'Assign shift to selected employees' }),
    ).toHaveCount(0);

    await choose(page, 'Department', 'Customer Support');
    await expect(rows(page).first()).toContainText('Customer Support');
    await expect(rows(page).filter({ hasNotText: 'Support Rotational' })).toHaveCount(0);

    await page.getByRole('checkbox', { name: 'Select all rows on this page' }).check();
    const count = await rows(page).count();
    await expect(page.getByText(`${count} employees selected`)).toBeVisible();
    await expect(page.getByText(new RegExp(`Now: ${count} on Support Rotational`))).toBeVisible();

    await page.getByRole('combobox', { name: 'Assign shift' }).click();
    await page.getByRole('option', { name: /Warehouse Morning/ }).click();
    await page.getByRole('button', { name: `Assign to ${count} employees` }).click();
    await expect(
      page.getByText(new RegExp(`${count} employees move to Warehouse Morning`)),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Assign shift to selected employees' }),
    ).toHaveCount(0);
    await expect(rows(page).filter({ hasNotText: 'Warehouse Morning' })).toHaveCount(0);
    await expect(rows(page).filter({ hasText: 'Updated' })).toHaveCount(count);

    // Employees already on the chosen shift are skipped
    await choose(page, 'Shift', /^Warehouse Morning/);
    await expect(rows(page).filter({ hasNotText: 'Warehouse Morning' })).toHaveCount(0);
    await rows(page).first().getByRole('checkbox').check();
    await expect(page.getByText('1 employee selected')).toBeVisible();
    await page.getByRole('combobox', { name: 'Assign shift' }).click();
    await page.getByRole('option', { name: /Warehouse Morning/ }).click();
    await expect(page.getByText('1 skipped, already on it')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assign to 0 employees' })).toBeDisabled();
    await page.getByRole('button', { name: 'Clear selection' }).click();
    await expect(
      page.getByRole('region', { name: 'Assign shift to selected employees' }),
    ).toHaveCount(0);
  });

  /** Types a date into "Starts on" (dd/MM/yyyy, the datepicker's typing format). */
  async function startsOn(page: Page, iso: string) {
    const [y, m, d] = iso.split('-');
    const input = page.getByRole('textbox', { name: 'Starts on' });
    await input.fill(`${d}/${m}/${y}`);
    await input.press('Tab');
  }

  test('schedules a move for a later date: the current shift stays and "Moves to" shows', async ({
    page,
  }) => {
    const from = localIso(-9); // nine days ahead
    await page.goto('/attendance/shift-assignment');
    await choose(page, 'Department', 'Customer Support');
    await expect(rows(page).first()).toContainText('Support Rotational');
    const row = rows(page).first();
    const code = /EMP\d{3}/.exec(await row.innerText())![0];
    await row.getByRole('checkbox').check();
    await expect(page.getByText('1 employee selected')).toBeVisible();

    await page.getByRole('combobox', { name: 'Assign shift' }).click();
    await page.getByRole('option', { name: /Warehouse Morning/ }).click();
    await startsOn(page, from);
    await page.getByRole('button', { name: 'Assign to 1 employee' }).click();

    await expect(
      page.getByText(`1 employee moves to Warehouse Morning from ${from}`),
    ).toBeVisible();
    const moved = rows(page).filter({ hasText: code });
    // Still on the old shift until the start date; the Since column announces the move.
    await expect(moved).toContainText('Support Rotational');
    await expect(moved).toContainText(`Moves to Warehouse Morning on ${from}`);
    await expect(moved).toContainText('Updated');

    // A second move waits beside the first; HR then cancels only the first one.
    const later = localIso(-16);
    await moved.getByRole('checkbox').check();
    await page.getByRole('combobox', { name: 'Assign shift' }).click();
    await page.getByRole('option', { name: /Warehouse Evening/ }).click();
    await startsOn(page, later);
    await page.getByRole('button', { name: 'Assign to 1 employee' }).click();
    await expect(moved.locator('.moves__item')).toHaveText([
      new RegExp(`Moves to Warehouse Morning on ${from}`),
      new RegExp(`Moves to Warehouse Evening on ${later}`),
    ]);
    await moved
      .getByRole('button', { name: new RegExp(`to Warehouse Morning on ${from}$`) })
      .click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel move' }).click();
    await expect(page.getByText('1 scheduled move cancelled')).toBeVisible();
    await expect(moved.locator('.moves__item')).toHaveText([
      new RegExp(`Moves to Warehouse Evening on ${later}`),
    ]);
  });

  test('the "No shift yet" filter lists employees who still need a shift', async ({ page }) => {
    // The sample data gives everyone a shift: clear one on the employee form first.
    await page.goto('/employees/5/edit');
    await page.getByRole('combobox', { name: 'Work shift' }).click({ force: true });
    await page.getByRole('option', { name: '— None —' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/updated successfully/)).toBeVisible();

    // Navigate inside the app: a reload would drop the in-memory change.
    await openModulePage(page, 'Attendance', 'Shift Assignment');
    await expect(page).toHaveURL(/\/attendance\/shift-assignment/);

    // The count beside the title, and a choice of the Shift filter.
    await expect(summaryCount(page, 'Shift assignment summary', 'No shift yet')).toHaveText('1');
    await choose(page, 'Shift', 'No shift yet (1)');
    await expect(activeFilters(page)).toContainText('No shift yet');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('EMP005');
    await expect(rows(page).first()).toContainText('No shift assigned');
    await expect(
      rows(page)
        .first()
        .getByRole('button', { name: /^Assign shift to/ }),
    ).toBeVisible();

    // A shift replaces the "No shift yet" filter.
    await choose(page, 'Shift', /^Warehouse Morning/);
    await expect(activeFilters(page)).toContainText('Warehouse Morning');
    await expect(activeFilters(page)).not.toContainText('No shift yet');
    await expect(rows(page).filter({ hasNotText: 'Warehouse Morning' })).toHaveCount(0);
  });

  test('a start date in the past is refused under the field', async ({ page }) => {
    await page.goto('/attendance/shift-assignment');
    await expect(rows(page).first()).toBeVisible();
    await rows(page).first().getByRole('checkbox').check();
    await page.getByRole('combobox', { name: 'Assign shift' }).click();
    await page.getByRole('option', { name: /Warehouse Evening/ }).click();
    await startsOn(page, localIso(2));
    await page.getByRole('button', { name: 'Assign to 1 employee' }).click();

    const region = page.getByRole('region', { name: 'Assign shift to selected employees' });
    await expect(region.getByRole('alert')).toHaveText('The start date cannot be before today.');
    await expect(page.getByRole('textbox', { name: 'Starts on' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    // Nothing changed and the selection stays for a corrected date.
    await expect(page.getByText('1 employee selected')).toBeVisible();
    await expect(rows(page).filter({ hasText: 'Updated' })).toHaveCount(0);
  });
});

test.describe('work schedules', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('shows the weekly roster and moves between weeks', async ({ page }) => {
    await page.goto('/attendance/schedules');
    const grid = page.getByRole('region', { name: 'Weekly schedule' });
    const people = grid.locator('tr.person-row');
    await expect(people.first()).toBeVisible();
    expect(await people.count()).toBeGreaterThan(50);
    await expect(page.getByRole('button', { name: 'This week' })).toBeDisabled();
    await expect(grid.locator('thead').getByRole('columnheader')).toHaveCount(8);
    await expect(grid.locator('.cell[data-kind="Shift"]').first()).toBeVisible();
    await expect(grid.locator('.cell[data-kind="Off"]').first()).toBeVisible();
    await expect(grid.locator('tr.group-row').first()).toBeVisible();

    const label = page.locator('.week-label');
    const initial = await label.innerText();
    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(label).not.toHaveText(initial);
    await expect(page.getByRole('button', { name: 'This week' })).toBeEnabled();
    await page.getByRole('button', { name: 'This week' }).click();
    await expect(label).toHaveText(initial);

    await page.getByRole('button', { name: 'None' }).click();
    await expect(grid.locator('tr.group-row')).toHaveCount(0);

    const all = await people.count();
    await choose(page, 'Department', 'Human Resources');
    await expect.poll(async () => people.count()).toBeLessThan(all);
  });
});

test.describe('overtime', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('approves with undo, rejects with remarks, adds and validates overtime', async ({
    page,
  }) => {
    await page.goto('/attendance/overtime');
    const otRows = page.locator('tr.ot-row');
    const pendingCount = async () =>
      Number(await summaryCount(page, 'Overtime summary', 'Waiting').innerText());

    // Pending first (the Status filter of the drawer)
    await expect(activeFilters(page)).toContainText('Pending');
    await expect(otRows.first()).toBeVisible();
    const pending = await pendingCount();
    expect(pending).toBeGreaterThan(2);

    // Approve from the row, then undo
    await decidableRow(page, 'ot-row')
      .getByRole('button', { name: /^Approve overtime for/ })
      .click();
    await expect(page.getByText(/Overtime for .* approved\./)).toBeVisible();
    await expect.poll(pendingCount).toBe(pending - 1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(pendingCount).toBe(pending);

    // Approve and let the Undo window close: the approval is sent
    await decidableRow(page, 'ot-row')
      .getByRole('button', { name: /^Approve overtime for/ })
      .click();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 15_000 });
    await expect.poll(pendingCount).toBe(pending - 1);

    // Reject needs remarks
    await decidableRow(page, 'ot-row')
      .getByRole('button', { name: /^Reject overtime for/ })
      .click();
    await dialog(page).getByRole('button', { name: 'Reject' }).click();
    await expect(dialog(page).getByText('Add a reason so the employee knows why.')).toBeVisible();
    await dialog(page).getByPlaceholder('Shown to the employee').fill('Not pre-approved');
    await dialog(page).getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText(/Overtime for .* rejected\./)).toBeVisible();
    await expect.poll(pendingCount).toBe(pending - 2);

    // Decided entries say who decided and can only be viewed
    await choose(page, 'Status', /^Rejected/);
    await expect(otRows.first()).toContainText(/by \S/);
    await otRows.first().click();
    await expect(dialog(page)).toContainText(/Rejected by/);
    await expect(dialog(page).getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // New entry: shift end shown, live total, quick reason
    await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(dialog(page).getByText('Employee is required.')).toBeVisible();
    await chooseInDialog(page, 'Employee', 'Su Myat Noe (EMP002)');
    await expect(dialog(page)).toContainText('Shift ends at 18:00');
    await dialog(page).getByLabel('Date').fill('2026-01-05');
    await dialog(page).getByRole('button', { name: 'Month-end processing' }).click();
    await dialog(page).getByLabel('Overtime end').fill('18:05');
    await expect(
      dialog(page)
        .getByText(/between 15 minutes and 12 hours/)
        .first(),
    ).toBeVisible();
    await dialog(page).getByLabel('Overtime end').fill('19:42');
    await expect(dialog(page)).toContainText('1.7 h of overtime');
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(page.getByText(/Overtime entry for .* added/)).toBeVisible();

    // A second entry for the same day is refused
    await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
    await chooseInDialog(page, 'Employee', 'Su Myat Noe (EMP002)');
    await dialog(page).getByLabel('Date').fill('2026-01-05');
    await dialog(page).getByRole('button', { name: 'Inventory count' }).click();
    await dialog(page).getByLabel('Overtime end').fill('20:00');
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(
      dialog(page)
        .getByText(/already recorded/)
        .first(),
    ).toBeVisible();
  });
});

test.describe('attendance adjustments', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('approves with undo and rejects with remarks; requests and deletes a pending one', async ({
    page,
  }) => {
    test.setTimeout(90_000); // two decisions wait out their Undo windows
    await page.goto('/attendance/adjustments');
    const adjRows = page.locator('tr.adj-row');
    const pendingCount = async () =>
      Number(await summaryCount(page, 'Adjustments summary', 'Waiting').innerText());

    // Pending first (the Status filter of the drawer)
    await expect(activeFilters(page)).toContainText('Pending');
    await expect(adjRows.first()).toBeVisible();
    const pending = await pendingCount();
    expect(pending).toBeGreaterThanOrEqual(3);

    // Approve from the row, undo, then approve for real
    await decidableRow(page, 'adj-row')
      .getByRole('button', { name: /^Approve ADJ-/ })
      .click();
    await expect(page.getByText(/ADJ-\d{4} for .* approved and applied\./)).toBeVisible();
    await expect.poll(pendingCount).toBe(pending - 1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(pendingCount).toBe(pending);
    await decidableRow(page, 'adj-row')
      .getByRole('button', { name: /^Approve ADJ-/ })
      .click();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 15_000 });
    await expect.poll(pendingCount).toBe(pending - 1);

    // Reject needs remarks
    await decidableRow(page, 'adj-row')
      .getByRole('button', { name: /^Reject ADJ-/ })
      .click();
    await expect(dialog(page)).toContainText('Recorded');
    await dialog(page).getByRole('button', { name: 'Reject' }).click();
    await expect(dialog(page).getByText('Add a reason so the employee knows why.')).toBeVisible();
    await dialog(page).getByPlaceholder('Shown to the employee').fill('Times do not match the log');
    await dialog(page).getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText(/ADJ-\d{4} for .* rejected/)).toBeVisible();
    await expect.poll(pendingCount).toBe(pending - 2);

    // New request: shows the recorded day and starts from its times, needs a change, checks the order
    await page.getByRole('button', { name: 'Add adjustment' }).click();
    await chooseInDialog(page, 'Employee', 'Su Myat Noe (EMP002)');
    // The latest day, from 3 days ago, with both times recorded and no pending request: whatever today
    // is, weekends, holidays, leave and absences are passed over.
    const recorded = dialog(page).locator('.recorded');
    let date = '';
    for (let daysAgo = 3; daysAgo <= 20 && !date; daysAgo++) {
      // The label reads "Date *" (required), so not an exact match.
      await dialog(page).getByLabel('Date').fill('');
      await expect(recorded).toHaveAttribute('data-state', 'idle'); // not the last day's answer
      await dialog(page).getByLabel('Date').fill(localIso(daysAgo));
      await expect(recorded).toHaveAttribute('data-state', /found|none/);
      const usable =
        /\d{2}:\d{2} – \d{2}:\d{2}\s*(Present|Late)/.test(await recorded.innerText()) &&
        (await dialog(page).getByText('A pending request already exists').count()) === 0;
      if (usable) date = localIso(daysAgo);
    }
    expect(date, 'a recorded working day').not.toBe('');
    await dialog(page).getByRole('button', { name: 'Forgot to check in' }).click();
    await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
    await expect(dialog(page)).toContainText('Nothing changes yet');

    await dialog(page).getByLabel('Correct check-in').fill('08:50');
    await dialog(page).getByLabel('Correct check-out').fill('08:00');
    await expect(dialog(page)).toContainText('Check-out must be after check-in.');

    await dialog(page).getByLabel('Correct check-out').fill('18:20');
    await expect(dialog(page)).toContainText('After approval');
    await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
    await expect(page.getByText(/ADJ-\d{4} submitted for approval\./)).toBeVisible();

    await page
      .getByRole('searchbox', { name: /Search employee or reason/ })
      .fill('forgot to check in');
    await expect(adjRows).not.toHaveCount(0);
    const mine = adjRows.filter({ hasText: '08:50' }).filter({ hasText: '18:20' });
    await expect(mine).toHaveCount(1);

    // Duplicate pending request for the same day: warned at once, refused on submit
    await page.getByRole('button', { name: 'Add adjustment' }).click();
    await chooseInDialog(page, 'Employee', 'Su Myat Noe (EMP002)');
    await dialog(page).getByLabel('Date').fill(date);
    await expect(dialog(page)).toContainText('A pending request already exists');
    await dialog(page).getByLabel('Correct check-in').fill('08:40');
    await dialog(page).getByRole('button', { name: 'Device was offline' }).click();
    await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
    await expect(dialog(page).locator('.banner')).toContainText(/pending request already exists/);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    // Delete the pending request from its details (there is no Edit)
    await mine.click();
    await expect(dialog(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await confirmDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/ADJ-\d{4} deleted\./)).toBeVisible();
    await expect(mine).toHaveCount(0);
  });

  test('approving an adjustment updates the attendance record', async ({ page }) => {
    await page.goto('/attendance/adjustments');
    await page.getByRole('button', { name: 'Add adjustment' }).click();
    const date = localIso(4);
    await chooseInDialog(page, 'Employee', 'Daniel Carter (EMP005)');
    await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(date);
    await expect(dialog(page).locator('.recorded')).toHaveAttribute('data-state', 'found');
    await dialog(page).getByLabel('Correct check-in').fill('07:11');
    await dialog(page).getByLabel('Correct check-out').fill('19:44');
    await dialog(page).getByRole('textbox', { name: 'Reason' }).fill('Test correction');
    await dialog(page).getByRole('button', { name: 'Submit adjustment' }).click();
    await expect(page.getByText(/submitted for approval/)).toBeVisible();

    await page
      .getByRole('searchbox', { name: /Search employee or reason/ })
      .fill('test correction');
    // Wait for the search to narrow the list to our request before acting on a row.
    const rowsFound = page.locator('tr.adj-row');
    await expect(rowsFound).toHaveCount(1);
    await expect(rowsFound.first()).toContainText('07:11');
    await expect(rowsFound.first()).toContainText('19:44');
    await rowsFound
      .first()
      .getByRole('button', { name: /^Approve ADJ-/ })
      .click();
    await expect(page.getByText(/approved and applied/)).toBeVisible();
    // The approval is sent when the Undo toast closes.
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 15_000 });

    // Navigate inside the app (a full reload would reset the sample data)
    await openModulePage(page, 'Attendance', 'Attendance Records');
    // The list opens on today; the corrected day (4 days ago) is within "Last 7 days" (the period
    // stays in the toolbar). Show days off too (in the Filter drawer) in case it was one.
    await page.getByRole('combobox', { name: 'Period' }).click();
    await page.getByRole('option', { name: 'Last 7 days', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search name or code' }).fill('daniel carter');
    await openFilters(page);
    await page.getByRole('checkbox', { name: 'Hide days off & holidays' }).uncheck();
    await closeFilters(page);
    const corrected = recordRows(page).filter({ hasText: '07:11' });
    await expect(corrected).toHaveCount(1);
    await expect(corrected).toContainText('19:44');
    await corrected.click();
    await expect(dialog(page)).toContainText('Manual');
  });
});

test.describe('attendance on mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'Mobile only');

  test('dashboard and records stay usable on a phone', async ({ page }) => {
    await page.goto('/attendance/dashboard');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Attendance dashboard' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Attendance summary' }).locator('.kpi').first(),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);

    await page.goto('/attendance/records');
    // The list opens on today, which has no records on a weekend: look at the last 30 days.
    await page.getByRole('combobox', { name: 'Period' }).click();
    await page.getByRole('option', { name: 'Last 30 days', exact: true }).click();
    await expect(recordRows(page).first()).toBeVisible();
    // Secondary columns are hidden, but employee and status remain, without a page scroll.
    await expect(page.getByRole('columnheader', { name: 'Employee' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Status' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Overtime' })).toBeHidden();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
  });
});
