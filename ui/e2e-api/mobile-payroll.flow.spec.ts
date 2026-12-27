import { expect, Page, test } from '@playwright/test';
import { blockWebFonts, requireWrites, step } from './helpers';
import {
  Fine,
  FineType,
  findEmployee,
  isoDate,
  MARK,
  ok,
  removeTestFines,
  testFineType,
} from './mobile-support';
import { Versioned } from './payroll-support';
import { approvePeriod, removeApprover, signInApprover } from './real-world-support';

/**
 * HR's side of the employee app's payday tests: not a test of the web, but the payroll that
 * hr_employee_app/integration_test/payday_test.dart reads. Signed in as HR.
 *
 *   HRMS_E2E_MOBILE_PAYROLL=prepare  (with HRMS_E2E_MOBILE_EMPLOYEE=<employee code>, the person signed
 *     in on the emulator) gives that employee a fine, processes the Draft period of this month, and a
 *     second person approves it: from then on every employee sees the payslip of the month.
 *   HRMS_E2E_MOBILE_PAYROLL=finish  returns the period to Draft and deletes the fine and its type.
 *
 * The period is never marked as paid, because that cannot be undone. "finish" returns a period only
 * when it holds the fine of "prepare", so a payroll that somebody else ran is left alone.
 *
 * What stays: the activity log, the history of the period, the deleted throwaway approver account.
 */

const phase = process.env['HRMS_E2E_MOBILE_PAYROLL'];

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => {
  await blockWebFonts(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
});

interface Run extends Versioned {
  periodName: string;
  year: number;
  month: number;
  status: string;
}

const now = new Date();

async function runOfThisMonth(page: Page): Promise<Run> {
  const runs = await ok<Run[]>(page, 'GET', '/api/payroll-runs');
  const run = runs.find((r) => r.year === now.getFullYear() && r.month === now.getMonth() + 1);
  if (!run) throw new Error('There is no payroll period of this month.');
  return run;
}

async function returnToDraft(page: Page) {
  const run = await runOfThisMonth(page);
  if (run.status === 'Draft') return;
  expect(run.status, 'a paid period is final').not.toBe('Paid');
  await ok(page, 'POST', `/api/payroll-runs/${run.id}/return-to-draft`, {
    rowVersion: run.rowVersion,
    reason: `${MARK} app test`,
  });
}

/** Whether the processed period of this month holds a fine of these tests. */
async function holdsTestFine(page: Page): Promise<boolean> {
  const types = await ok<FineType[]>(page, 'GET', '/api/fine-types');
  for (const type of types.filter((t) => t.name.startsWith(`${MARK} `))) {
    const fines = await ok<{ items: (Fine & { charged: number })[] }>(
      page,
      'GET',
      `/api/fines/query?fineTypeId=${type.id}&pageIndex=0&pageSize=200`,
    );
    if (fines.items.some((f) => f.charged > 0)) return true;
  }
  return false;
}

async function finish(page: Page) {
  await step('The period goes back to draft', async () => {
    if (await holdsTestFine(page)) await returnToDraft(page);
  });
  await removeTestFines(page);
}

test('MOB-PAYROLL prepare: the month is processed and approved', async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(phase !== 'prepare', 'Runs with HRMS_E2E_MOBILE_PAYROLL=prepare.');
  test.setTimeout(180_000);
  const code = process.env['HRMS_E2E_MOBILE_EMPLOYEE'] ?? '';
  expect(code, 'HRMS_E2E_MOBILE_EMPLOYEE is the employee code on the emulator').not.toBe('');

  await finish(page);
  const run = await runOfThisMonth(page);
  expect(run.status, `${run.periodName} is somebody else's work: not touched`).toBe('Draft');
  const employee = await findEmployee(page, code);

  await step('HR fines the employee and approves it', async () => {
    const day = isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
    const type = await testFineType(page, Date.now().toString(36).toUpperCase(), day);
    // The app test expects this amount and reason.
    const fine = await ok<Fine>(
      page,
      'POST',
      '/api/fines',
      {
        employeeId: employee.id,
        fineTypeId: type.id,
        date: day,
        amount: 5000,
        reason: `${MARK} payday`,
      },
      201,
    );
    await ok(page, 'POST', '/api/fines/approve', { ids: [fine.id] });
  });

  try {
    await step('HR processes the period', async () => {
      const processed = await ok<Run>(page, 'POST', `/api/payroll-runs/${run.id}/process`, {
        rowVersion: run.rowVersion,
      });
      expect(processed.status).toBe('Pending Approval');
      expect(await holdsTestFine(page), 'the payslip deducts the fine').toBe(true);
    });

    // Whoever processed a period may not approve it.
    const approver = await signInApprover(page, browser, baseURL!, [code]);
    try {
      await step('A second person approves it', () =>
        approvePeriod(approver.page, run.id, run.periodName),
      );
    } finally {
      await approver.context.close();
      await removeApprover(page, approver.id);
    }
  } catch (error) {
    await returnToDraft(page);
    await removeTestFines(page);
    throw error;
  }
});

test('MOB-PAYROLL finish: the month is a draft again', async ({ page }) => {
  test.skip(phase !== 'finish', 'Runs with HRMS_E2E_MOBILE_PAYROLL=finish.');
  await finish(page);
  expect((await runOfThisMonth(page)).status).toBe('Draft');
});
