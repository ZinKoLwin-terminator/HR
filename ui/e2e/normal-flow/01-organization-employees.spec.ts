import { Locator, Page } from '@playwright/test';
import { dialogFocused, searchEmployeesInApp } from '../fixtures';
import { closeFilters, openFilters } from '../filters';
import { PEOPLE, dialog, expect, openMenu, startAs, test } from './helpers';

/*
 * Flow 1: the company structure, then a new employee on top of it (normal flow only).
 * Su Myat Noe (HR Administrator) checks the structure an employee depends on: company → branch →
 * department → position (with its job grade), and the reporting lines. She then hires Nilar Htay
 * (HR Executive, grade G2 filled in from the position), files her contract, sets how she is paid,
 * adds her background and photo, and applies for her first annual leave. Finally she promotes an
 * employee, prints an employment certificate and puts a former employee on the do-not-rehire list.
 * Guide: Flow 1 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md), quick path step 1 (Data A).
 */

test.skip(({ isMobile }) => isMobile, 'The normal flows are recorded on desktop');
// A step that cannot act fails within 15 s instead of waiting for the 10-minute test timeout.
test.use({ actionTimeout: 15_000 });

const rows = (page: Page) => page.locator('tr.mat-mdc-row');
const empRows = (page: Page) => page.locator('tr.emp-row');
const section = (page: Page, id: string) => page.locator(`#sec-${id}`);
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/**
 * Chooses an option of a dropdown (Material select) inside `scope`. A select does not open while
 * its list is still loading, so the click is repeated until the list opens.
 */
async function choose(page: Page, scope: Locator | Page, name: string, option: string) {
  const select = scope.getByRole('combobox', { name, exact: true });
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) await select.click();
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Opens an employee's profile from the employee list (navigation inside the app). */
async function openProfile(page: Page, search: string, name: string) {
  await searchEmployeesInApp(page, search);
  await expect(empRows(page)).toHaveCount(1);
  await empRows(page).first().getByRole('link', { name }).click();
  await expect(heading(page)).toHaveText(name);
}

/** A 1 x 1 PNG, enough for the profile photo. */
const PHOTO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('Flow 1: organization structure and a new employee', async ({ page }) => {
  // Nilar joins "today" and asks for leave in March 2027, which needs three months of service: the
  // clock is held at a date from which that is true.
  await page.clock.install({ time: new Date('2026-11-18T10:00:00+06:30') });
  await startAs(page, PEOPLE.suMyatNoe);

  await test.step('Su Myat Noe looks at the companies and adds Brand New Co', async () => {
    await openMenu(page, 'Organization', 'Companies');
    await expect(rows(page)).toHaveCount(3);
    for (const name of ['APEX Technologies', 'APEX Logistics', 'APEX Ventures']) {
      await expect(rows(page).filter({ hasText: name })).toHaveCount(1);
    }
    await page.getByRole('button', { name: 'Add company' }).click();
    await page.getByLabel('Company code').fill('BNC');
    await page.getByLabel('Company name').fill('Brand New Co');
    // The form also needs these (the guide names only code and name; fictional values).
    await page.getByLabel('Legal name').fill('Brand New Co Ltd');
    await page.getByLabel('Founded date').fill('2020-05-01');
    await page.getByLabel('Industry').fill('Retail');
    await page.getByLabel('Email').fill('hello@brandnew.example');
    await page.getByLabel('Phone').fill('+95 1 555 0999');
    await page.getByLabel('City').fill('Yangon');
    await page.getByRole('button', { name: 'Create company' }).click();
    await expect(page.getByText('Company "Brand New Co" created successfully.')).toBeVisible();
    await page.getByRole('link', { name: 'Back to companies' }).click();
    await expect(rows(page)).toHaveCount(4);
  });

  await test.step('She opens APEX Logistics, adds a branch and opens the company edit page', async () => {
    await rows(page)
      .filter({ hasText: 'APEX Logistics' })
      .getByText('APEX Logistics')
      .first()
      .click();
    await expect(heading(page)).toHaveText('APEX Logistics');
    await page.getByRole('tab', { name: /Branches/ }).click();
    const branchRows = page.locator('app-data-table tr.mat-mdc-row');
    await expect(branchRows).toHaveCount(2);

    await page.getByRole('button', { name: 'Add branch' }).click();
    await dialogFocused(page);
    // The company is fixed to the one whose page is open.
    await expect(dialog(page)).toContainText('New branch for APEX Logistics');
    await dialog(page).getByLabel('Branch code').fill('BGO-WH');
    await dialog(page).getByLabel('Branch name').fill('Bago Warehouse');
    await dialog(page).getByLabel('City').fill('Bago');
    await dialog(page).getByRole('radio', { name: 'Warehouse' }).click();
    await dialog(page).getByLabel('Opened date').fill('2024-02-01');
    await dialog(page).getByRole('button', { name: 'Create branch' }).click();
    await expect(page.getByText('Branch "Bago Warehouse" was added.')).toBeVisible();
    await expect(branchRows.filter({ hasText: 'Bago Warehouse' })).toContainText('New');

    // Editing a company is a page of its own, with a save bar at the bottom.
    await page.getByRole('link', { name: 'Edit company' }).click();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+\/edit$/);
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
  });

  await test.step('She filters departments by company; a new department offers only that company’s branches', async () => {
    await openMenu(page, 'Organization', 'Departments');
    await expect(rows(page).first()).toBeVisible();
    await openFilters(page);
    await page.getByRole('combobox', { name: 'Company' }).click();
    await page.getByRole('option', { name: 'APEX Logistics' }).click();
    await closeFilters(page);
    await expect(rows(page)).toHaveCount(2);

    await page.getByRole('button', { name: 'Add department' }).click();
    await expect(page).toHaveURL(/\/organization\/departments\/new$/);
    await choose(page, page, 'Company', 'APEX Technologies');
    await page.getByRole('combobox', { name: 'Branch' }).click();
    await expect(page.getByRole('option')).toHaveText([
      'Mandalay Branch',
      'Nay Pyi Taw Office',
      'Singapore Regional Office',
      'Yangon Head Office',
    ]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel' }).click();
    const discard = page.getByRole('alertdialog');
    if (await discard.isVisible()) {
      await discard.getByRole('button', { name: 'Discard changes' }).click();
    }
    await expect(page).toHaveURL(/\/organization\/departments$/);
  });

  await test.step('She looks at the job grades and the positions, each with its grade', async () => {
    await openMenu(page, 'Organization', 'Job Grades');
    await expect(rows(page)).toHaveCount(9);
    await expect(rows(page).first()).toContainText('G1');
    await openMenu(page, 'Organization', 'Positions');
    await expect(page.getByRole('columnheader', { name: 'Grade' })).toBeVisible();
    await expect(rows(page).first()).toBeVisible();
    // Every position on the page names its grade (G1–G9).
    await expect(rows(page).filter({ hasNotText: /\bG[1-9]\b/ })).toHaveCount(0);
  });

  await test.step('She reads the reporting structure by employee, department and position, and saves it as an image', async () => {
    await openMenu(page, 'Organization', 'Reporting Structure');
    const chart = page.getByRole('region', { name: /^Organization chart/ });
    await page.getByRole('button', { name: 'Expand all' }).click();
    await expect(chart.getByText('Thura Aung').first()).toBeVisible();

    await choose(page, page, 'Show the structure', 'By department');
    await expect(
      page.getByRole('region', { name: 'Organization chart, department' }),
    ).toBeVisible();
    await choose(page, page, 'Show the structure', 'By position');
    await expect(page.getByRole('region', { name: 'Organization chart, position' })).toBeVisible();

    const layout = page.getByRole('radiogroup', { name: 'Layout' });
    await layout.getByRole('radio', { name: 'List' }).click();
    await expect(layout.getByRole('radio', { name: 'List' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await layout.getByRole('radio', { name: 'Chart' }).click();

    const downloading = page.waitForEvent('download', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Export image' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(
      /^reporting-structure-position-\d{4}-\d{2}-\d{2}\.png$/,
    );
    await expect(page.getByText('The chart image is saved.')).toBeVisible();
  });

  await test.step('She adds Nilar Htay as HR Executive; grade G2 fills in and the history says she joined', async () => {
    await openMenu(page, 'Employees', 'Add Employee');
    await expect(heading(page)).toHaveText('Add employee');
    // The next free code is filled in.
    await expect(page.getByLabel('Employee code')).toHaveValue('EMP061');

    const personal = section(page, 'personal');
    await personal.getByLabel('Full name').fill('Nilar Htay');
    await personal.getByRole('radio', { name: 'Female' }).click();
    await personal.getByLabel('Date of birth').fill('1996-04-12');
    await choose(page, personal, 'Marital status', 'Single');
    await personal.getByLabel(/National ID/).fill('12/KaMaYa(N)123456');

    // Contact, address and emergency contact are required too (fictional values).
    const contact = section(page, 'contact');
    await contact.getByLabel('Work email').fill('nilar.htay@apexhorizon.example');
    await contact.getByLabel('Mobile phone').fill('+95 9 123 456 789');
    const address = section(page, 'address');
    await address.getByLabel('Address line 1').fill('No. 5, Sample Road');
    await address.getByLabel('City').fill('Yangon');
    const emergency = section(page, 'emergency');
    await emergency.getByLabel('Full name').fill('Htay Win');
    await choose(page, emergency, 'Relationship', 'Father');
    await emergency.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 987 654 321');

    const organization = section(page, 'organization');
    await choose(page, organization, 'Company', 'APEX Technologies');
    await choose(page, organization, 'Branch', 'Yangon Head Office');
    await choose(page, organization, 'Department', 'Human Resources');
    await choose(page, organization, 'Position', 'HR Executive');
    await expect(organization.getByRole('combobox', { name: 'Job grade' })).toContainText('G2');

    // Paid by bank transfer to start with (fictional account).
    const bank = section(page, 'bank');
    await bank.getByLabel('Bank name').fill('Sample Bank');
    await bank.getByLabel('Account holder name').fill('NILAR HTAY');
    await bank.getByLabel('Account number').fill('123456789012');

    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page.getByText('Employee "Nilar Htay" created successfully.')).toBeVisible();
    await expect(heading(page)).toHaveText('Nilar Htay');
    await expect(page.getByText('HR Executive · Human Resources')).toBeVisible();
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByText('Joined as HR Executive')).toBeVisible();
  });

  await test.step('She looks through Nilar’s profile tabs', async () => {
    for (const tab of ['Overview', 'Employment', 'Background', 'Documents', 'Leave', 'Salary']) {
      await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
      await expect(page.getByRole('tab', { name: new RegExp(`^${tab}`) })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    }
  });

  await test.step('She uploads Nilar’s contract on Employee Documents', async () => {
    await openMenu(page, 'Employees', 'Employee Documents');
    await page.getByRole('button', { name: 'Add document' }).click();
    await dialogFocused(page);
    await choose(page, dialog(page), 'Employee', 'Nilar Htay (EMP061)');
    await choose(page, dialog(page), 'Document type', 'Employment Contract');
    await dialog(page).getByLabel('Title').fill('Employment contract');
    await dialog(page)
      .locator('input[type=file]')
      .setInputFiles({
        name: 'nilar-contract.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 sample'),
      });
    await dialog(page).getByRole('button', { name: 'Create document' }).click();
    await expect(
      page.getByText('Document "Employment contract" created successfully.'),
    ).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by title/ }).fill('employment contract');
    await expect(rows(page).filter({ hasText: 'Nilar Htay (EMP061)' })).toHaveCount(1);
  });

  await test.step('She switches Nilar’s salary payment to Cash; the account stays on file', async () => {
    await openProfile(page, 'EMP061', 'Nilar Htay');
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await expect(page).toHaveURL(/\/edit$/);
    const bank = section(page, 'bank');
    await bank.scrollIntoViewIfNeeded();
    await bank.getByRole('radio', { name: 'Cash' }).click();
    await expect(bank).toContainText('Salary is paid in cash; payslips show no bank account.');
    await expect(bank).toContainText('The account stays on file');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Employee "Nilar Htay" updated successfully.')).toBeVisible();
    await page.getByRole('tab', { name: 'Overview' }).click();
    await expect(page.getByRole('tabpanel')).toContainText(/Payment method\s*Cash/);
  });

  await test.step('She adds Nilar’s family member, work experience and qualification; the Background tab shows them', async () => {
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await expect(page).toHaveURL(/\/edit$/);

    await section(page, 'family').getByRole('button', { name: 'Add family member' }).click();
    const member = page.getByRole('group', { name: 'Family member 1', exact: true });
    await expect(member.getByLabel('Name')).toBeFocused();
    await member.getByLabel('Name').fill('Aye Aye Htay');
    await choose(page, member, 'Relationship', 'Mother');

    await section(page, 'work-experience')
      .getByRole('button', { name: 'Add work experience' })
      .click();
    const job = page.getByRole('group', { name: 'Work experience 1', exact: true });
    await job.getByLabel('Company').fill('Example Trading Co.');
    await job.getByLabel('Job title').fill('HR Assistant');
    await job.getByLabel('Start date').fill('2019-01-07');
    await job.getByLabel('End date').fill('2024-12-31');

    await section(page, 'qualifications')
      .getByRole('button', { name: 'Add qualification' })
      .click();
    const qualification = page.getByRole('group', { name: 'Qualification 1', exact: true });
    await choose(page, qualification, 'Type', 'Degree');
    await qualification.getByLabel('Qualification name').fill('B.A. Psychology (sample)');
    await qualification.getByLabel('Institution').fill('Sample State University');
    await qualification.getByLabel('Year completed').fill('2018');

    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Employee "Nilar Htay" updated successfully.')).toBeVisible();
    await page.getByRole('tab', { name: 'Background' }).click();
    await expect(page.getByRole('table', { name: 'Family members' })).toContainText('Aye Aye Htay');
    await expect(page.getByRole('table', { name: 'Work experience' })).toContainText(
      'Example Trading Co.',
    );
    await expect(page.getByRole('table', { name: 'Qualifications' })).toContainText(
      'B.A. Psychology (sample)',
    );
  });

  await test.step('She gives Nilar a profile photo; the profile shows it', async () => {
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await expect(page).toHaveURL(/\/edit$/);
    const photo = section(page, 'photo');
    await photo.scrollIntoViewIfNeeded();
    const choosing = page.waitForEvent('filechooser', { timeout: 15_000 });
    await photo.getByRole('button', { name: 'Choose a profile photo' }).click();
    await (
      await choosing
    ).setFiles({ name: 'nilar.png', mimeType: 'image/png', buffer: PHOTO_PNG });
    await expect(photo.getByRole('button', { name: 'Change' })).toBeVisible();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Employee "Nilar Htay" updated successfully.')).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Employee summary' })
        .getByRole('img', { name: 'Nilar Htay' }),
    ).toHaveJSProperty('tagName', 'IMG');
  });

  await test.step('She applies for one day of Nilar’s 2027 annual leave; it is accepted and waits for approval', async () => {
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await choose(page, dialog(page), 'Employee', 'Nilar Htay (EMP061)');
    await dialog(page)
      .getByRole('radio', { name: /Annual leave/ })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-03-01');
    await dialog(page).getByLabel('Last day').fill('2027-03-01');
    await expect(dialog(page).locator('.summary strong')).toHaveText('1');
    await dialog(page).getByLabel('Reason').fill('Family visit');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();
  });

  await test.step('She promotes Hein Thant Zin to Senior Backend Engineer; the history shows a Promotion', async () => {
    await openProfile(page, 'EMP046', 'Hein Thant Zin');
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await expect(page).toHaveURL(/\/edit$/);
    const organization = section(page, 'organization');
    await choose(page, organization, 'Position', 'Senior Backend Engineer');
    await expect(organization.getByRole('combobox', { name: 'Job grade' })).toContainText('G4');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Employee "Hein Thant Zin" updated successfully.')).toBeVisible();
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByRole('tabpanel')).toContainText('Promotion');
    await expect(page.getByRole('tabpanel')).toContainText(
      /Promoted: .* → Senior Backend Engineer/,
    );
  });

  await test.step('She opens Thura Aung’s employment certificate, filled in from his record', async () => {
    await openProfile(page, 'EMP001', 'Thura Aung');
    await page.getByRole('link', { name: 'Letters and certificates for Thura Aung' }).click();
    await choose(page, page, 'Letter', 'Employment certificate');
    const preview = page.getByRole('article', { name: 'Letter preview' });
    await expect(preview).toContainText('Certificate of employment');
    await expect(preview).toContainText('Thura Aung');
  });

  // The guide adds EMP044 Tun Tun Naing, but the sample data already lists him (his profile shows
  // the entry and "Lift entry"). The flow adds the other former employee, Soe Moe Kyaw (Resigned).
  await test.step('She puts former employee Soe Moe Kyaw on the do-not-rehire list', async () => {
    await openProfile(page, 'Soe Moe Kyaw', 'Soe Moe Kyaw');
    await page.getByRole('button', { name: 'Add Soe Moe Kyaw to the do-not-rehire list' }).click();
    const prompt = page.getByRole('alertdialog');
    await prompt.getByLabel('Reason').fill('Left without notice during a project (sample).');
    await prompt.getByRole('button', { name: 'Add to list' }).click();
    await expect(page.getByText('Soe Moe Kyaw was added to the do-not-rehire list.')).toBeVisible();

    await openMenu(page, 'Employees', 'Do-not-rehire list');
    await expect(rows(page).filter({ hasText: 'Soe Moe Kyaw' })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: 'Tun Tun Naing' })).toHaveCount(1);
  });
});
