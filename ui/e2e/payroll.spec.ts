import { Locator, Page } from '@playwright/test';
import { dialogFocused, expect, test, openModulePage } from './fixtures';
import { closeFilters, openFilters } from './filters';

const dialog = (page: Page) => page.getByRole('dialog');
const alertDialog = (page: Page) => page.getByRole('alertdialog');

/** Opens a Material select by its arrow end (the label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor(); // it may still be rendering
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}
async function chooseInDialog(page: Page, name: string, option: string | RegExp, exact = true) {
  await expect(dialog(page)).toBeVisible();
  await openSelect(dialog(page).getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}
/** Chooses an option of a select in the list's Filter drawer, then closes the drawer. */
async function chooseFilter(page: Page, name: string, option: string | RegExp) {
  await openFilters(page);
  const drawer = page.getByRole('dialog', { name: 'Filters' });
  await openSelect(drawer.getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await closeFilters(page);
}
/** Navigates inside the app: `page.goto` would reload it and reset the in-memory data. */
async function openMenuLink(page: Page, group: string, link: string) {
  await openModulePage(page, group, link);
}

test.describe('payroll setup', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('manages salary components and protects those used by a structure', async ({ page }) => {
    await page.goto('/payroll/salary-components');
    await expect(page.getByRole('heading', { name: 'Salary components' })).toBeVisible();
    const row = (name: string) => page.getByRole('row', { name: `${name}, open details` });
    await expect(row('Housing allowance')).toContainText('% of basic');
    await expect(row('Housing allowance')).toContainText('+ 50,000');

    // Amounts follow the sample basic salary, chosen in the Filter drawer.
    await chooseFilter(page, 'Sample basic salary', '1,000,000');
    await expect(row('Housing allowance')).toContainText('+ 100,000');
    await expect(page.getByRole('region', { name: 'Salary components summary' })).toContainText(
      'Net on 1,000,000',
    );

    // Errors appear only once Save is pressed.
    await page.getByRole('button', { name: 'Add component' }).click();
    await dialogFocused(page);
    await expect(dialog(page).getByText('Code is required.')).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Create component' }).click();
    await expect(dialog(page).getByText('Code is required.')).toBeVisible();
    await dialog(page).getByLabel('Code').fill('HOUSING');
    await dialog(page).getByLabel('Component name').fill('Annual bonus');
    await dialog(page)
      .getByRole('radio', { name: /^% of basic/ })
      .check();
    await dialog(page).getByLabel('Percentage').fill('150');
    await dialog(page).getByRole('button', { name: 'Create component' }).click();
    await expect(dialog(page).getByText('Another component already uses this code.')).toBeVisible();
    await expect(dialog(page).getByText('A percentage can’t be more than 100.')).toBeVisible();
    await dialog(page).getByLabel('Code').fill('BONUS');
    await dialog(page).getByLabel('Percentage').fill('8');
    await expect(dialog(page).getByText('+ MMK 80,000')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Create component' }).click();
    await expect(
      page.getByText('Salary component "Annual bonus" created successfully.'),
    ).toBeVisible();
    await expect(row('Annual bonus')).toContainText('8%');

    // A component a structure uses cannot be deleted.
    await row('Housing allowance').click();
    await expect(dialog(page).getByText('Staff structure')).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);

    await row('Annual bonus').click();
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Salary component "Annual bonus" deleted.')).toBeVisible();
  });

  test('shows structures as cards and side by side, with a pay preview', async ({ page }) => {
    await page.goto('/payroll/salary-structures');
    const card = (name: string) => page.getByRole('article', { name });
    await expect(page.getByRole('article')).toHaveCount(3);
    await expect(card('Staff structure')).toContainText('Housing allowance');
    await expect(card('Staff structure')).toContainText('10% of basic');
    await expect(card('Staff structure')).toContainText(/\d+ employees?/);

    // Amounts follow the basic chosen in the Filter drawer: on 1,000,000 Housing (10%) is 100,000.
    await chooseFilter(page, 'Basic salary for the pay preview', '3,000,000');
    await expect(card('Staff structure')).toContainText('3,000,000');
    await chooseFilter(page, 'Basic salary for the pay preview', '1,000,000');
    await expect(card('Staff structure')).toContainText('1,000,000');

    // Status filter (in the drawer; the counts sit in the summary) and search.
    await expect(page.getByRole('region', { name: 'Salary structures summary' })).toContainText(
      /Total structures\s*3/,
    );
    await chooseFilter(page, 'Status', /^Inactive/);
    await expect(page.getByRole('article')).toHaveCount(0);
    await chooseFilter(page, 'Status', 'All');
    await page.getByLabel('Search by code or name').fill('exec');
    await expect(page.getByRole('article')).toHaveCount(1);
    await page.getByLabel('Search by code or name').fill('');

    // Compare: one column per structure, totals at the bottom.
    await page.getByRole('button', { name: 'Compare' }).click();
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader', { name: /Management structure/ })).toBeVisible();
    await expect(table.getByRole('row', { name: /Housing allowance/ })).toContainText('+ 100,000');
    await expect(table.getByRole('row', { name: /^Net pay/ })).toContainText('MMK');
    await page.getByRole('button', { name: 'Structures', exact: true }).click();

    // Details: counts and the pay preview, which follows its own basic.
    await card('Staff structure').getByRole('button', { name: 'View details' }).click();
    await dialogFocused(page);
    await expect(dialog(page).getByRole('heading', { name: 'Staff structure' })).toBeVisible();
    await expect(dialog(page).getByText('Gross pay')).toBeVisible();
    // People are on it, so it cannot be deleted from here.
    await expect(dialog(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Edit structure' }).click();
    await expect(
      dialog(page).getByRole('heading', { name: 'Edit salary structure' }),
    ).toBeVisible();
    await expect(dialog(page).getByText(/Saving updates pay for \d+ employees?/)).toBeVisible();
    await expect(
      dialog(page).getByRole('checkbox', { name: /Pension \(employee\)/ }),
    ).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);
  });

  test('adds a structure, with errors only after Save', async ({ page }) => {
    await page.goto('/payroll/salary-structures');
    await page.getByRole('button', { name: 'Add structure' }).click();
    await dialogFocused(page);
    const save = dialog(page).getByRole('button', { name: 'Create structure' });
    await expect(dialog(page).getByText('Code is required.')).toHaveCount(0);
    await save.click();
    await expect(dialog(page).getByText('Code is required.')).toBeVisible();
    await expect(dialog(page).getByText('Choose at least one component.')).toBeVisible();

    await dialog(page).getByLabel('Code').fill('STAFF');
    await dialog(page).getByLabel('Structure name').fill('Sales structure');
    await dialog(page)
      .getByRole('checkbox', { name: /Income tax/ })
      .check();
    await save.click();
    await expect(dialog(page).getByText('Another structure already uses this code.')).toBeVisible();
    await expect(dialog(page).getByText('Include at least one earning.')).toBeVisible();

    // The preview follows the boxes: on 1,000,000, Housing adds 100,000.
    await dialog(page).getByLabel('Code').fill('SALES');
    await dialog(page)
      .getByRole('checkbox', { name: /Housing allowance/ })
      .check();
    await dialog(page).getByRole('radio', { name: '1,000,000' }).click();
    await expect(dialog(page).getByText('+ 100,000')).toBeVisible();
    await save.click();
    await expect(
      page.getByText('Salary structure "Sales structure" created successfully.'),
    ).toBeVisible();
    await expect(page.getByRole('article', { name: 'Sales structure' })).toContainText(
      '0 employees',
    );
  });

  test('lists employee salaries with the sample label', async ({ page }) => {
    await page.goto('/payroll/salary-structures');
    await expect(page.getByRole('article')).toHaveCount(3);

    await openMenuLink(page, 'Payroll', 'Employee Salaries');
    await expect(page.getByRole('heading', { name: 'Employee salaries' })).toBeVisible();
    const salaryRows = page.locator('tr.salary-row');
    await expect(salaryRows.first()).toContainText('Current');

    // A basic salary outside the employee's grade band is flagged at once and refused on save.
    await page.getByRole('button', { name: 'Assign salary' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', /EMP015/, false);
    await dialog(page).getByRole('radio', { name: /Staff/ }).check();
    await dialog(page).getByLabel('Monthly basic salary').fill('99999');
    await dialog(page).getByLabel('Effective from').fill('2026-11-02');
    await expect(
      dialog(page)
        .getByText(/Below the .* band/)
        .first(),
    ).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save salary' }).click();
    await expect(dialog(page).getByText(/band/).first()).toBeVisible();
  });
});

test.describe('payroll processing workflow', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('processes, reviews, approves and pays the current period, then shows payslips', async ({
    page,
  }) => {
    await page.goto('/payroll/processing');
    const periods = page.getByRole('table', { name: 'Payroll periods' }).locator('tbody tr');
    await expect(periods.filter({ hasText: 'Draft' })).toHaveCount(1);
    await expect(periods.filter({ hasText: 'Paid' })).toHaveCount(6);
    await expect(page.getByRole('heading', { name: 'Net pay by month' })).toBeVisible();

    // Draft: the checks before processing, then process with a summary.
    await page.getByRole('button', { name: 'Open and process' }).click();
    await expect(page).toHaveURL(/\/payroll\/processing\/\d+$/);
    await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible();
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    await expect(page.getByText(/processed\. Review the payslips/)).toBeVisible();

    // Pending approval: totals, flags, departments and payslips.
    await expect(page.getByRole('region', { name: /Payroll totals/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Needs a look' })).toBeVisible();
    const slips = page.locator('tr.slip-row');
    await expect(slips.first()).toBeVisible();
    await expect(page.getByText(/^Showing 10 of \d+ payslips$/)).toBeVisible();

    // Payslip preview drawer, stepping to the next payslip.
    await slips.first().click();
    await expect(dialog(page).getByText(/^Net pay ·/)).toBeVisible();
    await expect(dialog(page).getByText('1 of', { exact: false })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Next payslip' }).click();
    await expect(dialog(page).getByText(/^2 of \d+$/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Approve payroll' }).click();
    await expect(dialog(page).getByText('Flagged for review')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Approve payroll' }).click();
    await expect(page.getByText(/approved\./)).toBeVisible();
    await expect(page.getByText(/Payslips are locked/)).toBeVisible();

    await page.getByRole('button', { name: 'Mark as paid' }).click();
    await dialog(page).getByRole('button', { name: 'Mark as paid' }).click();
    await expect(page.getByText(/marked as paid\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print all payslips' })).toBeVisible();

    // Payslip of a person in the period just paid
    await openMenuLink(page, 'Payroll', 'Payslips');
    await expect(page.getByRole('heading', { name: 'Payslips' })).toBeVisible();
    // The newest period is selected; it was just paid, so its payslips are released to employees.
    await expect(page.getByRole('combobox', { name: 'Payroll period' })).toContainText('Paid');
    // The sheet is the default view; the access column and the person links are in the table.
    await page.getByRole('radio', { name: 'Table' }).click();
    await expect(page.getByText('Released').first()).toBeVisible();
    await page.locator('.person__name').first().click();
    await expect(page).toHaveURL(/\/payroll\/payslips\/\d+$/);
    await expect(page.getByRole('article', { name: /^Payslip, / })).toBeVisible();
    await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
    await page.getByRole('button', { name: 'Next payslip' }).click();
    await expect(page.getByText(/^2 of \d+$/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Print payslip for/ })).toBeVisible();
  });

  test('returns a processed period to draft, deletes a draft with undo', async ({ page }) => {
    await page.goto('/payroll/processing');
    const periods = page.getByRole('table', { name: 'Payroll periods' }).locator('tbody tr');
    await periods
      .filter({ hasText: 'Draft' })
      .getByRole('button', { name: /^Process / })
      .click();
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    await expect(page.getByText(/processed\. Review the payslips/)).toBeVisible();

    await page.getByRole('button', { name: 'Return to draft' }).click();
    await dialogFocused(page);
    await alertDialog(page).getByLabel('Reason (optional)').fill('Allowance changed');
    await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
    await expect(page.getByText(/returned to draft\./)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible();

    // Paid periods are final: only View, no delete.
    await page.getByRole('link', { name: 'All periods' }).click();
    const paid = periods.filter({ hasText: 'Paid' }).first();
    await expect(paid.getByRole('button', { name: /^View / })).toBeVisible();
    await expect(paid.getByRole('button', { name: /^Delete / })).toHaveCount(0);

    // A draft can be deleted, and the delete undone.
    await periods
      .filter({ hasText: 'Draft' })
      .getByRole('button', { name: /^Delete / })
      .click();
    await expect(periods.filter({ hasText: 'Draft' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(periods.filter({ hasText: 'Draft' })).toHaveCount(1);
  });

  // PAY-86
  test('splits a month by days when the salary changes in it, and follows a corrected date', async ({
    page,
  }) => {
    const RAISED = { code: 'EMP006', name: 'Hnin Ei Phyu', basic: 3_000_000 };
    // The Draft period is the current month: the raise starts on its 16th and is then moved to the
    // 1st. The sample data revises salaries on 1 January, so the clock is held outside January.
    await page.clock.install({ time: new Date('2026-11-18T10:00:00+06:30') });
    await page.goto('/payroll/employee-salaries');
    const month = await page.evaluate(() =>
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Yangon' }).slice(0, 7),
    );
    const [year, number] = month.split('-').map(Number);
    const days = new Date(year, number, 0).getDate();

    const openSalary = async () => {
      await page
        .getByRole('searchbox', { name: 'Search by name, employee ID or remarks' })
        .fill(RAISED.code);
      await expect(page.locator('tr.salary-row')).toHaveCount(1);
      await page.locator('tr.salary-row').click();
      await dialogFocused(page);
    };
    const process = async () => {
      await openMenuLink(page, 'Payroll', 'Payroll Processing');
      await page.getByRole('button', { name: 'Open and process' }).click();
      await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible();
    };
    const confirm = async () => {
      await page.getByRole('button', { name: 'Process payroll' }).first().click();
      await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
      await expect(page.getByText(/processed\. Review the payslips/)).toBeVisible();
      await page
        .getByRole('searchbox', { name: 'Search by employee name or code' })
        .fill(RAISED.code);
      await expect(page.locator('tr.slip-row')).toHaveCount(1);
    };

    // The raise is a new row; the form says what payroll does with the month.
    await openSalary();
    await dialog(page).getByRole('button', { name: 'Revise salary' }).click();
    await dialog(page).getByLabel('Monthly basic salary').fill(String(RAISED.basic));
    await dialog(page).getByLabel('Effective from').fill(`${month}-01`);
    const split = dialog(page).getByText(/Payroll splits that month by days/);
    await expect(dialog(page).getByText(/applies until/)).toBeVisible();
    await expect(split).toHaveCount(0); // from the 1st: nothing to split
    await dialog(page).getByLabel('Effective from').fill(`${month}-16`);
    await expect(split).toBeVisible();
    // "Before" comes from a preview that follows the date: wait until it is the one for the 16th.
    const monthName = new Date(year, number - 1, 15).toLocaleString('en-US', { month: 'short' });
    const until = `15 ${monthName} ${year}`;
    await expect(dialog(page).getByText(`applies until ${until}`)).toBeVisible();
    const before = dialog(page).locator('.change__col').first().locator('strong');
    const old = Number((await before.innerText()).replace(/\D/g, ''));
    expect(old).not.toBe(RAISED.basic);
    await dialog(page).getByRole('button', { name: 'Save salary' }).click();
    await expect(page.getByText(new RegExp(`Salary of ${RAISED.name} `))).toBeVisible();

    // The checks before processing count it, the row of the review is tagged.
    await process();
    await expect(
      page.getByText('1 salary change in the month will be split by days'),
    ).toBeVisible();
    await confirm();
    const row = page.locator('tr.slip-row');
    await expect(row).toContainText('Salary changed');

    // Her payslip: each salary for its own days.
    await row.click();
    const note = `15/${days} days × ${old} + ${days - 15}/${days} days × ${RAISED.basic}`;
    await expect(dialog(page).getByText(note)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await openMenuLink(page, 'Payroll', 'Payslips');
    await page.getByRole('radio', { name: 'Table' }).click();
    await page.getByRole('searchbox', { name: /Employee name or code/ }).fill(RAISED.code);
    await page.locator('.person__name').filter({ hasText: RAISED.name }).first().click();
    const sheet = page.getByRole('article', { name: new RegExp(`^Payslip, ${RAISED.name}, `) });
    const basic = sheet.getByRole('row', { name: /^Basic salary/ });
    await expect(basic).toContainText(note);
    const paid = Math.round(((old * 15 + RAISED.basic * (days - 15)) / days) * 100) / 100;
    await expect(basic).toContainText(paid.toLocaleString('en-US'));

    // The date was wrong, the raise starts on the 1st: back to draft, correct the row, again.
    await openMenuLink(page, 'Payroll', 'Payroll Processing');
    await page
      .getByRole('table', { name: 'Payroll periods' })
      .locator('tbody tr')
      .filter({ hasText: 'Pending Approval' })
      .getByRole('button', { name: /^(View|Review|Open)/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Return to draft' }).click();
    await dialogFocused(page);
    await alertDialog(page).getByLabel('Reason (optional)').fill('Wrong date of the raise');
    await alertDialog(page).getByRole('button', { name: 'Return to draft' }).click();
    await expect(page.getByText(/returned to draft\./)).toBeVisible();
    await openMenuLink(page, 'Payroll', 'Employee Salaries');
    await openSalary();
    await dialog(page).locator('.tl__card').filter({ hasText: '3,000,000' }).click();
    await dialog(page).getByRole('button', { name: 'Edit this row' }).click();
    await dialog(page).getByLabel('Effective from').fill(`${month}-01`);
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog(page)).toHaveCount(0);

    // One salary for the whole month now.
    await process();
    await expect(page.getByText(/will be split by days/)).toHaveCount(0);
    await confirm();
    await expect(row).not.toContainText('Salary changed');
    await expect(row).toContainText('3,000,000');
  });

  test('shows payroll history with a table alternative to the chart', async ({ page }) => {
    await page.goto('/payroll/history');
    await expect(page.getByRole('heading', { name: 'Payroll history' })).toBeVisible();
    await expect(page.getByRole('region', { name: /Summary/ })).toBeVisible();
    await expect(page.getByText(/Sample/).first()).toBeVisible();

    // Selecting a bar shows that period's breakdown.
    await page.getByRole('button', { name: /^August 2026/ }).click();
    await expect(page.getByRole('heading', { name: 'August 2026' })).toBeVisible();
    await expect(page.getByText('Where gross pay went')).toBeVisible();
    await expect(page.getByText('Basic salary')).toBeVisible();

    // The chart has a table alternative.
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(page.getByRole('table', { name: /per period/ })).toBeVisible();

    // Every period links to its payslips.
    await expect(page.getByRole('link', { name: /^Payslips, / }).first()).toBeVisible();
  });

  test('shows the salary summary on an employee profile', async ({ page }) => {
    await page.goto('/employees');
    await page
      .getByRole('link', { name: /Thura Aung/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/employees\/1$/);
    await page.getByRole('tab', { name: 'Salary' }).click();
    await expect(page.getByText('sample data').first()).toBeVisible();
    await expect(page.getByRole('row', { name: /Net salary/ })).toBeVisible();
  });
});

test.describe('payroll on mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'Mobile only');

  test('payslips list is usable without horizontal page scroll', async ({ page }) => {
    await page.goto('/payroll/payslips');
    await expect(page.getByRole('heading', { name: 'Payslips' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});
