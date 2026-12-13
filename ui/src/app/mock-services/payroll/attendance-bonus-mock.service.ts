import { Injectable, inject } from '@angular/core';
import { AttendanceBonusPolicy } from '../../core/models/payroll.models';
import { AttendanceBonusPolicyDataService } from '../../core/services/data/payroll-data.services';
import { bonusPolicyErrors, bonusPolicyFor } from '../../core/utilities/attendance-bonus';
import { MOCK_ATTENDANCE_BONUS_POLICIES } from '../../mock-data/payroll/attendance-bonus.mock';
import { InMemoryCrudService } from '../in-memory-crud.service';
import {
  CompanyMockService,
  JobGradeMockService,
} from '../organization/organization-mock.services';
import { SalaryComponentMockService } from './payroll-setup-mock.services';

/**
 * Attendance bonus rules (demo), with the API's checks: one rule per scope, an existing active
 * earning component, existing job grades, valid tiers; only a company's own rule can be deleted.
 */
@Injectable({ providedIn: 'root' })
export class AttendanceBonusPolicyMockService
  extends InMemoryCrudService<AttendanceBonusPolicy>
  implements AttendanceBonusPolicyDataService
{
  private readonly companies = inject(CompanyMockService);
  private readonly grades = inject(JobGradeMockService);
  private readonly components = inject(SalaryComponentMockService);
  protected readonly entityLabel = 'Attendance bonus rule';
  protected readonly activityCategory = 'payroll';

  constructor() {
    super(MOCK_ATTENDANCE_BONUS_POLICIES, 'attendance_bonus_policies');
  }

  forCompany(companyId: number | null): AttendanceBonusPolicy | null {
    return bonusPolicyFor(this.store(), companyId);
  }

  protected override describe(entity: AttendanceBonusPolicy): string {
    const company = entity.companyId === null ? null : this.companies.findById(entity.companyId);
    return `${company?.name ?? 'All companies'} (${entity.isActive ? 'active' : 'inactive'})`;
  }

  protected override prepare(candidate: AttendanceBonusPolicy): void {
    candidate.companyId ??= null;
    candidate.salaryComponentId = Number(candidate.salaryComponentId);
    candidate.tiers = (candidate.tiers ?? []).map((t) => ({
      fromDays: Number(t.fromDays),
      amount: Number(t.amount),
    }));
    candidate.excludedJobGradeIds = [...new Set((candidate.excludedJobGradeIds ?? []).map(Number))];
  }

  protected override validate(candidate: AttendanceBonusPolicy): void {
    const { companyId } = candidate;
    if (companyId !== null && !this.companies.findById(companyId)) {
      this.validationError(`Company #${companyId} was not found.`);
    }
    if (this.store().some((p) => p.id !== candidate.id && p.companyId === companyId)) {
      this.validationError('An attendance bonus rule already exists for this scope.');
    }
    const errors = bonusPolicyErrors(candidate);
    if (Object.keys(errors).length > 0) {
      this.validationError('Please fix the highlighted fields.', errors);
    }
    const component = this.components.findById(candidate.salaryComponentId);
    if (!component || component.status !== 'Active' || component.type !== 'Earning') {
      const message = 'Choose an active earning component.';
      this.validationError(message, { salaryComponentId: message });
    }
    const unknown = candidate.excludedJobGradeIds.find((id) => !this.grades.findById(id));
    if (unknown !== undefined) {
      const message = `Job grade #${unknown} was not found.`;
      this.validationError(message, { excludedJobGradeIds: message });
    }
  }

  protected override beforeDelete(entity: AttendanceBonusPolicy): void {
    if (entity.companyId === null) {
      this.conflictError('The rule for every company cannot be deleted. Make it inactive instead.');
    }
  }
}
