import { Locator, Page } from '@playwright/test';
import { dialogFocused, expect, openModulePage, test } from './fixtures';
import { closeFilters, openFilters } from './filters';

/** Rows of the leave applications list (its own table, not the shared data table). */
const appRows = (page: Page) => page.locator('tr.app-row');
/** Rows of the leave balances list. */
const balRows = (page: Page) => page.locator('tr.bal-row');
const dialog = (page: Page) => page.getByRole('dialog');
const alertDialog = (page: Page) => page.getByRole('alertdialog');

/** The applications list opens on today's leave for approvers: choose All dates to see them all. */
async function showAllDates(page: Page) {
  await page.getByRole('combobox', { name: 'Leave dates' }).click();
  await page.getByRole('option', { name: 'All dates', exact: true }).click();
}

/** The applications list's pager line, e.g. "Showing 1 – 10 of 32 applications". */
const appTotal = (page: Page) => page.locator('app-list-pager .pager__range');

/** Chooses a Status in the applications list's Filter drawer ("All" clears it). */
async function filterStatus(page: Page, status: string) {
  await openFilters(page);
  const drawer = page.getByRole('dialog', { name: 'Filters' });
  await drawer.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: new RegExp(`^${status}\\b`) }).click();
  await closeFilters(page);
}

/**
 * Opens a Material select by clicking its arrow end. The field's label (which Material makes
 * clickable) can sit over the centre, so Playwright's hit-test refuses a centred click.
 */
async function openSelect(select: Locator) {
  await select.waitFor(); // it may still be rendering
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}
async function choose(page: Page, name: string, option: string | RegExp, exact = true) {
  const inFilters = await openFilters(page);
  await openSelect(page.getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0); // let the panel close before the next action
  if (inFilters) await closeFilters(page);
}

/** Chooses the balance year, a date filter that stays in the toolbar (not in the Filter drawer). */
async function chooseYear(page: Page, year: number | string) {
  await openSelect(page.getByRole('combobox', { name: 'Year' }));
  await page.getByRole('option', { name: String(year), exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Same, for a dropdown inside the open dialog (page filters can share the label). */
async function chooseInDialog(page: Page, name: string, option: string | RegExp, exact = true) {
  await expect(dialog(page)).toBeVisible();
  await openSelect(dialog(page).getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

test.describe('leave types', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  const typeRows = (page: Page) => page.locator('tr.type-row');
  /** Opens a leave type's details from the list, then runs one of its actions. */
  async function typeAction(page: Page, name: string, action: 'Edit leave type' | 'Delete') {
    await typeRows(page).filter({ hasText: name }).click();
    await dialog(page).getByRole('button', { name: action, exact: true }).click();
  }

  test('validates, creates, edits and deletes; protects types in use', async ({ page }) => {
    await page.goto('/leave/types');
    await expect(typeRows(page)).toHaveCount(7);
    await expect(typeRows(page).filter({ hasText: 'Annual leave' })).toContainText(
      'Carry forward 5 days',
    );
    await expect(typeRows(page).filter({ hasText: 'Maternity leave' })).toContainText('Women only');

    // Details: rules in words, and no Delete for a type that has applications
    await typeRows(page).filter({ hasText: 'Casual leave' }).click();
    await expect(dialog(page)).toContainText('No document needed');
    await expect(dialog(page)).toContainText('All employees can take it');
    await expect(dialog(page).getByRole('button', { name: /^View \d+ application/ })).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
    await dialog(page).locator('mat-dialog-actions').getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: 'Add leave type' }).click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
    await expect(dialog(page).getByText('Code is required.')).toBeVisible();
    await dialog(page).getByLabel('Code').fill('SAB');
    await dialog(page).getByLabel('Leave type name').fill('Sabbatical');
    await dialog(page).getByLabel('Days per year').fill('20');

    // One request cannot be longer than the year
    await dialog(page).getByLabel('Longest single request').fill('30');
    await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
    await expect(dialog(page).getByText('Can’t be more than the days per year.')).toBeVisible();
    await dialog(page).getByLabel('Longest single request').fill('10');

    // The carry-forward amount appears only with carry forward on, and is capped by the year
    await expect(dialog(page).getByLabel('Carry forward up to')).toHaveCount(0);
    await dialog(page).getByRole('switch', { name: 'Carry forward unused days' }).click();
    await dialog(page).getByLabel('Carry forward up to').fill('40');
    await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
    await expect(dialog(page).getByText('Can’t be more than the days per year.')).toBeVisible();
    await dialog(page).getByLabel('Carry forward up to').fill('5');

    // Eligibility and the live preview
    await dialog(page).getByRole('radio', { name: 'Women only' }).click();
    await expect(dialog(page).locator('.preview')).toContainText('Carry forward 5 days');
    await expect(dialog(page).locator('.preview')).toContainText('Women only');

    await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
    await expect(page.getByText('Leave type "Sabbatical" created successfully.')).toBeVisible();
    await expect(typeRows(page)).toHaveCount(8);
    await expect(typeRows(page).filter({ hasText: 'Sabbatical' })).toContainText(
      'Carry forward 5 days',
    );

    await typeAction(page, 'Sabbatical', 'Edit leave type');
    await expect(dialog(page).getByLabel('Code')).toBeDisabled();
    await expect(dialog(page).getByLabel('Leave type name')).toBeFocused();
    await dialog(page).getByLabel('Days per year').fill('25');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Leave type "Sabbatical" updated successfully.')).toBeVisible();

    // A duplicate code is refused by the data rules
    await page.getByRole('button', { name: 'Add leave type' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Code').fill('AL');
    await dialog(page).getByLabel('Leave type name').fill('Copy');
    await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
    await expect(
      dialog(page)
        .getByText(/already exists/)
        .first(),
    ).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    await typeAction(page, 'Sabbatical', 'Delete');
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Leave type "Sabbatical" deleted.')).toBeVisible();
    await expect(typeRows(page)).toHaveCount(7);
  });
});

test.describe('leave policies', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('lists policies and refuses a clashing active policy', async ({ page }) => {
    await page.goto('/leave/policies');
    const policyRows = page.locator('tr.policy-row');
    await expect(policyRows).toHaveCount(9);
    await expect(policyRows.filter({ hasText: 'standard (after 3 months)' })).toContainText(
      '3 months',
    );
    await expect(policyRows.filter({ hasText: 'monthly accrual' })).toContainText(
      '0.5 days a month',
    );

    await page.getByRole('button', { name: 'Add leave policy' }).click();
    await dialogFocused(page);
    await dialog(page)
      .getByRole('radio', { name: /Annual leave/i })
      .click();
    await dialog(page).getByLabel('Days per year').fill('30');
    await chooseInDialog(page, 'Job grade', 'G9 · Executive');
    // The same group as "Annual leave — executives": refused before saving
    await expect(
      dialog(page).getByText(/already exists: Annual leave — executives/i),
    ).toBeVisible();

    // Targeting another employment type makes it a different group, named after it
    await chooseInDialog(page, 'Employment type', 'Part-time');
    await expect(dialog(page).getByText(/part-time executives/i)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Create policy' }).click();
    await expect(page.getByText(/Leave policy ".*" created successfully\./)).toBeVisible();
    await expect(policyRows).toHaveCount(10);

    await policyRows.filter({ hasText: 'part-time executives' }).click();
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/deleted\./)).toBeVisible();
    await expect(policyRows).toHaveCount(9);
  });
});

test.describe('leave applications', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('applies with a live day count and eligible types, then submits and withdraws', async ({
    page,
  }) => {
    await page.goto('/leave/applications');
    await showAllDates(page);
    await expect(appRows(page)).toHaveCount(10);
    await expect(appTotal(page)).toContainText('of 32 applications');

    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', 'Hnin Ei Phyu (EMP006)');
    // Leave types follow the employee: women can take maternity but not paternity leave
    await expect(dialog(page).getByRole('radio', { name: /Maternity leave/ })).toBeEnabled();
    await expect(dialog(page).getByRole('radio', { name: /Paternity leave/ })).toBeDisabled();
    await expect(dialog(page).getByRole('radio', { name: /Paternity leave/ })).toContainText(
      'Not available',
    );
    await dialog(page)
      .getByRole('radio', { name: /Medical leave/ })
      .click();

    // The days are counted as the dates change; weekends are excluded
    const count = dialog(page).locator('.summary strong');
    await dialog(page).getByLabel('First day').fill('2027-03-01');
    await dialog(page).getByLabel('Last day').fill('2027-03-05');
    await expect(count).toHaveText('5');
    await dialog(page).getByLabel('Last day').fill('2027-03-09');
    await expect(count).toHaveText('7');
    await expect(dialog(page).locator('app-leave-day-cells li.cell--off')).toHaveCount(2);

    // Half days (morning or afternoon) are for a single date
    const afternoon = dialog(page).getByRole('radio', { name: 'Afternoon' });
    await expect(afternoon).toBeDisabled();
    await expect(dialog(page).getByRole('radio', { name: 'Morning' })).toBeDisabled();
    await dialog(page).getByLabel('Last day').fill('2027-03-01');
    await afternoon.click();
    await expect(count).toHaveText('0.5');
    await expect(dialog(page).locator('app-leave-day-cells li').first()).toContainText('afternoon');
    await dialog(page).getByLabel('Last day').fill('2027-03-02');
    await expect(count).toHaveText('2');
    await expect(dialog(page).getByRole('radio', { name: 'Full day' })).toBeChecked();

    // Dates the server would refuse
    await dialog(page).getByLabel('Last day').fill('2027-02-20');
    await expect(
      dialog(page).getByText("The last day can't be before the first day."),
    ).toBeVisible();
    await dialog(page).getByLabel('First day').fill('2027-03-06');
    await dialog(page).getByLabel('Last day').fill('2027-03-07');
    await expect(dialog(page).getByText(/Every chosen day is a weekend or holiday/)).toBeVisible();

    // Medical leave needs a document to be submitted, but a draft can be saved without one
    await dialog(page).getByLabel('First day').fill('2027-03-01');
    await dialog(page).getByLabel('Last day').fill('2027-03-02');
    await dialog(page).getByLabel('Reason').fill('Doctor visit');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(dialog(page).getByText(/needs a supporting document/)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} saved as a draft\./)).toBeVisible();

    // The new draft is in the list
    await page.getByRole('searchbox', { name: /Search by name/ }).fill('doctor visit');
    await expect(appRows(page)).toHaveCount(1);
    await expect(appRows(page).first()).toContainText('Draft');
    await expect(appRows(page).first()).toContainText('Mon 1 – Tue 2 Mar');

    // Details: progress, the days and the draft's actions; Edit adds the document and submits
    await appRows(page).first().click();
    await expect(dialog(page)).toContainText('Not sent yet');
    await expect(dialog(page)).toContainText('No document attached');
    await dialog(page).getByRole('button', { name: 'Edit' }).click();
    await expect(dialog(page)).toContainText('Edit draft');
    await dialog(page)
      .locator('input[type=file]')
      .setInputFiles({
        name: 'certificate.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('x'),
      });
    await expect(dialog(page)).toContainText('certificate.pdf');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();
    await expect(appRows(page).first()).toContainText('Waiting');

    // A waiting request can only be withdrawn
    await appRows(page).first().click();
    await expect(dialog(page)).toContainText('Waiting for approval');
    await expect(dialog(page)).toContainText('certificate.pdf');
    await expect(dialog(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: 'Delete draft' })).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(dialog(page)).toHaveCount(0);

    // Overlapping dates for the same employee are refused
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', 'Hnin Ei Phyu (EMP006)');
    await dialog(page)
      .getByRole('radio', { name: /Casual leave/ })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-03-02');
    await dialog(page).getByLabel('Last day').fill('2027-03-02');
    await dialog(page).getByLabel('Reason').fill('Overlap attempt');
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    await expect(
      dialog(page)
        .getByText(/overlap LV-/)
        .first(),
    ).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);

    // Withdraw with a reason
    await appRows(page).first().click();
    await dialog(page).getByRole('button', { name: 'Withdraw request' }).click();
    await dialogFocused(page);
    await alertDialog(page).getByLabel('Reason (optional)').fill('Plans changed');
    await alertDialog(page).getByRole('button', { name: 'Withdraw request' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} withdrawn\./)).toBeVisible();
    await expect(appRows(page).first()).toContainText('Cancelled');
  });

  test('filters by status and deletes a draft after confirmation', async ({ page }) => {
    await page.goto('/leave/applications');
    await showAllDates(page);
    await expect(appTotal(page)).toContainText('of 32 applications');

    await filterStatus(page, 'Waiting');
    await expect(appRows(page)).toHaveCount(9);
    await expect(appRows(page).filter({ hasNotText: 'Waiting' })).toHaveCount(0);

    await filterStatus(page, 'Draft');
    await expect(appRows(page)).toHaveCount(2);
    await appRows(page).first().click();
    await dialog(page).getByRole('button', { name: 'Delete draft' }).click();
    await expect(alertDialog(page)).toContainText('permanently removed');
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/deleted\./)).toBeVisible();
    await expect(appRows(page)).toHaveCount(1);
  });

  test('saves a draft with only the employee and leave type, then completes it', async ({
    page,
  }) => {
    await page.goto('/leave/applications');
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', 'Hnin Ei Phyu (EMP006)');
    await dialog(page)
      .getByRole('radio', { name: /Annual leave/ })
      .click();

    // Submitting needs the dates and a reason; a draft does not
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(dialog(page).getByText('Choose the dates before submitting.')).toBeVisible();
    await expect(dialog(page).getByText('Give a reason before submitting.')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} saved as a draft\./)).toBeVisible();

    const row = appRows(page).filter({ hasText: 'Hnin Ei Phyu' }).first();
    await expect(row).toContainText('Dates not chosen yet');
    await row.click();
    await expect(dialog(page)).toContainText('Not written yet');
    await dialog(page).getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByLabel('First day').fill('2027-03-03');
    await dialog(page).getByLabel('Last day').fill('2027-03-03');
    await dialog(page).getByRole('radio', { name: 'Morning' }).click();
    await dialog(page).getByLabel('Reason').fill('Morning appointment');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();

    await page.getByRole('searchbox', { name: /Search by name/ }).fill('morning appointment');
    await expect(appRows(page)).toHaveCount(1);
    await expect(appRows(page).first()).toContainText('0.5 days · morning');
    await expect(appRows(page).first()).toContainText('Waiting');
  });
});

test.describe('leave approvals', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  const cards = (page: Page) => page.locator('button.q');
  const panel = (page: Page) => page.locator('section.panel');
  const remarks = (page: Page) => panel(page).getByPlaceholder('Shown to the employee');
  const historyRows = (page: Page) => page.locator('tr.h-row');

  test('reviews the queue with team cover, undoes, decides and records history', async ({
    page,
  }) => {
    // A controlled clock lets the test pass the Undo window of a decision.
    await page.clock.install();
    await page.goto('/leave/approvals');
    await expect(cards(page)).toHaveCount(9);
    await expect(panel(page).locator('.p-foot__count')).toHaveText('1 of 9 waiting');

    // Team cover: two Engineering teammates are off on the same days
    const pyae = cards(page).filter({ hasText: 'Pyae Phyo Kyaw' });
    await expect(pyae).toContainText('2 teammates off then');
    await pyae.click();
    await expect(panel(page)).toContainText('Engineering cover');
    await expect(panel(page)).toContainText('2 of 13 teammates also off');
    await expect(panel(page)).toContainText('Phyu Sin Thant');
    await expect(panel(page)).toContainText(/\d+ → \d+ days/);

    // Rejecting needs remarks
    await panel(page).getByRole('button', { name: 'Reject' }).click();
    await expect(panel(page).getByRole('alert')).toContainText('Give a reason');
    await expect(cards(page)).toHaveCount(9);
    await remarks(page).fill('Not enough team cover');
    await panel(page).getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText('Annual leave for Pyae Phyo Kyaw rejected.')).toBeVisible();
    // The next request comes up at once
    await expect(cards(page)).toHaveCount(8);
    await expect(panel(page).locator('.p-head__name')).not.toHaveText('Pyae Phyo Kyaw');

    // Undo brings it back with the remarks typed
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(cards(page)).toHaveCount(9);
    await expect(panel(page).locator('.p-head__name')).toHaveText('Pyae Phyo Kyaw');
    await expect(remarks(page)).toHaveValue('Not enough team cover');

    // Approve it this time; the decision is sent when the Undo window closes
    await remarks(page).fill('Enjoy the wedding');
    await panel(page).getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Annual leave for Pyae Phyo Kyaw approved.')).toBeVisible();
    await page.clock.fastForward(7000);
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    await expect(cards(page)).toHaveCount(8);

    // Reject another
    await cards(page).filter({ hasText: 'Kaung Myat Thu' }).click();
    await remarks(page).fill('Release week');
    await panel(page).getByRole('button', { name: 'Reject' }).click();
    await page.clock.fastForward(7000);
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    await expect(cards(page)).toHaveCount(7);

    // Both decisions are in the history, with who decided
    await page.getByRole('button', { name: /^Decision history/ }).click();
    const approved = historyRows(page).filter({ hasText: 'Enjoy the wedding' });
    await expect(approved).toContainText('Approved');
    await expect(approved).toContainText('Su Myat Noe');
    await expect(historyRows(page).filter({ hasText: 'Release week' })).toContainText('Rejected');
    await expect(historyRows(page).filter({ hasText: 'No remarks' }).first()).toBeVisible();

    // Employees cancelled the cancelled requests themselves (Decision is in the Filter drawer)
    await choose(page, 'Decision', /^Cancelled\b/, false);
    await expect(historyRows(page)).toHaveCount(2);
    await expect(historyRows(page).filter({ hasNotText: 'Employee' })).toHaveCount(0);
  });

  test('refuses to let the signed-in user decide their own request', async ({ page }) => {
    await page.goto('/leave/applications');
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', 'Su Myat Noe (EMP002)');
    await dialog(page)
      .getByRole('radio', { name: /Annual leave/ })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-04-12');
    await dialog(page).getByLabel('Last day').fill('2027-04-13');
    await dialog(page).getByLabel('Reason').fill('Own request');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText(/submitted for approval/)).toBeVisible();

    // Navigate inside the app (a reload would reset the sample data)
    await openModulePage(page, 'Leave', 'Leave Approvals');
    // The screen does not offer a decision on your own request (the service refuses it too).
    await cards(page).filter({ hasText: 'Su Myat Noe' }).click();
    await expect(panel(page).locator('.p-head__name')).toHaveText('Su Myat Noe');
    await expect(panel(page)).toContainText('This is your own request');
    await expect(panel(page).getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await expect(panel(page).getByRole('button', { name: 'Reject' })).toHaveCount(0);
  });
});

test.describe('leave balances', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('shows policy-based entitlements, years and per-employee details', async ({ page }) => {
    await page.goto('/leave/balances');
    // Ten to a page; employees, the use of three leave types and low balances beside the title
    await expect(balRows(page)).toHaveCount(10);
    await expect(page.locator('app-list-pager .pager__range')).toContainText('of 58 employees');
    await expect(page.locator('.summary__item')).toHaveCount(5);
    await expect(balRows(page).first()).toContainText('Thura Aung');
    // 25 of its own and 5 carried forward from earlier years
    await expect(balRows(page).first()).toContainText('/ 30');

    // A previous year has no leave taken
    await chooseYear(page, new Date().getFullYear() - 1);
    await expect(balRows(page).first()).toContainText('Annual: 30 of 30 days left');
    await chooseYear(page, new Date().getFullYear());

    // Low balance (in the Filter drawer): annual or casual 2 days or fewer
    await choose(page, 'Balance', 'Low balance');
    await expect(balRows(page).filter({ hasNot: page.locator('.cell--low') })).toHaveCount(0);
    await choose(page, 'Balance', 'All');

    await page.getByRole('searchbox', { name: /Search by employee name/ }).fill('aye chan');
    await expect(balRows(page)).toHaveCount(1);
    await balRows(page).first().click();
    await expect(dialog(page)).toContainText('Aye Chan Moe');
    await expect(dialog(page).locator('.card', { hasText: 'Maternity leave' })).toBeVisible();
    await expect(dialog(page).locator('.card', { hasText: 'Paternity leave' })).toHaveCount(0);
    await expect(dialog(page).locator('.card', { hasText: 'Annual leave' })).toContainText(
      'Carry forward up to 5',
    );
    await dialog(page).getByRole('button', { name: 'Close' }).last().click();
    await expect(dialog(page)).toHaveCount(0);

    await page.getByRole('searchbox', { name: /Search by employee name/ }).fill('');
    await choose(page, 'Department', 'Human Resources');
    await expect(balRows(page).first()).toContainText('Human Resources');
    await expect(balRows(page).filter({ hasNotText: 'Human Resources' })).toHaveCount(0);

    // The details link to the employee's applications
    await balRows(page).first().click();
    await dialog(page)
      .getByRole('button', { name: /^View .+’s applications$/ })
      .click();
    await expect(page).toHaveURL(/\/leave\/applications\?q=EMP/);
    await expect(page.getByRole('searchbox', { name: /Search by name/ })).toHaveValue(/^EMP/);
  });

  test('the employee profile uses the same entitlements', async ({ page }) => {
    await page.goto('/employees/1?tab=leave');
    await expect(page.getByRole('heading', { name: /Leave balances/ })).toBeVisible();
    await expect(
      page
        .getByRole('list', { name: 'Leave balances' })
        .getByRole('listitem')
        .filter({ hasText: 'Annual leave' }),
    ).toContainText('30');
  });

  // LV-E29: leave applied for this year but starting next year counts in next year's balance.
  test('leave that starts next year is taken from next year’s balance', async ({ page }) => {
    test.setTimeout(60_000); // the Undo window runs in real time
    // Fixed date so the application number and the years are known. Only the date is fixed: the
    // timers run for real, so the Undo toast closes and the decision is sent as in the app.
    await page.clock.setFixedTime(new Date('2026-11-20T09:00:00'));
    await page.goto('/leave/applications');
    await page.getByRole('button', { name: 'Apply for leave' }).click();
    await dialogFocused(page);
    await chooseInDialog(page, 'Employee', 'Hnin Ei Phyu (EMP006)');
    await dialog(page)
      .getByRole('radio', { name: /Annual leave/ })
      .click();
    await dialog(page).getByLabel('First day').fill('2027-03-01');
    await dialog(page).getByLabel('Last day').fill('2027-03-05');
    await expect(dialog(page).locator('.summary strong')).toHaveText('5');
    await dialog(page).getByLabel('Reason').fill('Family trip in March');
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    // The number carries the year it was applied in, not the year of the leave.
    await expect(page.getByText('LV-2026-0033 saved as a draft.')).toBeVisible();

    // Submit it from the details
    await page.getByRole('searchbox', { name: /Search by name/ }).fill('trip in march');
    await expect(appRows(page)).toHaveCount(1);
    await appRows(page).first().click();
    await dialog(page).getByRole('button', { name: 'Submit', exact: true }).click();
    await dialog(page)
      .filter({ hasText: 'Submit for approval?' })
      .getByRole('button', { name: 'Submit', exact: true })
      .click();
    await expect(page.getByText(/submitted for approval\./)).toBeVisible();

    // Navigate inside the app (a reload would reset the sample data)
    await openModulePage(page, 'Leave', 'Leave Approvals');
    await page.locator('button.q', { hasText: 'Hnin Ei Phyu' }).click();
    await page.locator('section.panel').getByPlaceholder('Shown to the employee').fill('OK');
    await page.locator('section.panel').getByRole('button', { name: 'Approve' }).click();
    const approved = page.getByText('Annual leave for Hnin Ei Phyu approved.');
    await expect(approved).toBeVisible();
    // The decision is sent when the Undo toast closes (6 s). Wait for the toast itself to go: the
    // Undo button is not found by role inside it, so waiting for that passes at once, too early.
    await expect(approved).toBeHidden({ timeout: 15_000 });

    await openModulePage(page, 'Leave', 'Leave Balances');
    await page.getByRole('searchbox', { name: /Search by employee name/ }).fill('hnin ei');
    await expect(balRows(page)).toHaveCount(1);

    /** Taken days of Annual leave in the details dialog (figures: entitled, taken, pending). */
    const annualTaken = async () => {
      await balRows(page).first().click();
      const figures = dialog(page).locator('.card', { hasText: 'Annual leave' }).locator('dd');
      const taken = (await figures.nth(1).innerText()).trim();
      await dialog(page).getByRole('button', { name: 'Close' }).last().click();
      await expect(dialog(page)).toHaveCount(0);
      return taken;
    };

    // This year's balance is unchanged; next year's has the 5 days.
    expect(await annualTaken()).toBe('0');
    await chooseYear(page, 2027);
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(annualTaken, { timeout: 10_000 }).toBe('5');
  });

  // LV-E30: the profile's Leave tab can show next year's balances.
  test('the employee profile can show next year’s balances', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-20T09:00:00') });
    await page.goto('/employees/6?tab=leave');
    await expect(page.getByRole('heading', { name: 'Leave balances · 2026' })).toBeVisible();
    await openSelect(page.getByRole('combobox', { name: 'Balance year' }));
    await expect(page.getByRole('option')).toHaveText(['2027', '2026', '2025']);
    await page.getByRole('option', { name: '2027' }).click();
    await expect(page.getByRole('heading', { name: 'Leave balances · 2027' })).toBeVisible();
    await expect(
      page
        .getByRole('list', { name: 'Leave balances' })
        .getByRole('listitem')
        .filter({ hasText: 'Annual leave' }),
    ).toBeVisible();
  });
});

test.describe('leave calendar', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test('shows leave as bars, filters, month navigation and day details', async ({ page }) => {
    await page.goto('/leave/calendar');
    const grid = page.getByRole('grid', { name: 'Leave calendar' });
    await expect(grid.getByRole('columnheader')).toHaveCount(7);
    await expect(grid.locator('.bar').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Today' })).toBeDisabled();

    // Waiting leave is drawn dashed; Approved hides it, Waiting shows only it
    await expect(grid.locator('.bar.bar--waiting').first()).toBeVisible();
    const status = page.getByRole('group', { name: 'Status' });
    await status.getByRole('button', { name: 'Approved' }).click();
    await expect(grid.locator('.bar.bar--waiting')).toHaveCount(0);
    await expect(grid.locator('.bar').first()).toBeVisible();
    await status.getByRole('button', { name: 'Waiting' }).click();
    await expect(grid.locator('.bar:not(.bar--waiting)')).toHaveCount(0);
    await status.getByRole('button', { name: 'All leave' }).click();

    // Day details in the side panel
    const panel = page.getByRole('complementary', { name: 'Selected day' });
    await expect(panel.getByText(/^Today$/i)).toBeVisible();
    const busyDay = grid.locator('button.day[aria-label*="away: "]:not([tabindex="0"])').first();
    await busyDay.click();
    await expect(panel.locator('.person').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Today' })).toBeEnabled();

    // Leave type filter through the legend
    const all = await grid.locator('.bar').count();
    await page
      .getByRole('group', { name: 'Leave types' })
      .getByRole('button', { name: 'Casual' })
      .click();
    await expect.poll(async () => grid.locator('.bar').count()).toBeLessThan(all);
    await page
      .getByRole('group', { name: 'Leave types' })
      .getByRole('button', { name: 'Casual' })
      .click();
    await page.getByRole('button', { name: 'Today' }).click();

    // Month navigation
    const label = page.locator('.month-label');
    const current = await label.innerText();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(label).not.toHaveText(current);
    await expect(page.getByRole('button', { name: 'Today' })).toBeEnabled();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(label).toHaveText(current);
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.getByRole('button', { name: 'Today' }).click();
    await expect(label).toHaveText(current);
  });
});

test.describe('leave on mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'Mobile only');

  test('the calendar becomes a list and applications stay usable', async ({ page }) => {
    await page.goto('/leave/calendar');
    await expect(page.getByRole('table', { name: 'Leave calendar' })).toBeHidden();
    await expect(page.locator('.agenda__day').first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);

    await page.goto('/leave/applications');
    await showAllDates(page);
    await expect(appRows(page).first()).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Employee' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Status' })).toBeVisible();
  });
});
