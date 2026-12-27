import { expect, Page, test } from '@playwright/test';
import { blockWebFonts, requireWrites, step } from './helpers';
import { call, Versioned } from './payroll-support';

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

const MARK = 'TST-MOB';
const phase = process.env['HRMS_E2E_MOBILE_FINES'];

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => {
  await blockWebFonts(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
});

interface FineType extends Versioned {
  name: string;
}
interface Fine extends Versioned {
  reason: string;
  state: string;
}
interface Employee {
  id: number;
  employeeCode: string;
  managerId: number | null;
}

/** Calls the API and fails, with its answer, on any other status than `expected`. */
async function ok<T>(page: Page, method: string, path: string, body?: unknown, expected = 200) {
  const answer = await call<T>(page, method, path, body);
  expect(answer.status, `${method} ${path}: ${answer.text}`).toBe(expected);
  return answer.json;
}

async function finish(page: Page) {
  await step('The test fines and their type are deleted', async () => {
    const types = await ok<FineType[]>(page, 'GET', '/api/fine-types');
    for (const type of types.filter((t) => t.name.startsWith(`${MARK} `))) {
      const fines = await ok<{ items: Fine[] }>(
        page,
        'GET',
        `/api/fines/query?fineTypeId=${type.id}&pageIndex=0&pageSize=200`,
      );
      for (const fine of fines.items) {
        // Only a pending fine can be deleted.
        const { rowVersion } =
          fine.state === 'Pending'
            ? fine
            : await ok<Fine>(page, 'POST', `/api/fines/${fine.id}/reopen`, {
                rowVersion: fine.rowVersion,
              });
        await ok(page, 'DELETE', `/api/fines/${fine.id}`, { rowVersion }, 204);
      }
      await ok(page, 'DELETE', `/api/fine-types/${type.id}`, { rowVersion: type.rowVersion }, 204);
    }
  });
}

const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

test('MOB-FINES prepare: a fine in every state for the emulator tests', async ({ page }) => {
  test.skip(phase !== 'prepare', 'Runs with HRMS_E2E_MOBILE_FINES=prepare.');
  const code = process.env['HRMS_E2E_MOBILE_EMPLOYEE'] ?? '';
  expect(code, 'HRMS_E2E_MOBILE_EMPLOYEE is the employee code on the emulator').not.toBe('');
  const id = Date.now().toString(36).toUpperCase();

  await finish(page);

  const staff = await ok<{ items: Employee[] }>(
    page,
    'GET',
    `/api/employees/query?pageIndex=0&pageSize=20&search=${encodeURIComponent(code)}`,
  );
  const employee = staff.items.find((e) => e.employeeCode === code);
  if (!employee) throw new Error(`Employee ${code} was not found.`);
  expect(
    employee.managerId,
    `${code} needs a manager, who gets the fine of another`,
  ).not.toBeNull();

  const now = new Date();
  const thisMonth = isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  const lastMonth = isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 15));

  await step('HR gives the fines and decides them', async () => {
    const type = await ok<FineType>(
      page,
      'POST',
      '/api/fine-types',
      {
        code: `TM-${id}`,
        name: `${MARK} ${id} rule`,
        defaultAmount: null,
        carryOver: false,
        approvalReference: `${MARK} approval`,
        approvalDate: lastMonth,
        description: 'Fictional, for the app tests.',
        status: 'Active',
      },
      201,
    );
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
  await finish(page);
});
