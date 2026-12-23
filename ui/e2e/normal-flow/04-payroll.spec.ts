/**
 * Flow 4: monthly payroll and payslips (normal flow).
 *
 * A. Su Myat Noe (HR Administrator) looks at the pay set-up (components, structures, overtime
 *    policies, proration, attendance bonus) and gives EMP056 Sai Htoo Aung a salary from the 1st.
 *    EMP006 Hnin Ei Phyu gets a raise from the 16th: payroll splits her month by days.
 * B. The month's changes: unpaid leave and overtime (approved), a pay item, the generated
 *    attendance bonus and an Excel import of pay items.
 * C. Su Myat Noe processes the Draft period (Draft -> Pending Approval) and checks the payslips.
 *    May Thu Kyaw (Payroll Officer) approves it (-> Approved) and marks it paid (-> Paid). Su Myat
 *    Noe then finds her own payslip in My Payslips and prints it.
 *
 * Guide: Flow 4
 */
import { Locator, Page } from '@playwright/test';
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
  switchTo,
  test,
} from './helpers';

// A step that cannot act fails within 15 s instead of waiting for the 10-minute test timeout.
test.use({ actionTimeout: 15_000 });

type ExcelJSModule = typeof import('exceljs');
async function excelLib(): Promise<ExcelJSModule> {
  const module = await import('exceljs');
  return ((module as { default?: ExcelJSModule }).default ?? module) as ExcelJSModule;
}

// The sample data is dated from the clock. The flow runs on a fixed day, Wednesday 25 November
// 2026, so "this month" is November 2026 and its dates are known.
const NOW = new Date('2026-11-25T10:00:00+06:30');
const MONTH = { year: 2026, month: 11, first: '2026-11-01', name: 'November 2026' };
// Two working days of the month (2026-11-20 and 2026-11-23 are holidays in the sample data).
const UNPAID_LEAVE = { from: '2026-11-26', to: '2026-11-27' }; // Thursday and Friday
// Overtime on days without sample overtime of EMP056: today, and last Saturday.
const APPROVED_OVERTIME_DAY = '2026-11-25';
const PENDING_OVERTIME_DAY = '2026-11-21';
// A raise from the 16th: 15 of November's 30 days on the old basic salary, 15 on the new one.
const RAISE = { basic: 3_000_000, from: '2026-11-16', days: 15, of: 30 };

/** Opens a Material select by its arrow end (the label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

async function chooseInDialog(page: Page, name: string, option: string | RegExp) {
  const choice = page.getByRole('option', { name: option }).first();
  // A click while another panel (an autocomplete) is closing does not open the select: try again.
  await expect(async () => {
    if (!(await page.getByRole('listbox').isVisible())) {
      await openSelect(dialog(page).getByRole('combobox', { name }));
    }
    await expect(choice).toBeVisible({ timeout: 1000 });
  }).toPass();
  await choice.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Adds an overtime entry of 18:00–20:00 for EMP056 on a day. */
async function addOvertimeForSaiHtooAung(page: Page, date: string) {
  await page.getByRole('button', { name: 'Add overtime', exact: true }).click();
  await dialogFocused(page);
  await chooseInDialog(page, 'Employee', /\(EMP056\)/);
  await dialog(page).getByLabel('Date').fill(date);
  await dialog(page).getByLabel('Overtime start').fill('18:00');
  await dialog(page).getByLabel('Overtime end').fill('20:00');
  await expect(dialog(page)).toContainText('2.0 h of overtime');
  await dialog(page).getByRole('button', { name: 'Month-end processing' }).click();
  await dialog(page).getByRole('button', { name: 'Add overtime entry' }).click();
  await expect(page.getByText(/Overtime entry for Sai Htoo Aung added/)).toBeVisible();
}

/** Opens a payslip of the newest period from Payroll > Payslips (Table view). */
async function openPayslipOf(page: Page, code: string, name: string) {
  await openMenu(page, 'Payroll', 'Payslips');
  await expect(page.getByRole('heading', { name: 'Payslips', level: 1 })).toBeVisible();
  // The sheet is the default view; the person links are in the table.
  await page.getByRole('radio', { name: 'Table' }).click();
  await page.getByRole('searchbox', { name: /Employee name or code/ }).fill(code);
  await page.locator('.person__name').filter({ hasText: name }).first().click();
  const sheet = page.getByRole('article', { name: new RegExp(`^Payslip, ${name}, `) });
  await expect(sheet).toContainText(code);
  return sheet;
}

test('Flow 4: payroll, from the pay set-up to a paid period and My Payslips', async ({ page }) => {
  /** EMP006's basic salary before the raise, as the form shows it. */
  let oldBasic = 0;

  await page.clock.install({ time: NOW });
  // Printing opens the browser's print dialog: count the requests instead.
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number; print: () => void };
    w.__printCalls = 0;
    w.print = () => {
      w.__printCalls++;
    };
  });

  await test.step('Su Myat Noe signs in', async () => {
    await startAs(page, PEOPLE.suMyatNoe);
  });

  // ---------------------------------------------------------------- A. Set-up: the pay structure

  await test.step('A1. Look at the salary components and structures, add TST-ALW', async () => {
    await openMenu(page, 'Payroll', 'Salary Structures');
    await expect(page.getByRole('article', { name: 'Staff structure' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Management structure' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Executive structure' })).toBeVisible();

    await openMenu(page, 'Payroll', 'Salary Components');
    await expect(page.getByRole('heading', { name: 'Salary components' })).toBeVisible();
    await expect(page.getByRole('row', { name: 'Housing allowance, open details' })).toBeVisible();

    await page.getByRole('button', { name: 'Add component' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Code').fill('TST-ALW');
    await dialog(page).getByLabel('Component name').fill('Test allowance');
    await dialog(page)
      .getByRole('radio', { name: /^Earning/ })
      .check();
    await dialog(page)
      .getByRole('radio', { name: /^Fixed/ })
      .check();
    await dialog(page).getByLabel('Monthly amount').fill('25000');
    await dialog(page).getByRole('button', { name: 'Create component' }).click();
    await expect(
      page.getByText('Salary component "Test allowance" created successfully.'),
    ).toBeVisible();
    await expect(page.getByRole('row', { name: 'Test allowance, open details' })).toBeVisible();
  });

  await test.step('A2. Try it on a salary: amounts follow the basic, pay items are not counted', async () => {
    const housing = page.getByRole('row', { name: 'Housing allowance, open details' });
    // The sample basic salary became a select in the Filter drawer.
    await chooseFilter(page, 'Sample basic salary', '1,000,000');
    await expect(housing).toContainText('100,000');
    await chooseFilter(page, 'Sample basic salary', '500,000');
    await expect(housing).toContainText('50,000');
    await expect(page.getByRole('row', { name: 'Pay difference (+), open details' })).toContainText(
      'Pay items only',
    );
  });

  await test.step('A3. Give EMP056 Sai Htoo Aung a salary: STAFF, 800,000, from the 1st', async () => {
    await openMenu(page, 'Payroll', 'Employee Salaries');
    await expect(page.getByRole('heading', { name: 'Employee salaries' })).toBeVisible();
    // The people and structures the form offers are loaded with the list.
    await expect(page.locator('tr.salary-row').first()).toContainText('Current');
    await page.getByRole('button', { name: 'Assign salary' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', /EMP056/);
    await dialog(page).getByRole('radio', { name: /Staff/ }).check();
    await dialog(page).getByLabel('Monthly basic salary').fill('800000');
    await dialog(page).getByLabel('Effective from').fill(MONTH.first);
    await expect(dialog(page).getByText(/Must stay inside the G\d band/)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save salary' }).click();
    await expect(page.getByText('Salary of Sai Htoo Aung saved.')).toBeVisible();
  });

  await test.step('A3. Raise EMP006 Hnin Ei Phyu to 3,000,000 from the 16th, with Revise salary', async () => {
    await page
      .getByRole('searchbox', { name: 'Search by name, employee ID or remarks' })
      .fill('EMP006');
    await expect(page.locator('tr.salary-row')).toHaveCount(1);
    await page.locator('tr.salary-row').click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Revise salary' }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Revise salary' })).toBeVisible();
    await dialog(page).getByLabel('Monthly basic salary').fill(String(RAISE.basic));
    await dialog(page).getByLabel('Effective from').fill(RAISE.from);
    // The old row is not changed: it ends the day before, and payroll pays each for its days.
    await expect(dialog(page).getByText(/Payroll splits that month by days/)).toBeVisible();
    const before = dialog(page).locator('.change__col').first().locator('strong');
    oldBasic = Number((await before.innerText()).replace(/\D/g, ''));
    expect(oldBasic).toBeGreaterThan(0);
    expect(oldBasic).not.toBe(RAISE.basic);
    await dialog(page).getByRole('button', { name: 'Save salary' }).click();
    await expect(page.getByText('Salary of Hnin Ei Phyu saved.')).toBeVisible();
  });

  await test.step('A4. Look at the overtime policies and try 1,700 per hour (then Cancel)', async () => {
    await openMenu(page, 'Payroll', 'Overtime Policies');
    const defaultPolicy = page.getByRole('row', { name: 'Default, open details' });
    await expect(defaultPolicy).toContainText('Everyone');
    await expect(defaultPolicy).toContainText('×1.5');

    await page.getByRole('button', { name: 'Add policy' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Company', 'APEX Technologies');
    await chooseInDialog(page, 'Paid as', 'Amount per hour');
    await dialog(page).getByLabel('Rate', { exact: true }).fill('1700');
    // What it pays for 2 h 30 min: 2.5 × 1,700.
    await expect(dialog(page).locator('.preview__total')).toContainText('4,250');
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await test.step('A5. Try the salary proration: 330,000 for 4 days of 30 is 44,000', async () => {
    await openMenu(page, 'Payroll', 'Salary Proration');
    // The sample moved into the "Try it" drawer, for the open rule.
    const tryIt = await openTryIt(page);
    await tryIt.getByLabel(/Basic salary/).fill('330000');
    await tryIt.getByLabel('Days in the month').fill('30');
    await tryIt.getByLabel('Days employed').fill('4');
    await expect(tryIt.locator('.result')).toContainText('44,000');
    await closeTryIt(page);
  });

  await test.step('A6. Try the attendance bonus: 1 day counted pays 30,000', async () => {
    await openMenu(page, 'Payroll', 'Attendance Bonus');
    // The sample moved into the "Try it" drawer, for the open rule.
    const tryIt = await openTryIt(page);
    await tryIt.getByLabel('Days counted').fill('1');
    await expect(tryIt.locator('.result')).toContainText('30,000');
    await closeTryIt(page);
  });

  // ----------------------------------------------------- B. The month's changes (pay items)

  await test.step('B1. Set-up: EMP056 takes 2 days of unpaid leave this month, approved', async () => {
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', 'Sai Htoo Aung (EMP056)');
    await dialog(page)
      .getByRole('radio', { name: /Unpaid leave/ })
      .click();
    await dialog(page).getByLabel('First day').fill(UNPAID_LEAVE.from);
    await dialog(page).getByLabel('Last day').fill(UNPAID_LEAVE.to);
    await expect(dialog(page).locator('.summary strong')).toHaveText('2');
    await dialog(page).getByLabel('Reason').fill('Family matter');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();

    await openMenu(page, 'Leave Management', 'Leave Approvals');
    await page
      .locator('button.q', { hasText: 'Sai Htoo Aung' })
      .filter({ hasText: 'Unpaid' })
      .click();
    const panel = page.locator('section.panel');
    await panel.getByPlaceholder('Shown to the employee').fill('OK');
    await panel.getByRole('button', { name: 'Approve' }).click();
    const approved = page.getByText(/leave for Sai Htoo Aung approved\./);
    await expect(approved).toBeVisible();
    // The decision is sent when the Undo toast closes.
    await expect(approved).toBeHidden({ timeout: 15_000 });
  });

  await test.step('B1. Set-up: EMP056 overtime 18:00–20:00, one approved and one pending', async () => {
    await openMenu(page, 'Attendance', 'Overtime');
    await expect(page.locator('tr.ot-row').first()).toBeVisible();
    await addOvertimeForSaiHtooAung(page, APPROVED_OVERTIME_DAY);
    await page.getByRole('searchbox', { name: 'Search employee or reason' }).fill('EMP056');
    await page
      .getByRole('row', { name: `Sai Htoo Aung, ${APPROVED_OVERTIME_DAY}, open details` })
      .getByRole('button', { name: 'Approve overtime for Sai Htoo Aung' })
      .click();
    const approved = page.getByText(/Overtime for Sai Htoo Aung approved\./);
    await expect(approved).toBeVisible();
    await expect(approved).toBeHidden({ timeout: 15_000 });

    await addOvertimeForSaiHtooAung(page, PENDING_OVERTIME_DAY);
  });

  await test.step('B2. Add a pay item: EMP056, Pay difference (+), 50,000', async () => {
    await openMenu(page, 'Payroll', 'Pay Items');
    await expect(page.getByRole('heading', { name: 'Pay items' })).toBeVisible();
    // The month filter shows MM/yyyy.
    await expect(page.getByRole('textbox', { name: 'Month', exact: true })).toHaveValue(
      `${MONTH.month}/${MONTH.year}`,
    );
    // The components the form offers are loaded with the page (the Component select of the Filter
    // drawer lists them).
    await chooseFilter(page, 'Component', 'Pay difference (+)');
    await chooseFilter(page, 'Component', 'All');
    await page.getByRole('button', { name: 'Add item' }).click();
    await dialogFocused(page);
    await pickEmployeeOption(
      page,
      dialog(page).getByRole('combobox', { name: 'Employee' }),
      'EMP056',
    );
    await chooseInDialog(page, 'Component', /^Pay difference \(\+\)/);
    await dialog(page)
      .getByLabel(/^Amount/)
      .fill('50000');
    await dialog(page).getByRole('button', { name: 'Add item' }).click();
    await expect(page.getByText('Pay item added.')).toBeVisible();
    await expect(
      page
        .getByRole('table', { name: 'Pay items' })
        .getByRole('row')
        .filter({ hasText: 'Sai Htoo Aung' })
        .filter({ hasText: 'Pay difference (+)' }),
    ).toContainText('+50,000');
  });

  await test.step('B3. Generate the attendance bonus: preview first, then save', async () => {
    await page.getByRole('button', { name: 'Generate attendance bonus' }).click();
    const preview = dialog(page).getByRole('table', { name: 'Attendance bonus to generate' });
    await expect(preview).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save bonus' }).click();
    await expect(page.getByText(/Attendance bonus saved: \d+ changes?\./)).toBeVisible();
    await expect(
      page.getByRole('table', { name: 'Pay items' }).getByText('Generated').first(),
    ).toBeVisible();
  });

  await test.step('B4. Excel: download the pay items template and import an update', async () => {
    await page.getByRole('link', { name: 'Import' }).click();
    await expect(page).toHaveURL(/\/data-exchange\/import\?module=pay-items/);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download template' }).click();
    const template = new (await excelLib()).Workbook();
    await template.xlsx.readFile(await (await downloadPromise).path());
    expect(template.worksheets.map((w) => w.name)).toEqual(
      expect.arrayContaining(['Pay items', 'Component codes']),
    );
    const headers = (template.getWorksheet('Pay items')!.getRow(1).values as string[]).slice(1);
    expect(headers).toEqual(
      expect.arrayContaining(['Employee Code', 'Year', 'Month', 'Component Code']),
    );

    // The same key (EMP056, this month, DIFF-PLUS) with a new amount: an update, not a new item.
    const row: Record<string, string | number> = {
      'Employee Code': 'EMP056',
      Year: MONTH.year,
      Month: MONTH.month,
      'Component Code': 'DIFF-PLUS',
      Amount: 55000,
      Note: 'Corrected amount',
    };
    const upload = new (await excelLib()).Workbook();
    const sheet = upload.addWorksheet('Pay items');
    sheet.addRow(headers);
    sheet.addRow(headers.map((h) => row[h] ?? null));
    await page.getByRole('button', { name: 'Continue to upload' }).click();
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name: 'pay-items-november.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: Buffer.from(await upload.xlsx.writeBuffer()),
      });
    await page.getByRole('button', { name: 'Check file' }).click();
    await expect(page.getByText('All columns match the template')).toBeVisible();
    await page.getByRole('button', { name: 'Validate file' }).click();
    // The review shows the key columns; the amount stays hidden.
    await expect(page.getByRole('region', { name: 'Validation summary' })).toContainText(
      'Total rows',
    );
    await expect(page.getByText('55000')).toHaveCount(0);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Import now' }).click();
    await expect(page.getByRole('tabpanel', { name: 'Result' })).toContainText(
      '0 inserted, 1 updated.',
    );

    // Back on Pay Items, only EMP056's items: the imported amount replaced the old one.
    await openMenu(page, 'Payroll', 'Pay Items');
    // The Employee filter is a select in the Filter drawer ("EMP056 · Sai Htoo Aung").
    await chooseFilter(page, 'Employee', /^EMP056 ·/);
    const diff = page
      .getByRole('table', { name: 'Pay items' })
      .getByRole('row')
      .filter({ hasText: 'Pay difference (+)' });
    await expect(diff).toHaveCount(1);
    await expect(diff).toContainText('+55,000');
  });

  // --------------------------------------------------------- C. Process, review, approve

  await test.step('C1. Process this month’s Draft period: it becomes Pending Approval', async () => {
    await openMenu(page, 'Payroll', 'Payroll Processing');
    await page.getByRole('button', { name: 'Open and process' }).click();
    await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible();
    // Only the raise from the 16th is split: the salary from the 1st covers the whole month.
    await expect(
      page.getByText('1 salary change in the month will be split by days'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    await expect(page.getByText(/processed\. Review the payslips/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`${MONTH.name} payroll`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i);
    await expect(page.locator('tr.slip-row').first()).toBeVisible();
  });

  await test.step('C2. The month’s pay items are locked now', async () => {
    await openMenu(page, 'Payroll', 'Pay Items');
    await expect(page.getByRole('status').filter({ hasText: 'are locked' })).toContainText(
      `Pay items of ${MONTH.name} are locked (Pending Approval)`,
    );
    await expect(page.getByRole('button', { name: 'Add item' })).toHaveCount(0);
  });

  await test.step('C3. Open EMP056’s payslip: unpaid leave, overtime pay and the pay item', async () => {
    const sheet = await openPayslipOf(page, 'EMP056', 'Sai Htoo Aung');
    await expect(sheet.getByRole('row', { name: /^Basic salary/ })).toContainText('800,000');
    await expect(sheet.getByRole('row', { name: /^Unpaid leave 2 day\(s\)/ })).toBeVisible();
    await expect(sheet.getByRole('row', { name: /^Overtime pay/ })).toBeVisible();
    await expect(
      sheet.getByRole('row', { name: /^Pay difference \(\+\) Monthly item/ }),
    ).toContainText('55,000');
    await expect(sheet.getByRole('row', { name: /^Gross pay/ })).toBeVisible();
    await expect(sheet.getByRole('row', { name: /^Total deductions/ })).toBeVisible();
    await expect(sheet.getByRole('region', { name: 'Net pay' })).toBeVisible();
    // Each approved entry, with its policy: today's 2 h by the Default policy is paid, the
    // pending one is not.
    const overtime = page.getByRole('region', { name: 'Overtime details' });
    const today = overtime.getByRole('row').filter({ hasText: APPROVED_OVERTIME_DAY });
    await expect(today).toContainText('Default');
    await expect(today).toContainText('2h 00m');
    await expect(overtime.getByRole('row').filter({ hasText: PENDING_OVERTIME_DAY })).toHaveCount(
      0,
    );
  });

  await test.step('C3. Open EMP006’s payslip: 15 days on the old basic, 15 days on the new one', async () => {
    const sheet = await openPayslipOf(page, 'EMP006', 'Hnin Ei Phyu');
    const basic = sheet.getByRole('row', { name: /^Basic salary/ });
    await expect(basic).toContainText(
      `${RAISE.days}/${RAISE.of} days × ${oldBasic} + ${RAISE.days}/${RAISE.of} days × ${RAISE.basic}`,
    );
    const paid = (oldBasic * RAISE.days + RAISE.basic * RAISE.days) / RAISE.of;
    await expect(basic).toContainText(paid.toLocaleString('en-US'));
  });

  await test.step('C4. Cash payslips: EMP038 and EMP053 are paid in cash', async () => {
    const boBoHan = await openPayslipOf(page, 'EMP038', 'Bo Bo Han');
    await expect(boBoHan).toContainText('Payment: Cash.');
    await expect(boBoHan.getByText('Bank account')).toHaveCount(0);
    const ingyinThwe = await openPayslipOf(page, 'EMP053', 'Ingyin Thwe');
    await expect(ingyinThwe).toContainText('Payment: Cash.');
    await expect(ingyinThwe.getByText('Bank account')).toHaveCount(0);
  });

  await test.step('C5. Payslips: the Sheet view with its Total row, Excel, then the Table view', async () => {
    await openMenu(page, 'Payroll', 'Payslips');
    await page.getByRole('searchbox', { name: /Employee name or code/ }).fill('');
    await page.getByRole('radio', { name: 'Sheet' }).click();
    const grid = page.getByRole('region', { name: `Payslips, ${MONTH.name}` });
    await expect(grid.getByRole('row', { name: /^Total \(\d+\)/ })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export Excel' }).click();
    expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
    // The table shows who can see the payslip: nobody yet, the period is not approved.
    await page.getByRole('radio', { name: 'Table' }).click();
    await expect(page.getByText('Not released').first()).toBeVisible();
  });

  await test.step('C6. May Thu Kyaw approves the period', async () => {
    await switchTo(page, PEOPLE.mayThuKyaw);
    await openMenu(page, 'Payroll', 'Payroll Processing');
    await page
      .getByRole('table', { name: 'Payroll periods' })
      .locator('tbody tr')
      .filter({ hasText: 'Pending Approval' })
      .getByRole('button', { name: /^(View|Review|Open)/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Approve payroll' }).click();
    await dialog(page).getByRole('button', { name: 'Approve payroll' }).click();
    await expect(page.getByText(/approved\./).first()).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: 'Approved by May Thu Kyaw on' }),
    ).toBeVisible();
  });

  await test.step('C7. May Thu Kyaw marks it as paid: Paid is final', async () => {
    await page.getByRole('button', { name: 'Mark as paid' }).click();
    await dialog(page).getByRole('button', { name: 'Mark as paid' }).click();
    await expect(page.getByText(/marked as paid\./)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Paid');
    await expect(page.getByRole('status').filter({ hasText: /^\s*check\s*Paid on/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Return to draft' })).toHaveCount(0);
  });

  await test.step('C8. Payroll History shows the processed periods', async () => {
    await openMenu(page, 'Payroll', 'Payroll History');
    await expect(page.getByRole('heading', { name: 'Payroll history' })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`^${MONTH.name}`) })).toBeVisible();
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(page.getByRole('table', { name: /per period/ })).toContainText(MONTH.name);
  });

  await test.step('C9. Su Myat Noe opens My Payslips and prints her payslip', async () => {
    await switchTo(page, PEOPLE.suMyatNoe);
    await openMenu(page, 'My Payslips', 'My Payslips');
    await expect(page.getByRole('heading', { name: 'My payslips' })).toBeVisible();
    const rows = page.locator('tr.mat-mdc-row');
    await expect(rows.first()).toContainText(MONTH.name);
    await rows.first().click();
    await expect(page.getByRole('article', { name: /^Payslip, Su Myat Noe, / })).toBeVisible();
    await page.getByRole('button', { name: /^Print payslip for / }).click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls))
      .toBe(1);
  });
});
