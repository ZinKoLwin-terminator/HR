import { dayOffOn } from './attendance-calc';
import {
  ScheduleTimelineRow,
  dayNumber,
  dayRulesFor,
  describeSteps,
  representativeShiftId,
  resolveScheduledDay,
  rotationPreview,
  rotationStepOn,
  rotationStepsError,
  ROTATION_STEP_MESSAGES,
  scheduleContext,
  timelineRowKind,
  timelineRowOn,
  weekdayOf,
} from './shift-rotation';

// The golden cases of the shift rotation contract: the API's resolver tests hold the same table.
const A = 1;
const B = 2;
const SHIFTS = [
  { id: A, workDays: [1, 2, 3, 4, 5] }, // 08:00–17:00, Mon–Fri
  { id: B, workDays: [1, 2, 3, 4, 5] }, // 20:00–05:00 night shift, Mon–Fri
];
const P7A7B = 10;
const P4A2OFF = 11;
const PATTERNS = [
  {
    id: P7A7B,
    steps: [
      { sequence: 1, shiftId: A, days: 7 },
      { sequence: 2, shiftId: B, days: 7 },
    ],
  },
  {
    id: P4A2OFF,
    steps: [
      { sequence: 1, shiftId: A, days: 4 },
      { sequence: 2, shiftId: null, days: 2 },
    ],
  },
];
const context = scheduleContext(PATTERNS, SHIFTS);
const rotation = (patternId: number, anchor: string, from = anchor): ScheduleTimelineRow => ({
  id: 1,
  effectiveFrom: from,
  shiftId: null,
  rotationPatternId: patternId,
  rotationAnchorDate: anchor,
});

type Expected = 'A' | 'B' | 'Off';
const GOLDEN: [
  pattern: string,
  anchor: string,
  date: string,
  weekday: string,
  expected: Expected,
][] = [
  ['7A7B', '2027-01-04', '2027-01-04', 'Mon', 'A'],
  ['7A7B', '2027-01-04', '2027-01-10', 'Sun', 'A'],
  ['7A7B', '2027-01-04', '2027-01-11', 'Mon', 'B'],
  ['7A7B', '2027-01-04', '2027-01-17', 'Sun', 'B'],
  ['7A7B', '2027-01-04', '2027-01-18', 'Mon', 'A'],
  ['7A7B', '2027-01-04', '2028-02-29', 'Tue', 'A'],
  ['7A7B', '2027-01-04', '2028-12-31', 'Sun', 'B'],
  ['7A7B', '2026-12-28', '2027-01-11', 'Mon', 'A'],
  ['7A7B', '2026-12-28', '2027-01-18', 'Mon', 'B'],
  ['4A2OFF', '2027-01-01', '2027-01-01', 'Fri', 'A'],
  ['4A2OFF', '2027-01-01', '2027-01-03', 'Sun', 'A'],
  ['4A2OFF', '2027-01-01', '2027-01-04', 'Mon', 'A'],
  ['4A2OFF', '2027-01-01', '2027-01-05', 'Tue', 'Off'],
  ['4A2OFF', '2027-01-01', '2027-01-06', 'Wed', 'Off'],
  ['4A2OFF', '2027-01-01', '2027-01-07', 'Thu', 'A'],
  ['4A2OFF', '2027-01-01', '2028-02-29', 'Tue', 'Off'],
  ['4A2OFF', '2027-01-01', '2028-12-31', 'Sun', 'Off'],
];
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

describe('resolveScheduledDay: golden cases', () => {
  it.each(GOLDEN)('%s anchored %s on %s (%s) is %s', (pattern, anchor, date, weekday, expected) => {
    expect(WEEKDAY[weekdayOf(date)]).toBe(weekday);
    const id = pattern === '7A7B' ? P7A7B : P4A2OFF;
    const day = resolveScheduledDay([rotation(id, anchor)], A, date, context);
    const shiftId = expected === 'A' ? A : expected === 'B' ? B : null;
    expect(day).toEqual({
      shiftId,
      // The cycle decides: a working step is a work day on any weekday, an Off step never is.
      isWorkDay: expected !== 'Off',
      source: 'Rotation',
      rotationPatternId: id,
    });
  });
});

describe('resolveScheduledDay: timeline cases', () => {
  const timeline: ScheduleTimelineRow[] = [
    rotation(P7A7B, '2027-01-04'),
    { id: 2, effectiveFrom: '2027-01-20', shiftId: B },
  ];

  it('follows the rotation until the next row, then the fixed shift by its weekdays', () => {
    // 2027-01-19 (Tue) is day 15 of the cycle: A again.
    expect(resolveScheduledDay(timeline, A, '2027-01-19', context)).toEqual({
      shiftId: A,
      isWorkDay: true,
      source: 'Rotation',
      rotationPatternId: P7A7B,
    });
    // 2027-01-20 (Wed) onward: B on its weekdays.
    expect(resolveScheduledDay(timeline, A, '2027-01-20', context)).toEqual({
      shiftId: B,
      isWorkDay: true,
      source: 'Fixed',
      rotationPatternId: null,
    });
    // 2027-01-23 is a Saturday: B does not work it.
    expect(resolveScheduledDay(timeline, A, '2027-01-23', context)).toMatchObject({
      shiftId: B,
      isWorkDay: false,
      source: 'Fixed',
    });
  });

  it('uses the current shift by its weekdays before the first row', () => {
    expect(resolveScheduledDay(timeline, A, '2027-01-03', context)).toEqual({
      shiftId: A,
      isWorkDay: false, // a Sunday
      source: 'Default',
      rotationPatternId: null,
    });
    expect(resolveScheduledDay(timeline, A, '2026-12-31', context)).toMatchObject({
      shiftId: A,
      isWorkDay: true,
      source: 'Default',
    });
    expect(resolveScheduledDay([], null, '2026-12-31', context)).toMatchObject({
      shiftId: null,
      source: 'Default',
    });
  });

  it('has no shift on and after a Removed row', () => {
    const removed: ScheduleTimelineRow[] = [
      { id: 1, effectiveFrom: '2027-01-01', shiftId: A },
      { id: 2, effectiveFrom: '2027-02-01', shiftId: null, rotationPatternId: null },
    ];
    expect(resolveScheduledDay(removed, A, '2027-02-01', context)).toEqual({
      shiftId: null,
      isWorkDay: true,
      source: 'Removed',
      rotationPatternId: null,
    });
    expect(resolveScheduledDay(removed, A, '2027-01-31', context)).toMatchObject({
      shiftId: A,
      source: 'Fixed',
    });
  });

  it('breaks a tie between rows of the same day by the highest id, in any order', () => {
    const tie: ScheduleTimelineRow[] = [
      { id: 7, effectiveFrom: '2027-01-04', shiftId: B },
      { id: 3, effectiveFrom: '2027-01-04', shiftId: A },
    ];
    expect(timelineRowOn(tie, '2027-01-04')?.id).toBe(7);
    expect(resolveScheduledDay(tie, null, '2027-01-04', context).shiftId).toBe(B);
  });

  it('counts dates before the anchor backwards through the cycle', () => {
    // Anchor after the row start cannot be saved, but the arithmetic stays well defined.
    const early = [rotation(P4A2OFF, '2027-01-07', '2027-01-01')];
    // 2027-01-06 is the day before the anchor: the last Off day.
    expect(resolveScheduledDay(early, A, '2027-01-06', context).shiftId).toBeNull();
    expect(resolveScheduledDay(early, A, '2027-01-02', context).shiftId).toBe(A);
  });

  it('without a shift, uses the weekend of the context when one is given', () => {
    const weekend = scheduleContext(PATTERNS, SHIFTS, [0, 6]);
    expect(resolveScheduledDay([], null, '2027-01-02', weekend).isWorkDay).toBe(false);
    expect(resolveScheduledDay([], null, '2027-01-04', weekend).isWorkDay).toBe(true);
  });

  it('treats a shift missing from the catalog like no shift: the business weekend decides (as the API)', () => {
    const weekend = scheduleContext(PATTERNS, SHIFTS, [0, 6]);
    const fixedMissing: ScheduleTimelineRow[] = [
      { id: 1, effectiveFrom: '2027-01-01', shiftId: 99 },
    ];
    // 2027-01-02 is a Saturday, 2027-01-04 a Monday.
    expect(resolveScheduledDay(fixedMissing, A, '2027-01-02', weekend)).toEqual({
      shiftId: 99,
      isWorkDay: false,
      source: 'Fixed',
      rotationPatternId: null,
    });
    expect(resolveScheduledDay(fixedMissing, A, '2027-01-04', weekend).isWorkDay).toBe(true);
    // The default (no row) with a missing current shift, the same.
    expect(resolveScheduledDay([], 99, '2027-01-03', weekend)).toMatchObject({
      shiftId: 99,
      isWorkDay: false,
      source: 'Default',
    });
    // Without a weekend in the context, such a day is a working day.
    expect(resolveScheduledDay(fixedMissing, A, '2027-01-02', context).isWorkDay).toBe(true);
  });
});

describe('shift rotation helpers', () => {
  it('counts day numbers in UTC, without time zones', () => {
    expect(dayNumber('1970-01-01')).toBe(0);
    expect(dayNumber('2028-03-01') - dayNumber('2028-02-28')).toBe(2);
    expect(dayNumber('2027-01-18') - dayNumber('2027-01-04')).toBe(14);
  });

  it('tells the row kinds apart without reading shiftId alone', () => {
    expect(timelineRowKind({ shiftId: 1, rotationPatternId: null })).toBe('Fixed');
    expect(timelineRowKind({ shiftId: null, rotationPatternId: 3 })).toBe('Rotation');
    expect(timelineRowKind({ shiftId: null, rotationPatternId: null })).toBe('Removed');
    expect(timelineRowKind({ shiftId: null })).toBe('Removed');
  });

  it('walks the steps by sequence, not by array order', () => {
    const steps = [
      { sequence: 2, shiftId: null, days: 2 },
      { sequence: 1, shiftId: A, days: 4 },
    ];
    expect(rotationStepOn(steps, '2027-01-01', '2027-01-04')?.shiftId).toBe(A);
    expect(rotationStepOn(steps, '2027-01-01', '2027-01-05')?.shiftId).toBeNull();
    expect(rotationStepOn([], '2027-01-01', '2027-01-05')).toBeNull();
  });

  it('picks the first working step as the representative shift (D3)', () => {
    expect(
      representativeShiftId({
        steps: [
          { sequence: 2, shiftId: B },
          { sequence: 1, shiftId: null },
          { sequence: 3, shiftId: A },
        ],
      }),
    ).toBe(B);
    expect(representativeShiftId({ steps: [{ sequence: 1, shiftId: null }] })).toBeNull();
    expect(representativeShiftId(null)).toBeNull();
  });

  it('lets the cycle decide days off for the existing day-off rule (D2, D5)', () => {
    const sunday = resolveScheduledDay([rotation(P4A2OFF, '2027-01-01')], A, '2027-01-03', context);
    expect(dayOffOn('2027-01-03', dayRulesFor(sunday, { workDays: [1, 2, 3, 4, 5] }), [], 1)).toBe(
      null,
    );
    const off = resolveScheduledDay([rotation(P4A2OFF, '2027-01-01')], A, '2027-01-05', context);
    expect(dayOffOn('2027-01-05', dayRulesFor(off, null), [], 1)?.status).toBe('Weekend');
    // A holiday still wins over a working step.
    const holiday = [
      { date: '2027-01-03', name: 'Demo Day', type: 'Public' as const, companyId: null },
    ];
    expect(dayOffOn('2027-01-03', dayRulesFor(sunday, null), holiday, 1)?.status).toBe('Holiday');
    // Outside a rotation the shift's own weekdays stay in charge.
    const fixed = resolveScheduledDay([], A, '2027-01-03', context);
    expect(dayRulesFor(fixed, { workDays: [1, 2, 3, 4, 5] })).toEqual({
      workDays: [1, 2, 3, 4, 5],
    });
    expect(dayRulesFor(fixed, null)).toBeNull();
  });

  it('previews the days of a cycle and summarises the steps', () => {
    const preview = rotationPreview(PATTERNS[1].steps, '2027-01-01', '2027-01-04', 4);
    expect(preview.map((d) => [d.date, d.shiftId, d.sequence])).toEqual([
      ['2027-01-04', A, 1],
      ['2027-01-05', null, 2],
      ['2027-01-06', null, 2],
      ['2027-01-07', A, 1],
    ]);
    expect(describeSteps(PATTERNS[0].steps, (id) => (id === A ? 'A' : 'B'))).toBe('A 7d · B 7d');
  });
});

describe('rotationStepsError (the API order)', () => {
  const steps = (...list: [shiftId: number | null, days: number][]) =>
    list.map(([shiftId, days]) => ({ shiftId, days }));

  it('gives one message, the first that applies', () => {
    const m = ROTATION_STEP_MESSAGES;
    expect(rotationStepsError([])).toBe(m.noWorkingStep);
    expect(rotationStepsError(Array.from({ length: 367 }, () => ({ shiftId: A, days: 0 })))).toBe(
      m.tooManySteps,
    );
    expect(rotationStepsError(steps([null, 0]))).toBe(m.stepDays);
    expect(rotationStepsError(steps([A, 1.5]))).toBe(m.stepDays);
    expect(
      rotationStepsError(steps([null, 90], [null, 90], [null, 90], [null, 90], [null, 90])),
    ).toBe(m.cycleTooLong);
    expect(rotationStepsError(steps([null, 3]))).toBe(m.noWorkingStep);
    expect(rotationStepsError(steps([0, 3]))).toBe(m.inactiveShift);
    expect(rotationStepsError(steps([A, 90], [null, 90], [A, 90], [null, 90], [A, 6]))).toBeNull();
    expect(
      rotationStepsError(Array.from({ length: 366 }, () => ({ shiftId: A, days: 1 }))),
    ).toBeNull();
  });
});
