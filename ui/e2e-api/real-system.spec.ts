import { expect, Page, test, TestInfo } from '@playwright/test';
import { NAVIGATION, NavItem } from '../src/app/core/constants/navigation';
import { dbAnnotations, dbUse, SCREEN_DB } from './db-tables';

/** The database tables a read-only test reads, shown in the HTML report (see db-tables.ts). */
const screenDb = (key: string) => ({ annotation: dbAnnotations(dbUse(SCREEN_DB, key)) });

/**
 * Read-only checks of the real system (UI → API → local database). Nothing here saves, deletes,
 * approves or reveals masked data: every click only opens a screen, a tab or a form, or triggers
 * client-side validation.
 */

// Google Fonts need the internet; a dropped connection must not fail a check of the local system.
test.beforeEach(async ({ page }) => {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
});

const routes = (items: NavItem[]): string[] =>
  items.flatMap((i) => [...(i.route ? [i.route] : []), ...routes(i.children ?? [])]);

/** Records failed API calls and browser errors while a test runs. */
function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) {
      problems.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
    }
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (
      m.type() === 'error' &&
      !/fonts\.(googleapis|gstatic)|net::ERR_FAILED|status of 4\d\d/.test(m.text())
    ) {
      problems.push(`console: ${m.text()}`);
    }
  });
  return problems;
}

/**
 * Waits for the screen to finish loading and attaches a full-page screenshot to the report.
 * Only indeterminate progress bars mean "loading": determinate ones (aria-valuenow set) are data,
 * such as the "used" bars of the leave balances on the employee profile.
 */
async function snap(page: Page, testInfo: TestInfo, name: string) {
  await expect(page.locator('[role="progressbar"]:not([aria-valuenow])')).toHaveCount(0, {
    timeout: 15_000,
  });
  await testInfo.attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });
}

test.describe('every screen loads from the API', () => {
  for (const route of routes(NAVIGATION)) {
    test(`screen: ${route}`, screenDb(route), async ({ page }, testInfo) => {
      const problems = watchProblems(page);
      await page.goto(route);
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({
        timeout: 15_000,
      });
      await snap(page, testInfo, route);
      expect(problems, 'failed API calls and browser errors').toEqual([]);
    });
  }
});

test.describe('employee screens', () => {
  test(
    'list → profile → every tab',
    screenDb('list → profile → every tab'),
    async ({ page }, testInfo) => {
      const problems = watchProblems(page);
      await page.goto('/employees/list');
      const firstRow = page
        .getByRole('row')
        .filter({ has: page.getByRole('link') })
        .first();
      await expect(firstRow, 'the list shows employees from the database').toBeVisible({
        timeout: 15_000,
      });
      await snap(page, testInfo, 'employee list');

      await firstRow.getByRole('link').first().click();
      await expect(page).toHaveURL(/\/employees\/\d+$/);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await snap(page, testInfo, 'profile');

      const tabs = page.getByRole('tab');
      const count = await tabs.count();
      for (let i = 0; i < count; i++) {
        const tab = tabs.nth(i);
        const name = (await tab.innerText()).trim();
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        await snap(page, testInfo, `profile tab: ${name}`);
      }
      expect(problems, 'failed API calls and browser errors').toEqual([]);
    },
  );

  const addForm = 'add form: Create with empty fields shows validation and saves nothing';
  test(addForm, screenDb(addForm), async ({ page }, testInfo) => {
    await page.goto('/employees/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Add employee' })).toBeVisible();
    await snap(page, testInfo, 'empty add form');

    const saves: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/') && r.method() !== 'GET') saves.push(`${r.method()} ${r.url()}`);
    });
    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page.getByText(/\d+ fields? needs? your attention/)).toBeVisible();
    await expect(page.locator('#sec-personal').getByText('Full name is required.')).toBeVisible();
    await snap(page, testInfo, 'validation messages');
    expect(saves, 'nothing is sent to the API').toEqual([]);
  });
});
