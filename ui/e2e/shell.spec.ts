import { expect, test } from './fixtures';

test.describe('application shell', () => {
  test('starts on the dashboard with title and the current module', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page).toHaveTitle(/Dashboard · APEX HRMS/);
    await expect(
      page
        .getByRole('navigation', { name: 'Main navigation' })
        .getByRole('link', { name: 'Dashboard', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('shows not found for unknown URLs', async ({ page }) => {
    await page.goto('/nope');
    await expect(page.getByText('Page not found')).toBeVisible();
  });

  test('toggles dark mode', async ({ page }) => {
    await page.goto('/dashboard');
    const html = page.locator('html');
    const before = await html.getAttribute('class');
    await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).click();
    await expect(html).not.toHaveAttribute('class', before ?? '');
  });
});

test.describe('desktop navigation', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop only');

  test('opens a module on its overview, then its pages in the contextual sidebar', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Leave Management', exact: true }).click();
    await expect(page).toHaveURL(/\/leave\/overview$/);
    await expect(nav.getByRole('link', { name: 'Leave Management', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // The overview uses the full width: no sidebar until a page is opened.
    const side = page.getByRole('navigation', { name: 'Leave Management pages' });
    await expect(side).toHaveCount(0);
    await page.getByRole('main').getByRole('link', { name: 'Leave Calendar', exact: true }).click();
    await expect(page).toHaveURL(/\/leave\/calendar$/);
    await expect(side.getByRole('link', { name: 'Leave Calendar' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await side.getByRole('link', { name: 'Module Overview' }).click();
    await expect(page).toHaveURL(/\/leave\/overview$/);
  });

  test('filters the overview menu cards by search', async ({ page }) => {
    await page.goto('/payroll/overview');
    await page.getByRole('searchbox', { name: 'Search this module' }).fill('payslip');
    const cards = page.locator('app-menu-card');
    await expect(cards.getByRole('link', { name: 'Payslips', exact: true })).toBeVisible();
    await expect(cards.getByRole('link', { name: 'Salary Components', exact: true })).toHaveCount(
      0,
    );
  });

  test('collapses a sidebar category', async ({ page }) => {
    await page.goto('/payroll/payslips');
    const side = page.getByRole('navigation', { name: 'Payroll pages' });
    const setup = side.getByRole('button', { name: 'Setup' });
    await expect(setup).toHaveAttribute('aria-expanded', 'true');
    await setup.click();
    await expect(setup).toHaveAttribute('aria-expanded', 'false');
    await expect(side.getByRole('link', { name: 'Salary Components' })).toBeHidden();
  });

  test('searches pages with Ctrl K', async ({ page }) => {
    await page.goto('/dashboard');
    // The shortcut belongs to the header: wait until the shell has rendered.
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    await page.keyboard.press('Control+k');
    const search = page.getByRole('combobox', { name: 'Search pages and actions' });
    await search.fill('payslips');
    await expect(page.getByRole('option').first()).toContainText('Payslips');
    await search.press('Enter');
    await expect(page).toHaveURL(/\/payroll\/payslips$/);
  });
});

test.describe('mobile navigation', () => {
  test.skip(({ isMobile }) => !isMobile, 'Mobile only');

  test('opens the module menu drawer and closes it after navigating', async ({ page }) => {
    await page.goto('/employees/list');
    const side = page.getByRole('navigation', { name: 'Employees pages' });
    await expect(side).toBeHidden();
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await side.getByRole('link', { name: 'Employee Documents' }).click();
    await expect(page).toHaveURL(/\/employees\/documents$/);
    await expect(side).toBeHidden();
  });
});
