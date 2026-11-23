import {
  AttendanceTrendPoint,
  DashboardSummary,
  HeadcountGrowthPoint,
  PendingLeaveItem,
  UpcomingEvent,
} from '../../core/models/dashboard.models';
import { PayrollRunStatus } from '../../core/models/payroll.models';

/** Whole days from `from` to `to` (both yyyy-MM-dd); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "Today", "Tomorrow", "in 7 days" or "3 days ago". */
export function relativeDay(date: string, today: string): string {
  const days = daysBetween(today, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** 136_700_000 → "136.7M", 9_800_000 → "9.8M", 54_000 → "54K". */
export function compactNumber(value: number): string {
  const abs = Math.abs(value);
  const fmt = (n: number, suffix: string) =>
    `${(Math.round(n * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 })}${suffix}`;
  if (abs >= 1_000_000_000) return fmt(value / 1_000_000_000, 'B');
  if (abs >= 1_000_000) return fmt(value / 1_000_000, 'M');
  if (abs >= 1_000) return fmt(value / 1_000, 'K');
  return String(value);
}

// ---- Leave requests ----------------------------------------------------------------------

export type WarningTone = 'danger' | 'warning';

export interface LeaveWarning {
  text: string;
  tone: WarningTone;
}

/** The one thing an approver should notice about a request, most urgent first. */
export function leaveWarning(item: PendingLeaveItem, today: string): LeaveWarning | null {
  const startsIn = daysBetween(today, item.startDate);
  if (startsIn < 0) {
    return {
      text: `Backdated — started ${plural(-startsIn, 'day')} ago`,
      tone: 'danger',
    };
  }
  if (startsIn === 0) return { text: 'Starts today', tone: 'danger' };
  if (startsIn === 1) return { text: 'Starts tomorrow', tone: 'warning' };
  const others = item.othersOffInDepartment ?? 0;
  if (others > 0) {
    const from = item.department ? ` from ${item.department}` : '';
    return {
      text: `${others} other${others === 1 ? '' : 's'}${from} ${others === 1 ? 'is' : 'are'} off then`,
      tone: 'warning',
    };
  }
  return null;
}

/** "Half day", "1 day", "3 days". */
export function leaveDays(days: number): string {
  if (days === 0.5) return '½ day';
  return `${days} day${days === 1 ? '' : 's'}`;
}

// ---- Needs your attention ----------------------------------------------------------------

export type AttentionTone = 'warning' | 'danger' | 'info' | 'neutral' | 'violet';

export interface AttentionItem {
  key: string;
  /** Big number on the left; null shows an icon instead. */
  count: number | null;
  icon: string;
  title: string;
  detail: string;
  /** The detail is an alert (shown in the tone's colour). */
  urgent: boolean;
  tone: AttentionTone;
  action: string;
  route: string;
}

/** Permission check (UX only: the API decides what it returns). */
export type Can = (permission: string) => boolean;

const shortDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** The work waiting for the caller, in the order an HR officer would take it on. */
export function attentionItems(s: DashboardSummary, can: Can, today: string): AttentionItem[] {
  const items: AttentionItem[] = [];
  const a = s.attention;

  if (can('leave:Approve') && s.pendingLeaveApprovals > 0) {
    const tomorrow = s.pendingLeaves.filter((l) => daysBetween(today, l.startDate) === 1).length;
    const backdated = s.pendingLeaves.filter((l) => l.startDate < today).length;
    const notes = [
      tomorrow ? `${tomorrow} starts tomorrow` : '',
      backdated ? `${backdated} ${backdated === 1 ? 'is' : 'are'} backdated` : '',
    ].filter(Boolean);
    items.push({
      key: 'leave',
      count: s.pendingLeaveApprovals,
      icon: 'event_busy',
      title: 'Leave requests',
      detail: notes.length ? notes.join(', ') : 'Waiting for a decision',
      urgent: notes.length > 0,
      tone: 'warning',
      action: 'Review',
      route: '/leave/approvals',
    });
  }

  const p = s.payroll;
  if (p && p.status === 'Pending Approval' && can('payroll:Approve')) {
    const due = daysBetween(today, p.payDate);
    items.push({
      key: 'payroll',
      count: null,
      icon: 'payments',
      title: `${p.periodName.split(' ')[0]} payroll`,
      detail: `Pending approval · pay date ${due >= 0 ? relativeDay(p.payDate, today).toLowerCase() : 'passed'}`,
      urgent: due >= 0 && due <= 3,
      tone: 'neutral',
      action: 'Approve',
      route: '/payroll/processing',
    });
  }

  if (a?.pendingOvertime) {
    items.push({
      key: 'overtime',
      count: a.pendingOvertime,
      icon: 'more_time',
      title: 'Overtime requests',
      detail: a.oldestOvertimeRequestedOn
        ? `Waiting since ${shortDate(a.oldestOvertimeRequestedOn)}`
        : 'Waiting for a decision',
      urgent: false,
      tone: 'info',
      action: 'Review',
      route: '/attendance/overtime',
    });
  }

  if (a?.employeesWithoutSalary) {
    items.push({
      key: 'salary',
      count: a.employeesWithoutSalary,
      icon: 'money_off',
      title: `${a.employeesWithoutSalary === 1 ? 'Employee' : 'Employees'} without a salary`,
      detail: 'Left out of payroll until assigned',
      urgent: true,
      tone: 'danger',
      action: 'Assign',
      route: '/payroll/employee-salaries',
    });
  }

  const reviews = a?.probationReviews ?? [];
  if (reviews.length && can('employees:Edit')) {
    const named = reviews
      .slice(0, 2)
      .map((r) => `${r.name} (${shortDate(r.date)})`)
      .join(', ');
    const more = reviews.length > 2 ? ` +${reviews.length - 2} more` : '';
    items.push({
      key: 'probation',
      count: reviews.length,
      icon: 'rate_review',
      title: `Probation review${reviews.length === 1 ? '' : 's'} due`,
      detail: named + more,
      urgent: reviews.some((r) => r.date < today),
      tone: 'violet',
      action: 'Open',
      route: '/employees/list',
    });
  }

  if (a?.pendingAdjustments) {
    items.push({
      key: 'adjustment',
      count: a.pendingAdjustments,
      icon: 'edit_calendar',
      title: `Attendance adjustment${a.pendingAdjustments === 1 ? '' : 's'}`,
      detail: a.oldestAdjustmentDate
        ? `Oldest is for ${shortDate(a.oldestAdjustmentDate)}`
        : 'Waiting for a decision',
      urgent: false,
      tone: 'neutral',
      action: 'Review',
      route: '/attendance/adjustments',
    });
  }

  return items;
}

// ---- Attendance --------------------------------------------------------------------------

export interface DayPresence {
  date: string;
  /** Present + late as a % of everyone scheduled (absent and on leave included). */
  percent: number;
}

/** Presence % of the last `count` working days, oldest first. */
export function recentPresence(trend: AttendanceTrendPoint[], count = 6): DayPresence[] {
  return trend
    .map((p) => {
      const total = p.present + p.late + p.absent + p.onLeave;
      return {
        date: p.date,
        total,
        percent: total ? Math.round(((p.present + p.late) / total) * 100) : 0,
      };
    })
    .filter((p) => p.total > 0)
    .slice(-count)
    .map(({ date, percent }) => ({ date, percent }));
}

// ---- Headcount ---------------------------------------------------------------------------

export interface HeadcountChange {
  joined: number;
  left: number;
  /** Change from the first to the last month end. */
  net: number;
  /** Exits as a % of the average headcount, one decimal. */
  turnoverPercent: number;
}

export function headcountChange(points: HeadcountGrowthPoint[]): HeadcountChange {
  const joined = points.reduce((sum, p) => sum + p.joiners, 0);
  const left = points.reduce((sum, p) => sum + p.exits, 0);
  const average = points.length
    ? points.reduce((sum, p) => sum + p.headcount, 0) / points.length
    : 0;
  return {
    joined,
    left,
    net: points.length ? points[points.length - 1].headcount - points[0].headcount : 0,
    turnoverPercent: average ? Math.round((left / average) * 1000) / 10 : 0,
  };
}

/** A y-axis on multiples of 5 that hugs the data instead of starting far below it. */
export function headcountAxis(values: number[]): { min: number; max: number } {
  if (!values.length) return { min: 0, max: 10 };
  const low = Math.min(...values);
  const high = Math.max(...values);
  const min = Math.max(0, Math.floor((low - 2) / 5) * 5);
  const max = Math.ceil((high + 2) / 5) * 5;
  return { min, max: max - min < 10 ? min + 10 : max };
}

// ---- Payroll -----------------------------------------------------------------------------

export const PAYROLL_STAGES = ['Draft', 'Processed', 'Approved', 'Paid'] as const;

/** How many of {@link PAYROLL_STAGES} the run has reached (1–4). */
export function payrollStage(status: PayrollRunStatus): number {
  switch (status) {
    case 'Draft':
      return 1;
    case 'Pending Approval':
      return 2;
    case 'Approved':
      return 3;
    case 'Paid':
      return 4;
  }
}

// ---- Day context ------------------------------------------------------------------------

/** Holidays falling on `today` (the upcoming events include today). */
export function holidaysOn(events: UpcomingEvent[], today: string): UpcomingEvent[] {
  return events.filter((e) => e.type === 'Holiday' && e.date === today);
}
