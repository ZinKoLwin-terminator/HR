import {
  DEFAULT_OVERTIME_POLICY,
  StoredOvertimePolicy,
  everyDay,
} from '../../mock-data/payroll/overtime-policies.mock';
import { OvertimeRunInput, overtimeForRun } from './overtime-run';

type RunRecord = OvertimeRunInput['records'][number];

const record = (o: Partial<RunRecord> & { id: number }): RunRecord => ({
  employeeId: 1,
  date: '2026-11-05',
  startTime: '18:00',
  endTime: '20:00',
  status: 'Approved',
  decidedOn: '2026-11-06',
  ...o,
});

const policy = (o: Partial<StoredOvertimePolicy> = {}): StoredOvertimePolicy => ({
  ...DEFAULT_OVERTIME_POLICY,
  ...o,
});

const run = (
  records: RunRecord[],
  o: Partial<OvertimeRunInput> = {},
  policies: StoredOvertimePolicy[] = [policy()],
) =>
  overtimeForRun({
    employee: {
      id: 1,
      employeeCode: 'EMP001',
      companyId: 1,
      jobGradeId: 2,
      employmentType: 'Full-time',
      joiningDate: '2026-01-01',
      exitDate: null,
    },
    period: { startDate: '2026-11-01', endDate: '2026-11-30' },
    records,
    policies,
    isHandled: () => false,
    isLate: () => false,
    hasPayslip: true,
    previousProcessedOn: '2026-10-31',
    month: () => ({ basicSalary: 900000, workingDays: 20, components: [] }),
    day: () => ({ dayType: 'Normal', shiftHours: 8 }),
    punches: [],
    priorPaid: [],
    ...o,
  });

describe('overtimeForRun', () => {
  it('pays approved overtime inside the period only', () => {
    const result = run([
      record({ id: 1, endTime: '19:30' }),
      record({ id: 2, date: '2026-11-12', endTime: '19:00' }),
      record({ id: 3, date: '2026-10-31' }),
      record({ id: 4, date: '2026-12-01' }),
      record({ id: 5, status: 'Pending' }),
      record({ id: 6, employeeId: 2 }),
    ]);
    expect(result.overtimeMinutes).toBe(150);
    expect(result.rows.map((r) => r.overtimeRecordId)).toEqual([1, 2]);
    expect(result.rows[0]).toMatchObject({ policyId: 1, policyName: 'Default' });
    expect(result.warnings).toEqual([]);
  });

  it('leaves out an entry that a payslip of another run already has', () => {
    const result = run([record({ id: 1 }), record({ id: 2, date: '2026-11-06' })], {
      isHandled: (id) => id === 1,
    });
    expect(result.rows.map((r) => r.overtimeRecordId)).toEqual([2]);
  });

  it('leaves out entries outside the employment, with a warning', () => {
    const result = run(
      [
        record({ id: 1, date: '2026-11-02' }),
        record({ id: 2, date: '2026-11-03' }),
        record({ id: 3, date: '2026-11-10' }),
      ].map((r) => r),
      {
        employee: {
          id: 1,
          employeeCode: 'EMP001',
          companyId: 1,
          jobGradeId: 2,
          employmentType: 'Full-time',
          joiningDate: '2026-11-03',
          exitDate: '2026-11-09',
        },
      },
    );
    expect(result.rows.map((r) => r.overtimeRecordId)).toEqual([2]);
    expect(result.warnings).toEqual([
      'EMP001: 2 overtime entries outside the employment dates were left out.',
    ]);
  });

  /** The employee of the other tests, with other employment dates. */
  const employed = (joiningDate: string, exitDate: string | null) => ({
    id: 1,
    employeeCode: 'EMP001',
    companyId: 1,
    jobGradeId: 2,
    employmentType: 'Full-time' as const,
    joiningDate,
    exitDate,
  });

  it('mentions overtime outside the employment of people without a payslip in the run', () => {
    const outside = ['EMP001: 1 overtime entries outside the employment dates were left out.'];
    const left = run([record({ id: 1 })], {
      hasPayslip: false,
      employee: employed('2026-01-01', '2026-10-31'),
    });
    expect(left).toMatchObject({ rows: [], lines: [], overtimeMinutes: 0, warnings: outside });
    const joinsLater = run([record({ id: 1 })], {
      hasPayslip: false,
      employee: employed('2026-12-01', null),
    });
    expect(joinsLater.warnings).toEqual(outside);
    // Skipped (no salary): overtime inside the employment is neither paid nor mentioned.
    expect(run([record({ id: 1 })], { hasPayslip: false })).toMatchObject({
      rows: [],
      warnings: [],
    });
  });

  describe('late approvals', () => {
    const leftOut = [
      'EMP001: 1 overtime entries approved after their period was processed were not paid.',
    ];
    const outsideText = ['EMP001: 1 overtime entries outside the employment dates were left out.'];
    const next = [policy({ lateApproval: 'NextPeriod' })];

    it('of a leaver or a skipped employee are mentioned when they are never paid', () => {
      const leaver = { hasPayslip: false, employee: employed('2026-01-01', '2026-10-25') };
      expect(run([late], { isLate: () => true, ...leaver }).warnings).toEqual(leftOut);
      // Left before this period: nothing will pay it, whatever the policy says.
      expect(run([late], { isLate: () => true, ...leaver }, next)).toMatchObject({
        rows: [],
        warnings: leftOut,
      });
      const skipped = { isLate: () => true, hasPayslip: false };
      expect(run([late], skipped).warnings).toEqual(leftOut);
      // A later run can still pay it.
      expect(run([late], skipped, next).warnings).toEqual([]);
    });

    it('are mentioned by one run only: decided since the latest earlier run was processed', () => {
      const decided = (decidedOn: string, o: Partial<OvertimeRunInput> = {}) =>
        run([{ ...late, decidedOn }], {
          isLate: () => true,
          previousProcessedOn: '2026-11-03',
          ...o,
        }).warnings;
      expect(decided('2026-11-03')).toEqual(leftOut);
      expect(decided('2026-11-02')).toEqual([]);
      expect(decided('2026-11-02', { previousProcessedOn: null })).toEqual(leftOut);
      const outside = { employee: employed('2026-10-25', null) };
      expect(decided('2026-11-03', outside)).toEqual(outsideText);
      expect(decided('2026-11-02', outside)).toEqual([]);
      const leaver = { hasPayslip: false, employee: employed('2026-01-01', '2026-10-25') };
      expect(decided('2026-11-03', leaver)).toEqual(leftOut);
      expect(decided('2026-11-02', leaver)).toEqual([]);
    });

    const late = record({ id: 1, date: '2026-10-20', decidedOn: '2026-11-03' });
    const months = (date: string) => ({
      basicSalary: date.startsWith('2026-10') ? 800000 : 900000,
      workingDays: date.startsWith('2026-10') ? 22 : 20,
      components: [],
    });

    it('are paid in the next run at the rates of their own month', () => {
      const result = run([late], { isLate: () => true, month: months }, [
        policy({ lateApproval: 'NextPeriod' }),
      ]);
      expect(result.lines).toEqual([
        { code: 'OT', name: 'Overtime pay', amount: 13636.36, basis: '2 h × 4545.45 × 1.5' },
      ]);
      expect(result.warnings).toEqual([
        'EMP001: 1 overtime entries of earlier periods are paid in this run.',
      ]);
    });

    it('are left out with a warning when the policy excludes them', () => {
      const result = run([late], { isLate: () => true });
      expect(result.rows).toEqual([]);
      expect(result.warnings).toEqual([
        'EMP001: 1 overtime entries approved after their period was processed were not paid.',
      ]);
      // Decided before the latest run was processed: that run already said so.
      expect(run([{ ...late, decidedOn: '2026-10-30' }], { isLate: () => true }).warnings).toEqual(
        [],
      );
    });

    it('are not looked at when they were approved in time, or more than 12 months ago', () => {
      expect(run([late], {}, next).rows).toEqual([]);
      const old = record({ id: 2, date: '2025-10-31', decidedOn: '2026-11-03' });
      const oldest = record({ id: 3, date: '2025-11-01', decidedOn: '2026-11-03' });
      const result = run(
        [old, oldest],
        { isLate: () => true, period: { startDate: '2026-11-01', endDate: '2026-11-30' } },
        next,
      );
      // Joined in 2026, so neither is inside the employment; a long-serving employee keeps the newer one.
      expect(result.rows).toEqual([]);
      const serving = run(
        [old, oldest],
        {
          isLate: () => true,
          employee: {
            id: 1,
            employeeCode: 'EMP001',
            companyId: 1,
            jobGradeId: 2,
            employmentType: 'Full-time',
            joiningDate: '2020-01-01',
            exitDate: null,
          },
        },
        next,
      );
      expect(serving.rows.map((r) => r.overtimeRecordId)).toEqual([3]);
    });
  });

  it('refuses to pay without a policy for everyone on the date of an entry', () => {
    const later = [policy({ effectiveFrom: '2026-11-10' })];
    expect(() => run([record({ id: 1 })], {}, later)).toThrowError(
      expect.objectContaining({
        code: 'Conflict',
        message: 'No overtime policy for everyone is in force on 2026-11-05. Add one first.',
      }) as unknown as Error,
    );
    expect(run([record({ id: 1, date: '2026-11-12' })], {}, later).rows).toHaveLength(1);
  });

  it('counts a late entry as paid only when minutes of it are', () => {
    const short = record({ id: 1, date: '2026-10-20', endTime: '18:10' });
    const result = run([short], { isLate: () => true }, [policy({ lateApproval: 'NextPeriod' })]);
    expect(result.rows[0].note).toBe('Below the minimum of 15 minutes.');
    expect(result.warnings).toEqual([]);
  });

  it('warns once per reason, without amounts', () => {
    const records = [
      record({ id: 1 }),
      record({ id: 2, date: '2026-11-06' }),
      record({ id: 3, date: '2026-11-09' }),
    ];
    expect(run(records, {}, [policy({ monthlyCapMinutes: 150 })]).warnings).toEqual([
      'EMP001: 210 approved overtime minutes over a cap were not paid.',
    ]);
    expect(run(records, {}, [policy({ isEligible: false })]).warnings).toEqual([
      'EMP001: 360 approved overtime minutes were not paid (not eligible).',
    ]);
    // Never for a salary limit: it would reveal something about a salary. The payslip note stays.
    const limited = run(records, {}, [policy({ maxBasicSalary: 100 })]);
    expect(limited.warnings).toEqual([]);
    expect(limited.rows[0].note).toBe('Basic salary is above the policy limit.');
    expect(
      run(records, {}, [policy({ minutesSource: 'LowerOfApprovedAndActual' })]).warnings,
    ).toEqual(['EMP001: 3 overtime entries have no matching punches and were not paid.']);
    expect(
      run(records, { month: () => ({ basicSalary: 1, workingDays: 0, components: [] }) }).warnings,
    ).toEqual(['EMP001: overtime has no hourly rate because the month has no working days.']);
  });

  it('uses the policy of each date and the minutes other payslips paid for the caps', () => {
    const old = policy({ id: 1, effectiveTo: '2026-11-10', monthlyCapMinutes: 90 });
    const next = policy({
      id: 2,
      name: 'New',
      effectiveFrom: '2026-11-11',
      divisorMethod: null,
      rates: everyDay('FixedPerHour', 1700),
    });
    const result = run(
      [record({ id: 1 }), record({ id: 2, date: '2026-11-12' })],
      { priorPaid: [{ date: '2026-11-02', minutes: 30 }] },
      [old, next],
    );
    expect(result.rows.map((r) => [r.policyName, r.minutes])).toEqual([
      ['Default', 60],
      ['New', 120],
    ]);
    expect(result.lines.map((l) => l.basis)).toEqual(['1 h × 5625 × 1.5', '2 h × 1700']);
  });
});
