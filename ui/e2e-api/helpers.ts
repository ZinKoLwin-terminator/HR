import { expect, Locator, Page, test } from '@playwright/test';
import { openModulePage } from '../e2e/fixtures';
import { dbAnnotations, dbUse, FLOW_DB, ScenarioId } from './db-tables';

/** Shared helpers for the real-system tests (the mock-mode ones live in `e2e/`). */

/**
 * Data rows of the screen's tables. Redesigned screens use plain tables with their own row classes
 * (`tr.app-row`, `tr.shift-row`, ...), the others still use mat-table (`tr.mat-mdc-row`). Both put
 * their data in `<tbody>` as rows of `<td>` cells. Header rows hold only `<th>`, and the
 * empty-state ("No ... match"), loading and group rows span the table with a single
 * `colspan` cell, so they are left out.
 */
export const rows = (page: Page) => page.locator('tbody > tr:has(> td):not(:has(> td[colspan]))');
export const dialog = (page: Page) => page.getByRole('dialog');
export const alertDialog = (page: Page) => page.getByRole('alertdialog');

/** A short id for this run, written into reasons and remarks so its records can be found later. */
export const RUN_ID = `RS-${Date.now().toString(36).toUpperCase()}`;

/**
 * The business flow a test checks, in plain words: who does what and what the business expects.
 * Pass it as the test's details (`test(title, flow('LV-RS-01', '...'), body)`): the HTML report shows
 * it at the top of the test, even when the test is skipped, followed by the database tables and
 * views the scenario writes and reads (listed in db-tables.ts under its id).
 */
export const flow = (id: ScenarioId, description: string) => ({
  annotation: [{ type: 'Business flow', description }, ...dbAnnotations(dbUse(FLOW_DB, id))],
});

/**
 * One business step of a flow, named in business terms ("HR submits the application for
 * approval"), so the HTML report reads as the business flow. Steps can nest.
 */
export const step = <T>(title: string, body: () => Promise<T>): Promise<T> =>
  test.step(title, body);

/** Flow tests change the database: they run only when someone asks for that explicitly. */
export function requireWrites() {
  test.skip(
    process.env['HRMS_E2E_ALLOW_WRITES'] !== '1',
    'Changes the local database: set HRMS_E2E_ALLOW_WRITES=1 after backing it up.',
  );
}

/** Google Fonts need the internet; a dropped connection must not fail a check of the local system. */
export async function blockWebFonts(page: Page) {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
}

/**
 * Waits until the newest Material dialog has taken its initial focus (see e2e/fixtures.ts). A
 * browser window without the operating system's focus (a --debug run, where the Inspector has it)
 * reports no focus at all, so then it only gives the dialog time to settle.
 */
export async function dialogFocused(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        if (!document.hasFocus()) return true;
        const dialogs = document.querySelectorAll('mat-dialog-container');
        return dialogs[dialogs.length - 1]?.matches(':focus-within') ?? false;
      }),
    )
    .toBe(true);
  await page.waitForTimeout(300);
}

/**
 * Waits until no loading bar is left. Only indeterminate progress bars mean "loading": determinate
 * ones (aria-valuenow set) show data, such as the "used" bars of leave balances.
 */
export async function loaded(page: Page) {
  await expect(page.locator('[role="progressbar"]:not([aria-valuenow])')).toHaveCount(0, {
    timeout: 15_000,
  });
}

/** Waits for a list screen to finish loading from the API. */
export async function listLoaded(page: Page) {
  await loaded(page);
  await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
}

/**
 * Clicks a button that opens a dialog, again if the first click came before the screen was ready
 * (its options still loading from the API), and waits for the dialog.
 */
export async function openDialog(page: Page, buttonName: string) {
  await listLoaded(page);
  await expect(async () => {
    if (!(await dialog(page).isVisible())) {
      await page.getByRole('button', { name: buttonName }).click();
    }
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await dialogFocused(page);
}

/** Opens a Material select by its arrow end (the floating label can cover the centre). */
export async function openSelect(select: Locator) {
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

export async function chooseInDialog(page: Page, name: string, option: string | RegExp) {
  await expect(dialog(page)).toBeVisible();
  await openSelect(dialog(page).getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/**
 * Types into the list's search box and waits until exactly one row is left, holding the text. The
 * text check matters: a single row left over from an earlier search would otherwise pass at once.
 */
export async function findRow(page: Page, searchLabel: RegExp, text: string) {
  await page.getByRole('searchbox', { name: searchLabel }).fill(text);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(text, { timeout: 15_000 });
  return rows(page).first();
}

export async function rowMenu(row: Locator, action: string) {
  await row.getByRole('button', { name: /^Actions for/ }).click();
  await row.page().getByRole('menuitem', { name: action, exact: true }).click();
}

/**
 * Waits for the API's answer to a workflow command (`POST .../{id}/approve`, `/reject`, ...).
 * Approvals on the redesigned screens are sent only when the Undo window of their message has
 * passed, so a test must wait for the call before it looks at the result elsewhere. Start waiting
 * before the click that triggers it.
 */
export function commandSent(page: Page, command: string) {
  return page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(`/${command}`),
    { timeout: 30_000 },
  );
}

/** Weekdays (Tuesday to Thursday) of the next year in a shuffled order, as yyyy-MM-dd. */
export function futureWeekdays(count = 12): string[] {
  const year = new Date().getFullYear() + 1;
  const days: string[] = [];
  for (
    let d = new Date(Date.UTC(year, 1, 1));
    d.getUTCMonth() < 10;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    if ([2, 3, 4].includes(d.getUTCDay())) days.push(d.toISOString().slice(0, 10));
  }
  for (let i = days.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [days[i], days[j]] = [days[j], days[i]];
  }
  return days.slice(0, count);
}

// ---- The list workspace layout (shared/components/list-workspace) --------------------------

/**
 * Opens a page inside the app through the module ribbon and the module's sidebar or Overview page
 * (`openModulePage` of e2e/fixtures.ts), the way a person does: `module` is the ribbon's label
 * ("Employees", "Leave Management", "Fines"...), `link` the page's. Navigating inside the app,
 * not with page.goto, is what the unsaved-changes guard sees.
 */
export async function openMenu(page: Page, module: string, link: string) {
  await openModulePage(page, module, link);
}

/**
 * Opens a list row's details (a dialog or a page) by clicking its first data cell. Lists with row
 * selection start with a checkbox cell, which would select the row instead.
 */
export async function openRow(row: Locator) {
  await row
    .getByRole('cell')
    .filter({ hasNot: row.page().getByRole('checkbox') })
    .first()
    .click();
}

/** The list toolbar's Filter button, which opens the Filter drawer. */
const filterToggle = (page: Page) => page.getByRole('button', { name: 'Toggle filters' }).first();
/** The open Filter drawer of a list page. */
export const filterDrawer = (page: Page) => page.getByRole('dialog', { name: 'Filters' });
/** The chips of the applied Filter drawer filters (and the search), under the page title. */
export const activeFilters = (page: Page) => page.getByRole('group', { name: 'Active filters' });

/** Opens a list page's Filter drawer (the filters other than search and dates live there). */
export async function openFilterDrawer(page: Page) {
  await expect(filterToggle(page)).toBeVisible({ timeout: 15_000 });
  if ((await filterToggle(page).getAttribute('aria-expanded')) !== 'true') {
    await filterToggle(page).click();
  }
  await expect(filterDrawer(page)).toBeVisible();
}

/** Applies and closes the Filter drawer with its Done ("Show 14 employees") button. */
export async function closeFilterDrawer(page: Page) {
  if ((await filterDrawer(page).count()) === 0) return;
  await filterDrawer(page)
    .getByRole('button', { name: /^(Done|Show \d+ \w+)$/ })
    .click();
  await expect(filterDrawer(page)).toHaveCount(0);
}

/**
 * Opens a Material select by its arrow end, again until its list opens (a select does not open
 * while its options load from the API), and chooses an option. A string option matches exactly,
 * a RegExp as written.
 */
export async function chooseOption(select: Locator, option: string | RegExp) {
  const page = select.page();
  await select.waitFor({ timeout: 15_000 });
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) await openSelect(select);
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await list.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(list).toHaveCount(0);
}

/**
 * Chooses an option of a select in a list page's Filter drawer, then applies the drawer (the list
 * is searched again only then).
 */
export async function chooseFilter(page: Page, name: string, option: string | RegExp) {
  await openFilterDrawer(page);
  await chooseOption(filterDrawer(page).getByRole('combobox', { name, exact: true }), option);
  await closeFilterDrawer(page);
}

/**
 * The options of a select in a list page's Filter drawer, as shown. The drawer is left open with
 * the select closed; close it with closeFilterDrawer.
 */
export async function filterOptions(page: Page, name: string): Promise<string[]> {
  await openFilterDrawer(page);
  const select = filterDrawer(page).getByRole('combobox', { name, exact: true });
  await select.waitFor({ timeout: 15_000 });
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) await openSelect(select);
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  const options = (await list.getByRole('option').allInnerTexts()).map((o) => o.trim());
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  return options;
}

/**
 * One count of the summary beside a list page's title ("Total companies 12 | Active 10 | ..."),
 * found by its exact label so "Active" does not match "Inactive". `region` is the summary's name
 * ("Companies summary"); any summary when left out.
 */
export const summaryItem = (page: Page, label: string, region: string | RegExp = /summary$/) =>
  page
    .getByRole('region', { name: region })
    .locator('.summary__item')
    .filter({ has: page.getByText(label, { exact: true }) });

/** The number of a summary count, once it has loaded (a dash shows while it loads). */
export async function summaryCount(
  page: Page,
  label: string,
  region: string | RegExp = /summary$/,
): Promise<number> {
  const item = summaryItem(page, label, region);
  await expect(item).toHaveText(/\d/, { timeout: 15_000 });
  return Number(/\d[\d,]*/.exec(await item.innerText())![0].replace(/,/g, ''));
}

/** A date as typed into the app's date fields (dd/MM/yyyy). `iso` is yyyy-MM-dd. */
export const typedDate = (iso: string) => iso.split('-').reverse().join('/');

/** A month as the app's month fields show and take it (MM/yyyy). `month` is yyyy-MM. */
export const typedMonth = (month: string) => month.split('-').reverse().join('/');

/**
 * Sets a list's period filter (the "Period" / "Joined" select of the toolbar, which lists open on
 * today) to "Custom range" and types the dates (yyyy-MM-dd) into its From – To field. `period` is
 * the select's name, `dates` the field's ("Date" gives "Date from" and "Date to").
 */
export async function customRange(
  page: Page,
  period: string,
  dates: string,
  from: string,
  to: string,
) {
  await chooseOption(page.getByRole('combobox', { name: period, exact: true }), 'Custom range');
  // The calendar opens at once; Material ignores Escape while it is still animating open.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator('mat-calendar')).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  const start = page.getByRole('textbox', { name: `${dates} from` });
  const end = page.getByRole('textbox', { name: `${dates} to` });
  await start.fill(typedDate(from));
  await start.blur();
  // A lone start date covers that day; wait for it before typing the end.
  await expect(end).not.toHaveValue('');
  await end.fill(typedDate(to));
  await end.blur();
}

/** The "Try it" drawer of a policy page (Salary Proration, Attendance Bonus, Fine Policy). */
export const tryItDrawer = (page: Page) => page.getByRole('dialog', { name: 'Try it' });

/**
 * Opens the "Try it" drawer of a policy page, where its sample calculator moved, and returns it.
 * The sample follows the rule open on the page.
 */
export async function openTryIt(page: Page) {
  await page.getByRole('button', { name: 'Toggle filters' }).filter({ hasText: 'Try it' }).click();
  await expect(tryItDrawer(page)).toBeVisible();
  return tryItDrawer(page);
}

/** Closes the "Try it" drawer with its Close button. */
export async function closeTryIt(page: Page) {
  await tryItDrawer(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(tryItDrawer(page)).toHaveCount(0);
}
