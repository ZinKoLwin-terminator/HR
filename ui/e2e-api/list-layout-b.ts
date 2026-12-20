import { expect, Locator, Page } from '@playwright/test';
import { mainNav, moduleTabs, openModulePage } from '../e2e/fixtures';

/**
 * Helpers of the list workspace layout and the module ribbon for the real-system flow specs of
 * settings, Excel, cross-module, performance, payroll, overtime policy, recruitment and leave setup.
 * The Filter drawer and "Try it" drawer helpers are the normal-flow ones (normal-flow/helpers.ts).
 */
export {
  activeFilters,
  chooseFilter,
  closeFilterDrawer,
  closeTryIt,
  filterDrawer,
  openFilterDrawer,
  openTryIt,
} from './normal-flow/helpers';
export { mainNav, moduleTabs, openModulePage };

/**
 * Opens a page of a module in the app: the module in the gold ribbon ("Main navigation"), then the
 * page in the module's sidebar or on its Overview page. `module` is the ribbon's label (Settings,
 * Payroll, Recruitment...). Navigating in the app keeps unsaved-changes guards in play.
 */
export async function openPage(page: Page, module: string, link: string) {
  await openModulePage(page, module, link);
}

/**
 * The module ribbon's entry for a module. The ribbon shows icons only by default: each entry is a
 * link named after its module, and the ribbon lists only the modules the user may open.
 */
export const moduleLink = (page: Page, module: string) =>
  mainNav(page).getByRole('link', { name: module, exact: true });

/**
 * Replaces window.print with a counter (call before the first page load). The print header of a
 * printed page (`.print-only .print-header__org`) is where the organization name shows since the
 * list workspace redesign removed it from the shell.
 */
export async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number; print: () => void };
    w.__printCalls = 0;
    w.print = () => {
      w.__printCalls++;
    };
  });
}

/** How often the page called window.print (after stubPrint). */
export const printCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __printCalls?: number }).__printCalls ?? 0);

/** Prints the current view of a list page (its Print menu) and waits for the print call. */
export async function printCurrentView(page: Page) {
  const before = await printCalls(page);
  await page.getByRole('button', { name: /^Print / }).click();
  await page.getByRole('menuitem', { name: /Print current view/ }).click();
  await expect.poll(() => printCalls(page)).toBe(before + 1);
}

/**
 * The group heading row ("Earnings 3 components", "Deductions ...") a row of a grouped list sits
 * under: the nearest heading row above it in the same table body. The salary components list
 * groups its rows this way in one table (it had a table per group before the list workspace).
 */
export const groupHeadingOf = (row: Locator) =>
  row.locator('xpath=preceding-sibling::tr[th[@scope="colgroup"]][1]');

/** The organization name in the header of a printed page. */
export const printedOrganization = (page: Page) =>
  page.locator('.print-only .print-header__org').first();

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The value of one count in a list page's summary beside its title (the list workspace's
 * "label value" pairs, e.g. region "Period totals (sample)": Payslips 42 · Gross … · Net …). A
 * string label matches the whole label.
 */
export const summaryValue = (page: Page, region: string, label: string | RegExp) =>
  page
    .getByRole('region', { name: region, exact: true })
    .locator('.summary__item')
    .filter({
      has: page.locator('.summary__label', {
        hasText: typeof label === 'string' ? new RegExp(`^${escapeRegExp(label)}$`) : label,
      }),
    })
    .locator('.summary__value');

/**
 * Opens the "Try it" drawer of a policy page (Salary Proration, Attendance Bonus) for the rule
 * that is open now, and returns it. Unlike `openTryIt` of the normal flows it picks no rule first.
 */
export async function openTryItDrawer(page: Page) {
  const drawer = page.getByRole('dialog', { name: 'Try it' });
  if ((await drawer.count()) === 0) {
    await page
      .getByRole('button', { name: 'Toggle filters' })
      .filter({ hasText: 'Try it' })
      .click();
  }
  await expect(drawer).toBeVisible();
  return drawer;
}

/**
 * Shows up to 100 rows a page on a list with the list workspace pager ("Rows per page"). Lists
 * that used to show every row now page by 10, so a test's row can sit on a later page.
 */
export async function showRowsPerPage(page: Page, size: 25 | 50 | 100 = 100) {
  const select = page.getByRole('combobox', { name: 'Rows per page' });
  await expect(select).toBeVisible({ timeout: 15_000 });
  await select.selectOption(String(size));
  await expect(select).toHaveValue(String(size));
}

/**
 * Opens the rule for all companies on a policy page (Attendance Bonus, Salary Proration). Since the
 * list workspace layout no rule is open when the page opens: its scope select reads "Select
 * company" until one is chosen, then "Applies to".
 */
export async function openRuleForAllCompanies(page: Page) {
  const chosen = page.getByRole('combobox', { name: 'Applies to', exact: true });
  const none = page.getByRole('combobox', { name: 'Select company', exact: true });
  await expect(chosen.or(none)).toBeVisible({ timeout: 15_000 });
  if ((await none.count()) === 0) return;
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) {
      const box = await none.boundingBox();
      if (!box) throw new Error('Select company is not visible');
      await none.click({ position: { x: box.width - 22, y: box.height / 2 } });
    }
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('option', { name: 'All companies', exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(chosen).toContainText('All companies');
}
