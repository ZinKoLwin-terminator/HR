import { addMonths } from '../../shared/utilities/date.util';
import { OvertimeRecord } from '../models/attendance.models';
import { AppError } from '../models/common.models';
import { OvertimePolicy, PayslipOvertimeRow } from '../models/overtime-policy.models';
import { PayLine } from '../models/payroll.models';
import {
  OvertimeCalcInput,
  OvertimeCalcRules,
  OvertimeEmployeeGroup,
  calculateOvertime,
  resolveOvertimePolicy,
} from './overtime-calc';

/** How far back a late approval is still looked at. */
const LATE_MONTHS = 12;

type PolicyVersion = OvertimeCalcRules &
  Pick<
    OvertimePolicy,
    | 'id'
    | 'name'
    | 'companyId'
    | 'jobGradeId'
    | 'employmentType'
    | 'effectiveFrom'
    | 'effectiveTo'
    | 'lateApproval'
  >;

/** A payslip overtime row with the policy behind it. */
export interface OvertimeSnapshotRow extends PayslipOvertimeRow {
  policyId: number;
}

export interface OvertimeRunInput extends Omit<OvertimeCalcInput, 'entries'> {
  employee: OvertimeEmployeeGroup & {
    id: number;
    employeeCode: string;
    joiningDate: string;
    exitDate: string | null;
  };
  /** yyyy-MM-dd, both included. */
  period: { startDate: string; endDate: string };
  records: readonly Pick<
    OvertimeRecord,
    'id' | 'employeeId' | 'date' | 'startTime' | 'endTime' | 'status' | 'decidedOn'
  >[];
  policies: readonly PolicyVersion[];
  /** True when a payslip of another run already has details of this entry. */
  isHandled: (recordId: number) => boolean;
  /**
   * True when the entry was approved after the employee's payslip of the entry's own, Approved or Paid,
   * run was made.
   */
  isLate: (recordId: number) => boolean;
  /**
   * False when the employee gets no payslip in the run (left before it, joins after it, or is skipped):
   * nothing is paid, but entries that are left out are still mentioned.
   */
  hasPayslip: boolean;
  /**
   * The day (yyyy-MM-dd) the latest earlier run was processed: a late entry decided before it was already
   * mentioned by that run. Null without an earlier run.
   */
  previousProcessedOn: string | null;
}

export interface OvertimeRunResult {
  overtimeMinutes: number;
  lines: PayLine[];
  rows: OvertimeSnapshotRow[];
  warnings: string[];
}

/**
 * The overtime one payroll run pays to one employee: the approved entries of the period plus late
 * approvals, each by the policy of its own date, with the run warnings. Section 8 of
 * docs/modules/overtime-policy.md. A late entry that is never paid (left out by its policy, outside the
 * employment, or the employee left before the period) is mentioned by one run only. Throws a Conflict
 * when no policy for everyone is in force on an entry's date.
 */
export function overtimeForRun(input: OvertimeRunInput): OvertimeRunResult {
  const { employee, period, policies } = input;
  const earliest = addMonths(period.startDate, -LATE_MONTHS);
  const employed = (date: string) =>
    date >= employee.joiningDate && (!employee.exitDate || date <= employee.exitDate);
  const hasLeft = employee.exitDate !== null && employee.exitDate < period.startDate;
  const mentioned = (decidedOn: string | null) =>
    input.previousProcessedOn !== null && (decidedOn ?? '') < input.previousProcessedOn;

  const entries: OvertimeCalcInput['entries'][number][] = [];
  const policyOf = new Map<number, PolicyVersion>();
  let outside = 0;
  const lateIds = new Set<number>();
  let lateLeftOut = 0;

  for (const record of input.records) {
    if (
      record.employeeId !== employee.id ||
      record.status !== 'Approved' ||
      record.date > period.endDate ||
      record.date < earliest ||
      input.isHandled(record.id)
    ) {
      continue;
    }
    const late = record.date < period.startDate;
    if (late && !input.isLate(record.id)) continue;
    if (!employed(record.date)) {
      if (!late || !mentioned(record.decidedOn)) outside++;
      continue;
    }
    const policy = resolveOvertimePolicy(policies, employee, record.date);
    if (!policy) {
      const error: AppError = {
        code: 'Conflict',
        message: `No overtime policy for everyone is in force on ${record.date}. Add one first.`,
      };
      throw error;
    }
    if (late && (hasLeft || policy.lateApproval === 'Exclude')) {
      if (!mentioned(record.decidedOn)) lateLeftOut++;
      continue;
    }
    // Skipped in this run: a later run can still pay it.
    if (!input.hasPayslip) continue;
    if (late) lateIds.add(record.id);
    policyOf.set(record.id, policy);
    entries.push({
      id: record.id,
      date: record.date,
      startTime: record.startTime,
      endTime: record.endTime,
      policy,
    });
  }

  const result = calculateOvertime({
    entries,
    month: input.month,
    day: input.day,
    punches: input.punches,
    priorPaid: input.priorPaid,
  });

  const rows = result.details.map<OvertimeSnapshotRow>(({ recordId, ...detail }) => ({
    ...detail,
    overtimeRecordId: recordId,
    policyId: policyOf.get(recordId)!.id,
    policyName: policyOf.get(recordId)!.name,
  }));

  const { outcomes } = result;
  // Not for a salary limit: a warning must not say anything about a salary (the payslip note does).
  const capped = outcomes.reduce((sum, o) => sum + o.cappedMinutes, 0);
  const notEligible = outcomes
    .filter((o) => o.unpaid === 'NotEligible')
    .reduce((sum, o) => sum + o.approvedMinutes, 0);
  const noPunches = outcomes.filter((o) => o.unpaid === 'NoPunches').length;
  const noWorkingDays = outcomes.some((o) => o.noWorkingDays);
  const latePaid = outcomes.filter((o) => o.paidMinutes > 0 && lateIds.has(o.recordId)).length;

  const code = employee.employeeCode;
  const warnings: string[] = [];
  const warn = (condition: unknown, text: string) => {
    if (condition) warnings.push(`${code}: ${text}`);
  };
  warn(capped, `${capped} approved overtime minutes over a cap were not paid.`);
  warn(notEligible, `${notEligible} approved overtime minutes were not paid (not eligible).`);
  warn(noPunches, `${noPunches} overtime entries have no matching punches and were not paid.`);
  warn(outside, `${outside} overtime entries outside the employment dates were left out.`);
  warn(noWorkingDays, 'overtime has no hourly rate because the month has no working days.');
  warn(
    lateLeftOut,
    `${lateLeftOut} overtime entries approved after their period was processed were not paid.`,
  );
  warn(latePaid, `${latePaid} overtime entries of earlier periods are paid in this run.`);

  return { overtimeMinutes: result.payableMinutes, lines: result.lines, rows, warnings };
}
