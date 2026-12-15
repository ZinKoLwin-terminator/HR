import { RotationPattern } from '../../core/models/attendance.models';

/**
 * SAMPLE DATA (fictional). Two demonstration cycles built from the demo shifts: Warehouse Morning
 * (2) and Warehouse Evening (3) alternating weekly, and Support Rotational (4) four days on, two
 * off. Neither is in use until someone assigns it.
 */
export const MOCK_ROTATION_PATTERNS: RotationPattern[] = [
  {
    id: 1,
    code: '7A7B',
    name: 'Two-week day/evening',
    color: '#0f9d76',
    status: 'Active',
    steps: [
      { sequence: 1, shiftId: 2, days: 7 },
      { sequence: 2, shiftId: 3, days: 7 },
    ],
    cycleDays: 14,
    inUse: false,
  },
  {
    id: 2,
    code: '4ON2OFF',
    name: 'Four on, two off',
    color: '#8a4fd1',
    status: 'Active',
    steps: [
      { sequence: 1, shiftId: 4, days: 4 },
      { sequence: 2, shiftId: null, days: 2 },
    ],
    cycleDays: 6,
    inUse: false,
  },
];
