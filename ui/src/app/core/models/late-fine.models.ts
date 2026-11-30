import { Entity } from './common.models';

/**
 * LATE FINES ARE SAMPLE RULES. They are not legal advice: an organization needs its own legal
 * sign-off (and any approval the law requires) before it deducts anything from wages.
 */

/** Off: nothing is worked out. Preview: shown in the payroll review, never deducted. On: deducted. */
export type LateFineMode = 'Off' | 'Preview' | 'On';
export const LATE_FINE_MODES: readonly LateFineMode[] = ['Off', 'Preview', 'On'];

/**
 * Fixed: an amount per late day. PerMinute: an amount per late minute. PercentOfDailyRate: a
 * percentage of one day's basic pay. ProRata: basic pay for exactly the minutes missed (no value).
 */
export type LateFineMethod = 'Fixed' | 'PerMinute' | 'PercentOfDailyRate' | 'ProRata';
export const LATE_FINE_METHODS: readonly LateFineMethod[] = [
  'Fixed',
  'PerMinute',
  'PercentOfDailyRate',
  'ProRata',
];

/**
 * Applies from `fromMinutes` late up to the next tier (the last has no end). Only the start is
 * kept, so tiers can never overlap or leave a gap.
 */
export interface LateFineTier {
  fromMinutes: number;
  method: LateFineMethod;
  /** Amount or percentage; 0 for ProRata, and for a tier without a fine. */
  value: number;
}

/** The rule of one company, or of every company without its own (`companyId` null). */
export interface LateFinePolicy extends Entity {
  companyId: number | null;
  mode: LateFineMode;
  /** yyyy-MM-dd: earlier days are never fined. */
  effectiveFrom: string;
  /** Late days a month that are not fined. */
  freeOccurrences: number;
  /** Most that can be fined in a month, as % of the basic pay of the period. Required for On. */
  capPercent: number | null;
  /** The labour department's permission. Both are required for On. */
  approvalReference: string;
  approvalDate: string | null;
  tiers: LateFineTier[];
}

export interface FineWaiver {
  reason: string;
  by: string;
  on: string;
}

/** One late day as worked out when the payroll was processed. */
export interface PayslipFineDay {
  date: string;
  lateMinutes: number;
  /** Before free days and the monthly limit. */
  amount: number;
  /** How the amount was worked out, e.g. "16–30 min: 2,000". */
  rule: string;
  waiver: FineWaiver | null;
}

/** Snapshot on a payslip: later changes to the policy do not alter it. */
export interface PayslipFines {
  mode: 'Preview' | 'On';
  /** The days looked at (inside the period, the policy and the employment). */
  from: string;
  to: string;
  freeOccurrences: number;
  /** The most that can be charged on this payslip. */
  limit: number;
  days: PayslipFineDay[];
  /** Things HR should look at, e.g. half-day leave recorded without its half. */
  notes: string[];
  /** Fines after free and waived days, before the limit. */
  total: number;
  /** What is deducted (always 0 in Preview). */
  charged: number;
}

/** Why a period with fines cannot be approved yet. */
export interface LateFineIssue {
  payslipId: number;
  employeeCode: string;
  employeeName: string;
  date: string;
  /** Pending: an adjustment request is undecided. Changed: attendance changed after processing. */
  kind: 'Pending' | 'Changed';
}
