import { Injectable, inject } from '@angular/core';
import { FineWaiver, LateFinePolicy } from '../../core/models/late-fine.models';
import { hasDates } from '../../core/models/leave.models';
import { lateMinutesFor } from '../../core/utilities/attendance-calc';
import { LateDay, policyErrors, policyFor } from '../../core/utilities/late-fine';
import { MOCK_LATE_FINE_POLICIES } from '../../mock-data/payroll/late-fine-policies.mock';
import { todayIso } from '../../shared/utilities/date.util';
import {
  AttendanceRecordMockService,
  ShiftMockService,
} from '../attendance/attendance-mock.services';
import { AttendanceAdjustmentMockService } from '../attendance/attendance-workflow-mock.services';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { LeaveApplicationMockService } from '../leave/leave-mock.services';
import { CompanyMockService } from '../organization/organization-mock.services';
import { persistedSignal } from '../persistence';

@Injectable({ providedIn: 'root' })
export class LateFinePolicyMockService extends InMemoryCrudService<LateFinePolicy> {
  private readonly companies = inject(CompanyMockService);

  protected readonly entityLabel = 'Late-fine rule';
  protected readonly activityCategory = 'payroll';

  constructor() {
    // Also there in empty-data mode: it is a setting (and Off), not a record.
    super(MOCK_LATE_FINE_POLICIES, 'late_fine_policies', MOCK_LATE_FINE_POLICIES);
  }

  forCompany(companyId: number): LateFinePolicy | null {
    return policyFor(this.store(), companyId);
  }

  protected override describe(entity: LateFinePolicy): string {
    const company = entity.companyId === null ? null : this.companies.findById(entity.companyId);
    return `${company?.name ?? 'All companies'} (${entity.mode})`;
  }

  protected override prepare(candidate: LateFinePolicy): void {
    candidate.approvalReference = candidate.approvalReference?.trim() ?? '';
    candidate.approvalDate ||= null;
    candidate.tiers = candidate.tiers.map((t) => ({
      ...t,
      value: t.method === 'ProRata' ? 0 : t.value,
    }));
  }

  protected override validate(candidate: LateFinePolicy): void {
    const { companyId } = candidate;
    if (companyId !== null && !this.companies.findById(companyId)) {
      this.validationError(`Company #${companyId} was not found.`);
    }
    if (this.store().some((p) => p.id !== candidate.id && p.companyId === companyId)) {
      this.validationError('A late-fine rule already exists for this scope.');
    }
    const errors = policyErrors(candidate, todayIso());
    if (Object.keys(errors).length > 0) {
      this.validationError('Please fix the highlighted fields.', errors);
    }
  }

  protected override beforeDelete(entity: LateFinePolicy): void {
    if (entity.companyId === null) {
      this.conflictError('The rule for every company cannot be deleted. Turn it off instead.');
    }
  }
}

interface WaiverRow extends FineWaiver {
  employeeId: number;
  date: string;
}

/** Which days of an employee are late for fines, and which of them HR has waived. */
@Injectable({ providedIn: 'root' })
export class LateFineDaysMockService {
  private readonly attendance = inject(AttendanceRecordMockService);
  private readonly adjustments = inject(AttendanceAdjustmentMockService);
  private readonly shifts = inject(ShiftMockService);
  private readonly leaves = inject(LeaveApplicationMockService);
  /** Kept apart from the payslips, so it survives Return to draft. */
  private readonly waivers = persistedSignal<WaiverRow[]>('late_fine_waivers', () => []);

  /**
   * Late days from `from` to `to`. Left out: days whose status is not a late one (e.g. approved as
   * Present), days off, and days of approved leave; after morning leave, late counts from the second
   * half of the shift. Half-day leave without its half is left out too, with a note.
   */
  collect(employeeId: number, from: string, to: string): { days: LateDay[]; notes: string[] } {
    const days: LateDay[] = [];
    const notes: string[] = [];
    const leaves = this.leaves
      .records()
      .filter((l) => l.employeeId === employeeId && l.status === 'Approved')
      .filter(hasDates);
    const records = this.attendance
      .records()
      .filter(
        (r) =>
          r.employeeId === employeeId &&
          r.date >= from &&
          r.date <= to &&
          r.lateMinutes > 0 &&
          (r.status === 'Late' || r.status === 'Half Day'),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const record of records) {
      if (this.attendance.dayOffOf(record)) continue;
      const leave = leaves.find((l) => l.startDate <= record.date && l.endDate >= record.date);
      let lateMinutes = record.lateMinutes;
      if (leave) {
        if (!leave.halfDay) continue;
        if (!leave.halfDayPeriod) {
          notes.push(
            `${record.date}: half-day leave ${leave.applicationNo} does not say which half, so the day is not fined.`,
          );
          continue;
        }
        const shift = this.shifts.findById(record.shiftId ?? -1);
        if (shift && record.checkIn) {
          lateMinutes = lateMinutesFor(shift, record.checkIn, leave.halfDayPeriod);
        }
      }
      if (lateMinutes > 0) days.push({ date: record.date, lateMinutes });
    }
    return { days, notes };
  }

  hasPendingAdjustment(employeeId: number, date: string): boolean {
    return this.adjustments
      .records()
      .some((a) => a.employeeId === employeeId && a.date === date && a.status === 'Pending');
  }

  waiverOf(employeeId: number, date: string): FineWaiver | null {
    const row = this.waivers().find((w) => w.employeeId === employeeId && w.date === date);
    return row ? { reason: row.reason, by: row.by, on: row.on } : null;
  }

  setWaiver(employeeId: number, date: string, waiver: FineWaiver | null): void {
    this.waivers.update((rows) => [
      ...rows.filter((w) => w.employeeId !== employeeId || w.date !== date),
      ...(waiver ? [{ employeeId, date, ...waiver }] : []),
    ]);
  }
}
