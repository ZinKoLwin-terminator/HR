import { provideHttpClient, withInterceptors, withXsrfConfiguration } from '@angular/common/http';
import {
  EnvironmentProviders,
  Provider,
  Type,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
} from '@angular/core';
import { AuthService, SERVER_SESSION } from '../core/services/auth.service';
import { AuthDataService } from '../core/services/data/auth-data.service';
import {
  AttendanceAdjustmentDataService,
  AttendanceOverviewDataService,
  AttendanceRecordDataService,
  HolidayDataService,
  OvertimeDataService,
  PunchLocationDataService,
  RotationPatternDataService,
  ShiftAssignmentDataService,
  ShiftDataService,
  ShiftLookupDataService,
  WorkScheduleDataService,
} from '../core/services/data/attendance-data.services';
import {
  BranchDataService,
  CompanyDataService,
  DepartmentDataService,
  JobGradeDataService,
  OrganizationLookupDataService,
  PositionDataService,
  SectionDataService,
} from '../core/services/data/organization-data.services';
import { BlacklistDataService } from '../core/services/data/blacklist-data.service';
import { EmployeeBackgroundDataService } from '../core/services/data/employee-background-data.service';
import {
  EmployeeDataService,
  EmployeeLookupDataService,
} from '../core/services/data/employee-data.service';
import {
  EmployeeDocumentDataService,
  EmployeeSalaryDataService,
  EmploymentHistoryDataService,
} from '../core/services/data/employee-extras-data.services';
import {
  EvaluationPeriodDataService,
  KPI_INSIGHT_METHODS,
  KpiCategoryDataService,
  KpiInsightDataService,
  KpiTemplateDataService,
  RatingBandDataService,
  ScorecardDataService,
} from '../core/services/data/kpi-data.services';
import {
  GRIEVANCE_CASE_METHODS,
  GRIEVANCE_CATEGORY_METHODS,
  GRIEVANCE_INSIGHT_METHODS,
  GRIEVANCE_MY_METHODS,
  GrievanceCaseDataService,
  GrievanceCategoryDataService,
  GrievanceInsightDataService,
  MyGrievanceDataService,
} from '../core/services/data/grievance-data.services';
import {
  FineDataService,
  FinePolicyDataService,
  FineTypeDataService,
  MyFineDataService,
} from '../core/services/data/fine-data.services';
import { lazyDataService } from '../core/services/data/lazy-data-service';
import {
  ANNOUNCEMENT_METHODS,
  AnnouncementDataService,
  MY_ANNOUNCEMENT_METHODS,
  MyAnnouncementDataService,
} from '../core/services/data/announcement-data.services';
import {
  LeaveApplicationDataService,
  LeaveBalanceDataService,
  LeaveCalendarDataService,
  LeavePolicyDataService,
  LeaveTypeDataService,
  SandwichLeaveRuleDataService,
} from '../core/services/data/leave-data.services';
import {
  ApplicationDataService,
  CandidateDataService,
  InterviewDataService,
  JobOpeningDataService,
} from '../core/services/data/recruitment-data.services';
import {
  ActivityDataService,
  NotificationDataService,
} from '../core/services/data/activity-data.service';
import {
  ExcelExportDataService,
  ExcelImportDataService,
  ExcelModuleCatalogDataService,
} from '../core/services/data/excel-data.services';
import {
  MyPayslipDataService,
  AbsenceDeductionPolicyDataService,
  ProrationPolicyDataService,
  AttendanceBonusPolicyDataService,
  PayItemDataService,
  PayrollRunDataService,
  PayslipDataService,
  SalaryAssignmentDataService,
  SalaryComponentDataService,
  SalaryStructureDataService,
  SalaryStructureSummaryDataService,
} from '../core/services/data/payroll-data.services';
import { OvertimePolicyDataService } from '../core/services/data/overtime-policy-data.service';
import { DashboardDataService } from '../core/services/data/dashboard-data.service';
import {
  GeneralSettingsDataService,
  RoleDataService,
  RolePermissionDataService,
  PasswordResetRequestDataService,
  UserDataService,
} from '../core/services/data/settings-data.services';
import { API_BASE_URL } from './api-base-url';
import { ActivityHttpService } from './activity/activity-http.service';
import { NotificationHttpService } from './activity/notification-http.service';
import { DashboardHttpService } from './dashboard/dashboard-http.service';
import {
  AttendanceAdjustmentHttpService,
  OvertimeHttpService,
} from './attendance/attendance-approval-http.services';
import { HolidayHttpService, ShiftHttpService } from './attendance/attendance-http.services';
import { ShiftLookupHttpService } from './attendance/shift-lookup-http.service';
import { ShiftAssignmentHttpService } from './attendance/shift-assignment-http.service';
import { RotationPatternHttpService } from './attendance/rotation-pattern-http.service';
import { AttendanceRecordHttpService } from './attendance/attendance-record-http.service';
import {
  AttendanceOverviewHttpService,
  WorkScheduleHttpService,
} from './attendance/attendance-views-http.services';
import {
  ExcelCatalogHttpService,
  ExcelExportHttpService,
  ExcelImportHttpService,
} from './excel/excel-http.service';
import { BlacklistHttpService } from './employees/blacklist-http.service';
import { EmployeeBackgroundHttpService } from './employees/employee-background-http.service';
import { EmployeeHttpService } from './employees/employee-http.service';
import { EmployeeLookupHttpService } from './employees/employee-lookup-http.service';
import { EmployeeDocumentHttpService } from './employees/employee-document-http.service';
import { EmployeeSalaryHttpService } from './employees/employee-salary-http.service';
import { EmploymentHistoryHttpService } from './employees/employment-history-http.service';
import {
  EvaluationPeriodHttpService,
  KpiCategoryHttpService,
  KpiTemplateHttpService,
  RatingBandHttpService,
} from './kpi/kpi-setup-http.services';
import { ScorecardHttpService } from './kpi/scorecard-http.service';
import { LeaveApplicationHttpService } from './leave/leave-application-http.service';
import { LeaveBalanceHttpService } from './leave/leave-balance-http.service';
import { LeaveCalendarHttpService } from './leave/leave-calendar-http.service';
import { LeavePolicyHttpService, LeaveTypeHttpService } from './leave/leave-http.services';
import { ApplicationHttpService } from './recruitment/application-http.service';
import { CandidateHttpService } from './recruitment/candidate-http.service';
import { InterviewHttpService } from './recruitment/interview-http.service';
import { JobOpeningHttpService } from './recruitment/job-opening-http.service';
import {
  GeneralSettingsHttpService,
  RolePermissionHttpService,
} from './settings/settings-config-http.services';
import { PasswordResetRequestHttpService } from './settings/password-reset-request-http.service';
import { RoleHttpService, UserHttpService } from './settings/user-role-http.services';
import { OvertimePolicyHttpService } from './payroll/overtime-policy-http.service';
import {
  FineHttpService,
  FinePolicyHttpService,
  FineTypeHttpService,
  MyFineHttpService,
} from './payroll/fine-http.services';
import { PayItemHttpService } from './payroll/pay-item-http.service';
import { AttendanceBonusPolicyHttpService } from './payroll/attendance-bonus-http.service';
import { AbsenceDeductionPolicyHttpService } from './payroll/absence-deduction-http.service';
import { ProrationPolicyHttpService } from './payroll/proration-http.service';
import { PayrollRunHttpService } from './payroll/payroll-run-http.service';
import {
  SalaryComponentHttpService,
  SalaryStructureHttpService,
  SalaryStructureSummaryHttpService,
} from './payroll/payroll-setup-http.services';
import { MyPayslipHttpService } from './payroll/my-payslip-http.service';
import { PayslipHttpService } from './payroll/payslip-http.service';
import { SalaryAssignmentHttpService } from './payroll/salary-assignment-http.service';
import { apiAuthInterceptor } from './auth/api-auth.interceptor';
import { AuthHttpService } from './auth/auth-http.service';
import {
  BranchHttpService,
  CompanyHttpService,
  DepartmentHttpService,
  JobGradeHttpService,
  PositionHttpService,
  SectionHttpService,
} from './organization/organization-http.services';
import { OrganizationLookupHttpService } from './organization/organization-lookup-http.service';
import { PunchLocationHttpService } from './attendance/punch-location-http.service';
import { SandwichLeaveRuleHttpService } from './leave/sandwich-leave-rule-http.service';

export interface ApiDataOptions {
  /** Master switch. When false nothing is registered and the mocks stay in charge. */
  enabled: boolean;
  /** API root. Defaults to `/api` (dev proxy). */
  baseUrl?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AbstractType<T> = abstract new (...args: any[]) => T;

function bind<T>(contract: AbstractType<T>, implementation: Type<T>): Provider {
  return { provide: contract, useExisting: implementation };
}

/**
 * Binds ONLY the Organization, Employee (employees, history, documents, salary summary, background), Leave, Attendance, Recruitment, Settings, Excel, Dashboard, Activity, Notification, Payroll, KPI and Grievance contracts to HTTP. Only the demo-data contract stays on its mock
 * (the adapter is per dependency cluster). Register it AFTER `provideMockDataServices()` so
 * these bindings win; `app.config.ts` does that and the switch defaults to off.
 */
export function provideApiDataServices(options: ApiDataOptions): EnvironmentProviders {
  if (!options.enabled) {
    return makeEnvironmentProviders([]);
  }
  return makeEnvironmentProviders([
    provideHttpClient(
      withInterceptors([apiAuthInterceptor]),
      // The API sets the XSRF-TOKEN cookie (GET auth/antiforgery); Angular echoes it as X-XSRF-TOKEN.
      withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' }),
    ),
    { provide: API_BASE_URL, useValue: options.baseUrl ?? '/api' },
    bind(CompanyDataService, CompanyHttpService),
    bind(BranchDataService, BranchHttpService),
    bind(DepartmentDataService, DepartmentHttpService),
    bind(SectionDataService, SectionHttpService),
    bind(JobGradeDataService, JobGradeHttpService),
    bind(PositionDataService, PositionHttpService),
    // Names of every organization row for dropdowns (any signed-in user; no organization:View).
    bind(OrganizationLookupDataService, OrganizationLookupHttpService),
    // Employees: list, record, personal, bank, status and read-only history.
    bind(EmployeeDataService, EmployeeHttpService),
    bind(EmploymentHistoryDataService, EmploymentHistoryHttpService),
    // Employee picker for other modules (current employees, no personal data) and the do-not-rehire list.
    bind(EmployeeLookupDataService, EmployeeLookupHttpService),
    bind(BlacklistDataService, BlacklistHttpService),
    // Documents (metadata only, personal-data keys) and the server-computed salary summary.
    bind(EmployeeDocumentDataService, EmployeeDocumentHttpService),
    bind(EmployeeSalaryDataService, EmployeeSalaryHttpService),
    // Background (family, work experience, qualifications): personal-data keys, one PUT for all three lists.
    bind(EmployeeBackgroundDataService, EmployeeBackgroundHttpService),
    // Leave: types, policies, applications (with the submit/approve/reject/cancel commands), balances, calendar.
    bind(LeaveTypeDataService, LeaveTypeHttpService),
    bind(LeavePolicyDataService, LeavePolicyHttpService),
    bind(SandwichLeaveRuleDataService, SandwichLeaveRuleHttpService),
    bind(LeaveApplicationDataService, LeaveApplicationHttpService),
    bind(LeaveBalanceDataService, LeaveBalanceHttpService),
    bind(LeaveCalendarDataService, LeaveCalendarHttpService),
    // KPI / performance: categories, templates, rating bands, periods (with their commands) and scorecards (assignment, plan, results, review, evidence).
    bind(KpiCategoryDataService, KpiCategoryHttpService),
    bind(KpiTemplateDataService, KpiTemplateHttpService),
    bind(RatingBandDataService, RatingBandHttpService),
    bind(EvaluationPeriodDataService, EvaluationPeriodHttpService),
    bind(ScorecardDataService, ScorecardHttpService),
    // Dashboards and reports (read only), loaded on first use to keep them out of the initial bundle.
    {
      provide: KpiInsightDataService,
      useFactory: lazyDataService(
        () => import('./kpi/kpi-insight-http.service').then((m) => m.KpiInsightHttpService),
        KPI_INSIGHT_METHODS,
      ),
    },
    // Grievances (`/api/grievances`): categories, the submitter's own cases, the case team and the
    // dashboards and reports. All four load on first use, so none is in the initial bundle.
    {
      provide: GrievanceCategoryDataService,
      useFactory: lazyDataService(
        () =>
          import('./grievance/grievance-category-http.service').then(
            (m) => m.GrievanceCategoryHttpService,
          ),
        GRIEVANCE_CATEGORY_METHODS,
      ),
    },
    {
      provide: MyGrievanceDataService,
      useFactory: lazyDataService(
        () => import('./grievance/my-grievance-http.service').then((m) => m.MyGrievanceHttpService),
        GRIEVANCE_MY_METHODS,
      ),
    },
    {
      provide: GrievanceCaseDataService,
      useFactory: lazyDataService(
        () =>
          import('./grievance/grievance-case-http.service').then((m) => m.GrievanceCaseHttpService),
        GRIEVANCE_CASE_METHODS,
      ),
    },
    {
      provide: GrievanceInsightDataService,
      useFactory: lazyDataService(
        () =>
          import('./grievance/grievance-insight-http.service').then(
            (m) => m.GrievanceInsightHttpService,
          ),
        GRIEVANCE_INSIGHT_METHODS,
      ),
    },
    // Attendance: shifts, holidays, read-only records with punches, adjustments, overtime, overview, schedule.
    bind(ShiftDataService, ShiftHttpService),
    bind(ShiftLookupDataService, ShiftLookupHttpService),
    bind(ShiftAssignmentDataService, ShiftAssignmentHttpService),
    bind(RotationPatternDataService, RotationPatternHttpService),
    bind(HolidayDataService, HolidayHttpService),
    bind(AttendanceRecordDataService, AttendanceRecordHttpService),
    bind(AttendanceAdjustmentDataService, AttendanceAdjustmentHttpService),
    bind(OvertimeDataService, OvertimeHttpService),
    bind(AttendanceOverviewDataService, AttendanceOverviewHttpService),
    bind(PunchLocationDataService, PunchLocationHttpService),
    bind(WorkScheduleDataService, WorkScheduleHttpService),
    // Recruitment: job openings (status commands), candidates, applications (stage command), interviews (outcome and cancel commands).
    bind(JobOpeningDataService, JobOpeningHttpService),
    bind(CandidateDataService, CandidateHttpService),
    bind(ApplicationDataService, ApplicationHttpService),
    bind(InterviewDataService, InterviewHttpService),
    // Dashboard summary (one call), append-only activity feed (read only) and notifications.
    bind(DashboardDataService, DashboardHttpService),
    bind(ActivityDataService, ActivityHttpService),
    bind(NotificationDataService, NotificationHttpService),
    // Settings: users and roles (status commands, admin-only), permission matrix, general settings.
    bind(UserDataService, UserHttpService),
    bind(RoleDataService, RoleHttpService),
    bind(PasswordResetRequestDataService, PasswordResetRequestHttpService),
    bind(RolePermissionDataService, RolePermissionHttpService),
    bind(GeneralSettingsDataService, GeneralSettingsHttpService),
    // Excel import and export: files are parsed and built on the server.
    bind(ExcelModuleCatalogDataService, ExcelCatalogHttpService),
    bind(ExcelImportDataService, ExcelImportHttpService),
    bind(ExcelExportDataService, ExcelExportHttpService),
    // Payroll: components, structures, assignments (paged), overtime policies, runs (with the workflow commands) and read-only payslips.
    bind(SalaryComponentDataService, SalaryComponentHttpService),
    bind(SalaryStructureDataService, SalaryStructureHttpService),
    bind(SalaryStructureSummaryDataService, SalaryStructureSummaryHttpService),
    bind(SalaryAssignmentDataService, SalaryAssignmentHttpService),
    bind(OvertimePolicyDataService, OvertimePolicyHttpService),
    bind(PayrollRunDataService, PayrollRunHttpService),
    bind(FineTypeDataService, FineTypeHttpService),
    bind(FinePolicyDataService, FinePolicyHttpService),
    bind(FineDataService, FineHttpService),
    bind(MyFineDataService, MyFineHttpService),
    bind(PayItemDataService, PayItemHttpService),
    bind(AttendanceBonusPolicyDataService, AttendanceBonusPolicyHttpService),
    bind(AbsenceDeductionPolicyDataService, AbsenceDeductionPolicyHttpService),
    bind(ProrationPolicyDataService, ProrationPolicyHttpService),
    {
      provide: AnnouncementDataService,
      useFactory: lazyDataService(
        () =>
          import('./announcements/announcement-http.services').then(
            (m) => m.AnnouncementHttpService,
          ),
        ANNOUNCEMENT_METHODS,
      ),
    },
    {
      provide: MyAnnouncementDataService,
      useFactory: lazyDataService(
        () =>
          import('./announcements/announcement-http.services').then(
            (m) => m.MyAnnouncementHttpService,
          ),
        MY_ANNOUNCEMENT_METHODS,
      ),
    },
    bind(PayslipDataService, PayslipHttpService),
    // Employee self-service: the caller's own released payslips.
    bind(MyPayslipDataService, MyPayslipHttpService),
    // Real sign-in: cookie session owned by the server, kept in memory only.
    bind(AuthDataService, AuthHttpService),
    { provide: SERVER_SESSION, useValue: true },
    provideAppInitializer(() => inject(AuthService).initialize()),
  ]);
}
