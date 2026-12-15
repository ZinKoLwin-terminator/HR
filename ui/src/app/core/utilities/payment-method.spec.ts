import {
  OWN_BANK_ACCOUNT_MESSAGE,
  OWN_PAYMENT_METHOD_MESSAGE,
  PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT,
  PAYMENT_METHOD_OPTIONS,
  bankAccountLockReason,
  bankAccountRequired,
  hasAnyBankPart,
  hasBankAccount,
  inferPaymentMethod,
  isOwnEmployeeRecord,
  isPaymentMethod,
  missingBankParts,
  paymentMethodLabel,
  paymentMethodLockReason,
  paymentMethodNote,
} from './payment-method';

const EMPTY = { bankName: '', accountName: '', accountNumber: '' };
const FULL = { bankName: 'Sample Bank', accountName: 'MIA HARTLEY', accountNumber: '123456789012' };

describe('payment method rules', () => {
  it('labels the two methods and accepts nothing else', () => {
    expect(PAYMENT_METHOD_OPTIONS).toEqual([
      { value: 'Bank', label: 'Bank transfer' },
      { value: 'Cash', label: 'Cash' },
    ]);
    expect(paymentMethodLabel('Bank')).toBe('Bank transfer');
    expect(paymentMethodLabel('Cash')).toBe('Cash');
    expect(paymentMethodLabel(undefined)).toBe('—');
    expect(isPaymentMethod('Bank')).toBe(true);
    expect(isPaymentMethod('Cash')).toBe(true);
    expect(isPaymentMethod('bank')).toBe(false);
    expect(isPaymentMethod('Cheque')).toBe(false);
    expect(isPaymentMethod(null)).toBe(false);
  });

  it('tells a whole account from a partial one (the branch never counts)', () => {
    expect(hasBankAccount(FULL)).toBe(true);
    expect(hasBankAccount({ ...FULL, accountName: '  ' })).toBe(false);
    expect(hasAnyBankPart(EMPTY)).toBe(false);
    expect(hasAnyBankPart({ ...EMPTY, accountNumber: '1' })).toBe(true);
    expect(hasAnyBankPart(null)).toBe(false);
  });

  it('requires the whole account for Bank', () => {
    expect(bankAccountRequired('Bank', EMPTY)).toBe(true);
    expect(missingBankParts('Bank', EMPTY)).toEqual(['bankName', 'accountName', 'accountNumber']);
    expect(missingBankParts('Bank', { ...FULL, accountNumber: '' })).toEqual(['accountNumber']);
    expect(missingBankParts('Bank', FULL)).toEqual([]);
  });

  it('lets Cash leave the account empty, but all or nothing', () => {
    expect(bankAccountRequired('Cash', EMPTY)).toBe(false);
    expect(missingBankParts('Cash', EMPTY)).toEqual([]);
    expect(bankAccountRequired('Cash', { ...EMPTY, bankName: 'Sample Bank' })).toBe(true);
    expect(missingBankParts('Cash', { ...EMPTY, bankName: 'Sample Bank' })).toEqual([
      'accountName',
      'accountNumber',
    ]);
    expect(missingBankParts('Cash', FULL)).toEqual([]);
  });

  it('keeps an account on file required even for Cash (it cannot be removed)', () => {
    expect(bankAccountRequired('Cash', EMPTY, true)).toBe(true);
    expect(missingBankParts('Cash', FULL, true)).toEqual([]);
  });

  it('infers the method of a blank Excel cell from the bank name', () => {
    expect(inferPaymentMethod('Sample Bank')).toBe('Bank');
    expect(inferPaymentMethod('  ')).toBe('Cash');
    expect(inferPaymentMethod(null)).toBe('Cash');
  });

  it('notes a kept account or a missing one, only when the account may be seen', () => {
    expect(paymentMethodNote('Cash', true)).toContain('kept on file');
    expect(paymentMethodNote('Cash', false)).toBeNull();
    expect(paymentMethodNote('Bank', false)).toContain('paid in cash');
    expect(paymentMethodNote('Bank', true)).toBeNull();
    expect(paymentMethodNote('Bank', null)).toBeNull();
    expect(paymentMethodNote('Cash', null)).toBeNull();
  });

  it("knows the signed-in user's own record, and an account without an employee owns none", () => {
    expect(isOwnEmployeeRecord(7, 7)).toBe(true);
    expect(isOwnEmployeeRecord(7, 8)).toBe(false);
    expect(isOwnEmployeeRecord(7, null)).toBe(false);
    expect(isOwnEmployeeRecord(0, 0)).toBe(false);
  });

  it("locks the method when editing one's own record or without employees:EditBank", () => {
    // Creating: any method, whoever creates.
    expect(paymentMethodLockReason(false, false, false)).toBeNull();
    expect(paymentMethodLockReason(true, false, true)).toBeNull();
    expect(paymentMethodLockReason(true, false, false)).toBe(PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT);
    // One's own record: refused whatever the role, so that reason wins.
    expect(paymentMethodLockReason(true, true, true)).toBe(OWN_PAYMENT_METHOD_MESSAGE);
    expect(paymentMethodLockReason(true, true, false)).toBe(OWN_PAYMENT_METHOD_MESSAGE);
  });

  it("locks the bank account only on one's own record when editing", () => {
    expect(bankAccountLockReason(true, true)).toBe(OWN_BANK_ACCOUNT_MESSAGE);
    expect(bankAccountLockReason(true, false)).toBeNull();
    expect(bankAccountLockReason(false, true)).toBeNull();
  });
});
