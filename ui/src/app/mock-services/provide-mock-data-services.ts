import {
  EnvironmentProviders,
  Injector,
  Provider,
  Type,
  inject,
  makeEnvironmentProviders,
} from '@angular/core';
import {
  ActivityDataService,
  NotificationDataService,
} from '../core/services/data/activity-data.service';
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
import { AuthDataService } from '../core/services/data/auth-data.service';
import { AuthMockService } from './auth/auth-mock.service';
import { DashboardDataService } from '../core/services/data/dashboard-data.service';
import { EmployeeBackgroundDataService } from '../core/services/data/employee-background-data.service';
import { BlacklistDataService } from '../core/services/data/blacklist-data.service';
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
import { lazyDataService } from '../core/services/data/lazy-data-service';
import {
  ANNOUNCEMENT_METHODS,
  AnnouncementDataService,
  MY_ANNOUNCEMENT_METHODS,
  MyAnnouncementDataService,
} from '../core/services/data/announcement-data.services';
import {
  FineDataService,
  FinePolicyDataService,
  FineTypeDataService,
  MyFineDataService,
} from '../core/services/data/fine-data.services';
import {
  LeaveApplicationDataService,
  LeaveBalanceDataService,
  LeaveCalendarDataService,
  LeavePolicyDataService,
  LeaveTypeDataService,
  SandwichLeaveRuleDataService,
} from '../core/services/data/leave-data.services';
import {
  BranchDataService,
  CompanyDataService,
  DepartmentDataService,
  JobGradeDataService,
  OrganizationLookupDataService,
  PositionDataService,
  SectionDataService,
} from '../core/services/data/organization-data.services';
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
import {
  ApplicationDataService,
  CandidateDataService,
  InterviewDataService,
  JobOpeningDataService,
} from '../core/services/data/recruitment-data.services';
import {
  ApplicationMockService,
  CandidateMockService,
  InterviewMockService,
  JobOpeningMockService,
} from './recruitment/recruitment-mock.services';
import {
  GeneralSettingsDataService,
  RoleDataService,
  RolePermissionDataService,
  PasswordResetRequestDataService,
  UserDataService,
} from '../core/services/data/settings-data.services';
import { PasswordResetRequestMockService } from './settings/password-reset-request-mock.service';
import {
  GeneralSettingsMockService,
  RoleMockService,
  RolePermissionMockService,
  UserMockService,
} from './settings/settings-mock.services';
import {
  ExcelExportDataService,
  ExcelImportDataService,
  ExcelModuleCatalogDataService,
} from '../core/services/data/excel-data.services';
import { ExcelCatalogMockService, ExcelExportMockService } from './excel/excel-export.mock.service';
import { ExcelImportMockService } from './excel/excel-import.mock.service';
import { EXCEL_MODULES, ExcelModuleLoader, LAZY_EXCEL_MODULES } from './excel/excel-module';
import { employeeExcelRegistration } from './excel/modules/employee-excel.module';
import { ORGANIZATION_EXCEL_REGISTRATIONS } from './excel/modules/organization-excel.modules';
import { OPERATIONS_EXCEL_REGISTRATIONS } from './excel/modules/operations-excel.modules';
import { ActivityMockService } from './activity/activity-mock.service';
import { NotificationMockService } from './activity/notification-mock.service';
import {
  AttendanceRecordMockService,
  HolidayMockService,
  ShiftMockService,
} from './attendance/attendance-mock.services';
import { ShiftLookupMockService } from './attendance/shift-lookup-mock.service';
import { ShiftAssignmentMockService } from './attendance/shift-assignment-mock.service';
import { RotationPatternMockService } from './attendance/rotation-pattern-mock.service';
import {
  AttendanceAdjustmentMockService,
  OvertimeMockService,
} from './attendance/attendance-workflow-mock.services';
import {
  AttendanceOverviewMockService,
  WorkScheduleMockService,
} from './attendance/attendance-views-mock.services';
import { DashboardMockService } from './dashboard/dashboard-mock.service';
import { DemoDataDataService } from '../core/services/data/demo-data-data.service';
import { DemoDataMockService } from './demo-data/demo-data-mock.service';
import { setPersistence } from './persistence';
import { setEmptyData } from './seed-mode';
import { BlacklistMockService } from './employees/blacklist-mock.service';
import { EmployeeBackgroundMockService } from './employees/employee-background-mock.service';
import { EmployeeLookupMockService } from './employees/employee-lookup-mock.service';
import { EmployeeMockService } from './employees/employee-mock.service';
import {
  EmployeeDocumentMockService,
  EmployeeSalaryMockService,
  EmploymentHistoryMockService,
} from './employees/employee-extras-mock.services';
import {
  EvaluationPeriodMockService,
  KpiCategoryMockService,
  KpiTemplateMockService,
  RatingBandMockService,
} from './kpi/kpi-setup-mock.services';
import { ScorecardMockService } from './kpi/scorecard-mock.service';
import {
  LeaveApplicationMockService,
  LeaveBalanceMockService,
  LeaveCalendarMockService,
  LeavePolicyMockService,
  LeaveTypeMockService,
} from './leave/leave-mock.services';
import {
  BranchMockService,
  CompanyMockService,
  DepartmentMockService,
  JobGradeMockService,
  PositionMockService,
  SectionMockService,
} from './organization/organization-mock.services';
import { OrganizationLookupMockService } from './organization/organization-lookup-mock.service';
import { OvertimePolicyMockService } from './payroll/overtime-policy-mock.service';
import {
  FineMockService,
  FinePolicyMockService,
  FineTypeMockService,
  MyFineMockService,
} from './payroll/fine-mock.services';
import { PayItemMockService } from './payroll/pay-item-mock.service';
import { AttendanceBonusPolicyMockService } from './payroll/attendance-bonus-mock.service';
import { AbsenceDeductionPolicyMockService } from './payroll/absence-deduction-mock.service';
import { ProrationPolicyMockService } from './payroll/proration-mock.service';
import {
  MyPayslipMockService,
  PayrollRunMockService,
  PayslipMockService,
} from './payroll/payroll-mock.services';
import {
  SalaryAssignmentMockService,
  SalaryComponentMockService,
  SalaryStructureMockService,
  SalaryStructureSummaryMockService,
} from './payroll/payroll-setup-mock.services';
import { PunchLocationMockService } from './attendance/punch-location-mock.service';
import { SandwichLeaveRuleMockService } from './leave/sandwich-leave-rule-mock.service';

export interface MockDataOptions {
  /** Start every list empty (except roles, permissions, settings and one admin user). */
  emptyData?: boolean;
  /** Keep created and edited records in the browser across reloads (see persistence.ts). */
  persist?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AbstractType<T> = abstract new (...args: any[]) => T;

/** Binds an abstract data contract to its mock singleton. */
function bind<T>(contract: AbstractType<T>, implementation: Type<T>): Provider {
  return { provide: contract, useExisting: implementation };
}

/**
 * Registers the in-memory mock implementations for every data contract.
 * Future phase: add `provideApiDataServices()` with HTTP implementations and
 * swap it in `app.config.ts` — components stay unchanged.
 */
export function provideMockDataServices(options: MockDataOptions = {}): EnvironmentProviders {
  setEmptyData(options.emptyData ?? false);
  setPersistence(options.persist ?? false);
  return makeEnvironmentProviders([
    bind(AuthDataService, AuthMockService),
    bind(DemoDataDataService, DemoDataMockService),
    bind(CompanyDataService, CompanyMockService),
    bind(BranchDataService, BranchMockService),
    bind(DepartmentDataService, DepartmentMockService),
    bind(SectionDataService, SectionMockService),
    bind(JobGradeDataService, JobGradeMockService),
    bind(PositionDataService, PositionMockService),
    bind(OrganizationLookupDataService, OrganizationLookupMockService),
    bind(EmployeeDataService, EmployeeMockService),
    bind(EmployeeLookupDataService, EmployeeLookupMockService),
    bind(BlacklistDataService, BlacklistMockService),
    bind(EmployeeDocumentDataService, EmployeeDocumentMockService),
    bind(EmploymentHistoryDataService, EmploymentHistoryMockService),
    bind(EmployeeSalaryDataService, EmployeeSalaryMockService),
    bind(EmployeeBackgroundDataService, EmployeeBackgroundMockService),
    bind(ShiftDataService, ShiftMockService),
    bind(ShiftLookupDataService, ShiftLookupMockService),
    bind(ShiftAssignmentDataService, ShiftAssignmentMockService),
    bind(RotationPatternDataService, RotationPatternMockService),
    bind(HolidayDataService, HolidayMockService),
    bind(AttendanceRecordDataService, AttendanceRecordMockService),
    bind(AttendanceAdjustmentDataService, AttendanceAdjustmentMockService),
    bind(OvertimeDataService, OvertimeMockService),
    bind(AttendanceOverviewDataService, AttendanceOverviewMockService),
    bind(PunchLocationDataService, PunchLocationMockService),
    bind(WorkScheduleDataService, WorkScheduleMockService),
    bind(LeaveTypeDataService, LeaveTypeMockService),
    bind(LeaveApplicationDataService, LeaveApplicationMockService),
    bind(LeavePolicyDataService, LeavePolicyMockService),
    bind(SandwichLeaveRuleDataService, SandwichLeaveRuleMockService),
    bind(LeaveBalanceDataService, LeaveBalanceMockService),
    bind(LeaveCalendarDataService, LeaveCalendarMockService),
    bind(KpiCategoryDataService, KpiCategoryMockService),
    bind(KpiTemplateDataService, KpiTemplateMockService),
    bind(RatingBandDataService, RatingBandMockService),
    bind(EvaluationPeriodDataService, EvaluationPeriodMockService),
    bind(ScorecardDataService, ScorecardMockService),
    // Dashboards and reports: loaded on first use, so they stay out of the initial bundle.
    {
      provide: KpiInsightDataService,
      useFactory: lazyDataService(
        () => import('./kpi/kpi-insight-mock.service').then((m) => m.KpiInsightMockService),
        KPI_INSIGHT_METHODS,
      ),
    },
    // Grievances (a browser simulation that enforces nothing): every contract loads on first use.
    {
      provide: GrievanceCategoryDataService,
      useFactory: lazyDataService(
        () =>
          import('./grievance/grievance-category-mock.service').then(
            (m) => m.GrievanceCategoryMockService,
          ),
        GRIEVANCE_CATEGORY_METHODS,
      ),
    },
    {
      provide: MyGrievanceDataService,
      useFactory: lazyDataService(
        () => import('./grievance/my-grievance-mock.service').then((m) => m.MyGrievanceMockService),
        GRIEVANCE_MY_METHODS,
      ),
    },
    {
      provide: GrievanceCaseDataService,
      useFactory: lazyDataService(
        () =>
          import('./grievance/grievance-case-mock.service').then((m) => m.GrievanceCaseMockService),
        GRIEVANCE_CASE_METHODS,
      ),
    },
    {
      provide: GrievanceInsightDataService,
      useFactory: lazyDataService(
        () =>
          import('./grievance/grievance-insight-mock.service').then(
            (m) => m.GrievanceInsightMockService,
          ),
        GRIEVANCE_INSIGHT_METHODS,
      ),
    },
    bind(OvertimePolicyDataService, OvertimePolicyMockService),
    // Announcements: loaded on first use (the dashboard card asks for the caller's).
    {
      provide: AnnouncementDataService,
      useFactory: lazyDataService(
        () =>
          import('./announcements/announcement-mock.services').then(
            (m) => m.AnnouncementMockService,
          ),
        ANNOUNCEMENT_METHODS,
      ),
    },
    {
      provide: MyAnnouncementDataService,
      useFactory: lazyDataService(
        () =>
          import('./announcements/announcement-mock.services').then(
            (m) => m.MyAnnouncementMockService,
          ),
        MY_ANNOUNCEMENT_METHODS,
      ),
    },
    bind(PayrollRunDataService, PayrollRunMockService),
    bind(FineTypeDataService, FineTypeMockService),
    bind(FinePolicyDataService, FinePolicyMockService),
    bind(FineDataService, FineMockService),
    bind(MyFineDataService, MyFineMockService),
    bind(PayItemDataService, PayItemMockService),
    bind(AttendanceBonusPolicyDataService, AttendanceBonusPolicyMockService),
    bind(AbsenceDeductionPolicyDataService, AbsenceDeductionPolicyMockService),
    bind(ProrationPolicyDataService, ProrationPolicyMockService),
    bind(PayslipDataService, PayslipMockService),
    bind(MyPayslipDataService, MyPayslipMockService),
    bind(SalaryComponentDataService, SalaryComponentMockService),
    bind(SalaryStructureDataService, SalaryStructureMockService),
    bind(SalaryStructureSummaryDataService, SalaryStructureSummaryMockService),
    bind(SalaryAssignmentDataService, SalaryAssignmentMockService),
    bind(JobOpeningDataService, JobOpeningMockService),
    bind(CandidateDataService, CandidateMockService),
    bind(ApplicationDataService, ApplicationMockService),
    bind(InterviewDataService, InterviewMockService),
    bind(UserDataService, UserMockService),
    bind(RoleDataService, RoleMockService),
    bind(PasswordResetRequestDataService, PasswordResetRequestMockService),
    bind(RolePermissionDataService, RolePermissionMockService),
    bind(GeneralSettingsDataService, GeneralSettingsMockService),
    // Excel import/export modules (each module registers itself here).
    { provide: EXCEL_MODULES, multi: true, useFactory: employeeExcelRegistration },
    ...[...ORGANIZATION_EXCEL_REGISTRATIONS, ...OPERATIONS_EXCEL_REGISTRATIONS].map(
      (useFactory) => ({
        provide: EXCEL_MODULES,
        multi: true,
        useFactory,
      }),
    ),
    // The KPI exports (export only) load with their data on first use.
    {
      provide: LAZY_EXCEL_MODULES,
      multi: true,
      useFactory: (): ExcelModuleLoader => {
        const injector = inject(Injector);
        return () =>
          import('./excel/modules/kpi-excel.modules').then((m) =>
            m.kpiExcelRegistrations(injector),
          );
      },
    },
    // The grievance case export (export only) loads with its data on first use, like KPI's.
    {
      provide: LAZY_EXCEL_MODULES,
      multi: true,
      useFactory: (): ExcelModuleLoader => {
        const injector = inject(Injector);
        return () =>
          import('./excel/modules/grievance-excel.modules').then((m) =>
            m.grievanceExcelRegistrations(injector),
          );
      },
    },
    bind(ExcelModuleCatalogDataService, ExcelCatalogMockService),
    bind(ExcelImportDataService, ExcelImportMockService),
    bind(ExcelExportDataService, ExcelExportMockService),
    bind(DashboardDataService, DashboardMockService),
    bind(ActivityDataService, ActivityMockService),
    bind(NotificationDataService, NotificationMockService),
  ]);
}
