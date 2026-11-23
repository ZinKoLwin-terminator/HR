import { readFileSync } from 'node:fs';
import { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.skip(({ isMobile }) => isMobile, 'The workspace list is exercised on desktop');

const rows = (page: Page) => page.locator('tr.mat-mdc-row');
const summary = (page: Page) => page.getByRole('region', { name: 'Companies summary' });
const tab = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Status' }).getByRole('button', { name: new RegExp(`^${name}`) });
const selectRow = (page: Page, name: string) =>
  page.getByRole('checkbox', { name: `Select ${name}` }).check();

test.describe('companies workspace list', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/organization/companies');
    await expect(rows(page)).toHaveCount(3);
  });

  test('shows the summary, counts per status tab and the numbered pager', async ({ page }) => {
    await expect(summary(page)).toContainText('Total companies');
    await expect(summary(page)).toContainText('3');
    await expect(tab(page, 'All')).toHaveText(/All\s*3/);
    await expect(tab(page, 'Active')).toHaveText(/Active\s*2/);
    await expect(tab(page, 'Inactive')).toHaveText(/Inactive\s*1/);
    await expect(page.getByText(/Showing\s*1\s*–\s*3\s*of\s*3\s*companies/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Page 1' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(rows(page).first()).toContainText('APEX Logistics Co., Ltd.');
  });

  test('filters by status tab and counts within the search', async ({ page }) => {
    await tab(page, 'Inactive').click();
    await expect(tab(page, 'Inactive')).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('APEX Ventures');

    await tab(page, 'All').click();
    await page.getByRole('searchbox', { name: /Search by code/ }).fill('logistics');
    await expect(rows(page)).toHaveCount(1);
    await expect(tab(page, 'All')).toHaveText(/All\s*1/);
    await expect(tab(page, 'Inactive')).toHaveText(/Inactive\s*0/);
    // The summary cards keep counting the whole group.
    await expect(summary(page)).toContainText(/Inactive\s*1/);
  });

  test('exports the selected rows as CSV', async ({ page }) => {
    await selectRow(page, 'APEX Logistics');
    await selectRow(page, 'APEX Ventures');
    const bar = page.getByRole('toolbar', { name: 'Actions for the selected rows' });
    await expect(bar).toContainText('2 selected');

    const downloading = page.waitForEvent('download');
    await bar.getByRole('button', { name: 'Export' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^companies-selected-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = readFileSync((await download.path())!, 'utf-8');
    expect(text).toContain('Company code,Company name,Legal name');
    expect(text).toContain('AHL,APEX Logistics,"APEX Logistics Co., Ltd."');
    expect(text).toContain('AHV,APEX Ventures');
    expect(text).not.toContain('APEX Technologies');
  });

  test('deactivates the selected companies after confirming', async ({ page }) => {
    await selectRow(page, 'APEX Logistics');
    await selectRow(page, 'APEX Technologies');
    const bar = page.getByRole('toolbar', { name: 'Actions for the selected rows' });
    // Both are active, so only Deactivate is offered.
    await expect(bar.getByRole('button', { name: 'Activate', exact: true })).toHaveCount(0);
    await bar.getByRole('button', { name: 'Deactivate' }).click();

    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Deactivate 2 companies?');
    await confirm.getByRole('button', { name: 'Deactivate' }).click();

    await expect(page.getByText('2 companies deactivated.')).toBeVisible();
    await expect(bar).toBeHidden();
    await expect(tab(page, 'Inactive')).toHaveText(/Inactive\s*3/);
    await expect(rows(page).filter({ hasText: 'Inactive' })).toHaveCount(3);
  });
});
