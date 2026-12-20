import { Download, Locator, Page } from '@playwright/test';
import { dialogFocused } from '../fixtures';
import { closeFilters, openFilters } from '../filters';
import { PEOPLE, dialog, expect, openMenu, startAs, test } from './helpers';

/**
 * Users and permissions, Excel, dashboard and reports, normal flow. Su Myat Noe (HR
 * Administrator) does every step:
 *   roles (creates "Test Coordinator") -> permissions of a role (change, Save, Reset) -> a user
 *   account for EMP056 (name and email from the employee record) and unlocking EMP012 -> general
 *   settings (organization name, date format) -> Excel export of a filtered list -> Excel import
 *   of two new employees from the template ("2 inserted") and the import history -> the dashboard
 *   cards and recent activity -> printing a list.
 * Permissions are a simulation in this demo: nothing is enforced.
 * Guide: Flow 8 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path steps 9-10).
 */

type ExcelJSModule = typeof import('exceljs');
async function excel(): Promise<ExcelJSModule> {
  const module = await import('exceljs');
  return ((module as { default?: ExcelJSModule }).default ?? module) as ExcelJSModule;
}

const rows = (page: Page) => page.locator('tr.mat-mdc-row');
const toast = (page: Page, text: string | RegExp) =>
  page.locator('.app-toast').filter({ hasText: text });
const printCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls);

/** Opens a Material select at its arrow end (the floating label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

async function choose(scope: Locator | Page, page: Page, name: string, option: string | RegExp) {
  await openSelect(scope.getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Picks a command from a table row's "Actions for ..." menu. */
async function rowAction(page: Page, rowText: string | RegExp, action: string) {
  await rows(page)
    .filter({ hasText: rowText })
    .first()
    .getByRole('button', { name: /^Actions for/ })
    .click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}

/** Clicks a button that starts a download and reads the downloaded workbook. */
async function downloadWorkbook(page: Page, click: () => Promise<void>) {
  const pending: Promise<Download> = page.waitForEvent('download');
  await click();
  const download = await pending;
  const workbook = new (await excel()).Workbook();
  await workbook.xlsx.readFile(await download.path());
  return { workbook, fileName: download.suggestedFilename() };
}

/** Opens the main Dashboard (the first "Dashboard" link; module groups have their own). */
async function openMainDashboard(page: Page) {
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Dashboard', exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test('settings, Excel and dashboard: users and permissions, export, import, dashboard, print', async ({
  page,
}) => {
  // The browser's print dialog would block the test: count the requests instead.
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number; print: () => void };
    w.__printCalls = 0;
    w.print = () => {
      w.__printCalls++;
    };
  });
  await startAs(page, PEOPLE.suMyatNoe);

  // ---- Users and permissions --------------------------------------------------------------

  await test.step('Su Myat Noe looks at the 7 roles and creates the role "Test Coordinator"', async () => {
    await openMenu(page, 'Settings', 'Roles');
    await expect(page.getByRole('heading', { name: 'Roles', level: 1 })).toBeVisible();
    await expect(rows(page)).toHaveCount(7);
    await page.getByRole('button', { name: 'Add role' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Role name').fill('Test Coordinator');
    await dialog(page).getByRole('button', { name: 'Create role' }).click();
    await expect(toast(page, 'Role "Test Coordinator" created successfully.')).toBeVisible();
    await expect(rows(page)).toHaveCount(8);
  });

  await test.step('In Permissions she gives Recruiter "Employees View" and saves', async () => {
    await openMenu(page, 'Settings', 'Permissions');
    await expect(page.getByRole('heading', { name: 'Permissions', level: 1 })).toBeVisible();
    await choose(page, page, 'Role', 'Recruiter');
    await expect(
      page.getByRole('checkbox', { name: 'Recruitment Create', exact: true }),
    ).toBeChecked();
    await page.getByRole('checkbox', { name: 'Employees View', exact: true }).check();
    await page.getByRole('button', { name: 'Save permissions' }).click();
    await expect(toast(page, 'Permissions of Recruiter saved (simulation).')).toBeVisible();
    // Saved and read back: nothing left to save.
    await expect(page.getByRole('button', { name: 'Save permissions' })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: 'Employees View', exact: true })).toBeChecked();
  });

  await test.step('Reset brings back the last saved permissions', async () => {
    await page.getByRole('checkbox', { name: 'Organization View', exact: true }).check();
    await expect(page.getByRole('button', { name: 'Save permissions' })).toBeEnabled();
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(
      page.getByRole('checkbox', { name: 'Organization View', exact: true }),
    ).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Employees View', exact: true })).toBeChecked();
  });

  await test.step('In Users she creates an account for EMP056 Sai Htoo Aung (role Employee)', async () => {
    await openMenu(page, 'Settings', 'Users');
    await expect(page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Add user' }).click();
    await dialogFocused(page);
    await choose(dialog(page), page, 'Employee', /EMP056/);
    await choose(dialog(page), page, 'Role', 'Employee');
    await dialog(page).getByRole('button', { name: 'Create user' }).click();
    await expect(toast(page, 'User "Sai Htoo Aung" created successfully.')).toBeVisible();
    // The name and the email come from the employee record.
    await page.getByRole('searchbox', { name: 'Search by name or email' }).fill('Sai Htoo');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Sai Htoo Aung');
    await expect(rows(page).first()).toContainText('saihtoo.aung@apexhorizon.example');
    await expect(rows(page).first()).toContainText('Employee');
    await page.getByRole('searchbox', { name: 'Search by name or email' }).fill('');
  });

  await test.step('She unlocks the locked account of EMP012 Zaw Lin Oo', async () => {
    await openFilters(page);
    await choose(page, page, 'Status', 'Locked');
    await closeFilters(page);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Zaw Lin Oo');
    await rowAction(page, 'Zaw Lin Oo', 'Unlock account');
    await expect(toast(page, 'Zaw Lin Oo unlocked.')).toBeVisible();
    await expect(rows(page)).toHaveCount(0); // no longer Locked
    await openFilters(page);
    await choose(page, page, 'Status', 'All');
    await closeFilters(page);
  });

  await test.step('In General Settings she saves "APEX Group Test" and the date format dd MMM yyyy', async () => {
    await openMenu(page, 'Settings', 'General Settings');
    await expect(page.getByLabel('Organization name')).toHaveValue('APEX Group');
    await page.getByLabel('Organization name').fill('APEX Group Test');
    await choose(page, page, 'Date format', 'dd MMM yyyy');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(toast(page, 'General settings saved (simulation).')).toBeVisible();
    // Lists show dates as "19 Dec 2026" at once. The shell no longer shows the organization name
    // (the sidebar and page footers lost it in the list workspace redesign): printed pages carry
    // it, checked in the last step.
    await openMenu(page, 'Settings', 'Users');
    await expect(rows(page).first()).toContainText(/\b\d{2} [A-Z][a-z]{2} \d{4}\b/);
    await openMenu(page, 'Settings', 'General Settings');
    await expect(page.getByLabel('Organization name')).toHaveValue('APEX Group Test');
  });

  // ---- Excel ------------------------------------------------------------------------------

  await test.step('She searches the Employee List for "Daniel" and exports: only the found rows', async () => {
    await openMenu(page, 'Employees', 'Employee List');
    await expect(page.locator('tr.emp-row').first()).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by employee code/ }).fill('Daniel');
    await expect(page.locator('tr.emp-row')).toHaveCount(1);
    await expect(page.locator('tr.emp-row').first()).toContainText('Daniel Carter');

    await page.getByRole('button', { name: 'Export' }).click();
    await expect(
      dialog(page).getByRole('heading', { name: 'Export Employees to Excel' }),
    ).toBeVisible();
    const { workbook, fileName } = await downloadWorkbook(page, () =>
      dialog(page).getByRole('button', { name: 'Export to Excel' }).click(),
    );
    expect(fileName).toMatch(/^employees-export-\d{8}-\d{4}\.xlsx$/);
    const sheet = workbook.getWorksheet('Employees')!;
    expect(sheet.rowCount).toBe(2); // the header and Daniel Carter
    expect(String(sheet.getRow(2).values)).toContain('Daniel');
  });

  await test.step('She exports the departments from Organization > Departments', async () => {
    await openMenu(page, 'Organization', 'Departments');
    await expect(rows(page).first()).toBeVisible();
    await page.getByRole('button', { name: 'Export' }).click();
    await expect(
      dialog(page).getByRole('heading', { name: 'Export Departments to Excel' }),
    ).toBeVisible();
    const { workbook, fileName } = await downloadWorkbook(page, () =>
      dialog(page).getByRole('button', { name: 'Export to Excel' }).click(),
    );
    expect(fileName).toMatch(/^departments-export-\d{8}-\d{4}\.xlsx$/);
    expect(workbook.getWorksheet('Departments')!.rowCount).toBeGreaterThan(2);
  });

  let headers: string[] = [];
  let reference = { company: '', branch: '', department: '', position: '' };

  await test.step('In Data Exchange > Import Data she picks Employees and downloads the template', async () => {
    await openMenu(page, 'Data Exchange', 'Import Data');
    await expect(page.getByRole('heading', { name: 'Import data', level: 1 })).toBeVisible();
    await expect(page.getByText('Choose what to import')).toBeVisible();
    await choose(page, page, 'Module', 'Employees');
    await expect(page.getByText('Existing records are matched by')).toContainText('Employee Code');
    const { workbook, fileName } = await downloadWorkbook(page, () =>
      page.getByRole('button', { name: 'Download template' }).click(),
    );
    expect(fileName).toBe('employees-import-template.xlsx');
    // The template explains itself: instructions and a field guide next to the data sheet.
    expect(workbook.worksheets.map((w) => w.name)).toEqual(
      expect.arrayContaining(['Instructions', 'Employees', 'Field guide', 'Organization codes']),
    );
    headers = (workbook.getWorksheet('Employees')!.getRow(1).values as string[]).slice(1);
    const codes = workbook.getWorksheet('Organization codes')!;
    reference = {
      company: String(codes.getCell(2, 1).value),
      branch: String(codes.getCell(2, 3).value),
      department: String(codes.getCell(2, 5).value),
      position: String(codes.getCell(2, 7).value),
    };
  });

  await test.step('She fills in two fictional employees and imports them: "2 inserted"', async () => {
    // Two fictional people, written into the downloaded template's columns.
    const person = (code: string, first: string, last: string): Record<string, string> => ({
      'Employee Code': code,
      'First Name': first,
      'Last Name': last,
      Gender: 'Female',
      'Date of Birth': '1995-05-20',
      'Marital Status': 'Single',
      Nationality: 'Myanmar',
      'National ID': `NRC-TEST-${code}`,
      'Work Email': `${first.toLowerCase()}.${last.toLowerCase()}@apexhorizon.example`,
      'Mobile Phone': '+95 9 123 456 789',
      'Address Line 1': '1 Sample Street',
      City: 'Yangon',
      Country: 'Myanmar',
      'Emergency Contact Name': 'Sample Contact',
      'Emergency Contact Relationship': 'Spouse',
      'Emergency Contact Phone': '+95 9 987 654 321',
      'Employment Type': 'Full-time',
      'Employment Status': 'Active',
      'Joining Date': '2026-12-01',
      'Company Code': reference.company,
      'Branch Code': reference.branch,
      'Department Code': reference.department,
      'Position Code': reference.position,
      'Bank Name': 'Sample Bank',
      'Bank Account Holder': `${first} ${last}`,
      'Bank Account Number': `9000000${code.slice(-3)}`,
    });
    const upload = new (await excel()).Workbook();
    const sheet = upload.addWorksheet('Employees');
    sheet.addRow(headers);
    for (const row of [person('EMP801', 'Aye', 'Sample'), person('EMP802', 'Hla', 'Sample')]) {
      sheet.addRow(headers.map((h) => row[h] ?? null));
    }
    const buffer = Buffer.from(await upload.xlsx.writeBuffer());

    await page.getByRole('button', { name: 'Continue to upload' }).click();
    await expect(page.getByText('Upload your Excel file')).toBeVisible();
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'two-new-employees.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    });
    await page.getByRole('button', { name: 'Check file' }).click();
    await expect(page.getByText('All columns match the template')).toBeVisible();
    await page.getByRole('button', { name: 'Validate file' }).click();

    // Review: both rows are valid.
    const summary = page.getByRole('region', { name: 'Validation summary' });
    await expect(summary.getByText('Total rows').locator('..')).toContainText('2');
    await expect(summary.getByText('Ready to import').locator('..')).toContainText('2');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(page.getByText('Confirm the import')).toBeVisible();
    await expect(page.getByText('2 record(s) will be added.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Import now' }).click();
    await expect(
      page.getByRole('tabpanel', { name: 'Result' }).getByText('2 inserted, 0 updated.'),
    ).toBeVisible();
  });

  await test.step('She looks at the batch in Import History', async () => {
    await page.getByRole('link', { name: 'View import history' }).click();
    await expect(page.getByRole('heading', { name: 'Import history', level: 1 })).toBeVisible();
    const batch = rows(page).filter({ hasText: 'two-new-employees.xlsx' });
    await expect(batch).toContainText('Employees');
    await expect(batch).toContainText('Completed');
  });

  // ---- Dashboard and reports --------------------------------------------------------------

  await test.step('On the Dashboard she reads the cards; a card opens its screen', async () => {
    await openMainDashboard(page);
    const figures = page.getByRole('region', { name: 'Key figures' });
    await expect(figures).toBeVisible();
    for (const label of ['Employees', 'New joiners']) {
      await expect(figures.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(figures.getByText(/^Present, /)).toBeVisible();
    await expect(page.locator('app-attention-card')).toContainText('Leave requests');
    await expect(page.getByRole('heading', { name: 'Payroll', exact: true })).toBeVisible();
    await expect(page.locator('app-recruitment-summary-card')).toBeVisible();

    await figures.getByRole('link', { name: /Employees/ }).click();
    await expect(page).toHaveURL(/\/employees\/list$/);
  });

  await test.step('Recent activity lists what she did today', async () => {
    await openMainDashboard(page);
    const activity = page.getByRole('region', { name: 'Recent activity' });
    await expect(activity).toContainText('Excel import of Employees (two-new-employees.xlsx)');
  });

  await test.step('She prints a list: "Print current view" lays it out without the Actions column', async () => {
    await openMenu(page, 'Organization', 'Departments');
    const screenRows = rows(page);
    await expect(screenRows.first()).toBeVisible();
    const count = await screenRows.count();
    await page.getByRole('button', { name: /^Print / }).click();
    await page.getByRole('menuitem', { name: /Print current view/ }).click();
    await expect.poll(() => printCalls(page)).toBe(1);
    const printTable = page.locator('.print-only table.print-table');
    await expect(printTable.locator('tbody tr')).toHaveCount(count);
    await expect(printTable).not.toContainText('Actions');
    // The printed page is headed with the organization name saved in General Settings.
    await expect(page.locator('.print-only .print-header__org')).toHaveText('APEX Group Test');
  });
});
