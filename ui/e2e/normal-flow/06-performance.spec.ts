import { Locator, Page } from '@playwright/test';
import { dialogFocused, pickEmployeeOption } from '../fixtures';
import { PEOPLE, dialog, expect, startAs, switchTo, test } from './helpers';

/**
 * KPI and performance review, normal flow.
 *   HR setup (Su Myat Noe): looks at categories, templates and rating bands, creates the 2027 Q1
 *   period (Draft), assigns KPIs to EMP046 (Planning, weights up to 100%) and finalizes the plan:
 *   the scorecard moves to Draft and his manager Daniel Carter becomes the reviewer.
 *   Review cycle (sample 2026 Q4 scorecard of Su Myat Noe, Submitted, reviewer Thura Aung):
 *   Thura Aung starts the review (Under review) and returns it (Returned); Su Myat Noe fixes a
 *   result, adds evidence and resubmits (Resubmitted); Thura Aung rates and approves (Finalized).
 *   Su Myat Noe then compares 2026 Q3 and 2026 Q4 on the KPI dashboard.
 * Guide: Flow 6 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path step 7, Data G).
 */

/**
 * The sample periods follow the browser date (last quarter Closed, this quarter Active, the next
 * half-year Draft). The clock starts on a fixed day, so they are the guide's 2026 Q3 and 2026 Q4
 * and "2027 Q1" is always a future period.
 */
const TODAY = new Date('2026-11-17T09:00:00');

const rows = (page: Page) => page.locator('tr.row');
const toast = (page: Page, text: string | RegExp) =>
  page.locator('.app-toast').filter({ hasText: text });
const scorecardStatus = (page: Page) => page.getByTestId('scorecard-status');
const kpi = (page: Page, code: string) => page.locator(`li[data-kpi="${code}"]`);
const stat = (page: Page, label: string) =>
  page.locator('app-stat-card').filter({ hasText: label }).locator('.stat__value');
const nav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' });

/** Opens a Performance screen from the sidebar (its group holds its own Dashboard and Reports). */
async function openPerformance(page: Page, link: string) {
  const group = nav(page).getByRole('button', { name: 'Performance' });
  if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  await page
    .locator('#nav-group-performance')
    .getByRole('link', { name: link, exact: true })
    .click();
}

/** Opens a Material select at its arrow end (the floating label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

async function choose(page: Page, select: Locator, option: string | RegExp) {
  await openSelect(select);
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Adds a KPI from its "Add <code> ·" chip in the assign dialog and sets its weight. */
async function addKpi(page: Page, code: string, weight: string) {
  await dialog(page)
    .getByRole('button', { name: new RegExp(`^Add ${code} ·`) })
    .click();
  await dialog(page).getByLabel(`Weight for ${code}`).fill(weight);
}

/** A small fictional PDF (the content check reads the `%PDF-` signature). */
function pdf(name: string) {
  const head = Buffer.from('%PDF-1.4\n% fictional attendance evidence\n');
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.concat([head, Buffer.alloc(4096 - head.length, 0x20)]),
  };
}

/** Thura Aung opens Su Myat Noe's 2026 Q4 scorecard from his review queue. */
async function openSuMyatScorecard(page: Page) {
  await openPerformance(page, 'Reviews');
  await expect(page.getByRole('heading', { name: 'KPI reviews', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: /the scorecard of .+ \(EMP002\) for 2026 Q4$/ }).click();
  await expect(page.getByRole('heading', { name: /Review · Su Myat Noe/ })).toBeVisible();
}

test('performance: KPI setup, assignment and the review cycle', async ({ page }) => {
  await page.clock.install({ time: TODAY });
  await startAs(page, PEOPLE.suMyatNoe);

  // ---- HR setup ---------------------------------------------------------------------------

  await test.step('Su Myat Noe looks at the KPI categories, templates and rating bands', async () => {
    await openPerformance(page, 'Categories');
    await expect(page.getByRole('heading', { name: 'KPI categories', level: 1 })).toBeVisible();
    await expect(rows(page).filter({ hasText: 'Productivity' })).toBeVisible();

    await openPerformance(page, 'Templates');
    await expect(page.getByRole('heading', { name: 'KPI templates', level: 1 })).toBeVisible();
    // Each template has a direction, a target and a weight.
    await expect(rows(page).filter({ hasText: 'OUTPUT-TASKS' })).toContainText('Higher is better');
    await expect(rows(page).filter({ hasText: 'DEFECT-RATE' })).toContainText('Lower is better');

    await openPerformance(page, 'Rating Bands');
    await expect(page.getByRole('heading', { name: 'Rating bands', level: 1 })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Exceeds Expectations');
  });

  await test.step('She creates the evaluation period "2027 Q1" (Draft)', async () => {
    await openPerformance(page, 'Evaluation Periods');
    await expect(page.getByRole('heading', { name: 'Evaluation periods', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Add period' }).click();
    await dialogFocused(page);
    const form = dialog(page);
    await choose(page, form.getByRole('combobox', { name: 'Company' }), 'APEX Technologies');
    await form.getByLabel('Period name').fill('2027 Q1');
    await form.getByRole('radio', { name: 'Quarterly' }).click();
    await form.getByLabel('Start date').fill('2027-01-01');
    await form.getByLabel('End date').fill('2027-03-31');
    await form.getByRole('button', { name: 'Create evaluation period' }).click();
    await expect(toast(page, 'Evaluation period "2027 Q1" created successfully.')).toBeVisible();
    await expect(rows(page).filter({ hasText: '2027 Q1' })).toContainText('Draft');
  });

  await test.step('She assigns OUTPUT-TASKS (40) and DEFECT-RATE (35) to EMP046 for 2027 Q1', async () => {
    await openPerformance(page, 'Assignments');
    await expect(page.getByRole('heading', { name: 'KPI assignments', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Assign KPIs' }).click();
    await dialogFocused(page);
    await dialog(page)
      .getByRole('button', { name: /^2027 Q1/ })
      .click();
    await pickEmployeeOption(page, dialog(page).getByLabel('Employee', { exact: true }), 'EMP046');
    await addKpi(page, 'OUTPUT-TASKS', '40');
    await addKpi(page, 'DEFECT-RATE', '35');
    await expect(dialog(page).getByTestId('weight-total')).toHaveText('75%');
    await dialog(page).getByRole('button', { name: 'Assign KPIs' }).click();
    await expect(toast(page, 'Scorecard created for EMP046 (2027 Q1) with 2 KPIs.')).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by employee code or name/ }).fill('EMP046');
    await expect(rows(page).filter({ hasText: 'EMP046' })).toContainText('Planning');
  });

  await test.step('She adds ATTENDANCE-RATE (25) to the plan and finalizes it: Daniel Carter reviews', async () => {
    await page.getByRole('link', { name: 'Open the plan of EMP046 for 2027 Q1' }).click();
    await expect(page.getByTestId('plan-total')).toContainText('75%');
    await page.getByRole('button', { name: /^Add ATTENDANCE-RATE at/ }).click();
    await page.getByLabel('Weight for ATTENDANCE-RATE').fill('25');
    await page.getByLabel('Weight for ATTENDANCE-RATE').press('Enter');
    await expect(page.getByTestId('plan-total')).toContainText('100%');

    await page.getByRole('button', { name: 'Finalize plan' }).click();
    await expect(dialog(page)).toContainText('The reviewer will be Daniel Carter');
    await dialog(page).getByRole('button', { name: 'Finalize plan' }).click();
    await expect(
      toast(page, 'Plan finalized for EMP046. The scorecard is now in Draft.'),
    ).toBeVisible();
    await expect(page.getByTestId('plan-status')).toHaveText('Draft');
    await expect(page.getByTestId('plan-reviewer')).toContainText('Daniel Carter');
  });

  // ---- Review cycle -----------------------------------------------------------------------

  await test.step("Thura Aung opens EMP002's submitted scorecard and starts the review", async () => {
    await switchTo(page, PEOPLE.thuraAung);
    await openSuMyatScorecard(page);
    await expect(scorecardStatus(page)).toContainText('Submitted');
    await page.getByRole('button', { name: 'Start review' }).click();
    await expect(toast(page, 'Review of EMP002 started.')).toBeVisible();
    await expect(scorecardStatus(page)).toContainText('Under review');
  });

  await test.step('He returns it with a reason', async () => {
    await page.getByRole('button', { name: 'Return for revision' }).click();
    await dialogFocused(page);
    await dialog(page)
      .getByLabel('What should change?')
      .fill('Please update the attendance rate with the final figure.');
    await dialog(page).getByRole('button', { name: 'Return for revision', exact: true }).click();
    await expect(toast(page, 'Scorecard of EMP002 returned for revision.')).toBeVisible();
    await expect(scorecardStatus(page)).toContainText('Returned');
  });

  await test.step('Su Myat Noe reads the reason, sets ATTENDANCE-RATE to 99, adds evidence and resubmits', async () => {
    await switchTo(page, PEOPLE.suMyatNoe);
    await openPerformance(page, 'My KPIs');
    await expect(page.getByRole('heading', { name: 'My KPIs', level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Open my scorecard for 2026 Q4' }).click();
    await expect(
      page.getByRole('heading', { name: /Returned for revision by Thura Aung/ }),
    ).toBeVisible();
    await expect(page.getByTestId('return-reason')).toHaveText(
      'Please update the attendance rate with the final figure.',
    );

    await page.getByLabel('Actual for ATTENDANCE-RATE').fill('99');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Add evidence to ATTENDANCE-RATE' }).click();
    await (await chooser).setFiles(pdf('fictional-attendance-summary.pdf'));
    await expect(
      toast(page, 'fictional-attendance-summary.pdf added to ATTENDANCE-RATE.'),
    ).toBeVisible();
    await expect(
      kpi(page, 'ATTENDANCE-RATE').getByRole('group', { name: 'Evidence for ATTENDANCE-RATE' }),
    ).toContainText('fictional-attendance-summary.pdf');

    await page.getByRole('button', { name: 'Submit for review' }).click();
    await dialog(page).getByRole('button', { name: 'Submit' }).click();
    await expect(toast(page, /Scorecard resubmitted\. Overall score \d+\.\d\d/)).toBeVisible();
    await expect(scorecardStatus(page)).toContainText('Resubmitted');
  });

  await test.step('Thura Aung rates it 4 with feedback and approves: "approved and finalized"', async () => {
    await switchTo(page, PEOPLE.thuraAung);
    await openSuMyatScorecard(page);
    await expect(kpi(page, 'ATTENDANCE-RATE').getByTestId('item-actual')).toContainText('99');
    await page.getByRole('button', { name: /^4 – .*overall/ }).click();
    await page.getByLabel('Overall feedback').fill('Good progress this quarter');
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Approve and finalize' }).click();
    await expect(toast(page, 'Scorecard of EMP002 approved and finalized.')).toBeVisible();
    await expect(scorecardStatus(page)).toContainText('Finalized');
    const history = page.getByRole('list', { name: 'Review history' });
    for (const step of [
      'Review started',
      'Returned to employee',
      'Results resubmitted',
      'Approved by manager',
    ]) {
      await expect(history).toContainText(step);
    }
  });

  // ---- Dashboards -------------------------------------------------------------------------

  await test.step('Su Myat Noe compares 2026 Q3 (Closed) and 2026 Q4 on the KPI dashboard', async () => {
    await switchTo(page, PEOPLE.suMyatNoe);
    await openPerformance(page, 'Dashboard');
    await expect(page.getByRole('heading', { name: 'KPI dashboard', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveText(['My performance', 'My team', 'HR overview']);
    const period = page.getByRole('combobox', { name: 'Evaluation period' });
    // 2026 Q4: her scorecard, approved above, is the one finalized evaluation.
    await expect(period).toContainText('2026 Q4');
    await expect(stat(page, 'Completed evaluations')).toHaveText('1');
    await choose(page, period, '2026 Q3 (Closed)');
    await expect(stat(page, 'Completed evaluations')).toHaveText('4');
    await expect(stat(page, 'Average score')).toHaveText(/^\d+\.\d{2}$/);
  });
});
