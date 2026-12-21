import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import { EmployeeListItem } from '../../core/models/employee.models';
import {
  ShiftAssignmentDataService,
  ShiftDataService,
} from '../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { provideMockDataServices } from '../provide-mock-data-services';
import { ShiftAssignmentMockService } from './shift-assignment-mock.service';

describe('ShiftAssignmentMockService', () => {
  let assignments: ShiftAssignmentDataService;
  let employees: EmployeeDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    assignments = TestBed.inject(ShiftAssignmentDataService);
    employees = TestBed.inject(EmployeeDataService);
  });

  afterEach(() => vi.useRealTimers());

  const row = async (id: number): Promise<EmployeeListItem> => {
    const page = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 500, filters: {} }),
    );
    return page.items.find((e) => e.id === id)!;
  };
  /** Two employees not on `shiftId` and one that is. */
  const pick = async (shiftId: number) => {
    const page = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 500, filters: { employmentStatus: 'Active' } }),
    );
    const others = page.items.filter((e) => e.shiftId !== shiftId).slice(0, 2);
    const on = page.items.find((e) => e.shiftId === shiftId)!;
    return { others, on };
  };
  const fail = async (request: Promise<unknown>): Promise<AppError> => {
    try {
      await request;
    } catch (error) {
      return error as AppError;
    }
    throw new Error('Expected a validation error');
  };

  it('applies today at once and skips employees already on the shift', async () => {
    const { others, on } = await pick(2);
    const today = todayIso();
    const result = await firstValueFrom(
      assignments.assign({
        employeeIds: [...others.map((e) => e.id), on.id],
        shiftId: 2,
        effectiveFrom: today,
      }),
    );
    expect(result).toMatchObject({ assigned: 2, scheduled: 0, skipped: 1 });
    expect(result.employees.find((e) => e.employeeId === on.id)?.outcome).toBe('Skipped');
    const moved = await row(others[0].id);
    expect(moved.shiftId).toBe(2);
    expect(moved.shiftSince).toBe(today);
    expect(moved.nextShiftId).toBeNull();
    // Since falls back to the joining date when nothing was recorded.
    expect((await row(on.id)).shiftSince).toBe(on.joiningDate);
  });

  it('schedules a later date, replaces a move of the same date and applies it when the day comes', async () => {
    const { others } = await pick(3);
    const [employee] = others;
    const from = addDays(todayIso(), 10);
    const scheduled = await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 3, effectiveFrom: from }),
    );
    expect(scheduled).toMatchObject({ assigned: 0, scheduled: 1, skipped: 0 });
    let item = await row(employee.id);
    expect(item.shiftId).toBe(employee.shiftId);
    expect(item).toMatchObject({ nextShiftId: 3, nextShiftFrom: from });

    // The same shift and date again changes nothing.
    const again = await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 3, effectiveFrom: from }),
    );
    expect(again.skipped).toBe(1);

    // Another shift for the same date replaces the move.
    const other = [1, 2, 4].find((id) => id !== employee.shiftId)!;
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: other, effectiveFrom: from }),
    );
    expect((await row(employee.id)).scheduledShifts).toEqual([fixedMove(from, other)]);

    // Imitates the API's job: read after the start date and the move has been applied.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${from}T09:00:00`));
    item = await row(employee.id);
    expect(item).toMatchObject({
      shiftId: other,
      shiftSince: from,
      nextShiftId: null,
      nextShiftFrom: null,
      scheduledShifts: [],
    });
  });

  const fixedMove = (effectiveFrom: string, shiftId: number) => ({
    effectiveFrom,
    shiftId,
    rotationPatternId: null,
    rotationAnchorDate: null,
  });

  /** Moves for different dates wait together: shift 2 in ten days, shift 3 in twenty. */
  const twoMoves = async () => {
    const employee = (await pick(2)).others.find((e) => e.shiftId !== 3)!;
    const first = addDays(todayIso(), 10);
    const second = addDays(todayIso(), 20);
    // Entered out of order: the list is by start date.
    for (const [shiftId, effectiveFrom] of [
      [3, second],
      [2, first],
    ] as const) {
      const result = await firstValueFrom(
        assignments.assign({ employeeIds: [employee.id], shiftId, effectiveFrom }),
      );
      expect(result.scheduled).toBe(1);
    }
    return { employee, first, second };
  };

  it('several moves wait together and each applies on its own day', async () => {
    const { employee, first, second } = await twoMoves();
    expect(await row(employee.id)).toMatchObject({
      shiftId: employee.shiftId,
      nextShiftId: 2,
      nextShiftFrom: first,
      scheduledShifts: [fixedMove(first, 2), fixedMove(second, 3)],
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${first}T09:00:00`));
    expect(await row(employee.id)).toMatchObject({
      shiftId: 2,
      shiftSince: first,
      scheduledShifts: [fixedMove(second, 3)],
    });
    vi.setSystemTime(new Date(`${second}T09:00:00`));
    expect(await row(employee.id)).toMatchObject({
      shiftId: 3,
      shiftSince: second,
      scheduledShifts: [],
    });
  });

  it('with several moves due at once the latest start date wins', async () => {
    const { employee, second } = await twoMoves();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${addDays(second, 3)}T09:00:00`));
    expect(await row(employee.id)).toMatchObject({
      shiftId: 3,
      shiftSince: second,
      scheduledShifts: [],
    });
  });

  it('cancels one scheduled move and keeps the others', async () => {
    const { employee, first, second } = await twoMoves();
    await firstValueFrom(assignments.cancelScheduled(employee.id, first));
    expect(await row(employee.id)).toMatchObject({
      shiftId: employee.shiftId,
      nextShiftFrom: second,
      scheduledShifts: [fixedMove(second, 3)],
    });

    // Gone already, a date without a move, and an unknown employee.
    for (const [id, date] of [
      [employee.id, first],
      [employee.id, addDays(first, 1)],
      [99_999, second],
    ] as const) {
      const error = await fail(firstValueFrom(assignments.cancelScheduled(id, date)));
      expect(error.code).toBe('NotFound');
    }
    expect((await row(employee.id)).scheduledShifts).toHaveLength(1);
  });

  it('an assignment is skipped when an earlier move already gives that shift by then', async () => {
    const { employee, first, second } = await twoMoves();
    const result = await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: 2,
        effectiveFrom: addDays(first, 4),
      }),
    );
    expect(result.skipped).toBe(1);
    expect((await row(employee.id)).scheduledShifts.map((m) => m.effectiveFrom)).toEqual([
      first,
      second,
    ]);
  });

  it('the shift they are on cancels a move only when it starts on the same date', async () => {
    const { others } = await pick(4);
    const [employee] = others;
    const from = addDays(todayIso(), 3);
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 4, effectiveFrom: from }),
    );
    const back = (effectiveFrom: string) =>
      firstValueFrom(
        assignments.assign({
          employeeIds: [employee.id],
          shiftId: employee.shiftId!,
          effectiveFrom,
        }),
      );
    // From today: already on it, so skipped and the move stays.
    expect((await back(todayIso())).skipped).toBe(1);
    expect((await row(employee.id)).nextShiftFrom).toBe(from);

    expect((await back(from)).assigned).toBe(1);
    expect(await row(employee.id)).toMatchObject({
      shiftId: employee.shiftId,
      nextShiftId: null,
    });
  });

  it('rejects past or far dates, inactive shifts and unknown employees with field errors', async () => {
    const { others } = await pick(1);
    const ids = [others[0].id];
    const past = await fail(
      firstValueFrom(
        assignments.assign({
          employeeIds: ids,
          shiftId: 1,
          effectiveFrom: addDays(todayIso(), -1),
        }),
      ),
    );
    expect(past.fieldErrors?.['effectiveFrom']).toBe('The start date cannot be before today.');
    const far = await fail(
      firstValueFrom(
        assignments.assign({
          employeeIds: ids,
          shiftId: 1,
          effectiveFrom: addDays(todayIso(), 366),
        }),
      ),
    );
    expect(far.fieldErrors?.['effectiveFrom']).toBe(
      'The start date cannot be more than a year ahead.',
    );
    const inactive = await fail(
      firstValueFrom(
        assignments.assign({ employeeIds: ids, shiftId: 5, effectiveFrom: todayIso() }),
      ),
    );
    expect(inactive.fieldErrors?.['shiftId']).toBe('Choose an active shift.');
    const missing = await fail(
      firstValueFrom(
        assignments.assign({
          employeeIds: [...ids, 9998, 9999],
          shiftId: 1,
          effectiveFrom: todayIso(),
        }),
      ),
    );
    expect(missing.code).toBe('Validation');
    expect(missing.fieldErrors?.['employeeIds']).toBe(
      '2 of the selected employees were not found.',
    );
    // All or nothing: the valid employee did not move either.
    expect((await row(others[0].id)).shiftId).toBe(others[0].shiftId);
  });

  it('filters employees without a shift and keeps shifts with assignments from being deleted', async () => {
    const { others } = await pick(2);
    await firstValueFrom(employees.update(others[0].id, { shiftId: null }));
    const without = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 50, filters: { withoutShift: true } }),
    );
    expect(without.items.map((e) => e.id)).toEqual([others[0].id]);
    expect(without.items[0].shiftSince).toBe(todayIso());

    // A shift only named by a scheduled move cannot be deleted either.
    const shifts = TestBed.inject(ShiftDataService);
    const fresh = await firstValueFrom(
      shifts.create({
        code: 'TMP',
        name: 'Temporary',
        startTime: '08:00',
        endTime: '12:00',
        breakMinutes: 0,
        graceMinutes: 0,
        workDays: [1],
        isNightShift: false,
        color: '#123456',
        status: 'Active',
      }),
    );
    await firstValueFrom(
      assignments.assign({
        employeeIds: [others[1].id],
        shiftId: fresh.id,
        effectiveFrom: addDays(todayIso(), 4),
      }),
    );
    const blocked = await fail(firstValueFrom(shifts.delete(fresh.id)));
    expect(blocked.code).toBe('Conflict');
    expect(blocked.message).toContain('1 shift assignment(s)');
  });

  // ---- Further rules (qa) ---------------------------------------------------------------------

  const timeline = () => TestBed.inject(ShiftAssignmentMockService);
  const activeIds = async (count: number) => {
    const page = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 500, filters: { employmentStatus: 'Active' } }),
    );
    return page.items.slice(0, count);
  };

  it('rewrites today’s row when the shift changes twice on the same day', async () => {
    const { others } = await pick(2);
    const [employee] = others.filter((e) => e.shiftId !== 3);
    const today = todayIso();
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 2, effectiveFrom: today }),
    );
    const second = await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 3, effectiveFrom: today }),
    );
    expect(second).toMatchObject({ assigned: 1, scheduled: 0, skipped: 0 });
    expect(await row(employee.id)).toMatchObject({
      shiftId: 3,
      shiftSince: today,
      nextShiftId: null,
    });
    // One row for the day, now naming shift 3: none left behind for shift 2.
    expect(timeline().countForShift(2)).toBe(0);
    expect(timeline().countForShift(3)).toBe(1);
  });

  it('moving today keeps a move scheduled for later', async () => {
    const { others } = await pick(2);
    const [employee] = others.filter((e) => e.shiftId !== 3);
    const later = addDays(todayIso(), 6);
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 3, effectiveFrom: later }),
    );
    const now = await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 2, effectiveFrom: todayIso() }),
    );
    expect(now.employees).toEqual([{ employeeId: employee.id, outcome: 'Assigned' }]);
    expect(await row(employee.id)).toMatchObject({
      shiftId: 2,
      shiftSince: todayIso(),
      nextShiftId: 3,
      nextShiftFrom: later,
    });
    expect(timeline().countForShift(3)).toBe(1);
  });

  it('accepts today and exactly a year ahead, and counts a repeated id once', async () => {
    const [a, b] = (await pick(4)).others;
    const yearAhead = addDays(todayIso(), 365);
    const far = await firstValueFrom(
      assignments.assign({ employeeIds: [a.id, a.id], shiftId: 4, effectiveFrom: yearAhead }),
    );
    expect(far).toMatchObject({ assigned: 0, scheduled: 1, skipped: 0 });
    expect(far.employees).toHaveLength(1);
    expect(await row(a.id)).toMatchObject({ nextShiftId: 4, nextShiftFrom: yearAhead });

    const today = await firstValueFrom(
      assignments.assign({ employeeIds: [b.id], shiftId: 4, effectiveFrom: todayIso() }),
    );
    expect(today.assigned).toBe(1);
  });

  it('refuses an empty selection and more than 200 employees', async () => {
    const empty = await fail(
      firstValueFrom(
        assignments.assign({ employeeIds: [], shiftId: 1, effectiveFrom: todayIso() }),
      ),
    );
    expect(empty.code).toBe('Validation');
    expect(empty.fieldErrors?.['employeeIds']).toBe('Choose at least one employee.');

    const ids = Array.from({ length: 201 }, (_, i) => i + 1);
    const tooMany = await fail(
      firstValueFrom(
        assignments.assign({ employeeIds: ids, shiftId: 1, effectiveFrom: todayIso() }),
      ),
    );
    expect(tooMany.fieldErrors?.['employeeIds']).toBe('Choose at most 200 employees at a time.');

    // 200 is allowed by the limit (then fails only because these ids do not exist).
    const unknown = Array.from({ length: 200 }, (_, i) => 10_000 + i);
    const missing = await fail(
      firstValueFrom(
        assignments.assign({ employeeIds: unknown, shiftId: 1, effectiveFrom: todayIso() }),
      ),
    );
    expect(missing.fieldErrors?.['employeeIds']).toBe(
      '200 of the selected employees were not found.',
    );
    const one = await fail(
      firstValueFrom(
        assignments.assign({ employeeIds: [99_999], shiftId: 1, effectiveFrom: todayIso() }),
      ),
    );
    expect(one.fieldErrors?.['employeeIds']).toBe('1 of the selected employees was not found.');
  });

  it('refuses employees who have left, and moves none of the others', async () => {
    const all = await firstValueFrom(employees.query({ pageIndex: 0, pageSize: 500, filters: {} }));
    const left = all.items.filter(
      (e) => e.employmentStatus === 'Resigned' || e.employmentStatus === 'Terminated',
    );
    expect(left.length).toBeGreaterThanOrEqual(2);
    const [stay] = (await pick(2)).others;

    const one = await fail(
      firstValueFrom(
        assignments.assign({
          employeeIds: [stay.id, left[0].id],
          shiftId: 2,
          effectiveFrom: todayIso(),
        }),
      ),
    );
    expect(one.code).toBe('Validation');
    expect(one.fieldErrors?.['employeeIds']).toBe(`${left[0].employeeCode} has left.`);

    const two = await fail(
      firstValueFrom(
        assignments.assign({
          employeeIds: [left[0].id, left[1].id],
          shiftId: 2,
          effectiveFrom: addDays(todayIso(), 2),
        }),
      ),
    );
    expect(two.fieldErrors?.['employeeIds']).toBe(
      `${left[0].employeeCode}, ${left[1].employeeCode} have left.`,
    );
    expect(await row(stay.id)).toMatchObject({ shiftId: stay.shiftId, nextShiftId: null });
  });

  it('reports every field error at once and writes nothing (all or nothing)', async () => {
    const valid = await activeIds(3);
    const error = await fail(
      firstValueFrom(
        assignments.assign({
          employeeIds: [...valid.map((e) => e.id), 9999],
          shiftId: 999,
          effectiveFrom: 'not a date',
        }),
      ),
    );
    expect(error.fieldErrors).toEqual({
      employeeIds: '1 of the selected employees was not found.',
      shiftId: 'Choose an active shift.',
      effectiveFrom: 'Enter the date the shift starts.',
    });

    // A bad date alone also leaves every valid employee untouched (no pending rows either).
    const late = await fail(
      firstValueFrom(
        assignments.assign({
          employeeIds: valid.map((e) => e.id),
          shiftId: 3,
          effectiveFrom: addDays(todayIso(), 400),
        }),
      ),
    );
    expect(late.fieldErrors?.['effectiveFrom']).toBe(
      'The start date cannot be more than a year ahead.',
    );
    for (const e of valid) {
      expect(await row(e.id)).toMatchObject({ shiftId: e.shiftId, nextShiftId: null });
    }
    expect(timeline().countForShift(3)).toBe(0);
  });

  it('a shift changed on the employee form starts today and keeps the scheduled move', async () => {
    const [employee] = (await pick(3)).others.filter((e) => e.shiftId !== 4);
    await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: 3,
        effectiveFrom: addDays(todayIso(), 9),
      }),
    );
    // Another field only: the scheduled move stays.
    await firstValueFrom(employees.update(employee.id, { lastName: 'Renamed' }));
    expect(await row(employee.id)).toMatchObject({ nextShiftId: 3 });

    await firstValueFrom(employees.update(employee.id, { shiftId: 4 }));
    expect(await row(employee.id)).toMatchObject({
      shiftId: 4,
      shiftSince: todayIso(),
      nextShiftId: 3,
      nextShiftFrom: addDays(todayIso(), 9),
    });
    expect(timeline().countForShift(3)).toBe(1);
  });

  it('deleting an employee removes their timeline, so the shift can be deleted again', async () => {
    const mock = TestBed.inject(EmployeeMockService);
    const managers = new Set(mock.records().map((e) => e.managerId));
    const employee = mock
      .records()
      .find((e) => !managers.has(e.id) && e.employmentStatus === 'Active')!;
    const shifts = TestBed.inject(ShiftDataService);
    const fresh = await firstValueFrom(
      shifts.create({
        code: 'TMP2',
        name: 'Temporary Two',
        startTime: '08:00',
        endTime: '12:00',
        breakMinutes: 0,
        graceMinutes: 0,
        workDays: [1],
        isNightShift: false,
        color: '#123456',
        status: 'Active',
      }),
    );
    await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: fresh.id,
        effectiveFrom: addDays(todayIso(), 2),
      }),
    );
    expect(timeline().countForShift(fresh.id)).toBe(1);

    await firstValueFrom(employees.delete(employee.id));
    expect(timeline().countForShift(fresh.id)).toBe(0);
    await firstValueFrom(shifts.delete(fresh.id));
  });

  it('applies a due move even if the shift became inactive meanwhile (like the API job)', async () => {
    const shifts = TestBed.inject(ShiftDataService);
    const fresh = await firstValueFrom(
      shifts.create({
        code: 'TMP3',
        name: 'Temporary Three',
        startTime: '08:00',
        endTime: '12:00',
        breakMinutes: 0,
        graceMinutes: 0,
        workDays: [1],
        isNightShift: false,
        color: '#123456',
        status: 'Active',
      }),
    );
    const [employee] = (await pick(fresh.id)).others;
    const from = addDays(todayIso(), 3);
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: fresh.id, effectiveFrom: from }),
    );
    await firstValueFrom(shifts.update(fresh.id, { status: 'Inactive' }));

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${from}T09:00:00`));
    expect(await row(employee.id)).toMatchObject({
      shiftId: fresh.id,
      shiftSince: from,
      nextShiftId: null,
    });
  });

  // ---- Leavers, new employees and same-day undo (final API rules) ----------------------------

  it('an employee who leaves keeps their shift and every scheduled move is deleted', async () => {
    const [employee] = (await pick(3)).others;
    const from = addDays(todayIso(), 5);
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 3, effectiveFrom: from }),
    );
    await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: employee.shiftId!,
        effectiveFrom: addDays(from, 7),
      }),
    );
    expect((await row(employee.id)).scheduledShifts).toHaveLength(2);
    await firstValueFrom(
      employees.update(employee.id, { employmentStatus: 'Resigned', exitDate: todayIso() }),
    );
    expect(await row(employee.id)).toMatchObject({
      shiftId: employee.shiftId,
      nextShiftId: null,
      nextShiftFrom: null,
      scheduledShifts: [],
    });
    expect(timeline().countForShift(3)).toBe(0);

    // Nothing is applied when the date comes either.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${from}T09:00:00`));
    expect((await row(employee.id)).shiftId).toBe(employee.shiftId);
  });

  it('the job deletes, rather than applies, the due move of an employee who has left', async () => {
    const [stays, leaves] = (await pick(4)).others;
    const from = addDays(todayIso(), 2);
    await firstValueFrom(
      assignments.assign({
        employeeIds: [stays.id, leaves.id],
        shiftId: 4,
        effectiveFrom: from,
      }),
    );
    // The employee leaves by a path that does not cancel the move (as the API's job can find it,
    // e.g. data written before this rule): set the status on the stored record directly.
    const mock = TestBed.inject(EmployeeMockService) as unknown as {
      store: { update(fn: (items: { id: number }[]) => unknown[]): void };
    };
    mock.store.update((items) =>
      items.map((e) =>
        e.id === leaves.id ? { ...e, employmentStatus: 'Terminated', exitDate: todayIso() } : e,
      ),
    );
    expect(timeline().countForShift(4)).toBe(2);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${from}T09:00:00`));
    expect(await row(stays.id)).toMatchObject({ shiftId: 4, shiftSince: from });
    expect(await row(leaves.id)).toMatchObject({
      shiftId: leaves.shiftId,
      nextShiftId: null,
      nextShiftFrom: null,
    });
    // The leaver's row is gone (deleted), not kept as applied.
    expect(timeline().countForShift(4)).toBe(1);
  });

  it('an employee created without a shift has no Since; with a shift, Since is the joining date', async () => {
    const mock = TestBed.inject(EmployeeMockService);
    const { id: _id, ...template } = mock.findById(5)!;
    void _id;
    const joined = addDays(todayIso(), -30);
    const without = await firstValueFrom(
      employees.create({
        ...template,
        employeeCode: 'EMP901',
        workEmail: 'qa.noshift@apexhorizon.example',
        joiningDate: joined,
        probationEndDate: null,
        exitDate: null,
        employmentStatus: 'Active',
        managerId: null,
        shiftId: null,
      }),
    );
    expect(await row(without.id)).toMatchObject({
      shiftId: null,
      shiftSince: null,
      nextShiftId: null,
      nextShiftFrom: null,
    });
    const list = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 50, filters: { withoutShift: true } }),
    );
    expect(list.items.map((e) => e.id)).toEqual([without.id]);

    const withShift = await firstValueFrom(
      employees.create({
        ...template,
        employeeCode: 'EMP902',
        workEmail: 'qa.withshift@apexhorizon.example',
        joiningDate: joined,
        probationEndDate: null,
        exitDate: null,
        employmentStatus: 'Active',
        managerId: null,
        shiftId: 2,
      }),
    );
    expect(await row(withShift.id)).toMatchObject({ shiftId: 2, shiftSince: joined });
  });

  it('changing back to the previous shift on the same day removes today’s row', async () => {
    const [employee] = (await pick(2)).others;
    expect(employee.shiftId).not.toBeNull();
    const today = todayIso();
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 2, effectiveFrom: today }),
    );
    expect(await row(employee.id)).toMatchObject({ shiftId: 2, shiftSince: today });

    const back = await firstValueFrom(
      assignments.assign({
        employeeIds: [employee.id],
        shiftId: employee.shiftId!,
        effectiveFrom: today,
      }),
    );
    expect(back.assigned).toBe(1);
    // Since is the earlier date again, not today.
    expect(await row(employee.id)).toMatchObject({
      shiftId: employee.shiftId,
      shiftSince: employee.joiningDate,
    });
    expect(timeline().countForShift(2)).toBe(0);

    // Same through the employee form.
    await firstValueFrom(employees.update(employee.id, { shiftId: 3 }));
    expect((await row(employee.id)).shiftSince).toBe(today);
    await firstValueFrom(employees.update(employee.id, { shiftId: employee.shiftId }));
    expect(await row(employee.id)).toMatchObject({
      shiftId: employee.shiftId,
      shiftSince: employee.joiningDate,
    });
    expect(timeline().countForShift(3)).toBe(0);
  });

  /** An active employee with a shift other than `shiftId`, who joined over a week ago. */
  const onAnotherShift = async (shiftId: number) => {
    const page = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 500, filters: { employmentStatus: 'Active' } }),
    );
    const weekAgo = addDays(todayIso(), -7);
    return page.items.find(
      (e) => e.shiftId !== null && e.shiftId !== shiftId && e.joiningDate < weekAgo,
    )!;
  };

  // Regression: the first move of a sample employee (no timeline row) made the days before it
  // fall back to the new current shift.
  it('a first move today keeps the earlier days on the old shift', async () => {
    const employee = await onAnotherShift(3);
    const old = employee.shiftId!;
    const today = todayIso();
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 3, effectiveFrom: today }),
    );

    expect(
      timeline().scheduledDay({ id: employee.id, shiftId: 3 }, addDays(today, -3)).shiftId,
    ).toBe(old);
    expect(timeline().scheduledDay({ id: employee.id, shiftId: 3 }, today).shiftId).toBe(3);
  });

  it('a first scheduled move keeps the days before it on the old shift once applied', async () => {
    const employee = await onAnotherShift(3);
    const old = employee.shiftId!;
    const today = todayIso();
    const from = addDays(today, 10);
    await firstValueFrom(
      assignments.assign({ employeeIds: [employee.id], shiftId: 3, effectiveFrom: from }),
    );
    // Since is unchanged: the baseline starts on the joining date.
    expect((await row(employee.id)).shiftSince).toBe(employee.joiningDate);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${from}T09:00:00`));
    expect(await row(employee.id)).toMatchObject({ shiftId: 3, shiftSince: from });

    const applied = { id: employee.id, shiftId: 3 };
    expect(timeline().scheduledDay(applied, addDays(today, -1)).shiftId).toBe(old);
    expect(timeline().scheduledDay(applied, addDays(from, -1)).shiftId).toBe(old);
    expect(timeline().scheduledDay(applied, from).shiftId).toBe(3);
  });

  it('refuses to change the shift of an employee who has left (other fields still save)', async () => {
    const page = await firstValueFrom(
      employees.query({ pageIndex: 0, pageSize: 500, filters: { employmentStatus: 'Resigned' } }),
    );
    const left = page.items[0];
    const other = left.shiftId === 2 ? 3 : 2;
    const error = await fail(firstValueFrom(employees.update(left.id, { shiftId: other })));
    expect(error.code).toBe('Validation');
    expect(error.fieldErrors?.['shiftId']).toBe(
      'The shift of an employee who has left cannot be changed.',
    );
    expect((await row(left.id)).shiftId).toBe(left.shiftId);

    const saved = await firstValueFrom(
      employees.update(left.id, { shiftId: left.shiftId, phone: '+95 9 000 000 111' }),
    );
    expect(saved.phone).toBe('+95 9 000 000 111');
  });
});
