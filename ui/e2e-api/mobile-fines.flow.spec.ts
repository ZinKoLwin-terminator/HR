import { expect, test } from '@playwright/test';
import { blockWebFonts, requireWrites, step } from './helpers';
import {
  Fine,
  findEmployee,
  isoDate,
  MARK,
  ok,
  removeTestFines,
  testFineType,
} from './mobile-support';

/**
 * HR's side of the employee app's fine tests: not a test of the web, but the data that
 * hr_employee_app/integration_test/fines_test.dart needs. Like mobile-data.flow.spec.ts, everything
 * goes through the API with its own rules, signed in as HR.
 *
 *   HRMS_E2E_MOBILE_FINES=prepare  (with HRMS_E2E_MOBILE_EMPLOYEE=<employee code>, the person signed
 *     in on the emulator) removes what an earlier run left, then makes a fine type of its own and a
 *     fine in every state HR can give, plus one for the manager, which the employee must never see.
 *   HRMS_E2E_MOBILE_FINES=finish  takes the decisions back and deletes the fines and the type.
 *
 * Run "finish" before anybody processes payroll: it would deduct the approved fines, and then they
 * can no longer be deleted. What stays is the activity log. All of it is named TST-MOB and fictional.
 */

const phase = process.env['HRMS_E2E_MOBILE_FINES'];

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => {
  await blockWebFonts(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
});

test('MOB-FINES prepare: a fine in every state for the emulator tests', async ({ page }) => {
  test.skip(phase !== 'prepare', 'Runs with HRMS_E2E_MOBILE_FINES=prepare.');
  const code = process.env['HRMS_E2E_MOBILE_EMPLOYEE'] ?? '';
  expect(code, 'HRMS_E2E_MOBILE_EMPLOYEE is the employee code on the emulator').not.toBe('');
  const id = Date.now().toString(36).toUpperCase();

  await removeTestFines(page);

  const employee = await findEmployee(page, code);
  expect(
    employee.managerId,
    `${code} needs a manager, who gets the fine of another`,
  ).not.toBeNull();

  const now = new Date();
  const thisMonth = isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  const lastMonth = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 15));

  await step('HR gives the fines and decides them', async () => {
    const type = await testFineType(page, id, lastMonth);
    const give = (employeeId: number, date: string, amount: number, reason: string) =>
      ok<Fine>(
        page,
        'POST',
        '/api/fines',
        { employeeId, fineTypeId: type.id, date, amount, reason: `${MARK} ${reason}` },
        201,
      );
    const decide = (fine: Fine, decision: string, reason: string) =>
      ok(page, 'POST', `/api/fines/${fine.id}/${decision}`, {
        rowVersion: fine.rowVersion,
        reason: `${MARK} ${reason}`,
      });

    // The app test expects these amounts, months and reasons.
    await give(employee.id, isoDate(now), 3000, 'pending');
    const approved = await give(employee.id, thisMonth, 5000, 'approved');
    const waived = await give(employee.id, thisMonth, 2000, 'waived');
    const rejected = await give(employee.id, thisMonth, 7000, 'rejected');
    const earlier = await give(employee.id, lastMonth, 4000, 'last month');
    await give(employee.managerId!, thisMonth, 9000, 'somebody else');

    const answer = await ok<{ approved: number }>(page, 'POST', '/api/fines/approve', {
      ids: [approved.id, earlier.id],
    });
    expect(answer.approved).toBe(2);
    await decide(waived, 'waive', 'first time');
    await decide(rejected, 'reject', 'a mistake');
  });
});

test('MOB-FINES finish: delete the fines and their type', async ({ page }) => {
  test.skip(phase !== 'finish', 'Runs with HRMS_E2E_MOBILE_FINES=finish.');
  await removeTestFines(page);
});
