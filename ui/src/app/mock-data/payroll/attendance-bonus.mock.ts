import { AttendanceBonusPolicy } from '../../core/models/payroll.models';
import { addMonths, startOfMonth, todayIso } from '../../shared/utilities/date.util';
import { MOCK_JOB_GRADES } from '../organization/job-grades.mock';
import { MOCK_SALARY_COMPONENTS } from './salary-setup.mock';

/**
 * SAMPLE DATA. One fictional rule for every company, active from last month: no day counted pays
 * 60,000, up to one day 30,000, more nothing. The top grade is left out. The amounts are examples,
 * not a recommendation.
 */
export const MOCK_ATTENDANCE_BONUS_POLICIES: AttendanceBonusPolicy[] = [
  {
    id: 1,
    companyId: null,
    isActive: true,
    effectiveFrom: addMonths(startOfMonth(todayIso()), -1),
    salaryComponentId: MOCK_SALARY_COMPONENTS.find((c) => c.code === 'ATT-BONUS')!.id,
    tiers: [
      { fromDays: 0, amount: 60000 },
      { fromDays: 0.5, amount: 30000 },
      { fromDays: 1.5, amount: 0 },
    ],
    excludedJobGradeIds: MOCK_JOB_GRADES.filter((g) => g.code === 'G9').map((g) => g.id),
  },
];
