import { Browser, expect, Page, test as base, TestInfo } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mainNav, openModulePage } from '../../e2e/fixtures';
import { blockWebFonts, RUN_ID } from '../helpers';
import { Answer, call, CookieJar, employeesWithoutAccount, Versioned } from '../payroll-support';

/**
 * Shared steps of the real-system normal-flow tests (project `normal-flow` of
 * playwright.api.config.ts). The HR Administrator is the saved session (`page`). The other people of
 * a flow (manager, payroll officer, recruiter, employee...) are throwaway accounts this run gives to
 * current employees without an account, with the guide's starter role and a generated password
 * that is never printed; `endPeople` deletes them. Real accounts' passwords are never used.
 *
 * Writes stay in the database. Each flow marks what it creates with RUN_ID, removes what can be
 * removed, never marks a payroll period Paid, and lists what stays in its header comment.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await blockWebFonts(page);
    await use(page);
  },
});
export { expect, RUN_ID };

/** Runs only with HRMS_E2E_ALLOW_WRITES=1 against a local address (as the flow specs). */
export function requireWritesForNormalFlow() {
  test.skip(
    process.env['HRMS_E2E_ALLOW_WRITES'] !== '1',
    'Normal flows change the local database: set HRMS_E2E_ALLOW_WRITES=1 after a backup.',
  );
}

export interface Person {
  /** The user account id (to delete it). */
  id: number;
  employeeId: number;
  employeeCode: string;
  name: string;
  role: string;
  page: Page;
}

const people: Person[] = [];

/**
 * Gives a current employee without an account a throwaway account with a starter role (e.g.
 * 'Payroll Officer', 'Department Manager', 'Recruiter', 'HR Officer', 'Employee') and signs it in, in
 * its own browser window. Its video is kept with the test's results. Pass `employeeCode` to choose
 * the person (it must have no account yet); otherwise the first free one not in `except` is used.
 */
export async function personWithRole(
  page: Page,
  browser: Browser,
  testInfo: TestInfo,
  role: string,
  options: { employeeCode?: string; except?: readonly string[] } = {},
): Promise<Person> {
  const roles = await call<{ id: number; name: string }[]>(page, 'GET', '/api/roles');
  const roleId = roles.json.find((r) => r.name === role)?.id;
  expect(roleId, `starter role ${role}`).toBeTruthy();

  const free = (await employeesWithoutAccount(page, options.except ?? [])).filter(
    (e) => !options.employeeCode || e.employeeCode === options.employeeCode,
  );
  expect(free.length, `a current employee without an account for ${role}`).toBeGreaterThan(0);
  // The password must never pass through a Playwright call (fill, evaluate, request): those are
  // recorded with their values in the trace and the HTML report. The account is created and signed
  // in with Node's own fetch, and only the session cookies go to the person's browser.
  const baseURL = String(testInfo.project.use.baseURL);
  const hr = CookieJar.fromStorageState(String(testInfo.project.use.storageState), baseURL);
  const password = `${randomBytes(18).toString('base64url')}aA1`;
  // Several flows may run at once: when another flow takes the same employee first, try the next.
  let employee: (typeof free)[number] | undefined;
  let created: Answer<{ id: number; displayName: string; email: string }> | undefined;
  for (const candidate of free.slice(0, 5)) {
    created = await hr.call(baseURL, 'POST', '/api/users', {
      employeeId: candidate.id,
      roleId,
      status: 'Active',
      initialPassword: password,
    });
    if (created.status === 201) {
      employee = candidate;
      break;
    }
  }
  expect(employee, `an account for ${role}: ${created?.status} ${created?.text}`).toBeTruthy();
  if (!employee || !created) throw new Error('unreachable');

  const session = await CookieJar.signIn(baseURL, created.json.email, password);

  const viewport = { width: 1440, height: 900 };
  const context = await browser.newContext({
    baseURL,
    viewport,
    timezoneId: testInfo.project.use.timezoneId,
    storageState: { cookies: [], origins: [] },
    recordVideo: { dir: testInfo.outputPath(`video-${employee.employeeCode}`), size: viewport },
  });
  await context.addCookies(session.forBrowser(baseURL));
  const personPage = await context.newPage();
  await blockWebFonts(personPage);
  await personPage.goto('/dashboard');
  await expect(personPage).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  const person: Person = {
    id: created.json.id,
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    name: created.json.displayName,
    role,
    page: personPage,
  };
  people.push(person);
  return person;
}

/**
 * Closes the people's windows (their videos are attached to the report) and deletes their accounts.
 * Call it in afterAll / finally with HR's page.
 */
export async function endPeople(page: Page, testInfo: TestInfo) {
  for (const person of people.splice(0)) {
    const video = person.page.video();
    await person.page.context().close();
    if (video) {
      await testInfo.attach(`video: ${person.role} (${person.employeeCode})`, {
        path: await video.path(),
        contentType: 'video/webm',
      });
    }
    const user = await call<Versioned>(page, 'GET', `/api/users/${person.id}`);
    if (user.status === 200) {
      await call(page, 'DELETE', `/api/users/${person.id}`, { rowVersion: user.json.rowVersion });
    }
  }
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
 * from the ribbon. Pass group '' for a self-service page or a single-page module.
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
export const dialog = (page: Page) => page.getByRole('dialog').last();

/** The list toolbar's Filter button, which opens the Filter drawer. */
const filterToggle = (page: Page) => page.getByRole('button', { name: 'Toggle filters' }).first();
/** The open Filter drawer of a list page. */
export const filterDrawer = (page: Page) => page.getByRole('dialog', { name: 'Filters' });
/** The chips of the applied Filter drawer filters, under the page title. */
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
 * Chooses an option of a select in a list page's Filter drawer, then applies the drawer. The
 * select is opened by its arrow end (a centred click can land on the floating label), again until
 * its list opens (a select does not open while its options load from the API). A string option
 * matches exactly, a RegExp as written.
 */
export async function chooseFilter(page: Page, name: string, option: string | RegExp) {
  await openFilterDrawer(page);
  const select = filterDrawer(page).getByRole('combobox', { name, exact: true });
  await select.waitFor({ timeout: 15_000 });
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
