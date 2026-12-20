import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  findRow,
  flow,
  listLoaded,
  loaded,
  openDialog,
  requireWrites,
  rows,
  RUN_ID,
  step,
} from './helpers';
import { chooseFilter } from './list-layout-b';
import { SESSION_FILE } from './session';

/**
 * KPI / performance flows on the real system (UI → API → local database), signed in as Su Myat
 * Noe (EMP002, HR Administrator). She owns the KPI setup and plans scorecards for others. Her
 * records carry the run id (RS-...) in their codes and names; the seeded categories, templates,
 * periods and scorecards are only read, never changed.
 *
 * The screens are the redesigned ones (commit 7099bd5): rows open their details, a row's pencil
 * button opens its form and Delete sits in the form's footer; the template form picks its scoring
 * method and direction with radio buttons; a period moves through its lifecycle from its details;
 * KPIs are added from "Add <code> · <name>" chips. The mock-mode specs `e2e/kpi-*.spec.ts` follow
 * the same screens.
 *
 * One account cannot play every part of the review cycle: the employee enters and submits his own
 * results, his manager reviews them and a second HR person gives the final review. Those steps are
 * named in the flow text and left out; the rules that stop one person from doing them alone are
 * checked instead.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 17 (KPI-..) where one exists.
 *
 * KPI-RS-06 to 08 work on records of their own (a category, Draft quarters, a template and a plan
 * in Planning) and delete them again, each after its confirmation. A safety net (afterAll) deletes
 * what a failed run of this file left behind through the API: Planning scorecards and Draft
 * periods named with the run id, and the run's templates and categories.
 */

const SEARCH_CODE_NAME = /Search by code or name/;
const SEARCH_EMPLOYEE = /Search by employee code or name/;
const COMPANY = 'APEX Technologies';
/** Reports to EMP002 Su Myat Noe, so she becomes the reviewer when the plan is finalized. */
const EMPLOYEE = 'EMP006';
const EMPLOYEE_NAME = 'Hnin Ei Phyu';

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A date as the period screens show it: 2041-04-10 → "10 Apr 2041". */
const longDate = (iso: string) =>
  `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Searches a list and returns its one row, once that row really holds the text. `findRow` alone
 * can return a stale single row (for example a row just deleted, shown until the list reloads),
 * and an action on it then goes to the wrong record.
 */
async function findOne(page: Page, searchLabel: RegExp, text: string) {
  const row = await findRow(page, searchLabel, text);
  await expect(row).toContainText(text, { timeout: 15_000 });
  return row;
}

/**
 * A monthly period of its own for this run, far in the future so it overlaps no real period (two
 * periods of the same type and company cannot overlap). The month follows the clock, so runs a
 * minute apart get different months. The submission due date is the 10th of the next month, a
 * date the row shows nowhere else.
 */
function runMonth() {
  const n = Math.floor(Date.now() / 60_000) % 720;
  const year = 2040 + Math.floor(n / 12);
  const month = (n % 12) + 1;
  const pad = (v: number) => String(v).padStart(2, '0');
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dueYear = month === 12 ? year + 1 : year;
  const dueMonth = month === 12 ? 1 : month + 1;
  return {
    name: `RS ${year}-${pad(month)} ${RUN_ID}`,
    start: `${year}-${pad(month)}-01`,
    middle: `${year}-${pad(month)}-15`,
    end: `${year}-${pad(month)}-${pad(last)}`,
    due: `${dueYear}-${pad(dueMonth)}-10`,
  };
}
const PERIOD = runMonth();

/** The KPI assignments list's period: a select in the list toolbar ("RS 2041-04 RS-… · Active"). */
const periodSelect = (page: Page) => page.getByRole('combobox', { name: 'Evaluation period' });

/** This run's period in the Evaluation periods table (the screen has no search box). */
const periodRow = (page: Page) => rows(page).filter({ hasText: PERIOD.name });

/**
 * Opens Evaluation periods with every period on one page. The list shows 10 rows a page, latest
 * start first, and the Closed far-future periods earlier runs leave behind can push this run's
 * periods off the first page.
 */
async function openPeriods(page: Page) {
  await page.goto('/performance/periods');
  await listLoaded(page);
  await page
    .getByRole('navigation', { name: 'Pagination for Evaluation periods' })
    .getByLabel('Rows per page')
    .selectOption('100');
}

/**
 * Opens the Assign KPIs dialog. Unlike `openDialog` it does not wait for a table row: the period
 * the list starts on (the latest Active one, often this run's) may have no scorecards yet.
 */
async function openAssignDialog(page: Page) {
  await loaded(page);
  await expect(async () => {
    if (!(await dialog(page).isVisible())) {
      await page.getByRole('button', { name: 'Assign KPIs' }).click();
    }
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await dialogFocused(page);
}

/** Chooses this run's period among the period chips of the assign dialog. */
async function choosePeriod(page: Page) {
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^${escapeRegExp(PERIOD.name)}`) })
    .click();
}

/** Picks an employee in the searchable picker of an assign dialog. */
async function pickEmployee(page: Page, code: string) {
  // The combobox role: an open suggestion panel is a listbox labelled "Employee" as well.
  const input = dialog(page).getByRole('combobox', { name: 'Employee', exact: true });
  await input.fill(code);
  const options = page.getByRole('option');
  await expect(options).toHaveText([new RegExp(`^\\s*${code} ·`)], { timeout: 15_000 });
  await options.first().click();
  await expect(input).toHaveValue(new RegExp(`^${code} ·`));
}

/** Adds a KPI from its "Add <code> · <name>" chip in the assign dialog and sets its weight. */
async function addKpi(page: Page, code: string, weight: string) {
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^Add ${code} ·`) })
    .click();
  await dialog(page).getByLabel(`Weight for ${code}`).fill(weight);
}

async function confirmIn(box: Locator, button: string) {
  await expect(box).toBeVisible();
  await box.getByRole('button', { name: button }).click();
}

/** The Cancel of a form, then "Discard" if the form asks about unsaved changes. */
async function cancelForm(page: Page) {
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  const discard = alertDialog(page).getByRole('button', { name: /Discard/ });
  if (await discard.isVisible()) await discard.click();
  await expect(dialog(page)).toHaveCount(0);
}

/** Opens a record's form from the pencil button of its row ("Edit <name>"). */
async function editRecord(page: Page, name: string) {
  await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await dialogFocused(page);
}

/** Delete in the footer of an open form, confirmed. */
async function deleteFromForm(page: Page) {
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  await confirmIn(alertDialog(page), 'Delete');
}

/** Opens the period's details from its row and picks the lifecycle step its footer offers. */
async function periodStep(page: Page, button: string) {
  await periodRow(page).click();
  await dialogFocused(page);
  await dialog(page).getByRole('button', { name: button }).click();
}

test(
  'KPI-RS-01: categories and templates — the rules of a KPI definition, protected while in use',
  flow(
    'KPI-RS-01',
    'HR sets up what can be measured. A category groups KPI definitions (templates); each code ' +
      'is unique. A template says how a result becomes a score: a "lower is better" KPI (such as ' +
      'defects) must have a cap (maximum achievement), because a result of 0 would otherwise ' +
      'score without limit, and a capped KPI needs that cap. A category that templates use ' +
      'cannot be deleted, so no KPI loses its group. When the definitions are no longer needed, ' +
      'HR deletes the template and then the category.',
  ),
  async ({ page }) => {
    const categoryCode = RUN_ID;
    const categoryName = `RS Test Quality ${RUN_ID}`;
    const salesCode = `${RUN_ID}-SAL`;
    const salesName = `RS test sales ${RUN_ID}`;
    const defectCode = `${RUN_ID}-DEF`;
    const defectName = `RS test defects ${RUN_ID}`;

    // KPI-01
    await step(`HR creates the category ${categoryCode}`, async () => {
      await page.goto('/performance/categories');
      await openDialog(page, 'Add category');
      // The code follows the name until it is typed, so the name goes first.
      await dialog(page).getByLabel('Category name').fill(categoryName);
      await dialog(page).getByLabel('Code').fill(categoryCode);
      await dialog(page).getByLabel('Description').fill('Fictional category for a test run.');
      await dialog(page).getByRole('button', { name: 'Create category' }).click();
      await expect(
        page.getByText(`Category "${categoryName}" created successfully.`),
      ).toBeVisible();
      await expect(await findOne(page, SEARCH_CODE_NAME, categoryCode)).toContainText('Active');
    });

    // KPI-02
    await step('A second category with the same code is refused', async () => {
      await openDialog(page, 'Add category');
      await dialog(page).getByLabel('Category name').fill(`${categoryName} two`);
      await dialog(page).getByLabel('Code').fill(categoryCode);
      await dialog(page).getByRole('button', { name: 'Create category' }).click();
      await expect(dialog(page).getByText(`${categoryCode} is already used`)).toBeVisible();
      await cancelForm(page);
    });

    // KPI-04 / KPI-05 (a, d)
    await step(`HR defines ${salesCode}: higher is better, capped at 120%`, async () => {
      await page.goto('/performance/templates');
      await openDialog(page, 'Add template');
      const form = dialog(page);
      await form.getByLabel('KPI name').fill(salesName);
      await form.getByLabel('Code').fill(salesCode);
      await chooseInDialog(page, 'Category', categoryName);
      await form.getByRole('radio', { name: /^Percent, capped/ }).click();
      await form.getByRole('radio', { name: 'Higher is better' }).click();
      await expect(form.getByRole('radio', { name: 'Higher is better' })).toBeChecked();
      await form.getByLabel('Default weight').fill('40');
      await form.getByLabel('Default target').fill('0');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(form.getByText('Fix before saving')).toBeVisible();
      await expect(
        form.getByText('The target must be greater than 0 for this direction.').first(),
      ).toBeVisible();
      await expect(form.getByText('Percent, capped needs a cap').first()).toBeVisible();
      await form.getByLabel('Default target').fill('100');
      await form.getByLabel('Achievement cap').fill('120');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(
        page.getByText(`Template "${salesCode} ${salesName}" created successfully.`),
      ).toBeVisible();
    });

    // KPI-05 (f)
    await step(`HR defines ${defectCode}: lower is better needs a cap`, async () => {
      await openDialog(page, 'Add template');
      const form = dialog(page);
      await form.getByLabel('KPI name').fill(defectName);
      await form.getByLabel('Code').fill(defectCode);
      await chooseInDialog(page, 'Category', categoryName);
      // Lower is better without a cap would score a result of 0 without limit: the form moves
      // the scoring to "Percent, capped" and asks for the cap.
      await form.getByRole('radio', { name: 'Lower is better' }).click();
      await expect(form.getByText(/Changed to Percent, capped/)).toBeVisible();
      await expect(form.getByRole('radio', { name: /^Percent, capped/ })).toBeChecked();
      await form.getByLabel('Default target').fill('5');
      await form.getByLabel('Default weight').fill('30');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(form.getByText(/Lower is better needs a cap/).first()).toBeVisible();
      await form.getByLabel('Achievement cap').fill('100');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(
        page.getByText(`Template "${defectCode} ${defectName}" created successfully.`),
      ).toBeVisible();
    });

    await step('Both templates are listed with their category, direction and cap', async () => {
      await page.getByRole('searchbox', { name: SEARCH_CODE_NAME }).fill(RUN_ID);
      await expect(rows(page)).toHaveCount(2, { timeout: 15_000 });
      const sales = rows(page).filter({ hasText: salesCode });
      await expect(sales).toContainText(categoryName);
      await expect(sales).toContainText('Higher is better');
      await expect(sales).toContainText('Capped at 120%');
      const defects = rows(page).filter({ hasText: defectCode });
      await expect(defects).toContainText('Lower is better');
      await expect(defects).toContainText('Capped at 100%');
    });

    // KPI-03
    await step('The category cannot be deleted while templates use it', async () => {
      await page.goto('/performance/categories');
      await findOne(page, SEARCH_CODE_NAME, categoryCode);
      await editRecord(page, categoryName);
      await deleteFromForm(page);
      await expect(
        dialog(page).getByText(/cannot be deleted because it is used by 2 (KPI )?template/),
      ).toBeVisible();
      await cancelForm(page);
      await expect(rows(page).filter({ hasText: categoryCode })).toHaveCount(1);
    });

    await step('HR deletes the two templates, then the category (clean-up)', async () => {
      await page.goto('/performance/templates');
      for (const [code, name] of [
        [salesCode, salesName],
        [defectCode, defectName],
      ]) {
        await findOne(page, SEARCH_CODE_NAME, code);
        await editRecord(page, name);
        await deleteFromForm(page);
        await expect(page.getByText(`Template "${name}" deleted.`)).toBeVisible();
      }
      await page.goto('/performance/categories');
      await findOne(page, SEARCH_CODE_NAME, categoryCode);
      await editRecord(page, categoryName);
      await deleteFromForm(page);
      await expect(page.getByText(`Category "${categoryName}" deleted.`)).toBeVisible();
    });
  },
);

test(
  'KPI-RS-02: evaluation period — dates, no overlap, activation locks the frame',
  flow(
    'KPI-RS-02',
    'HR opens an evaluation period, the window in which KPIs are planned, measured and ' +
      'reviewed. A period must end after it starts, and two periods of the same type in the same ' +
      'company must not overlap, or a result could belong to two periods. Once the period is ' +
      'Active, employees work in it, so its dates, company, type and HR-review setting are fixed; ' +
      'only the name and the submission due date can still change. This run’s period is in the ' +
      'far future so it never meets a real one; it stays as data and is used by the next test.',
  ),
  async ({ page }) => {
    await openPeriods(page);

    // KPI-10
    await step(`HR enters ${PERIOD.name} with an end date before its start`, async () => {
      await openDialog(page, 'Add period');
      const form = dialog(page);
      await chooseInDialog(page, 'Company', COMPANY);
      await form.getByLabel('Period name').fill(PERIOD.name);
      await form.getByRole('radio', { name: 'Monthly' }).click();
      await form.getByLabel('Start date').fill(PERIOD.end);
      await form.getByLabel('End date').fill(PERIOD.start);
      // The form suggests a due date for the next free quarter: no due date for now.
      await form.getByLabel('Submission due date').fill('');
      await form.getByRole('button', { name: 'Create evaluation period' }).click();
      await expect(form.getByText('Must be after the start date', { exact: true })).toBeVisible();
      await expect(form).toContainText('The end date must be after the start date');
      await expect(form).toBeVisible();
    });

    // KPI-09
    await step(
      'HR corrects the dates, asks for an HR final review and saves the period as Draft',
      async () => {
        const form = dialog(page);
        await form.getByLabel('Start date').fill(PERIOD.start);
        await form.getByLabel('End date').fill(PERIOD.end);
        await expect(form.getByText('Must be after the start date', { exact: true })).toHaveCount(
          0,
        );
        const hr = form.getByRole('switch', { name: /HR final review/ });
        if ((await hr.getAttribute('aria-checked')) !== 'true') await hr.click();
        await expect(hr).toHaveAttribute('aria-checked', 'true');
        await form.getByRole('button', { name: 'Create evaluation period' }).click();
        await expect(
          page.getByText(`Evaluation period "${PERIOD.name}" created successfully.`),
        ).toBeVisible();
        const row = periodRow(page);
        await expect(row).toContainText('Draft', { timeout: 15_000 });
        await expect(row).toContainText('HR final review');
        await expect(row).toContainText('Monthly');
      },
    );

    // KPI-11
    await step(
      'A second monthly period inside the same month is refused as an overlap',
      async () => {
        await openDialog(page, 'Add period');
        const form = dialog(page);
        await chooseInDialog(page, 'Company', COMPANY);
        await form.getByLabel('Period name').fill(`${PERIOD.name} overlap`);
        await form.getByRole('radio', { name: 'Monthly' }).click();
        await form.getByLabel('Start date').fill(PERIOD.middle);
        await form.getByLabel('End date').fill(PERIOD.end);
        await form.getByLabel('Submission due date').fill('');
        await form.getByRole('button', { name: 'Create evaluation period' }).click();
        await expect(form.getByText(`Overlaps ${PERIOD.name}`, { exact: true })).toBeVisible();
        await expect(form).toContainText("Periods of the same type can't overlap.");
        await cancelForm(page);
        await expect(rows(page).filter({ hasText: `${PERIOD.name} overlap` })).toHaveCount(0);
      },
    );

    await step('HR activates the period', async () => {
      await periodStep(page, 'Activate period');
      await confirmIn(page.getByRole('dialog').filter({ hasText: 'becomes Active' }), 'Activate');
      await expect(page.getByText(`Period "${PERIOD.name}" activated.`)).toBeVisible();
      await expect(periodRow(page)).toContainText('Active');
    });

    await step('While Active only the name and the submission due date can change', async () => {
      await editRecord(page, PERIOD.name);
      const form = dialog(page);
      await expect(form.getByText(/only its name and submission due date/)).toBeVisible();
      await expect(form.getByLabel('Start date')).toBeDisabled();
      await expect(form.getByLabel('End date')).toBeDisabled();
      await expect(form.getByRole('combobox', { name: 'Company' })).toBeDisabled();
      await expect(form.getByRole('radio', { name: 'Monthly' })).toBeDisabled();
      await expect(form.getByRole('switch', { name: /HR final review/ })).toBeDisabled();
      await expect(form.getByLabel('Period name')).toBeEnabled();
      // An Active period cannot be deleted: the form offers no Delete.
      await expect(form.getByRole('button', { name: 'Delete' })).toHaveCount(0);
      await form.getByLabel('Submission due date').fill(PERIOD.due);
      await form.getByRole('button', { name: 'Save changes' }).click();
      await expect(
        page.getByText(`Evaluation period "${PERIOD.name}" updated successfully.`),
      ).toBeVisible();
      // Wait for the re-read row: a command sends the row's rowVersion, and a stale one is a 409.
      await expect(periodRow(page)).toContainText(longDate(PERIOD.due));
    });
  },
);

test(
  'KPI-RS-03: assign KPIs → plan must total 100% → finalize names the reviewer → period closed',
  flow(
    'KPI-RS-03',
    `HR plans what ${EMPLOYEE_NAME} (${EMPLOYEE}) will be measured on in this run's period: KPIs ` +
      'copied from templates, each with a weight. Nobody plans their own scorecard, so HR cannot ' +
      'plan her own. A plan may be built up in steps (the weights may not pass 100%), but it can ' +
      'only be finalized at exactly 100%. Finalizing locks the plan and fixes the reviewer: the ' +
      `employee's manager at that moment (here Su Myat Noe herself). In reality ${EMPLOYEE_NAME} ` +
      'would now enter her results and submit them, and her manager would review them; those ' +
      'steps need her own account and are left out. HR then completes and closes the period, ' +
      'which makes it final.',
  ),
  async ({ page }) => {
    // KPI-35 rule: nobody plans their own scorecard.
    await step('HR tries to plan her own scorecard and is refused', async () => {
      await page.goto('/performance/assignments');
      await openAssignDialog(page);
      await choosePeriod(page);
      await pickEmployee(page, 'EMP002');
      await addKpi(page, 'OUTPUT-TASKS', '50');
      await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
      await expect(
        dialog(page).getByText('You cannot plan your own scorecard.').first(),
      ).toBeVisible();
      await cancelForm(page);
    });

    // KPI-13
    await step(`HR assigns two KPIs to ${EMPLOYEE} with weights 40 and 35`, async () => {
      await openAssignDialog(page);
      await choosePeriod(page);
      await pickEmployee(page, EMPLOYEE);
      await addKpi(page, 'OUTPUT-TASKS', '40');
      await addKpi(page, 'ATTENDANCE-RATE', '35');
      const total = dialog(page).getByTestId('weight-total');
      await expect(total).toHaveText('75%');
      await dialog(page).getByLabel('Weight for ATTENDANCE-RATE').fill('65');
      await expect(dialog(page).getByText('105% is more than 100%')).toBeVisible();
      await dialog(page).getByLabel('Weight for ATTENDANCE-RATE').fill('35');
      await expect(total).toHaveText('75%');
      // Below 100% the plan cannot be finalized from here either.
      await expect(
        dialog(page).getByRole('checkbox', { name: /Finalize the plans now/ }),
      ).toBeDisabled();
      await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
      await expect(
        page.getByText(`Scorecard created for ${EMPLOYEE} (${PERIOD.name}) with 2 KPIs.`),
      ).toBeVisible();
    });

    // KPI-17
    await step('At 75% the plan cannot be finalized yet', async () => {
      // The list moved to this run's period.
      // The Evaluation period select of the list toolbar shows the chosen period.
      await expect(periodSelect(page)).toContainText(`${PERIOD.name} · `);
      await page.getByRole('searchbox', { name: SEARCH_EMPLOYEE }).fill(EMPLOYEE);
      const row = rows(page).filter({ hasText: EMPLOYEE });
      await expect(row).toContainText('Planning', { timeout: 15_000 });
      await expect(row).toContainText('not 100%');
      await row
        .getByRole('link', { name: `Open the plan of ${EMPLOYEE} for ${PERIOD.name}` })
        .click();
      await expect(page).toHaveURL(/\/performance\/assignments\/\d+$/);
      await expect(page.getByTestId('plan-total')).toContainText('75%');
      await expect(page.getByRole('button', { name: 'Finalize plan' })).toBeDisabled();
      await expect(page.getByRole('status').filter({ hasText: '75% of 100%.' })).toContainText(
        '25% to go',
      );
    });

    await step('HR adds a third KPI with weight 25, bringing the plan to 100%', async () => {
      await page.getByRole('button', { name: /^Add TRAINING-DONE at/ }).click();
      const weight = page.getByLabel('Weight for TRAINING-DONE');
      await expect(weight).toBeVisible();
      await weight.fill('25');
      await weight.press('Enter');
      // The total follows once the save has answered and the plan is read again (each takes a
      // few seconds on a busy local API).
      await expect(page.getByTestId('plan-total')).toContainText('100%', { timeout: 15_000 });
      await expect(weight).toHaveValue('25');
      await expect(page.getByRole('button', { name: 'Finalize plan' })).toBeEnabled();
    });

    // KPI-19
    await step('HR finalizes the plan; the confirmation names the reviewer', async () => {
      await page.getByRole('button', { name: 'Finalize plan' }).click();
      await expect(dialog(page)).toContainText('The reviewer will be Su Myat Noe');
      await confirmIn(dialog(page), 'Finalize plan');
      await expect(
        page.getByText(`Plan finalized for ${EMPLOYEE}. The scorecard is now in Draft.`),
      ).toBeVisible();
    });

    await step('The plan is now read-only and the history records who finalized it', async () => {
      await expect(page.getByTestId('plan-status')).toHaveText('Draft');
      await expect(
        page.getByRole('status').filter({ hasText: 'The plan is locked.' }),
      ).toContainText('Plan finalized');
      await expect(page.getByTestId('plan-reviewer')).toContainText('Su Myat Noe');
      await expect(page.getByRole('button', { name: 'Finalize plan' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Edit OUTPUT-TASKS' })).toHaveCount(0);
      await expect(page.getByLabel('Weight for OUTPUT-TASKS')).toHaveCount(0);
      const history = page.getByRole('list', { name: 'Review history' });
      await expect(history).toContainText('Plan finalized');
      await expect(history).toContainText('Su Myat Noe');
    });

    await step('HR completes the period, then closes it for good', async () => {
      await openPeriods(page);
      await periodStep(page, 'Complete period');
      await confirmIn(
        page.getByRole('dialog').filter({ hasText: 'becomes Completed' }),
        'Complete',
      );
      await expect(page.getByText(`Period "${PERIOD.name}" completed.`)).toBeVisible();
      // Wait for the re-read row before the next command (it sends the row's rowVersion).
      await expect(periodRow(page)).toContainText('Completed');
      await periodStep(page, 'Close period');
      await expect(alertDialog(page)).toContainText('becomes final');
      await confirmIn(alertDialog(page), 'Close period');
      await expect(page.getByText(`Period "${PERIOD.name}" closed.`)).toBeVisible();
      await expect(periodRow(page)).toContainText('Closed');
      // Closed is final: no Edit, and the details offer no further step.
      await expect(
        page.getByRole('button', { name: `Edit ${PERIOD.name}`, exact: true }),
      ).toBeDisabled();
      await periodRow(page).click();
      await dialogFocused(page);
      for (const name of ['Edit', 'Activate period', 'Complete period', 'Close period']) {
        await expect(dialog(page).getByRole('button', { name, exact: true })).toHaveCount(0);
      }
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
    });
  },
);

test(
  'KPI-RS-04: review rules — nobody reviews their own scorecard, a return needs a reason',
  flow(
    'KPI-RS-04',
    'A scorecard is reviewed by the employee’s manager (or HR), never by the employee. Su Myat ' +
      'Noe’s own submitted scorecard is reviewed by her manager Thura Aung, so it is not in her ' +
      'review queue and, opened directly, offers her no decision. When a reviewer sends a ' +
      'scorecard back or rejects it, the employee is owed a reason: the decision is refused ' +
      'without one. These checks only look at seeded scorecards and change nothing (the return is ' +
      'cancelled before it is sent). Approving, returning with a reason and the HR final review ' +
      'need a submitted scorecard of a test employee and a second reviewer, so they are left out.',
  ),
  async ({ page }) => {
    // KPI-33
    await step('Her own submitted scorecard is not in her review queue', async () => {
      await page.goto('/performance/reviews');
      await listLoaded(page);
      await expect(rows(page).filter({ hasText: 'EMP002' })).toHaveCount(0);
    });

    let ownId = '';
    await step(
      'She sees her own scorecard under My KPIs, read-only while it waits for review',
      async () => {
        await page.goto('/performance/my-kpis');
        await listLoaded(page);
        const link = page.getByRole('link', { name: /^Open my scorecard for / }).first();
        ownId = /\/(\d+)$/.exec((await link.getAttribute('href')) ?? '')?.[1] ?? '';
        expect(ownId, 'she has a scorecard of her own').not.toBe('');
      },
    );

    await step('Opened in the review screen, her own scorecard offers no decision', async () => {
      await page.goto(`/performance/reviews/${ownId}`);
      await loaded(page);
      await expect(page.getByTestId('review-note')).toContainText(
        'This is your own scorecard: nobody reviews their own.',
        { timeout: 15_000 },
      );
      for (const name of ['Start review', 'Approve', 'Return for revision', 'Return', 'Reject']) {
        await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
      }
    });

    // KPI-30
    await step(
      'Returning a scorecard of her team without a reason is refused (then cancelled)',
      async () => {
        await page.goto('/performance/reviews');
        await listLoaded(page);
        // A scorecard at the manager stage (the HR stage has its own "Return").
        await rows(page)
          .filter({ hasText: /Submitted|Resubmitted|Under review/ })
          .first()
          .getByRole('link')
          .click();
        await expect(page).toHaveURL(/\/performance\/reviews\/\d+$/);
        await loaded(page);
        const status = page.getByTestId('scorecard-status');
        const before = (await status.innerText()).trim();
        await page.getByRole('button', { name: 'Return for revision', exact: true }).click();
        await dialogFocused(page);
        const decision = dialog(page);
        await decision.getByRole('button', { name: 'Return for revision', exact: true }).click();
        await expect(decision.getByText(/Say what should change so .+ can fix it\./)).toBeVisible();
        await decision.getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
        await expect(status).toHaveText(before);
      },
    );
  },
);

test(
  'KPI-RS-05: rating bands, dashboard and reports',
  flow(
    'KPI-RS-05',
    'The overall score of a scorecard earns a label from the rating bands (for example 75 and ' +
      'above is "Exceeds Expectations"). Two bands cannot start at the same score, or one score ' +
      'would earn two labels. HR follows the results on the KPI dashboard (My performance, My ' +
      'team, HR overview) and in the reports. Nothing is changed: the duplicate band is refused ' +
      'and the screens are only read.',
  ),
  async ({ page }) => {
    await step('The bands are listed from the highest minimum score down', async () => {
      await page.goto('/performance/rating-bands');
      await listLoaded(page);
      await expect(rows(page).filter({ hasText: 'Exceeds Expectations' })).toContainText('75');
      // The first cell of a row starts with the band's minimum score.
      const minimums = (await rows(page).locator('td:first-child').allInnerTexts()).map((t) =>
        Number.parseFloat(t),
      );
      expect(minimums.length).toBeGreaterThan(1);
      expect(minimums).toEqual([...minimums].sort((a, b) => b - a));
    });

    await step(
      'A new band that starts at the same score as an existing one is refused',
      async () => {
        await openDialog(page, 'Add band');
        await dialog(page).getByLabel('Label').fill(`RS duplicate band ${RUN_ID}`);
        await dialog(page).getByLabel('Minimum score').fill('75');
        await dialog(page).getByRole('button', { name: 'Create band' }).click();
        await expect(
          dialog(page)
            .getByText(/already starts at 75/)
            .first(),
        ).toBeVisible();
        await cancelForm(page);
        await expect(rows(page).filter({ hasText: RUN_ID })).toHaveCount(0);
      },
    );

    // KPI-38
    await step('HR opens the KPI dashboard with its three views', async () => {
      await page.goto('/performance/dashboard');
      await loaded(page);
      await expect(page.getByRole('heading', { name: 'KPI dashboard', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab')).toHaveText(['My performance', 'My team', 'HR overview']);
      for (const tab of ['My performance', 'My team', 'HR overview']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
        await loaded(page);
      }
    });

    // KPI-41
    await step('HR opens the KPI reports', async () => {
      await page.goto('/performance/reports');
      await loaded(page);
      await expect(page.getByRole('heading', { name: 'KPI reports', level: 1 })).toBeVisible();
    });
  },
);

// ---- KPI-RS-06 to 09: helpers ----------------------------------------------------------------

/**
 * A Quarterly period around this run's month (the month of KPI-RS-02's Monthly period). Only
 * periods of the same type and company may not overlap, so a quarter may hold a month; no other
 * Quarterly period is that far in the future.
 */
function runQuarter(label: string) {
  const pad = (v: number) => String(v).padStart(2, '0');
  const year = Number(PERIOD.start.slice(0, 4));
  const lastMonth = (Math.floor((Number(PERIOD.start.slice(5, 7)) - 1) / 3) + 1) * 3;
  const lastDay = new Date(Date.UTC(year, lastMonth, 0)).getUTCDate();
  return {
    name: `RS ${year} Q${lastMonth / 3}${label} ${RUN_ID}`,
    start: `${year}-${pad(lastMonth - 2)}-01`,
    end: `${year}-${pad(lastMonth)}-${pad(lastDay)}`,
  };
}
/** KPI-RS-07's quarter (created for two companies, then deleted). */
const QUARTER = runQuarter('');
/** KPI-RS-08's quarter, the Draft period of its plan (deleted at the end). */
const PLAN_QUARTER = runQuarter(' plan');
const LOGISTICS = 'APEX Logistics';
/** A current employee of APEX Logistics, not of the periods' company. */
const OTHER_COMPANY_EMPLOYEE = 'EMP012';
/** Terminated: the employee pickers list current employees only. */
const FORMER_EMPLOYEE = 'EMP044';

type Quarter = ReturnType<typeof runQuarter>;

/** Fills the period form for a Quarterly period, without a submission due date. */
async function fillQuarter(page: Page, quarter: Quarter, company: string) {
  const form = dialog(page);
  await chooseInDialog(page, 'Company', company);
  await form.getByLabel('Period name').fill(quarter.name);
  await form.getByRole('radio', { name: 'Quarterly' }).click();
  await form.getByLabel('Start date').fill(quarter.start);
  await form.getByLabel('End date').fill(quarter.end);
  await form.getByLabel('Submission due date').fill('');
}

/**
 * Shows the periods of one company (the list shows one company at a time). The Company select
 * is in the Filter drawer.
 */
async function showCompany(page: Page, company: string) {
  await chooseFilter(page, 'Company', company);
}

/** Deletes a Draft period from its form, after the confirmation. */
async function deletePeriod(page: Page, name: string) {
  await expect(rows(page).filter({ hasText: name })).toContainText('Draft', { timeout: 15_000 });
  await editRecord(page, name);
  await deleteFromForm(page);
  await expect(page.getByText(`Evaluation period "${name}" deleted.`)).toBeVisible();
  await expect(rows(page).filter({ hasText: name })).toHaveCount(0);
}

/** Chooses the period chip of the assign dialog by its name. */
async function choosePeriodNamed(page: Page, name: string) {
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}`) })
    .click();
}

/**
 * Calls the API from inside the signed-in app (session cookie and anti-forgery token of the
 * browser). Used only by KPI-RS-09, to show that the server itself refuses what the screens do
 * not offer; every business action of the other tests goes through the screens.
 */
async function callApi<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T; text: string }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const response = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json', 'X-XSRF-TOKEN': xsrf },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return {
        status: response.status,
        json: (response.ok && text ? JSON.parse(text) : null) as never,
        text,
      };
    },
    { method, path, body },
  );
}

interface ApiRow {
  id: number;
  name?: string;
  code?: string;
  status?: string;
  employeeCode?: string;
  rowVersion: string;
}
interface PeriodRow extends ApiRow {
  companyId: number;
  name: string;
  periodType: string;
  startDate: string;
  endDate: string;
  submissionDueDate: string | null;
  requiresHrReview: boolean;
  status: string;
}

/**
 * Safety net after a failed test: deletes the run's Planning scorecards (in its Draft or Active
 * periods), its templates and categories, then its Draft periods. Active, Completed and Closed
 * periods and finalized plans cannot be deleted; a refused delete is reported.
 */
async function cleanUp(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const left: string[] = [];
  const list = async (path: string, params: Record<string, string | number>) => {
    const response = await api.get(path, { params: { pageIndex: 0, pageSize: 200, ...params } });
    return response.ok() ? ((await response.json()) as { items: ApiRow[] }).items : [];
  };
  const remove = async (path: string, row: ApiRow, label: string) => {
    const response = await api.delete(`${path}/${row.id}`, {
      data: { rowVersion: row.rowVersion },
      headers,
    });
    if (!response.ok()) left.push(`${label} #${row.id} (${response.status()})`);
  };
  const periods = await list('/api/kpi/periods/query', { search: RUN_ID });
  for (const period of periods.filter((p) => p.status === 'Draft' || p.status === 'Active')) {
    for (const card of await list('/api/kpi/scorecards/query', { periodId: period.id })) {
      if (card.status === 'Planning') {
        await remove('/api/kpi/scorecards', card, `scorecard of ${card.employeeCode}`);
      }
    }
  }
  for (const template of await list('/api/kpi/templates/query', { search: RUN_ID })) {
    await remove('/api/kpi/templates', template, `template ${template.code}`);
  }
  for (const category of await list('/api/kpi/categories/query', { search: RUN_ID })) {
    await remove('/api/kpi/categories', category, `category ${category.code}`);
  }
  for (const period of periods.filter((p) => p.status === 'Draft')) {
    await remove('/api/kpi/periods', period, `period "${period.name}"`);
  }
  return left;
}

test.afterAll(async ({ playwright }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  const api = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: SESSION_FILE,
  });
  const left = await cleanUp(api);
  await api.dispose();
  if (left.length) console.warn(`KPI records of ${RUN_ID} left behind:`, left);
});

// ---- KPI-RS-06 to 09: tests ------------------------------------------------------------------

test(
  'KPI-RS-06: a category in Myanmar text — unique name, locked code, deactivate, stale screen, delete',
  flow(
    'KPI-RS-06',
    'HR keeps the KPI categories that group the KPI definitions. A category name may be written ' +
      'in Myanmar and must come back exactly as typed. Two categories cannot share a name, and ' +
      'the code is fixed once the category exists, because KPIs and reports refer to it. A ' +
      'category that is no longer needed is deactivated (no new KPI can join it), and one that ' +
      'nothing uses can be deleted after a confirmation. When two HR people edit the same ' +
      'category, the one who saves on an out-of-date screen is told to reload instead of ' +
      'silently overwriting the other change (KPI-01, KPI-02, KPI-08).',
  ),
  async ({ page }) => {
    test.slow();
    const code = `${RUN_ID}-MM`;
    const name = `RS ထုတ်လုပ်မှု စွမ်းရည် ${RUN_ID}`;
    const description = 'Fictional category for a test run.';

    // KPI-01, KPI-08
    await step(`HR creates the category ${code} with a Myanmar name`, async () => {
      await page.goto('/performance/categories');
      await openDialog(page, 'Add category');
      await dialog(page).getByLabel('Category name').fill(name);
      await dialog(page).getByLabel('Code').fill(code);
      await dialog(page).getByRole('button', { name: 'Create category' }).click();
      await expect(page.getByText(`Category "${name}" created successfully.`)).toBeVisible();
      const row = await findOne(page, SEARCH_CODE_NAME, code);
      await expect(row).toContainText(name);
      await expect(row).toContainText('Active');
    });

    // KPI-02
    await step('A second category with the same name is refused', async () => {
      await openDialog(page, 'Add category');
      await dialog(page).getByLabel('Category name').fill(name);
      await dialog(page).getByLabel('Code').fill(`${RUN_ID}-M2`);
      await dialog(page).getByRole('button', { name: 'Create category' }).click();
      await expect(
        dialog(page).getByText('A category with this name already exists'),
      ).toBeVisible();
      await cancelForm(page);
    });

    await step('The form shows the Myanmar name unchanged and the code locked', async () => {
      await findOne(page, SEARCH_CODE_NAME, code);
      await editRecord(page, name);
      await expect(dialog(page).getByLabel('Category name')).toHaveValue(name);
      await expect(dialog(page).getByLabel('Code')).toBeDisabled();
      await expect(dialog(page).getByLabel('Code')).toHaveValue(code);
      await dialog(page).getByLabel('Description').fill(description);
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(`Category "${name}" updated successfully.`)).toBeVisible();
    });

    const other = await page.context().newPage();
    await step('A second HR screen opens the same category for editing', async () => {
      await blockWebFonts(other);
      await other.goto('/performance/categories');
      await listLoaded(other);
      await expect(await findOne(other, SEARCH_CODE_NAME, code)).toContainText('Active');
      await editRecord(other, name);
      await expect(dialog(other).getByLabel('Description')).toHaveValue(description);
    });

    // KPI-01 (deactivate)
    await step('On the first screen HR deactivates the category', async () => {
      await page.bringToFront();
      await editRecord(page, name);
      // The form holds the re-read row: the description of the first edit.
      await expect(dialog(page).getByLabel('Description')).toHaveValue(description);
      await dialog(page).getByRole('switch', { name: 'Active' }).click();
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(`Category "${name}" updated and deactivated.`)).toBeVisible();
      await expect(rows(page).first()).toContainText('Inactive', { timeout: 15_000 });
    });

    await step('Saving on the out-of-date screen is refused: reload first', async () => {
      await other.bringToFront();
      const form = dialog(other);
      await form.getByLabel('Description').fill('Changed on an out-of-date screen.');
      await form.getByRole('button', { name: 'Save changes' }).click();
      await expect(form.getByRole('alert')).toContainText('changed or deleted by someone else');
      await cancelForm(other);
      await other.close();
    });

    // KPI-01 (delete)
    await step('HR deletes the unused category after confirming', async () => {
      await page.bringToFront();
      await page.reload();
      // The out-of-date save changed nothing: still inactive, with the first description.
      await expect(await findOne(page, SEARCH_CODE_NAME, code)).toContainText('Inactive');
      await editRecord(page, name);
      await expect(dialog(page).getByLabel('Description')).toHaveValue(description);
      await dialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(alertDialog(page)).toContainText(`"${name}" will be permanently removed.`);
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Category "${name}" deleted.`)).toBeVisible();
      await page.getByRole('searchbox', { name: SEARCH_CODE_NAME }).fill(RUN_ID);
      await expect(rows(page).filter({ hasText: code })).toHaveCount(0, { timeout: 15_000 });
    });
  },
);

test(
  'KPI-RS-07: periods — another type or another company may overlap, a Draft period is deleted',
  flow(
    'KPI-RS-07',
    'Two periods of the same type in the same company must not overlap, but the rule stops ' +
      'there: a quarterly review may run over the same months as a monthly one, and each company ' +
      'plans its own periods, so the same quarter (even with the same name) is accepted for ' +
      'another company. Within one company a period name is unique. A period that is still Draft ' +
      'was never used and can be deleted after a confirmation (KPI-09, KPI-11).',
  ),
  async ({ page }) => {
    await openPeriods(page);

    // KPI-11: another type
    await step(
      `HR adds ${QUARTER.name}, a Quarterly period over the month of the Monthly one`,
      async () => {
        await openDialog(page, 'Add period');
        await fillQuarter(page, QUARTER, COMPANY);
        await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
        await expect(
          page.getByText(`Evaluation period "${QUARTER.name}" created successfully.`),
        ).toBeVisible();
        const row = rows(page).filter({ hasText: QUARTER.name });
        await expect(row).toContainText('Draft', { timeout: 15_000 });
        await expect(row).toContainText('Quarterly');
      },
    );

    await step('The same name and quarter again in the same company are refused', async () => {
      await openDialog(page, 'Add period');
      await fillQuarter(page, QUARTER, COMPANY);
      await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
      const form = dialog(page);
      await expect(
        form.getByText(`${QUARTER.name} already exists in ${COMPANY}`).first(),
      ).toBeVisible();
      await expect(form.getByText(`Overlaps ${QUARTER.name}`, { exact: true })).toBeVisible();
    });

    // KPI-11: another company
    await step(`For ${LOGISTICS} the same name and quarter are accepted`, async () => {
      await fillQuarter(page, QUARTER, LOGISTICS);
      const form = dialog(page);
      await expect(form.getByText(`Overlaps ${QUARTER.name}`, { exact: true })).toHaveCount(0);
      await expect(form.getByText(`${QUARTER.name} already exists`)).toHaveCount(0);
      await form.getByRole('button', { name: 'Create evaluation period' }).click();
      await expect(
        page.getByText(`Evaluation period "${QUARTER.name}" created successfully.`),
      ).toBeVisible();
      await expect(dialog(page)).toHaveCount(0);
    });

    // KPI-09 (a Draft period is deleted)
    await step(`HR deletes the ${LOGISTICS} period after confirming`, async () => {
      await showCompany(page, LOGISTICS);
      await deletePeriod(page, QUARTER.name);
    });

    await step(`HR deletes the ${COMPANY} period after confirming`, async () => {
      await showCompany(page, COMPANY);
      await deletePeriod(page, QUARTER.name);
    });
  },
);

test(
  'KPI-RS-08: a plan in a Draft quarter — edges of the rules, in-use records protected, all deleted',
  flow(
    'KPI-RS-08',
    'HR prepares a quarter while it is still Draft. A new KPI definition accepts a default ' +
      'weight above 0 and up to 100 and a cap from 1% to 500%, nothing outside. KPIs are assigned ' +
      "only to current employees of the period's company: a former employee is not offered and " +
      `an employee of ${LOGISTICS} is refused. ${EMPLOYEE_NAME} (${EMPLOYEE}) gets two KPIs; ` +
      'assigning to her again adds to the same plan and does not offer the KPIs already on it. ' +
      'The plan can only be finalized at exactly 100%: 99.99% is not enough and 100.01% is ' +
      'refused. Assigning copies the definition, so a later change of the template (here its ' +
      'target) does not reach the plan, only new assignments. While the plan uses them, the ' +
      'template and the period cannot be deleted. HR then removes a KPI and deletes the plan, ' +
      'the template and the period, each after a confirmation (KPI-06, KPI-13, KPI-14, KPI-16, ' +
      'KPI-18, KPI-20).',
  ),
  async ({ page }) => {
    test.slow();
    const code = `${RUN_ID}-T`;
    const name = `RS plan KPI ${RUN_ID}`;
    const ownItem = () => page.locator('tbody tr').filter({ hasText: code });
    let planUrl = '';

    await step(`HR adds the Draft quarter ${PLAN_QUARTER.name} (set-up)`, async () => {
      await openPeriods(page);
      await openDialog(page, 'Add period');
      await fillQuarter(page, PLAN_QUARTER, COMPANY);
      await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
      await expect(
        page.getByText(`Evaluation period "${PLAN_QUARTER.name}" created successfully.`),
      ).toBeVisible();
      await expect(rows(page).filter({ hasText: PLAN_QUARTER.name })).toContainText('Draft');
    });

    // KPI-06
    await step(
      `HR defines ${code}: weight 0 or 100.01 and cap 0.99 or 500.01 are refused`,
      async () => {
        await page.goto('/performance/templates');
        await openDialog(page, 'Add template');
        const form = dialog(page);
        await form.getByLabel('KPI name').fill(name);
        await form.getByLabel('Code').fill(code);
        await chooseInDialog(page, 'Category', 'Productivity');
        await form.getByRole('radio', { name: /^Percent, capped/ }).click();
        await form.getByLabel('Default target').fill('100');
        for (const [weight, cap] of [
          ['0', '0.99'],
          ['100.01', '500.01'],
        ]) {
          await form.getByLabel('Default weight').fill(weight);
          await form.getByLabel('Achievement cap').fill(cap);
          await form.getByRole('button', { name: 'Create template' }).click();
          await expect(form.getByText('Fix before saving')).toBeVisible();
          await expect(form.getByText('Above 0 and up to 100').first()).toBeVisible();
          await expect(form.getByText(/between 1 and 500/i).first()).toBeVisible();
        }
      },
    );

    await step('A weight of exactly 100 and a cap of exactly 500 are accepted', async () => {
      const form = dialog(page);
      await form.getByLabel('Default weight').fill('100');
      await form.getByLabel('Achievement cap').fill('500');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(
        page.getByText(`Template "${code} ${name}" created successfully.`),
      ).toBeVisible();
      await expect(await findOne(page, SEARCH_CODE_NAME, code)).toContainText('Capped at 500%');
    });

    // KPI-16
    await step(
      `A former employee is not offered; ${OTHER_COMPANY_EMPLOYEE} of ${LOGISTICS} is refused`,
      async () => {
        await page.goto('/performance/assignments');
        await openAssignDialog(page);
        await choosePeriodNamed(page, PLAN_QUARTER.name);
        // A found employee first, so "No employee found" is the answer to the next search.
        await pickEmployee(page, EMPLOYEE);
        await dialog(page)
          .getByRole('combobox', { name: 'Employee', exact: true })
          .fill(FORMER_EMPLOYEE);
        await expect(page.getByRole('option')).toHaveText(['No employee found'], {
          timeout: 15_000,
        });
        await pickEmployee(page, OTHER_COMPANY_EMPLOYEE);
        await addKpi(page, 'OUTPUT-TASKS', '40');
        await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
        await expect(
          dialog(page)
            .getByText(
              `Employee ${OTHER_COMPANY_EMPLOYEE} does not belong to the company of period ` +
                `"${PLAN_QUARTER.name}".`,
            )
            .first(),
        ).toBeVisible();
        await cancelForm(page);
      },
    );

    // KPI-13
    await step(`HR assigns OUTPUT-TASKS (40) and ${code} (59.99) to ${EMPLOYEE}`, async () => {
      await openAssignDialog(page);
      await choosePeriodNamed(page, PLAN_QUARTER.name);
      await pickEmployee(page, EMPLOYEE);
      await addKpi(page, 'OUTPUT-TASKS', '40');
      await addKpi(page, code, '59.99');
      await expect(dialog(page).getByTestId('weight-total')).toHaveText('99.99%');
      await expect(
        dialog(page).getByRole('checkbox', { name: /Finalize the plans now/ }),
      ).toBeDisabled();
      await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
      await expect(
        page.getByText(`Scorecard created for ${EMPLOYEE} (${PLAN_QUARTER.name}) with 2 KPIs.`),
      ).toBeVisible();
    });

    // KPI-14
    await step('Assigning to her again adds to the same plan, without the KPIs on it', async () => {
      await openAssignDialog(page);
      await choosePeriodNamed(page, PLAN_QUARTER.name);
      await pickEmployee(page, EMPLOYEE);
      await expect(dialog(page)).toContainText(`'s Planning scorecard in ${PLAN_QUARTER.name}`);
      await expect(
        dialog(page).getByRole('button', { name: /^Add ATTENDANCE-RATE ·/ }),
      ).toBeVisible();
      await expect(dialog(page).getByRole('button', { name: /^Add OUTPUT-TASKS ·/ })).toHaveCount(
        0,
      );
      await expect(
        dialog(page).getByRole('button', { name: new RegExp(`^Add ${code} ·`) }),
      ).toHaveCount(0);
      await cancelForm(page);
    });

    // KPI-18
    await step('At 99.99% the plan cannot be finalized, and 100.01% is refused', async () => {
      // The Evaluation period select of the list toolbar shows the chosen period.
      await expect(periodSelect(page)).toContainText(`${PLAN_QUARTER.name} · `);
      await page.getByRole('searchbox', { name: SEARCH_EMPLOYEE }).fill(EMPLOYEE);
      const row = rows(page).filter({ hasText: EMPLOYEE });
      await expect(row).toContainText('Planning', { timeout: 15_000 });
      await row
        .getByRole('link', { name: `Open the plan of ${EMPLOYEE} for ${PLAN_QUARTER.name}` })
        .click();
      await expect(page).toHaveURL(/\/performance\/assignments\/\d+$/);
      planUrl = page.url();
      await expect(page.getByTestId('plan-total')).toContainText('99.99%');
      await expect(page.getByRole('button', { name: 'Finalize plan' })).toBeDisabled();
      await expect(page.getByRole('status').filter({ hasText: '99.99% of 100%.' })).toContainText(
        '0.01% to go',
      );
      const weight = page.getByLabel(`Weight for ${code}`);
      await weight.fill('60.01');
      await weight.press('Enter');
      await expect(
        page.getByText('The KPI weights would add up to 100.01%; they cannot exceed 100%.'),
      ).toBeVisible();
      await expect(weight).toHaveValue('59.99');
      await expect(page.getByTestId('plan-total')).toContainText('99.99%');
    });

    await step('At exactly 100% the plan can be finalized (it is left in Planning)', async () => {
      const weight = page.getByLabel(`Weight for ${code}`);
      await weight.fill('60');
      await weight.press('Enter');
      await expect(page.getByText(`${name} weight set to 60%.`)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('plan-total')).toContainText('100%', { timeout: 15_000 });
      await expect(weight).toHaveValue('60');
      await expect(page.getByRole('button', { name: 'Finalize plan' })).toBeEnabled();
    });

    // KPI-20, KPI-06 (the lower edges)
    await step(`HR changes ${code}: target 250, weight 0.01 and cap 1 (the lowest)`, async () => {
      await page.goto('/performance/templates');
      await findOne(page, SEARCH_CODE_NAME, code);
      await editRecord(page, name);
      const form = dialog(page);
      await form.getByLabel('Default target').fill('250');
      await form.getByLabel('Default weight').fill('0.01');
      await form.getByLabel('Achievement cap').fill('1');
      await form.getByRole('button', { name: 'Save changes' }).click();
      await expect(
        page.getByText(`Template "${code} ${name}" updated successfully.`),
      ).toBeVisible();
      await expect(rows(page).filter({ hasText: code })).toContainText('Capped at 1%', {
        timeout: 15_000,
      });
    });

    await step('The plan keeps its own copy: target 100, weight 60', async () => {
      await page.goto(planUrl);
      await loaded(page);
      const target = ownItem().locator('td').nth(1);
      await expect(target).toContainText('100', { timeout: 15_000 });
      await expect(target).not.toContainText('250');
      await expect(page.getByLabel(`Weight for ${code}`)).toHaveValue('60');
      await expect(page.getByTestId('plan-total')).toContainText('100%');
    });

    await step('A new assignment of the template starts at the new target 250', async () => {
      await page.goto('/performance/assignments');
      await openAssignDialog(page);
      await choosePeriodNamed(page, PLAN_QUARTER.name);
      await pickEmployee(page, 'EMP007');
      await dialog(page)
        .getByRole('button', { name: new RegExp(`^Add ${code} ·`) })
        .click();
      await expect(dialog(page).locator(`li[data-kpi="${code}"]`)).toContainText('target 250');
      await cancelForm(page);
    });

    await step(
      'While the plan uses them, the template and the period cannot be deleted',
      async () => {
        await page.goto('/performance/templates');
        await findOne(page, SEARCH_CODE_NAME, code);
        await editRecord(page, name);
        await deleteFromForm(page);
        await expect(dialog(page).getByRole('alert')).toContainText(
          /cannot be deleted because it is used by 1 assigned KPI/,
        );
        await cancelForm(page);

        await openPeriods(page);
        await editRecord(page, PLAN_QUARTER.name);
        await deleteFromForm(page);
        await expect(dialog(page).getByRole('alert')).toContainText(
          /cannot be deleted because it is used by 1 scorecard/,
        );
        await cancelForm(page);
      },
    );

    await step(`HR removes ${code} from the plan, then deletes the plan`, async () => {
      await page.goto(planUrl);
      await loaded(page);
      await page.getByRole('button', { name: `Remove ${code}`, exact: true }).click();
      await expect(alertDialog(page)).toContainText('will be removed from the plan');
      await alertDialog(page).getByRole('button', { name: 'Remove' }).click();
      await expect(page.getByText(`${code} removed from the plan.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByTestId('plan-total')).toContainText('40%', { timeout: 15_000 });
      await expect(ownItem()).toHaveCount(0);

      await page.getByRole('button', { name: 'Delete scorecard' }).click();
      await expect(alertDialog(page)).toContainText('permanently removed');
      await alertDialog(page).getByRole('button', { name: 'Delete scorecard' }).click();
      await expect(page.getByText(`Scorecard of ${EMPLOYEE} deleted.`)).toBeVisible();
      await expect(page).toHaveURL(/\/performance\/assignments$/);
    });

    await step('HR deletes the template and the period, now unused', async () => {
      await page.goto('/performance/templates');
      await findOne(page, SEARCH_CODE_NAME, code);
      await editRecord(page, name);
      await deleteFromForm(page);
      await expect(page.getByText(`Template "${name}" deleted.`)).toBeVisible();

      await openPeriods(page);
      await deletePeriod(page, PLAN_QUARTER.name);
    });
  },
);

test(
  'KPI-RS-09: the server refuses what the screens do not offer — Closed period, Draft approval, own review',
  flow(
    'KPI-RS-09',
    'The screens hide the steps a user may not take, but the server must refuse them too, for a ' +
      'request sent another way. A Closed period is final: renaming it is refused (KPI-12). A ' +
      'scorecard is approved only after the employee submitted it: approving a Draft one is ' +
      'refused (KPI-36). Nobody reviews their own scorecard: Su Myat Noe approving her own is ' +
      'refused (KPI-33). The requests use the Closed period of KPI-RS-03 (or of the latest ' +
      `earlier run) with its ${EMPLOYEE} scorecard, and her own scorecard; every one is refused, ` +
      'so nothing changes.',
  ),
  async ({ page }) => {
    await openPeriods(page);

    let period: PeriodRow | undefined;
    let card: ApiRow | undefined;
    await step('Find a Closed test period and its finalized plan (look-up)', async () => {
      const closed = await callApi<{ items: PeriodRow[] }>(
        page,
        'GET',
        '/api/kpi/periods/query?search=RS&status=Closed&pageIndex=0&pageSize=200',
      );
      expect(closed.status).toBe(200);
      const tests = closed.json.items
        .filter((p) => /^RS \d{4}-\d{2} RS-/.test(p.name))
        .sort((a, b) => b.id - a.id);
      period = tests.find((p) => p.name === PERIOD.name) ?? tests[0];
      expect(period, 'a Closed period of KPI-RS-03').toBeDefined();
      const cards = await callApi<{ items: ApiRow[] }>(
        page,
        'GET',
        `/api/kpi/scorecards/query?periodId=${period!.id}&pageIndex=0&pageSize=50`,
      );
      card = cards.json.items.find((c) => c.employeeCode === EMPLOYEE);
      expect(card, `the ${EMPLOYEE} scorecard of ${period!.name}`).toBeDefined();
      expect(card!.status).toBe('Draft');
    });

    // KPI-12
    await step('Renaming the Closed period is refused (409)', async () => {
      const p = period!;
      const answer = await callApi(page, 'PUT', `/api/kpi/periods/${p.id}`, {
        companyId: p.companyId,
        name: `${p.name} renamed`,
        periodType: p.periodType,
        startDate: p.startDate,
        endDate: p.endDate,
        submissionDueDate: p.submissionDueDate,
        requiresHrReview: p.requiresHrReview,
        rowVersion: p.rowVersion,
      });
      expect(answer.status).toBe(409);
      expect(answer.text).toContain('is Closed and can no longer be changed.');
    });

    // KPI-36
    await step(`Approving the Draft scorecard of ${EMPLOYEE} is refused (409)`, async () => {
      const answer = await callApi(page, 'POST', `/api/kpi/scorecards/${card!.id}/approve`, {
        rowVersion: card!.rowVersion,
        comment: `${RUN_ID} fictional approval that must be refused`,
      });
      expect(answer.status).toBe(409);
      expect(answer.text).toContain(
        'The scorecard is Draft; only a Submitted, Resubmitted or Under Review scorecard can be approved.',
      );
    });

    // KPI-33
    await step('Approving her own scorecard is refused (409)', async () => {
      const mine = await callApi<{ items: ApiRow[] }>(
        page,
        'GET',
        '/api/kpi/my-scorecards?pageIndex=0&pageSize=50',
      );
      expect(mine.status).toBe(200);
      const ownCard = mine.json.items[0];
      expect(ownCard, 'she has a scorecard of her own').toBeDefined();
      const answer = await callApi(page, 'POST', `/api/kpi/scorecards/${ownCard.id}/approve`, {
        rowVersion: ownCard.rowVersion,
        comment: `${RUN_ID} fictional approval that must be refused`,
      });
      expect(answer.status).toBe(409);
      expect(answer.text).toContain('You cannot review your own scorecard.');
      const after = await callApi<ApiRow>(page, 'GET', `/api/kpi/scorecards/${ownCard.id}`);
      expect(after.json.status).toBe(ownCard.status);
    });

    await step('Nothing changed: the period and the plan are as they were', async () => {
      const p = await callApi<PeriodRow>(page, 'GET', `/api/kpi/periods/${period!.id}`);
      expect(p.json.name).toBe(period!.name);
      expect(p.json.status).toBe('Closed');
      const c = await callApi<ApiRow>(page, 'GET', `/api/kpi/scorecards/${card!.id}`);
      expect(c.json.status).toBe('Draft');
    });
  },
);
