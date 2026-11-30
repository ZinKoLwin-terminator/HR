import { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Navigates inside the app: `page.goto` would reload it and reset the in-memory data. */
async function openMenuLink(page: Page, group: string, link: string) {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const target = nav.getByRole('link', { name: link, exact: true });
  if (!(await target.isVisible())) await nav.getByRole('button', { name: group }).click();
  await target.click();
}

test.describe('late fines', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flow');

  test('needs a limit and approval, then deducts, and a fine can be waived', async ({ page }) => {
    // The sample data is dated from the clock: late in a month, so the month has late days.
    await page.clock.setFixedTime(new Date('2026-11-25T18:00:00+06:30'));
    await page.goto('/settings/late-fines');
    await expect(page.getByRole('heading', { name: 'Late fines' })).toBeVisible();
    await page.getByRole('spinbutton', { name: 'Minutes late' }).fill('45');
    await expect(page.getByText(/5,000 \(31–60 min/)).toBeVisible();

    await page.getByRole('combobox', { name: 'Payroll' }).click();
    await page.getByRole('option', { name: 'On', exact: true }).click();
    await page.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByText('Required before fines can be deducted.')).toHaveCount(3);

    await page.getByLabel('Effective from').fill('2026-11-01');
    await page.getByLabel('Monthly limit (% of basic)').fill('20');
    await page.getByLabel('Approval number').fill('LD-TEST-1');
    await page.getByLabel('Approval date').fill('2026-11-01');
    await page.getByRole('button', { name: 'Save rule' }).click();
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByText('Late-fine rule saved (simulation).')).toBeVisible();

    await openMenuLink(page, 'Payroll', 'Payroll Processing');
    await page.locator('a.period').first().click();
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Process payroll' }).click();

    const card = page.getByRole('region', { name: 'Late fines' });
    await expect(card).toBeVisible();
    const waive = card.getByRole('button', { name: /^Waive fine/ }).first();
    await waive.click();
    await page.getByRole('dialog').getByLabel('Reason').fill('Flooded road');
    await page.getByRole('dialog').getByRole('button', { name: 'Waive fine' }).click();
    await expect(card.getByText(/Flooded road/)).toBeVisible();
    await expect(card.getByRole('button', { name: /^Restore fine/ })).toHaveCount(1);
  });
});
