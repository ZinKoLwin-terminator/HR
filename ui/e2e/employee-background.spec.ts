import { Locator, Page } from '@playwright/test';
import { ADMIN_SESSION, expect, signedOutTest, test } from './fixtures';
import { auditScreen } from './grievance-helpers';

/**
 * Employee background: family members, work experience and qualifications on the employee form
 * and the profile's Background tab. Mock `e2e` build: the data lives in the browser, so after a
 * change every step navigates inside the app (no `page.goto`). Every person, company and school
 * is fictional. The role tests are a simulation of what the UI shows; the mock enforces nothing.
 */

test.skip(({ isMobile }) => isMobile, 'Employee workflows are exercised on desktop');

const section = (page: Page, id: string) => page.locator(`#sec-${id}`);
/** A background row: a fieldset whose legend reads e.g. "Family member 1". */
const row = (page: Page, legend: string) => page.getByRole('group', { name: legend, exact: true });
const confirmDialog = (page: Page) => page.getByRole('alertdialog');

async function choose(page: Page, scope: Locator, name: string, option: string) {
  await scope.getByRole('combobox', { name, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(scope.getByRole('combobox', { name, exact: true })).toContainText(option);
}

/** The required employee fields (as in employees.spec.ts), each scoped to its own section. */
async function fillRequiredEmployeeFields(page: Page, first: string, last: string, email: string) {
  const personal = section(page, 'personal');
  await personal.getByLabel('First name').fill(first);
  await personal.getByLabel('Last name').fill(last);
  await personal.getByRole('radio', { name: 'Female' }).click();
  await personal.getByLabel('Date of birth').fill('1994-02-03');
  await choose(page, personal, 'Marital status', 'Married');
  await personal.getByLabel(/National ID/).fill('12/TEST(N)000001');

  const contact = section(page, 'contact');
  await contact.getByLabel('Work email').fill(email);
  await contact.getByLabel('Mobile phone').fill('+95 9 000 111 222');

  const address = section(page, 'address');
  await address.getByLabel('Address line 1').fill('No. 1, Sample Street');
  await address.getByLabel('City').fill('Yangon');

  const emergency = section(page, 'emergency');
  await emergency.getByLabel('Full name').fill('Sample Contact');
  await choose(page, emergency, 'Relationship', 'Sibling');
  await emergency.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 000 333 444');

  const organization = section(page, 'organization');
  await choose(page, organization, 'Company', 'APEX Technologies');
  await choose(page, organization, 'Branch', 'Yangon Head Office');
  await choose(page, organization, 'Department', 'Human Resources');
  await choose(page, organization, 'Position', 'HR Executive');

  const bank = section(page, 'bank');
  await bank.getByLabel('Bank name').fill('Sample Bank');
  await bank.getByLabel('Account holder name').fill(`${first} ${last}`.toUpperCase());
  await bank.getByLabel('Account number').fill('000011112222');
}

async function addFamilyMember(page: Page, legend: string, name: string) {
  await section(page, 'family').getByRole('button', { name: 'Add family member' }).click();
  const member = row(page, legend);
  // Focus moves to the first field of the new row.
  await expect(member.getByLabel('Name')).toBeFocused();
  await member.getByLabel('Name').fill(name);
  await choose(page, member, 'Relationship', 'Spouse');
  await member.getByLabel('Date of birth').fill('1993-06-15');
  await member.getByLabel('Occupation').fill('Teacher');
  await member.getByRole('switch', { name: 'Dependent' }).click();
  await expect(member.getByRole('switch', { name: 'Dependent' })).toBeChecked();
}

async function addWorkExperience(
  page: Page,
  legend: string,
  company: string,
  start: string,
  end: string,
) {
  await section(page, 'work-experience')
    .getByRole('button', { name: 'Add work experience' })
    .click();
  const job = row(page, legend);
  await job.getByLabel('Company').fill(company);
  await job.getByLabel('Job title').fill('Accounts Assistant');
  await job.getByLabel('Start date').fill(start);
  await job.getByLabel('End date').fill(end);
  await job.getByLabel('Reason for leaving').fill('Relocation');
}

async function addQualification(page: Page, legend: string, name: string, type: string) {
  await section(page, 'qualifications').getByRole('button', { name: 'Add qualification' }).click();
  const qualification = row(page, legend);
  await choose(page, qualification, 'Type', type);
  await qualification.getByLabel('Qualification name').fill(name);
  await qualification.getByLabel('Institution').fill('Sample State University');
  await qualification.getByLabel('Year completed').fill('2016');
}

const table = (page: Page, caption: string) => page.getByRole('table', { name: caption });
const bodyRows = (page: Page, caption: string) => table(page, caption).locator('tbody tr');

async function expectAccessible(page: Page, where: string) {
  const report = await auditScreen(page);
  expect(report.h1, `${where}: exactly one h1`).toBe(1);
  expect(report.unnamedControls, `${where}: controls without an accessible name`).toEqual([]);
  expect(report.unlabelledFields, `${where}: form fields without a label`).toEqual([]);
  expect(report.unlabelledImages, `${where}: images without alt`).toEqual([]);
  expect(report.overflow, `${where}: page scrolls sideways`).toBe(false);
}

test.describe('employee background on the employee form and profile', () => {
  test('adds family, work experience and a qualification, shows them, then edits the lists', async ({
    page,
  }) => {
    test.slow(); // a full create-then-edit flow: about 15 s alone, close to the 30 s default under load
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

    await page.goto('/employees/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Add employee' })).toBeVisible();
    await expect(section(page, 'family')).toContainText('No family members added.');
    await expect(section(page, 'family')).toContainText('Up to 20 family members.');

    await fillRequiredEmployeeFields(
      page,
      'Thiri',
      'Samplewin',
      'thiri.samplewin@apexhorizon.example',
    );
    await addFamilyMember(page, 'Family member 1', 'Sample Spouse Thiri');
    await addWorkExperience(
      page,
      'Work experience 1',
      'Example Logistics Ltd.',
      '2015-01-05',
      '2018-03-31',
    );
    await addQualification(page, 'Qualification 1', 'B.Com. (sample)', 'Degree');

    // Named controls: the Remove button names the row and its person or company.
    await expect(
      page.getByRole('button', { name: 'Remove family member 1: Sample Spouse Thiri' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Remove work experience 1: Example Logistics Ltd.' }),
    ).toBeVisible();
    await expectAccessible(page, '/employees/new with one row of each');

    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page.getByText('Employee "Thiri Samplewin" created successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/employees\/61$/);

    await page.getByRole('tab', { name: 'Background' }).click();
    await expect(page).toHaveURL(/tab=background/);
    await expect(bodyRows(page, 'Family members')).toHaveCount(1);
    const member = bodyRows(page, 'Family members').first();
    await expect(member).toContainText('Sample Spouse Thiri');
    await expect(member).toContainText('Spouse');
    await expect(member).toContainText('Teacher');
    await expect(member.getByRole('cell').last()).toHaveText('Yes');
    await expect(bodyRows(page, 'Work experience')).toHaveCount(1);
    await expect(bodyRows(page, 'Work experience').first()).toContainText('Example Logistics Ltd.');
    await expect(bodyRows(page, 'Work experience').first()).toContainText('Accounts Assistant');
    await expect(bodyRows(page, 'Qualifications')).toHaveCount(1);
    await expect(bodyRows(page, 'Qualifications').first()).toContainText('B.Com. (sample)');
    await expect(bodyRows(page, 'Qualifications').first()).toContainText('2016');
    await expectAccessible(page, '/employees/61 Background tab');

    // Edit from the tab: drop the job, add a second qualification.
    await page.getByRole('link', { name: 'Edit work experience' }).click();
    await expect(page).toHaveURL(/\/employees\/61\/edit$/);
    await expect(row(page, 'Family member 1').getByLabel('Name')).toHaveValue(
      'Sample Spouse Thiri',
    );
    await expect(row(page, 'Work experience 1').getByLabel('Company')).toHaveValue(
      'Example Logistics Ltd.',
    );
    await page
      .getByRole('button', { name: 'Remove work experience 1: Example Logistics Ltd.' })
      .click();
    await expect(row(page, 'Work experience 1')).toHaveCount(0);
    await expect(section(page, 'work-experience')).toContainText('No work experience added.');
    await addQualification(page, 'Qualification 2', 'Payroll Basics (sample)', 'Certificate');

    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Employee "Thiri Samplewin" updated successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/employees\/61$/);

    await page.getByRole('tab', { name: 'Background' }).click();
    await expect(bodyRows(page, 'Qualifications')).toHaveCount(2);
    await expect(table(page, 'Qualifications')).toContainText('B.Com. (sample)');
    await expect(table(page, 'Qualifications')).toContainText('Payroll Basics (sample)');
    await expect(table(page, 'Work experience')).toHaveCount(0);
    await expect(page.getByText('No work experience recorded.')).toBeVisible();
    await expect(bodyRows(page, 'Family members')).toHaveCount(1);
    await expect(bodyRows(page, 'Family members').first()).toContainText('Sample Spouse Thiri');

    // Editing again shows the saved lists (the save left the form consistent with the server).
    await page.getByRole('link', { name: 'Edit qualifications' }).click();
    await expect(page).toHaveURL(/\/employees\/61\/edit$/);
    await expect(section(page, 'qualifications').getByRole('group')).toHaveCount(2);
    await expect(section(page, 'work-experience').getByRole('group')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('blocks the save while a work experience ends before it starts or starts in the future', async ({
    page,
  }) => {
    await page.goto('/employees/new');
    await fillRequiredEmployeeFields(
      page,
      'Moe',
      'Sampleaung',
      'moe.sampleaung@apexhorizon.example',
    );
    await addWorkExperience(
      page,
      'Work experience 1',
      'Example Mills Co.',
      '2020-06-01',
      '2019-01-31',
    );
    const job = row(page, 'Work experience 1');
    await job.getByLabel('Job title').click();
    await expect(job.getByText('End date must be on or after the start date.')).toBeVisible();

    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page.getByText(/1 field needs your attention/)).toBeVisible();
    await expect(section(page, 'work-experience')).toContainText('1 field to fix');
    await expect(page).toHaveURL(/\/employees\/new$/);

    // A start date in the future is refused too.
    await job.getByLabel('Start date').fill('2099-01-01');
    await job.getByLabel('Job title').click();
    await expect(job.getByText('Start date cannot be in the future.')).toBeVisible();
    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page).toHaveURL(/\/employees\/new$/);

    // Corrected, the employee and the job are saved.
    await job.getByLabel('Start date').fill('2016-06-01');
    await job.getByLabel('Job title').click();
    await expect(job.getByText('End date must be on or after the start date.')).toHaveCount(0);
    await expect(job.getByText('Start date cannot be in the future.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page.getByText('Employee "Moe Sampleaung" created successfully.')).toBeVisible();
    await expect(page).toHaveURL(/\/employees\/61$/);
    await page.getByRole('tab', { name: 'Background' }).click();
    await expect(bodyRows(page, 'Work experience')).toHaveCount(1);
    await expect(bodyRows(page, 'Work experience').first()).toContainText('Example Mills Co.');
  });

  test('moves focus to the new row on add, and on remove to the next row or the Add button', async ({
    page,
  }) => {
    // Sample employee 3 has one family member and one earlier job (fictional sample data). The
    // signed-in user is employee 2, whose own background is read-only, so another employee is used.
    await page.goto('/employees/3/edit');
    await expect(row(page, 'Family member 1')).toBeVisible();

    await section(page, 'family').getByRole('button', { name: 'Add family member' }).click();
    await expect(row(page, 'Family member 2').getByLabel('Name')).toBeFocused();

    // The row that moves into the removed one's place takes the focus.
    await page.getByRole('button', { name: /^Remove family member 1: / }).click();
    await expect(row(page, 'Family member 2')).toHaveCount(0);
    await expect(row(page, 'Family member 1').getByLabel('Name')).toBeFocused();

    // With no row left, focus goes to the Add button (plan: "next row or Add button after remove").
    await page.getByRole('button', { name: /^Remove work experience 1: / }).click();
    await expect(section(page, 'work-experience')).toContainText('No work experience added.');
    await expect(
      section(page, 'work-experience').getByRole('button', { name: 'Add work experience' }),
    ).toBeFocused();
  });

  test('a background row added on edit counts as an unsaved change', async ({ page }) => {
    await page.goto('/employees/3/edit');
    await expect(row(page, 'Family member 1')).toBeVisible();
    await section(page, 'family').getByRole('button', { name: 'Add family member' }).click();
    await expect(row(page, 'Family member 2')).toBeVisible();

    await page.getByRole('link', { name: 'Back' }).click();
    await expect(confirmDialog(page)).toContainText('Discard unsaved changes?');
    await confirmDialog(page).getByRole('button', { name: 'Keep editing' }).click();
    await expect(page).toHaveURL(/\/employees\/3\/edit$/);
    await expect(row(page, 'Family member 2')).toBeVisible();

    await page.getByRole('link', { name: 'Back' }).click();
    await confirmDialog(page).getByRole('button', { name: 'Discard changes' }).click();
    await expect(page).not.toHaveURL(/\/edit$/);
  });

  test('shows your own background read-only, whatever the role, and offers no Edit link', async ({
    page,
  }) => {
    // The signed-in HR Administrator is sample employee 2 (fictional).
    await page.goto('/employees/2/edit');
    const family = section(page, 'family');
    await expect(family).toContainText(
      'You cannot change your own family, work experience or qualifications.',
    );
    await expect(row(page, 'Family member 1').getByLabel('Name')).toBeDisabled();
    await expect(family.getByRole('button', { name: 'Add family member' })).toHaveCount(0);
    await expect(family.getByRole('button', { name: /^Remove family member/ })).toHaveCount(0);

    await page.getByRole('link', { name: 'Back' }).click();
    await page.getByRole('tab', { name: 'Background' }).click();
    await expect(bodyRows(page, 'Family members')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Edit family members' })).toHaveCount(0);
  });
});

/** A simulated session with an explicit permission list, as `/api/auth/me` would give it. */
async function signInWith(page: Page, permissions: string[]) {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.addInitScript(
    (session) => sessionStorage.setItem('hrms.session', JSON.stringify(session)),
    { ...ADMIN_SESSION, roles: ['HR Officer'], permissions },
  );
}

signedOutTest.describe('employee background by role (UI simulation only)', () => {
  signedOutTest.skip(({ isMobile }) => isMobile, 'Employee workflows are exercised on desktop');

  signedOutTest(
    'without employees:EditSensitive the background is read-only on the form and has no Edit link',
    async ({ page }) => {
      await signInWith(page, [
        'dashboard:View',
        'employees:View',
        'employees:Edit',
        'employees:ViewSensitive',
      ]);
      // Employee 3, not the signed-in employee 2, so the role (not the own-record rule) is what applies.
      await page.goto('/employees/3/edit');
      const family = section(page, 'family');
      await expect(family).toContainText('Your role can view this but not change it.');
      await expect(row(page, 'Family member 1').getByLabel('Name')).toBeDisabled();
      await expect(family.getByRole('button', { name: 'Add family member' })).toHaveCount(0);
      await expect(family.getByRole('button', { name: /^Remove family member/ })).toHaveCount(0);

      await page.goto('/employees/3?tab=background');
      await expect(bodyRows(page, 'Family members')).toHaveCount(1);
      await expect(page.getByRole('link', { name: 'Edit family members' })).toHaveCount(0);
    },
  );

  signedOutTest(
    'without employees:ViewSensitive the background tab is locked and the form leaves it out',
    async ({ page }) => {
      await signInWith(page, ['dashboard:View', 'employees:View', 'employees:Edit']);
      await page.goto('/employees/2?tab=background');
      await expect(page.getByRole('tabpanel').getByText('Not available')).toBeVisible();
      await expect(table(page, 'Family members')).toHaveCount(0);

      await page.goto('/employees/2/edit');
      await expect(section(page, 'employment')).toBeVisible();
      await expect(section(page, 'family')).toHaveCount(0);
      await expect(section(page, 'qualifications')).toHaveCount(0);
    },
  );
});
