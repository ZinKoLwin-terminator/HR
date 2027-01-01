import { SandwichLeaveRule } from '../../core/models/leave.models';
import { startOfMonth, todayIso } from '../../shared/utilities/date.util';

/** SAMPLE DATA. One rule for every company, switched off: turn it on at Leave → Sandwich Leave. */
export const MOCK_SANDWICH_LEAVE_RULES: SandwichLeaveRule[] = [
  {
    id: 1,
    companyId: null,
    holidayEnabled: false,
    weekendEnabled: false,
    exemptFromDays: 5,
    effectiveFrom: startOfMonth(todayIso()),
  },
];
