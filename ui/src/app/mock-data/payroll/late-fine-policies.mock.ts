import { LateFinePolicy } from '../../core/models/late-fine.models';
import { addMonths, startOfMonth, todayIso } from '../../shared/utilities/date.util';

/** SAMPLE DATA. Off until HR turns it on; the amounts are examples, not a recommendation. */
export const MOCK_LATE_FINE_POLICIES: LateFinePolicy[] = [
  {
    id: 1,
    companyId: null,
    mode: 'Off',
    effectiveFrom: addMonths(startOfMonth(todayIso()), 1),
    freeOccurrences: 0,
    capPercent: null,
    approvalReference: '',
    approvalDate: null,
    tiers: [
      { fromMinutes: 1, method: 'Fixed', value: 1000 },
      { fromMinutes: 16, method: 'Fixed', value: 2000 },
      { fromMinutes: 31, method: 'Fixed', value: 5000 },
      { fromMinutes: 61, method: 'PercentOfDailyRate', value: 50 },
    ],
  },
];
