import { hasDates } from '../../core/models/leave.models';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { AttendanceRecord } from '../../core/models/attendance.models';
import {
  AttentionSummary,
  AttendanceTrendPoint,
  CountByLabel,
  DashboardSummary,
  HeadcountGrowthPoint,
  InterviewSlot,
  OpenPosition,
  PayrollSummary,
  PendingLeaveItem,
  RecruitmentSummary,
  TodayAttendanceSummary,
  UpcomingEvent,
} from '../../core/models/dashboard.models';
import { CURRENT_EMPLOYMENT_STATUSES, Employee, fullName } from '../../core/models/employee.models';
import { DashboardDataService } from '../../core/services/data/dashboard-data.service';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  addDays,
  addMonths,
  endOfMonth,
  startOfMonth,
  todayIso,
  yearsBetween,
} from '../../shared/utilities/date.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import {
  AttendanceRecordMockService,
  HolidayMockService,
} from '../attendance/attendance-mock.services';
import {
  AttendanceAdjustmentMockService,
  OvertimeMockService,
} from '../attendance/attendance-workflow-mock.services';
import { SalaryAssignmentMockService } from '../payroll/payroll-setup-mock.services';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { LeaveApplicationMockService, LeaveTypeMockService } from '../leave/leave-mock.services';
import { mockResponse } from '../mock-response';
import {
  CompanyMockService,
  DepartmentMockService,
} from '../organization/organization-mock.services';
import { PayrollRunMockService } from '../payroll/payroll-mock.services';
import {
  ApplicationMockService,
  CandidateMockService,
  InterviewMockService,
  JobOpeningMockService,
} from '../recruitment/recruitment-mock.services';

const NON_WORKING = new Set(['Weekend', 'Holiday']);
const UPCOMING_WINDOW_DAYS = 30;

/** Builds the dashboard from the live in-memory stores so it reflects CRUD changes. */
@Injectable({ providedIn: 'root' })
export class DashboardMockService implements DashboardDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly employees = inject(EmployeeMockService);
  private readonly departments = inject(DepartmentMockService);
  private readonly attendance = inject(AttendanceRecordMockService);
  private readonly holidays = inject(HolidayMockService);
  private readonly companies = inject(CompanyMockService);
  private readonly leaves = inject(LeaveApplicationMockService);
  private readonly leaveTypes = inject(LeaveTypeMockService);
  private readonly payrollRuns = inject(PayrollRunMockService);
  private readonly activity = inject(ActivityMockService);
  private readonly jobOpenings = inject(JobOpeningMockService);
  private readonly applications = inject(ApplicationMockService);
  private readonly interviews = inject(InterviewMockService);
  private readonly candidates = inject(CandidateMockService);
  private readonly overtime = inject(OvertimeMockService);
  private readonly adjustments = inject(AttendanceAdjustmentMockService);
  private readonly salaries = inject(SalaryAssignmentMockService);
  private readonly user = inject(CurrentUserService);

  getSummary(): Observable<DashboardSummary> {
    return mockResponse(() => this.buildSummary(), this.latency);
  }

  private buildSummary(): DashboardSummary {
    const today = todayIso();
    const employees = this.employees.records();
    const current = employees.filter((e) =>
      CURRENT_EMPLOYMENT_STATUSES.includes(e.employmentStatus),
    );
    const attendanceToday = this.todayAttendance(today);
    const pending = this.leaves
      .records()
      .filter(hasDates)
      .filter((l) => l.status === 'Submitted')
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
    const monthStart = startOfMonth(today);

    return {
      generatedAt: new Date().toISOString(),
      headcount: {
        total: current.length,
        active: current.filter((e) => e.employmentStatus === 'Active').length,
        probation: current.filter((e) => e.employmentStatus === 'Probation').length,
        newThisMonth: employees.filter(
          (e) => e.joiningDate >= addDays(today, -30) && e.joiningDate <= today,
        ).length,
        onLeaveToday: attendanceToday.onLeave,
        exitsThisMonth: employees.filter(
          (e) => e.exitDate && e.exitDate >= monthStart && e.exitDate <= today,
        ).length,
      },
      attendanceToday,
      pendingLeaveApprovals: pending.length,
      pendingLeaves: pending.slice(0, 5).map((l) => this.toPendingItem(l.id)),
      attention: this.attention(today, current),
      payroll: this.payrollSummary(),
      recruitment: this.recruitmentSummary(today),
      departmentDistribution: this.departmentDistribution(current),
      attendanceTrend: this.attendanceTrend(today, 14),
      headcountGrowth: this.headcountGrowth(today, employees),
      recentActivities: this.activity.snapshot(6),
      upcomingEvents: this.upcomingEvents(today, current),
    };
  }

  private recruitmentSummary(today: string): RecruitmentSummary {
    const open = this.jobOpenings.records().filter((j) => j.status === 'Open');
    const applications = this.applications.records();
    const stages = ['Applied', 'Screening', 'Interview', 'Selected'] as const;
    const inProgress = applications.filter((a) => a.stage !== 'Rejected' && a.stage !== 'Selected');
    const topOpenings: OpenPosition[] = open
      .map((j) => ({
        id: j.id,
        title: j.title,
        department: this.departments.findById(j.departmentId)?.name ?? '',
        applicants: inProgress.filter((a) => a.jobOpeningId === j.id).length,
      }))
      .sort((a, b) => b.applicants - a.applicants || a.title.localeCompare(b.title))
      .slice(0, 3);
    // The rest of this week: today to Sunday.
    const weekEnd = addDays(today, (7 - new Date(`${today}T00:00:00`).getDay()) % 7);
    const interviewsThisWeek: InterviewSlot[] = this.interviews
      .records()
      .filter((i) => i.status === 'Scheduled' && i.date >= today && i.date <= weekEnd)
      .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
      .slice(0, 5)
      .map((i) => {
        const application = this.applications.findById(i.applicationId);
        const candidate = application && this.candidates.findById(application.candidateId);
        const job = application && this.jobOpenings.findById(application.jobOpeningId);
        return {
          id: i.id,
          candidateName: candidate ? `${candidate.firstName} ${candidate.lastName}` : 'Candidate',
          jobTitle: job?.title ?? '',
          date: i.date,
          startTime: i.startTime.slice(0, 5),
        };
      });
    return {
      topOpenings,
      interviewsThisWeek,
      openJobs: open.length,
      openPositions: open.reduce((sum, j) => sum + j.vacancies, 0),
      activeCandidates: applications.filter((a) => a.stage !== 'Rejected' && a.stage !== 'Selected')
        .length,
      upcomingInterviews: this.interviews
        .records()
        .filter((i) => i.status === 'Scheduled' && i.date >= today).length,
      funnel: stages.map((stage) => ({
        label: stage,
        count: applications.filter((a) => a.stage === stage).length,
      })),
    };
  }

  private todayAttendance(today: string): TodayAttendanceSummary {
    const all = this.attendance.records();
    // On non-working days fall back to the most recent working day.
    const workingDates = [
      ...new Set(all.filter((r) => !NON_WORKING.has(r.status)).map((r) => r.date)),
    ]
      .filter((d) => d <= today)
      .sort();
    const date = workingDates.at(-1) ?? today;
    const records = all.filter((r) => r.date === date && !NON_WORKING.has(r.status));
    const count = (status: AttendanceRecord['status']) =>
      records.filter((r) => r.status === status).length;
    const present = count('Present');
    const late = count('Late');
    const halfDay = count('Half Day');
    const scheduled = records.length;
    const absentNames = records
      .filter((r) => r.status === 'Absent')
      .map((r) => this.employees.findById(r.employeeId))
      .filter((e): e is Employee => !!e)
      .map((e) => fullName(e))
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 8);
    return {
      absentNames,
      date,
      scheduled,
      present,
      late,
      halfDay,
      absent: count('Absent'),
      onLeave: count('On Leave'),
      attendanceRate: scheduled
        ? Math.round(((present + late + halfDay) / scheduled) * 1000) / 10
        : 0,
    };
  }

  private toPendingItem(id: number): PendingLeaveItem {
    const leave = this.leaves.findById(id)!;
    const employee = this.employees.findById(leave.employeeId);
    const start = leave.startDate ?? '';
    const end = leave.endDate ?? '';
    // Other people of the same department on approved or submitted leave on any of these days.
    const othersOff = new Set(
      this.leaves
        .records()
        .filter(hasDates)
        .filter(
          (l) =>
            (l.status === 'Approved' || l.status === 'Submitted') &&
            l.employeeId !== leave.employeeId &&
            l.startDate <= end &&
            l.endDate >= start &&
            this.employees.findById(l.employeeId)?.departmentId === employee?.departmentId,
        )
        .map((l) => l.employeeId),
    ).size;
    return {
      department: employee
        ? (this.departments.findById(employee.departmentId)?.name ?? null)
        : null,
      othersOffInDepartment: employee ? othersOff : 0,
      id: leave.id,
      employeeName: employee ? fullName(employee) : `Employee #${leave.employeeId}`,
      leaveTypeName: this.leaveTypes.findById(leave.leaveTypeId)?.name ?? 'Leave',
      // Submitted leave always has its dates; only a draft may lack them.
      startDate: leave.startDate ?? '',
      endDate: leave.endDate ?? '',
      days: leave.days,
      appliedOn: leave.appliedOn,
    };
  }

  private payrollSummary(): PayrollSummary | null {
    // Only periods that have been processed carry figures (a draft has no payslips yet).
    const runs = [...this.payrollRuns.records()]
      .filter((r) => r.status !== 'Draft')
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
    const latest = runs.at(-1);
    if (!latest) {
      return null;
    }
    const previous = runs.at(-2);
    const change = previous?.totalNet
      ? ((latest.totalNet - previous.totalNet) / previous.totalNet) * 100
      : 0;
    return {
      periodName: latest.periodName,
      status: latest.status,
      payDate: latest.payDate,
      employeeCount: latest.employeeCount,
      totalGross: latest.totalGross,
      totalDeductions: latest.totalDeductions,
      totalNet: latest.totalNet,
      netChangePercent: Math.round(change * 10) / 10,
      processedOn: latest.processedOn,
      processedBy: latest.processedBy ?? null,
    };
  }

  /** Mirrors the API's "needs your attention" figures (the demo shows them all; the API gates them by permission). */
  private attention(today: string, current: Employee[]): AttentionSummary {
    const own = this.user.current().employeeId ?? -1;
    const ot = this.overtime
      .records()
      .filter((o) => o.status === 'Pending' && o.employeeId !== own);
    const adj = this.adjustments
      .records()
      .filter((a) => a.status === 'Pending' && a.employeeId !== own);
    const withSalary = new Set(
      this.salaries
        .records()
        .filter((a) => a.effectiveFrom <= today)
        .map((a) => a.employeeId),
    );
    const until = addDays(today, UPCOMING_WINDOW_DAYS);
    const earliest = (dates: string[]) => (dates.length ? [...dates].sort()[0] : null);
    return {
      pendingOvertime: ot.length,
      oldestOvertimeRequestedOn: earliest(ot.map((o) => o.requestedOn)),
      pendingAdjustments: adj.length,
      oldestAdjustmentDate: earliest(adj.map((a) => a.date)),
      employeesWithoutSalary: current.filter((e) => !withSalary.has(e.id)).length,
      probationReviews: current
        .filter((e) => e.employmentStatus === 'Probation' && !!e.probationEndDate)
        .filter((e) => (e.probationEndDate ?? '') <= until)
        .sort((a, b) => (a.probationEndDate ?? '').localeCompare(b.probationEndDate ?? ''))
        .map((e) => ({ employeeId: e.id, name: fullName(e), date: e.probationEndDate ?? '' })),
    };
  }

  private departmentDistribution(current: Employee[]): CountByLabel[] {
    const counts = new Map<number, number>();
    for (const e of current) {
      counts.set(e.departmentId, (counts.get(e.departmentId) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([id, count]) => ({
        label: this.departments.findById(id)?.name ?? `Department #${id}`,
        count,
      }))
      .sort((a, b) => b.count - a.count);
  }

  private attendanceTrend(today: string, days: number): AttendanceTrendPoint[] {
    const byDate = new Map<string, AttendanceTrendPoint>();
    for (const r of this.attendance.records()) {
      if (r.date > today || NON_WORKING.has(r.status)) {
        continue;
      }
      const point = byDate.get(r.date) ?? {
        date: r.date,
        present: 0,
        late: 0,
        absent: 0,
        onLeave: 0,
      };
      if (r.status === 'Present' || r.status === 'Half Day') point.present++;
      else if (r.status === 'Late') point.late++;
      else if (r.status === 'Absent') point.absent++;
      else if (r.status === 'On Leave') point.onLeave++;
      byDate.set(r.date, point);
    }
    return (
      [...byDate.values()]
        .sort((a, b) => a.date.localeCompare(b.date))
        // Ignore lightly-staffed days (e.g. Saturday rotations) so the trend compares like with like.
        .filter((p) => p.present + p.late + p.absent + p.onLeave >= 20)
        .slice(-days)
    );
  }

  private headcountGrowth(today: string, employees: Employee[]): HeadcountGrowthPoint[] {
    const points: HeadcountGrowthPoint[] = [];
    for (let offset = -11; offset <= 0; offset++) {
      const from = addMonths(startOfMonth(today), offset);
      const to = endOfMonth(from);
      points.push({
        month: from.slice(0, 7),
        headcount: employees.filter((e) => e.joiningDate <= to && (!e.exitDate || e.exitDate > to))
          .length,
        joiners: employees.filter((e) => e.joiningDate >= from && e.joiningDate <= to).length,
        exits: employees.filter((e) => e.exitDate && e.exitDate >= from && e.exitDate <= to).length,
      });
    }
    return points;
  }

  private upcomingEvents(today: string, current: Employee[]): UpcomingEvent[] {
    const until = addDays(today, UPCOMING_WINDOW_DAYS);
    const inWindow = (d: string) => d >= today && d <= until;
    /** Next occurrence (this year or next) of a recurring month-day. */
    const nextOccurrence = (date: string) => {
      const thisYear = `${today.slice(0, 4)}${date.slice(4, 10)}`;
      return thisYear >= today ? thisYear : `${Number(today.slice(0, 4)) + 1}${date.slice(4, 10)}`;
    };
    const events: UpcomingEvent[] = [];

    for (const h of this.holidays.records()) {
      if (inWindow(h.date)) {
        events.push({
          date: h.date,
          title: h.name,
          // A company's own holiday names the company (a date may hold one per company).
          subtitle:
            h.companyId === null || h.companyId === undefined
              ? `${h.type} holiday`
              : `${h.type} holiday · ${this.companies.findById(h.companyId)?.name ?? 'One company'}`,
          type: 'Holiday',
        });
      }
    }
    for (const e of current) {
      const birthday = nextOccurrence(e.dateOfBirth);
      if (inWindow(birthday)) {
        events.push({ date: birthday, title: fullName(e), subtitle: 'Birthday', type: 'Birthday' });
      }
      const anniversary = nextOccurrence(e.joiningDate);
      const years = yearsBetween(e.joiningDate, anniversary);
      if (years >= 1 && inWindow(anniversary)) {
        events.push({
          date: anniversary,
          title: fullName(e),
          subtitle: `${years} year${years > 1 ? 's' : ''} with the company`,
          type: 'Work Anniversary',
        });
      }
      if (
        e.employmentStatus === 'Probation' &&
        e.probationEndDate &&
        inWindow(e.probationEndDate)
      ) {
        events.push({
          date: e.probationEndDate,
          title: fullName(e),
          subtitle: 'Probation review due',
          type: 'Probation',
        });
      }
    }
    for (const l of this.leaves.records()) {
      if (l.status === 'Approved' && hasDates(l) && l.startDate > today && inWindow(l.startDate)) {
        const employee = this.employees.findById(l.employeeId);
        events.push({
          date: l.startDate,
          title: employee ? fullName(employee) : `Employee #${l.employeeId}`,
          subtitle: `${this.leaveTypes.findById(l.leaveTypeId)?.name ?? 'Leave'} · ${l.days} day(s)`,
          type: 'Leave',
        });
      }
    }
    return events.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10);
  }
}
