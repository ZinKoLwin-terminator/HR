import { Locator, Page } from '@playwright/test';
import { closeFilters, openFilters } from './filters';
import {
  ADMIN_SESSION,
  dialogFocused,
  expect,
  pickEmployeeOption,
  signedOutTest,
  test,
  moduleTabs,
  openModulePage,
} from './fixtures';

/**
 * KPI setup and planning (section 17 of docs/E2E-TEST-SCENARIOS.md, rows KPI-01 to KPI-19).
 * Mock `e2e` build: the in-memory data resets on every page load, so a flow that needs its own
 * records navigates inside the app. The browser clock starts at a fixed date (and keeps running,
 * so debounced searches still fire) so the seeded periods are always 2026 Q3 (Closed), 2026 Q4
 * (Active) and 2027 H1 (Draft, Half-Yearly).
 */

const TODAY = new Date('2026-11-17T09:00:00');

/** Rows of the KPI assignments table. */
const rows = (page: Page) => page.locator('tr.row');
/** Rows of the Evaluation periods table. */
const periodRows = (page: Page) => page.locator('tr.row');
const dialog = (page: Page) => page.getByRole('dialog');
/** Destructive confirmations use role="alertdialog". */
const alertDialog = (page: Page) => page.getByRole('alertdialog');
const nav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' });

/** Opens a Material select by its arrow end (its floating label can cover the centre). */
async function openSelect(select: Locator) {
  await select.waitFor(); // it may still be rendering
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

async function chooseIn(scope: Locator, page: Page, name: string, option: string | RegExp) {
  await openSelect(scope.getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Opens a Performance screen in-app (keeps the in-memory data). */
async function openPerformance(page: Page, link: string) {
  await openModulePage(page, 'Performance', link);
}

/** Chooses an option of a select in the list's Filter drawer, then closes the drawer. */
async function filterBy(page: Page, name: string, option: string | RegExp) {
  await openFilters(page);
  await chooseIn(page.getByRole('dialog', { name: 'Filters' }), page, name, option);
  await closeFilters(page);
}

async function search(page: Page, label: RegExp, term: string) {
  await page.getByRole('searchbox', { name: label }).fill(term);
}

/** Creates a period through the form of the Evaluation Periods screen. */
async function addPeriod(
  page: Page,
  p: { name: string; type?: string; start: string; end: string; company?: string },
) {
  await page.getByRole('button', { name: 'Add period' }).click();
  await dialogFocused(page);
  const form = dialog(page);
  await chooseIn(form, page, 'Company', p.company ?? 'APEX Technologies');
  await form.getByLabel('Period name').fill(p.name);
  if (p.type) await form.getByRole('radio', { name: p.type }).click();
  await form.getByLabel('Start date').fill(p.start);
  await form.getByLabel('End date').fill(p.end);
  await form.getByRole('button', { name: 'Create evaluation period' }).click();
}

/** Opens a period's details from its row and picks the lifecycle step its footer offers. */
async function periodCommand(page: Page, name: string, step: string) {
  await periodRows(page).filter({ hasText: name }).first().click();
  await dialogFocused(page);
  await dialog(page).getByRole('button', { name: step }).click();
}

/** Picks an employee in the searchable picker of an assign dialog. */
async function pickEmployee(page: Page, code: string) {
  await pickEmployeeOption(page, dialog(page).getByLabel('Employee', { exact: true }), code);
}

/** Adds a KPI from its "+ name" chip in the assign dialog, then sets its weight. */
async function addKpi(page: Page, code: string, weight?: string) {
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^Add ${code} ·`) })
    .click();
  if (weight !== undefined) {
    await dialog(page).getByLabel(`Weight for ${code}`).fill(weight);
  }
}

/** Chooses a period chip in the assign dialog. */
async function choosePeriod(page: Page, name: string) {
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
}

test.describe('KPI setup', () => {
  test.skip(({ isMobile }) => isMobile, 'CRUD flows run on desktop, as the other setup specs');
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: TODAY });
  });

  test('KPI-01/02/03: creates, refuses duplicates, edits, deactivates and deletes a category', async ({
    page,
  }) => {
    const categoryRows = page.locator('tr.row');
    const editCategory = (name: string) =>
      page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
    await page.goto('/performance/categories');
    await expect(page.getByRole('heading', { name: 'KPI categories', level: 1 })).toBeVisible();

    // The code follows the name until it is typed.
    await page.getByRole('button', { name: 'Add category' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Category name').fill('Test Quality');
    await expect(dialog(page).getByLabel('Code')).toHaveValue('TEST-QUALITY');
    await dialog(page).getByLabel('Code').fill('TSTQ');
    await dialog(page).getByRole('button', { name: 'Create category' }).click();
    await expect(page.getByText('Category "Test Quality" created successfully.')).toBeVisible();
    await search(page, /Search by code or name/, 'TSTQ');
    await expect(categoryRows).toHaveCount(1);
    await expect(categoryRows.first()).toContainText('Active');

    // KPI-02: the code and the name must be unique; errors show only after Save.
    await page.getByRole('button', { name: 'Add category' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Code').fill('TSTQ');
    await dialog(page).getByLabel('Category name').fill('Test Quality');
    await expect(dialog(page).getByText('TSTQ is already used')).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Create category' }).click();
    await expect(dialog(page).getByText('TSTQ is already used')).toBeVisible();
    await expect(dialog(page).getByText('A category with this name already exists')).toBeVisible();
    await expect(dialog(page).getByText('2 fields need your attention')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    await editCategory('Test Quality');
    await expect(dialog(page).getByLabel('Code')).toBeDisabled();
    await dialogFocused(page);
    await dialog(page).getByLabel('Description').fill('Fictional test category.');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Category "Test Quality" updated successfully.')).toBeVisible();

    await editCategory('Test Quality');
    await dialog(page).getByRole('switch', { name: 'Active' }).click();
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Category "Test Quality" updated and deactivated.')).toBeVisible();
    await expect(categoryRows.first()).toContainText('Inactive');

    // KPI-03: a category that templates use cannot be deleted; the message counts them.
    await search(page, /Search by code or name/, 'Productivity');
    await editCategory('Productivity');
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(
      dialog(page).getByText(
        /"Productivity" cannot be deleted because it is used by \d+ KPI template/,
      ),
    ).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    await search(page, /Search by code or name/, 'TSTQ');
    await editCategory('Test Quality');
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Category "Test Quality" deleted.')).toBeVisible();
    await expect(categoryRows).toHaveCount(0);
  });

  test('KPI-04/05: the template form adapts to the scoring method and refuses bad rules', async ({
    page,
  }) => {
    // Many steps, and each filter goes through the Filter drawer (open, choose, close): give it
    // the slow-test timeout.
    test.slow();
    const templateRows = page.locator('tr.row');
    const form = dialog(page);
    const create = () => form.getByRole('button', { name: 'Create template' }).click();
    const method = (name: RegExp) => form.getByRole('radio', { name }).click();
    const addTemplate = async (code: string, name: string, category: string) => {
      await page.getByRole('button', { name: 'Add template' }).click();
      await dialogFocused(page);
      await form.getByLabel('KPI name').fill(name);
      await form.getByLabel('Code').fill(code);
      await chooseIn(form, page, 'Category', category);
    };
    await page.goto('/performance/templates');
    await expect(page.getByRole('heading', { name: 'KPI templates', level: 1 })).toBeVisible();

    // TST-SALES: Higher is better, Percent, capped, target 100, cap 120.
    await addTemplate('TST-SALES', 'Test sales', 'Productivity');
    await expect(form.getByLabel('Achievement cap')).toHaveCount(0);
    await method(/^Percent, capped/);
    // (a) Higher is better with target 0, and (d) Percent, capped without a cap.
    await form.getByLabel('Default target').fill('0');
    await create();
    await expect(form.getByText('Fix before saving')).toBeVisible();
    await expect(
      form.getByText('The target must be greater than 0 for this direction.').first(),
    ).toBeVisible();
    await expect(form.getByText('Percent, capped needs a cap').first()).toBeVisible();
    await form.getByLabel('Default target').fill('100');
    await form.getByLabel('Achievement cap').fill('120');
    // The preview scores a result as a scorecard will.
    await form.getByLabel('Actual').fill('150');
    await expect(form.getByText('Cut to the 120% cap')).toBeVisible();
    await create();
    await expect(
      page.getByText('Template "TST-SALES Test sales" created successfully.'),
    ).toBeVisible();

    // TST-DEFECT: (f) lower is better switches percent of target to percent, capped; a cap is required.
    await addTemplate('TST-DEFECT', 'Test defects', 'Quality');
    await form.getByRole('radio', { name: 'Lower is better' }).click();
    await expect(form.getByText(/Changed to Percent, capped/)).toBeVisible();
    await expect(form.getByRole('radio', { name: /^Percent, capped/ })).toBeChecked();
    await form.getByLabel('Default target').fill('5');
    await create();
    await expect(form.getByText(/Lower is better needs a cap/).first()).toBeVisible();
    await form.getByLabel('Achievement cap').fill('100');
    await create();
    await expect(
      page.getByText('Template "TST-DEFECT Test defects" created successfully.'),
    ).toBeVisible();

    // TST-RATE: (e) yes / no needs no direction, (c) a reversed range is refused,
    // (b) a rating needs the top of the scale.
    await addTemplate('TST-RATE', 'Test rating', 'Quality');
    await method(/^Yes \/ no/);
    await expect(form.getByText("Direction isn't used: done scores 100%")).toBeVisible();
    await expect(form.getByLabel('Default target')).toHaveCount(0);
    await method(/^Inside a range/);
    await form.getByLabel('Range from').fill('105');
    await form.getByLabel('Range to').fill('95');
    await create();
    await expect(
      form.getByText('The range maximum must be greater than the range minimum.').first(),
    ).toBeVisible();
    await method(/^Rating scale/);
    await expect(form.getByLabel('Range from')).toHaveCount(0);
    await form.getByLabel('Default target rating').fill('4');
    await create();
    await expect(form.getByText('Enter the top of the scale').first()).toBeVisible();
    await form.getByLabel('Top of the rating scale').fill('5');
    await create();
    await expect(
      page.getByText('Template "TST-RATE Test rating" created successfully.'),
    ).toBeVisible();

    // Listed with category and how it is scored; the Filter drawer's scoring method and category
    // narrow the list.
    await search(page, /Search by code or name/, 'TST-');
    await expect(templateRows).toHaveCount(3);
    const sales = templateRows.filter({ hasText: 'TST-SALES' });
    await expect(sales).toContainText('Productivity');
    await expect(sales).toContainText('Higher is better');
    await expect(sales).toContainText('Capped at 120%');
    await expect(templateRows.filter({ hasText: 'TST-RATE' })).toContainText('Rating 0–5');
    await filterBy(page, 'Scoring method', /^Percent, capped/);
    await expect(templateRows).toHaveCount(2);
    await filterBy(page, 'Scoring method', 'All');
    await filterBy(page, 'Category', 'Quality');
    await expect(templateRows).toHaveCount(2);
    await filterBy(page, 'Category', 'All');

    // The details explain the rule and turn results into points.
    await sales.click();
    await expect(
      form.getByText('Reaching 100 scores 100%; more scores higher. Never more than 120%.'),
    ).toBeVisible();
    await form.getByRole('button', { name: 'Close', exact: true }).last().click();

    // Clean up.
    for (const name of ['Test defects', 'Test rating', 'Test sales']) {
      await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
      await form.getByRole('button', { name: 'Delete' }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Template "${name}" deleted.`)).toBeVisible();
    }
    await expect(templateRows).toHaveCount(0);
  });

  test('KPI-09/10/11: a period refuses bad dates and overlaps, then moves to Closed', async ({
    page,
  }) => {
    await page.goto('/performance/periods');
    await expect(page.getByRole('heading', { name: 'Evaluation periods', level: 1 })).toBeVisible();
    await expect(periodRows(page)).toHaveCount(3);

    // KPI-10: the end date must be after the start date (checked as you type, and on Save).
    await addPeriod(page, { name: '2027 Q1', start: '2027-01-01', end: '2026-12-31' });
    await expect(
      dialog(page).getByText('Must be after the start date', { exact: true }),
    ).toBeVisible();
    await dialog(page).getByLabel('End date').fill('2027-01-01');
    await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
    await expect(
      dialog(page).getByText('Must be after the start date', { exact: true }),
    ).toBeVisible();
    await dialog(page).getByLabel('End date').fill('2027-03-31');
    await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
    await expect(page.getByText('Evaluation period "2027 Q1" created successfully.')).toBeVisible();
    await expect(periodRows(page).filter({ hasText: '2027 Q1' })).toContainText('Draft');

    // KPI-11: the same type cannot overlap; another type inside it is accepted.
    await addPeriod(page, { name: 'TST overlap', start: '2027-03-01', end: '2027-05-31' });
    await expect(dialog(page).getByText('Overlaps 2027 Q1', { exact: true })).toBeVisible();
    await expect(dialog(page)).toContainText("Periods of the same type can't overlap.");
    await dialog(page).getByRole('radio', { name: 'Monthly' }).click();
    await dialog(page).getByLabel('Period name').fill('TST 2027-03');
    await dialog(page).getByLabel('End date').fill('2027-03-31');
    await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
    await expect(
      page.getByText('Evaluation period "TST 2027-03" created successfully.'),
    ).toBeVisible();
    // A Draft period is deleted from its form.
    await page.getByRole('button', { name: 'Edit TST 2027-03' }).click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Evaluation period "TST 2027-03" deleted.')).toBeVisible();

    // KPI-09: Draft → Active → Completed → Closed, each from the details and confirmed.
    await periodCommand(page, '2027 Q1', 'Activate period');
    await page
      .getByRole('dialog')
      .filter({ hasText: 'becomes Active' })
      .getByRole('button', { name: 'Activate' })
      .click();
    await expect(page.getByText('Period "2027 Q1" activated.')).toBeVisible();
    await expect(periodRows(page).filter({ hasText: '2027 Q1' })).toContainText('Active');

    // Active: only the name and the due date can change.
    await page.getByRole('button', { name: 'Edit 2027 Q1' }).click();
    await dialogFocused(page);
    await expect(dialog(page).getByRole('note')).toContainText(
      'only its name and submission due date',
    );
    await expect(dialog(page).getByLabel('Start date')).toBeDisabled();
    await expect(dialog(page).getByRole('combobox', { name: 'Company' })).toBeDisabled();
    await expect(dialog(page).getByRole('radio', { name: 'Monthly' })).toBeDisabled();
    await expect(dialog(page).getByLabel('Period name')).toBeEnabled();
    await dialog(page).getByLabel('Submission due date').fill('2027-04-15');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Evaluation period "2027 Q1" updated successfully.')).toBeVisible();
    // Wait for the re-read row: a command sends the row's rowVersion, and a stale one is a 409.
    await expect(periodRows(page).filter({ hasText: '2027 Q1' })).toContainText('15 Apr 2027');

    await periodCommand(page, '2027 Q1', 'Complete period');
    await page
      .getByRole('dialog')
      .filter({ hasText: 'becomes Completed' })
      .getByRole('button', { name: 'Complete' })
      .click();
    await expect(page.getByText('Period "2027 Q1" completed.')).toBeVisible();
    await expect(periodRows(page).filter({ hasText: '2027 Q1' })).toContainText('Completed');

    await periodCommand(page, '2027 Q1', 'Close period');
    await expect(alertDialog(page)).toContainText('becomes final');
    await alertDialog(page).getByRole('button', { name: 'Close period' }).click();
    await expect(page.getByText('Period "2027 Q1" closed.')).toBeVisible();
    await expect(periodRows(page).filter({ hasText: '2027 Q1' })).toContainText('Closed');
    // Closed is final: Edit is off, and the details offer no Edit or command.
    await expect(page.getByRole('button', { name: 'Edit 2027 Q1' })).toBeDisabled();
    await periodRows(page).filter({ hasText: '2027 Q1' }).click();
    await expect(dialog(page).locator('mat-dialog-actions button')).toHaveText(['Close']);
    await page.keyboard.press('Escape');
  });
});

test.describe('KPI assignments', () => {
  test.skip(({ isMobile }) => isMobile, 'Planning flows run on desktop, as the other setup specs');
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: TODAY });
  });

  test('KPI-07/13/14/17/19: assigns, adds to a plan, completes and finalizes it', async ({
    page,
  }) => {
    // A Draft period of our own, then on to Assignments inside the app.
    await page.goto('/performance/periods');
    await addPeriod(page, { name: '2027 Q1', start: '2027-01-01', end: '2027-03-31' });
    await expect(page.getByText('Evaluation period "2027 Q1" created successfully.')).toBeVisible();
    await openPerformance(page, 'Assignments');
    await expect(page.getByRole('heading', { name: 'KPI assignments', level: 1 })).toBeVisible();
    // The Active period is shown first (the period picker stays in the toolbar), with its
    // scorecards per status beside the title.
    await expect(page.getByRole('combobox', { name: 'Evaluation period' })).toContainText(
      '2026 Q4',
    );
    await expect(page.getByRole('region', { name: 'Scorecards summary' })).toContainText(
      'Total scorecards',
    );

    await page.getByRole('button', { name: 'Assign KPIs' }).click();
    await dialogFocused(page);
    await choosePeriod(page, '2027 Q1');

    // KPI-07: ENG-REVIEW-HOURS is for Engineering only: hidden for EMP056 (IT), offered for EMP046.
    await pickEmployee(page, 'EMP056');
    await expect(dialog(page).getByRole('button', { name: /^Add OUTPUT-TASKS ·/ })).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: /^Add ENG-REVIEW-HOURS ·/ })).toHaveCount(
      0,
    );
    await pickEmployee(page, 'EMP046');
    await expect(
      dialog(page).getByRole('button', { name: /^Add ENG-REVIEW-HOURS ·/ }),
    ).toBeVisible();

    // KPI-13: the weight starts at the template's and is editable; running total.
    await addKpi(page, 'OUTPUT-TASKS');
    await expect(dialog(page).getByLabel('Weight for OUTPUT-TASKS')).toHaveValue('30');
    await expect(dialog(page).getByText('target 100 tasks')).toBeVisible();
    await dialog(page).getByLabel('Weight for OUTPUT-TASKS').fill('40');
    await addKpi(page, 'DEFECT-RATE', '35');
    const total = dialog(page).getByTestId('weight-total');
    await expect(total).toHaveText('75%');
    await dialog(page).getByLabel('Weight for DEFECT-RATE').fill('65');
    await expect(dialog(page).getByText('105% is more than 100%')).toBeVisible();
    await dialog(page).getByLabel('Weight for DEFECT-RATE').fill('35');
    // Below 100% the plan cannot be finalized from here.
    await expect(
      dialog(page).getByRole('checkbox', { name: /Finalize the plans now/ }),
    ).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
    await expect(
      page.getByText('Scorecard created for EMP046 (2027 Q1) with 2 KPIs.'),
    ).toBeVisible();

    // KPI-14: for the same person and period the KPIs already on the plan are not offered again.
    await page.getByRole('button', { name: 'Assign KPIs' }).click();
    await dialogFocused(page);
    await choosePeriod(page, '2027 Q1');
    await pickEmployee(page, 'EMP046');
    await expect(dialog(page)).toContainText("KPIs added to Hein's Planning scorecard");
    await expect(dialog(page).getByRole('button', { name: /^Add OUTPUT-TASKS ·/ })).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    // The list moved to 2027 Q1 and shows the plan at 75% (highlighted); open it.
    await expect(page.getByRole('combobox', { name: 'Evaluation period' })).toContainText(
      '2027 Q1',
    );
    await search(page, /Search by employee code or name/, 'EMP046');
    const row = rows(page).filter({ hasText: 'EMP046' });
    await expect(row).toContainText('Planning');
    await expect(row).toContainText('not 100%');
    await expect(row).toContainText('Add 25% more weight');
    await row.getByRole('link', { name: 'Open the plan of EMP046 for 2027 Q1' }).click();
    await expect(page).toHaveURL(/\/performance\/assignments\/\d+$/);

    // KPI-17: below 100% the plan cannot be finalized.
    await expect(page.getByTestId('plan-total')).toContainText('75%');
    await expect(page.getByRole('button', { name: 'Finalize plan' })).toBeDisabled();
    await expect(page.getByRole('status').filter({ hasText: '75% of 100%.' })).toContainText(
      '25% to go',
    );

    // Add the last KPI from its chip, then set its weight in the table.
    await page.getByRole('button', { name: /^Add ATTENDANCE-RATE at/ }).click();
    await expect(page.getByLabel('Weight for ATTENDANCE-RATE')).toBeVisible();
    await page.getByLabel('Weight for ATTENDANCE-RATE').fill('25');
    await page.getByLabel('Weight for ATTENDANCE-RATE').press('Enter');
    await expect(page.getByTestId('plan-total')).toContainText('100%');

    // Edit a KPI's target in the plan.
    await page.getByRole('button', { name: 'Edit OUTPUT-TASKS' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Target').fill('120');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('OUTPUT-TASKS updated.')).toBeVisible();

    // KPI-19: finalize; the confirmation names the reviewer, the employee's current manager.
    await page.getByRole('button', { name: 'Finalize plan' }).click();
    await expect(dialog(page)).toContainText('The reviewer will be Daniel Carter');
    await dialog(page).getByRole('button', { name: 'Finalize plan' }).click();
    await expect(
      page.getByText('Plan finalized for EMP046. The scorecard is now in Draft.'),
    ).toBeVisible();
    await expect(page.getByTestId('plan-status')).toHaveText('Draft');
    await expect(page.getByRole('status').filter({ hasText: 'Plan finalized' })).toContainText(
      'The plan is locked.',
    );
    await expect(page.getByTestId('plan-reviewer')).toContainText('Daniel Carter');
    await expect(page.getByRole('button', { name: 'Finalize plan' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit OUTPUT-TASKS' })).toHaveCount(0);
    // One step, "Plan finalized": no Planning → Draft status change.
    const history = page.getByRole('list', { name: 'Review history' });
    await expect(history.getByRole('listitem')).toHaveCount(1);
    await expect(history).toContainText('Plan finalized');
    await expect(history).toContainText('Su Myat Noe');
  });

  test('removes a KPI and deletes a scorecard in Planning, each confirmed', async ({ page }) => {
    // EMP019's seeded plan of the Active quarter (Planning, 60%).
    await page.goto('/performance/assignments');
    await search(page, /Search by employee code or name/, 'EMP019');
    await rows(page)
      .first()
      .getByRole('link', { name: /Open the plan of EMP019/ })
      .click();
    await expect(page.getByTestId('plan-total')).toContainText('60%');

    await page.getByRole('button', { name: 'Remove OUTPUT-TASKS' }).click();
    await expect(alertDialog(page)).toContainText('will be removed from the plan');
    await alertDialog(page).getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('OUTPUT-TASKS removed from the plan.')).toBeVisible();
    await expect(page.getByTestId('plan-total')).toContainText('30%');

    await page.getByRole('button', { name: 'Delete scorecard' }).click();
    await expect(alertDialog(page)).toContainText('permanently removed');
    await alertDialog(page).getByRole('button', { name: 'Delete scorecard' }).click();
    await expect(page.getByText('Scorecard of EMP019 deleted.')).toBeVisible();
    await expect(page).toHaveURL(/\/performance\/assignments$/);
    await search(page, /Search by employee code or name/, 'EMP019');
    await expect(rows(page)).toHaveCount(0);
  });

  test('KPI-15: assigns a department, skips who has a scorecard, and assigns nobody twice', async ({
    page,
  }) => {
    await page.goto('/performance/assignments');
    const openDepartment = async () => {
      await page.getByRole('button', { name: 'Assign KPIs' }).click();
      await dialogFocused(page);
      await choosePeriod(page, '2026 Q4');
      await dialog(page).getByRole('button', { name: 'Everyone in a department' }).click();
      await dialog(page).getByRole('combobox', { name: 'Department' }).click();
      await page.getByRole('option', { name: /^Engineering/ }).click();
    };

    await openDepartment();
    // EMP046's scorecard of this quarter is already Submitted: counted as skipped, not listed.
    await expect(dialog(page).getByTestId('group-count')).toContainText(
      /already have a scorecard and are skipped/,
    );
    await expect(dialog(page)).toContainText('skipped — they already have a scorecard');
    await addKpi(page, 'TRAINING-DONE', '10');
    await dialog(page)
      .getByRole('button', { name: /^Assign to \d+ people$/ })
      .click();
    await expect(page.getByText(/KPIs assigned to [1-9]\d* people\./)).toBeVisible();

    // Opening it again: everyone has a scorecard now, so nobody is assigned twice.
    await openDepartment();
    await expect(dialog(page)).toContainText('Nobody new: everyone in Engineering');
    await addKpi(page, 'TRAINING-DONE', '10');
    await dialog(page).getByRole('button', { name: 'Assign to 0 people' }).click();
    await expect(dialog(page).getByRole('alert').last()).toContainText(
      'Everyone in Engineering already has a scorecard for this period.',
    );
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  });
});

test.describe('KPI screens on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'Phone layout only');
  test.use({ viewport: { width: 390, height: 844 } });

  test('the plan and the assign dialog fit 390 px without sideways scrolling', async ({ page }) => {
    await page.clock.install({ time: TODAY });
    const noSideways = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(1);

    await page.goto('/performance/assignments/3');
    await expect(page.getByTestId('plan-total')).toContainText('60%');
    await noSideways();

    await page.goto('/performance/assignments');
    await page.getByRole('button', { name: 'Assign KPIs' }).click();
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Everyone in a department' }).click();
    await addKpi(page, 'DEFECT-RATE', '40');
    await expect(dialog(page).getByTestId('weight-total')).toContainText('40%');
    await noSideways();
  });
});

signedOutTest.describe('KPI setup permissions', () => {
  signedOutTest(
    'a role without kpi-setup sees only My KPIs in Performance and is sent to /forbidden',
    async ({ page, isMobile }) => {
      // A simulated session with an explicit permission list (the mock enforces nothing).
      await page.addInitScript(
        (session) => {
          sessionStorage.setItem('hrms.session', JSON.stringify(session));
        },
        {
          ...ADMIN_SESSION,
          roles: ['Employee'],
          permissions: ['dashboard:View', 'kpi:View', 'kpi:Create'],
        },
      );
      await page.goto('/dashboard');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      // The group holds the employee's own screen only (kpi:View), never the setup screens.
      await openModulePage(page, 'Performance', 'My KPIs');
      const tabs = moduleTabs(page, 'Performance');
      for (const hidden of ['Assignments', 'Templates', 'Evaluation Periods', 'Reviews']) {
        await expect(tabs.getByRole('link', { name: hidden, exact: true })).toHaveCount(0);
      }
      await page.goto('/performance/templates');
      await expect(page).toHaveURL(/\/forbidden$/);
    },
  );
});
