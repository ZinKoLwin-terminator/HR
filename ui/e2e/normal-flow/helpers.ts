import { expect, Locator, Page } from '@playwright/test';
import { mainNav, openModulePage, signedOutTest } from '../fixtures';

/**
 * Shared steps of the normal-flow tests. Each flow starts signed out and signs in as the person
 * who does the first step, as in docs/BUSINESS-FLOW-LEARNING-GUIDE.md. The mock data lives in
 * memory: navigate inside the app (menu links, buttons), never `page.goto` after signing in,
 * which reloads the app and resets the data.
 */
export const test = signedOutTest;
export { expect };

/** The sample accounts of the guide (mock mode; the demo password, not a real one). */
export const PEOPLE = {
  suMyatNoe: {
    name: 'Su Myat Noe',
    email: 'sumyat.noe@apexhorizon.example',
    role: 'HR Administrator',
  },
  thuraAung: {
    name: 'Thura Aung',
    email: 'thura.aung@apexhorizon.example',
    role: 'Department Manager',
  },
  mayThuKyaw: {
    name: 'May Thu Kyaw',
    email: 'maythu.kyaw@apexhorizon.example',
    role: 'Payroll Officer',
  },
  sophiaBennett: {
    name: 'Sophia Bennett',
    email: 'sophia.bennett@apexhorizon.example',
    role: 'Recruiter',
  },
  yeYintNaing: {
    name: 'Ye Yint Naing',
    email: 'yeyint.naing@apexhorizon.example',
    role: 'HR Officer',
  },
  danielCarter: {
    name: 'Daniel Carter',
    email: 'daniel.carter@apexhorizon.example',
    role: 'Employee',
  },
} as const;
export type Person = (typeof PEOPLE)[keyof typeof PEOPLE];

const DEMO_PASSWORD = 'Welcome@123';

/** Opens the app at the sign-in page and signs in. Use once, at the start of a flow. */
export async function startAs(page: Page, who: Person) {
  await page.goto('/login');
  await signInAs(page, who);
}

/** Signs in on the sign-in page that is already open. */
export async function signInAs(page: Page, who: Person) {
  await page.getByLabel('Email, employee ID or phone').fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** Signs out from the user menu and signs in as someone else, keeping the in-memory data. */
export async function switchTo(page: Page, who: Person) {
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await signInAs(page, who);
}

/** Self-service entries, and the ribbon module they sit in. */
const MODULE_OF_LINK: Record<string, string> = {
  'My Payslips': 'My Workspace',
  'My Fines': 'My Workspace',
  'My Announcements': 'My Workspace',
};
/** Modules with one page: no contextual sidebar, the ribbon link opens it (or its Overview). */
const SINGLE_PAGE_MODULES = new Set(['Dashboard', 'Announcements']);

/**
 * Opens a page inside the app through the module ribbon (`openModulePage` of e2e/fixtures.ts): the
 * module in the ribbon, then the page in its contextual sidebar or on its Overview page, so a
 * "Dashboard", "Reviews" or "Reports" link is always the one of that module. `group` is the
 * module's label. The self-service pages (My Payslips, My Fines, My Announcements) are in "My
 * Workspace" whatever group is passed, and a single-page module (Dashboard, Announcements) opens
 * from the ribbon. Group '' finds the module from the link.
 */
export async function openMenu(page: Page, group: string, link: string) {
  const module = MODULE_OF_LINK[link] ?? (group || link);
  if (SINGLE_PAGE_MODULES.has(module)) {
    await expect(mainNav(page)).toBeVisible();
    await mainNav(page).getByRole('link', { name: module, exact: true }).click();
    // Announcements opens on its Overview page; the list is one of its frequent tasks.
    if (module === 'Announcements') {
      await page
        .getByRole('navigation', { name: 'Frequent tasks' })
        .getByRole('link', { name: /^All announcements/ })
        .click();
    }
    return;
  }
  await openModulePage(page, module, link);
}

/** The open dialog (the newest one). */
export const dialog = (page: Page): Locator => page.getByRole('dialog').last();

/** The list toolbar's Filter button, which opens the Filter drawer. */
const filterToggle = (page: Page): Locator =>
  page.getByRole('button', { name: 'Toggle filters' }).first();
/** The open Filter drawer of a list page. */
export const filterDrawer = (page: Page): Locator => page.getByRole('dialog', { name: 'Filters' });
/** The chips of the applied Filter drawer filters, under the page title. */
export const activeFilters = (page: Page): Locator =>
  page.getByRole('group', { name: 'Active filters' });

/** Opens a list page's Filter drawer (the filters other than search and dates live there). */
export async function openFilterDrawer(page: Page) {
  await expect(filterToggle(page)).toBeVisible();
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
 * Chooses an option of a select in a list page's Filter drawer, then applies the drawer. The
 * select is opened by its arrow end (a centred click can land on the floating label), again until
 * its list opens. A string option matches exactly, a RegExp as written.
 */
export async function chooseFilter(page: Page, name: string, option: string | RegExp) {
  await openFilterDrawer(page);
  const select = filterDrawer(page).getByRole('combobox', { name, exact: true });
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
  await expect(list).toHaveCount(0);
  await closeFilterDrawer(page);
}

/**
 * Opens the "Try it" drawer of a policy page (Salary Proration, Attendance Bonus, Attendance
 * Policy) and returns it. No rule is open when the page opens: the rule that applies to every
 * company is chosen first, as the sample follows the open rule.
 */
export async function openTryIt(page: Page) {
  const company = page.getByRole('combobox', { name: 'Select company' });
  await company.waitFor({ timeout: 15_000 });
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) {
      const box = await company.boundingBox();
      if (!box) throw new Error('Select company is not visible');
      await company.click({ position: { x: box.width - 22, y: box.height / 2 } });
    }
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('option', { name: 'All companies', exact: true }).click();
  await expect(list).toHaveCount(0);
  await page.getByRole('button', { name: 'Toggle filters' }).filter({ hasText: 'Try it' }).click();
  const drawer = page.getByRole('dialog', { name: 'Try it' });
  await expect(drawer).toBeVisible();
  return drawer;
}

/** Closes the "Try it" drawer with its Close button. */
export async function closeTryIt(page: Page) {
  const drawer = page.getByRole('dialog', { name: 'Try it' });
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(drawer).toHaveCount(0);
}
