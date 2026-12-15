import { Page } from '@playwright/test';
import { dialogFocused, expect, test } from './fixtures';
import { closeFilters, openFilters } from './filters';

test.skip(({ isMobile }) => isMobile, 'Organization CRUD flows are exercised on desktop');

const rows = (page: Page) => page.locator('tr.mat-mdc-row');
const dialog = (page: Page) => page.getByRole('dialog');
/** Destructive confirmations use role="alertdialog". */
const confirmDialog = (page: Page) => page.getByRole('alertdialog');

async function rowMenu(page: Page, name: string, action: string) {
  await rows(page)
    .filter({ hasText: name })
    .getByRole('button', { name: /^Actions for/ })
    .click();
  await page.getByRole('menuitem', { name: action }).click();
}

test.describe('companies', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/organization/companies');
    await expect(rows(page)).toHaveCount(3);
  });

  test('searches and filters', async ({ page }) => {
    await page.getByRole('searchbox', { name: /Search by code/ }).fill('logistics');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('APEX Logistics');

    await page.getByRole('searchbox', { name: /Search by code/ }).fill('');
    await expect(rows(page)).toHaveCount(3);

    // Status is filtered by the tabs; there is no filter popup on this list.
    await expect(page.getByRole('button', { name: /More filters/ })).toHaveCount(0);
    await page
      .getByRole('group', { name: 'Status' })
      .getByRole('button', { name: /^Inactive/ })
      .click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('APEX Ventures');
  });

  test('validates, creates, edits, deactivates and deletes a company', async ({ page }) => {
    // Add opens its own page, not a dialog.
    await page.getByRole('button', { name: 'Add company' }).click();
    await expect(page).toHaveURL(/\/organization\/companies\/new$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('New company');

    // Required-field and format validation
    await page.getByRole('button', { name: 'Create company' }).click();
    await expect(page.getByText('Company code is required.')).toBeVisible();
    await expect(page.getByText(/fields need your attention/)).toBeVisible();
    await page.getByLabel('Company code').fill('bad code');
    await page.getByLabel('Company name').click();
    await expect(page.getByText('Use letters, numbers and dashes only.')).toBeVisible();

    // Server-side (mock) uniqueness rule maps to the field
    await page.getByLabel('Company code').fill('AHT');
    await page.getByLabel('Company name').fill('Brand New Co');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Brand New Co');
    await page.getByLabel('Legal name').fill('Brand New Co Ltd');
    await page.getByLabel('Industry').fill('Retail');
    await page.getByLabel('Founded date').fill('2020-05-01');
    await page.getByLabel('Email').fill('hello@brandnew.example');
    await page.getByLabel('Phone').fill('+95 1 555 0999');
    await page.getByLabel('City').fill('Yangon');
    await page.getByRole('button', { name: 'Create company' }).click();
    await expect(page.getByText('Company code "AHT" already exists.').first()).toBeVisible();

    // Fix and save: the new company's page opens; back to the list in-app keeps the sample data.
    await page.getByLabel('Company code').fill('BNC');
    await page.getByRole('button', { name: 'Create company' }).click();
    await expect(page.getByText('Company "Brand New Co" created successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Brand New Co');
    await page.getByRole('link', { name: 'Back to companies' }).click();
    await expect(rows(page)).toHaveCount(4);

    // Edit on its own page (code is locked after creation), then back to the list in-app so the
    // in-memory sample data is kept.
    await rowMenu(page, 'Brand New Co', 'Edit');
    await expect(page).toHaveURL(/\/organization\/companies\/\d+\/edit$/);
    await expect(page.getByLabel('Company code')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await page.getByLabel('Industry').fill('E-commerce');
    await expect(page.getByText('Unsaved changes').first()).toBeVisible();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Company "Brand New Co" updated successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Brand New Co');
    await page.getByRole('link', { name: 'Back to companies' }).click();
    await expect(rows(page).filter({ hasText: 'Brand New Co' })).toContainText('E-commerce');

    // Deactivate
    await rowMenu(page, 'Brand New Co', 'Deactivate');
    await expect(rows(page).filter({ hasText: 'Brand New Co' })).toContainText('Inactive');

    // Delete with confirmation (cancel first, then confirm)
    await rowMenu(page, 'Brand New Co', 'Delete');
    await confirmDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(rows(page)).toHaveCount(4);
    await rowMenu(page, 'Brand New Co', 'Delete');
    await expect(confirmDialog(page)).toContainText('"Brand New Co" will be permanently removed');
    await confirmDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Company "Brand New Co" deleted.')).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
  });

  test('refuses to delete a company that is still in use', async ({ page }) => {
    await rowMenu(page, 'APEX Technologies', 'Delete');
    await confirmDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/cannot be deleted because it is used by/)).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
  });

  test('opens the company page and can switch to edit', async ({ page }) => {
    await rows(page)
      .filter({ hasText: 'APEX Logistics' })
      .getByText('APEX Logistics')
      .first()
      .click();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('APEX Logistics');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(
      'APEX Logistics',
    );
    await expect(page.getByText('REG-2018-004410')).toBeVisible();
    await page.getByRole('link', { name: 'Edit company' }).click();
    await expect(page).toHaveURL(/\/edit$/);
    await expect(page.getByText('Editing', { exact: true })).toBeVisible();

    // Leaving with unsaved changes asks first.
    await page.getByLabel('Industry').fill('Changed');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirmDialog(page)).toContainText('Discard unsaved changes?');
    await confirmDialog(page).getByRole('button', { name: 'Discard changes' }).click();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
  });

  test('adds a branch from the company page', async ({ page }) => {
    await rows(page)
      .filter({ hasText: 'APEX Logistics' })
      .getByText('APEX Logistics')
      .first()
      .click();
    await page.getByRole('tab', { name: /Branches/ }).click();
    const branchRows = page.locator('app-data-table tr.mat-mdc-row');
    await expect(branchRows).toHaveCount(2);
    await expect(page.getByText('2 branches · 2 active')).toBeVisible();

    await page.getByRole('button', { name: 'Add branch' }).click();
    await dialogFocused(page);
    await expect(dialog(page)).toContainText('New branch for APEX Logistics');
    await dialog(page).getByRole('button', { name: 'Create branch' }).click();
    await expect(dialog(page)).toContainText('fields need your attention');

    await dialog(page).getByLabel('Branch code').fill('YGN-LH');
    await dialog(page).getByLabel('Branch name').click();
    await expect(dialog(page).getByText('This code is already used')).toBeVisible();
    await dialog(page).getByLabel('Branch code').fill('BGO-WH');
    await dialog(page).getByLabel('Branch name').fill('Bago Warehouse');
    await dialog(page).getByLabel('City').fill('Bago');
    await dialog(page).getByRole('radio', { name: 'Warehouse' }).click();
    await dialog(page).getByLabel('Opened date').fill('2024-02-01');
    await dialog(page).getByRole('button', { name: 'Create branch' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByText('Branch "Bago Warehouse" was added.')).toBeVisible();
    await expect(branchRows).toHaveCount(3);
    await expect(branchRows.filter({ hasText: 'Bago Warehouse' })).toContainText('Warehouse · New');
  });
});

test.describe('branch page', () => {
  test('adds a branch on its own page', async ({ page }) => {
    await page.goto('/organization/branches');
    await page.getByRole('button', { name: 'Add branch' }).click();
    await expect(page).toHaveURL(/\/organization\/branches\/new$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('New branch');

    await page.getByRole('button', { name: 'Create branch' }).click();
    await expect(page.getByText(/fields need your attention/)).toBeVisible();

    await page.getByRole('combobox', { name: 'Company' }).click();
    await page.getByRole('option', { name: /APEX Logistics/ }).click();
    await page.getByLabel('Branch code').fill('YGN-HQ');
    await page.getByLabel('Branch name').click();
    await expect(page.getByText('This code is already used')).toBeVisible();
    await page.getByLabel('Branch code').fill('BGO-WH');
    await page.getByLabel('Branch name').fill('Bago Warehouse');
    await page.getByLabel('City').fill('Bago');
    await page.getByRole('radio', { name: 'Warehouse' }).click();
    await page.getByLabel('Opened date').fill('2024-02-01');
    await page.getByRole('button', { name: 'Create branch' }).click();

    await expect(page.getByText('Branch "Bago Warehouse" created successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/organization\/branches\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bago Warehouse');
    await expect(page.getByRole('link', { name: 'APEX Logistics' })).toBeVisible();
  });

  test('opens from the list, shows its departments and edits on its own page', async ({ page }) => {
    await page.goto('/organization/branches');
    await rows(page)
      .filter({ hasText: 'Yangon Head Office' })
      .getByText('Yangon Head Office')
      .first()
      .click();
    await expect(page).toHaveURL(/\/organization\/branches\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Yangon Head Office');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(
      'Yangon Head Office',
    );
    await expect(page.getByRole('link', { name: 'APEX Technologies' })).toBeVisible();

    // Departments tab lists this branch's departments only.
    await page.getByRole('tab', { name: /Departments/ }).click();
    const departmentRows = page.locator('app-data-table tr.mat-mdc-row');
    await expect(departmentRows.filter({ hasText: 'Finance & Accounts' })).toHaveCount(1);
    await expect(departmentRows.filter({ hasText: 'Fleet & Logistics' })).toHaveCount(0);

    // Edit opens the branch form page; a rename shows in the header and the breadcrumb.
    await page.getByRole('link', { name: 'Edit branch' }).click();
    await expect(page).toHaveURL(/\/organization\/branches\/\d+\/edit$/);
    await expect(page.getByText('Editing', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Branch code')).toBeDisabled();
    await page.getByLabel('Branch name').fill('Yangon HQ');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Branch "Yangon HQ" updated successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/organization\/branches\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Yangon HQ');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Yangon HQ');
  });
});

test.describe('departments', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/organization/departments');
    await expect(rows(page)).toHaveCount(10);
  });

  test('paginates and sorts', async ({ page }) => {
    await expect(page.getByText(/Showing 1 – 10 of 11/)).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(rows(page)).toHaveCount(1);

    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('columnheader', { name: 'Code' }).click();
    await expect(rows(page).first()).toContainText('CS');
    await page.getByRole('columnheader', { name: 'Code' }).click();
    await expect(rows(page).first()).toContainText('SAL');
  });

  test('branch dropdown depends on the selected company', async ({ page }) => {
    // Add opens its own page.
    await page.getByRole('button', { name: 'Add department' }).click();
    await expect(page).toHaveURL(/\/organization\/departments\/new$/);
    await page.getByRole('combobox', { name: 'Company' }).click();
    await page.getByRole('option', { name: 'APEX Logistics', exact: true }).click();
    await page.getByRole('combobox', { name: 'Branch' }).click();
    // Branch is required, so there is no "None" entry; only this company's branches are offered.
    await expect(page.getByRole('option')).toHaveText([
      'Mandalay Distribution Center',
      'Yangon Logistics Hub',
    ]);
    await page.getByRole('option', { name: 'Yangon Logistics Hub' }).click();

    // Changing the company clears the now-invalid branch
    await page.getByRole('combobox', { name: 'Company' }).click();
    await page.getByRole('option', { name: 'APEX Technologies', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Branch' })).not.toContainText(
      'Yangon Logistics Hub',
    );
  });

  test('filters by company', async ({ page }) => {
    await openFilters(page);
    await page.getByRole('combobox', { name: 'Company' }).click();
    await page.getByRole('option', { name: 'APEX Logistics' }).click();
    await closeFilters(page);
    await expect(rows(page)).toHaveCount(2);
  });
});

test.describe('department, section and position pages', () => {
  test('open from their lists, link to each other and edit on a page', async ({ page }) => {
    await page.goto('/organization/departments');
    await rows(page)
      .filter({ hasText: 'Human Resources' })
      .getByText('Human Resources')
      .first()
      .click();
    await expect(page).toHaveURL(/\/organization\/departments\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Human Resources');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(
      'Human Resources',
    );

    // Sections tab, then a section's own page.
    await page.getByRole('tab', { name: /Sections/ }).click();
    const sectionRows = page.locator('app-data-table tr.mat-mdc-row');
    await expect(sectionRows).toHaveCount(3);
    await sectionRows.filter({ hasText: 'Talent Acquisition' }).getByText('HR-TA').click();
    await expect(page).toHaveURL(/\/organization\/sections\/\d+$/);
    await expect(page.getByRole('link', { name: 'Human Resources' })).toBeVisible();

    // Edit the section on its own page.
    await page.getByRole('link', { name: 'Edit section' }).click();
    await expect(page).toHaveURL(/\/organization\/sections\/\d+\/edit$/);
    await expect(page.getByLabel('Section code')).toBeDisabled();
    await page.getByLabel('Section name').fill('Talent & Hiring');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Section "Talent & Hiring" updated successfully.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Talent & Hiring');

    // A position page.
    await page.goto('/organization/positions');
    await rows(page).first().locator('td').nth(2).click();
    await expect(page).toHaveURL(/\/organization\/positions\/\d+$/);
    await expect(page.getByText('Position information')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit position' })).toBeVisible();
  });
});

test.describe('job grades', () => {
  test('adds a grade on its own page; maximum salary must not be below minimum', async ({
    page,
  }) => {
    await page.goto('/organization/job-grades');
    await expect(rows(page)).toHaveCount(9);
    await page.getByRole('button', { name: 'Add job grade' }).click();
    await expect(page).toHaveURL(/\/organization\/job-grades\/new$/);
    await page.getByLabel('Grade code').fill('G10');
    await page.getByLabel('Grade name').fill('Fellow');
    await page.getByLabel(/Minimum monthly salary/).fill('9000');
    await page.getByLabel(/Maximum monthly salary/).fill('5000');
    await page.getByLabel('Grade name').click();
    await expect(page.getByText('Maximum must be greater than or equal to minimum.')).toBeVisible();
    await page.getByLabel(/Maximum monthly salary/).fill('12000');
    await page.getByRole('button', { name: 'Create job grade' }).click();
    await expect(page.getByText('Job grade "Fellow" created successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/organization\/job-grades\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fellow');
  });

  test('opens a grade with its positions and edits it on its own page', async ({ page }) => {
    await page.goto('/organization/job-grades');
    await rows(page).filter({ hasText: 'Entry Level' }).getByText('Entry Level').first().click();
    await expect(page).toHaveURL(/\/organization\/job-grades\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Entry Level');
    await expect(page.getByText('Compared with neighbouring grades')).toBeVisible();
    await expect(page.getByText(/This is the most junior grade\. Overlaps G2 by/)).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Other grades' })).toContainText('1 / 9');
    await page.getByRole('link', { name: /Next grade: G2/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Associate');
    await page.getByRole('link', { name: /Previous grade: G1/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Entry Level');
    await page.getByRole('tab', { name: /Positions/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Positions in G1 · Entry Level' }),
    ).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Share of grade' })).toBeVisible();

    await page.getByRole('link', { name: 'Edit job grade' }).click();
    await expect(page).toHaveURL(/\/organization\/job-grades\/\d+\/edit$/);
    await expect(page.getByLabel('Grade code')).toBeDisabled();
    await page.getByLabel('Grade name').fill('Entry');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Job grade "Entry" updated successfully.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Entry');
  });
});

test.describe('reporting structure', () => {
  test('shows the chart, expands, collapses and searches', async ({ page }) => {
    await page.goto('/organization/reporting-structure');
    // "Su Myat Noe" is also the signed-in user in the header, so scope to the chart.
    const chart = page.getByRole('region', { name: 'Organization chart' });
    await expect(chart.getByText('Thura Aung')).toBeVisible();
    // The summary shows "N people"; the full label is the item's accessible name.
    await expect(page.getByRole('listitem', { name: /^People in structure: / })).toBeVisible();

    await page.getByRole('button', { name: 'Collapse all' }).click();
    await expect(chart.getByText('Su Myat Noe')).toBeHidden();
    await page.getByRole('button', { name: 'Expand all' }).click();
    await expect(chart.getByText('Su Myat Noe')).toBeVisible();

    await page.getByRole('searchbox', { name: 'Find a person' }).fill('Ingyin');
    await expect(chart.getByText('Ingyin Thwe')).toBeVisible();
    await expect(chart.getByText('Zaw Lin Oo')).toBeHidden();
  });
});
