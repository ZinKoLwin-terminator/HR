import { EmploymentStatus } from '../../../core/models/employee.models';
import {
  DatedLeaveApplication,
  LeaveApplication,
  LeaveBalance,
  hasDates,
} from '../../../core/models/leave.models';
import { diffInDays } from '../../../shared/utilities/date.util';
import { dateRangeLabel } from '../leave-applications/leave-application-utils';

/** How soon a waiting request starts. "soon" (a week or less) and "late" (already started) stand out. */
export interface Countdown {
  text: string;
  tone: 'soon' | 'late' | 'plain';
}

/** Days before the start date at which a waiting request is shown as urgent. */
export const SOON_DAYS = 7;

export function countdown(start: string, today: string): Countdown {
  const days = diffInDays(today, start);
  if (days < 0) {
    const ago = -days;
    return { text: `started ${ago} day${ago === 1 ? '' : 's'} ago`, tone: 'late' };
  }
  if (days === 0) return { text: 'today', tone: 'soon' };
  if (days === 1) return { text: 'tomorrow', tone: 'soon' };
  return { text: `in ${days} days`, tone: days <= SOON_DAYS ? 'soon' : 'plain' };
}

/** The queue order: the request that starts first comes first; then the one waiting longest. */
export function queueOrder(a: DatedLeaveApplication, b: DatedLeaveApplication): number {
  return (
    a.startDate.localeCompare(b.startDate) || a.appliedOn.localeCompare(b.appliedOn) || a.id - b.id
  );
}

/** Nobody approves or rejects their own leave (the server refuses it too). */
export function canDecide(a: LeaveApplication, ownEmployeeId: number | null | undefined): boolean {
  return a.status === 'Submitted' && (ownEmployeeId == null || a.employeeId !== ownEmployeeId);
}

/** "2", "0.5", "1.5". */
export function num(value: number): string {
  return String(Math.round(value * 10) / 10);
}

// ---- Balance ----------------------------------------------------------------------------

export interface BalanceView {
  /** Days available before this request. */
  before: number;
  /** Days left once it is approved; below 0 when the request is over the balance. */
  after: number;
  entitled: number;
  /** Approved days already taken this year. */
  used: number;
  /** Days of the employee's other waiting requests of this type. */
  otherWaiting: number;
  days: number;
  over: boolean;
  /** Bar segments in percent of the larger of the entitlement and what is asked for. */
  usedPct: number;
  waitingPct: number;
  requestPct: number;
}

/**
 * The balance a waiting request uses. The balance already counts every waiting request (this one
 * included) as pending, so "before" adds this request back. The API clamps `available` at 0, so the
 * figures are worked out from the entitlement to show how far over a request is.
 */
export function balanceView(
  a: LeaveApplication,
  balance: LeaveBalance | undefined,
): BalanceView | null {
  if (!balance) return null;
  const counted = a.status === 'Submitted' ? a.days : 0;
  const otherWaiting = Math.max(0, balance.pending - counted);
  const after = balance.entitled - balance.taken - otherWaiting - a.days;
  const scale = Math.max(balance.entitled, balance.taken + otherWaiting + a.days, 0.5);
  const pct = (value: number) => Math.min(100, (Math.max(0, value) / scale) * 100);
  return {
    before: after + a.days,
    after,
    entitled: balance.entitled,
    used: balance.taken,
    otherWaiting,
    days: a.days,
    over: after < 0,
    usedPct: pct(balance.taken),
    waitingPct: pct(otherWaiting),
    requestPct: pct(a.days),
  };
}

// ---- Team cover -------------------------------------------------------------------------

/** What team cover needs to know about an employee. */
export interface TeamMember {
  id: number;
  name: string;
  departmentId: number | null;
  employmentStatus: EmploymentStatus | null;
}

export interface CoverEntry {
  applicationId: number;
  employeeId: number;
  name: string;
  when: string;
  /** Waiting for a decision rather than approved. */
  waiting: boolean;
}

export interface TeamCover {
  departmentId: number;
  /** Other current employees of the department. */
  teammates: number;
  /** Teammates with approved or waiting leave on at least one of the same days, one entry each. */
  off: CoverEntry[];
}

const GONE: ReadonlySet<EmploymentStatus> = new Set(['Resigned', 'Terminated']);

/**
 * Who else in the requester's department is off on the requested days: approved or waiting leave
 * of current employees whose dates share at least one day with the request. Null when the
 * requester's department is unknown (no employee records for this role).
 */
export function teamCover(
  a: DatedLeaveApplication,
  applications: readonly LeaveApplication[],
  people: ReadonlyMap<number, TeamMember>,
): TeamCover | null {
  const requester = people.get(a.employeeId);
  if (requester?.departmentId == null) return null;
  const departmentId = requester.departmentId;
  const teammates = new Map(
    [...people.values()]
      .filter(
        (p) =>
          p.departmentId === departmentId &&
          p.id !== requester.id &&
          !(p.employmentStatus && GONE.has(p.employmentStatus)),
      )
      .map((p) => [p.id, p]),
  );
  const seen = new Set<number>();
  const off: CoverEntry[] = [];
  for (const other of applications.filter(hasDates).sort(queueOrder)) {
    const person = teammates.get(other.employeeId);
    if (
      !person ||
      seen.has(person.id) ||
      other.id === a.id ||
      (other.status !== 'Submitted' && other.status !== 'Approved') ||
      other.startDate > a.endDate ||
      other.endDate < a.startDate
    ) {
      continue;
    }
    seen.add(person.id);
    off.push({
      applicationId: other.id,
      employeeId: person.id,
      name: person.name,
      when: dateRangeLabel(other.startDate, other.endDate),
      waiting: other.status === 'Submitted',
    });
  }
  return { departmentId, teammates: teammates.size, off };
}

/** "2 of 2 teammates also off", "All 13 teammates available", "No one else in the department". */
export function coverTitle(cover: TeamCover): string {
  if (!cover.teammates) return 'No one else in the department';
  if (!cover.off.length) {
    return cover.teammates === 1
      ? 'The one teammate is available'
      : `All ${cover.teammates} teammates available`;
  }
  return `${cover.off.length} of ${cover.teammates} teammate${cover.teammates === 1 ? '' : 's'} also off`;
}

// ---- Decision history -------------------------------------------------------------------

/**
 * Who decided or cancelled: "Employee" when employees cancelled their own request (the API keeps
 * the name of whoever acted), else the name kept with the decision, else the approver's name.
 */
export function actorName(
  a: LeaveApplication,
  employeeName: string,
  approverName: string | null,
): string | null {
  const name = a.actionedByName?.trim() || null;
  if (
    a.status === 'Cancelled' &&
    name &&
    name.toLowerCase() === employeeName.trim().toLowerCase()
  ) {
    return 'Employee';
  }
  return name ?? approverName;
}
