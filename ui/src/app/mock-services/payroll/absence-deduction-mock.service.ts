import { Injectable, inject } from '@angular/core';
import { AbsenceDeductionPolicy } from '../../core/models/payroll.models';
import { AbsenceDeductionPolicyDataService } from '../../core/services/data/payroll-data.services';
import { absencePolicyErrors } from '../../core/utilities/absence-deduction';
import { bonusPolicyFor } from '../../core/utilities/attendance-bonus';
import { MOCK_ABSENCE_DEDUCTION_POLICIES } from '../../mock-data/payroll/absence-deduction.mock';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { CompanyMockService } from '../organization/organization-mock.services';

/**
 * Absence deduction rules (demo), with the API's checks: one rule per scope, an existing company,
 * a known divisor method (days 1–31 only for a fixed divisor); only a company's own rule can be
 * deleted. Mock payroll processing reads them (see PayrollRunMockService).
 */
@Injectable({ providedIn: 'root' })
export class AbsenceDeductionPolicyMockService
  extends InMemoryCrudService<AbsenceDeductionPolicy>
  implements AbsenceDeductionPolicyDataService
{
  private readonly companies = inject(CompanyMockService);
  protected readonly entityLabel = 'Absence deduction rule';
  protected readonly activityCategory = 'payroll';

  constructor() {
    super(MOCK_ABSENCE_DEDUCTION_POLICIES, 'absence_deduction_policies');
  }

  /** The company's own rule (even when it is inactive), otherwise the one for every company. */
  forCompany(companyId: number | null): AbsenceDeductionPolicy | null {
    return bonusPolicyFor(this.store(), companyId);
  }

  protected override describe(entity: AbsenceDeductionPolicy): string {
    const company = entity.companyId === null ? null : this.companies.findById(entity.companyId);
    return `${company?.name ?? 'All companies'} (${entity.isActive ? 'active' : 'inactive'})`;
  }

  protected override prepare(candidate: AbsenceDeductionPolicy): void {
    candidate.companyId ??= null;
    candidate.divisorDays =
      candidate.divisorMethod === 'FixedDays' && candidate.divisorDays != null
        ? Number(candidate.divisorDays)
        : null;
  }

  protected override validate(candidate: AbsenceDeductionPolicy): void {
    const { companyId } = candidate;
    if (companyId !== null && !this.companies.findById(companyId)) {
      this.validationError(`Company #${companyId} was not found.`);
    }
    if (this.store().some((p) => p.id !== candidate.id && p.companyId === companyId)) {
      this.validationError('An absence deduction rule already exists for this scope.');
    }
    const errors = absencePolicyErrors(candidate);
    if (Object.keys(errors).length > 0) {
      this.validationError('Please fix the highlighted fields.', errors);
    }
  }

  protected override beforeDelete(entity: AbsenceDeductionPolicy): void {
    if (entity.companyId === null) {
      this.conflictError('The rule for every company cannot be deleted. Make it inactive instead.');
    }
  }
}
