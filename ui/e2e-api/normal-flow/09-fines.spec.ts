/**
 * Flow 9 on the real system: fines (normal flow).
 *
 * Su Myat Noe (HR Administrator, the saved session) tries the attendance policy (late-minute
 * tiers) and sets it from the 1st of the month with a 20% staff fine limit, gives the Late fine
 * type an approval number and adds a Uniform type. On Staff Fines she generates the month's late
 * fines, adds Uniform fines for EMP006 Hnin Ei Phyu and EMP007 Min Khant Zaw: each starts Pending,
 * is approved (Pending -> Approved), one is waived (Approved -> Waived). Payroll then deducts the
 * approved fine, the fine shows In payroll, and returning the period to draft gives it back.
 *
 * Only Su Myat Noe acts in this flow, so no throwaway account is made.
 *
 * Differences from the guide and the mock flow on the real system:
 *  - Attendance fines, once saved, can never be removed. As the guide's real-system note says, the
 *    attendance policy is set to Preview (not On): generating lists the late days as "Preview
 *    only" and makes no fine. "Generate again, nothing changes" is left out (nothing was saved).
 *    Turning it On without a limit is tried first, to see the refusal (nothing is saved).
 *  - The waived fine is a second Uniform fine of this run (EMP007), not a generated late fine.
 *  - Approve all pending runs with the list filtered to this run's Uniform type, so no other
 *    pending fine of the month is decided.
 *  - The month's period (the Draft one: December 2026 in the seed) is processed, checked and
 *    returned to draft; it is never approved or paid. Run this spec and 04-payroll.spec.ts one
 *    after the other.
 *  - The Uniform type is "Uniform <run>" with the code UNI-<run> and the Late fine's approval
 *    number is "LD-1 NF09", so leftovers of an interrupted run can be found and removed.
 *
 * What it leaves in the database: the activity log and the temporal history of the changed rows
 * (the policy, the Late type, the period). Everything else is undone at the end: the period is
 * Draft again, both fines and the Uniform type are deleted, and the attendance policy and the Late
 * fine type get their earlier values back.
 *
 * Guide: Flow 9
 */
import { Locator, Page } from '@playwright/test';
import { dialogFocused, loaded, rows } from '../helpers';
import { call, todayIso, Versioned } from '../payroll-support';
import { SESSION_FILE } from '../session';
import {
  chooseFilter,
  closeTryIt,
  dialog,
  expect,
  openMenu,
  openTryIt,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

/** Marks every record of this spec: "NF09" finds leftovers of earlier runs, the run id this run. */
const MARK = 'NF09';
const TAG = `${MARK} ${RUN_ID}`;
const SHORT = RUN_ID.slice(-6);
const UNIFORM = { code: `UNI-${SHORT}`, name: `Uniform ${SHORT}` };
const LATE_APPROVAL = `LD-1 ${MARK}`;
const HNIN = { code: 'EMP006', name: 'Hnin Ei Phyu', reason: `No uniform (${TAG})` };
const MIN = { code: 'EMP007', name: 'Min Khant Zaw', reason: `No name badge (${TAG})` };

interface Run extends Versioned {
  periodName: string;
  year: number;
  month: number;
  status: string;
}
interface FineType extends Versioned {
  code: string;
  name: string;
  kind: string;
  defaultAmount: number | null;
  carryOver: boolean;
  approvalReference: string;
  approvalDate: string | null;
  description: string | null;
  status: string;
}
interface Fine extends Versioned {
  employeeCode: string;
  reason: string;
  state: string;
  remaining: number;
}
interface FinePolicy extends Versioned {
  companyId: number | null;
  mode: string;
  effectiveFrom: string;
  freeOccurrences: number;
  capPercent: number | null;
  tiers: { fromMinutes: number; method: string; value: number }[];
}

/** What the clean-up must restore; filled before the flow changes it. */
const state = {
  policyBefore: null as FinePolicy | null,
  lateBefore: null as FineType | null,
};

async function draftRun(page: Page): Promise<Run> {
  const runs = (await call<Run[]>(page, 'GET', '/api/payroll-runs')).json;
  const open = runs.filter((r) => r.status !== 'Paid');
  expect(open.length, 'exactly one period that is not Paid (December 2026 in the seed)').toBe(1);
  return open[0];
}

async function fineTypes(page: Page): Promise<FineType[]> {
  return (await call<FineType[]>(page, 'GET', '/api/fine-types')).json;
}

async function finesOfType(page: Page, typeId: number): Promise<Fine[]> {
  return (
    await call<{ items: Fine[] }>(page, 'GET', `/api/fines/query?fineTypeId=${typeId}&pageSize=200`)
  ).json.items;
}

/** The fields of a fine type as its update takes them. */
const typeBody = (t: FineType) => ({
  code: t.code,
  name: t.name,
  defaultAmount: t.defaultAmount,
  carryOver: t.carryOver,
  approvalReference: t.approvalReference,
  approvalDate: t.approvalDate,
  description: t.description,
});

/**
 * Returns the month's period to draft (if this flow, or an interrupted run of it, left it
 * processed), deletes this spec's fines and Uniform types (by the "NF09" mark), and restores the
 * attendance policy and the Late fine type: to the values read before the flow, or, after an
 * interrupted run, the Late type's approval this spec gave it to none (as in the seed).
 */
async function cleanUp(page: Page) {
  const runs = (await call<Run[]>(page, 'GET', '/api/payroll-runs')).json ?? [];
  const month = runs.find((r) => r.status !== 'Paid');
  if (month && month.status !== 'Draft') {
    const back = await call(page, 'POST', `/api/payroll-runs/${month.id}/return-to-draft`, {
      rowVersion: month.rowVersion,
      reason: `${TAG} clean-up`,
    });
    expect(back.status, `return ${month.periodName} to draft: ${back.text}`).toBe(200);
  }
  for (const type of (await fineTypes(page)).filter(
    (t) => t.description?.includes(MARK) && /^UNI-[A-Z0-9]{6}$/.test(t.code),
  )) {
    for (const fine of await finesOfType(page, type.id)) {
      let version = fine.rowVersion;
      if (fine.state !== 'Pending') {
        const reopened = await call<Versioned>(page, 'POST', `/api/fines/${fine.id}/reopen`, {
          rowVersion: version,
        });
        expect(reopened.status, `fine ${fine.id} back to pending: ${reopened.text}`).toBe(200);
        version = reopened.json.rowVersion;
      }
      const gone = await call(page, 'DELETE', `/api/fines/${fine.id}`, { rowVersion: version });
      expect(gone.status, `delete fine ${fine.id}: ${gone.text}`).toBe(204);
    }
    const fresh = (await fineTypes(page)).find((t) => t.id === type.id)!;
    const gone = await call(page, 'DELETE', `/api/fine-types/${type.id}`, {
      rowVersion: fresh.rowVersion,
    });
    expect(gone.status, `delete fine type ${type.code}: ${gone.text}`).toBe(204);
  }
  const late = (await fineTypes(page)).find((t) => t.code === 'LATE');
  const lateTarget = state.lateBefore
    ? typeBody(state.lateBefore)
    : late?.approvalReference.includes(MARK)
      ? { ...typeBody(late), approvalReference: '', approvalDate: null }
      : null;
  if (late && lateTarget && JSON.stringify(typeBody(late)) !== JSON.stringify(lateTarget)) {
    const restored = await call(page, 'PUT', `/api/fine-types/${late.id}`, {
      ...lateTarget,
      rowVersion: late.rowVersion,
    });
    expect(restored.status, `restore the Late fine type: ${restored.text}`).toBe(200);
  }
  state.lateBefore = null;
  if (state.policyBefore) {
    const current = (await call<FinePolicy[]>(page, 'GET', '/api/fine-policies')).json.find(
      (p) => p.id === state.policyBefore!.id,
    );
    if (current) {
      const { id, rowVersion, ...before } = state.policyBefore;
      void rowVersion;
      const restored = await call(page, 'PUT', `/api/fine-policies/${id}`, {
        ...before,
        rowVersion: current.rowVersion,
      });
      expect(restored.status, `restore the attendance policy: ${restored.text}`).toBe(200);
    }
    state.policyBefore = null;
  }
}

/** Opens a Material select by its arrow end (the label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

/** Types an employee code into an employee picker and takes the only option. */
async function pickEmployeeOption(page: Page, input: Locator, code: string) {
  await input.fill(code);
  const options = page.getByRole('option');
  await expect(options).toHaveText([new RegExp(`^\\s*${code} ·`)]);
  await options.first().click();
  await expect(input).toHaveValue(new RegExp(`^${code} ·`));
}

/** Clicks a button that opens a dialog, again if the screen was not ready for the first click. */
async function openDialogBy(page: Page, button: Locator) {
  await expect(async () => {
    if (!(await dialog(page).isVisible())) await button.click();
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await dialogFocused(page);
}

/** Staff Fines, showing only this run's Uniform fines. */
async function showUniformFines(page: Page) {
  await openMenu(page, 'Fines', 'Staff Fines');
  await loaded(page);
  // The Fine type filter is a select in the Filter drawer.
  await chooseFilter(page, 'Fine type', UNIFORM.name);
  await loaded(page);
}

const fineRow = (page: Page, reason: string) => rows(page).filter({ hasText: reason });

/** Adds a Uniform fine on Staff Fines; it starts Pending. */
async function addUniformFine(page: Page, who: { code: string; reason: string }) {
  await openDialogBy(page, page.getByRole('button', { name: 'Add fine', exact: true }));
  await pickEmployeeOption(
    page,
    dialog(page).getByRole('combobox', { name: 'Employee' }),
    who.code,
  );
  await openSelect(dialog(page).getByRole('combobox', { name: 'Fine type' }));
  await page.getByRole('option', { name: UNIFORM.name }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  // The type's default amount fills the amount.
  await expect(dialog(page).getByLabel(/^Amount/)).toHaveValue('3000');
  await dialog(page).getByLabel('Reason').fill(who.reason);
  await dialog(page).getByRole('button', { name: 'Add fine' }).click();
  await expect(page.getByText('Fine added. Approve it to deduct it.')).toBeVisible();
  await expect(fineRow(page, who.reason)).toContainText('Pending', { timeout: 15_000 });
}

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  const context = await browser.newContext({
    storageState: SESSION_FILE,
    baseURL: testInfo.project.use.baseURL,
  });
  const page = await context.newPage();
  try {
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
    await page.goto('/dashboard');
    await cleanUp(page);
  } finally {
    await context.close();
  }
});

test('Flow 9: fines, from the attendance policy to the payslip', async ({ page }) => {
  test.setTimeout(15 * 60_000);
  let run!: Run;
  let monthStart = '';

  await test.step('Su Myat Noe opens the app (her saved session)', async () => {
    await page.goto('/dashboard');
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  });

  await test.step('Preconditions: the Draft period, the policy and Late type as they are', async () => {
    await cleanUp(page);
    run = await draftRun(page);
    expect(run.status, `${run.periodName} is a Draft`).toBe('Draft');
    monthStart = `${run.year}-${String(run.month).padStart(2, '0')}-01`;
    expect(todayIso().slice(0, 7), `today is in ${run.periodName}`).toBe(monthStart.slice(0, 7));
    const shared = (await call<FinePolicy[]>(page, 'GET', '/api/fine-policies')).json.find(
      (p) => p.companyId === null,
    );
    expect(shared, 'the attendance policy for all companies').toBeTruthy();
    state.policyBefore = shared!;
    const late = (await fineTypes(page)).find((t) => t.code === 'LATE');
    expect(late, 'the Late fine type').toBeTruthy();
    state.lateBefore = late!;
  });

  await test.step('Try the attendance policy: 45 minutes late costs 5,000', async () => {
    await openMenu(page, 'Fines', 'Attendance Policy');
    await expect(page.getByRole('heading', { name: 'Attendance policy' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save rule' })).toBeVisible({ timeout: 15_000 });
    // The sample calculator moved into the "Try it" drawer, for the open rule.
    const tryIt = await openTryIt(page);
    await tryIt.getByRole('spinbutton', { name: 'Minutes late' }).fill('45');
    await expect(tryIt.getByText(/5,000 \(31–60 min: 5,000\)/)).toBeVisible();
    await closeTryIt(page);
  });

  await test.step('Mode On without a staff fine limit is refused (nothing is saved)', async () => {
    await openSelect(page.getByRole('combobox', { name: 'Mode' }));
    await page.getByRole('option', { name: 'On', exact: true }).click();
    await page.getByLabel('Staff fine limit a month (% of basic)').fill('');
    await page.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByText('Required before fines can be made.')).toBeVisible();
  });

  await test.step('Set the policy from the 1st of this month with a 20% limit, in Preview', async () => {
    // Saved attendance fines can never be removed: on the real system the guide uses Preview.
    await openSelect(page.getByRole('combobox', { name: 'Mode' }));
    await page.getByRole('option', { name: 'Preview', exact: true }).click();
    await page.getByLabel('Effective from').fill(monthStart);
    await page.getByLabel('Staff fine limit a month (% of basic)').fill('20');
    await page.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByText('Attendance policy saved.')).toBeVisible();
    const saved = (await call<FinePolicy[]>(page, 'GET', '/api/fine-policies')).json.find(
      (p) => p.companyId === null,
    )!;
    expect([saved.mode, saved.effectiveFrom, saved.capPercent]).toEqual([
      'Preview',
      monthStart,
      20,
    ]);
  });

  await test.step('Give the Late fine type its approval number and date', async () => {
    await openMenu(page, 'Fines', 'Fine Types');
    await expect(page.getByText('Missing: not deducted').first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: /^Actions for Late fine/ }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Approval number').fill(LATE_APPROVAL);
    await dialog(page).getByLabel('Approval date').fill(monthStart);
    await dialog(page).getByRole('button', { name: /Save/ }).click();
    await expect(page.getByRole('cell', { name: LATE_APPROVAL, exact: true })).toBeVisible();
    await expect(
      rows(page).filter({ hasText: 'Late fine' }).filter({ hasText: 'Missing: not deducted' }),
    ).toHaveCount(0);
  });

  await test.step(`Add the Uniform fine type (3,000, approval LD-2): ${UNIFORM.code}`, async () => {
    await openDialogBy(page, page.getByRole('button', { name: /Add fine type/ }));
    await dialog(page).getByLabel('Code').fill(UNIFORM.code);
    await dialog(page).getByLabel('Fine name').fill(UNIFORM.name);
    await dialog(page).getByLabel('Default amount').fill('3000');
    await dialog(page).getByLabel('Approval number').fill('LD-2');
    await dialog(page).getByLabel('Approval date').fill(monthStart);
    await dialog(page).getByLabel('Description').fill(`Normal flow test type (${TAG})`);
    await dialog(page).getByRole('button', { name: 'Create fine type' }).click();
    await expect(page.getByText(`Fine type "${UNIFORM.name}" created successfully.`)).toBeVisible();
    await expect(page.getByRole('cell', { name: UNIFORM.code, exact: true })).toBeVisible();
  });

  await test.step('Generate this month’s attendance fines: Preview shows them, makes none', async () => {
    await openMenu(page, 'Fines', 'Staff Fines');
    await loaded(page);
    await page.getByRole('button', { name: 'Generate attendance fines' }).click();
    await expect(dialog(page)).toContainText(
      `Generate attendance fines · ${monthStart.slice(0, 7)}`,
    );
    const table = dialog(page).getByRole('table', { name: 'Attendance fines to generate' });
    await expect(table).toBeVisible({ timeout: 30_000 });
    await expect(dialog(page).getByText(/Fines start as Pending/)).toBeVisible();
    await expect(table.locator('tbody tr').filter({ hasText: 'Preview only' })).not.toHaveCount(0);
    // A company whose own rule is On (docs/test-data/sql/seed-fines.sql adds one) has days to save.
    const ownRuleOn = (await call<FinePolicy[]>(page, 'GET', '/api/fine-policies')).json.some(
      (p) => p.companyId !== null && p.mode === 'On',
    );
    if (!ownRuleOn) {
      await expect(table.locator('tbody tr').filter({ hasNotText: 'Preview only' })).toHaveCount(0);
      await expect(dialog(page).getByRole('button', { name: 'Save fines' })).toBeDisabled();
    }
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const late = (await fineTypes(page)).find((t) => t.code === 'LATE')!;
    const made = await call<{ total: number }>(
      page,
      'GET',
      `/api/fines/query?fineTypeId=${late.id}&dateFrom=${monthStart}&pageSize=1`,
    );
    expect(made.json.total, 'no attendance fine was made').toBe(0);
  });

  await test.step(`Add a Uniform fine for ${HNIN.code} ${HNIN.name}: it starts Pending`, async () => {
    await showUniformFines(page);
    await addUniformFine(page, HNIN);
  });

  await test.step(`Add a second Uniform fine, for ${MIN.code} ${MIN.name}`, async () => {
    await addUniformFine(page, MIN);
  });

  await test.step('Approve all pending fines (of the Uniform type)', async () => {
    await page.getByRole('button', { name: /^Approve all pending/ }).click();
    await expect(dialog(page)).toContainText('2 pending fine(s)');
    await dialog(page).getByRole('button', { name: 'Approve all' }).click();
    await expect(page.getByText('2 fine(s) approved.')).toBeVisible();
    await expect(fineRow(page, HNIN.reason)).toContainText('Approved', { timeout: 15_000 });
    await expect(fineRow(page, MIN.reason)).toContainText('Approved');
  });

  await test.step(`Waive ${MIN.name}’s approved fine (reason: Flooded road)`, async () => {
    // The state buttons became the State select of the Filter drawer; its choices carry the counts.
    await chooseFilter(page, 'State', /^Approved \(\d/);
    await fineRow(page, MIN.reason)
      .getByRole('button', { name: /^Actions for fine of/ })
      .click();
    await page.getByRole('menuitem', { name: 'Waive' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Reason').fill(`Flooded road (${TAG})`);
    await dialog(page).getByRole('button', { name: 'Waive' }).click();
    await expect(page.getByText('Fine waived.')).toBeVisible();
    await chooseFilter(page, 'State', 'All');
    await expect(fineRow(page, MIN.reason)).toContainText('Waived', { timeout: 15_000 });
  });

  await test.step('See the fines by staff: the waived fine is not counted', async () => {
    await page.getByRole('button', { name: 'By staff' }).click();
    const staff = page.getByRole('region', { name: 'Fines by staff' });
    const her = staff.locator('tbody tr', { hasText: HNIN.code });
    await expect(her).toHaveCount(1, { timeout: 15_000 });
    // Fines, pending, amount, deducted, still to deduct.
    await expect(her).toContainText('3,000');
    // By staff counts pending and approved fines only: Min Khant Zaw's one fine is waived.
    await expect(staff.locator('tbody tr', { hasText: MIN.code })).toHaveCount(0);
  });

  await test.step('Open My Fines: only Su Myat Noe’s own fines', async () => {
    await openMenu(page, '', 'My Fines');
    await expect(page.getByRole('heading', { name: 'My fines' })).toBeVisible();
    await loaded(page);
    await expect(
      page
        .getByRole('region', { name: 'My fines', exact: true })
        .or(page.getByText('No fines', { exact: true })),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(HNIN.reason)).toHaveCount(0);
    await expect(page.getByText(MIN.reason)).toHaveCount(0);
  });

  await test.step(`Process the draft payroll: ${HNIN.code}’s payslip deducts Uniform`, async () => {
    await openMenu(page, 'Payroll', 'Payroll Processing');
    await page.getByRole('button', { name: 'Open and process' }).click();
    await expect(page.getByRole('heading', { name: 'Before you process' })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Process payroll' }).first().click();
    await expect(dialog(page)).toContainText(`Process ${run.periodName} payroll?`);
    await dialog(page).getByRole('button', { name: 'Process payroll' }).click();
    await expect(
      page.getByText(`${run.periodName} processed. Review the payslips, then approve.`),
    ).toBeVisible({ timeout: 60_000 });
    await page.getByRole('searchbox', { name: /Search by employee/ }).fill(HNIN.code);
    await page
      .getByRole('row', { name: /open payslip/ })
      .filter({ hasText: HNIN.name })
      .first()
      .click();
    await expect(dialog(page).getByText(UNIFORM.name)).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await test.step('Back on Staff Fines, the deducted fine is In payroll', async () => {
    await showUniformFines(page);
    // The counts moved from the state buttons to the summary beside the title.
    await expect(page.getByRole('region', { name: 'Staff fines summary' })).toContainText(
      /In payroll\s*[1-9]/,
    );
    const row = fineRow(page, HNIN.reason);
    await expect(row).toContainText('In payroll');
    await expect(row.getByRole('button', { name: /^Actions for fine of/ })).toHaveCount(0);
    await expect(fineRow(page, MIN.reason)).toContainText('Waived');
  });

  await test.step('Return the period to draft: the fine is Approved again, 3,000 to deduct', async () => {
    await openMenu(page, 'Payroll', 'Payroll Processing');
    await loaded(page);
    await page
      .getByRole('table', { name: 'Payroll periods', exact: true })
      .locator('tbody tr')
      .filter({ hasText: run.periodName })
      .getByRole('button', { name: `Review ${run.periodName}` })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Pending approval/i, {
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Return to draft' }).click();
    await dialogFocused(page);
    const prompt = page.getByRole('alertdialog');
    await expect(prompt).toContainText(`The payslips for ${run.periodName} will be removed`);
    await prompt.getByLabel('Reason (optional)').fill(`Practice run only (${TAG})`);
    await prompt.getByRole('button', { name: 'Return to draft' }).click();
    await expect(page.getByText(`${run.periodName} returned to draft.`)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Draft');
    await showUniformFines(page);
    const row = fineRow(page, HNIN.reason);
    await expect(row).toContainText('Approved', { timeout: 15_000 });
    await expect(row).toContainText('3,000');
  });

  await test.step('Clean-up: fines and type removed, policy and Late type restored', async () => {
    const policyBefore = state.policyBefore!;
    const lateBefore = state.lateBefore!;
    await cleanUp(page);
    expect((await fineTypes(page)).filter((t) => t.code === UNIFORM.code)).toHaveLength(0);
    const late = (await fineTypes(page)).find((t) => t.code === 'LATE')!;
    expect(typeBody(late)).toEqual(typeBody(lateBefore));
    const policy = (await call<FinePolicy[]>(page, 'GET', '/api/fine-policies')).json.find(
      (p) => p.id === policyBefore.id,
    )!;
    expect([policy.mode, policy.effectiveFrom, policy.capPercent, policy.tiers]).toEqual([
      policyBefore.mode,
      policyBefore.effectiveFrom,
      policyBefore.capPercent,
      policyBefore.tiers,
    ]);
    expect((await draftRun(page)).status).toBe('Draft');
  });
});
