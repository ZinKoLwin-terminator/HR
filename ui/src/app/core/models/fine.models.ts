import { Entity, RecordStatus } from './common.models';

/**
 * FINES ARE SAMPLE RULES. They are not legal advice: an organization needs its own legal sign-off
 * (and any approval the law requires) before it deducts anything from wages.
 */

// ---- Types -------------------------------------------------------------------------------

/** Attendance: worked out from late arrivals (a single, built-in type). Manual: entered by HR. */
export type FineKind = 'Attendance' | 'Manual';

export interface FineType extends Entity {
  code: string;
  name: string;
  kind: FineKind;
  /** What a new fine of the type starts with. */
  defaultAmount: number | null;
  /** True: what the monthly limit leaves over is deducted in later months. False: it is dropped. */
  carryOver: boolean;
  /** The labour department's permission. Payroll deducts the type only once it has one. */
  approvalReference: string;
  approvalDate: string | null;
  description: string;
  status: RecordStatus;
}

// ---- Attendance rule ---------------------------------------------------------------------

/** Off: nothing. Preview: generating only shows the fines. On: generating makes pending fines. */
export type FinePolicyMode = 'Off' | 'Preview' | 'On';
export const FINE_POLICY_MODES: readonly FinePolicyMode[] = ['Off', 'Preview', 'On'];

/**
 * Fixed: an amount per late day. PerMinute: an amount per late minute. PercentOfDailyRate: a
 * percentage of one day's basic pay. ProRata: basic pay for exactly the minutes missed (no value).
 */
export type FineMethod = 'Fixed' | 'PerMinute' | 'PercentOfDailyRate' | 'ProRata';
export const FINE_METHODS: readonly FineMethod[] = [
  'Fixed',
  'PerMinute',
  'PercentOfDailyRate',
  'ProRata',
];

/** Applies from `fromMinutes` late up to the next tier (the last has no end). */
export interface FinePolicyTier {
  fromMinutes: number;
  method: FineMethod;
  /** Amount or percentage; 0 for ProRata, and for a tier without a fine. */
  value: number;
}

/** The attendance rule of one company, or of every company without its own (`companyId` null). */
export interface FinePolicy extends Entity {
  companyId: number | null;
  mode: FinePolicyMode;
  /** yyyy-MM-dd: earlier days are never fined. */
  effectiveFrom: string;
  /** Late days a month that are not fined. */
  freeOccurrences: number;
  /** Most that is deducted in a month for staff (manual) fines, as % of basic; late fines do not count. Required for On. */
  capPercent: number | null;
  tiers: FinePolicyTier[];
}

// ---- Fines -------------------------------------------------------------------------------

/**
 * Approved fines are "In payroll" while an unpaid period holds them and "Deducted" when nothing is
 * left; a carried-over rest makes them Approved again.
 */
export type FineState = 'Pending' | 'Approved' | 'In payroll' | 'Deducted' | 'Waived' | 'Rejected';
export const FINE_STATES: readonly FineState[] = [
  'Pending',
  'Approved',
  'In payroll',
  'Deducted',
  'Waived',
  'Rejected',
];

export interface Fine extends Entity {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentId: number;
  departmentName: string;
  fineTypeId: number;
  typeCode: string;
  typeName: string;
  date: string;
  amount: number;
  /** HR's reason; empty on attendance fines. */
  reason: string;
  /** Null for a fine HR entered. */
  lateMinutes: number | null;
  /** How an attendance fine was worked out, e.g. "16–30 min: 2,000". */
  ruleText: string;
  state: FineState;
  /** Deducted so far, dropped (above the limit, not carried over) and still to deduct. */
  charged: number;
  dropped: number;
  remaining: number;
  decidedBy: string | null;
  decidedOn: string | null;
  decisionReason: string | null;
}

/**
 * A fine as its employee sees it. A payroll period counts only once it is approved: until then the
 * fine is shown as Approved. Rejected fines are never listed.
 */
export interface MyFine extends Entity {
  typeName: string;
  date: string;
  amount: number;
  reason: string;
  lateMinutes: number | null;
  ruleText: string;
  state: FineState;
  deducted: number;
  remaining: number;
  /** The reason of a waiver. */
  decisionReason: string | null;
}

export interface MyFineTotals {
  pending: number;
  toDeduct: number;
  deducted: number;
}

/** The fields of a fine HR enters. */
export interface FineInput {
  employeeId: number;
  fineTypeId: number;
  date: string;
  amount: number;
  reason: string;
}

export interface FineFilter {
  employeeId: number | null;
  fineTypeId: number | null;
  companyId: number | null;
  departmentId: number | null;
  state: FineState | null;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface FineStateTotal {
  state: FineState;
  count: number;
  amount: number;
}

/** The fines of one employee (rejected and waived ones left out). */
export interface FineStaffRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentName: string;
  count: number;
  pending: number;
  amount: number;
  charged: number;
  remaining: number;
}

export interface FineApproval {
  approved: number;
  skipped: { id: number; employeeCode: string; date: string; reason: string }[];
}

/**
 * Removed: the day is no longer late. Differs: already decided with other figures (reopen it first).
 * Free: one of the free days. Preview: the rule only shows.
 */
export type FineGenerationAction =
  'New' | 'Updated' | 'Unchanged' | 'Removed' | 'Differs' | 'Free' | 'Preview';

export interface FineGenerationRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  date: string;
  lateMinutes: number;
  amount: number;
  ruleText: string;
  action: FineGenerationAction;
  /** An attendance adjustment of the day is undecided: the fine cannot be approved yet. */
  disputed: boolean;
}

export interface FineGeneration {
  saved: boolean;
  rows: FineGenerationRow[];
  notes: string[];
}

/** Why a payroll period with attendance fines cannot be approved. */
export interface FineIssue {
  fineId: number;
  employeeCode: string;
  employeeName: string;
  date: string;
  /** Pending: an adjustment is undecided. Changed: attendance changed after the fine was made. */
  kind: 'Pending' | 'Changed';
}
