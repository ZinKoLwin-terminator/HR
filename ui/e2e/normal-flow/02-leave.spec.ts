import { Locator, Page } from '@playwright/test';
import { dialogFocused, searchEmployeesInApp } from '../fixtures';
import { PEOPLE, dialog, expect, openMenu, startAs, test } from './helpers';

/*
 * Flow 2: applying for leave and approving it (normal flow only).
 * Su Myat Noe (HR Administrator) checks the leave types, the grade-based policies and the
 * balances, adds a company holiday, then applies for Hnin Ei Phyu's 2027 annual leave: Draft →
 * Submitted (Waiting) → Approved. The holiday is not counted (4 days, not 5) and the days come off
 * the 2027 balance, the year the leave starts. A second request goes Submitted → Rejected, and the
 * leave calendar shows the approved leave.
 * Guide: Flow 2 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md), quick path step 2 (Data B).
 */

test.skip(({ isMobile }) => isMobile, 'The normal flows are recorded on desktop');
// A step that cannot act fails within 15 s instead of waiting for the 10-minute test timeout.
test.use({ actionTimeout: 15_000 });

const appRows = (page: Page) => page.locator('tr.app-row');
const balRows = (page: Page) => page.locator('tr.bal-row');
const queue = (page: Page) => page.locator('button.q');
const panel = (page: Page) => page.locator('section.panel');

/**
 * Opens a Material select by clicking its arrow end (the floating label can sit over the centre
 * and take a centred click), then picks the option. A select does not open while its list is
 * still loading, so the click is repeated until the list opens.
 */
async function choose(page: Page, scope: Locator | Page, name: string, option: string | RegExp) {
  const select = scope.getByRole('combobox', { name });
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error(`${name} is not visible`);
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) {
      await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
    }
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** The Annual leave figures (entitled, taken, pending) in an employee's balance details. */
async function annualTaken(page: Page): Promise<string> {
  await balRows(page).first().click();
  const figures = dialog(page).locator('.card', { hasText: 'Annual leave' }).locator('dd');
  const taken = (await figures.nth(1).innerText()).trim();
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  return taken;
}

/** Searches the balances list and checks the employee's annual entitlement. */
async function expectAnnualEntitlement(page: Page, code: string, days: number) {
  await page.getByRole('searchbox', { name: /Search by employee name/ }).fill(code);
  await expect(balRows(page)).toHaveCount(1);
  await expect(balRows(page).first()).toContainText(code);
  await expect(balRows(page).first()).toContainText(
    new RegExp(`Annual: [\\d.]+ of ${days} days left`),
  );
}

test('Flow 2: leave application and approval', async ({ page }) => {
  // The story is set in December 2026: entitlements change with the year (carried days, accrual).
  // Only the date is fixed; timers run for real, so the Undo window closes as in the app.
  await page.clock.setFixedTime(new Date('2026-12-15T09:00:00'));
  await startAs(page, PEOPLE.suMyatNoe);
  let taken2026 = '';

  await test.step('Su Myat Noe looks at the 7 leave types and the leave policies by grade', async () => {
    await openMenu(page, 'Leave Management', 'Leave Types');
    const types = page.locator('tr.type-row');
    await expect(types).toHaveCount(7);
    for (const name of [
      'Annual',
      'Casual',
      'Medical',
      'Maternity',
      'Paternity',
      'Unpaid',
      'Compassionate',
    ]) {
      await expect(types.filter({ hasText: name })).toHaveCount(1);
    }
    await openMenu(page, 'Leave Management', 'Leave Policies');
    const policies = page.locator('tr.policy-row');
    await expect(policies.first()).toBeVisible();
    await expect(policies.filter({ hasText: 'standard (after 3 months)' })).toHaveCount(1);
  });

  await test.step('She checks annual leave balances: EMP056 15 days, EMP005 23 (G6: 18, and 5 carried from last year), EMP058 6 (intern)', async () => {
    await openMenu(page, 'Leave Management', 'Leave Balances');
    await expect(balRows(page).first()).toBeVisible();
    await expectAnnualEntitlement(page, 'EMP056', 15);
    await expectAnnualEntitlement(page, 'EMP005', 23);
    await expectAnnualEntitlement(page, 'EMP058', 6);
    // Hnin Ei Phyu's 2026 annual leave taken so far, to compare after the approval.
    await page.getByRole('searchbox', { name: /Search by employee name/ }).fill('EMP006');
    await expect(balRows(page)).toHaveCount(1);
    taken2026 = await annualTaken(page);
  });

  await test.step('She adds Test Holiday on 2027-03-03 to the holiday calendar', async () => {
    await openMenu(page, 'Attendance', 'Holiday Calendar');
    await page.getByRole('button', { name: 'Add holiday' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Holiday name').fill('Test Holiday');
    await dialog(page)
      .getByRole('radio', { name: /Company holiday/ })
      .check();
    await dialog(page).locator('#holiday-start').fill('2027-03-03');
    await dialog(page).getByRole('button', { name: 'Create holiday' }).click();
    await expect(page.getByText('Holiday "Test Holiday" created successfully.')).toBeVisible();
  });

  await test.step('She starts a leave application for Hnin Ei Phyu: Maternity is offered, Paternity is not', async () => {
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await choose(page, dialog(page), 'Employee', 'Hnin Ei Phyu (EMP006)');
    await expect(dialog(page).getByRole('radio', { name: /Maternity leave/ })).toBeEnabled();
    await expect(dialog(page).getByRole('radio', { name: /Paternity leave/ })).toBeDisabled();
  });

  await test.step('She chooses Annual leave 2027-03-01 to 2027-03-05: 4 days (the holiday is skipped), saves and submits', async () => {
    await dialog(page)
      .getByRole('radio', { name: /Annual leave/ })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-03-01');
    await dialog(page).getByLabel('Last day').fill('2027-03-05');
    await expect(dialog(page).locator('.summary strong')).toHaveText('4');
    await dialog(page).getByLabel('Reason').fill('Family trip');
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    const saved = page.getByText(/LV-\d{4}-\d{4} saved as a draft\./);
    await expect(saved).toBeVisible();
    const applicationNo = /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0];

    // The list opens on today's leave for approvers: All dates shows the 2027 request.
    await page.getByRole('combobox', { name: 'Leave dates' }).click();
    await page.getByRole('option', { name: 'All dates', exact: true }).click();
    await page.getByRole('searchbox', { name: /Search by name/ }).fill(applicationNo);
    await expect(appRows(page)).toHaveCount(1);
    await expect(appRows(page).first()).toContainText('Draft');

    await appRows(page).first().click();
    await dialog(page).getByRole('button', { name: 'Submit', exact: true }).click();
    await dialog(page)
      .filter({ hasText: 'Submit for approval?' })
      .getByRole('button', { name: 'Submit', exact: true })
      .click();
    await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();
    await expect(appRows(page).first()).toContainText('Waiting');
  });

  await test.step('On Leave Approvals she approves it with the remark OK: status Approved', async () => {
    await openMenu(page, 'Leave Management', 'Leave Approvals');
    await queue(page).filter({ hasText: 'Hnin Ei Phyu' }).click();
    await expect(panel(page).locator('.p-head__name')).toHaveText('Hnin Ei Phyu');
    await panel(page).getByPlaceholder('Shown to the employee').fill('OK');
    await panel(page).getByRole('button', { name: 'Approve' }).click();
    const approved = page.getByText('Annual leave for Hnin Ei Phyu approved.');
    await expect(approved).toBeVisible();
    // The decision is sent when the Undo toast closes.
    await expect(approved).toBeHidden({ timeout: 15_000 });

    await page.getByRole('button', { name: /^Decision history/ }).click();
    const decided = page.locator('tr.h-row').filter({ hasText: 'Hnin Ei Phyu' }).first();
    await expect(decided).toContainText('Approved');
    await expect(decided).toContainText('OK');
  });

  await test.step('Leave Balances: 2026 annual is unchanged; 2027 annual shows 4 days taken', async () => {
    await openMenu(page, 'Leave Management', 'Leave Balances');
    await page.getByRole('searchbox', { name: /Search by employee name/ }).fill('EMP006');
    await expect(balRows(page)).toHaveCount(1);
    expect(await annualTaken(page)).toBe(taken2026);
    // The balance year is a Material select in the list toolbar.
    await choose(page, page, 'Year', '2027');
    await expect.poll(() => annualTaken(page), { timeout: 10_000 }).toBe('4');
  });

  await test.step('Hnin Ei Phyu’s profile: the leave is in her Leave history and the 2027 balance is lower', async () => {
    await searchEmployeesInApp(page, 'EMP006');
    await page.locator('tr.emp-row').first().getByRole('link', { name: 'Hnin Ei Phyu' }).click();
    await page.getByRole('tab', { name: 'Leave' }).click();
    const history = page.getByRole('table', { name: 'Leave applications' });
    await expect(history.locator('tbody tr').filter({ hasText: '1 Mar' }).first()).toContainText(
      'Approved',
    );
    await choose(page, page, 'Balance year', '2027');
    await expect(page.getByRole('heading', { name: 'Leave balances · 2027' })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Annual leave: 4 taken/ })).toBeVisible();
  });

  await test.step('She submits a second request and rejects it with a reason: status Rejected', async () => {
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await choose(page, dialog(page), 'Employee', 'Hnin Ei Phyu (EMP006)');
    await dialog(page)
      .getByRole('radio', { name: /Casual leave/ })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-04-05');
    await dialog(page).getByLabel('Last day').fill('2027-04-06');
    await dialog(page).getByLabel('Reason').fill('Personal errand');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();

    await openMenu(page, 'Leave Management', 'Leave Approvals');
    await queue(page).filter({ hasText: 'Hnin Ei Phyu' }).click();
    await expect(panel(page).locator('.p-head__name')).toHaveText('Hnin Ei Phyu');
    await panel(page).getByPlaceholder('Shown to the employee').fill('The team is short that week');
    await panel(page).getByRole('button', { name: 'Reject' }).click();
    const rejected = page.getByText('Casual leave for Hnin Ei Phyu rejected.');
    await expect(rejected).toBeVisible();
    await expect(rejected).toBeHidden({ timeout: 15_000 });

    await page.getByRole('button', { name: /^Decision history/ }).click();
    await expect(
      page.locator('tr.h-row').filter({ hasText: 'The team is short that week' }),
    ).toContainText('Rejected');
  });

  await test.step('Leave Calendar, March 2027: the approved leave is shown; Approved hides waiting leave', async () => {
    await openMenu(page, 'Leave Management', 'Leave Calendar');
    const label = page.locator('.month-label');
    for (let i = 0; i < 24 && (await label.innerText()).trim() !== 'March 2027'; i++) {
      const before = (await label.innerText()).trim();
      await page.getByRole('button', { name: 'Next month' }).click();
      await expect(label).not.toHaveText(before);
    }
    await expect(label).toHaveText('March 2027');
    const grid = page.getByRole('grid', { name: 'Leave calendar' });
    await expect(grid.locator('.bar', { hasText: 'Hnin Ei Phyu' }).first()).toBeVisible();
    await page
      .getByRole('group', { name: 'Status' })
      .getByRole('button', { name: 'Approved' })
      .click();
    await expect(grid.locator('.bar.bar--waiting')).toHaveCount(0);
    await expect(grid.locator('.bar', { hasText: 'Hnin Ei Phyu' }).first()).toBeVisible();
  });
});
