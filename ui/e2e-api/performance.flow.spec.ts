import { expect, Locator, Page, test } from '@playwright/test';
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
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';

/**
 * KPI / performance flows on the real system (UI → API → local database), signed in as Su Myat
 * Noe (EMP002, HR Administrator). She owns the KPI setup and plans scorecards for others. Her
 * records carry the run id (RS-...) in their codes and names; the seeded categories, templates,
 * periods and scorecards are only read, never changed.
 *
 * One account cannot play every part of the review cycle: the employee enters and submits his own
 * results, his manager reviews them and a second HR person gives the final review. Those steps are
 * named in the flow text and left out; the rules that stop one person from doing them alone are
 * checked instead.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 17 (KPI-..) where one exists.
 */

const SEARCH_CODE_NAME = /Search by code or name/;
const SEARCH_PERIOD = /Search by period name/;
const SEARCH_EMPLOYEE = /Search by employee code or name/;
const COMPANY = 'APEX Technologies';
/** Reports to EMP002 Su Myat Noe, so she becomes the reviewer when the plan is finalized. */
const EMPLOYEE = 'EMP006';
const EMPLOYEE_NAME = 'Hnin Ei Phyu';

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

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
 * minute apart get different months.
 */
function runMonth() {
  const n = Math.floor(Date.now() / 60_000) % 720;
  const year = 2040 + Math.floor(n / 12);
  const month = (n % 12) + 1;
  const pad = (v: number) => String(v).padStart(2, '0');
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    name: `RS ${year}-${pad(month)} ${RUN_ID}`,
    start: `${year}-${pad(month)}-01`,
    middle: `${year}-${pad(month)}-15`,
    end: `${year}-${pad(month)}-${pad(last)}`,
  };
}
const PERIOD = runMonth();

/** Picks an employee in the searchable picker of an assign dialog. */
async function pickEmployee(page: Page, code: string) {
  const input = dialog(page).getByLabel('Employee', { exact: true });
  await input.fill(code);
  const options = page.getByRole('option');
  await expect(options).toHaveText([new RegExp(`^\\s*${code} ·`)], { timeout: 15_000 });
  await options.first().click();
  await expect(input).toHaveValue(new RegExp(`^${code} ·`));
}

/** Adds a KPI row from the "Add a KPI" picker of an assign dialog and sets its weight. */
async function addKpi(page: Page, code: string, weight: string) {
  await openSelect(dialog(page).getByRole('combobox', { name: 'Add a KPI' }));
  await page.getByRole('option', { name: new RegExp(`^${code} ·`) }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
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

test(
  'KPI-RS-01: categories and templates — the rules of a KPI definition, protected while in use',
  flow(
    'KPI-RS-01',
    'HR sets up what can be measured. A category groups KPI definitions (templates); each code ' +
      'is unique. A template says how a result becomes a score: a "lower is better" KPI (such as ' +
      'defects) must have a maximum achievement, because a result of 0 would otherwise score ' +
      'without limit, and a capped KPI needs that cap. A category that templates use cannot be ' +
      'deleted, so no KPI loses its group. When the definitions are no longer needed, HR deletes ' +
      'the template and then the category.',
  ),
  async ({ page }) => {
    const categoryCode = RUN_ID;
    const categoryName = `RS Test Quality ${RUN_ID}`;
    const salesCode = `${RUN_ID}-SAL`;
    const defectCode = `${RUN_ID}-DEF`;

    // KPI-01
    await step(`HR creates the category ${categoryCode}`, async () => {
      await page.goto('/performance/categories');
      await openDialog(page, 'Add category');
      await dialog(page).getByLabel('Code').fill(categoryCode);
      await dialog(page).getByLabel('Category name').fill(categoryName);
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
      await dialog(page).getByLabel('Code').fill(categoryCode);
      await dialog(page).getByLabel('Category name').fill(`${categoryName} two`);
      await dialog(page).getByRole('button', { name: 'Create category' }).click();
      await expect(dialog(page).getByText(`${categoryCode} is already used`)).toBeVisible();
      await cancelForm(page);
    });

    // KPI-04 / KPI-05 (a, d)
    await step(`HR defines ${salesCode}: higher is better, capped at 120%`, async () => {
      await page.goto('/performance/templates');
      await openDialog(page, 'Add template');
      const form = dialog(page);
      await form.getByLabel('Code').fill(salesCode);
      await form.getByLabel('KPI name').fill(`RS test sales ${RUN_ID}`);
      await chooseInDialog(page, 'Category', categoryName);
      await chooseInDialog(page, 'Scoring method', 'Capped Percentage');
      await form.getByLabel('Default weight (%)').fill('40');
      await form.getByLabel('Default target').fill('0');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(
        form.getByText('The target must be greater than 0 for this direction.'),
      ).toBeVisible();
      await expect(form.getByText('Capped Percentage needs a maximum achievement.')).toBeVisible();
      await form.getByLabel('Default target').fill('100');
      await form.getByLabel('Maximum achievement (%)').fill('120');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(
        page.getByText(`Template "${salesCode} RS test sales ${RUN_ID}" created successfully.`),
      ).toBeVisible();
    });

    // KPI-05 (f)
    await step(`HR defines ${defectCode}: lower is better needs a cap`, async () => {
      await openDialog(page, 'Add template');
      const form = dialog(page);
      await form.getByLabel('Code').fill(defectCode);
      await form.getByLabel('KPI name').fill(`RS test defects ${RUN_ID}`);
      await chooseInDialog(page, 'Category', categoryName);
      await chooseInDialog(page, 'Direction', 'Lower Is Better');
      await form.getByLabel('Default target').fill('5');
      await form.getByLabel('Default weight (%)').fill('30');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(form.getByText(/Lower is better needs a maximum achievement/)).toBeVisible();
      await chooseInDialog(page, 'Scoring method', 'Capped Percentage');
      await form.getByLabel('Maximum achievement (%)').fill('100');
      await form.getByRole('button', { name: 'Create template' }).click();
      await expect(
        page.getByText(`Template "${defectCode} RS test defects ${RUN_ID}" created successfully.`),
      ).toBeVisible();
    });

    await step('Both templates are listed with their category, direction and scoring', async () => {
      await page.getByRole('searchbox', { name: SEARCH_CODE_NAME }).fill(RUN_ID);
      await expect(rows(page)).toHaveCount(2, { timeout: 15_000 });
      const sales = rows(page).filter({ hasText: salesCode });
      await expect(sales).toContainText(categoryName);
      await expect(sales).toContainText('Higher Is Better');
      await expect(sales).toContainText('Capped Percentage');
      await expect(rows(page).filter({ hasText: defectCode })).toContainText('Lower Is Better');
    });

    // KPI-03
    await step('The category cannot be deleted while templates use it', async () => {
      await page.goto('/performance/categories');
      await rowMenu(await findOne(page, SEARCH_CODE_NAME, categoryCode), 'Delete');
      await confirmIn(alertDialog(page), 'Delete');
      await expect(
        page.getByText(/cannot be deleted because it is used by 2 (KPI )?template/),
      ).toBeVisible();
      await expect(rows(page).filter({ hasText: categoryCode })).toHaveCount(1);
    });

    await step('HR deletes the two templates, then the category (clean-up)', async () => {
      await page.goto('/performance/templates');
      for (const code of [salesCode, defectCode]) {
        await rowMenu(await findOne(page, SEARCH_CODE_NAME, code), 'Delete');
        await confirmIn(alertDialog(page), 'Delete');
        await expect(page.getByText(new RegExp(`Template "${code} .*" deleted\\.`))).toBeVisible();
      }
      await page.goto('/performance/categories');
      await rowMenu(await findOne(page, SEARCH_CODE_NAME, categoryCode), 'Delete');
      await confirmIn(alertDialog(page), 'Delete');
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
    await page.goto('/performance/periods');
    await listLoaded(page);

    // KPI-10
    await step(`HR enters ${PERIOD.name} with an end date before its start`, async () => {
      await openDialog(page, 'Add evaluation period');
      await chooseInDialog(page, 'Company', COMPANY);
      await dialog(page).getByLabel('Period name').fill(PERIOD.name);
      await chooseInDialog(page, 'Period type', 'Monthly');
      await dialog(page).getByLabel('Start date').fill(PERIOD.end);
      await dialog(page).getByLabel('End date').fill(PERIOD.start);
      await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
      await expect(
        dialog(page).getByText('The end date must be after the start date.'),
      ).toBeVisible();
    });

    // KPI-09
    await step(
      'HR corrects the dates, asks for an HR final review and saves the period as Draft',
      async () => {
        await dialog(page).getByLabel('Start date').fill(PERIOD.start);
        await dialog(page).getByLabel('End date').fill(PERIOD.end);
        const hr = dialog(page).getByRole('switch', { name: /HR final review/ });
        if ((await hr.getAttribute('aria-checked')) !== 'true') await hr.click();
        await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
        await expect(
          page.getByText(`Evaluation period "${PERIOD.name}" created successfully.`),
        ).toBeVisible();
        const row = await findOne(page, SEARCH_PERIOD, PERIOD.name);
        await expect(row).toContainText('Draft');
        await expect(row).toContainText('Required');
      },
    );

    // KPI-11
    await step(
      'A second monthly period inside the same month is refused as an overlap',
      async () => {
        await openDialog(page, 'Add evaluation period');
        await chooseInDialog(page, 'Company', COMPANY);
        await dialog(page).getByLabel('Period name').fill(`${PERIOD.name} overlap`);
        await chooseInDialog(page, 'Period type', 'Monthly');
        await dialog(page).getByLabel('Start date').fill(PERIOD.middle);
        await dialog(page).getByLabel('End date').fill(PERIOD.end);
        await dialog(page).getByRole('button', { name: 'Create evaluation period' }).click();
        await expect(
          dialog(page).getByText(new RegExp(`overlap period "${PERIOD.name}"`)),
        ).toBeVisible();
        await cancelForm(page);
      },
    );

    await step('HR activates the period', async () => {
      const row = await findOne(page, SEARCH_PERIOD, PERIOD.name);
      await rowMenu(row, 'Activate');
      await expect(dialog(page)).toContainText('becomes Active');
      await confirmIn(dialog(page), 'Activate');
      await expect(page.getByText(`Period "${PERIOD.name}" activated.`)).toBeVisible();
      await expect(row).toContainText('Active');
    });

    await step('While Active only the name and the submission due date can change', async () => {
      const row = await findOne(page, SEARCH_PERIOD, PERIOD.name);
      await rowMenu(row, 'Edit');
      await dialogFocused(page);
      await expect(dialog(page).getByText(/only its name and submission due date/)).toBeVisible();
      await expect(dialog(page).getByLabel('Start date')).toBeDisabled();
      await expect(dialog(page).getByRole('combobox', { name: 'Company' })).toBeDisabled();
      await dialog(page).getByLabel('Submission due date').fill(PERIOD.end);
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(
        page.getByText(`Evaluation period "${PERIOD.name}" updated successfully.`),
      ).toBeVisible();
      await expect(row).toContainText(PERIOD.end);
      await row.getByRole('button', { name: /^Actions for/ }).click();
      await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
      await page.keyboard.press('Escape');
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
      await openDialog(page, 'Assign KPIs');
      await chooseInDialog(page, 'Evaluation period', new RegExp(`^${PERIOD.name}`));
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
      await openDialog(page, 'Assign KPIs');
      await chooseInDialog(page, 'Evaluation period', new RegExp(`^${PERIOD.name}`));
      await pickEmployee(page, EMPLOYEE);
      await addKpi(page, 'OUTPUT-TASKS', '40');
      await addKpi(page, 'ATTENDANCE-RATE', '35');
      await expect(dialog(page).getByTestId('weight-total')).toContainText('Total weight: 75%');
      await dialog(page).getByLabel('Weight for ATTENDANCE-RATE').fill('65');
      await expect(dialog(page).getByTestId('weight-total')).toContainText(
        'cannot add up to more than 100%',
      );
      await dialog(page).getByLabel('Weight for ATTENDANCE-RATE').fill('35');
      await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
      await expect(
        page.getByText(`Scorecard created for ${EMPLOYEE} (${PERIOD.name}) with 2 KPIs.`),
      ).toBeVisible();
    });

    // KPI-17
    await step('At 75% the plan cannot be finalized yet', async () => {
      await page.getByRole('searchbox', { name: SEARCH_EMPLOYEE }).fill(EMPLOYEE);
      const row = rows(page).filter({ hasText: PERIOD.name });
      await expect(row).toContainText('Planning', { timeout: 15_000 });
      await expect(row).toContainText('not 100%');
      await row
        .getByRole('link', { name: `Open the plan of ${EMPLOYEE} for ${PERIOD.name}` })
        .click();
      await expect(page).toHaveURL(/\/performance\/assignments\/\d+$/);
      await expect(page.getByTestId('plan-total')).toContainText('75%');
      await expect(page.getByRole('button', { name: 'Finalize plan' })).toBeDisabled();
      await expect(page.getByText('They add up to 75% now.')).toBeVisible();
    });

    await step('HR adds a third KPI with weight 25, bringing the plan to 100%', async () => {
      await page.getByRole('button', { name: 'Add KPIs' }).click();
      await expect(
        dialog(page).getByRole('heading', { name: 'Add KPIs to the plan' }),
      ).toBeVisible();
      await dialogFocused(page);
      await addKpi(page, 'TRAINING-DONE', '25');
      await expect(dialog(page).getByTestId('weight-total')).toContainText('Total weight: 100%');
      await dialog(page).getByRole('button', { name: 'Add KPIs' }).click();
      await expect(
        page.getByText(`KPIs added to the scorecard of ${EMPLOYEE} (${PERIOD.name}).`),
      ).toBeVisible();
      await expect(page.getByTestId('plan-total')).toContainText('100%');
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
      await expect(
        page.getByText(/This scorecard is Draft, so its plan is read-only\./),
      ).toBeVisible();
      await expect(page.getByTestId('plan-reviewer')).toContainText('Su Myat Noe');
      await expect(page.getByRole('button', { name: 'Finalize plan' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Edit OUTPUT-TASKS' })).toHaveCount(0);
      const history = page.getByRole('list', { name: 'Review history' });
      await expect(history).toContainText('Finalize Plan');
      await expect(history).toContainText('Su Myat Noe');
    });

    await step('HR completes the period, then closes it for good', async () => {
      await page.goto('/performance/periods');
      const row = await findOne(page, SEARCH_PERIOD, PERIOD.name);
      await rowMenu(row, 'Complete');
      await confirmIn(dialog(page), 'Complete');
      await expect(page.getByText(`Period "${PERIOD.name}" completed.`)).toBeVisible();
      await expect(row).toContainText('Completed');
      await rowMenu(row, 'Close');
      await expect(alertDialog(page)).toContainText('becomes final');
      await confirmIn(alertDialog(page), 'Close period');
      await expect(page.getByText(`Period "${PERIOD.name}" closed.`)).toBeVisible();
      await expect(row).toContainText('Closed');
      await row.getByRole('button', { name: /^Actions for/ }).click();
      await expect(page.getByRole('menuitem')).toHaveText([/View details/]);
      await page.keyboard.press('Escape');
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
      await expect(
        page.getByText('This is your own scorecard: nobody reviews their own.'),
      ).toBeVisible({
        timeout: 15_000,
      });
      for (const name of ['Start review', 'Approve', 'Return for revision', 'Reject']) {
        await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
      }
    });

    // KPI-30
    await step(
      'Returning a scorecard of her team without a reason is refused (then cancelled)',
      async () => {
        await page.goto('/performance/reviews');
        await listLoaded(page);
        await rows(page).first().getByRole('link').click();
        await expect(page).toHaveURL(/\/performance\/reviews\/\d+$/);
        await page.getByRole('button', { name: 'Return for revision' }).click();
        await dialogFocused(page);
        const decision = dialog(page);
        await decision.getByRole('button', { name: /^Return/ }).click();
        await expect(decision.getByText('A reason is required.')).toBeVisible();
        await decision.getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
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
    });

    await step(
      'A new band that starts at the same score as an existing one is refused',
      async () => {
        await openDialog(page, 'Add rating band');
        await dialog(page).getByLabel('Label').fill(`RS duplicate band ${RUN_ID}`);
        await dialog(page).getByLabel('Minimum score').fill('75');
        await dialog(page).getByRole('button', { name: 'Create rating band' }).click();
        await expect(
          dialog(page)
            .getByText(/Minimum score.*(already exists|must be unique)/)
            .first(),
        ).toBeVisible();
        await cancelForm(page);
        await page.getByRole('searchbox', { name: /Search by label/ }).fill(RUN_ID);
        await expect(rows(page)).toHaveCount(0);
      },
    );

    // KPI-38
    await step('HR opens the KPI dashboard with its three views', async () => {
      await page.goto('/performance/dashboard');
      await loaded(page);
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
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });
  },
);
