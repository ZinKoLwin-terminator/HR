import { Locator, Page } from '@playwright/test';
import { dialogFocused } from '../fixtures';
import { closeFilters, openFilters } from '../filters';
import { PEOPLE, dialog, expect, openMenu, startAs, test } from './helpers';

/**
 * Recruitment, normal flow. Sophia Bennett (Recruiter) does every step:
 *   job opening Draft -> Open (published) -> candidate -> application Applied -> Screening
 *   -> interview scheduled (stage moves to Interview by itself) -> interview Completed, Strong hire
 *   -> application Selected, and the job (one vacancy) becomes Filled.
 * A selected candidate does not become an employee by itself (HR adds them, Flow 1).
 * Guide: Flow 5 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path steps 5-6, Data E and F).
 */

const JOB = 'Test Analyst';
const CANDIDATE = 'Mya Test';

const rows = (page: Page) => page.locator('tr.mat-mdc-row');
const toast = (page: Page, text: string | RegExp) =>
  page.locator('.app-toast').filter({ hasText: text });
/** A pipeline column (a section labelled by its stage heading). */
const column = (page: Page, stage: string) =>
  page.getByRole('region', { name: new RegExp(`^${stage}`) });

/** Opens a Material select at its arrow end (the floating label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

async function choose(scope: Locator, page: Page, name: string, option: string | RegExp) {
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

/** Picks a command from a pipeline card's menu. */
async function cardAction(page: Page, stage: string, action: string) {
  await column(page, stage)
    .getByRole('button', { name: `Actions for ${CANDIDATE}` })
    .click();
  await page.getByRole('menuitem', { name: action }).click();
}

test('recruitment: job opening to selected candidate', async ({ page }) => {
  await startAs(page, PEOPLE.sophiaBennett);

  await test.step('Sophia Bennett creates the job opening "Test Analyst" (Draft)', async () => {
    await openMenu(page, 'Recruitment', 'Job Openings');
    await expect(page.getByRole('heading', { name: 'Job openings', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Add job opening' }).click();
    await dialogFocused(page);
    const form = dialog(page);
    await form.getByLabel('Job title').fill(JOB);
    await choose(form, page, 'Department', 'Human Resources');
    await choose(form, page, 'Hiring manager', 'Su Myat Noe (EMP002)');
    await choose(form, page, 'Employment type', 'Full-time');
    await form.getByLabel('Vacancies').fill('1');
    await form.getByLabel('Closing date').fill('2027-03-31');
    await form.getByRole('button', { name: 'Create job opening' }).click();
    await expect(toast(page, `Job opening "${JOB}" created successfully.`)).toBeVisible();
    const row = rows(page).filter({ hasText: JOB });
    await expect(row).toContainText('Draft');
    await expect(row).toContainText(/JOB-\d{4}-\d{3}/);
  });

  await test.step('She publishes the opening: it is Open for applications', async () => {
    await rowAction(page, JOB, 'Publish');
    await expect(toast(page, `"${JOB}" is now open.`)).toBeVisible();
    await expect(rows(page).filter({ hasText: JOB })).toContainText('Open');
  });

  await test.step('She adds the candidate Mya Test (the email is saved in lower case)', async () => {
    await openMenu(page, 'Recruitment', 'Candidates');
    await expect(rows(page).first()).toBeVisible();
    await page.getByRole('button', { name: 'Add candidate' }).click();
    await dialogFocused(page);
    const form = dialog(page);
    await form.getByLabel('First name').fill('Mya');
    await form.getByLabel('Last name').fill('Test');
    await form.getByLabel('Email').fill('Mya.Test@Candidate.Example');
    await form.getByLabel('Phone').fill('+95 9 123 45678');
    await form.getByRole('button', { name: 'Create candidate' }).click();
    await expect(toast(page, `Candidate "${CANDIDATE}" created successfully.`)).toBeVisible();
    await page.getByRole('searchbox', { name: /Search/ }).fill('mya.test');
    await expect(rows(page).filter({ hasText: CANDIDATE })).toContainText(
      'mya.test@candidate.example',
    );
  });

  await test.step('In the pipeline she adds Mya Test\'s application to "Test Analyst" (Applied)', async () => {
    await openMenu(page, 'Recruitment', 'Pipeline');
    await expect(page.getByRole('heading', { name: 'Recruitment pipeline' })).toBeVisible();
    // Show only this opening's applications.
    await openFilters(page);
    await choose(
      page.getByRole('dialog', { name: 'Filters' }),
      page,
      'Job opening',
      new RegExp(`^${JOB} \\(JOB-`),
    );
    await closeFilters(page);
    await expect(column(page, 'Applied')).toContainText('No applications');

    await page.getByRole('button', { name: 'Add application' }).click();
    await dialogFocused(page);
    const form = dialog(page);
    await choose(form, page, 'Job opening', new RegExp(`^${JOB} \\(JOB-`));
    await choose(form, page, 'Candidate', new RegExp(`^${CANDIDATE} \\(`));
    await form.getByRole('button', { name: 'Create application' }).click();
    await expect(toast(page, 'Application added.')).toBeVisible();
    await expect(column(page, 'Applied')).toContainText(CANDIDATE);
  });

  await test.step('She moves the application to Screening', async () => {
    await cardAction(page, 'Applied', 'Move to Screening');
    await expect(toast(page, `${CANDIDATE} moved to Screening.`)).toBeVisible();
    await expect(column(page, 'Screening')).toContainText(CANDIDATE);
  });

  await test.step('She schedules an interview with Su Myat Noe: the stage moves to Interview by itself', async () => {
    await openMenu(page, 'Recruitment', 'Interviews');
    await expect(page.getByRole('heading', { name: 'Interviews', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Add interview' }).click();
    await dialogFocused(page);
    const form = dialog(page);
    await choose(form, page, 'Application', `${CANDIDATE} — ${JOB}`);
    await choose(form, page, 'Round', 'HR');
    await choose(form, page, 'Interviewer', 'Su Myat Noe (EMP002)');
    // The date stays at today (its default): see the report, a future interview cannot be
    // marked Completed until its day.
    await form.getByLabel('Start time').fill('16:00');
    await form.getByRole('button', { name: 'Create interview' }).click();
    await expect(
      toast(page, `Interview "${CANDIDATE} — ${JOB}" created successfully.`),
    ).toBeVisible();
    await expect(rows(page).filter({ hasText: CANDIDATE })).toContainText('Scheduled');

    await openMenu(page, 'Recruitment', 'Pipeline');
    await expect(column(page, 'Interview')).toContainText(CANDIDATE);
  });

  await test.step('After the interview she records it as Completed, score 5, "Strong hire"', async () => {
    await openMenu(page, 'Recruitment', 'Interviews');
    await rowAction(page, CANDIDATE, 'Edit');
    await dialogFocused(page);
    const form = dialog(page);
    await choose(form, page, 'Status', 'Completed');
    await form.getByLabel('Score (1–5)').fill('5');
    await choose(form, page, 'Recommendation', 'Strong hire');
    await form.getByLabel('Feedback').fill('Fictional feedback: clear and structured answers.');
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      toast(page, `Interview "${CANDIDATE} — ${JOB}" updated successfully.`),
    ).toBeVisible();
    const row = rows(page).filter({ hasText: CANDIDATE });
    await expect(row).toContainText('Completed');
    await expect(row).toContainText('5 / 5');
  });

  await test.step('She moves Mya Test to Selected', async () => {
    await openMenu(page, 'Recruitment', 'Pipeline');
    await cardAction(page, 'Interview', 'Move to Selected');
    await expect(toast(page, `${CANDIDATE} moved to Selected.`)).toBeVisible();
    await expect(column(page, 'Selected')).toContainText(CANDIDATE);
  });

  await test.step('The opening had one vacancy, so it is now Filled', async () => {
    await openMenu(page, 'Recruitment', 'Job Openings');
    const row = rows(page).filter({ hasText: JOB });
    await expect(row).toContainText('Filled');
    await expect(row).toContainText('1 / 1');
  });
});
