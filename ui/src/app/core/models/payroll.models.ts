import { Entity, RecordStatus } from './common.models';
import { PaymentMethod } from './employee.models';

/**
 * ALL PAYROLL FIGURES IN THIS APP ARE SAMPLE DATA produced from configurable
 * demonstration rules. They are not real tax, statutory or banking calculations.
 */

export type PayrollRunStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Paid';

export const PAYROLL_RUN_STATUSES: readonly PayrollRunStatus[] = [
  'Draft',
  'Pending Approval',
  'Approved',
  'Paid',
];

/** One payroll period (a calendar month) and its processing state. */
export interface PayrollRun extends Entity {
  periodName: string;
  year: number;
  /** 1–12 */
  month: number;
  startDate: string;
  endDate: string;
  payDate: string;
  status: PayrollRunStatus;
  employeeCount: number;
  /** Basic salary actually payable (after proration). */
  totalBasic: number;
  /** Earnings above basic (allowances, overtime). totalGross = totalBasic + totalAllowances. */
  totalAllowances: number;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  /** Notes from processing (employees skipped for a missing salary, overtime that was left out). */
  warnings: string[];
  processedOn: string | null;
  /** Who processed the run (API only; the person who processed it cannot approve it). */
  processedBy?: string | null;
  approvedBy: string | null;
  approvedOn: string | null;
  paidOn: string | null;
}

export type ComponentType = 'Earning' | 'Deduction';
export type CalculationMethod = 'Fixed' | 'PercentOfBasic' | 'PercentOfGross';

/** A reusable pay element: an allowance (earning) or a deduction. */
export interface SalaryComponent extends Entity {
  code: string;
  name: string;
  type: ComponentType;
  calculation: CalculationMethod;
  /** Amount for `Fixed`, otherwise a percentage (0–100). */
  value: number;
  description: string;
  status: RecordStatus;
}

/** A named set of components applied to employees (e.g. staff, management, executive). */
export interface SalaryStructure extends Entity {
  code: string;
  name: string;
  description: string;
  componentIds: number[];
  status: RecordStatus;
  /** ISO time (UTC) of the last save, status changes included. Set by the server; never sent. */
  modifiedAt?: string;
}

/**
 * Who is on a structure today (`GET /api/salary-structures/summary`): employees whose latest
 * assignment effective today is on it and who have not left. No salary figures.
 */
export interface SalaryStructureSummary {
  structureId: number;
  employeeCount: number;
  /** The first few employee ids (at most 5, by id), for avatars. */
  employeeIds: number[];
  /** Display name of whoever last saved the structure; null when unknown. */
  modifiedBy: string | null;
}

/** An employee's basic salary and structure from a date onwards. Newer rows supersede older ones. */
export interface SalaryAssignment extends Entity {
  employeeId: number;
  structureId: number;
  basicSalary: number;
  effectiveFrom: string;
  remarks: string;
}

/**
 * The values of the assign, revise or edit form, before saving. `assignmentId` is the row being
 * edited (left out of the neighbours and the date clash); leave it out for a new row.
 */
export interface SalaryPreviewRequest {
  employeeId: number;
  structureId: number;
  /** 0 is allowed so the form can preview before a salary is typed. */
  basicSalary: number;
  effectiveFrom: string;
  assignmentId?: number | null;
}

/** Another assignment of the same employee, next to the previewed one by date. */
export interface SalaryPreviewNeighbour {
  id: number;
  structureId: number;
  basicSalary: number;
  effectiveFrom: string;
}

/** A rule the form values break: the same field and message a save would return. */
export interface SalaryPreviewIssue {
  field: string;
  message: string;
}

/**
 * `POST /api/salary-assignments/preview`. Sample figures for a full month at the previewed basic
 * in the month of `effectiveFrom` (no proration, overtime or unpaid leave). Nothing is saved.
 */
export interface SalaryPreview {
  employeeId: number;
  gradeCode: string;
  gradeName: string;
  bandMin: number;
  bandMax: number;
  /** 0–100, clamped. */
  bandPosition: number;
  inBand: boolean;
  /** The assignment in force the day before `effectiveFrom`; null for a first salary. */
  previous: SalaryPreviewNeighbour | null;
  /** Last day the previous salary applies once this row is saved. */
  previousEndsOn: string | null;
  /** Change against the previous basic, one decimal; null for a first salary. */
  changePercent: number | null;
  /** When a later assignment already exists, the day it takes over from this one. */
  nextEffectiveFrom: string | null;
  basic: number;
  earnings: PayLine[];
  deductions: PayLine[];
  gross: number;
  totalDeductions: number;
  net: number;
  /** Every rule a save would reject (a save stops at the first). Empty when it can be saved. */
  issues: SalaryPreviewIssue[];
}

export interface PayLine {
  code: string;
  name: string;
  amount: number;
  /** How the amount was worked out, e.g. "10% of basic". */
  basis: string;
}

/**
 * How a payslip is paid: by bank transfer, or in cash (the employee's payment method is Cash, or it
 * is Bank without a usable bank account). A Cash payslip has no bank name and no account. The type
 * belongs to the employee, who chooses it; it is re-exported here for the payroll code.
 */
export type { PaymentMethod };

/** Snapshot of one employee's pay for one period (unaffected by later setup changes). */
export interface Payslip extends Entity {
  runId: number;
  periodName: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentId: number;
  departmentName: string;
  positionTitle: string;
  companyName: string;
  /** Null on a Cash payslip. */
  bankName: string | null;
  /** Masked, e.g. "•••• 4821". Null on a Cash payslip. */
  accountMasked: string | null;
  /** Bank or Cash. Missing on payslips stored before it existed: read with `isCashPayslip`. */
  paymentMethod?: PaymentMethod;
  /** Basic after proration for part-month employment. */
  basicSalary: number;
  earnings: PayLine[];
  deductions: PayLine[];
  grossSalary: number;
  totalDeductions: number;
  netSalary: number;
  periodDays: number;
  daysEmployed: number;
  /**
   * The days the basic and the Fixed components were paid for, of `paidDaysOf`: the days employed of
   * the period's days, or on a proration rule's fixed month its paid days of the fixed days (joined on
   * 27 December, 26 of 30 days not employed: 4 of 30). Missing on payslips stored before it existed:
   * read with `payslipPaidDays`.
   */
  paidDays?: number;
  paidDaysOf?: number;
  /**
   * How the basic was split when the salary changed in the period: "14/31 days × 600000 + 17/31 days ×
   * 700000". Null (or missing on older payslips) with one salary.
   */
  basicNote?: string | null;
  workingDays: number;
  unpaidLeaveDays: number;
  overtimeMinutes: number;
  generatedOn: string;
  /** "PS-000123" (API). */
  payslipNumber?: string;
  /** Address of the employing company, copied at processing (API; null on older payslips). */
  companyAddress?: string | null;
  /** Salary structure used, copied at processing (API; null on older payslips). */
  salaryStructureName?: string | null;
}

/** When the employee first opened a payslip in self-service (web "My payslips" or the mobile app). */
export interface PayslipView {
  payslipId: number;
  firstViewedAtUtc: string;
}

export interface PayslipFilter {
  runId: number | null;
  employeeId: number | null;
  departmentId: number | null;
}

// ---- Monthly pay items -------------------------------------------------------------------

/** Largest amount of one pay item. */
export const PAY_ITEM_MAX_AMOUNT = 1_000_000_000;
/** Longest note of a pay item. */
export const PAY_ITEM_NOTE_MAX_LENGTH = 200;

/**
 * A one-off amount for one employee in one month (`/api/pay-items`), such as a difference or an
 * extra allowance. The component's type gives the sign: an Earning is added to gross, a Deduction
 * is taken off. The component's own Fixed/Percent value is not used. One item per employee, month
 * and component (enter the sum when there are two). The note is internal and never on the payslip.
 */
export interface PayItem extends Entity {
  employeeId: number;
  year: number;
  /** 1–12 */
  month: number;
  componentId: number;
  componentType: ComponentType;
  /** Always positive, at most 2 decimals. */
  amount: number;
  note: string;
  /** The month's payroll period is past Draft: the item can no longer change. */
  locked: boolean;
  /**
   * Manual: entered by HR (or imported). AttendanceBonus: made by the attendance bonus generator;
   * any change by HR turns it into a Manual item, which the generator never touches again.
   */
  source: PayItemSource;
  /** Days the generator counted (leave + absence + not employed); null on a Manual item. */
  countedDays: number | null;
}

export type PayItemSource = 'Manual' | 'AttendanceBonus';

/** The fields of a pay item that are entered (POST, and PUT with the same employee). */
export interface PayItemInput {
  employeeId: number;
  year: number;
  month: number;
  componentId: number;
  amount: number;
  note: string;
}

export interface PayItemFilter {
  year: number | null;
  month: number | null;
  employeeId: number | null;
  componentId: number | null;
  departmentId: number | null;
}

/** Items of one component in a month. */
export interface PayItemComponentTotal {
  componentId: number;
  componentType: ComponentType;
  count: number;
  amount: number;
}

/** `GET /api/pay-items/summary?year&month`: the totals of the month and whether it is locked. */
export interface PayItemSummary {
  year: number;
  month: number;
  /** Status of the month's payroll period; null when no period exists yet. */
  runStatus: PayrollRunStatus | null;
  /** True when the period exists and is not Draft: items cannot be added, changed or deleted. */
  locked: boolean;
  components: PayItemComponentTotal[];
}

// ---- Salary proration ---------------------------------------------------------------------

/**
 * How a part month (joining or leaving in the month) prorates the basic salary and the Fixed
 * components: by calendar days (days employed ÷ days of the month, the default) or on a fixed month
 * of `fixedDays` days ((fixed days − calendar days not employed) ÷ fixed days, between 0 and 1), or
 * DaysEmployed: calendar days employed ÷ `fixedDays`, at most the whole amount.
 */
export type ProrationMethod = 'CalendarDays' | 'FixedDays' | 'DaysEmployed';

/**
 * The salary proration rule of one company, or of every company without its own (`companyId`
 * null), at `/api/proration-policies`. Without an active rule payroll prorates by calendar days.
 */
export interface ProrationPolicy extends Entity {
  companyId: number | null;
  isActive: boolean;
  /** yyyy-MM-01: earlier months are prorated by calendar days. */
  effectiveFrom: string;
  method: ProrationMethod;
  /** 28–31 for FixedDays and DaysEmployed; null otherwise. */
  fixedDays: number | null;
}

// ---- Absence deduction -------------------------------------------------------------------

/**
 * What the basic salary is divided by for the cost of one absent day: a fixed number of days
 * (`divisorDays`), the working days of the month (as unpaid leave) or its calendar days.
 */
export type AbsenceDivisorMethod = 'FixedDays' | 'WorkingDays' | 'CalendarDays';

/**
 * The absence deduction rule of one company, or of every company without its own (`companyId`
 * null), at `/api/absence-policies`. Payroll deducts each absent day of the month (the absent days
 * of the attendance bonus count) at basic ÷ divisor as the payslip line ABS. No rule, no deduction.
 */
export interface AbsenceDeductionPolicy extends Entity {
  companyId: number | null;
  isActive: boolean;
  /** yyyy-MM-01: months before it are never deducted. */
  effectiveFrom: string;
  divisorMethod: AbsenceDivisorMethod;
  /** 1–31 for FixedDays; null otherwise. */
  divisorDays: number | null;
}

// ---- Attendance bonus --------------------------------------------------------------------

/** From `fromDays` counted days up to the next tier (the last has no end). Counts move in 0.5 steps. */
export interface AttendanceBonusTier {
  fromDays: number;
  amount: number;
}

/**
 * The attendance bonus rule of one company, or of every company without its own (`companyId` null),
 * at `/api/bonus-policies`. The generator pays the tier of the days counted in a month (approved
 * leave of any type, absence, and scheduled days before joining or after exit) as a pay item of the
 * earning component `salaryComponentId`. Employees of an excluded job grade get none.
 */
export interface AttendanceBonusPolicy extends Entity {
  companyId: number | null;
  isActive: boolean;
  /** yyyy-MM-01: months before it get no bonus. */
  effectiveFrom: string;
  salaryComponentId: number;
  /** The first starts at 0 days; ascending. */
  tiers: AttendanceBonusTier[];
  excludedJobGradeIds: number[];
}

/**
 * New / Updated / Removed / Unchanged: the generated item of the employee. KeptManual: HR entered
 * or changed the item, so it is left alone. Excluded: the job grade gets no bonus (a generated item
 * is removed). Own: the caller's own item, never changed by the caller.
 */
export type AttendanceBonusAction =
  'New' | 'Updated' | 'Removed' | 'Unchanged' | 'KeptManual' | 'Excluded' | 'Own';

export interface AttendanceBonusRow {
  employeeId: number;
  /** Employee code and name. */
  code: string;
  name: string;
  /** Days counted, by reason (0.5 steps). */
  leave: number;
  absent: number;
  notEmployed: number;
  count: number;
  /** The bonus of the count (0 when none). */
  amount: number;
  action: AttendanceBonusAction;
  /** A pending leave request or attendance adjustment touches a counted day. */
  disputed: boolean;
}

/** `POST /api/pay-items/generate-attendance-bonus`: `saved` false is a preview. */
export interface AttendanceBonusGeneration {
  saved: boolean;
  /** The month is not over: days from today on count only when on approved leave. */
  provisional: boolean;
  rows: AttendanceBonusRow[];
  notes: string[];
}
