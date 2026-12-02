/**
 * The database objects each real-system test touches, shown in the HTML report as annotations under
 * the test's business flow ("DB writes", "DB reads", "DB views", "DB history (temporal)", "Stays in
 * DB"). Names are the schema-qualified objects of the SSDT project in `HR DBPJ/`. The lists come from
 * the API handlers each step calls; docs/REAL-SYSTEM-TEST-FLOWS.md explains them in Burmese.
 *
 * Add an entry here for every new flow test (its scenario id) and every new screen route:
 * `flow()` and the read-only screen tests fail when one is missing.
 */

/** What one test writes, reads and leaves behind. */
export interface DbUse {
  /** Tables the test inserts into, updates or deletes from (refused attempts excluded). */
  readonly writes: readonly string[];
  /** Tables the API reads for the screens and rules of the test. */
  readonly reads: readonly string[];
  /** Views the API reads. */
  readonly views?: readonly string[];
  /** What is still in the database when the test has finished. */
  readonly stays?: string;
}

/** System-versioned tables: SQL Server keeps every old row version in the history table. */
const TEMPORAL: Readonly<Record<string, string>> = {
  'att.EmployeeShiftAssignment': 'att.EmployeeShiftAssignmentHistory',
  'hr.Employee': 'hr.EmployeeHistory',
  'hr.EmployeeBankAccount': 'hr.EmployeeBankAccountHistory',
  'hr.EmployeeBlacklist': 'hr.EmployeeBlacklistHistory',
  'kpi.EvaluationPeriod': 'kpi.EvaluationPeriodHistory',
  'kpi.Scorecard': 'kpi.ScorecardHistory',
  'kpi.ScorecardItem': 'kpi.ScorecardItemHistory',
  'kpi.Template': 'kpi.TemplateHistory',
  'lve.LeaveApplication': 'lve.LeaveApplicationHistory',
  'pay.OvertimePolicy': 'pay.OvertimePolicyHistory',
  'pay.OvertimePolicyRate': 'pay.OvertimePolicyRateHistory',
  'pay.OvertimePolicyComponent': 'pay.OvertimePolicyComponentHistory',
  'pay.PayrollRun': 'pay.PayrollRunHistory',
  'pay.SalaryAssignment': 'pay.SalaryAssignmentHistory',
};

/** The organization delete, deactivate and move checks count employees through this view. */
const ORG_LINK = 'hr.EmployeeOrgLink';
const ACTIVITY = 'app.ActivityLog';
const READ_ONLY = 'nothing (read-only)';

/** The annotations of one test, in the order the report shows them. */
export function dbAnnotations(db: DbUse): { type: string; description: string }[] {
  const list = (names: readonly string[]) => (names.length ? names.join(', ') : 'none');
  const history = db.writes.map((t) => TEMPORAL[t.split(' ')[0]]).filter(Boolean);
  return [
    { type: 'DB writes', description: db.writes.length ? list(db.writes) : READ_ONLY },
    { type: 'DB reads', description: list(db.reads) },
    ...(db.views?.length ? [{ type: 'DB views', description: list(db.views) }] : []),
    ...(history.length ? [{ type: 'DB history (temporal)', description: list(history) }] : []),
    ...(db.stays ? [{ type: 'Stays in DB', description: db.stays }] : []),
  ];
}

/** Looks up an entry and fails loudly when a new test has none yet. */
export function dbUse<K extends string>(table: Readonly<Record<K, DbUse>>, key: string): DbUse {
  const entry = (table as Record<string, DbUse | undefined>)[key];
  if (!entry) throw new Error(`No database objects listed for "${key}" in e2e-api/db-tables.ts.`);
  return entry;
}

const NEW_HIRE = ['hr.Employee', 'hr.EmploymentHistory'];

/** Flow tests (*.flow.spec.ts), by scenario id. */
export const FLOW_DB = {
  // Organization
  'ORG-RS-01': {
    writes: ['org.Company', ACTIVITY],
    reads: ['org.Branch', 'org.Department'],
    views: [ORG_LINK],
    stays: 'app.ActivityLog only; the company is deleted',
  },
  'ORG-RS-02': {
    writes: [
      'org.Company',
      'org.Branch',
      'org.Department',
      'org.Section',
      'org.JobGrade',
      'org.Position',
      ACTIVITY,
    ],
    reads: [],
    views: [ORG_LINK],
    stays: 'app.ActivityLog only; the structure is taken down',
  },
  'ORG-RS-03': {
    writes: [],
    reads: ['org.Company', 'org.Branch'],
    stays: 'nothing (the form is cancelled)',
  },
  'ORG-RS-04': {
    writes: ['org.JobGrade', ACTIVITY],
    reads: ['org.Position'],
    views: [ORG_LINK],
    stays: 'app.ActivityLog only; the grade is deleted',
  },
  'ORG-RS-05': { writes: [], reads: ['org.Position', 'hr.Employee', 'org.Department'] },

  // Employees
  'EMP-RS-01': {
    writes: [...NEW_HIRE, 'hr.EmployeeBankAccount', ACTIVITY],
    reads: ['org.Position', 'org.JobGrade', 'org.Department', 'org.Company', 'org.Branch'],
    stays: 'app.ActivityLog and history rows; the hire is deleted by the suite',
  },
  'EMP-RS-02': {
    writes: ['hr.Employee', ACTIVITY],
    reads: ['hr.EmployeeBankAccount'],
    stays: 'the old row version in hr.EmployeeHistory',
  },
  'EMP-RS-03': {
    writes: [...NEW_HIRE, ACTIVITY],
    reads: ['org.Position', 'org.JobGrade'],
    stays: 'history rows (promotion, transfer)',
  },
  'EMP-RS-04': {
    writes: [...NEW_HIRE, ACTIVITY],
    reads: ['sec.AppUser', 'sec.Role'],
    stays: 'history rows (exit, reinstatement)',
  },
  'EMP-RS-05': {
    writes: ['hr.EmployeeDocument (metadata only)', ACTIVITY],
    reads: ['hr.Employee'],
    stays: 'app.ActivityLog only; the document is deleted',
  },
  'EMP-RS-06': {
    writes: [...NEW_HIRE, 'hr.EmployeeBankAccount', ACTIVITY],
    reads: ['org.Branch', 'org.Department', 'org.Section'],
    stays: 'app.ActivityLog and history rows; both hires are deleted',
  },
  'EMP-RS-07': {
    writes: [],
    reads: ['hr.Employee'],
    stays: 'nothing (duplicates refused, the form discarded)',
  },
  'EMP-RS-08': {
    writes: ['org.Department', 'org.Position', ACTIVITY],
    reads: ['org.Company', 'org.Branch', 'hr.Employee'],
    views: [ORG_LINK],
    stays: 'app.ActivityLog only; the department and position are deleted',
  },
  'EMP-RS-09': { writes: [], reads: ['hr.Employee'] },

  // Attendance
  'ATT-RS-01': {
    writes: ['att.Shift', 'att.ShiftWorkDay', ACTIVITY],
    reads: ['hr.Employee', 'att.EmployeeShiftAssignment'],
    stays: 'app.ActivityLog only; the test shifts are deleted',
  },
  'ATT-RS-02': {
    writes: [
      'att.Shift',
      'att.ShiftWorkDay',
      ...NEW_HIRE,
      'att.EmployeeShiftAssignment',
      'att.Holiday',
      ACTIVITY,
    ],
    reads: ['att.AttendanceRecord', 'org.Position'],
    stays: 'app.ActivityLog and history rows; shift, hire and holiday are deleted',
  },
  'ATT-RS-08': {
    writes: [],
    reads: ['hr.Employee', 'att.Shift', 'att.EmployeeShiftAssignment'],
  },
  'ATT-RS-03': {
    writes: ['att.AttendanceRecord (insert)', ACTIVITY],
    reads: [
      'hr.Employee',
      'att.Shift',
      'att.Holiday',
      'lve.LeaveApplication',
      'pay.OvertimePolicy',
    ],
    stays: "Su Myat Noe's check-in for today (a punch cannot be undone)",
  },
  'ATT-RS-04': {
    writes: ['att.AttendanceAdjustment', 'att.AttendanceRecord (update)', ACTIVITY],
    reads: ['hr.Employee', 'att.Shift'],
    stays:
      'two decided adjustments; the record keeps Source = Manual and Remarks "Adjusted (ADJ-nnnn)"',
  },
  'ATT-RS-05': {
    writes: ['att.AttendanceAdjustment', ACTIVITY],
    reads: ['att.AttendanceRecord', 'hr.Employee'],
    stays: 'the rejected adjustment (the withdrawn one is deleted)',
  },
  'ATT-RS-06': {
    writes: ['att.OvertimeRecord', ACTIVITY],
    reads: [
      'att.AttendanceRecord',
      'hr.Employee',
      'pay.OvertimePolicy',
      'att.EmployeeShiftAssignment',
      'att.Shift',
      'att.Holiday',
    ],
    stays: 'the approved and the rejected overtime entries',
  },
  'ATT-RS-07': {
    writes: [],
    reads: ['att.AttendanceRecord', 'att.Shift', 'lve.LeaveApplication', 'hr.Employee'],
  },

  // Leave
  'LV-RS-01': {
    writes: ['lve.LeaveApplication', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'att.Holiday', 'hr.Employee'],
    stays: 'the Cancelled application (the balance is back where it started)',
  },
  'LV-RS-02': {
    writes: ['lve.LeaveApplication', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'att.Holiday', 'hr.Employee'],
    stays: 'the Rejected application',
  },
  'LV-RS-03': {
    writes: ['lve.LeaveApplication (insert, then delete)', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy'],
    stays: 'app.ActivityLog and the history rows of the deleted draft',
  },
  'LV-RS-04': {
    writes: [],
    reads: ['lve.LeaveType'],
    stays: 'nothing (refused by the form)',
  },

  // Recruitment
  'REC-RS-01': {
    writes: ['rec.JobOpening', 'rec.Candidate', 'rec.Application', 'rec.Interview', ACTIVITY],
    reads: ['org.Department', 'hr.Employee', 'hr.EmployeeBlacklist'],
    stays: 'the Closed vacancy with its candidate, application and interview',
  },
  'REC-RS-02': {
    writes: ['rec.JobOpening', 'rec.Candidate', 'rec.Application', 'rec.Interview', ACTIVITY],
    reads: ['org.Department', 'hr.Employee', 'hr.EmployeeBlacklist'],
    stays: 'the Closed vacancy, the rejected application and the cancelled interview',
  },
  'REC-RS-03': {
    writes: ['rec.JobOpening', 'rec.Candidate', 'rec.Application (insert, then delete)', ACTIVITY],
    reads: ['org.Department'],
    stays: 'app.ActivityLog only; everything is deleted',
  },

  // Do-not-rehire
  'BLK-RS-01': {
    writes: [...NEW_HIRE, 'hr.EmployeeBlacklist', ACTIVITY],
    reads: ['sec.AppUser', 'org.Position'],
    stays: 'the terminated employee "Kyaw Kyaw RS-..." and the entry (lifted by BLK-RS-05)',
  },
  'BLK-RS-02': { writes: [], reads: ['hr.EmployeeBlacklist', 'hr.Employee'] },
  'BLK-RS-03': {
    writes: [],
    reads: ['hr.EmployeeBlacklist', 'hr.Employee'],
    stays: 'the employee (the delete is refused)',
  },
  'BLK-RS-04': { writes: [], reads: ['hr.Employee', 'hr.EmployeeBlacklist'] },
  'BLK-RS-05': {
    writes: ['rec.Candidate (insert, then delete)', 'hr.EmployeeBlacklist (lift)', ACTIVITY],
    reads: ['hr.EmployeeBlacklist'],
    stays: 'the lifted entry, as history',
  },
  'BLK-RS-06': {
    writes: ['hr.EmployeeBlacklist', ACTIVITY],
    reads: ['hr.Employee'],
    stays: 'two lifted entries; nothing in force',
  },

  // Grievances (cases write grv.AuditLog, not app.ActivityLog)
  'GRV-RS-01': {
    writes: ['grv.Case (insert, then delete)', 'grv.CaseSubmitter'],
    reads: ['grv.Category', 'hr.Employee'],
    stays: 'nothing (drafts can be deleted)',
  },
  'GRV-RS-02': {
    writes: [
      'grv.Case',
      'grv.CaseSubmitter',
      'grv.StatusHistory',
      'grv.AuditLog',
      'app.Notification',
    ],
    reads: ['grv.Category', 'hr.Employee'],
    stays: 'the Submitted case with its history, audit and notifications',
  },
  'GRV-RS-03': {
    writes: [
      'grv.Case',
      'grv.CaseSubmitter',
      'grv.StatusHistory',
      'grv.Assignment',
      'grv.InvestigationNote',
      'grv.Communication',
      'grv.AuditLog',
      'app.Notification',
    ],
    reads: ['grv.Category', 'hr.Employee'],
    stays: 'the case (cases cannot be deleted)',
  },
  'GRV-RS-04': {
    writes: [
      'grv.Case',
      'grv.CaseSubmitter',
      'grv.StatusHistory',
      'grv.ResolutionProposal',
      'grv.AuditLog',
      'app.Notification',
    ],
    reads: ['grv.Category', 'hr.Employee'],
    stays: 'the case with its proposal',
  },
  'GRV-RS-05': {
    writes: [
      'grv.Case',
      'grv.CaseSubmitter',
      'grv.StatusHistory',
      'grv.ResolutionProposal',
      'grv.AuditLog',
      'app.Notification',
    ],
    reads: ['grv.Category', 'hr.Employee'],
    stays: 'the Archived case with every decision and reason',
  },
  'GRV-RS-06': {
    writes: ['grv.Category', ACTIVITY],
    reads: ['grv.Case'],
    stays: 'app.ActivityLog only; the unused category is deleted',
  },

  // Performance / KPI
  'KPI-RS-01': {
    writes: ['kpi.Category', 'kpi.Template', ACTIVITY],
    // The template form offers a department ("for") besides the category.
    reads: ['org.Department'],
    stays:
      'app.ActivityLog and template history; the category and both templates are deleted ' +
      '(only when the test reaches its last step)',
  },
  'KPI-RS-02': {
    writes: ['kpi.EvaluationPeriod', ACTIVITY],
    // The periods screen shows each period's scorecard progress.
    reads: ['org.Company', 'kpi.Scorecard'],
    stays: 'the Active far-future period (used by KPI-RS-03)',
  },
  'KPI-RS-03': {
    writes: [
      'kpi.Scorecard',
      'kpi.ScorecardItem',
      'kpi.ReviewAction',
      'kpi.EvaluationPeriod',
      ACTIVITY,
    ],
    reads: ['kpi.Template', 'kpi.Category', 'kpi.RatingBand', 'hr.Employee'],
    stays:
      'the Closed far-future period with the EMP006 scorecard (plan finalized, status Draft), its ' +
      'three items and the review action; Closed is final, so none of it can be deleted',
  },
  'KPI-RS-04': {
    writes: [],
    reads: ['kpi.Scorecard', 'kpi.ScorecardItem', 'kpi.ReviewAction', 'hr.Employee'],
    stays: 'nothing (the return is cancelled before it is sent)',
  },
  'KPI-RS-05': {
    writes: [],
    reads: ['kpi.RatingBand', 'kpi.Scorecard', 'kpi.ScorecardItem', 'kpi.EvaluationPeriod'],
    stays: 'nothing (the duplicate band is refused)',
  },

  // Payroll
  'PAY-RS-01': {
    writes: ['pay.SalaryComponent', ACTIVITY],
    reads: ['pay.SalaryStructureComponent'],
    stays: 'app.ActivityLog only; the component is deleted by PAY-RS-03',
  },
  'PAY-RS-02': {
    writes: ['pay.SalaryStructure', 'pay.SalaryStructureComponent', ACTIVITY],
    reads: ['pay.SalaryComponent'],
    stays: 'app.ActivityLog only; the structure is deleted by PAY-RS-03',
  },
  'PAY-RS-03': {
    writes: [
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'org.JobGrade', 'org.Position'],
    stays: 'pay.SalaryAssignmentHistory rows; the setup is deleted',
  },
  'PAY-RS-04': {
    writes: [],
    reads: ['pay.PayrollRun'],
    stays: 'nothing (refused)',
  },
  'PAY-RS-05': {
    writes: [
      'pay.PayrollRun',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryComponent',
      'lve.LeaveApplication',
      'lve.LeaveType',
      'att.OvertimeRecord',
      'att.EmployeeShiftAssignment',
      'att.Shift',
      'att.Holiday',
      'pay.OvertimePolicy',
      'pay.OvertimePolicyRate',
      'pay.OvertimePolicyComponent',
    ],
    stays: 'pay.PayrollRunHistory rows of the two deleted 2025 periods',
  },
  'PAY-RS-06': {
    writes: ['pay.PayslipView (first opening only)'],
    reads: [
      'pay.PayrollRun',
      'pay.Payslip',
      'pay.PayslipLine',
      'pay.PayslipOvertime',
      'hr.EmployeeBankAccount',
    ],
    stays: 'one pay.PayslipView row, written the first time the payslip is opened',
  },

  'OTP-RS-01': {
    writes: [
      'pay.OvertimePolicy (insert, delete)',
      'pay.OvertimePolicyRate (insert, delete)',
      'att.OvertimeRecord (insert, approve)',
      'pay.PayrollRun (insert, process, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.Holiday',
    ],
    stays: 'one approved att.OvertimeRecord of EMP007 in March 2025; history and activity rows',
  },

  // Leave setup
  'LVS-RS-01': {
    writes: ['lve.LeaveType (insert, update, delete)', ACTIVITY],
    reads: ['lve.LeaveApplication', 'lve.LeavePolicy'],
    stays: 'app.ActivityLog only; the test type is deleted',
  },
  'LVS-RS-02': {
    writes: [
      'lve.LeaveType (insert, then delete)',
      'lve.LeavePolicy (insert, then delete)',
      ACTIVITY,
    ],
    reads: ['org.JobGrade', 'lve.LeaveApplication'],
    stays: 'app.ActivityLog only; the type and its two policies are deleted',
  },

  // Excel import and export
  'XLS-RS-01': {
    writes: [
      'app.ImportBatch (written by Validate, updated by Import)',
      'app.ImportIssue',
      'org.JobGrade (insert, then delete)',
      ACTIVITY,
    ],
    reads: ['org.JobGrade', 'org.Position'],
    views: [ORG_LINK],
    stays:
      'the import batch with its 2 problems (the history keeps every batch) and app.ActivityLog; the grade is deleted',
  },
  'XLS-RS-02': {
    writes: [],
    reads: [],
    stays:
      'nothing (files are refused before a batch exists; Check file stores the upload on the API disk only)',
  },

  // Dashboard, activity and notifications
  'DSH-RS-01': {
    writes: [],
    reads: [
      'hr.Employee',
      'att.AttendanceRecord',
      'att.Shift',
      'lve.LeaveApplication',
      'rec.JobOpening',
      'pay.PayrollRun',
    ],
  },
  'DSH-RS-02': {
    writes: ['lve.LeaveType (insert, then delete)', ACTIVITY],
    reads: ['app.ActivityLog', 'app.Notification'],
    stays: 'the two app.ActivityLog entries (created, deleted): the feed is append-only',
  },

  // Cross-module
  'X-RS-01': {
    writes: ['att.Holiday (insert, then delete)', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'lve.LeaveApplication', 'hr.Employee'],
    stays: 'app.ActivityLog only; the holiday is deleted and no leave is saved',
  },
  'X-RS-02': {
    writes: [
      'sec.Role (insert, then delete)',
      'sec.RolePermission (cascade-deleted)',
      'sec.AppUser (insert, sign-in time, delete)',
      'auth.User (insert, then delete)',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'rec.JobOpening', 'sec.RolePermission'],
    stays: 'app.ActivityLog only; the account, its sign-in and the role are deleted',
  },

  // Settings
  'SET-RS-01': {
    writes: ['cfg.GeneralSettings (changed, then put back)', ACTIVITY],
    reads: [],
    stays: 'app.ActivityLog only; the settings keep their old values (a new row version)',
  },
  'SET-RS-02': {
    writes: ['sec.Role (insert, then delete)', 'sec.RolePermission (cascade-deleted)', ACTIVITY],
    reads: ['sec.PermissionModule', 'sec.PermissionModuleAction', 'sec.AppUser'],
    stays: 'app.ActivityLog only; the role and its grants are deleted',
  },
  'SET-RS-03': {
    writes: [
      'sec.Role (insert, then delete)',
      'sec.AppUser (insert, then delete)',
      'auth.User (insert, then delete)',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'sec.Role'],
    stays: 'app.ActivityLog only; the account, its sign-in and the role are deleted',
  },
} as const satisfies Record<string, DbUse>;

export type ScenarioId = keyof typeof FLOW_DB;

const read = (...reads: string[]): DbUse => ({ writes: [], reads });

const ORG = ['org.Company', 'org.Branch', 'org.Department', 'org.Section', 'org.Position'];

/** Read-only screen tests (real-system.spec.ts), by route or test title. */
export const SCREEN_DB: Readonly<Record<string, DbUse>> = {
  '/dashboard': read('hr.Employee', 'att.AttendanceRecord', 'lve.LeaveApplication', ACTIVITY),

  '/organization/companies': read('org.Company'),
  '/organization/branches': read('org.Branch', 'org.Company'),
  '/organization/departments': read('org.Department', 'org.Branch', 'org.Company'),
  '/organization/sections': read('org.Section', 'org.Department'),
  '/organization/job-grades': read('org.JobGrade'),
  '/organization/positions': read('org.Position', 'org.Section', 'org.JobGrade'),
  '/organization/reporting-structure': read('org.Position', 'hr.Employee', 'org.Department'),

  '/employees/list': read('hr.Employee', ...ORG),
  '/employees/new': read(...ORG, 'org.JobGrade'),
  '/employees/documents': read('hr.EmployeeDocument', 'hr.Employee'),
  '/employees/do-not-rehire': read('hr.EmployeeBlacklist', 'hr.Employee'),

  '/attendance/overview': read('att.AttendanceRecord', 'att.Shift', 'lve.LeaveApplication'),
  '/attendance/check-in': read('att.AttendanceRecord', 'att.Shift', 'att.Holiday', 'hr.Employee'),
  '/attendance/records': read('att.AttendanceRecord', 'hr.Employee', 'att.Shift'),
  '/attendance/exceptions': read('att.AttendanceRecord', 'hr.Employee'),
  '/attendance/adjustments': read('att.AttendanceAdjustment', 'hr.Employee'),
  '/attendance/overtime': read('att.OvertimeRecord', 'hr.Employee'),
  '/attendance/shifts': read('att.Shift', 'att.ShiftWorkDay'),
  '/attendance/shift-assignment': read('hr.Employee', 'att.Shift', 'att.EmployeeShiftAssignment'),
  '/attendance/schedules': read(
    'att.Shift',
    'att.ShiftWorkDay',
    'att.EmployeeShiftAssignment',
    'att.Holiday',
    'hr.Employee',
  ),
  '/attendance/holidays': read('att.Holiday'),

  '/leave/applications': read('lve.LeaveApplication', 'lve.LeaveType', 'hr.Employee'),
  '/leave/approvals': read('lve.LeaveApplication', 'lve.LeaveType', 'hr.Employee'),
  '/leave/balances': read(
    'lve.LeavePolicy',
    'lve.LeaveType',
    'lve.LeaveApplication',
    'hr.Employee',
  ),
  '/leave/calendar': read('lve.LeaveApplication', 'lve.LeaveType', 'att.Holiday', 'hr.Employee'),
  '/leave/policies': read('lve.LeavePolicy', 'lve.LeaveType'),
  '/leave/types': read('lve.LeaveType'),

  '/payroll/salary-components': read('pay.SalaryComponent'),
  '/payroll/salary-structures': read(
    'pay.SalaryStructure',
    'pay.SalaryStructureComponent',
    'pay.SalaryComponent',
  ),
  '/payroll/employee-salaries': read('pay.SalaryAssignment', 'pay.SalaryStructure', 'hr.Employee'),
  '/payroll/overtime-policies': read(
    'pay.OvertimePolicy',
    'pay.OvertimePolicyRate',
    'pay.OvertimePolicyComponent',
    'pay.PayslipOvertime',
    'org.Company',
    'org.JobGrade',
    'pay.SalaryComponent',
  ),
  '/payroll/processing': read('pay.PayrollRun'),
  '/payroll/payslips': read('pay.Payslip', 'pay.PayrollRun', 'hr.Employee'),
  '/payroll/history': read('pay.PayrollRun', 'pay.Payslip'),
  '/my/payslips': read('pay.Payslip', 'pay.PayrollRun'),

  '/recruitment/job-openings': read('rec.JobOpening', 'org.Department'),
  '/recruitment/candidates': read('rec.Candidate', 'rec.Application'),
  '/recruitment/pipeline': read('rec.Application', 'rec.Candidate', 'rec.JobOpening'),
  '/recruitment/interviews': read('rec.Interview', 'rec.Application', 'hr.Employee'),

  '/grievances/my': read('grv.Case', 'grv.CaseSubmitter', 'grv.Category'),
  '/grievances/overview': read('grv.Case', 'grv.Category'),
  '/grievances/dashboard': read('grv.Case', 'grv.Category'),
  '/grievances/cases': read('grv.Case', 'grv.Category', 'grv.Assignment'),
  '/grievances/investigations': read('grv.Case', 'grv.Assignment'),
  '/grievances/reviews': read('grv.Case', 'grv.ResolutionProposal'),
  '/grievances/review-summary': read('grv.Case', 'grv.ResolutionProposal'),
  '/grievances/reports': read('grv.Case', 'grv.Category'),
  '/grievances/categories': read('grv.Category', 'grv.Case'),

  '/performance/categories': read('kpi.Category', 'kpi.Template'),
  '/performance/templates': read('kpi.Template', 'kpi.Category'),
  '/performance/periods': read('kpi.EvaluationPeriod', 'org.Company'),
  '/performance/assignments': read('kpi.Scorecard', 'kpi.EvaluationPeriod', 'hr.Employee'),
  '/performance/my-kpis': read('kpi.Scorecard', 'kpi.ScorecardItem', 'kpi.EvaluationPeriod'),
  '/performance/reviews': read('kpi.Scorecard', 'kpi.ReviewAction', 'hr.Employee'),
  '/performance/rating-bands': read('kpi.RatingBand'),
  '/performance/dashboard': read('kpi.Scorecard', 'kpi.ScorecardItem', 'kpi.RatingBand'),
  '/performance/reports': read(
    'kpi.Scorecard',
    'kpi.ScorecardItem',
    'kpi.RatingBand',
    'hr.Employee',
  ),

  '/data-exchange/import': read(),
  '/data-exchange/history': read('app.ImportBatch', 'app.ImportIssue'),

  '/settings/general': read('cfg.GeneralSettings'),
  '/settings/users': read('sec.AppUser', 'sec.Role', 'hr.Employee'),
  '/settings/roles': read('sec.Role', 'sec.RolePermission'),
  '/settings/permissions': read(
    'sec.PermissionModule',
    'sec.PermissionModuleAction',
    'sec.RolePermission',
  ),

  'list → profile → every tab': read(
    'hr.Employee',
    'hr.EmploymentHistory',
    'hr.EmployeeDocument',
    'hr.EmployeeBankAccount (masked)',
    ...ORG,
    'pay.SalaryAssignment',
    'lve.LeaveApplication',
    'lve.LeavePolicy',
    'att.AttendanceRecord',
  ),
  'add form: Create with empty fields shows validation and saves nothing': read(
    ...ORG,
    'org.JobGrade',
  ),
};
