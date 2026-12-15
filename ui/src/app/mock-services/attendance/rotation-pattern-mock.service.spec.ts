import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { RotationPattern } from '../../core/models/attendance.models';
import { AppError, CreateModel } from '../../core/models/common.models';
import { EmployeeListItem } from '../../core/models/employee.models';
import {
  AttendanceRecordDataService,
  HolidayDataService,
  RotationPatternDataService,
  ShiftAssignmentDataService,
  ShiftDataService,
  WorkScheduleDataService,
} from '../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import { weekdayOf } from '../../core/utilities/shift-rotation';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { OvertimeContextMockService } from '../payroll/overtime-policy-mock.service';
import { provideMockDataServices } from '../provide-mock-data-services';
import { ActivityMockService } from '../activity/activity-mock.service';
import { AttendanceRecordMockService } from './attendance-mock.services';
import { ROTATION_PATTERN_MESSAGES } from './rotation-pattern-mock.service';

// Demo shifts: 1 GEN 09:00–18:00 Mon–Fri, 2 WH-AM, 3 WH-PM, 4 SUP, 5 NIGHT 22:00–06:00 (inactive).
const GEN = 1;
const WH_AM = 2;
const WH_PM = 3;
const SUP = 4;
const NIGHT = 5;

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
    ],
  });
  return {
    patterns: TestBed.inject(RotationPatternDataService),
    assignments: TestBed.inject(ShiftAssignmentDataService),
    employees: TestBed.inject(EmployeeDataService),
    shifts: TestBed.inject(ShiftDataService),
    holidays: TestBed.inject(HolidayDataService),
    schedule: TestBed.inject(WorkScheduleDataService),
    records: TestBed.inject(AttendanceRecordDataService),
  };
}

/** The newest activity messages first (entries are added at the top). */
const messages = (limit: number): string[] =>
  TestBed.inject(ActivityMockService)
    .snapshot(500)
    .map((e) => e.message)
    .filter((m) => m.startsWith('Rotation') || m.startsWith('Shift'))
    .slice(0, limit);

const fail = async (request: Promise<unknown>): Promise<AppError> => {
  try {
    await request;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected the call to fail');
};

const pattern = (
  code: string,
  steps: [shiftId: number | null, days: number][],
  extra: Partial<RotationPattern> = {},
): CreateModel<RotationPattern> => ({
  code,
  name: `${code} demo`,
  color: '#3f6fd8',
  status: 'Active',
  steps: steps.map(([shiftId, days], i) => ({ sequence: i + 1, shiftId, days })),
  cycleDays: 0,
  inUse: false,
  ...extra,
});

/** The Monday after today (always in the future, so a move to it is scheduled). */
function nextMonday(): string {
  const today = todayIso();
  return addDays(today, 7 - ((weekdayOf(today) + 6) % 7));
}

describe('RotationPatternMockService', () => {
  afterEach(() => vi.useRealTimers());

  it('lists the fictional demo patterns with their cycle and in-use state', async () => {
    const { patterns } = setup();
    const all = await firstValueFrom(patterns.getAll());
    expect(all.map((p) => [p.code, p.cycleDays, p.inUse])).toEqual([
      ['7A7B', 14, false],
      ['4ON2OFF', 6, false],
    ]);
  });

  it('creates a pattern: sequence is the array order and the cycle is the sum of the days', async () => {
    const { patterns } = setup();
    const created = await firstValueFrom(
      patterns.create({
        ...pattern('2D2N', []),
        steps: [
          { sequence: 9, shiftId: WH_AM, days: 2 },
          { sequence: 3, shiftId: null, days: 1 },
        ],
      }),
    );
    expect(created.steps).toEqual([
      { sequence: 1, shiftId: WH_AM, days: 2 },
      { sequence: 2, shiftId: null, days: 1 },
    ]);
    expect(created.cycleDays).toBe(3);
    expect(created.inUse).toBe(false);
  });

  it('refuses invalid patterns with the API field messages', async () => {
    const { patterns, shifts } = setup();
    const m = ROTATION_PATTERN_MESSAGES;
    const field = async (model: CreateModel<RotationPattern>, key: string) =>
      (await fail(firstValueFrom(patterns.create(model)))).fieldErrors?.[key];

    expect(await field(pattern('7a 7b', [[GEN, 1]]), 'code')).toBe(m.codeInvalid);
    // Any letter case is accepted and stored upper case, so "7a7b" is the existing "7A7B".
    expect(await field(pattern('7a7b', [[GEN, 1]]), 'code')).toBe(m.codeTaken);
    expect(await field(pattern('7A7B', [[GEN, 1]]), 'code')).toBe(m.codeTaken);
    expect(await field(pattern('A'.repeat(21), [[GEN, 1]]), 'code')).toBe(m.codeTooLong);
    expect(await field(pattern('', [[GEN, 1]]), 'code')).toBe(m.codeRequired);
    expect(await field(pattern('N1', [[GEN, 1]], { name: ' ' }), 'name')).toBe(m.nameRequired);
    expect(await field(pattern('N1', [[GEN, 1]], { name: 'x'.repeat(61) }), 'name')).toBe(
      m.nameTooLong,
    );
    expect(await field(pattern('C1', [[GEN, 1]], { color: 'blue' }), 'color')).toBe(m.colorInvalid);
    expect(await field(pattern('S0', []), 'steps')).toBe(m.noWorkingStep);
    expect(await field(pattern('S1', [[null, 3]]), 'steps')).toBe(m.noWorkingStep);
    expect(await field(pattern('S2', [[GEN, 0]]), 'steps')).toBe(m.stepDays);
    expect(await field(pattern('S3', [[GEN, 91]]), 'steps')).toBe(m.stepDays);
    expect(
      await field(
        pattern('S4', [
          [GEN, 90],
          [null, 90],
          [GEN, 90],
          [null, 90],
          [GEN, 7],
        ]),
        'steps',
      ),
    ).toBe(m.cycleTooLong);
    expect(await field(pattern('S5', [[NIGHT, 1]]), 'steps')).toBe(m.inactiveShift);
    expect(await field(pattern('S6', [[999, 1]]), 'steps')).toBe(m.inactiveShift);

    // A cycle of exactly 366 days is accepted.
    await firstValueFrom(
      patterns.create(
        pattern('MAX', [
          [GEN, 90],
          [null, 90],
          [GEN, 90],
          [null, 90],
          [GEN, 6],
        ]),
      ),
    );
    // The night shift, once active, can be used.
    await firstValueFrom(shifts.update(NIGHT, { status: 'Active' }));
    await firstValueFrom(patterns.create(pattern('S5', [[NIGHT, 1]])));
  });

  it('checks in the API order: one steps message, the request shape before the record and the code', async () => {
    const { patterns } = setup();
    const m = ROTATION_PATTERN_MESSAGES;
    const errors = async (model: CreateModel<RotationPattern>) =>
      (await fail(firstValueFrom(patterns.create(model)))).fieldErrors;

    // RotationPattern.Validate order: step days before "no working step".
    expect((await errors(pattern('P1', [[null, 0]])))?.['steps']).toBe(m.stepDays);
    // Step days before the cycle length, the cycle length before "no working step".
    expect(
      (
        await errors(
          pattern('P2', [
            [GEN, 0],
            ...Array.from({ length: 5 }, () => [GEN, 90] as [number, number]),
          ]),
        )
      )?.['steps'],
    ).toBe(m.stepDays);
    expect(
      (
        await errors(
          pattern(
            'P3',
            Array.from({ length: 5 }, () => [null, 90] as [null, number]),
          ),
        )
      )?.['steps'],
    ).toBe(m.cycleTooLong);
    // More than 366 steps: its own message, before the step days.
    const many = Array.from({ length: 367 }, () => [GEN, 0] as [number, number]);
    expect((await errors(pattern('P4', many)))?.['steps']).toBe(m.tooManySteps);
    expect(m.tooManySteps).toBe('A cycle can have at most 366 steps.');

    // The request shape stops first: a bad code hides a bad colour and bad steps.
    expect(await errors(pattern('ba d', [[null, 0]], { color: 'blue' }))).toEqual({
      code: m.codeInvalid,
    });
    // Then the record: the colour and the steps together, before the code is checked as unique.
    expect(await errors(pattern('7A7B', [[null, 3]], { color: 'blue' }))).toEqual({
      color: m.colorInvalid,
      steps: m.noWorkingStep,
    });
    // Last the rules on other records: a used code and an inactive shift together.
    expect(await errors(pattern('7A7B', [[NIGHT, 3]]))).toEqual({
      code: m.codeTaken,
      steps: m.inactiveShift,
    });
  });

  it('fixes the steps of a pattern in use, refuses to delete it, and keeps its shifts', async () => {
    const { patterns, assignments, employees, shifts } = setup();
    const created = await firstValueFrom(
      patterns.create(
        pattern('USED', [
          [WH_PM, 3],
          [null, 1],
        ]),
      ),
    );
    // Not in use yet: the steps may change and the pattern could be deleted.
    const edited = await firstValueFrom(
      patterns.update(created.id, {
        ...created,
        steps: [{ sequence: 1, shiftId: WH_PM, days: 2 }],
      }),
    );
    expect(edited.cycleDays).toBe(2);

    const page = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 1, filters: { employmentStatus: 'Active' } }),
    );
    await firstValueFrom(
      assignments.assign({
        employeeIds: [page.items[0].id],
        shiftId: null,
        rotationPatternId: created.id,
        effectiveFrom: addDays(todayIso(), 3),
      }),
    );
    const used = await firstValueFrom(patterns.getById(created.id));
    expect(used.inUse).toBe(true);

    const changed = await fail(
      firstValueFrom(
        patterns.update(created.id, { ...used, steps: [{ sequence: 1, shiftId: WH_PM, days: 3 }] }),
      ),
    );
    expect(changed).toMatchObject({
      code: 'Conflict',
      message: ROTATION_PATTERN_MESSAGES.stepsInUse,
    });
    // As on the API, invalid steps are a validation error before the in-use conflict.
    const invalid = await fail(
      firstValueFrom(
        patterns.update(created.id, { ...used, steps: [{ sequence: 1, shiftId: WH_PM, days: 0 }] }),
      ),
    );
    expect(invalid.code).toBe('Validation');
    expect(invalid.fieldErrors?.['steps']).toBe(ROTATION_PATTERN_MESSAGES.stepDays);
    // The same steps with a new name and colour are fine, and so is a status change.
    const renamed = await firstValueFrom(
      patterns.update(created.id, { ...used, name: 'Renamed', color: '#0f9d76' }),
    );
    expect(renamed).toMatchObject({ name: 'Renamed', color: '#0f9d76', inUse: true });
    expect((await firstValueFrom(patterns.update(created.id, { status: 'Inactive' }))).status).toBe(
      'Inactive',
    );

    const deleted = await fail(firstValueFrom(patterns.delete(created.id)));
    expect(deleted).toMatchObject({
      code: 'Conflict',
      message: ROTATION_PATTERN_MESSAGES.deleteInUse,
    });

    // A shift a step uses cannot be deleted either: a conflict, never a server error.
    const shiftDelete = await fail(firstValueFrom(shifts.delete(WH_PM)));
    expect(shiftDelete.code).toBe('Conflict');
    expect(shiftDelete.message).toContain('rotation pattern(s)');
  });

  it('deletes a pattern no assignment uses', async () => {
    const { patterns } = setup();
    await firstValueFrom(patterns.delete(2));
    expect((await firstValueFrom(patterns.getAll())).map((p) => p.code)).toEqual(['7A7B']);
  });

  it("writes the API's activity entries, naming the pattern by its name", async () => {
    const { patterns } = setup();
    const created = await firstValueFrom(patterns.create(pattern('LOG', [[GEN, 2]])));
    await firstValueFrom(patterns.update(created.id, { ...created, name: 'Log demo' }));
    await firstValueFrom(patterns.update(created.id, { status: 'Inactive' }));
    await firstValueFrom(patterns.update(created.id, { status: 'Active' }));
    await firstValueFrom(patterns.delete(created.id));
    expect(messages(5)).toEqual([
      'Rotation pattern "Log demo" deleted',
      'Rotation pattern "Log demo" activated',
      'Rotation pattern "Log demo" deactivated',
      'Rotation pattern "Log demo" updated',
      'Rotation pattern "LOG demo" created',
    ]);
  });
});

describe('Shift assignment with a rotation (mock)', () => {
  afterEach(() => vi.useRealTimers());

  const activeEmployees = async (n: number): Promise<EmployeeListItem[]> => {
    const page = await firstValueFrom(
      TestBed.inject(EmployeeDataService).query({
        pageIndex: 0,
        pageSize: 500,
        filters: { employmentStatus: 'Active' },
      }),
    );
    return page.items.slice(0, n);
  };
  const row = async (id: number): Promise<EmployeeListItem> => {
    const page = await firstValueFrom(
      TestBed.inject(EmployeeDataService).query({ pageIndex: 0, pageSize: 500, filters: {} }),
    );
    return page.items.find((e) => e.id === id)!;
  };

  it('logs one entry per assignment, the employees by code in id order, ten named', async () => {
    const { assignments } = setup();
    const employees = await activeEmployees(12);
    const from = addDays(todayIso(), 5);
    await firstValueFrom(
      assignments.assign({
        employeeIds: [...employees].reverse().map((e) => e.id),
        shiftId: null,
        rotationPatternId: 1,
        effectiveFrom: from,
      }),
    );
    const codes = [...employees].sort((a, b) => a.id - b.id).map((e) => e.employeeCode);
    expect(messages(1)).toEqual([
      `Rotation "Two-week day/evening" assigned to ${codes.slice(0, 10).join(', ')} and 2 more from ${from}`,
    ]);
    await firstValueFrom(
      assignments.assign({ employeeIds: [employees[0].id], shiftId: WH_AM, effectiveFrom: from }),
    );
    expect(messages(1)[0]).toMatch(/^Shift ".+" assigned to \S+ from \d{4}-\d{2}-\d{2}$/);
  });

  it('applies today: the anchor defaults to the start date and the shift is the first working step (D3)', async () => {
    const { assignments } = setup();
    const [employee] = await activeEmployees(1);
    const today = todayIso();
    const result = await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 2, // 4ON2OFF: SUP × 4, Off × 2
        effectiveFrom: today,
      }),
    );
    expect(result).toMatchObject({
      shiftId: null,
      rotationPatternId: 2,
      rotationAnchorDate: today,
      assigned: 1,
    });
    expect(await row(employee.id)).toMatchObject({
      shiftId: SUP,
      shiftSince: today,
      rotationPatternId: 2,
      rotationAnchorDate: today,
      nextShiftFrom: null,
      nextRotationPatternId: null,
    });

    // Skipped compares the whole kind: the same pattern and anchor changes nothing ...
    const again = await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 2,
        rotationAnchorDate: today,
        effectiveFrom: today,
      }),
    );
    expect(again.skipped).toBe(1);
    // One entry, the API's text: the pattern's name, no cycle start, and none for a skip.
    expect(messages(3)[0]).toBe(
      `Rotation "Four on, two off" assigned to ${employee.employeeCode} from today`,
    );
    // ... another anchor is a change ...
    const shifted = await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 2,
        rotationAnchorDate: addDays(today, -2),
        effectiveFrom: today,
      }),
    );
    expect(shifted.assigned).toBe(1);
    expect((await row(employee.id)).rotationAnchorDate).toBe(addDays(today, -2));
    // ... and so is the fixed shift the rotation's representative is (the rotation ends).
    const fixed = await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: SUP, effectiveFrom: today }),
    );
    expect(fixed.assigned).toBe(1);
    expect(await row(employee.id)).toMatchObject({
      shiftId: SUP,
      rotationPatternId: null,
      rotationAnchorDate: null,
    });
  });

  it('schedules a rotation and applies it on its day with the representative shift', async () => {
    const { assignments } = setup();
    const [employee] = (await activeEmployees(5)).filter((e) => e.shiftId !== WH_AM);
    const from = addDays(todayIso(), 10);
    const anchor = addDays(from, -3);
    const result = await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 1, // 7A7B: WH-AM × 7, WH-PM × 7
        rotationAnchorDate: anchor,
        effectiveFrom: from,
      }),
    );
    expect(result).toMatchObject({ scheduled: 1, rotationAnchorDate: anchor });
    expect(await row(employee.id)).toMatchObject({
      shiftId: employee.shiftId,
      rotationPatternId: null,
      nextShiftId: null,
      nextShiftFrom: from,
      nextRotationPatternId: 1,
      nextRotationAnchorDate: anchor,
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${from}T09:00:00`));
    expect(await row(employee.id)).toMatchObject({
      shiftId: WH_AM,
      shiftSince: from,
      rotationPatternId: 1,
      rotationAnchorDate: anchor,
      nextShiftFrom: null,
      nextRotationPatternId: null,
    });
  });

  it('validates the shift-or-rotation choice and the cycle start with the API messages', async () => {
    const { assignments, patterns } = setup();
    const [employee] = await activeEmployees(1);
    const today = todayIso();
    const errorOf = async (request: Parameters<typeof assignments.assign>[0]) =>
      (await fail(firstValueFrom(assignments.assign(request)))).fieldErrors;

    expect(
      await errorOf({ employeeIds: [employee.id], shiftId: null, effectiveFrom: today }),
    ).toEqual({ shiftId: 'Choose a shift or a rotation.' });
    expect(
      await errorOf({
        employeeIds: [employee.id],
        shiftId: GEN,
        rotationPatternId: 1,
        effectiveFrom: today,
      }),
    ).toEqual({ shiftId: 'Choose a shift or a rotation.' });
    expect(
      await errorOf({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 999,
        effectiveFrom: today,
      }),
    ).toEqual({ rotationPatternId: 'Choose an active rotation.' });
    await firstValueFrom(patterns.update(2, { status: 'Inactive' }));
    expect(
      await errorOf({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 2,
        effectiveFrom: today,
      }),
    ).toEqual({ rotationPatternId: 'Choose an active rotation.' });
    expect(
      await errorOf({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 1,
        rotationAnchorDate: addDays(today, 1),
        effectiveFrom: today,
      }),
    ).toEqual({ rotationAnchorDate: 'The cycle start cannot be after the start date.' });
    expect(
      await errorOf({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 1,
        rotationAnchorDate: addDays(today, -367),
        effectiveFrom: today,
      }),
    ).toEqual({
      rotationAnchorDate: 'The cycle start can be at most 366 days before the start date.',
    });
    expect(
      await errorOf({
        employeeIds: [employee.id],
        shiftId: GEN,
        rotationAnchorDate: today,
        effectiveFrom: today,
      }),
    ).toEqual({ rotationAnchorDate: 'Only a rotation has a cycle start.' });

    // 366 days before is still accepted.
    const ok = await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: null,
        rotationPatternId: 1,
        rotationAnchorDate: addDays(today, -366),
        effectiveFrom: today,
      }),
    );
    expect(ok.assigned).toBe(1);
  });

  it('drives the work schedule, punches and overtime days by the cycle', async () => {
    const { assignments, patterns, holidays, schedule, records, shifts } = setup();
    const monday = nextMonday();
    // No holiday in the weeks the test looks at (holidays would win over the cycle).
    for (const h of await firstValueFrom(holidays.getAll())) {
      if (h.date >= addDays(monday, -7) && h.date <= addDays(monday, 14)) {
        await firstValueFrom(holidays.delete(h.id));
      }
    }
    await firstValueFrom(shifts.update(NIGHT, { status: 'Active' }));
    const created = await firstValueFrom(
      patterns.create(
        pattern('ABOFF', [
          [GEN, 2],
          [NIGHT, 2],
          [null, 2],
        ]),
      ),
    );
    const [first, second] = await activeEmployees(2);
    for (const [employee, anchor] of [
      [first, monday],
      [second, addDays(monday, -2)],
    ] as const) {
      await firstValueFrom(
        assignments.assign({
          employeeIds: [employee.id],
          shiftId: null,
          rotationPatternId: created.id,
          rotationAnchorDate: anchor,
          effectiveFrom: monday,
        }),
      );
    }

    const week = await firstValueFrom(
      schedule.getWeek({ weekStart: monday, departmentId: null, branchId: null }),
    );
    const cells = (employeeId: number) =>
      week.rows
        .find((r) => r.employeeId === employeeId)!
        .cells.map((c) =>
          c.kind === 'Leave' ? 'Leave' : c.kind === 'Off' ? 'Off' : `${c.kind}:${c.shiftId}`,
        );
    const S = (id: number) => `Shift:${id}`;
    const expectWeek = (actual: string[], expected: string[]) =>
      actual.forEach((cell, i) => cell !== 'Leave' && expect(cell).toBe(expected[i]));
    expectWeek(cells(first.id), [S(GEN), S(GEN), S(NIGHT), S(NIGHT), 'Off', 'Off', S(GEN)]);
    expectWeek(cells(second.id), [S(NIGHT), S(NIGHT), 'Off', 'Off', S(GEN), S(GEN), S(NIGHT)]);
    // An Off day carries no shift.
    const off = week.rows.find((r) => r.employeeId === first.id)!.cells[4];
    expect(off).toEqual({ date: addDays(monday, 4), kind: 'Off', label: 'Off', shiftId: null });

    const context = TestBed.inject(OvertimeContextMockService);
    const employee = await firstValueFrom(TestBed.inject(EmployeeDataService).getById(first.id));
    expect(context.dayOf(employee, addDays(monday, 4)).dayType).toBe('RestDay');
    expect(context.dayOf(employee, addDays(monday, 4)).shiftHours).toBeNull();
    // The Sunday of a working step is a normal day.
    expect(context.dayOf(employee, addDays(monday, 6)).dayType).toBe('Normal');

    // Punching on the Off day: Weekend, worked, so Present without late minutes.
    const friday = addDays(monday, 4);
    const offDay = await firstValueFrom(
      records.punch({ employeeId: first.id, date: friday, time: '11:30', kind: 'in' }),
    );
    expect(offDay).toMatchObject({ date: friday, status: 'Present', lateMinutes: 0 });
    expect(offDay.remarks).toBe('Worked on a weekend');
    expect(TestBed.inject(AttendanceRecordMockService).dayOffOf(offDay)).toBe('Weekend');

    // The Sunday working step: late after 09:00 + grace, whatever the weekday.
    const sunday = addDays(monday, 6);
    const late = await firstValueFrom(
      records.punch({ employeeId: first.id, date: sunday, time: '10:00', kind: 'in' }),
    );
    expect(late).toMatchObject({ date: sunday, shiftId: GEN, status: 'Late', lateMinutes: 60 });

    // A night step belongs to the day it starts: 01:00 on Thursday closes Wednesday's night.
    const wednesday = addDays(monday, 2);
    const night = await firstValueFrom(
      records.punch({
        employeeId: first.id,
        date: addDays(wednesday, 1),
        time: '01:00',
        kind: 'in',
      }),
    );
    expect(night).toMatchObject({ date: wednesday, shiftId: NIGHT });
  });
});
