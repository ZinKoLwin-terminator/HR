import { expect, Page } from '@playwright/test';
import { step } from './helpers';
import { call, Versioned } from './payroll-support';

/** Shared by the specs that make HR's data for the employee app's emulator tests. */

/** Every record of these specs starts with it, and the clean-up touches nothing else. */
export const MARK = 'TST-MOB';

export interface FineType extends Versioned {
  name: string;
}
export interface Fine extends Versioned {
  reason: string;
  state: string;
}
export interface Employee {
  id: number;
  employeeCode: string;
  managerId: number | null;
}

/** Calls the API and fails, with its answer, on any other status than `expected`. */
export async function ok<T>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
  expected = 200,
) {
  const answer = await call<T>(page, method, path, body);
  expect(answer.status, `${method} ${path}: ${answer.text}`).toBe(expected);
  return answer.json;
}

/** Deletes the test fines with their type. A fine that a payroll period holds is refused. */
export async function removeTestFines(page: Page) {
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

/** The local day, as yyyy-MM-dd. */
export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** An employee by code. */
export async function findEmployee(page: Page, code: string): Promise<Employee> {
  const staff = await ok<{ items: Employee[] }>(
    page,
    'GET',
    `/api/employees/query?pageIndex=0&pageSize=20&search=${encodeURIComponent(code)}`,
  );
  const employee = staff.items.find((e) => e.employeeCode === code);
  if (!employee) throw new Error(`Employee ${code} was not found.`);
  return employee;
}

/** A fine type of this run, approved since `approvalDate` so that payroll deducts its fines. */
export function testFineType(page: Page, id: string, approvalDate: string): Promise<FineType> {
  return ok<FineType>(
    page,
    'POST',
    '/api/fine-types',
    {
      code: `TM-${id}`,
      name: `${MARK} ${id} rule`,
      defaultAmount: null,
      carryOver: false,
      approvalReference: `${MARK} approval`,
      approvalDate,
      description: 'Fictional, for the app tests.',
      status: 'Active',
    },
    201,
  );
}
