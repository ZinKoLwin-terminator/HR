/**
 * Flow 9: fines (normal flow).
 *
 * Su Myat Noe (HR Administrator) turns on the attendance policy (late-minute tiers), gives the
 * Late fine type an approval number and adds a Uniform type. On Staff Fines she generates this
 * month's late fines and adds a Uniform fine for EMP006: each fine starts Pending, is approved
 * (Pending -> Approved) or waived (Approved -> Waived). Payroll then deducts the approved fines,
 * and the fine shows as In payroll.
 *
 * Guide: Flow 9
 */
import { dialogFocused, pickEmployeeOption } from '../fixtures';
import {
  chooseFilter,
  closeTryIt,
  dialog,
  expect,
  openMenu,
  openTryIt,
  PEOPLE,
  startAs,
  test,
} from './helpers';

// A step that cannot act fails within 15 s instead of waiting for the 10-minute test timeout.
test.use({ actionTimeout: 15_000 });

test('Flow 9: fines, from the attendance policy to the payslip', async ({ page }) => {
  // The sample data is dated from the clock. A day late in a month gives the month late days.
  await page.clock.install({ time: new Date('2026-11-25T18:00:00+06:30') });
  const monthStart = '2026-11-01';

  await test.step('Su Myat Noe signs in', async () => {
    await startAs(page, PEOPLE.suMyatNoe);
  });

  await test.step('Try the attendance policy: 45 minutes late costs 5,000', async () => {
    await openMenu(page, 'Fines', 'Attendance Policy');
    await expect(page.getByRole('heading', { name: 'Attendance policy' })).toBeVisible();
    // The sample calculator moved into the "Try it" drawer, for the open rule.
    const tryIt = await openTryIt(page);
    await tryIt.getByRole('spinbutton', { name: 'Minutes late' }).fill('45');
    await expect(tryIt.getByText(/5,000 \(31–60 min: 5,000\)/)).toBeVisible();
    await closeTryIt(page);
  });

  await test.step('Turn the policy on from the 1st of this month with a 20% limit', async () => {
    await page.getByRole('combobox', { name: 'Mode' }).click();
    await page.getByRole('option', { name: 'On', exact: true }).click();
    await page.getByLabel('Effective from').fill(monthStart);
    await page.getByLabel('Staff fine limit a month (% of basic)').fill('20');
    await page.getByRole('button', { name: 'Save rule' }).click();
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByText('Attendance policy saved.')).toBeVisible();
  });

  await test.step('Give the Late fine type its approval number and date', async () => {
    await openMenu(page, 'Fines', 'Fine Types');
    await expect(page.getByText('Missing: not deducted')).toBeVisible();
    await page.getByRole('button', { name: /^Actions for Late fine/ }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Approval number').fill('LD-1');
    await dialog(page).getByLabel('Approval date').fill(monthStart);
    await dialog(page).getByRole('button', { name: /Save/ }).click();
    await expect(page.getByRole('cell', { name: 'LD-1', exact: true })).toBeVisible();
    await expect(page.getByText('Missing: not deducted')).toHaveCount(0);
  });

  await test.step('Add the Uniform fine type (3,000, approval LD-2)', async () => {
    await page.getByRole('button', { name: /Add fine type/ }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Code').fill('UNIFORM');
    await dialog(page).getByLabel('Fine name').fill('Uniform');
    await dialog(page).getByLabel('Default amount').fill('3000');
    await dialog(page).getByLabel('Approval number').fill('LD-2');
    await dialog(page).getByLabel('Approval date').fill(monthStart);
    await dialog(page)
      .getByRole('button', { name: /Create|Add|Save/ })
      .click();
    await expect(page.getByRole('cell', { name: 'UNIFORM', exact: true })).toBeVisible();
  });

  await test.step('Generate this month’s attendance fines and save them', async () => {
    await openMenu(page, 'Fines', 'Staff Fines');
    await page.getByRole('button', { name: 'Generate attendance fines' }).click();
    await expect(dialog(page).getByText(/Fines start as Pending/)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save fines' }).click();
    await expect(page.getByText(/\d+ attendance fine\(s\) updated\./)).toBeVisible();
  });

  await test.step('Generate again: nothing changes, no fine is made twice', async () => {
    await page.getByRole('button', { name: 'Generate attendance fines' }).click();
    await expect(dialog(page).getByText(/^\s*0 changes of \d+ late days?\./)).toBeVisible();
    await expect(
      dialog(page).getByRole('table', { name: 'Attendance fines to generate' }),
    ).toContainText('Unchanged');
    await expect(dialog(page).getByRole('button', { name: 'Save fines' })).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await test.step('Add a Uniform fine for EMP006 Hnin Ei Phyu: it starts Pending', async () => {
    await page.getByRole('button', { name: 'Add fine', exact: true }).click();
    await dialogFocused(page);
    const employee = dialog(page).getByRole('combobox', { name: 'Employee' });
    await pickEmployeeOption(page, employee, 'EMP006');
    await dialog(page).getByRole('combobox', { name: 'Fine type' }).click();
    await page.getByRole('option', { name: 'Uniform' }).click();
    // The type's default amount fills the amount.
    await expect(dialog(page).getByLabel(/^Amount/)).toHaveValue('3000');
    await dialog(page).getByLabel('Reason').fill('No uniform');
    await dialog(page).getByRole('button', { name: 'Add fine' }).click();
    await expect(page.getByText('Fine added. Approve it to deduct it.')).toBeVisible();

    const search = page.getByRole('searchbox', { name: /Search by employee/ });
    await search.fill('EMP006');
    const fines = page.getByRole('table', { name: 'Fines' });
    await expect(fines.getByRole('row').filter({ hasText: 'No uniform' })).toContainText('Pending');
    await search.fill('');
  });

  await test.step('Approve all pending fines', async () => {
    await page.getByRole('button', { name: /^Approve all pending/ }).click();
    await dialog(page).getByRole('button', { name: 'Approve all' }).click();
    // Su Myat Noe's own fines are left out and stay Pending.
    await expect(page.getByText(/\d+ (fine\(s\) )?approved/).first()).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by employee/ }).fill('EMP006');
    await expect(
      page.getByRole('table', { name: 'Fines' }).getByRole('row').filter({ hasText: 'No uniform' }),
    ).toContainText('Approved');
    await page.getByRole('searchbox', { name: /Search by employee/ }).fill('');
  });

  await test.step('Waive one approved fine (reason: Flooded road)', async () => {
    // The state buttons became the State select of the Filter drawer; its choices carry the counts.
    await chooseFilter(page, 'State', /^Approved \(\d/);
    await page
      .getByRole('button', { name: /^Actions for fine of/ })
      .first()
      .click();
    await page.getByRole('menuitem', { name: 'Waive' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Reason').fill('Flooded road');
    await dialog(page).getByRole('button', { name: 'Waive' }).click();
    await expect(page.getByText('Fine waived.')).toBeVisible();
  });

  await test.step('See the fines by staff', async () => {
    await page.getByRole('button', { name: 'By staff' }).click();
    await expect(page.getByRole('region', { name: 'Fines by staff' })).toContainText('EMP006');
  });

  await test.step('Open My Fines: only Su Myat Noe’s own fines', async () => {
    await openMenu(page, 'My Fines', 'My Fines');
    await expect(page.getByRole('heading', { name: 'My fines' })).toBeVisible();
    const mine = page.getByRole('region', { name: 'My fines', exact: true });
    await expect(mine).toContainText('Pending');
    await expect(mine).not.toContainText('No uniform');
  });

  await test.step('Process the draft payroll: EMP006’s payslip deducts Uniform', async () => {
    await openMenu(page, 'Payroll', 'Payroll Processing');
    await page.getByRole('button', { name: 'Open and process' }).click();
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    await expect(page.getByText(/processed\. Review the payslips/)).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by employee/ }).fill('EMP006');
    await page
      .getByRole('row', { name: /open payslip/ })
      .first()
      .click();
    await expect(dialog(page).getByText('Uniform')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await test.step('Back on Staff Fines, the deducted fines are In payroll', async () => {
    await openMenu(page, 'Fines', 'Staff Fines');
    // The counts moved from the state buttons to the summary beside the title.
    await expect(page.getByRole('region', { name: 'Staff fines summary' })).toContainText(
      /In payroll\s*[1-9]/,
    );
  });
});
