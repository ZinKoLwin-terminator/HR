import { ActivityEntry } from './activity.models';
import { PayrollRunStatus } from './payroll.models';

export interface HeadcountSummary {
  total: number;
  active: number;
  probation: number;
  newThisMonth: number;
  onLeaveToday: number;
  exitsThisMonth: number;
}

export interface TodayAttendanceSummary {
  date: string;
  scheduled: number;
  present: number;
  late: number;
  absent: number;
  onLeave: number;
  halfDay: number;
  /** Percentage of scheduled employees who checked in (present + late + half day). */
  attendanceRate: number;
  /** Who was absent without leave that day, by name (at most 8). */
  absentNames?: string[] | null;
}

export interface PayrollSummary {
  periodName: string;
  status: PayrollRunStatus;
  payDate: string;
  employeeCount: number;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  /** % change of net payroll versus the previous period. */
  netChangePercent: number;
  processedOn?: string | null;
  /** Who processed the run; that person cannot approve it. */
  processedBy?: string | null;
}

export interface CountByLabel {
  label: string;
  count: number;
}

export interface AttendanceTrendPoint {
  date: string;
  present: number;
  late: number;
  absent: number;
  onLeave: number;
}

export interface HeadcountGrowthPoint {
  /** yyyy-MM */
  month: string;
  headcount: number;
  joiners: number;
  exits: number;
}

export type UpcomingEventType = 'Holiday' | 'Birthday' | 'Work Anniversary' | 'Leave' | 'Probation';

export interface UpcomingEvent {
  date: string;
  title: string;
  subtitle: string;
  type: UpcomingEventType;
}

export interface PendingLeaveItem {
  id: number;
  employeeName: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  days: number;
  appliedOn: string;
  department?: string | null;
  /** Other people of the same department on approved or submitted leave on any of these days. */
  othersOffInDepartment?: number;
}

export interface RecruitmentSummary {
  openJobs: number;
  openPositions: number;
  activeCandidates: number;
  upcomingInterviews: number;
  /** Applications per pipeline stage (Applied → Selected). */
  funnel: CountByLabel[];
  /** Open openings with the most applicants in progress (at most 3). */
  topOpenings?: OpenPosition[] | null;
  /** Scheduled interviews from today to Sunday (at most 5). */
  interviewsThisWeek?: InterviewSlot[] | null;
}

export interface OpenPosition {
  id: number;
  title: string;
  department: string;
  applicants: number;
}

export interface InterviewSlot {
  id: number;
  candidateName: string;
  jobTitle: string;
  date: string;
  /** HH:mm */
  startTime: string;
}

export interface PersonOnDate {
  employeeId: number;
  name: string;
  date: string;
}

/**
 * Work waiting for the caller. A count is null when the caller may not act on it
 * (attendance:Approve for overtime and adjustments, payroll:Approve for missing salaries).
 */
export interface AttentionSummary {
  pendingOvertime: number | null;
  oldestOvertimeRequestedOn: string | null;
  pendingAdjustments: number | null;
  /** Attendance day of the longest-waiting adjustment request. */
  oldestAdjustmentDate: string | null;
  /** Current employees with no salary in force (left out of payroll). */
  employeesWithoutSalary: number | null;
  /** Probation ends within 30 days (or already passed), earliest first. */
  probationReviews: PersonOnDate[];
}

export interface DashboardSummary {
  generatedAt: string;
  headcount: HeadcountSummary;
  attendanceToday: TodayAttendanceSummary;
  pendingLeaveApprovals: number;
  pendingLeaves: PendingLeaveItem[];
  payroll: PayrollSummary | null;
  /** Null when the caller lacks recruitment:View (API); always present in the demo build. */
  recruitment: RecruitmentSummary | null;
  departmentDistribution: CountByLabel[];
  attendanceTrend: AttendanceTrendPoint[];
  headcountGrowth: HeadcountGrowthPoint[];
  recentActivities: ActivityEntry[];
  upcomingEvents: UpcomingEvent[];
  attention?: AttentionSummary | null;
}
