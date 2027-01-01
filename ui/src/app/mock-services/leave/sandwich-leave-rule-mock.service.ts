import { Injectable, inject } from '@angular/core';
import { SandwichLeaveRule } from '../../core/models/leave.models';
import { SandwichLeaveRuleDataService } from '../../core/services/data/leave-data.services';
import { sandwichRuleErrors, sandwichRuleFor } from '../../core/utilities/sandwich-leave';
import { MOCK_SANDWICH_LEAVE_RULES } from '../../mock-data/leave/sandwich-leave-rules.mock';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { CompanyMockService } from '../organization/organization-mock.services';

/** Sandwich leave rules (demo), with the API's checks: one per scope; only a company's own can go. */
@Injectable({ providedIn: 'root' })
export class SandwichLeaveRuleMockService
  extends InMemoryCrudService<SandwichLeaveRule>
  implements SandwichLeaveRuleDataService
{
  private readonly companies = inject(CompanyMockService);
  protected readonly entityLabel = 'Sandwich leave rule';
  protected readonly activityCategory = 'leave';

  constructor() {
    super(MOCK_SANDWICH_LEAVE_RULES, 'sandwich_leave_rules');
  }

  forCompany(companyId: number | null | undefined): SandwichLeaveRule | null {
    return sandwichRuleFor(this.store(), companyId);
  }

  protected override describe(entity: SandwichLeaveRule): string {
    const company = entity.companyId === null ? null : this.companies.findById(entity.companyId);
    const onOff = (on: boolean) => (on ? 'on' : 'off');
    return `${company?.name ?? 'All companies'} (holidays ${onOff(entity.holidayEnabled)}, weekends ${onOff(entity.weekendEnabled)})`;
  }

  protected override prepare(candidate: SandwichLeaveRule): void {
    candidate.companyId ??= null;
    candidate.exemptFromDays ??= null;
  }

  protected override validate(candidate: SandwichLeaveRule): void {
    const { companyId } = candidate;
    if (companyId !== null && !this.companies.findById(companyId)) {
      this.validationError(`Company #${companyId} was not found.`);
    }
    if (this.store().some((r) => r.id !== candidate.id && r.companyId === companyId)) {
      this.validationError('A sandwich leave rule already exists for this scope.');
    }
    const errors = sandwichRuleErrors(candidate);
    if (Object.keys(errors).length > 0) {
      this.validationError('Please fix the highlighted fields.', errors);
    }
  }

  protected override beforeDelete(entity: SandwichLeaveRule): void {
    if (entity.companyId === null) {
      this.conflictError('The rule for every company cannot be deleted. Turn it off instead.');
    }
  }
}
