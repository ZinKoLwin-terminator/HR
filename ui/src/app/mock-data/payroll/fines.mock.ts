import { FinePolicy, FineType } from '../../core/models/fine.models';
import { addMonths, startOfMonth, todayIso } from '../../shared/utilities/date.util';

/** SAMPLE DATA. No type is deducted until somebody enters its approval. */
export const MOCK_FINE_TYPES: FineType[] = [
  {
    id: 1,
    code: 'LATE',
    name: 'Late fine',
    kind: 'Attendance',
    defaultAmount: null,
    carryOver: false,
    approvalReference: '',
    approvalDate: null,
    description: 'Late arrivals, by the attendance rules.',
    status: 'Active',
  },
];

/** SAMPLE DATA. Off until HR turns it on; the amounts are examples, not a recommendation. */
export const MOCK_FINE_POLICIES: FinePolicy[] = [
  {
    id: 1,
    companyId: null,
    mode: 'Off',
    effectiveFrom: addMonths(startOfMonth(todayIso()), 1),
    freeOccurrences: 0,
    capPercent: null,
    tiers: [
      { fromMinutes: 1, method: 'Fixed', value: 1000 },
      { fromMinutes: 16, method: 'Fixed', value: 2000 },
      { fromMinutes: 31, method: 'Fixed', value: 5000 },
      { fromMinutes: 61, method: 'PercentOfDailyRate', value: 50 },
    ],
  },
];
