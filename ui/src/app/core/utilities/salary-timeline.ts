import { addDays } from '../../shared/utilities/date.util';
import { SalaryAssignment } from '../models/payroll.models';

/**
 * Which salary of an employee is in force on a day, and how a salary change splits a period. The same
 * rules as the API's SalaryTimeline. Used by the pay calculation (see calculatePay), overtime and fines.
 */

/** The days of a period one basic salary is in force, with the unpaid leave and absent days on them. */
export interface SalaryPart {
  basicSalary: number;
  from: string;
  to: string;
  unpaidLeaveDays: number;
  /** Absent days in steps of 0.5. */
  absentDays: number;
}

const byDate = (a: { effectiveFrom: string }, b: { effectiveFrom: string }) =>
  a.effectiveFrom.localeCompare(b.effectiveFrom);

/**
 * The assignment in force on `date`. Days before the first assignment count as that one (a first
 * salary given some days after joining is paid from joining); undefined without any.
 */
export function salaryOn<T extends Pick<SalaryAssignment, 'effectiveFrom'>>(
  own: readonly T[],
  date: string,
): T | undefined {
  const sorted = [...own].sort(byDate);
  return sorted.filter((a) => a.effectiveFrom <= date).at(-1) ?? sorted[0];
}

/**
 * The salaries of a period, in order: one part when the basic salary does not change on a day the
 * employee is employed, otherwise one per salary (raised on the 15th: the 1st to the 14th, and the
 * 15th to the last day). The parts cover the whole period. Empty without an assignment.
 */
export function salaryParts(
  own: readonly Pick<SalaryAssignment, 'basicSalary' | 'effectiveFrom'>[],
  period: { startDate: string; endDate: string },
  employee: { joiningDate: string; exitDate: string | null },
): SalaryPart[] {
  const { startDate, endDate } = period;
  const from = employee.joiningDate > startDate ? employee.joiningDate : startDate;
  const to = employee.exitDate && employee.exitDate < endDate ? employee.exitDate : endDate;
  const first = salaryOn(own, from);
  if (!first) return [];
  const part = (basicSalary: number, start: string): SalaryPart => ({
    basicSalary,
    from: start,
    to: endDate,
    unpaidLeaveDays: 0,
    absentDays: 0,
  });
  const parts = [part(first.basicSalary, startDate)];
  for (const change of [...own].sort(byDate)) {
    if (change.effectiveFrom <= from || change.effectiveFrom > to) continue;
    const last = parts[parts.length - 1];
    if (change.basicSalary === last.basicSalary) continue;
    last.to = addDays(change.effectiveFrom, -1);
    parts.push(part(change.basicSalary, change.effectiveFrom));
  }
  return parts;
}
