import { Page } from '@playwright/test';
import { dialogFocused, expect, openModulePage, test } from './fixtures';

/**
 * The sandwich rule on the sample data (docs/modules/sandwich-leave.md, LV-37 to LV-44). Friday 20 November 2026 is "today". The
 * leave is in 2027, where the sample data has none: Friday 5 and Monday 8 March are around a plain weekend; 31 December to
 * 4 January are holidays and a weekend in a row.
 */
const dialog = (page: Page) => page.getByRole('dialog');
const appRows = (page: Page) => page.locator('tr.app-row');
const notice = (page: Page) => page.locator('app-unpaid-days-notice');
const panel = (page: Page) => page.locator('app-unpaid-days-panel');
const save = (page: Page) => page.getByRole('button', { name: 'Save rule' });

/** Turns the rule of every company on (the sample rule is off). */
async function switchOn(page: Page, switches: ('Holidays' | 'Weekends')[]) {
  await openModulePage(page, 'Leave', 'Sandwich Leave');
  await page.getByRole('button', { name: 'Open the rule for All companies' }).click();
  for (const name of switches) {
    await page.getByRole('switch', { name: new RegExp(`^${name}`) }).click();
  }
  await save(page).click();
  await expect(page.getByText('Sandwich leave rule saved.')).toBeVisible();
}

async function openRequestForm(page: Page, employee: string, type: string) {
  await openModulePage(page, 'Leave', 'Leave Applications');
  await page.getByRole('button', { name: 'Apply for leave' }).click();
  await dialogFocused(page);
  const select = dialog(page).getByRole('combobox', { name: 'Employee' });
  const box = (await select.boundingBox())!;
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
  await page.getByRole('option', { name: employee }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await dialog(page)
    .getByRole('radio', { name: new RegExp(type) })
    .click();
}

async function dates(page: Page, first: string, last: string, days: string) {
  await dialog(page).getByLabel('First day').fill(first);
  await dialog(page).getByLabel('Last day').fill(last);
  await expect(dialog(page).locator('.summary strong')).toHaveText(days);
}

async function submit(page: Page, reason: string) {
  await dialog(page).getByLabel('Reason').fill(reason);
  await dialog(page).getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
}

/** Opens the waiting request with this reason in Leave Approvals. */
async function review(page: Page, employee: string, dateText: string) {
  await openModulePage(page, 'Leave', 'Leave Approvals');
  await page.locator('button.q', { hasText: employee }).filter({ hasText: dateText }).click();
  await expect(page.locator('section.panel .leave__range')).toContainText(dateText);
}

/** Approves the open request and waits until the decision is sent (when the Undo toast closes). */
async function approve(page: Page, employee: string) {
  await page.locator('section.panel').getByRole('button', { name: 'Approve' }).click();
  const toast = page.getByText(`Annual leave for ${employee} approved.`);
  await expect(toast).toBeVisible();
  await expect(toast).toBeHidden({ timeout: 15_000 });
}

/** Opens the details of the one application with this reason, on this date. */
async function details(page: Page, reason: string, dateText: string) {
  await openModulePage(page, 'Leave', 'Leave Applications');
  await page.getByRole('combobox', { name: 'Leave dates' }).click();
  await page.getByRole('option', { name: 'All dates', exact: true }).click();
  await page.getByRole('searchbox', { name: /Search by name/ }).fill(reason);
  await expect(appRows(page)).toHaveCount(1);
  // The list may still show the result of the search before
  await expect(appRows(page).first()).toContainText(dateText);
  await appRows(page).first().click();
  await expect(dialog(page)).toBeVisible();
}

async function closeDetails(page: Page) {
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog(page)).toHaveCount(0);
}

test.describe('sandwich leave', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test.beforeEach(async ({ page }) => {
    // Only the date is fixed; timers run for real, so the Undo toast closes as in the app.
    await page.clock.setFixedTime(new Date('2026-11-20T09:00:00'));
    await page.goto('/leave/sandwich');
    await expect(page.getByRole('heading', { name: 'Sandwich leave', level: 1 })).toBeVisible();
  });

  test('the rule is off at first, is checked, and a company can have its own', async ({ page }) => {
    const rules = page.locator('app-policy-rules li.card');
    await expect(rules).toHaveCount(1);
    await expect(rules.first()).toContainText('Off');
    await expect(save(page)).toBeDisabled();

    // Long leave from 2 days would switch the rule off
    await page.getByRole('button', { name: 'Open the rule for All companies' }).click();
    await expect(page.getByText('Off: leave around holidays and weekends')).toBeVisible();
    await page.getByRole('switch', { name: /^Weekends/ }).click();
    await page.getByLabel('Long leave stays paid from').fill('2');
    await save(page).click();
    await expect(page.getByText('Please fix the highlighted fields.')).toBeVisible();
    await page.getByLabel('Long leave stays paid from').fill('5');
    await save(page).click();
    await expect(page.getByText('Sandwich leave rule saved.')).toBeVisible();
    await expect(rules.first()).toContainText('Weekends');

    // A company's own rule, and back to the one for every company
    await page.getByRole('button', { name: 'New rule' }).click();
    await page.getByRole('combobox', { name: 'Select company' }).click();
    await page.getByRole('option', { name: 'APEX Logistics' }).click();
    await page.getByLabel('From date').fill('2026-12-01');
    await save(page).click();
    await expect(rules).toHaveCount(2);
    await page.getByRole('button', { name: 'Remove own rule' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Remove', exact: true })
      .click();
    await expect(page.getByText('Rule removed.')).toBeVisible();
    await expect(rules).toHaveCount(1);
  });

  test('the request form warns only about leave the rule covers', async ({ page }) => {
    // Off: nothing
    await openRequestForm(page, 'Hnin Ei Phyu (EMP006)', 'Annual leave');
    await dates(page, '2027-03-05', '2027-03-08', '2');
    await expect(notice(page)).toHaveText('');
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    const discard = page.getByRole('alertdialog').getByRole('button', { name: /^Discard/ });
    await expect(discard.or(page.getByRole('button', { name: 'Apply for leave' }))).toBeVisible();
    if (await discard.isVisible()) await discard.click();
    await expect(dialog(page)).toHaveCount(0);

    await switchOn(page, ['Weekends']);
    await openRequestForm(page, 'Hnin Ei Phyu (EMP006)', 'Annual leave');
    await dates(page, '2027-03-05', '2027-03-08', '2');
    await expect(notice(page)).toContainText('2 days may become unpaid if this is approved');
    await expect(notice(page).getByRole('listitem')).toHaveText([/Fri 5 Mar/, /Mon 8 Mar/]);

    // 4 working days lose the same two; 5 are long leave; one side is not enough
    await dates(page, '2027-03-04', '2027-03-09', '4');
    await expect(notice(page).getByRole('listitem')).toHaveText([/Fri 5 Mar/, /Mon 8 Mar/]);
    await dates(page, '2027-03-03', '2027-03-09', '5');
    await expect(notice(page)).toHaveText('');
    await dates(page, '2027-03-04', '2027-03-05', '2');
    await expect(notice(page)).toHaveText('');

    // Holidays have their own switch, which is off
    await dates(page, '2026-12-30', '2027-01-05', '2');
    await expect(notice(page)).toHaveText('');

    // Medical leave does not follow the rule
    await dates(page, '2027-03-05', '2027-03-08', '2');
    await expect(notice(page)).toContainText('2 days may become unpaid');
    await dialog(page)
      .getByRole('radio', { name: /Medical leave/ })
      .click();
    await expect(notice(page)).toHaveText('');
  });

  test('holidays and the weekend between them are one block', async ({ page }) => {
    await switchOn(page, ['Holidays']);
    await openRequestForm(page, 'Hnin Ei Phyu (EMP006)', 'Annual leave');
    await dates(page, '2026-12-30', '2027-01-05', '2');
    await expect(notice(page).getByRole('listitem')).toHaveText([/Wed 30 Dec/, /Tue 5 Jan/]);
    await dates(page, '2027-03-05', '2027-03-08', '2');
    await expect(notice(page)).toHaveText('');
  });

  test('two requests around a weekend: unpaid on approval, kept paid, paid again on cancel', async ({
    page,
  }) => {
    test.setTimeout(120_000); // the Undo windows run in real time
    const name = 'Hnin Ei Phyu';
    await switchOn(page, ['Holidays', 'Weekends']);
    await openRequestForm(page, `${name} (EMP006)`, 'Annual leave');
    await dates(page, '2027-03-05', '2027-03-05', '1');
    await submit(page, 'Sandwich Friday');
    await openRequestForm(page, `${name} (EMP006)`, 'Annual leave');
    await dates(page, '2027-03-08', '2027-03-08', '1');
    await expect(notice(page).getByRole('listitem')).toHaveText([/Fri 5 Mar.*LV-/, /Mon 8 Mar/]);
    await submit(page, 'Sandwich Monday');

    // Alone, Friday stays paid; with Monday both become unpaid, and the approver sees it first
    await review(page, name, '5 Mar');
    await expect(notice(page)).toHaveText('');
    await approve(page, name);
    await review(page, name, '8 Mar');
    await expect(notice(page)).toContainText('2 days will become unpaid when you approve');
    await approve(page, name);

    await details(page, 'Sandwich Friday', '5 Mar');
    await expect(panel(page)).toContainText('unpaid, deducted by payroll');
    await closeDetails(page);

    // Unpaid days do not use the balance
    const taken = async () => {
      await openModulePage(page, 'Leave', 'Leave Balances');
      const year = page.getByRole('combobox', { name: 'Year' });
      await year.waitFor();
      const box = (await year.boundingBox())!;
      await year.click({ position: { x: box.width - 22, y: box.height / 2 } });
      await page.getByRole('option', { name: '2027', exact: true }).click();
      await page.getByRole('searchbox', { name: /Search by employee name/ }).fill('hnin ei');
      await expect(page.locator('tr.bal-row')).toHaveCount(1);
      await page.locator('tr.bal-row').click();
      const figure = dialog(page).locator('.card', { hasText: 'Annual leave' }).locator('dd');
      const text = (await figure.nth(1).innerText()).trim();
      await closeDetails(page);
      return text;
    };
    expect(await taken()).toBe('0');

    // Keep Monday paid: a reason is needed, and the day uses the balance again
    await details(page, 'Sandwich Monday', '8 Mar');
    await panel(page)
      .getByRole('button', { name: /^Keep .*8 Mar.* paid$/ })
      .click();
    const ask = page.getByRole('dialog', { name: 'Keep this day paid?' });
    await dialogFocused(page);
    await ask.getByRole('button', { name: 'Keep paid' }).click();
    await expect(ask.getByText('Reason is required.')).toBeVisible();
    await ask.getByLabel('Reason').fill('Family emergency');
    await ask.getByRole('button', { name: 'Keep paid' }).click();
    await expect(page.getByText('The day stays paid.')).toBeVisible();
    await expect(panel(page)).toContainText('kept paid by Su Myat Noe: Family emergency');
    await closeDetails(page);
    expect(await taken()).toBe('1');

    // Cancel Monday: Friday has leave on one side only, so it is paid again
    await details(page, 'Sandwich Monday', '8 Mar');
    await dialog(page).getByRole('button', { name: 'Cancel leave' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel leave' }).click();
    await expect(appRows(page).first()).toContainText('Cancelled');
    await details(page, 'Sandwich Friday', '5 Mar');
    await expect(panel(page)).toContainText('None.');
  });
});

test.describe('sandwich leave on mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'Mobile only');

  test('the rule page fits the screen', async ({ page }) => {
    await page.goto('/leave/sandwich');
    await page.getByRole('button', { name: 'Open the rule for All companies' }).click();
    await expect(page.getByRole('switch', { name: /^Holidays/ })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
  });
});
