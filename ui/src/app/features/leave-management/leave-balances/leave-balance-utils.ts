import {
  EmployeeLeaveBalances,
  LeaveBalance,
  LeavePolicy,
  LeaveType,
} from '../../../core/models/leave.models';
import { PolicyMatch } from '../../../core/utilities/leave-balance';
import { isBasePolicy, serviceText } from '../leave-policies/leave-policy-utils';
import { compareLeaveTypes } from '../leave-types/leave-type-utils';

/** A balance at or below this many days left is low. */
export const LOW_BALANCE_DAYS = 2;

/** Leave types whose balance is watched for "low balance": annual and casual leave. */
export const LOW_BALANCE_CODES: readonly string[] = ['AL', 'CL'];

/** Leave types summed in the cards above the table, in this order: annual, casual, medical. */
export const SUMMARY_CODES: readonly string[] = ['AL', 'CL', 'ML'];

/** Which employees the list shows. */
export type BalanceView = 'all' | 'low' | 'pending';

/** Days to at most one decimal place: 1.5, 6, 0.5. */
export function days(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** "Annual" from "Annual leave", for the narrow table headers. */
export function shortTypeName(name: string): string {
  return name.replace(/\s+leave$/i, '').trim() || name;
}

/** An annual or casual balance with 2 days or fewer left (types not yet granted are skipped). */
export function isLowBalance(b: LeaveBalance): boolean {
  return LOW_BALANCE_CODES.includes(b.code) && b.entitled > 0 && b.available <= LOW_BALANCE_DAYS;
}

export function hasLowBalance(row: EmployeeLeaveBalances): boolean {
  return row.balances.some(isLowBalance);
}

export function hasPendingLeave(row: EmployeeLeaveBalances): boolean {
  return row.balances.some((b) => b.pending > 0);
}

/** How a balance cell is drawn: low (orange), untouched (muted) or normal. */
export type CellTone = 'low' | 'untouched' | 'normal';

export function cellTone(b: LeaveBalance): CellTone {
  if (isLowBalance(b)) return 'low';
  return b.taken === 0 && b.pending === 0 ? 'untouched' : 'normal';
}

/** Widths (percent of the entitlement) of the taken and pending parts of a usage bar. */
export function usageBar(b: LeaveBalance): { taken: number; pending: number } {
  if (b.entitled <= 0) return { taken: 0, pending: 0 };
  const taken = Math.min(100, (b.taken / b.entitled) * 100);
  const pending = Math.min(100 - taken, (b.pending / b.entitled) * 100);
  return { taken, pending };
}

/** Company-wide use of one leave type: days taken out of days granted. */
export interface TypeUsage {
  code: string;
  name: string;
  color: string;
  taken: number;
  entitled: number;
  /** Whole percent taken (0 when nothing is granted). */
  percent: number;
}

/** Sums one leave type over every row; null when no row has that type. */
export function typeUsage(rows: readonly EmployeeLeaveBalances[], code: string): TypeUsage | null {
  let taken = 0;
  let entitled = 0;
  let found: LeaveBalance | undefined;
  for (const row of rows) {
    const b = row.balances.find((x) => x.code === code);
    if (!b) continue;
    found ??= b;
    taken += b.taken;
    entitled += b.entitled;
  }
  if (!found) return null;
  return {
    code,
    name: found.name,
    color: found.color,
    taken: Math.round(taken * 10) / 10,
    entitled: Math.round(entitled * 10) / 10,
    percent: entitled > 0 ? Math.round((taken / entitled) * 100) : 0,
  };
}

/** The table's leave type columns: active types open to everyone (gender-specific types are in the details). */
export function columnTypes(types: readonly LeaveType[]): LeaveType[] {
  return types.filter((t) => t.status === 'Active' && !t.eligibleGender).sort(compareLeaveTypes);
}

/**
 * Balances in the details order: the table's order first (types open to everyone), then
 * gender-specific types. Types missing from `types` keep their place at the end.
 */
export function orderBalances(
  balances: readonly LeaveBalance[],
  types: readonly LeaveType[],
): LeaveBalance[] {
  const byId = new Map(types.map((t) => [t.id, t]));
  return [...balances].sort((a, b) => {
    const ta = byId.get(a.leaveTypeId);
    const tb = byId.get(b.leaveTypeId);
    if (!ta || !tb) return Number(!ta) - Number(!tb) || a.leaveTypeId - b.leaveTypeId;
    return (
      Number(ta.eligibleGender !== null) - Number(tb.eligibleGender !== null) ||
      compareLeaveTypes(ta, tb)
    );
  });
}

/** "managers" from "Annual leave — managers"; the whole name when it has no dash. */
function policyGroup(policy: Pick<LeavePolicy, 'name'>): string {
  const parts = policy.name.split(' — ');
  return parts.length > 1 ? parts[parts.length - 1].trim() : policy.name;
}

/**
 * Where an entitlement comes from, in words: "Policy: managers (default 15)",
 * "Base policy · all staff", "Leave type default" or "Not entitled yet · needs 3 months of service".
 */
export function entitlementSource(
  type: Pick<LeaveType, 'defaultDaysPerYear'>,
  match: PolicyMatch,
): string {
  switch (match.kind) {
    case 'default':
      return 'Leave type default';
    case 'too-early':
      return `Not entitled yet · needs ${serviceText(match.needsMonths)} of service`;
    case 'policy': {
      const p = match.policy;
      const monthly = p.accrual === 'Monthly' ? ' · earned monthly' : '';
      return isBasePolicy(p)
        ? `Base policy · all staff${monthly}`
        : `Policy: ${policyGroup(p)} (default ${days(type.defaultDaysPerYear)})${monthly}`;
    }
  }
}

/** The first word of a name, for "View May's applications". */
export function firstWord(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
