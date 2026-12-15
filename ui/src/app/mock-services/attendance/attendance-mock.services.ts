import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ATTENDANCE_STATUSES,
  AttendanceFilter,
  AttendanceListItem,
  AttendanceRecord,
  AttendanceRecordSummary,
  AttendanceSummaryRequest,
  Holiday,
  NON_WORKING_STATUSES,
  PunchLocationPolicy,
  PunchRequest,
  Shift,
} from '../../core/models/attendance.models';
import { fullName } from '../../core/models/employee.models';
import { HalfDayPeriod, hasDates } from '../../core/models/leave.models';
import {
  AttendanceRecordDataService,
  HolidayDataService,
  ShiftDataService,
} from '../../core/services/data/attendance-data.services';
import { dayOffOn, deriveAttendance, runsOvernight } from '../../core/utilities/attendance-calc';
import { dayRulesFor } from '../../core/utilities/shift-rotation';
import { holidayAppliesTo, holidayClash } from '../../core/utilities/holiday-scope';
import { MOCK_ATTENDANCE_RECORDS } from '../../mock-data/attendance/attendance-records.mock';
import { MOCK_HOLIDAYS } from '../../mock-data/attendance/holidays.mock';
import { MOCK_SHIFTS } from '../../mock-data/attendance/shifts.mock';
import { addDays, isDateInRange, timeToMinutes } from '../../shared/utilities/date.util';
import { matchesEqualityFilters } from '../../shared/utilities/query.util';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { LeaveApplicationMockService } from '../leave/leave-mock.services';
import { RotationPatternMockService } from './rotation-pattern-mock.service';
import { ShiftAssignmentMockService } from './shift-assignment-mock.service';
import { mockError } from '../mock-response';
import {
  BranchMockService,
  CompanyMockService,
  DepartmentMockService,
} from '../organization/organization-mock.services';
import { OvertimeContextMockService } from '../payroll/overtime-policy-mock.service';

@Injectable({ providedIn: 'root' })
export class ShiftMockService extends InMemoryCrudService<Shift> implements ShiftDataService {
  private readonly injector = inject(Injector);
  protected readonly entityLabel = 'Shift';
  protected readonly activityCategory = 'attendance';
  protected override readonly searchFields = ['code', 'name'] as const;
  protected override readonly codeFields = ['code'] as const;

  constructor() {
    super(MOCK_SHIFTS, 'shifts');
  }

  protected override describe(entity: Shift): string {
    return entity.name;
  }

  protected override validate(candidate: Shift): void {
    this.ensureUnique(candidate, 'code', 'Shift code');
    if (!candidate.isNightShift && candidate.endTime <= candidate.startTime) {
      this.validationError('The end time must be after the start time for a day shift.', {
        endTime: 'Must be after the start time (or mark the shift as a night shift).',
      });
    }
    if (!candidate.workDays?.length) {
      this.validationError('Choose at least one working day.', {
        workDays: 'Choose at least one day.',
      });
    }
    if (candidate.secondHalfStart) {
      const at = timeToMinutes(candidate.secondHalfStart);
      const start = timeToMinutes(candidate.startTime);
      const overnight = runsOvernight(candidate);
      const end = timeToMinutes(candidate.endTime) + (overnight ? 1440 : 0);
      const second = overnight && at < start ? at + 1440 : at;
      if (second <= start || second >= end) {
        this.validationError('The second half must start inside the shift.', {
          secondHalfStart: 'Must be between the start and the end time.',
        });
      }
    }
  }

  protected override beforeDelete(entity: Shift): void {
    const assigned = this.injector
      .get(EmployeeMockService)
      .records()
      .filter((e) => e.shiftId === entity.id).length;
    // Like the API's foreign key: past and scheduled assignments keep the shift too.
    const history = this.injector.get(ShiftAssignmentMockService).countForShift(entity.id);
    // Like the API: a step of a rotation pattern keeps the shift too (a 409, never a server error).
    const patterns = this.injector.get(RotationPatternMockService).countForShift(entity.id);
    this.ensureNotReferenced(entity.name, [
      ['assigned employee(s)', assigned],
      ['shift assignment(s)', history],
      ['rotation pattern(s)', patterns],
    ]);
  }
}

@Injectable({ providedIn: 'root' })
export class HolidayMockService extends InMemoryCrudService<Holiday> implements HolidayDataService {
  private readonly injector = inject(Injector);
  protected readonly entityLabel = 'Holiday';
  protected readonly activityCategory = 'attendance';
  protected override readonly searchFields = ['name'] as const;

  constructor() {
    super(MOCK_HOLIDAYS, 'holidays');
  }

  /**
   * Filters like the API: `dateFrom` / `dateTo` bound the date, and `companyId` returns the
   * holidays that apply to that company (its own plus those for every company).
   */
  protected override matchesFilters(item: Holiday, filters: Partial<Record<string, unknown>>) {
    const { dateFrom, dateTo, companyId, ...equality } = filters;
    const company = companyId === null || companyId === undefined ? null : Number(companyId);
    return (
      matchesEqualityFilters(item, equality) &&
      isDateInRange(item.date, dateFrom as string | undefined, dateTo as string | undefined) &&
      (company === null || holidayAppliesTo(item, company))
    );
  }

  protected override prepare(candidate: Holiday): void {
    // A record saved before holidays had a company is for every company.
    candidate.companyId ??= null;
  }

  /**
   * Same rules as the API: a Public holiday is for every company; a Company holiday is for every
   * company or one existing company. A date holds either one holiday for every company, or any
   * number of company holidays, each for a different company (see {@link holidayClash}).
   */
  protected override validate(candidate: Holiday): void {
    if (candidate.type === 'Public' && candidate.companyId !== null) {
      this.validationError('A public holiday applies to every company.', {
        companyId: 'A public holiday cannot be limited to one company.',
      });
    }
    if (
      candidate.companyId !== null &&
      !this.injector.get(CompanyMockService).findById(candidate.companyId)
    ) {
      this.validationError(`Company #${candidate.companyId} was not found.`, {
        companyId: 'Choose an existing company.',
      });
    }
    const clash = this.store().find(
      (item) =>
        item.id !== candidate.id &&
        item.date === candidate.date &&
        holidayClash(item.companyId ?? null, candidate.companyId),
    );
    if (clash) {
      const message =
        (clash.companyId ?? null) === null
          ? `${clash.name} on ${candidate.date} already applies to every company.`
          : `A holiday for this company already exists on ${candidate.date}.`;
      this.validationError(message, { date: message });
    }
  }

  protected override describe(entity: Holiday): string {
    return `${entity.name} (${entity.date})`;
  }
}

@Injectable({ providedIn: 'root' })
export class AttendanceRecordMockService
  extends InMemoryCrudService<AttendanceRecord, AttendanceListItem, AttendanceFilter>
  implements AttendanceRecordDataService
{
  private readonly employees = inject(EmployeeMockService);
  private readonly departments = inject(DepartmentMockService);
  private readonly branches = inject(BranchMockService);
  private readonly shifts = inject(ShiftMockService);
  private readonly holidays = inject(HolidayMockService);
  private readonly overtimeContext = inject(OvertimeContextMockService);
  private readonly injector = inject(Injector);

  protected readonly entityLabel = 'Attendance record';
  protected readonly activityCategory = 'attendance';
  protected override readonly searchFields = ['employeeName', 'employeeCode'] as const;

  constructor() {
    super(MOCK_ATTENDANCE_RECORDS, 'attendance_records');
  }

  protected override describe(entity: AttendanceRecord): string {
    const employee = this.employees.findById(entity.employeeId);
    return `${employee ? fullName(employee) : `employee #${entity.employeeId}`} · ${entity.date}`;
  }

  protected override toListItem(r: AttendanceRecord): AttendanceListItem {
    const employee = this.employees.findById(r.employeeId);
    const department = employee ? this.departments.findById(employee.departmentId) : undefined;
    const branch = employee ? this.branches.findById(employee.branchId) : undefined;
    const shift = r.shiftId ? this.shifts.findById(r.shiftId) : undefined;
    return {
      ...r,
      employeeCode: employee?.employeeCode ?? '—',
      employeeName: employee ? fullName(employee) : `Employee #${r.employeeId}`,
      departmentId: employee?.departmentId ?? 0,
      departmentName: department?.name ?? '—',
      branchId: employee?.branchId ?? 0,
      branchName: branch?.name ?? '—',
      shiftName: shift?.name ?? '—',
      shiftStart: shift?.startTime ?? null,
      shiftEnd: shift?.endTime ?? null,
      graceMinutes: shift?.graceMinutes ?? 0,
    };
  }

  protected override matchesFilters(
    item: AttendanceListItem,
    filters: Partial<AttendanceFilter>,
  ): boolean {
    const {
      dateFrom,
      dateTo,
      lateOnly,
      earlyOnly,
      overtimeOnly,
      minLateMinutes,
      minEarlyMinutes,
      workingDaysOnly,
      companyId,
      source,
      ...equality
    } = filters;
    return (
      matchesEqualityFilters(item, equality) &&
      (companyId == null || this.employees.findById(item.employeeId)?.companyId === companyId) &&
      isDateInRange(item.date, dateFrom, dateTo) &&
      (!lateOnly || item.lateMinutes > 0) &&
      (!earlyOnly || item.earlyLeaveMinutes > 0) &&
      (!overtimeOnly || item.overtimeMinutes > 0) &&
      (minLateMinutes == null || item.lateMinutes >= minLateMinutes) &&
      (minEarlyMinutes == null || item.earlyLeaveMinutes >= minEarlyMinutes) &&
      (!workingDaysOnly || !NON_WORKING_STATUSES.includes(item.status)) &&
      (source == null || item.checkInSource === source || item.checkOutSource === source)
    );
  }

  /**
   * Counts for the list screens. Like the API, it applies the search and the employee, company,
   * department, branch, date-range, workingDaysOnly and source filters, and ignores the status and
   * exception filters.
   */
  summarize(request: AttendanceSummaryRequest): Observable<AttendanceRecordSummary> {
    return this.respond(() => {
      const f = request.filters ?? {};
      const rows = this.filterNow(request.search, {
        employeeId: f.employeeId ?? null,
        companyId: f.companyId ?? null,
        departmentId: f.departmentId ?? null,
        branchId: f.branchId ?? null,
        dateFrom: f.dateFrom ?? null,
        dateTo: f.dateTo ?? null,
        workingDaysOnly: f.workingDaysOnly ?? null,
        source: f.source ?? null,
      });
      const late = rows.filter((r) => r.lateMinutes > 0);
      const early = rows.filter((r) => r.earlyLeaveMinutes > 0);
      const people = (list: AttendanceListItem[]) => new Set(list.map((r) => r.employeeId)).size;
      return {
        total: rows.length,
        statusCounts: ATTENDANCE_STATUSES.map((status) => ({
          status,
          count: rows.filter((r) => r.status === status).length,
        })).filter((c) => c.count > 0),
        late: late.length,
        latePeople: people(late),
        early: early.length,
        earlyPeople: people(early),
      };
    });
  }

  /** The half of the day the employee has approved half-day leave on; null when none (or unknown). */
  leaveHalfOn(employeeId: number, date: string): HalfDayPeriod | null {
    return (
      this.injector
        .get(LeaveApplicationMockService)
        .records()
        .find(
          (l) =>
            l.employeeId === employeeId &&
            l.status === 'Approved' &&
            l.halfDay &&
            hasDates(l) &&
            l.startDate <= date &&
            l.endDate >= date,
        )?.halfDayPeriod ?? null
    );
  }

  /** Whether the employee has approved full-day leave covering the date. */
  onFullDayLeave(employeeId: number, date: string): boolean {
    return this.injector
      .get(LeaveApplicationMockService)
      .records()
      .some(
        (l) =>
          l.employeeId === employeeId &&
          l.status === 'Approved' &&
          !l.halfDay &&
          hasDates(l) &&
          l.startDate <= date &&
          l.endDate >= date,
      );
  }

  /** The employee's record of a date, if there is one. */
  recordOn(employeeId: number, date: string): AttendanceRecord | undefined {
    return this.store().find((r) => r.employeeId === employeeId && r.date === date);
  }

  /** Synchronous insert used by other mock services (an approved adjustment of a missing day). */
  addRecord(record: Omit<AttendanceRecord, 'id'>): AttendanceRecord {
    const created: AttendanceRecord = { ...record, id: this.nextId() };
    this.store.update((items) => [...items, created]);
    return created;
  }

  /**
   * Holiday or Weekend when the record's date is a day off for its employee: a holiday of the
   * company wins; on a rotation the cycle decides (an Off step is a Weekend, any weekday of a
   * working step is a working day); otherwise the weekdays of the record's shift.
   */
  dayOffOf(
    record: Pick<AttendanceRecord, 'employeeId' | 'date' | 'shiftId'>,
  ): 'Holiday' | 'Weekend' | null {
    const shift = this.shifts.findById(record.shiftId ?? -1) ?? null;
    const employee = this.employees.findById(record.employeeId);
    const rules = employee
      ? dayRulesFor(this.assignments().scheduledDay(employee, record.date), shift)
      : shift;
    return (
      dayOffOn(record.date, rules, this.holidays.records(), employee?.companyId)?.status ?? null
    );
  }

  private assignments(): ShiftAssignmentMockService {
    return this.injector.get(ShiftAssignmentMockService);
  }

  /** Works the minutes and status out again, e.g. after half-day leave on that day was approved. */
  rederive(id: number): void {
    const record = this.findById(id);
    if (!record?.checkIn || record.isAdjusted || this.dayOffOf(record)) return;
    const shift = this.shifts.findById(record.shiftId ?? -1);
    if (!shift) return;
    const half = this.leaveHalfOn(record.employeeId, record.date);
    this.patchRecord(id, deriveAttendance(shift, record.checkIn, record.checkOut, undefined, half));
  }

  /** Synchronous in-place change used by other mock services (e.g. applying an adjustment). */
  patchRecord(id: number, changes: Partial<AttendanceRecord>): void {
    this.store.update((items) => items.map((r) => (r.id === id ? { ...r, ...changes } : r)));
  }

  /** The demo checks no locations, so the browser is never asked for one. */
  punchLocationPolicy(): Observable<PunchLocationPolicy> {
    return this.respond(() => ({ mode: 'Off' as const, webCheckInAllowed: true }));
  }

  punch(request: PunchRequest): Observable<AttendanceRecord> {
    return this.respond(() => {
      const employee = this.employees.findById(request.employeeId);
      if (!employee) {
        throw mockError('NotFound', `Employee #${request.employeeId} was not found.`);
      }
      // The employee's shift (on a rotation the representative one, D3): the rules of a punch on a
      // day without a scheduled shift, such as a rotation Off day (fallback as before).
      const ownShift = this.shifts.findById(employee.shiftId ?? -1) ?? this.shifts.records()[0];
      const recordOn = (day: string) =>
        this.store().find((r) => r.employeeId === request.employeeId && r.date === day);
      const context = this.assignments().scheduleContext();
      const scheduled = (day: string) => this.assignments().scheduledDay(employee, day, context);
      /** The record's shift, else the shift the resolver schedules that day (null: none). */
      const scheduledShift = (day: string, r: AttendanceRecord | undefined) =>
        (r && this.shifts.findById(r.shiftId ?? -1)) ||
        this.shifts.findById(scheduled(day).shiftId ?? -1) ||
        null;
      // Overnight shifts belong to the day they start: a check-in after midnight, before the shift
      // ends, is for the night before, and so is the check-out that closes it. Yesterday's shift
      // comes from the resolver (a rotation's night step), never from the employee's own shift.
      const yesterday = addDays(request.date, -1);
      const nightRecord = recordOn(yesterday);
      const nightShift = scheduledShift(yesterday, nightRecord);
      const forLastNight =
        !!nightShift &&
        runsOvernight(nightShift) &&
        (request.kind === 'in'
          ? request.time < nightShift.endTime
          : !recordOn(request.date)?.checkIn && !!nightRecord?.checkIn && !nightRecord.checkOut);
      const date = forLastNight ? yesterday : request.date;
      let record = recordOn(date);
      const shift = scheduledShift(date, record) ?? ownShift;
      // A rotation Off day is a weekly day off (Weekend); a working step works any weekday.
      const calendarDay =
        dayOffOn(
          date,
          dayRulesFor(scheduled(date), shift),
          this.holidays.records(),
          employee.companyId,
        )?.status ?? null;
      const leaveHalf = this.leaveHalfOn(request.employeeId, date);
      if (!record) {
        record = {
          id: this.nextId(),
          employeeId: request.employeeId,
          date,
          shiftId: shift.id,
          checkIn: null,
          checkOut: null,
          workedMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          overtimeMinutes: 0,
          status: calendarDay ?? 'Absent',
          checkInSource: null,
          checkOutSource: null,
          isAdjusted: false,
          remarks: '',
        };
        this.store.update((items) => [...items, record!]);
      }
      if (record.status === 'On Leave') {
        throw mockError('Conflict', 'You are on approved leave on this day.');
      }

      // Same rule as the API: a stored day-off status wins, otherwise the holiday calendar and the
      // shift's working days decide. Working on a day off is Present, with no late or early minutes.
      const dayOff =
        record.status === 'Weekend' || record.status === 'Holiday' ? record.status : calendarDay;
      const nonWorking = dayOff !== null;
      let changes: Partial<AttendanceRecord>;
      if (request.kind === 'in') {
        if (record.checkIn) {
          throw mockError('Conflict', `Already checked in at ${record.checkIn}.`);
        }
        const derived = deriveAttendance(shift, request.time, null, undefined, leaveHalf);
        changes = {
          ...derived,
          checkIn: request.time,
          checkInSource: 'Web',
          remarks: dayOff
            ? `Worked on a ${dayOff.toLowerCase()}`
            : derived.status === 'Late'
              ? 'Late arrival'
              : '',
        };
      } else {
        if (!record.checkIn) {
          throw mockError('Conflict', 'Check in before checking out.');
        }
        if (record.checkOut) {
          throw mockError('Conflict', `Already checked out at ${record.checkOut}.`);
        }
        if (!shift.isNightShift && request.time <= record.checkIn) {
          throw mockError('Validation', 'The check-out time must be after the check-in time.');
        }
        const derived = deriveAttendance(
          shift,
          record.checkIn,
          request.time,
          undefined,
          leaveHalf,
          this.overtimeContext.policyOn(employee, request.date)?.punchThresholdMinutes,
        );
        changes = { ...derived, checkOut: request.time, checkOutSource: 'Web' };
      }
      if (nonWorking) {
        changes = { ...changes, status: 'Present', lateMinutes: 0, earlyLeaveMinutes: 0 };
      }
      const updated = { ...record, ...changes };
      this.store.update((items) => items.map((r) => (r.id === updated.id ? updated : r)));
      this.activity.record(
        'attendance',
        `${fullName(employee)} checked ${request.kind === 'in' ? 'in' : 'out'} at ${request.time}`,
      );
      return updated;
    });
  }
}
