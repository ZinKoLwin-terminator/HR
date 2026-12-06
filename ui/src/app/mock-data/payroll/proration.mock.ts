import { ProrationPolicy } from '../../core/models/payroll.models';
import { addMonths, startOfMonth, todayIso } from '../../shared/utilities/date.util';

/**
 * SAMPLE DATA. One fictional rule for every company: from next month, a part month is prorated on
 * a fixed 30-day month (amount × (30 − days not employed) ÷ 30). It starts next month so the
 * periods already in the demo keep their figures; change the month on Payroll → Salary Proration
 * to try it. Not a recommendation.
 */
export const MOCK_PRORATION_POLICIES: ProrationPolicy[] = [
  {
    id: 1,
    companyId: null,
    isActive: true,
    effectiveFrom: addMonths(startOfMonth(todayIso()), 1),
    method: 'FixedDays',
    fixedDays: 30,
  },
];
