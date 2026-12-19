import { Page } from '@playwright/test';
import { dialogFocused, expect, test, openModulePage } from './fixtures';
import { closeFilters, openFilters } from './filters';

const dialog = (page: Page) => page.getByRole('dialog');

/** Navigates inside the app: `page.goto` would reload it and reset the in-memory data. */
async function openMenuLink(page: Page, group: string, link: string) {
  await openModulePage(page, group, link);
}

test.describe('fines', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flow');

  test('from the rule and the type to the payslip', async ({ page }) => {
    test.slow();
    // The sample data is dated from the clock: late in a month, so the month has late days.
    await page.clock.install({ time: new Date('2026-11-25T18:00:00+06:30') });

    // Rule: a limit is needed before fines can be made.
    await page.goto('/fines/attendance-policy');
    await expect(page.getByRole('heading', { name: 'Attendance policy' })).toBeVisible();
    // Nothing is open at first: choose the rule that applies to every company.
    await page.getByRole('combobox', { name: 'Select company' }).click();
    await page.getByRole('option', { name: 'All companies' }).click();
    // The sample calculator is in the Try it drawer.
    await page
      .getByRole('button', { name: 'Toggle filters' })
      .filter({ hasText: 'Try it' })
      .click();
    await page.getByRole('spinbutton', { name: 'Minutes late' }).fill('45');
    await expect(page.getByText(/5,000 \(31–60 min/)).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('combobox', { name: 'Mode' }).click();
    await page.getByRole('option', { name: 'On', exact: true }).click();
    await page.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByText('Required before fines can be made.')).toBeVisible();
    await page.getByLabel('Effective from').fill('2026-11-01');
    // The limit covers staff fines only; late fines do not count toward it.
    await page.getByLabel('Staff fine limit a month (% of basic)').fill('20');
    await page.getByRole('button', { name: 'Save rule' }).click();
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByText('Attendance policy saved.')).toBeVisible();

    // Types: approve the attendance type and add another.
    await openMenuLink(page, 'Fines', 'Fine Types');
    await expect(page.getByText('Missing: not deducted')).toBeVisible();
    await page.getByRole('button', { name: /^Actions for Late fine/ }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Approval number').fill('LD-1');
    await dialog(page).getByLabel('Approval date').fill('2026-11-01');
    await dialog(page).getByRole('button', { name: /Save/ }).click();
    await expect(page.getByRole('cell', { name: 'LD-1', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Add fine type/ }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Code').fill('UNIFORM');
    await dialog(page).getByLabel('Fine name').fill('Uniform');
    await dialog(page).getByLabel('Default amount').fill('3000');
    await dialog(page).getByLabel('Approval number').fill('LD-2');
    await dialog(page).getByLabel('Approval date').fill('2026-11-01');
    await dialog(page)
      .getByRole('button', { name: /Create|Add|Save/ })
      .click();
    await expect(page.getByRole('cell', { name: 'UNIFORM', exact: true })).toBeVisible();

    // Staff fines: generate (shown first), add one, approve in bulk, waive one.
    await openMenuLink(page, 'Fines', 'Staff Fines');
    await page.getByRole('button', { name: 'Generate attendance fines' }).click();
    await expect(dialog(page).getByText(/Fines start as Pending/)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save fines' }).click();
    await expect(page.getByText(/attendance fine\(s\) updated/)).toBeVisible();
    await page.getByRole('button', { name: 'Add fine', exact: true }).click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Add fine' }).click();
    await expect(dialog(page).getByText('Choose an employee from the list.')).toBeVisible();
    await dialog(page).getByLabel('Employee').fill('EMP006');
    await page.getByRole('option', { name: /EMP006/ }).click();
    await dialog(page).getByRole('combobox', { name: 'Fine type' }).click();
    await page.getByRole('option', { name: 'Uniform' }).click();
    await expect(dialog(page).getByLabel(/^Amount/)).toHaveValue('3000');
    await dialog(page).getByLabel('Reason').fill('No uniform');
    await dialog(page).getByRole('button', { name: 'Add fine' }).click();
    await expect(page.getByText('Fine added. Approve it to deduct it.')).toBeVisible();

    await page.getByRole('searchbox', { name: /Search by employee/ }).fill('EMP006');
    await expect(page.getByText('No uniform')).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by employee/ }).fill('');
    await page.getByRole('button', { name: /^Approve all pending/ }).click();
    await dialog(page).getByRole('button', { name: 'Approve all' }).click();
    // The signed-in user's own fines stay pending.
    await expect(page.getByText(/approved/).first()).toBeVisible();
    // The State filter is in the Filter drawer; its choices carry the counts. Let the confirmation
    // close first, or its backdrop takes the click.
    await expect(dialog(page)).toHaveCount(0);
    await openFilters(page);
    await page
      .getByRole('dialog', { name: 'Filters' })
      .getByRole('combobox', { name: 'State' })
      .click();
    await page.getByRole('option', { name: /^Approved \(\d/ }).click();
    await closeFilters(page);
    await page
      .getByRole('button', { name: /^Actions for fine of/ })
      .first()
      .click();
    await page.getByRole('menuitem', { name: 'Waive' }).click();
    await dialog(page).getByLabel('Reason').fill('Flooded road');
    await dialog(page).getByRole('button', { name: 'Waive' }).click();
    await expect(page.getByText('Fine waived.')).toBeVisible();
    await page.getByRole('button', { name: 'By staff' }).click();
    await expect(page.getByRole('region', { name: 'Fines by staff' })).toContainText('EMP006');

    // The employee's own view (the demo signs in as one who was late).
    await openModulePage(page, 'My space', 'My Fines');
    await expect(page.getByRole('heading', { name: 'My fines' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'My fines', exact: true })).toContainText(
      'Pending',
    );

    // Payroll deducts the approved fines.
    await openMenuLink(page, 'Payroll', 'Payroll Processing');
    await page.locator('a.period').first().click();
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    await page.getByRole('searchbox', { name: /Search by employee/ }).fill('EMP006');
    await page
      .getByRole('row', { name: /open payslip/ })
      .first()
      .click();
    await expect(dialog(page).getByText('Uniform')).toBeVisible();
    await page.keyboard.press('Escape');

    await openMenuLink(page, 'Fines', 'Staff Fines');
    await expect(page.getByRole('region', { name: 'Staff fines summary' })).toContainText(
      /In payroll\s*[1-9]/,
    );
  });
});
