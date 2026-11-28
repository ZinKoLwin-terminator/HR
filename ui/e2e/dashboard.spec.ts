import { expect, test } from './fixtures';

test.describe('dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('region', { name: 'Key figures' })).toBeVisible();
  });

  test('shows the key figures in one strip', async ({ page }) => {
    const kpis = page.getByRole('region', { name: 'Key figures' });
    await expect(kpis.getByText('Employees', { exact: true })).toBeVisible();
    await expect(kpis.getByText('58', { exact: true })).toBeVisible();
    await expect(kpis.getByText(/^Present, /)).toBeVisible();
    await expect(kpis.getByText('New joiners')).toBeVisible();
  });

  test('puts the work to do first, with quick actions above it', async ({ page }) => {
    await expect(page.getByRole('navigation', { name: 'Quick actions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Needs your attention' })).toBeVisible();
    const attention = page.locator('app-attention-card');
    await expect(attention.getByText('Leave requests', { exact: true })).toBeVisible();
    await attention.getByRole('link', { name: /Review Leave requests/ }).click();
    await expect(page).toHaveURL(/\/leave\/approvals$/);
  });

  test('shows attendance, payroll and the headcount chart', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Attendance', exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: /^On time \d+, Late/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Payroll', exact: true })).toBeVisible();
    await expect(page.locator('app-payroll-summary-card').getByText('Net pay')).toBeVisible();
    await expect(page.getByRole('img', { name: /Line chart of headcount/ })).toBeVisible();
  });

  test('approves a leave request from the dashboard, with Undo', async ({ page }) => {
    const card = page.locator('app-pending-leaves-card');
    const waiting = card.getByText(/\d+ waiting for you/);
    const before = Number(((await waiting.textContent()) ?? '').trim().split(' ')[0]);
    const first = card.getByRole('button', { name: /^Approve leave for / }).first();
    const name = ((await first.getAttribute('aria-label')) ?? '').replace('Approve leave for ', '');

    await first.click();
    await expect(card.getByText(`${before - 1} waiting for you`)).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(card.getByText(`${before} waiting for you`)).toBeVisible();
    await expect(card.getByRole('button', { name: `Approve leave for ${name}` })).toBeVisible();
  });

  test('filters what is coming up', async ({ page }) => {
    const card = page.locator('app-upcoming-events-card');
    await expect(card.getByRole('heading', { name: 'Coming up' })).toBeVisible();
    await card.getByRole('button', { name: 'Holidays' }).click();
    await expect(card.getByRole('button', { name: 'Holidays' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('key figure links navigate', async ({ page }) => {
    await page
      .getByRole('region', { name: 'Key figures' })
      .getByRole('link', { name: /Employees/ })
      .click();
    await expect(page).toHaveURL(/\/employees\/list$/);
  });
});
