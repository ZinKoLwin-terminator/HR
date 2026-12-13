import { AbsenceDeductionPolicy } from '../../core/models/payroll.models';
import { addMonths, startOfMonth, todayIso } from '../../shared/utilities/date.util';

/**
 * SAMPLE DATA. One fictional rule for every company: from next month, each absent day costs the
 * basic salary ÷ 30. It starts next month so the periods already in the demo keep their figures;
 * change the month on Payroll → Absence Deduction to try it. Not a recommendation.
 */
export const MOCK_ABSENCE_DEDUCTION_POLICIES: AbsenceDeductionPolicy[] = [
  {
    id: 1,
    companyId: null,
    isActive: true,
    effectiveFrom: addMonths(startOfMonth(todayIso()), 1),
    divisorMethod: 'FixedDays',
    divisorDays: 30,
  },
];
