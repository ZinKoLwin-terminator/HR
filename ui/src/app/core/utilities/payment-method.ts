import { BankDetails, PaymentMethod } from '../models/employee.models';
import { isOwnBackground } from './employee-background';

// How an employee's salary is paid (Bank or Cash), which bank details that asks for, and who may
// change them. The same rules as the API: the employee form, the mock services and the Excel import
// all use them.

export const PAYMENT_METHODS: readonly PaymentMethod[] = ['Bank', 'Cash'];

/** A new employee is paid by bank transfer unless HR chooses Cash. */
export const DEFAULT_PAYMENT_METHOD: PaymentMethod = 'Bank';

/** Field error of an unknown payment method (the API's text). */
export const PAYMENT_METHOD_ERROR = 'Choose Bank or Cash.';

/** Hint on the bank fields of a Cash employee without an account on file. */
export const CASH_BANK_HINT = 'Leave empty to pay salary in cash, or keep an account on file.';

/** Hint on the bank fields of a Cash employee whose account stays on file. */
export const CASH_KEEPS_ACCOUNT_HINT =
  'The account stays on file; salary is paid in cash while the method is Cash.';

const LABELS: Record<PaymentMethod, string> = { Bank: 'Bank transfer', Cash: 'Cash' };

/** "Bank transfer" or "Cash". */
export function paymentMethodLabel(method: PaymentMethod | null | undefined): string {
  return method ? LABELS[method] : '—';
}

/** The choice shown on forms: Bank transfer / Cash. */
export const PAYMENT_METHOD_OPTIONS: readonly { value: PaymentMethod; label: string }[] =
  PAYMENT_METHODS.map((value) => ({ value, label: LABELS[value] }));

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return value === 'Bank' || value === 'Cash';
}

/** The three bank fields that make an account (the branch is always optional). */
export type BankAccountParts = Pick<BankDetails, 'bankName' | 'accountName' | 'accountNumber'>;

export const BANK_ACCOUNT_PARTS: readonly (keyof BankAccountParts)[] = [
  'bankName',
  'accountName',
  'accountNumber',
];

const filled = (value: string | null | undefined): boolean => (value ?? '').trim() !== '';

/** True when at least one of bank name, account holder and account number is given. */
export function hasAnyBankPart(parts: Partial<BankAccountParts> | null | undefined): boolean {
  return BANK_ACCOUNT_PARTS.some((key) => filled(parts?.[key]));
}

/** True when bank name, account holder and account number are all given. */
export function hasBankAccount(parts: Partial<BankAccountParts> | null | undefined): boolean {
  return BANK_ACCOUNT_PARTS.every((key) => filled(parts?.[key]));
}

/**
 * Whether the three bank fields must be filled. Bank: always. Cash: all or nothing, so only once
 * one of them is given, or when an account is already on file (there is no way to remove one: the
 * employee can keep it and be paid in cash).
 *
 * The form applies this only to bank fields the user may edit: a user who cannot see or change
 * them is never blocked by it (the server does not require an account for Bank either).
 */
export function bankAccountRequired(
  method: PaymentMethod | null | undefined,
  parts: Partial<BankAccountParts> | null | undefined,
  accountOnFile = false,
): boolean {
  return method !== 'Cash' || accountOnFile || hasAnyBankPart(parts);
}

/** The bank fields still missing under {@link bankAccountRequired}; empty when nothing is. */
export function missingBankParts(
  method: PaymentMethod | null | undefined,
  parts: Partial<BankAccountParts> | null | undefined,
  accountOnFile = false,
): (keyof BankAccountParts)[] {
  if (!bankAccountRequired(method, parts, accountOnFile)) return [];
  return BANK_ACCOUNT_PARTS.filter((key) => !filled(parts?.[key]));
}

/**
 * The method of an Excel row that leaves it blank: Bank when the row gives a bank name, otherwise
 * Cash.
 */
export function inferPaymentMethod(bankName: string | null | undefined): PaymentMethod {
  return filled(bankName) ? 'Bank' : 'Cash';
}

// ---- Who may change the method and the account (the API's 403 rules) ----------------------------

/** The API's refusal (403) when the caller changes the payment method of their own record. */
export const OWN_PAYMENT_METHOD_MESSAGE = 'You cannot change your own payment method.';

/** The API's refusal (403) when a caller without `employees:EditBank` changes the method. */
export const PAYMENT_METHOD_NEEDS_EDIT_BANK_MESSAGE =
  'Changing the payment method needs the bank account permission (employees:EditBank).';

/** The API's refusal (403) when the caller changes the bank account of their own record. */
export const OWN_BANK_ACCOUNT_MESSAGE = 'You cannot change your own bank account.';

/** Hint on the read-only method of a user without `employees:EditBank`. */
export const PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT =
  'Only a user with the bank account permission can change the payment method.';

/**
 * True when the employee is the signed-in user's own record: the very rule of the background
 * ({@link isOwnBackground}), so an account without a linked employee owns no record.
 */
export function isOwnEmployeeRecord(
  employeeId: number,
  signedInEmployeeId: number | null,
): boolean {
  return isOwnBackground(employeeId, signedInEmployeeId);
}

/**
 * Why the payment method of an employee being EDITED is read-only, or null when it may be changed.
 * The API refuses a different method on one's own record, and from a caller without
 * `employees:EditBank` (sending the unchanged method is always fine). Creating has no such rule.
 * UX only: the server enforces.
 */
export function paymentMethodLockReason(
  editing: boolean,
  ownRecord: boolean,
  canEditBank: boolean,
): string | null {
  if (!editing) return null;
  if (ownRecord) return OWN_PAYMENT_METHOD_MESSAGE;
  return canEditBank ? null : PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT;
}

/**
 * Why the bank fields of an employee being EDITED are read-only because of whose record it is, or
 * null. (A user without `employees:EditBank` gets read-only fields as well; that is the role, not
 * this rule.) UX only: the server enforces.
 */
export function bankAccountLockReason(editing: boolean, ownRecord: boolean): string | null {
  return editing && ownRecord ? OWN_BANK_ACCOUNT_MESSAGE : null;
}

/**
 * A short note next to the method on the profile, or null. `hasAccount` is null when the user may
 * not see the bank account (nothing is said about it then).
 */
export function paymentMethodNote(
  method: PaymentMethod | null | undefined,
  hasAccount: boolean | null,
): string | null {
  if (hasAccount === null) return null;
  if (method === 'Cash') {
    return hasAccount ? 'A bank account is kept on file but not paid into.' : null;
  }
  return hasAccount ? null : 'No bank account yet: payslips are paid in cash until one is added.';
}
