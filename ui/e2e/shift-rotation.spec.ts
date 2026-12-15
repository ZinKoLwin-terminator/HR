import { Locator, Page } from '@playwright/test';
import { dialogFocused, expect, test } from './fixtures';

/**
 * Shift rotation (mock mode): build a pattern, give it to two employees with different cycle
 * starts, and read the A / B / Off days on the work schedule. Everything stays in the in-memory
 * sample data, so the test moves between screens through the sidebar, never with page.goto.
 */

const dialog = (page: Page) => page.getByRole('dialog');
const rows = (page: Page) => page.locator('tr.mat-mdc-row');

const iso = (date: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
};
/** The Monday after today (always in the future, so the rotation is scheduled). */
function nextMonday(): Date {
  const d = new Date();
  d.setDate(d.getDate() + (7 - ((d.getDay() + 6) % 7)));
  return d;
}
const plusDays = (date: Date, days: number) => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};
/** dd/MM/yyyy, the datepicker's typing format. */
const typed = (date: Date) => iso(date).split('-').reverse().join('/');

async function openFromSidebar(page: Page, link: string, url: RegExp) {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const group = nav.getByRole('button', { name: 'Attendance' });
  if ((await group.getAttribute('aria-expanded')) !== 'true') {
    await group.click();
  }
  await nav.getByRole('link', { name: link, exact: true }).click();
  await expect(page).toHaveURL(url);
}

async function pick(page: Page, combobox: Locator, option: string | RegExp) {
  await combobox.click();
  await page.getByRole('option', { name: option }).click();
}

/** Assigns the test pattern to one employee and returns the employee's name. */
async function assignRotation(
  page: Page,
  code: string,
  startsOn: Date,
  cycleStart: Date | null,
): Promise<string> {
  await page.getByRole('searchbox', { name: 'Search name or code' }).fill(code);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText(code);
  const name = (await rows(page).first().locator('.cell-main').first().innerText()).trim();
  await rows(page).first().getByRole('checkbox').check();
  const bar = page.getByRole('region', { name: 'Assign shift to selected employees' });
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'Rotation', exact: true }).click();
  await pick(page, bar.getByRole('combobox', { name: 'Rotation pattern' }), /^E2E-ABO ·/);
  const start = bar.getByRole('textbox', { name: 'Starts on' });
  await start.fill(typed(startsOn));
  await start.press('Tab');
  if (cycleStart) {
    const cycle = bar.getByRole('textbox', { name: 'Cycle starts' });
    await cycle.fill(typed(cycleStart));
    await cycle.press('Tab');
  }
  await bar.getByRole('button', { name: 'Assign to 1 employee' }).click();
  await expect(page.getByText(/1 employee moves to rotation E2E-ABO/)).toBeVisible();
  await expect(rows(page).first()).toContainText('Moves to rotation E2E-ABO');
  return name;
}

/** The week's cells of one employee: Shift name, Off, or the kind (Holiday / Leave are skipped). */
async function weekOf(page: Page, code: string, name: string): Promise<string[]> {
  await page.getByRole('searchbox', { name: 'Search employee' }).fill(code);
  const grid = page.getByRole('region', { name: 'Weekly schedule' });
  const person = grid.locator('tr.person-row');
  // The search is debounced: wait for this employee's row, not the previous one.
  await expect(person).toHaveCount(1);
  await expect(person.locator('th')).toContainText(name);
  const cells = person.locator('td .cell');
  await expect(cells).toHaveCount(7);
  const result: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cell = cells.nth(i);
    const kind = await cell.getAttribute('data-kind');
    result.push(
      kind === 'Shift' ? (await cell.locator('.cell__sub').innerText()).trim() || 'Shift' : kind!,
    );
  }
  return result;
}

/** Holidays and approved leave win over the cycle: compare only the other days. */
function expectCycle(actual: string[], expected: string[]) {
  actual.forEach((cell, i) => {
    if (cell !== 'Holiday' && cell !== 'Leave') expect(cell, `day ${i + 1}`).toBe(expected[i]);
  });
}

test.describe('shift rotation', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('creates a pattern, assigns it with two cycle starts and shows A / B / Off days', async ({
    page,
  }) => {
    test.slow(); // three screens and two assignments
    const monday = nextMonday();

    // 1. A pattern: General Shift × 2, Warehouse Evening × 2, Off × 2 (a six-day cycle).
    await page.goto('/attendance/rotation-patterns');
    await expect(page.locator('tr.pattern-row').first()).toBeVisible();
    await page.getByRole('button', { name: 'Add pattern' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Code').fill('E2E-ABO');
    await dialog(page).getByLabel('Name').fill('E2E day, evening, off');
    await pick(page, dialog(page).getByRole('combobox', { name: 'Step 1 shift' }), /^GEN ·/);
    await dialog(page).getByRole('spinbutton', { name: 'Step 1 days' }).fill('2');
    await dialog(page).getByRole('button', { name: 'Add step' }).click();
    await pick(page, dialog(page).getByRole('combobox', { name: 'Step 2 shift' }), /^WH-PM ·/);
    await dialog(page).getByRole('spinbutton', { name: 'Step 2 days' }).fill('2');
    await dialog(page).getByRole('button', { name: 'Add step' }).click();
    await pick(page, dialog(page).getByRole('combobox', { name: 'Step 3 shift' }), 'Off (day off)');
    await dialog(page).getByRole('spinbutton', { name: 'Step 3 days' }).fill('2');
    await expect(dialog(page).getByText('Cycle: 6 days')).toBeVisible();
    await expect(dialog(page).locator('table.preview tbody tr')).toHaveCount(4);
    await dialog(page).getByRole('button', { name: 'Create pattern' }).click();
    await expect(
      page.getByText('Rotation pattern "E2E day, evening, off" created successfully.'),
    ).toBeVisible();
    await expect(page.locator('tr.pattern-row').filter({ hasText: 'E2E-ABO' })).toContainText(
      '6 days',
    );

    // 2. Two employees from next Monday: one starts the cycle that day, one two days earlier.
    await openFromSidebar(page, 'Shift Assignment', /\/attendance\/shift-assignment/);
    await expect(rows(page).first()).toBeVisible();
    const first = await assignRotation(page, 'EMP002', monday, null);
    const second = await assignRotation(page, 'EMP003', monday, plusDays(monday, -2));

    // 3. Next week's schedule follows each cycle, whatever the weekday.
    await openFromSidebar(page, 'Work Schedules', /\/attendance\/schedules/);
    await page.getByRole('button', { name: 'Next week' }).click();
    const A = 'General Shift';
    const B = 'Warehouse Evening';
    expectCycle(await weekOf(page, 'EMP002', first), [A, A, B, B, 'Off', 'Off', A]);
    expectCycle(await weekOf(page, 'EMP003', second), [B, B, 'Off', 'Off', A, A, B]);
  });
});
