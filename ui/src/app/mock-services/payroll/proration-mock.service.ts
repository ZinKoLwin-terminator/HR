import { Injectable, inject } from '@angular/core';
import { ProrationPolicy } from '../../core/models/payroll.models';
import { ProrationPolicyDataService } from '../../core/services/data/payroll-data.services';
import {
  ProrationBasis,
  prorationBasisFor,
  prorationPolicyErrors,
  prorationPolicyFor,
  prorationUsesDays,
} from '../../core/utilities/proration';
import { MOCK_PRORATION_POLICIES } from '../../mock-data/payroll/proration.mock';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { CompanyMockService } from '../organization/organization-mock.services';

/**
 * Salary proration rules (demo), with the API's checks: one rule per scope, an existing company,
 * a known method (days 28–31 only for a method on days); only a company's own rule can be deleted.
 * Mock payroll processing reads them (see PayrollRunMockService).
 */
@Injectable({ providedIn: 'root' })
export class ProrationPolicyMockService
  extends InMemoryCrudService<ProrationPolicy>
  implements ProrationPolicyDataService
{
  private readonly companies = inject(CompanyMockService);
  protected readonly entityLabel = 'Proration rule';
  protected readonly activityCategory = 'payroll';

  constructor() {
    super(MOCK_PRORATION_POLICIES, 'proration_policies');
  }

  /** The company's own rule (even when it is inactive), otherwise the one for every company. */
  forCompany(companyId: number | null): ProrationPolicy | null {
    return prorationPolicyFor(this.store(), companyId);
  }

  /** The fixed month of the company in the month that starts on `monthStart`, or null (calendar days). */
  basisFor(companyId: number | null, monthStart: string): ProrationBasis | null {
    return prorationBasisFor(this.store(), companyId, monthStart);
  }

  protected override describe(entity: ProrationPolicy): string {
    const company = entity.companyId === null ? null : this.companies.findById(entity.companyId);
    return `${company?.name ?? 'All companies'} (${entity.isActive ? 'active' : 'inactive'})`;
  }

  protected override prepare(candidate: ProrationPolicy): void {
    candidate.companyId ??= null;
    candidate.fixedDays =
      prorationUsesDays(candidate.method) && candidate.fixedDays != null
        ? Number(candidate.fixedDays)
        : null;
  }

  protected override validate(candidate: ProrationPolicy): void {
    const { companyId } = candidate;
    if (companyId !== null && !this.companies.findById(companyId)) {
      this.validationError(`Company #${companyId} was not found.`);
    }
    if (this.store().some((p) => p.id !== candidate.id && p.companyId === companyId)) {
      this.validationError('A proration rule already exists for this scope.');
    }
    const errors = prorationPolicyErrors(candidate);
    if (Object.keys(errors).length > 0) {
      this.validationError('Please fix the highlighted fields.', errors);
    }
  }

  protected override beforeDelete(entity: ProrationPolicy): void {
    if (entity.companyId === null) {
      this.conflictError('The rule for every company cannot be deleted. Make it inactive instead.');
    }
  }
}
