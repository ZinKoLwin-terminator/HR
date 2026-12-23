import { Page } from '@playwright/test';
import { dialogFocused, expect, test, openModulePage } from './fixtures';

const dialog = (page: Page) => page.getByRole('dialog');
const row = (page: Page, name: string) => page.getByRole('row', { name: `${name}, open details` });

/** Navigates inside the app: `page.goto` would reload it and reset the in-memory data. */
async function openMenuLink(page: Page, group: string, link: string) {
  await openModulePage(page, group, link);
}

async function chooseInDialog(page: Page, name: string, option: string | RegExp) {
  await dialog(page).getByRole('combobox', { name }).click();
  await page.getByRole('option', { name: option }).first().click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

test.describe('overtime policies', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('pays 1,700 per hour: company policy, approved overtime, payroll and payslip', async ({
    page,
  }) => {
    test.setTimeout(90_000); // the approval waits out its Undo window

    // ---- The policy: choose the company, the amount per hour, save.
    await page.goto('/payroll/overtime-policies');
    await expect(page.getByRole('heading', { name: 'Overtime policies' })).toBeVisible();
    await expect(row(page, 'Default')).toContainText('Everyone');
    await expect(row(page, 'Default')).toContainText('×1.5');

    await page.getByRole('button', { name: 'Add policy' }).click();
    await dialogFocused(page);
    // A new policy starts at an amount per hour, so it needs no hourly rate.
    await expect(dialog(page).getByRole('heading', { name: 'Hourly rate' })).toHaveCount(0);
    await expect(dialog(page).getByLabel('Rate', { exact: true })).toHaveValue('');
    // Employee 5 of the sample data works for the first company.
    await chooseInDialog(page, 'Company', 'APEX Technologies');
    await chooseInDialog(page, 'Paid as', 'Amount per hour');
    await dialog(page).getByLabel('Rate', { exact: true }).fill('1700');
    // The example follows: 2.5 h x 1,700.
    await expect(dialog(page).locator('.preview')).toContainText('1,700 per hour');
    await expect(dialog(page).locator('.preview__total')).toContainText('4,250');
    const name = await dialog(page).getByLabel('Policy name').inputValue();
    expect(name).toContain('APEX Technologies');
    await dialog(page).getByRole('button', { name: 'Create policy' }).click();
    await expect(page.getByText(`Overtime policy "${name}" created successfully.`)).toBeVisible();
    await expect(row(page, name)).toContainText('1,700 per hour');
    await expect(row(page, name)).toContainText('Not yet');

    // ---- Overtime of today, approved.
    await openMenuLink(page, 'Attendance', 'Overtime');
    await expect(page.locator('tr.ot-row').first()).toContainText(/EMP\d+/); // people are loaded
    await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', /\(EMP005\)/);
    await dialog(page).getByLabel('Overtime start').fill('20:00');
    await dialog(page).getByLabel('Overtime end').fill('22:30');
    await expect(dialog(page)).toContainText('2.5 h of overtime');
    await dialog(page).getByRole('button', { name: 'Inventory count' }).click();
    await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
    await expect(page.getByText(/Overtime entry for .* added/)).toBeVisible();
    await page.getByRole('searchbox').fill('EMP005');
    await page
      .locator('tr.ot-row')
      .first()
      .getByRole('button', { name: /^Approve overtime for/ })
      .click();
    await expect(page.getByText(/Overtime for .* approved./)).toBeVisible();
    await expect(page.locator('mat-snack-bar-container')).toHaveCount(0, { timeout: 15_000 });

    // ---- Payroll of the current period.
    await openMenuLink(page, 'Payroll', 'Payroll Processing');
    await page.getByRole('button', { name: 'Open and process' }).click();
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    await expect(page.getByText(/processed\. Review the payslips/)).toBeVisible();

    // ---- The payslip: the line, and how the entry was paid.
    await openMenuLink(page, 'Payroll', 'Payslips');
    // The sheet is the default view; the person links are in the table.
    await page.getByRole('radio', { name: 'Table' }).click();
    await page.getByRole('searchbox').fill('EMP005');
    await page.locator('.person__name').filter({ hasText: 'Daniel Carter' }).first().click();
    const sheet = page.getByRole('article', { name: /^Payslip, / });
    await expect(sheet).toContainText('EMP005');
    await expect(sheet.getByRole('row', { name: /Overtime pay .* × 1700/ })).toBeVisible();
    const details = page.getByRole('region', { name: 'Overtime details' });
    await expect(
      details.getByRole('row').filter({ hasText: name }).filter({ hasText: '2h 30m' }).last(),
    ).toContainText('4,250.00');

    // ---- The policy is in use now: revise or end, but no edit or delete.
    await openMenuLink(page, 'Payroll', 'Overtime Policies');
    await expect(row(page, name)).toContainText('Yes');
    await row(page, name).click();
    await expect(dialog(page)).toContainText('can’t be edited');
    await expect(dialog(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: 'End', exact: true })).toBeVisible();

    await dialog(page).getByRole('button', { name: 'Revise' }).click();
    await expect(
      dialog(page).getByRole('heading', { name: 'Revise overtime policy' }),
    ).toBeVisible();
    await dialogFocused(page);
    await dialog(page).getByLabel('Rate', { exact: true }).fill('2000');
    await dialog(page).getByRole('button', { name: 'Create new version' }).click();
    await expect(page.getByText(`Overtime policy "${name}" revised successfully.`)).toBeVisible();
    await expect(
      page.getByRole('row', { name: `${name}, open details` }).filter({ hasText: 'Upcoming' }),
    ).toContainText('2,000 per hour');
  });

  test('validates after Save only, ends and deletes an unused policy', async ({ page }) => {
    await page.goto('/payroll/overtime-policies');
    await page.getByRole('button', { name: 'Add policy' }).click();
    await dialogFocused(page);
    const save = dialog(page).getByRole('button', { name: 'Create policy' });
    // A new policy starts at an amount per hour; this one pays a multiple.
    await chooseInDialog(page, 'Paid as', 'Times the hourly rate');
    await dialog(page).getByLabel('Rate', { exact: true }).fill('1.5');

    // Everyone already has a policy.
    await save.click();
    await expect(dialog(page).getByRole('alert').first()).toContainText(
      'Another version of this group is in force in that period.',
    );
    await chooseInDialog(page, 'Employment type', 'Intern');
    await dialog(page).getByRole('button', { name: 'Add a range' }).click();
    await save.click();
    await expect(dialog(page).getByText('Enter a rate of 0 or more.')).toBeVisible();
    const second = dialog(page).getByLabel('Rate', { exact: true }).last();
    await expect(second).toBeFocused(); // the field the message is about
    await second.fill('2');
    await save.click();
    await expect(page.getByText(/Overtime policy .* created successfully\./)).toBeVisible();
    const name = 'Overtime – Intern';
    await expect(row(page, name)).toContainText('×1.5 up to 2 h, then ×2');

    await row(page, name).click();
    await dialog(page).getByRole('button', { name: 'End', exact: true }).click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'End policy' }).click();
    await expect(page.getByText(/ends on \d{4}-\d{2}-\d{2}\./)).toBeVisible();

    await row(page, name).click();
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(`Overtime policy "${name}" deleted.`)).toBeVisible();
    await expect(row(page, name)).toHaveCount(0);
  });
});

test.describe('overtime policies on mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'Mobile only');

  test('list and form are usable without horizontal page scroll', async ({ page }) => {
    await page.goto('/payroll/overtime-policies');
    await expect(row(page, 'Default')).toBeVisible();
    await page.getByRole('button', { name: 'Add policy' }).click();
    await dialogFocused(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});
