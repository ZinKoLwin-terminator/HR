import { hasDates } from '../../core/models/leave.models';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import {
  AttendanceException,
  AttendanceLeaveEntry,
  AttendanceOverview,
  AttendanceRecord,
  AttendanceTrendDay,
  DepartmentAttendance,
  ScheduleCell,
  ScheduleQuery,
  ScheduleRow,
  ScheduleShift,
  WorkSchedule,
} from '../../core/models/attendance.models';
import { CURRENT_EMPLOYMENT_STATUSES, fullName } from '../../core/models/employee.models';
import {
  AttendanceOverviewDataService,
  WorkScheduleDataService,
} from '../../core/services/data/attendance-data.services';
import { holidaysFor } from '../../core/utilities/holiday-scope';
import { addDays } from '../../shared/utilities/date.util';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { LeaveApplicationMockService, LeaveTypeMockService } from '../leave/leave-mock.services';
import { mockResponse } from '../mock-response';
import {
  BranchMockService,
  DepartmentMockService,
} from '../organization/organization-mock.services';
import {
  AttendanceRecordMockService,
  HolidayMockService,
  ShiftMockService,
} from './attendance-mock.services';
import { ShiftAssignmentMockService } from './shift-assignment-mock.service';

const NON_WORKING = new Set(['Weekend', 'Holiday']);
const TREND_DAYS = 14;
const LIST_LIMIT = 8;

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

/** Day-level attendance dashboard figures, computed from the live record store. */
@Injectable({ providedIn: 'root' })
export class AttendanceOverviewMockService implements AttendanceOverviewDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly records = inject(AttendanceRecordMockService);
  private readonly employees = inject(EmployeeMockService);
  private readonly departments = inject(DepartmentMockService);
  private readonly shifts = inject(ShiftMockService);
  private readonly leaves = inject(LeaveApplicationMockService);
  private readonly leaveTypes = inject(LeaveTypeMockService);

  getOverview(date: string, branchId: number | null): Observable<AttendanceOverview> {
    return mockResponse(() => {
      const employeeById = new Map(this.employees.records().map((e) => [e.id, e]));
      const inScope = (r: AttendanceRecord) => {
        const e = employeeById.get(r.employeeId);
        return !!e && (branchId === null || e.branchId === branchId);
      };
      const from = addDays(date, -(TREND_DAYS - 1));
      const all = this.records
        .records()
        .filter(
          (r) => r.date >= from && r.date <= date && !NON_WORKING.has(r.status) && inScope(r),
        );

      const day = all.filter((r) => r.date === date);
      const count = (status: AttendanceRecord['status']) =>
        day.filter((r) => r.status === status).length;
      const present = count('Present');
      const late = count('Late');
      const halfDay = count('Half Day');
      const departmentName = (id: number) => this.departments.findById(id)?.name ?? '—';

      const byDept = new Map<number, DepartmentAttendance>();
      for (const r of day) {
        const e = employeeById.get(r.employeeId)!;
        const row =
          byDept.get(e.departmentId) ??
          ({
            departmentId: e.departmentId,
            department:
              this.departments.findById(e.departmentId)?.name ?? `Department #${e.departmentId}`,
            present: 0,
            late: 0,
            halfDay: 0,
            absent: 0,
            onLeave: 0,
            total: 0,
          } satisfies DepartmentAttendance);
        row.total++;
        if (r.status === 'Present') row.present++;
        else if (r.status === 'Late') row.late++;
        else if (r.status === 'Half Day') row.halfDay++;
        else if (r.status === 'Absent') row.absent++;
        else if (r.status === 'On Leave') row.onLeave++;
        byDept.set(e.departmentId, row);
      }

      const person = (r: AttendanceRecord) => {
        const e = employeeById.get(r.employeeId)!;
        return {
          employeeId: e.id,
          employeeCode: e.employeeCode,
          name: fullName(e),
          department: departmentName(e.departmentId),
        };
      };
      const toException = (r: AttendanceRecord, detail: string): AttendanceException => {
        const shiftId = r.shiftId ?? employeeById.get(r.employeeId)?.shiftId ?? null;
        const shift = shiftId === null ? undefined : this.shifts.findById(shiftId);
        return {
          ...person(r),
          detail,
          checkIn: r.checkIn,
          lateMinutes: r.status === 'Late' ? r.lateMinutes : 0,
          shiftStart: shift?.startTime ?? null,
          shiftEnd: shift?.endTime ?? null,
        };
      };

      // Leave: the type of the approved application covering the date. Half day: remarks or hours.
      const leaveType = (employeeId: number) => {
        const leave = this.leaves
          .records()
          .find(
            (l) =>
              l.employeeId === employeeId &&
              l.status === 'Approved' &&
              hasDates(l) &&
              date >= l.startDate &&
              date <= l.endDate,
          );
        return (leave && this.leaveTypes.findById(leave.leaveTypeId)?.name) || 'On leave';
      };
      const onLeave: AttendanceLeaveEntry[] = [
        ...day
          .filter((r) => r.status === 'On Leave')
          .map((r) => ({ ...person(r), kind: 'Leave' as const, detail: leaveType(r.employeeId) }))
          .sort(byName),
        ...day
          .filter((r) => r.status === 'Half Day')
          .map((r) => ({
            ...person(r),
            kind: 'HalfDay' as const,
            detail: r.remarks.trim() || `In ${r.checkIn ?? '—'} · out ${r.checkOut ?? '—'}`,
          }))
          .sort(byName),
      ].slice(0, LIST_LIMIT);

      // Trend: every calendar day of the window, zeros on days nobody was scheduled.
      const trend: AttendanceTrendDay[] = Array.from({ length: TREND_DAYS }, (_, i) => {
        const d = addDays(from, i);
        const rows = all.filter((r) => r.date === d);
        const n = (status: AttendanceRecord['status']) =>
          rows.filter((r) => r.status === status).length;
        return {
          date: d,
          scheduled: rows.length,
          present: n('Present'),
          late: n('Late'),
          halfDay: n('Half Day'),
          absent: n('Absent'),
          onLeave: n('On Leave'),
        };
      });

      return {
        summary: {
          date,
          scheduled: day.length,
          present,
          late,
          halfDay,
          absent: count('Absent'),
          onLeave: count('On Leave'),
          attendanceRate: day.length
            ? Math.round(((present + late + halfDay) / day.length) * 1000) / 10
            : 0,
        },
        byDepartment: [...byDept.values()].sort((a, b) => b.total - a.total),
        late: day
          .filter((r) => r.status === 'Late')
          .sort((a, b) => b.lateMinutes - a.lateMinutes)
          .slice(0, LIST_LIMIT)
          .map((r) => toException(r, `Checked in ${r.checkIn} · ${r.lateMinutes} min late`)),
        absent: day
          .filter((r) => r.status === 'Absent')
          .map((r) => toException(r, 'No check-in recorded'))
          .sort(byName)
          .slice(0, LIST_LIMIT),
        onLeave,
        trend,
      };
    }, this.latency);
  }
}

/** Weekly roster: which shift each employee works on each day, with holidays and leave. */
@Injectable({ providedIn: 'root' })
export class WorkScheduleMockService implements WorkScheduleDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly employees = inject(EmployeeMockService);
  private readonly departments = inject(DepartmentMockService);
  private readonly branches = inject(BranchMockService);
  private readonly shifts = inject(ShiftMockService);
  private readonly assignments = inject(ShiftAssignmentMockService);
  private readonly holidays = inject(HolidayMockService);
  private readonly leaves = inject(LeaveApplicationMockService);
  private readonly leaveTypes = inject(LeaveTypeMockService);

  /**
   * Same rules as the API: holiday (one for every company or for the employee's company, see
   * {@link holidaysFor}), then approved leave, then the shift in force that day (looked
   * up day by day with the shared resolver, see `core/utilities/shift-rotation.ts`): its hours on a
   * working day, Off otherwise, NoShift when there is none. On a rotation the cycle decides: a
   * working step shows its shift on any weekday, an Off step is Off (no shift in force). No
   * fallback to another shift.
   */
  getWeek(query: ScheduleQuery): Observable<WorkSchedule> {
    return mockResponse(() => {
      const days = Array.from({ length: 7 }, (_, i) => addDays(query.weekStart, i));
      const weekEnd = days[6];
      // Every holiday of the week, of every company (a date may hold one per company).
      const weekHolidays = this.holidays
        .records()
        .filter((h) => h.date >= query.weekStart && h.date <= weekEnd)
        .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
      const approvedLeaves = this.leaves
        .records()
        .filter(hasDates)
        .filter(
          (l) => l.status === 'Approved' && l.startDate <= weekEnd && l.endDate >= query.weekStart,
        );
      const context = this.assignments.scheduleContext();
      const used = new Set<number>();

      const rows: ScheduleRow[] = this.employees
        .records()
        .filter(
          (e) =>
            CURRENT_EMPLOYMENT_STATUSES.includes(e.employmentStatus) &&
            (query.companyId == null || e.companyId === query.companyId) &&
            (query.departmentId === null || e.departmentId === query.departmentId) &&
            (query.branchId === null || e.branchId === query.branchId),
        )
        .map((e) => {
          // Only the holidays for every company or for the employee's own company.
          const holidays = holidaysFor(weekHolidays, e.companyId);
          const cells: ScheduleCell[] = days.map((date) => {
            const day = this.assignments.scheduledDay(e, date, context);
            const shift = day.shiftId === null ? undefined : this.shifts.findById(day.shiftId);
            const inForce = shift?.id ?? null;
            const holiday = holidays.find((h) => h.date === date)?.name;
            if (holiday) return { date, kind: 'Holiday', label: holiday, shiftId: inForce };
            const leave = approvedLeaves.find(
              (l) => l.employeeId === e.id && date >= l.startDate && date <= l.endDate,
            );
            if (leave) {
              const type = this.leaveTypes.findById(leave.leaveTypeId)?.name ?? 'On leave';
              return { date, kind: 'Leave', label: type, shiftId: inForce };
            }
            if (day.source === 'Rotation' && day.shiftId === null) {
              return { date, kind: 'Off', label: 'Off', shiftId: null };
            }
            if (!shift) return { date, kind: 'NoShift', label: 'No shift', shiftId: null };
            return day.isWorkDay
              ? {
                  date,
                  kind: 'Shift',
                  label: `${shift.startTime}–${shift.endTime}`,
                  shiftId: shift.id,
                }
              : { date, kind: 'Off', label: 'Off', shiftId: shift.id };
          });
          for (const c of cells) if (c.shiftId !== null) used.add(c.shiftId);
          return {
            employeeId: e.id,
            employeeCode: e.employeeCode,
            employeeName: fullName(e),
            departmentId: e.departmentId,
            department: this.departments.findById(e.departmentId)?.name ?? '—',
            branchId: e.branchId,
            branch: this.branches.findById(e.branchId)?.name ?? '—',
            shiftIds: [
              ...new Set(
                cells
                  .filter((c) => c.kind === 'Shift' && c.shiftId !== null)
                  .map((c) => c.shiftId!),
              ),
            ],
            cells,
          };
        })
        .sort(
          (a, b) =>
            a.department.localeCompare(b.department) ||
            a.employeeName.localeCompare(b.employeeName),
        );

      const shifts: ScheduleShift[] = [...used]
        .map((id) => this.shifts.findById(id))
        .filter((s) => s !== undefined)
        .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name))
        .map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          startTime: s.startTime,
          endTime: s.endTime,
          color: s.color,
        }));
      const holidays = weekHolidays.map((h) => ({ date: h.date, name: h.name, type: h.type }));

      return { weekStart: query.weekStart, days, rows, shifts, holidays };
    }, this.latency);
  }
}
