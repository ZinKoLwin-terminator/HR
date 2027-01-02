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
  'att.RotationPattern': 'att.RotationPatternHistory',
  'att.RotationPatternStep': 'att.RotationPatternStepHistory',
  'hr.Employee': 'hr.EmployeeHistory',
  'hr.EmployeeBankAccount': 'hr.EmployeeBankAccountHistory',
  'hr.EmployeeBlacklist': 'hr.EmployeeBlacklistHistory',
  'kpi.EvaluationPeriod': 'kpi.EvaluationPeriodHistory',
  'kpi.Scorecard': 'kpi.ScorecardHistory',
  'kpi.ScorecardItem': 'kpi.ScorecardItemHistory',
  'kpi.Template': 'kpi.TemplateHistory',
  'lve.LeaveApplication': 'lve.LeaveApplicationHistory',
  'lve.LeaveUnpaidDay': 'lve.LeaveUnpaidDayHistory',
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
  'ORG-RS-06': {
    writes: [],
    reads: ['org.Company'],
    stays: 'nothing (read-only; the edit is discarded)',
  },
  'ORG-RS-07': {
    writes: [],
    reads: ['org.Department', 'org.Company', 'org.Branch', 'hr.Employee'],
    stays: 'nothing (read-only)',
  },
  'ORG-RS-08': {
    writes: [],
    reads: [
      'org.Department',
      'org.Section',
      'org.Position',
      'kpi.Template',
      'kpi.Scorecard',
      'rec.JobOpening',
      'org.Company',
      'org.Branch',
      'att.Holiday',
      'pay.OvertimePolicy',
      'kpi.EvaluationPeriod',
    ],
    views: [ORG_LINK],
    stays: 'nothing (both deletes are refused)',
  },
  'ORG-RS-09': {
    writes: ['org.Company', ACTIVITY],
    reads: [
      'org.Branch',
      'org.Department',
      'att.Holiday',
      'pay.OvertimePolicy',
      'kpi.EvaluationPeriod',
      'kpi.Scorecard',
    ],
    views: [ORG_LINK],
    stays: 'app.ActivityLog only; both companies are deleted',
  },
  'ORG-RS-10': {
    writes: [],
    reads: ['org.Department', 'org.Section', 'org.JobGrade', 'org.Position'],
    stays: 'nothing (the form is cancelled)',
  },
  'ORG-RS-11': {
    writes: [],
    reads: [
      'org.Company',
      'org.Branch',
      'org.Department',
      'org.Section',
      'org.JobGrade',
      'org.Position',
    ],
    stays: 'nothing (both creates are refused; the forms are discarded)',
  },
  'ORG-RS-12': {
    writes: [],
    reads: [
      'hr.Employee',
      'org.Company',
      'org.Branch',
      'org.Department',
      'org.Section',
      'org.JobGrade',
      'org.Position',
    ],
    stays: 'nothing (read-only; the PNG files are downloads of the test browser)',
  },
  'ORG-RS-13': {
    writes: [],
    reads: [
      'hr.Employee',
      'org.Company',
      'org.Branch',
      'org.Department',
      'org.Section',
      'org.JobGrade',
      'org.Position',
    ],
    stays: 'nothing (read-only)',
  },
  // One fictional employee of the closed department, moved and then deleted
  'ORG-RS-14': {
    writes: [
      'org.Department (insert, deactivate, delete)',
      'org.Position (insert, delete)',
      ...NEW_HIRE.map((t) => `${t} (insert, transfer, then delete)`),
      ACTIVITY,
    ],
    reads: ['org.Company', 'org.Branch', 'org.JobGrade'],
    views: [ORG_LINK],
    stays: 'app.ActivityLog and history rows; the department, position and employee are deleted',
  },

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
  'EMP-RS-10': {
    writes: [],
    reads: ['hr.Employee', 'org.Company', 'org.Branch', 'org.Department', 'org.Position'],
    stays: READ_ONLY,
  },
  'EMP-RS-11': {
    writes: [],
    reads: [
      'hr.Employee',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'org.JobGrade',
      'att.Holiday',
    ],
    stays: READ_ONLY,
  },
  'EMP-RS-12': {
    writes: ['hr.EmployeeDocument (insert, update, delete; metadata only)', ACTIVITY],
    reads: ['hr.Employee'],
    stays: 'app.ActivityLog only; the document is deleted and the refused requests save nothing',
  },
  'EMP-RS-13': {
    writes: [...NEW_HIRE, 'hr.EmployeeBankAccount', ACTIVITY],
    reads: ['org.Company', 'org.Branch', 'org.Department', 'org.Position', 'org.JobGrade'],
    stays: 'the hire, for EMP-RS-14 (which deletes it); the refused save changes nothing',
  },
  'EMP-RS-14': {
    writes: [
      'sec.AppUser (insert, deactivated by the exit, delete)',
      'auth.User (insert, security stamp, delete)',
      'hr.Employee (exit, then delete)',
      'hr.EmploymentHistory',
      'hr.EmployeeBankAccount (deleted with the employee)',
      ACTIVITY,
    ],
    reads: ['sec.Role', 'hr.Employee'],
    stays: 'app.ActivityLog and history rows; the account and the former employee are deleted',
  },
  'EMP-RS-15': {
    writes: [
      ...NEW_HIRE,
      'hr.Employee (PaymentMethod Cash, then Bank)',
      'hr.EmployeeBankAccount (insert on edit, deleted with the employee)',
      ACTIVITY,
    ],
    reads: ['org.Company', 'org.Branch', 'org.Department', 'org.Position', 'org.JobGrade'],
    stays: 'app.ActivityLog and history rows; the cashier is deleted',
  },
  'EMP-RS-16': {
    writes: ['hr.Employee (one save of EMP002 with nothing changed: a new row version)', ACTIVITY],
    reads: [
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'hr.EmployeeFamilyMember',
      'hr.EmployeeWorkExperience',
      'hr.EmployeeQualification',
      'sec.AppUser',
    ],
    stays:
      'one old row version of EMP002 in hr.EmployeeHistory and app.ActivityLog; the refused ' +
      'changes save nothing and EMP002 is checked unchanged',
  },
  'EMP-RS-17': {
    writes: [
      ...NEW_HIRE,
      'hr.EmployeeBankAccount',
      'hr.EmployeeFamilyMember',
      'hr.EmployeeWorkExperience (insert, then delete)',
      'hr.EmployeeQualification',
      ACTIVITY,
    ],
    reads: ['org.Company', 'org.Branch', 'org.Department', 'org.Position', 'org.JobGrade'],
    stays:
      'app.ActivityLog and history rows; the hire is deleted and its background rows go with it ' +
      '(ON DELETE CASCADE); the refused 21-row save writes nothing',
  },
  'EMP-RS-18': {
    writes: [
      ...NEW_HIRE,
      'hr.EmployeeBankAccount',
      'hr.Employee (PhotoUrl set, replaced, cleared)',
      "photo files in the API's file storage (each replaced or removed one is deleted)",
      ACTIVITY,
    ],
    reads: ['hr.Employee'],
    stays: 'app.ActivityLog and history rows; the hire and its photo files are deleted',
  },
  'EMP-RS-19': {
    writes: [...NEW_HIRE, 'hr.EmployeeBankAccount', 'hr.Employee (work email)', ACTIVITY],
    reads: ['hr.Employee'],
    stays: 'app.ActivityLog and history rows; both photos are refused, the hire is deleted',
  },
  'EMP-RS-20': {
    writes: [
      ...NEW_HIRE,
      'hr.EmployeeBankAccount',
      'hr.EmployeeFamilyMember',
      'sec.Role (insert, grants changed, then delete)',
      'sec.RolePermission (insert, delete, then cascade-deleted)',
      'sec.AppUser (insert, sign-in time, delete)',
      'auth.User (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'hr.EmployeeFamilyMember',
      'sec.RolePermission',
    ],
    stays:
      'app.ActivityLog and history rows; the account, the role and both hires are deleted. Seeded ' +
      'roles are not changed',
  },
  'EMP-RS-21': {
    writes: [
      ...NEW_HIRE,
      'hr.EmployeeBankAccount',
      'hr.Employee (phone, photo, position)',
      "a photo file in the API's file storage",
      ACTIVITY,
    ],
    reads: ['org.Position', 'org.JobGrade'],
    stays: 'app.ActivityLog and history rows; the hire and its photo file are deleted',
  },
  'EMP-RS-22': {
    writes: [...NEW_HIRE, 'hr.EmployeeBankAccount', 'hr.Employee (position, phone)', ACTIVITY],
    reads: ['org.Position', 'org.JobGrade'],
    stays: 'app.ActivityLog and history rows; the hire is deleted',
  },
  // Three fictional people: a leader who resigns and the two who report to the leader
  'EMP-RS-23': {
    writes: [
      'hr.Employee (insert three, exit, new managers, then delete)',
      'hr.EmploymentHistory',
      ACTIVITY,
    ],
    reads: ['org.Position', 'org.JobGrade', 'org.Department', 'sec.AppUser', 'sec.Role'],
    stays: 'app.ActivityLog and history rows (exit, employee versions); the three are deleted',
  },

  // Attendance
  'ATT-RS-01': {
    writes: ['att.Shift', 'att.ShiftWorkDay', ACTIVITY],
    reads: [
      'hr.Employee',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
    ],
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
    reads: [
      'hr.Employee',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
    ],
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
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Shift',
      'att.Holiday',
    ],
    stays: 'the approved and the rejected overtime entries',
  },
  'ATT-RS-07': {
    writes: [],
    reads: ['att.AttendanceRecord', 'att.Shift', 'lve.LeaveApplication', 'hr.Employee'],
  },
  'ATT-RS-09': {
    writes: [
      'att.AttendanceAdjustment (insert, then delete)',
      'att.OvertimeRecord (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'att.AttendanceRecord',
      'hr.Employee',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Holiday',
      'pay.OvertimePolicy',
    ],
    stays: 'app.ActivityLog only; both of her own requests are withdrawn (the approvals refused)',
  },
  'ATT-RS-10': {
    writes: ['att.AttendanceAdjustment (insert, then delete)', ACTIVITY],
    reads: ['att.AttendanceRecord', 'hr.Employee', 'att.Shift'],
    stays: 'app.ActivityLog only; the undone approval was never sent and the request is withdrawn',
  },
  'ATT-RS-11': {
    writes: ['att.OvertimeRecord (insert, then delete)', ACTIVITY],
    reads: [
      'hr.Employee',
      'pay.OvertimePolicy',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Shift',
      'att.Holiday',
    ],
    stays:
      'app.ActivityLog only; the refused entries were never saved, the Saturday one is deleted',
  },
  'ATT-RS-12': {
    writes: [
      'att.Shift',
      'att.ShiftWorkDay',
      'att.EmployeeShiftAssignment (scheduled row inserted, then deleted)',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'att.Holiday', 'lve.LeaveApplication', 'lve.LeaveType'],
    stays:
      'app.ActivityLog and att.EmployeeShiftAssignmentHistory; the move is cancelled (Hnin Ei ' +
      'Phyu stays on General Shift since the same date) and the shift is deleted',
  },
  // Check-in location (geofence) of Yangon Head Office, Su Myat Noe's own branch
  'ATT-RS-13': {
    writes: [
      'org.Branch (location check set to Enforce, then put back)',
      'att.PunchLocation (insert: the refused check-in)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Branch',
      'att.AttendanceRecord',
      'att.Shift',
      'att.Holiday',
      'lve.LeaveApplication',
    ],
    stays:
      'the refused check-in in att.PunchLocation (only on a day she had not checked in yet; ' +
      'removed by the retention cleaner after 90 days) and app.ActivityLog; the branch has its ' +
      'old location settings again (a new row version)',
  },
  'ATT-RS-14': {
    writes: [
      'org.Branch (location check set to Monitor, then put back)',
      'att.AttendanceRecord (her next punch of the day, normally the check-out)',
      'att.PunchLocation (insert)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Branch',
      'att.Shift',
      'att.Holiday',
      'lve.LeaveApplication',
      'pay.OvertimePolicy',
    ],
    stays:
      "Su Myat Noe's punch (normally today's check-out; a punch cannot be undone) and its " +
      'att.PunchLocation row (removed after 90 days); the branch has its old location settings ' +
      'again (a new row version)',
  },
  'ATT-RS-15': {
    writes: [],
    reads: ['org.Branch', 'org.Company', 'hr.Employee'],
    stays: 'nothing: the form sends nothing and the server refuses the direct updates',
  },
  // Rotation patterns built from two test shifts
  'ATT-RS-16': {
    writes: [
      'att.Shift (insert, then delete)',
      'att.ShiftWorkDay (insert, then delete)',
      'att.RotationPattern (insert, then delete)',
      'att.RotationPatternStep (insert, then delete)',
      ACTIVITY,
    ],
    reads: ['att.Shift', 'att.RotationPattern', 'att.RotationPatternStep'],
    stays:
      'app.ActivityLog and the history rows of the deleted pattern; the test shifts and the ' +
      'pattern are deleted',
  },
  // Rotation assigned to three test hires and shown on Work Schedules
  'ATT-RS-17': {
    writes: [
      ...NEW_HIRE.map((t) => `${t} (insert, then delete)`),
      'att.EmployeeShiftAssignment (insert, then delete)',
      'att.RotationPattern (7A7B deactivated, then activated again)',
      ACTIVITY,
    ],
    reads: [
      'att.Shift',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Holiday',
      'lve.LeaveApplication',
      'org.Branch',
    ],
    stays:
      'app.ActivityLog and the history rows (att.EmployeeShiftAssignmentHistory, ' +
      'att.RotationPatternHistory: 7A7B has two new row versions but is Active again); the ' +
      'three hires are deleted',
  },
  // Shift moves of one test hire: today, scheduled, replaced, edit form, rotation, exit
  'ATT-RS-18': {
    writes: [
      ...NEW_HIRE.map((t) => `${t} (insert, exit, then delete)`),
      'att.EmployeeShiftAssignment (insert, update, then delete)',
      ACTIVITY,
    ],
    reads: ['att.Shift', 'att.RotationPattern', 'att.RotationPatternStep', 'org.Branch'],
    stays:
      'app.ActivityLog and the history rows (hr.EmployeeHistory, ' +
      'att.EmployeeShiftAssignmentHistory); the hire is deleted',
  },
  // Missing-day adjustments on free 2024 days of Htet Aung Lin, approved together
  'ATT-RS-19': {
    writes: [
      'att.AttendanceAdjustment (insert, then approve)',
      'att.AttendanceRecord (insert: one record per approved missing day)',
      'att.OvertimeRecord (insert, then approve)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.Holiday',
      'lve.LeaveApplication',
      'pay.OvertimePolicy',
    ],
    stays:
      'three 2024 attendance records of Htet Aung Lin (EMP014) with their approved ' +
      'adjustments, one approved overtime entry and app.ActivityLog; an approval cannot be ' +
      'undone, so later runs choose other free days',
  },
  // Adjustments for today: no check-out, bulk adjustment, bulk approve and reject
  'ATT-RS-20': {
    writes: [
      'att.AttendanceAdjustment (insert, approve, reject or delete)',
      'att.AttendanceRecord (insert or update: today only)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'att.AttendanceRecord',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.Holiday',
      'lve.LeaveApplication',
    ],
    stays:
      "today's attendance records created or completed by the approved adjustments, the " +
      'approved and rejected adjustments and app.ActivityLog; the remaining own pending ' +
      'request is deleted',
  },
  // Lists, filters, sources and refusals that change nothing
  'ATT-RS-21': {
    writes: [],
    reads: [
      'att.AttendanceRecord',
      'att.AttendanceAdjustment',
      'att.OvertimeRecord',
      'att.PunchLocation',
      'hr.Employee',
      'org.Branch',
      'lve.LeaveApplication',
    ],
    stays: 'nothing: the refused punch saves no record',
  },
  // A one-week swap: two scheduled moves for each of two fictional employees
  'ATT-RS-22': {
    writes: [
      ...NEW_HIRE.map((t) => `${t} (insert, then delete)`),
      'att.EmployeeShiftAssignment (insert four moves, cancel one, then delete)',
      ACTIVITY,
    ],
    reads: ['att.Shift', 'att.RotationPattern', 'att.Holiday', 'lve.LeaveApplication'],
    stays:
      'app.ActivityLog and the history rows (att.EmployeeShiftAssignmentHistory, ' +
      'hr.EmployeeHistory); both employees are deleted with their moves',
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
  'LV-RS-05': {
    writes: [],
    // The form reads the employee's balances (policies, applications) and the holidays.
    reads: [
      'hr.Employee',
      'lve.LeaveType',
      'lve.LeavePolicy',
      'lve.LeaveApplication',
      'att.Holiday',
    ],
    stays: 'nothing (refused by the form, which is then cancelled)',
  },
  'LV-RS-06': {
    writes: ['lve.LeaveApplication (insert, submit, cancel)', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'att.Holiday', 'hr.Employee'],
    stays: 'the withdrawn (Cancelled) application; the overlapping one was refused and never saved',
  },
  'LV-RS-07': {
    writes: ['lve.LeaveApplication (insert, submit, approve, cancel)', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'att.Holiday', 'hr.Employee', 'org.Department'],
    stays: 'the Cancelled application (both years of the balance are back where they started)',
  },
  'LV-RS-08': {
    writes: ['lve.LeaveApplication (insert, submit, cancel; the approval is refused)', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'att.Holiday', 'hr.Employee'],
    stays: "Su Myat Noe's withdrawn (Cancelled) application",
  },
  'LV-RS-09': {
    writes: [
      'lve.LeaveApplication (insert, submit, approve, cancel; the undone decision is never sent)',
      ACTIVITY,
    ],
    // The queue reads the waiting requests, the balances (policies) and the department for cover.
    reads: [
      'lve.LeaveApplication',
      'lve.LeaveType',
      'lve.LeavePolicy',
      'att.Holiday',
      'hr.Employee',
      'org.Department',
    ],
    stays: 'the Cancelled application; the seeded requests are only read',
  },
  'LV-RS-10': {
    writes: [
      'lve.LeaveApplication (insert, delete; insert, submit, cancel; the over-balance submit is refused)',
      ACTIVITY,
    ],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'att.Holiday', 'hr.Employee'],
    stays:
      'the withdrawn (Cancelled) next-year request, app.ActivityLog and the history rows of the deleted draft',
  },
  'LV-RS-11': {
    writes: [],
    reads: [
      'hr.Employee',
      'org.JobGrade',
      'lve.LeaveType',
      'lve.LeavePolicy',
      'lve.LeaveApplication',
    ],
    stays: 'nothing (read-only)',
  },
  'LV-RS-12': {
    writes: ['lve.LeaveApplication (insert two drafts, then delete them)', ACTIVITY],
    reads: [
      'lve.LeaveApplication',
      'lve.LeaveType',
      'lve.LeavePolicy',
      'att.Holiday',
      'hr.Employee',
    ],
    stays:
      'app.ActivityLog (the drafts and the Excel export) and the history rows of the deleted drafts',
  },
  'LV-RS-13': {
    writes: ['lve.LeaveApplication (insert, submit, cancel)', ACTIVITY],
    reads: ['lve.LeaveType', 'lve.LeavePolicy', 'att.Holiday', 'hr.Employee'],
    stays: 'the Cancelled application (both balances are back where they started)',
  },
  'LV-RS-14': {
    writes: [
      'lve.SandwichLeaveRule (the company’s rule on, then as it was)',
      'lve.LeaveType (the Sandwich rule of Casual leave on, then as it was)',
      'lve.LeaveApplication (insert, submit, approve, cancel)',
      'lve.LeaveUnpaidDay (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'lve.LeaveType',
      'lve.LeavePolicy',
      'att.Holiday',
      'att.AttendanceRecord',
      'pay.PayrollRun',
      'hr.Employee',
      'org.Company',
    ],
    stays: 'the two Cancelled applications',
  },
  'LV-RS-15': {
    writes: [
      'lve.SandwichLeaveRule (the company’s rule on, then as it was)',
      'lve.LeaveType (the Sandwich rule of Casual leave on, then as it was)',
      'lve.LeaveApplication (insert, submit, approve, cancel)',
      'lve.LeaveUnpaidDay (insert, waive, then delete)',
      ACTIVITY,
    ],
    reads: [
      'lve.LeaveType',
      'lve.LeavePolicy',
      'att.Holiday',
      'att.AttendanceRecord',
      'pay.PayrollRun',
      'hr.Employee',
      'org.Company',
    ],
    stays: 'the Cancelled application',
  },
  'LV-RS-16': {
    writes: [
      'lve.LeaveType (ApplyCutoffMinutes of Annual leave, then as it was)',
      'lve.LeaveApplication (insert, submit, cancel or delete)',
      ACTIVITY,
    ],
    reads: [
      'lve.LeaveType',
      'lve.LeavePolicy',
      'att.Holiday',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'hr.Employee',
    ],
    stays: 'the two Cancelled applications',
  },
  'LV-RS-17': {
    writes: [
      'lve.LeaveType (ApplyCutoffMinutes of Annual leave, then as it was)',
      'lve.LeaveApplication (insert, submit, cancel)',
      ACTIVITY,
    ],
    reads: [
      'lve.LeaveType',
      'lve.LeavePolicy',
      'att.Holiday',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'hr.Employee',
    ],
    stays: 'the Cancelled application',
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
  'REC-RS-04': {
    writes: ['rec.JobOpening (insert, status changes, then delete)', ACTIVITY],
    reads: ['org.Department', 'hr.Employee', 'rec.Application'],
    stays: 'app.ActivityLog only; the vacancy is deleted',
  },
  'REC-RS-05': {
    writes: [
      'rec.JobOpening',
      'rec.Candidate',
      'rec.Application',
      'rec.Interview (two inserts, one deleted)',
      ACTIVITY,
    ],
    reads: ['org.Department', 'hr.Employee', 'hr.EmployeeBlacklist'],
    stays:
      'the Closed vacancy with its candidate, the rejected application and the completed "No hire" interview (the cancelled interview is deleted)',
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
  'BLK-RS-07': {
    writes: ['hr.EmployeeBlacklist', ACTIVITY],
    reads: ['hr.Employee', 'hr.EmployeeBlacklist', 'app.ActivityLog'],
    stays: 'a third entry, in force until BLK-RS-09 lifts it (the second add is refused)',
  },
  'BLK-RS-08': {
    writes: ['rec.Candidate (insert, update, then delete)', ACTIVITY],
    reads: ['hr.EmployeeBlacklist', 'hr.Employee', 'rec.Application'],
    stays: 'app.ActivityLog only; the candidate is deleted',
  },
  'BLK-RS-09': {
    writes: ['hr.EmployeeBlacklist (lift)', ACTIVITY],
    reads: ['hr.EmployeeBlacklist', 'hr.Employee', 'app.ActivityLog'],
    stays: 'three lifted entries; nothing in force (the out-of-date lift is refused)',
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
  'GRV-RS-07': {
    writes: [
      'grv.Case (insert, acknowledge, triage: subject employee, Critical)',
      'grv.CaseSubmitter',
      'grv.StatusHistory',
      'grv.Escalation',
      // Includes the refused assignment ("assign:conflict"); no grv.Assignment row is written.
      'grv.AuditLog',
      'app.Notification',
    ],
    // The investigator picker lists the employees whose role holds grievance-investigation Edit.
    reads: ['grv.Category', 'hr.Employee', 'grv.Assignment', 'sec.RolePermission', 'sec.AppUser'],
    stays: 'the escalated case (archived by GRV-RS-08)',
  },
  'GRV-RS-08': {
    writes: [
      'grv.Case (RejectionReason, LegalHold on and off, ArchivedAtUtc)',
      'grv.StatusHistory',
      'grv.AuditLog',
      'app.Notification',
    ],
    reads: ['grv.Case', 'grv.Category', 'grv.Assignment'],
    stays:
      'the Rejected, archived case of GRV-RS-07 (or its own, when run alone) with its history ' +
      'and audit; the out-of-date reject writes nothing',
  },
  'GRV-RS-09': {
    writes: [
      'grv.Case (insert, update, then delete)',
      'grv.CaseSubmitter',
      'grv.Attachment (insert, deleted with the draft)',
      'grv.AuditLog',
    ],
    reads: ['grv.Category', 'hr.Employee'],
    stays:
      'grv.AuditLog only (the upload entry; its CaseId is no foreign key); the draft, its ' +
      'attachment row and the stored file are deleted',
  },
  'GRV-RS-10': {
    writes: ['grv.Case (insert, then delete)', 'grv.CaseSubmitter'],
    reads: ['grv.Case', 'grv.CaseSubmitter', 'grv.Category', 'hr.Employee'],
    stays: 'nothing (every draft of the test is deleted; afterAll deletes leftovers of the run)',
  },
  'GRV-RS-11': {
    // Opening her own grievance marks an unread update as seen (only if it has one).
    writes: ['grv.CaseSubmitter (SubmitterSeenAtUtc, only with an unread update)'],
    reads: ['grv.Case', 'grv.CaseSubmitter', 'grv.Category', 'hr.Employee', 'org.Department'],
    stays: 'nothing new (no case is opened in the case-team workspace; her own one is not found)',
  },
  'GRV-RS-12': {
    writes: ['grv.AuditLog (Export)'],
    reads: [
      'grv.Case',
      'grv.Category',
      'grv.Assignment',
      'org.Department',
      'hr.Employee',
      'grv.AuditLog',
    ],
    stays: 'one Export entry in grv.AuditLog',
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
  'KPI-RS-06': {
    // The out-of-date save of the second screen is refused (409) and writes nothing.
    writes: ['kpi.Category (insert, update, deactivate, delete)', ACTIVITY],
    // The list counts each category's templates; delete checks templates and assigned KPIs.
    reads: ['kpi.Category', 'kpi.Template', 'kpi.ScorecardItem'],
    stays: 'app.ActivityLog only; the category is deleted',
  },
  'KPI-RS-07': {
    writes: ['kpi.EvaluationPeriod (two inserts, two deletes)', ACTIVITY],
    // Overlap and name checks read the company's periods; delete checks for scorecards.
    reads: ['org.Company', 'kpi.EvaluationPeriod', 'kpi.Scorecard'],
    stays: 'app.ActivityLog and period history only; both Draft periods are deleted',
  },
  'KPI-RS-08': {
    writes: [
      'kpi.EvaluationPeriod (insert, delete)',
      'kpi.Template (insert, update, delete)',
      'kpi.Scorecard (insert, delete)',
      'kpi.ScorecardItem (insert, weight update, delete)',
      ACTIVITY,
    ],
    // The employee picker, the company rule, the plan's reviewer preview and the delete checks.
    reads: [
      'kpi.Category',
      'org.Company',
      'org.Department',
      'hr.Employee',
      'kpi.ReviewAction',
      'kpi.EvaluationPeriod',
    ],
    stays:
      'app.ActivityLog and temporal history only; the plan, its items, the template and the ' +
      'Draft quarter are deleted (afterAll deletes them through the API after a failure)',
  },
  'KPI-RS-09': {
    // Every request is refused (409): renaming a Closed period, approving a Draft scorecard and
    // approving her own.
    writes: [],
    reads: ['kpi.EvaluationPeriod', 'kpi.Scorecard', 'kpi.ScorecardItem', 'kpi.ReviewAction'],
    stays: 'nothing (every request is refused)',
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
      'att.RotationPattern',
      'att.RotationPatternStep',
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
  'PAY-RS-07': {
    // The approve of the draft, the change, second process and delete of the processed period are
    // refused (409) and write nothing. The print, the PDF and the ZIP are made in the browser or
    // generated on request, never stored.
    writes: [
      'pay.PayrollRun (insert, process, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'pay.PayslipView',
      'lve.LeaveApplication',
      'lve.LeaveType',
      'att.OvertimeRecord',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Shift',
      'att.Holiday',
      'pay.OvertimePolicy',
      'pay.OvertimePolicyRate',
      'pay.OvertimePolicyComponent',
      'cfg.GeneralSettings',
    ],
    stays:
      'pay.PayrollRunHistory rows and app.ActivityLog entries of the deleted April 2025 period ' +
      '(afterAll returns it to draft and deletes it after a failure)',
  },
  'PAY-RS-08': {
    // Her own salary is refused (409) before any rule runs, so nothing is written.
    writes: [],
    reads: [
      'hr.Employee',
      'org.JobGrade',
      'org.Position',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
    ],
    stays: 'nothing (the own-salary request is refused; the other steps only read)',
  },
  'PAY-RS-09': {
    // Mark as paid before approval (409), the officer's own approval (409) and the attendance
    // bonus without payroll:Approve (403) are refused and write nothing. Mark as paid is never
    // pressed after approval.
    writes: [
      'sec.Role (insert, grants changed, then delete)',
      'sec.RolePermission (insert, replace, then delete)',
      'sec.AppUser (three: insert, sign-in time, delete)',
      'auth.User (three: insert, then delete)',
      'pay.PayrollRun (insert, process, approve, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'sec.Role',
      'sec.RolePermission',
      'sec.AppUser',
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'pay.PayItem',
      'pay.ProrationPolicy',
      'pay.AbsenceDeductionPolicy',
      'pay.Fine',
      'lve.LeaveApplication',
      'att.OvertimeRecord',
      'att.AttendanceRecord',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.Holiday',
      'pay.OvertimePolicy',
      'pay.OvertimePolicyRate',
      'cfg.GeneralSettings',
    ],
    views: [ORG_LINK],
    stays:
      'pay.PayrollRunHistory rows of the deleted 2025 period (its approval included) and ' +
      'app.ActivityLog entries; the accounts, the test role and the period are deleted',
  },
  'PAY-RS-10': {
    // His other-payslip read (404), the payroll list without payroll:View (403) and his own pay
    // item changes (409) are refused and write nothing.
    writes: [
      'sec.Role (insert, grants changed twice, then delete)',
      'sec.RolePermission (insert, replace, then delete)',
      'sec.AppUser (insert, sign-in time, delete)',
      'auth.User (insert, then delete)',
      'pay.PayslipView (insert, the first time he opens his payslip)',
      'pay.PayItem (insert by HR, then delete)',
      ACTIVITY,
    ],
    reads: [
      'sec.Role',
      'sec.RolePermission',
      'sec.AppUser',
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'pay.PayrollRun',
      'pay.Payslip',
      'pay.PayslipLine',
      'pay.PayslipView',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryComponent',
      'pay.PayItem',
    ],
    stays:
      'one pay.PayslipView row (EMP056 opened his latest released payslip; kept on later runs) and ' +
      'app.ActivityLog entries',
  },
  // payroll-items.flow.spec.ts
  'PAY-RS-11': {
    // The duplicate, the month before joining and the inactive component are refused (400/409).
    writes: ['pay.PayItem (insert two, then delete)', ACTIVITY],
    reads: [
      'pay.PayItem',
      'pay.PayrollRun',
      'pay.SalaryComponent',
      'hr.Employee',
      'org.Department',
      'org.Company',
    ],
    stays: 'app.ActivityLog entries (employee code, month and component code; never the amount)',
  },
  'PAY-RS-12': {
    // The second rule, the deduction component and deleting the shared rule are refused.
    writes: [
      'pay.AttendanceBonusPolicy (insert on the first run, then update; turned off at the end)',
      'pay.AttendanceBonusPolicyTier (replaced on each save)',
      'pay.AttendanceBonusPolicyExcludedGrade (replaced on each save)',
      'pay.PayItem (generated insert, HR update and delete, generator delete; all deleted)',
      'att.AttendanceAdjustment (pending insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'pay.AttendanceBonusPolicy',
      'pay.SalaryComponent',
      'pay.PayrollRun',
      'hr.Employee',
      'org.JobGrade',
      'org.Company',
      'att.AttendanceRecord',
      'att.AttendanceAdjustment',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Shift',
      'att.Holiday',
      'lve.LeaveApplication',
      'cfg.GeneralSettings',
    ],
    stays:
      'the attendance bonus rule for all companies, turned off (it cannot be deleted; later runs ' +
      'reuse it), and app.ActivityLog entries',
  },
  'PAY-RS-13': {
    // The lock refusals (409), the future month (400) and the bonus save while locked write nothing.
    writes: [
      'hr.Employee (fictional employee insert, then delete; EMP053 payment method Bank, then Cash)',
      'pay.PayItem (insert five, then delete)',
      'pay.PayrollRun (the current month: process, return to draft)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'pay.PayItem',
      'pay.ProrationPolicy',
      'pay.AbsenceDeductionPolicy',
      'pay.AttendanceBonusPolicy',
      'pay.Fine',
      'lve.LeaveApplication',
      'att.OvertimeRecord',
      'att.AttendanceRecord',
      'att.EmployeeShiftAssignment',
      'att.Shift',
      'att.Holiday',
      'pay.OvertimePolicy',
      'pay.OvertimePolicyRate',
      'cfg.GeneralSettings',
    ],
    views: [ORG_LINK],
    stays:
      'hr.EmployeeHistory rows (the fictional employee, EMP053 Bank then Cash), ' +
      'pay.PayrollRunHistory rows of the current month (processed, back to Draft) and ' +
      'app.ActivityLog entries',
  },
  'PAY-RS-14': {
    // The unknown method, the second shared rule and deleting it are refused.
    writes: [
      'pay.ProrationPolicy (shared: insert on the first run, update, turned off; company rule: insert, update, delete)',
      'pay.PayrollRun (October 2025: insert, process, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'pay.ProrationPolicy',
      'org.Company',
      'hr.Employee',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'pay.PayItem',
      'att.OvertimeRecord',
      'att.AttendanceRecord',
      'att.Holiday',
      'lve.LeaveApplication',
      'cfg.GeneralSettings',
    ],
    stays:
      'the proration rule for all companies, turned off (it cannot be deleted; later runs reuse ' +
      'it), pay.PayrollRunHistory rows of the deleted October 2025 period and app.ActivityLog',
  },
  'PAY-RS-15': {
    // The sheet and the Excel file are built in the browser.
    writes: [],
    reads: [
      'pay.PayrollRun',
      'pay.Payslip',
      'pay.PayslipLine',
      'pay.PayslipView',
      'org.Department',
    ],
    stays: 'nothing (read-only)',
  },
  'PAY-RS-16': {
    writes: [
      'pay.SalaryComponent (insert, deactivate, delete)',
      'pay.SalaryStructure (insert, update, delete)',
      'pay.SalaryStructureComponent (insert, replace, delete)',
      'pay.PayItem (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'pay.SalaryComponent',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.PayItem',
    ],
    stays: 'app.ActivityLog entries only',
  },
  'PAY-RS-17': {
    // The row for the paid month is refused at validation and never written.
    writes: [
      'app.ImportBatch (two batches: written by Validate, updated by Import)',
      'app.ImportIssue (the locked-month row)',
      'pay.PayItem (insert by the first import, update by the second, then delete)',
      ACTIVITY,
    ],
    reads: ['pay.PayItem', 'pay.PayrollRun', 'pay.SalaryComponent', 'hr.Employee'],
    stays:
      'the two import batches with their row problems (the import history keeps every batch) and ' +
      'app.ActivityLog entries; the item is deleted',
  },
  // The new salary row is deleted at the end; the old rows are never changed. No month is paid.
  'PAY-RS-18': {
    writes: [
      'pay.SalaryAssignment (insert the raise, then delete it)',
      'pay.PayrollRun (two: insert, process, one approved, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      'sec.AppUser (the approver: insert, sign-in time, delete)',
      'auth.User (the approver: insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'pay.PayItem',
      'pay.ProrationPolicy',
      'pay.AbsenceDeductionPolicy',
      'lve.LeaveApplication',
      'att.OvertimeRecord',
      'att.Holiday',
      'pay.Fine',
      'org.JobGrade',
      'sec.Role',
    ],
    stays:
      'app.ActivityLog and the history rows (pay.SalaryAssignmentHistory, pay.PayrollRunHistory); ' +
      'both periods, the salary row and the account are deleted',
  },
  // The new salary row is corrected, then deleted; the old rows are never changed.
  'PAY-RS-19': {
    writes: [
      'pay.SalaryAssignment (insert the raise, update its date, then delete it)',
      'pay.PayrollRun (insert, process, return to draft, process again, return to draft, delete)',
      'pay.Payslip (insert, then delete; twice)',
      'pay.PayslipLine (insert, then delete; the split basic is a BASIC line with its note)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'pay.PayItem',
      'pay.ProrationPolicy',
      'pay.AbsenceDeductionPolicy',
      'lve.LeaveApplication',
      'att.OvertimeRecord',
      'att.Holiday',
      'pay.Fine',
      'org.JobGrade',
    ],
    stays:
      'app.ActivityLog and the history rows (pay.SalaryAssignmentHistory, pay.PayrollRunHistory); ' +
      'the period and the salary row are deleted',
  },

  // The attendance is written only when the month has no past day without a check-out.
  'PAY-RS-20': {
    writes: [
      'att.AttendanceAdjustment (insert, approve; only when needed)',
      'att.AttendanceRecord (a check-in on one absent day; only when needed)',
      'pay.PayrollRun (the current month: process, return to draft)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'att.AttendanceRecord',
      'hr.Employee',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryComponent',
      'pay.AbsenceDeductionPolicy',
    ],
    stays:
      'the approved adjustment and its record, when one was needed; app.ActivityLog and ' +
      'pay.PayrollRunHistory rows; the period is a Draft again',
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
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Holiday',
    ],
    stays: 'one approved att.OvertimeRecord of EMP007 in March 2025; history and activity rows',
  },
  'OTP-RS-02': {
    writes: [
      'pay.OvertimePolicy (insert, end, delete)',
      'pay.OvertimePolicyRate (insert, delete)',
      ACTIVITY,
    ],
    reads: ['pay.PayslipOvertime', 'org.Company', 'org.JobGrade', 'pay.SalaryComponent'],
    stays: 'app.ActivityLog and history rows only; the policy is deleted',
  },
  'OTP-RS-03': {
    writes: [
      'pay.OvertimePolicy (insert, delete)',
      'pay.OvertimePolicyRate (insert, delete)',
      'att.OvertimeRecord (insert, delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Holiday',
      'pay.PayslipOvertime',
    ],
    stays: 'app.ActivityLog and history rows only; the entries and the policy are deleted',
  },
  'OTP-RS-04': {
    writes: [
      'pay.OvertimePolicy (insert, delete)',
      'pay.OvertimePolicyRate (insert, delete)',
      'att.OvertimeRecord (insert, delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Holiday',
      'pay.PayslipOvertime',
    ],
    stays: 'app.ActivityLog and history rows only; the entry and both policies are deleted',
  },
  'OTP-RS-05': {
    writes: [
      'pay.OvertimePolicy (insert, delete)',
      'pay.OvertimePolicyRate (insert, delete)',
      'att.Holiday (insert, delete)',
      'att.OvertimeRecord (insert, approve)',
      'pay.PayrollRun (insert, process, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Holiday',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryComponent',
    ],
    stays:
      'seven approved att.OvertimeRecord rows (six of EMP005, one of an APEX Logistics ' +
      'employee) in a month of 2018 to Feb 2025; history and activity rows',
  },
  'OTP-RS-06': {
    writes: [
      'pay.OvertimePolicy (insert, delete)',
      'pay.OvertimePolicyRate (insert, delete)',
      'att.OvertimeRecord (insert, approve)',
      'pay.PayrollRun (two: insert, process, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.Holiday',
      'pay.SalaryAssignment',
    ],
    stays: 'seven approved att.OvertimeRecord rows of EMP005 in two months; history, activity',
  },
  'OTP-RS-07': {
    writes: [
      'pay.OvertimePolicy (insert, revise, delete both versions)',
      'pay.OvertimePolicyRate (insert, delete)',
      'att.AttendanceAdjustment (insert, approve)',
      'att.AttendanceRecord (insert by the approved adjustment)',
      'att.OvertimeRecord (insert, approve)',
      'pay.PayrollRun (insert, process, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.AttendanceRecord',
      'att.Holiday',
      'pay.SalaryAssignment',
    ],
    stays:
      'one approved att.AttendanceAdjustment with its att.AttendanceRecord (09:00-19:00) and ' +
      'two approved att.OvertimeRecord rows of EMP005; history and activity rows',
  },
  'OTP-RS-08': {
    // The refused reopen and approvals write nothing.
    writes: [
      'sec.Role (insert, then delete)',
      'sec.RolePermission (cascade-deleted)',
      'sec.AppUser (two: insert, sign-in time, delete)',
      'auth.User (two: insert, then delete)',
      'pay.OvertimePolicy (insert, update, delete)',
      'pay.OvertimePolicyRate (insert, delete)',
      'att.OvertimeRecord (insert, approve)',
      'pay.PayrollRun (two: insert, process, approve, reopen, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'org.Company',
      'att.Shift',
      'att.EmployeeShiftAssignment',
      'att.Holiday',
      'pay.SalaryAssignment',
      'sec.RolePermission',
    ],
    stays:
      'two approved att.OvertimeRecord rows of EMP005 in two months; history and activity ' +
      'rows; the accounts and the role are deleted',
  },

  // Fines (no fine table is system-versioned)
  'FIN-RS-01': {
    // The duplicate code is refused before anything is saved.
    writes: ['pay.FineType (insert)', ACTIVITY],
    reads: ['pay.FineType'],
    stays:
      'the RS fine type, used by FIN-RS-02 to 06 and deleted by FIN-RS-06 (afterAll deletes it ' +
      'after a failure); app.ActivityLog',
  },
  'FIN-RS-02': {
    writes: ['pay.Fine (insert, approve, waive, reopen, delete)', ACTIVITY],
    reads: [
      'pay.FineType',
      'pay.FineCharge',
      'hr.Employee',
      'org.Department',
      'pay.Payslip',
      'pay.PayrollRun',
      'att.AttendanceRecord',
      'att.AttendanceAdjustment',
      'att.Shift',
      'att.Holiday',
      'lve.LeaveApplication',
    ],
    stays: 'app.ActivityLog only; the fine is deleted',
  },
  'FIN-RS-03': {
    // The empty form and the future date are refused in the browser, the own fine and the API
    // calls with bad values by the API (400 / 409): none of them is saved.
    writes: ['pay.Fine (insert, reject, reopen, delete)', ACTIVITY],
    reads: ['pay.FineType', 'pay.FineCharge', 'hr.Employee', 'org.Department'],
    stays: 'app.ActivityLog only; the fine is deleted',
  },
  'FIN-RS-04': {
    // The preview of the generation saves nothing (save false; a Preview rule never makes fines).
    writes: [
      'pay.FinePolicy (insert, then delete)',
      'pay.FinePolicyTier (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'pay.FinePolicy',
      'pay.FinePolicyTier',
      'org.Company',
      'pay.FineType',
      'pay.Fine',
      'hr.Employee',
      'pay.SalaryAssignment',
      'att.AttendanceRecord',
      'att.AttendanceAdjustment',
      'att.Shift',
      'att.Holiday',
      'lve.LeaveApplication',
    ],
    stays:
      'app.ActivityLog only; the company rule is deleted and the rule for every company is not ' +
      'touched',
  },
  'FIN-RS-05': {
    // Waive and reopen of the charged fine are refused (409) and write nothing.
    writes: [
      'pay.Fine (insert, approve, reopen, delete)',
      'pay.FineCharge (insert at process, delete at return to draft)',
      'pay.PayrollRun (insert, process, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'pay.FineType',
      'pay.FinePolicy',
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'lve.LeaveApplication',
      'att.OvertimeRecord',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Shift',
      'att.Holiday',
      'pay.OvertimePolicy',
      'pay.OvertimePolicyRate',
      'cfg.GeneralSettings',
    ],
    stays:
      'pay.PayrollRunHistory rows and app.ActivityLog entries of the deleted April 2025 period; ' +
      'the fine is deleted (afterAll returns the period to draft and deletes it after a failure)',
  },
  'FIN-RS-06': {
    // The delete of the type in use is refused by the API's reference check (it counts the fines of
    // the type) and saves nothing.
    writes: ['pay.Fine (insert, delete)', 'pay.FineType (delete)', ACTIVITY],
    reads: ['pay.FineType', 'pay.Fine', 'hr.Employee', 'org.Department'],
    stays: 'app.ActivityLog only; the fine and the RS fine type are deleted',
  },
  'FIN-RS-07': {
    // The fine of the type without approval is approved but never charged; the period is
    // processed, returned to draft and deleted, never approved or paid.
    writes: [
      'pay.FinePolicy (insert, then delete)',
      'pay.FinePolicyTier (insert, then delete)',
      'pay.FineType (insert three, then delete)',
      'pay.Fine (insert, approve, reopen, delete)',
      'pay.FineCharge (insert at process, delete at return to draft)',
      'pay.PayrollRun (insert, process, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'pay.FineType',
      'pay.FinePolicy',
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryAssignment',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'lve.LeaveApplication',
      'att.OvertimeRecord',
      'att.EmployeeShiftAssignment',
      'att.RotationPattern',
      'att.RotationPatternStep',
      'att.Shift',
      'att.Holiday',
      'pay.OvertimePolicy',
      'pay.OvertimePolicyRate',
      'cfg.GeneralSettings',
    ],
    stays:
      'pay.PayrollRunHistory rows and app.ActivityLog entries of the deleted June 2025 period; ' +
      'the fines, the three types and the company rule are deleted (afterAll cleans up after a ' +
      'failure)',
  },
  // One fine charged in two months; both are returned to draft and deleted, never paid.
  'FIN-RS-08': {
    writes: [
      'pay.FinePolicy (insert, then delete)',
      'pay.FinePolicyTier (insert, then delete)',
      'pay.FineType (insert, then delete)',
      'pay.Fine (insert, approve, reopen, delete)',
      'pay.FineCharge (one per month at process, deleted at return to draft)',
      'pay.PayrollRun (two: insert, process, one approved, return to draft, delete)',
      'pay.Payslip (insert, then delete)',
      'pay.PayslipLine (insert, then delete)',
      'pay.PayslipOvertime (insert, then delete; only with approved overtime)',
      'pay.PayrollRunWarning (insert, then delete)',
      'sec.AppUser (the approver: insert, sign-in time, delete)',
      'auth.User (the approver: insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'pay.SalaryAssignment',
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Department',
      'org.Position',
      'pay.SalaryStructure',
      'pay.SalaryStructureComponent',
      'pay.SalaryComponent',
      'pay.PayItem',
      'pay.ProrationPolicy',
      'pay.AbsenceDeductionPolicy',
      'lve.LeaveApplication',
      'att.OvertimeRecord',
      'att.Holiday',
      'sec.Role',
    ],
    stays:
      'app.ActivityLog and pay.PayrollRunHistory rows; the fine, its type, the rule, both periods ' +
      'and the account are deleted',
  },

  // Announcements (no ann table is system-versioned). Every announcement of a run is for one
  // person only (EMP002 herself, or EMP006 who has no account): nobody else is notified.
  'ANN-RS-01': {
    writes: [
      'ann.Announcement (insert, publish)',
      'ann.Audience (insert)',
      'ann.Attachment (insert; the file goes to the API file folder)',
      'ann.Receipt (insert at the read, update at the confirmation)',
      'app.Notification (insert at publish, marked read at the read)',
      ACTIVITY,
    ],
    reads: [
      'org.Company',
      'org.Branch',
      'org.Department',
      'hr.Employee',
      'sec.AppUser',
      'sec.Role',
      'app.Notification',
    ],
    stays:
      'the announcement (withdrawn by ANN-RS-02), its audience row, its PDF (row and stored ' +
      'file), the receipt and the read notification; app.ActivityLog',
  },
  'ANN-RS-02': {
    // Changing, deleting, publishing again and the file of a published announcement are refused
    // (409) and save nothing.
    writes: ['ann.Announcement (pin, unpin, withdraw)', ACTIVITY],
    reads: [
      'ann.Audience',
      'ann.Attachment',
      'ann.Receipt',
      'hr.Employee',
      'org.Department',
      'sec.AppUser',
      'sec.Role',
    ],
    stays: 'the withdrawn announcement of ANN-RS-01 with its receipts; app.ActivityLog',
  },
  'ANN-RS-03': {
    // The empty form and the empty audience are refused in the browser, the long texts, the missing
    // person and the publish after the expiry by the API (400): none of them is saved.
    writes: [
      'ann.Announcement (insert, update, publish, withdraw)',
      'ann.Audience (insert)',
      'app.Notification (one per recipient; EMP006 has no account, so none)',
      ACTIVITY,
    ],
    reads: [
      'org.Company',
      'org.Branch',
      'org.Department',
      'hr.Employee',
      'sec.AppUser',
      'sec.Role',
      'ann.Receipt',
      'ann.Attachment',
      'app.Notification',
    ],
    stays: 'the withdrawn announcement for EMP006 and its audience row; app.ActivityLog',
  },
  'ANN-RS-04': {
    // The text file, the large file, the PDF cover and the second cover are refused in the browser;
    // the renamed text file and the direct second cover by the API: none of them is stored.
    writes: [
      'ann.Announcement (insert, row version at each file, delete)',
      'ann.Audience (insert, delete)',
      'ann.Attachment (insert, delete; stored files removed too)',
      ACTIVITY,
    ],
    reads: ['org.Company', 'org.Branch', 'org.Department', 'hr.Employee'],
    stays: 'app.ActivityLog only; the draft and its files are deleted',
  },
  'ANN-RS-05': {
    // The past time is refused in the browser; change, delete and file of the scheduled one by the
    // API (409). Nobody is notified.
    writes: [
      'ann.Announcement (insert, schedule, back to draft, delete)',
      'ann.Audience (insert, delete)',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'sec.AppUser', 'sec.Role', 'ann.Receipt', 'app.Notification'],
    stays: 'app.ActivityLog only; the draft is deleted',
  },
  'ANN-RS-06': {
    // The background publisher (every minute) publishes the scheduled one and writes its
    // notification; the expired state is worked out from ExpiresAtUtc, nothing writes it.
    writes: [
      'ann.Announcement (insert, schedule, published by the publisher, publish, pin, withdraw)',
      'ann.Audience (insert)',
      'app.Notification (one for EMP002 per announcement)',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'sec.AppUser', 'sec.Role', 'ann.Receipt', 'app.Notification'],
    stays:
      'the two withdrawn announcements for EMP002, their audience rows and her two unread ' +
      'notifications; app.ActivityLog',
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
  'LVS-RS-03': {
    writes: [
      'lve.LeaveType (insert, then delete)',
      'lve.LeavePolicy (insert, update, deactivate, delete)',
      ACTIVITY,
    ],
    reads: ['org.JobGrade', 'hr.Employee', 'lve.LeaveApplication'],
    stays: 'app.ActivityLog only; the type and its policy are deleted',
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
  'XLS-RS-03': {
    writes: [],
    reads: [],
    stays: 'nothing (every file is refused at Check file, before a batch or an upload exists)',
  },
  'XLS-RS-04': {
    writes: [
      'app.ImportBatch (2 batches: written by Validate, updated by Import)',
      'app.ImportIssue',
      'org.JobGrade (insert, update, deactivate, then delete)',
      ACTIVITY,
    ],
    reads: ['org.JobGrade', 'org.Position'],
    views: [ORG_LINK],
    stays:
      'the two import batches with one problem each (the history keeps every batch) and app.ActivityLog; the grade is deleted',
  },
  'XLS-RS-05': {
    writes: [ACTIVITY],
    reads: [
      'hr.Employee',
      'hr.EmployeeBankAccount',
      'org.Company',
      'org.Branch',
      'org.Department',
      'org.Section',
      'org.Position',
      'org.JobGrade',
      'att.Shift',
      'lve.LeaveApplication (screen only)',
      'lve.LeavePolicy (screen only)',
      'att.AttendanceRecord (screen only)',
    ],
    stays: 'the two "Exported … Employees record(s) to Excel" entries in app.ActivityLog',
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
  'DSH-RS-03': {
    writes: ['lve.LeaveApplication (insert, submit, withdraw)', ACTIVITY],
    reads: [
      'lve.LeaveApplication',
      'lve.LeaveType',
      'lve.LeavePolicy',
      'att.Holiday',
      'hr.Employee',
      'app.ActivityLog',
    ],
    stays:
      'the withdrawn (Cancelled) application and its three app.ActivityLog entries (created, submitted, cancelled)',
  },
  'DSH-RS-04': {
    writes: [],
    reads: ['app.Notification'],
    stays: READ_ONLY,
  },
  'DSH-RS-05': {
    writes: [],
    reads: ['app.ActivityLog'],
    stays: READ_ONLY,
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
  'X-RS-03': {
    writes: [
      'sec.Role (insert, grants changed, then delete)',
      'sec.RolePermission (insert, then cascade-deleted)',
      'sec.AppUser (insert, sign-in time, delete)',
      'auth.User (insert, then delete)',
      ACTIVITY,
    ],
    reads: [
      'hr.Employee',
      'hr.EmploymentHistory',
      'hr.EmployeeDocument',
      'pay.SalaryAssignment',
      'sec.RolePermission',
    ],
    stays: 'app.ActivityLog only; the account, its sign-in and the role are deleted',
  },
  'X-RS-04': {
    writes: [
      ...NEW_HIRE,
      'hr.EmployeeBankAccount',
      'hr.EmployeeBlacklist (insert, then lift)',
      'rec.JobOpening (insert, publish, filled, reopened, closed)',
      'rec.Candidate',
      'rec.Application (with the approval reason)',
      'rec.Interview',
      ACTIVITY,
    ],
    reads: ['org.Department', 'org.Position', 'sec.AppUser', 'sec.Role', 'hr.EmployeeBlacklist'],
    stays:
      'the terminated employee "Thiha Gate RS-..." with one lifted entry, and the Closed vacancy ' +
      'with its candidate, rejected application (holding the approval reason) and completed interview',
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
  'SET-RS-04': {
    writes: [
      'sec.Role (insert, switched off, then delete)',
      'sec.RolePermission (insert, cascade-deleted)',
      'sec.AppUser (insert, last sign-in, switched off, then delete)',
      'auth.User (insert, security stamp rotated, then delete)',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'sec.PermissionModule', 'sec.PermissionModuleAction'],
    stays: 'app.ActivityLog only; the account, its sign-in, the role and its grants are deleted',
  },
  'SET-RS-05': {
    writes: [
      'sec.Role (insert, then delete)',
      'sec.RolePermission (insert, cascade-deleted)',
      'sec.AppUser (insert, last sign-in, then delete)',
      'auth.User (insert, failed sign-ins and lockout, unlock, then delete)',
      ACTIVITY,
    ],
    reads: ['hr.Employee', 'sec.PermissionModule', 'sec.PermissionModuleAction'],
    stays:
      'app.ActivityLog only (the account, its sign-in and the role are deleted); outside the ' +
      'database, one mail file in the API folder App_Data/dev-mail',
  },
  'SET-RS-06': {
    writes: ['cfg.GeneralSettings (date format changed, then put back)', ACTIVITY],
    reads: ['sec.AppUser', 'sec.Role', 'hr.Employee'],
    stays: 'app.ActivityLog only; the settings keep their old values (a new row version)',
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

  '/attendance/dashboard': read('att.AttendanceRecord', 'att.Shift', 'lve.LeaveApplication'),
  '/attendance/check-in': read('att.AttendanceRecord', 'att.Shift', 'att.Holiday', 'hr.Employee'),
  '/attendance/records': read('att.AttendanceRecord', 'hr.Employee', 'att.Shift'),
  '/attendance/exceptions': read('att.AttendanceRecord', 'hr.Employee'),
  '/attendance/adjustments': read('att.AttendanceAdjustment', 'hr.Employee'),
  '/attendance/overtime': read('att.OvertimeRecord', 'hr.Employee'),
  '/attendance/shifts': read('att.Shift', 'att.ShiftWorkDay'),
  '/attendance/rotation-patterns': read(
    'att.RotationPattern',
    'att.RotationPatternStep',
    'att.Shift',
    'att.EmployeeShiftAssignment',
  ),
  '/attendance/shift-assignment': read(
    'hr.Employee',
    'att.Shift',
    'att.EmployeeShiftAssignment',
    'att.RotationPattern',
    'att.RotationPatternStep',
  ),
  '/attendance/schedules': read(
    'att.Shift',
    'att.ShiftWorkDay',
    'att.EmployeeShiftAssignment',
    'att.RotationPattern',
    'att.RotationPatternStep',
    'att.Holiday',
    'hr.Employee',
  ),
  '/attendance/holidays': read('att.Holiday'),
  '/attendance/punch-locations': read('att.PunchLocation', 'hr.Employee', 'org.Branch'),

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
  '/leave/sandwich': read('lve.SandwichLeaveRule', 'org.Company'),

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
  '/payroll/pay-items': read('pay.PayItem', 'pay.SalaryComponent', 'hr.Employee'),
  '/payroll/attendance-bonus': read(
    'pay.AttendanceBonusPolicy',
    'pay.AttendanceBonusPolicyTier',
    'pay.AttendanceBonusPolicyExcludedGrade',
    'org.Company',
    'org.JobGrade',
    'pay.SalaryComponent',
  ),
  '/payroll/absence-deduction': read('pay.AbsenceDeductionPolicy', 'org.Company'),
  '/payroll/salary-proration': read('pay.ProrationPolicy', 'org.Company'),
  '/payroll/processing': read('pay.PayrollRun'),
  '/payroll/payslips': read('pay.Payslip', 'pay.PayrollRun', 'hr.Employee'),
  '/payroll/history': read('pay.PayrollRun', 'pay.Payslip'),
  '/my/payslips': read('pay.Payslip', 'pay.PayrollRun'),

  '/fines/types': read('pay.FineType'),
  '/fines/attendance-policy': read('pay.FinePolicy', 'pay.FinePolicyTier', 'org.Company'),
  '/fines/staff': read(
    'pay.Fine',
    'pay.FineType',
    'pay.FineCharge',
    'pay.Payslip',
    'pay.PayrollRun',
    'hr.Employee',
    'org.Department',
  ),
  '/my/fines': read('pay.Fine', 'pay.FineType', 'pay.FineCharge', 'pay.Payslip', 'pay.PayrollRun'),

  '/announcements': read('ann.Announcement', 'ann.Audience', 'ann.Receipt'),
  '/my/announcements': read(
    'ann.Announcement',
    'ann.Audience',
    'ann.Receipt',
    'ann.Attachment',
    'hr.Employee',
  ),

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
  '/settings/password-reset-requests': read(
    'sec.PasswordResetRequest',
    'sec.AppUser',
    'hr.Employee',
  ),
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
