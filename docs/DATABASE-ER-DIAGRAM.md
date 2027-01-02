# Database ER diagram

Entity relationship diagrams for the SQL Server project in `HR DBPJ/`: 82 tables, 124 foreign keys, 13 schemas (one per module).

Generated on 2026-12-03 from `HR DBPJ/<schema>/Tables/*.sql` on branch `integrate/all-features`. The `.sql` files are the source of truth: when a table changes, regenerate this file rather than editing it by hand.

> **Hand edit, 2026-12-15 (branch `feature/shift-rotation`):** only the Attendance section and its count in the module
> diagram were updated, for `att.RotationPattern`, `att.RotationPatternStep` and the two rotation columns of
> `att.EmployeeShiftAssignment`. The totals in the first line and the other sections are still those of 2026-12-03 and
> are already behind the `.sql` files (the `pay` schema has more tables now). Regenerate the file to refresh them.
>
> **Hand edit, 2026-12-16 (branch `docs/new-features-sync`):** the Employees section and its count in the module diagram
> were updated for the three background tables (`hr.EmployeeFamilyMember`, `hr.EmployeeWorkExperience`,
> `hr.EmployeeQualification`) and the `PaymentMethod` column of `hr.Employee`. The totals in the first line still need a
> regeneration.
>
> **Hand edit, 2027-01-02 (branch `feature/leave-sandwich-rule`):** the Leave section, its counts in the module diagram and the
> references to it were updated for `lve.LeaveUnpaidDay`, `lve.SandwichLeaveRule` and `lve.LeaveType.SandwichRule`. The totals
> in the first line still need a regeneration.

## How to read the diagrams

- Each diagram shows the key columns only: primary keys (`PK`), foreign keys (`FK`) and unique columns (`UK`). The table's `.sql` file lists every column.
- Tables from another module appear with their schema prefix, for example `hr_Employee`, and only with their `Id`.
- The label on a line names the foreign key column(s) in the child table.
- A comment of `nullable` marks a column that allows `NULL`. A table marked `temporal` is system-versioned and keeps its history in a matching `...History` table, which is not drawn.
- Not drawn: history tables, the view `hr.EmployeeOrgLink`, triggers, and audit columns such as `CreatedByUserId` and `ModifiedByUserId`, which carry no foreign key.

| Notation | Meaning |
| --- | --- |
| `\|\|` at the parent | exactly one (the foreign key is required) |
| `\|o` at the parent | zero or one (the foreign key is nullable) |
| `o{` at the child | zero or many |
| `o\|` at the child | zero or one (the foreign key is also unique) |

## Contents

- [How the modules connect](#how-the-modules-connect)
- [Organization (`org`)](#organization-org)
- [Employees (`hr`)](#employees-hr)
- [Attendance (`att`)](#attendance-att)
- [Leave (`lve`)](#leave-lve)
- [Payroll and fines (`pay`)](#payroll-and-fines-pay)
- [Recruitment (`rec`)](#recruitment-rec)
- [Performance (KPI) (`kpi`)](#performance-kpi-kpi)
- [Grievances (`grv`)](#grievances-grv)
- [Announcements (`ann`)](#announcements-ann)
- [Activity, imports and notifications (`app`)](#activity-imports-and-notifications-app)
- [Roles and permissions (`sec`)](#roles-and-permissions-sec)
- [Sign-in (ASP.NET Core Identity) (`auth`)](#sign-in-aspnet-core-identity-auth)
- [Settings (`cfg`)](#settings-cfg)

## How the modules connect

An arrow points from a module to the module it references. The number is how many foreign keys make that link.

```mermaid
flowchart LR
  org["Organization<br/><code>org</code> · 6 tables"]
  hr["Employees<br/><code>hr</code> · 8 tables"]
  att["Attendance<br/><code>att</code> · 10 tables"]
  lve["Leave<br/><code>lve</code> · 5 tables"]
  pay["Payroll and fines<br/><code>pay</code> · 18 tables"]
  rec["Recruitment<br/><code>rec</code> · 4 tables"]
  kpi["Performance (KPI)<br/><code>kpi</code> · 8 tables"]
  grv["Grievances<br/><code>grv</code> · 12 tables"]
  ann["Announcements<br/><code>ann</code> · 4 tables"]
  app["Activity, imports and notifications<br/><code>app</code> · 4 tables"]
  sec["Roles and permissions<br/><code>sec</code> · 5 tables"]
  auth["Sign-in (ASP.NET Core Identity)<br/><code>auth</code> · 4 tables"]
  cfg["Settings<br/><code>cfg</code> · 1 table"]
  ann -->|1| hr
  ann -->|3| org
  ann -->|1| sec
  app -->|1| sec
  att -->|4| hr
  att -->|2| org
  grv -->|7| hr
  grv -->|4| org
  hr -->|1| att
  hr -->|5| org
  kpi -->|3| hr
  kpi -->|5| org
  lve -->|3| hr
  lve -->|2| org
  org -->|3| hr
  pay -->|1| att
  pay -->|3| hr
  pay -->|3| org
  rec -->|2| hr
  rec -->|1| org
  sec -->|1| auth
  sec -->|1| hr
```

## Organization (`org`)

Companies, branches, departments, sections, positions and job grades. Almost every other module points here.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`org.Branch`](../HR%20DBPJ/org/Tables/org.Branch.sql) | 22 | referenced by 5 table(s) in other modules |
| [`org.Company`](../HR%20DBPJ/org/Tables/org.Company.sql) | 20 | referenced by 6 table(s) in other modules |
| [`org.Department`](../HR%20DBPJ/org/Tables/org.Department.sql) | 14 | referenced by 6 table(s) in other modules |
| [`org.JobGrade`](../HR%20DBPJ/org/Tables/org.JobGrade.sql) | 13 | referenced by 3 table(s) in other modules |
| [`org.Position`](../HR%20DBPJ/org/Tables/org.Position.sql) | 15 | referenced by 3 table(s) in other modules |
| [`org.Section`](../HR%20DBPJ/org/Tables/org.Section.sql) | 12 | referenced by 1 table(s) in other modules |

```mermaid
erDiagram
  Branch {
    int Id PK
    int CompanyId FK, UK
    nvarchar(20) Code UK
    int ManagerEmployeeId FK "nullable"
  }
  Company {
    int Id PK
    nvarchar(20) Code UK
    nvarchar(100) Name UK
  }
  Department {
    int Id PK
    int CompanyId FK
    int BranchId FK, UK
    nvarchar(20) Code UK
    int HeadEmployeeId FK "nullable"
  }
  JobGrade {
    int Id PK
    nvarchar(20) Code UK
  }
  Position {
    int Id PK
    int DepartmentId FK, UK
    int SectionId FK "nullable"
    int JobGradeId FK
    nvarchar(20) Code UK
    int ReportsToPositionId FK "nullable"
  }
  Section {
    int Id PK
    int DepartmentId FK, UK
    nvarchar(20) Code UK
    int SupervisorEmployeeId FK "nullable"
  }
  hr_Employee {
    int Id PK
  }
  Company ||--o{ Branch : "CompanyId"
  hr_Employee |o--o{ Branch : "ManagerEmployeeId"
  Branch ||--o{ Department : "BranchId, CompanyId"
  hr_Employee |o--o{ Department : "HeadEmployeeId"
  Department ||--o{ Position : "DepartmentId"
  Section |o--o{ Position : "SectionId, DepartmentId"
  JobGrade ||--o{ Position : "JobGradeId"
  Position |o--o{ Position : "ReportsToPositionId"
  Department ||--o{ Section : "DepartmentId"
  hr_Employee |o--o{ Section : "SupervisorEmployeeId"
```

<details><summary>Tables in other modules that point here</summary>

- `org.Branch` ← `ann.Audience`, `att.PunchLocation`, `grv.Case`, `hr.Employee`, `kpi.Scorecard`
- `org.Company` ← `ann.Audience`, `att.Holiday`, `kpi.EvaluationPeriod`, `lve.SandwichLeaveRule`, `pay.FinePolicy`, `pay.OvertimePolicy`
- `org.Department` ← `ann.Audience`, `grv.Case`, `hr.Employee`, `kpi.Scorecard`, `kpi.Template`, `rec.JobOpening`
- `org.JobGrade` ← `hr.Employee`, `lve.LeavePolicy`, `pay.OvertimePolicy`
- `org.Position` ← `grv.Case`, `hr.Employee`, `kpi.Scorecard`
- `org.Section` ← `hr.Employee`

</details>

## Employees (`hr`)

The employee record and its bank accounts, background (family, work experience, qualifications), documents, employment
history and blacklist.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`hr.Employee`](../HR%20DBPJ/hr/Tables/hr.Employee.sql) | 42 | temporal; referenced by 25 table(s) in other modules |
| [`hr.EmployeeBankAccount`](../HR%20DBPJ/hr/Tables/hr.EmployeeBankAccount.sql) | 11 | temporal |
| [`hr.EmployeeBlacklist`](../HR%20DBPJ/hr/Tables/hr.EmployeeBlacklist.sql) | 15 | temporal |
| [`hr.EmployeeDocument`](../HR%20DBPJ/hr/Tables/hr.EmployeeDocument.sql) | 12 |  |
| [`hr.EmployeeFamilyMember`](../HR%20DBPJ/hr/Tables/hr.EmployeeFamilyMember.sql) | 13 |  |
| [`hr.EmployeeQualification`](../HR%20DBPJ/hr/Tables/hr.EmployeeQualification.sql) | 13 |  |
| [`hr.EmployeeWorkExperience`](../HR%20DBPJ/hr/Tables/hr.EmployeeWorkExperience.sql) | 13 |  |
| [`hr.EmploymentHistory`](../HR%20DBPJ/hr/Tables/hr.EmploymentHistory.sql) | 12 |  |

```mermaid
erDiagram
  Employee {
    int Id PK
    nvarchar(12) EmployeeCode UK
    nvarchar(120) WorkEmail UK
    int CompanyId FK
    int BranchId FK
    int DepartmentId FK
    int SectionId FK "nullable"
    int PositionId FK
    int JobGradeId FK
    int ManagerEmployeeId FK "nullable"
    int ShiftId FK "nullable"
  }
  EmployeeBankAccount {
    int Id PK
    int EmployeeId FK, UK
  }
  EmployeeBlacklist {
    int Id PK
    int EmployeeId FK
  }
  EmployeeDocument {
    int Id PK
    int EmployeeId FK
  }
  EmployeeFamilyMember {
    int Id PK
    int EmployeeId FK
  }
  EmployeeQualification {
    int Id PK
    int EmployeeId FK
  }
  EmployeeWorkExperience {
    int Id PK
    int EmployeeId FK
  }
  EmploymentHistory {
    int Id PK
    int EmployeeId FK
  }
  att_Shift {
    int Id PK
  }
  org_Branch {
    int Id PK
  }
  org_Department {
    int Id PK
  }
  org_JobGrade {
    int Id PK
  }
  org_Position {
    int Id PK
  }
  org_Section {
    int Id PK
  }
  org_Branch ||--o{ Employee : "BranchId, CompanyId"
  org_Department ||--o{ Employee : "DepartmentId, BranchId"
  org_Section |o--o{ Employee : "SectionId, DepartmentId"
  org_Position ||--o{ Employee : "PositionId, DepartmentId"
  org_JobGrade ||--o{ Employee : "JobGradeId"
  Employee |o--o{ Employee : "ManagerEmployeeId"
  att_Shift |o--o{ Employee : "ShiftId"
  Employee ||--o| EmployeeBankAccount : "EmployeeId"
  Employee ||--o{ EmployeeBlacklist : "EmployeeId"
  Employee ||--o{ EmployeeDocument : "EmployeeId"
  Employee ||--o{ EmployeeFamilyMember : "EmployeeId"
  Employee ||--o{ EmployeeQualification : "EmployeeId"
  Employee ||--o{ EmployeeWorkExperience : "EmployeeId"
  Employee ||--o{ EmploymentHistory : "EmployeeId"
```

Employee notes (not shown by the diagram):

- `hr.Employee.PaymentMethod` (`varchar(10)`, `Bank` or `Cash`, `CK_Employee_PaymentMethod`, default `Bank`) says how the salary
  is paid. It comes after the period columns, so publishing adds it with `ALTER TABLE`; the history table has no default, so the
  publish needs `GenerateSmartDefaults` (see [DEPLOYMENT.md](DEPLOYMENT.md)). The post-deployment script sets employees without a
  bank account to `Cash` in the publish that adds the column.
- The three background tables are personal data, not temporal, and are removed with their employee (`ON DELETE CASCADE`). Checks:
  `CK_EmployeeFamilyMember_Relationship` (Spouse, Child, Father, Mother, Sibling, Other), `CK_EmployeeWorkExperience_EndDate`
  (`EndDate >= StartDate`), `CK_EmployeeQualification_Type` (Degree, Diploma, Certificate, Training) and
  `CK_EmployeeQualification_YearCompleted` (1900 to 2100; the API also refuses a year after the current one). Indexes on
  `EmployeeId` (`IX_EmployeeWorkExperience_EmployeeId_StartDate` adds `StartDate`).

<details><summary>Tables in other modules that point here</summary>

- `hr.Employee` ← `ann.Audience`, `att.AttendanceAdjustment`, `att.AttendanceRecord`, `att.EmployeeShiftAssignment`, `att.OvertimeRecord`, `att.PunchLocation`, `grv.Assignment`, `grv.Case`, `grv.CaseSubmitter`, `grv.Communication`, `grv.InvestigationNote`, `grv.ResolutionProposal`, `grv.StatusHistory`, `kpi.ReviewAction`, `kpi.Scorecard`, `lve.LeaveApplication`, `lve.LeaveUnpaidDay`, `org.Branch`, `org.Department`, `org.Section`, `pay.Fine`, `pay.Payslip`, `pay.SalaryAssignment`, `rec.Interview`, `rec.JobOpening`, `sec.AppUser`

</details>

## Attendance (`att`)

Shifts and work days, rotation patterns, shift assignments, punches with location, daily records, adjustments, overtime
and holidays.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`att.AttendanceAdjustment`](../HR%20DBPJ/att/Tables/att.AttendanceAdjustment.sql) | 20 |  |
| [`att.AttendanceRecord`](../HR%20DBPJ/att/Tables/att.AttendanceRecord.sql) | 20 |  |
| [`att.EmployeeShiftAssignment`](../HR%20DBPJ/att/Tables/att.EmployeeShiftAssignment.sql) | 12 | temporal |
| [`att.Holiday`](../HR%20DBPJ/att/Tables/att.Holiday.sql) | 10 |  |
| [`att.OvertimeRecord`](../HR%20DBPJ/att/Tables/att.OvertimeRecord.sql) | 18 | referenced by 1 table(s) in other modules |
| [`att.PunchLocation`](../HR%20DBPJ/att/Tables/att.PunchLocation.sql) | 12 |  |
| [`att.RotationPattern`](../HR%20DBPJ/att/Tables/att.RotationPattern.sql) | 10 | temporal |
| [`att.RotationPatternStep`](../HR%20DBPJ/att/Tables/att.RotationPatternStep.sql) | 5 | temporal |
| [`att.Shift`](../HR%20DBPJ/att/Tables/att.Shift.sql) | 16 | referenced by 1 table(s) in other modules |
| [`att.ShiftWorkDay`](../HR%20DBPJ/att/Tables/att.ShiftWorkDay.sql) | 2 |  |

```mermaid
erDiagram
  AttendanceAdjustment {
    int Id PK
    int EmployeeId FK
    date Date
  }
  AttendanceRecord {
    bigint Id PK
    int EmployeeId FK, UK
    date Date UK
    int ShiftId FK "nullable"
  }
  EmployeeShiftAssignment {
    int Id PK
    int EmployeeId FK, UK
    int ShiftId FK "nullable"
    date EffectiveFrom UK
    int RotationPatternId FK "nullable"
  }
  Holiday {
    int Id PK
    int CompanyId FK "nullable"
  }
  OvertimeRecord {
    int Id PK
    int EmployeeId FK, UK
    date Date UK
  }
  PunchLocation {
    int Id PK
    int EmployeeId FK
    int BranchId FK "nullable"
  }
  RotationPattern {
    int Id PK
    nvarchar(20) Code UK
  }
  RotationPatternStep {
    int Id PK
    int RotationPatternId FK, UK
    smallint Sequence UK
    int ShiftId FK "nullable"
  }
  Shift {
    int Id PK
    nvarchar(20) Code UK
  }
  ShiftWorkDay {
    int ShiftId PK, FK
    tinyint DayOfWeek PK
  }
  hr_Employee {
    int Id PK
  }
  org_Branch {
    int Id PK
  }
  org_Company {
    int Id PK
  }
  hr_Employee ||--o{ AttendanceAdjustment : "EmployeeId"
  hr_Employee ||--o{ AttendanceRecord : "EmployeeId"
  Shift |o--o{ AttendanceRecord : "ShiftId"
  hr_Employee ||--o{ EmployeeShiftAssignment : "EmployeeId"
  Shift |o--o{ EmployeeShiftAssignment : "ShiftId"
  RotationPattern |o--o{ EmployeeShiftAssignment : "RotationPatternId"
  org_Company |o--o{ Holiday : "CompanyId"
  hr_Employee ||--o{ OvertimeRecord : "EmployeeId"
  hr_Employee ||--o{ PunchLocation : "EmployeeId"
  org_Branch |o--o{ PunchLocation : "BranchId"
  RotationPattern ||--o{ RotationPatternStep : "RotationPatternId"
  Shift |o--o{ RotationPatternStep : "ShiftId"
  Shift ||--o{ ShiftWorkDay : "ShiftId"
```

Rotation notes (not shown by the diagram):

- A timeline row of `att.EmployeeShiftAssignment` is one of three kinds: **Fixed** (`ShiftId` set), **Rotation**
  (`RotationPatternId` and `RotationAnchorDate` set, `ShiftId` NULL) or **Removed** (all three NULL).
  `CK_EmployeeShiftAssignment_Rotation` keeps them apart and requires `RotationAnchorDate <= EffectiveFrom`. The two
  rotation columns come after the period columns, so publishing adds them with `ALTER TABLE` (no table rebuild).
- `RotationAnchorDate` (`date`, nullable) is the day the cycle's first step falls on. No per-day rows are stored: the API
  works out the shift of each day from the steps.
- `att.RotationPatternStep`: `Sequence` 1 to 366, `Days` 1 to 90, `ShiftId` NULL for days off. The steps are removed with
  their pattern (`ON DELETE CASCADE`). The trigger `att.TR_RotationPatternStep_InUseIsFixed` refuses any insert, update or
  delete of the steps of a pattern that a timeline row names (THROW 51201).
- `FK_EmployeeShiftAssignment_RotationPattern` and `FK_RotationPatternStep_Shift` have no cascade: a pattern that was ever
  assigned, and a shift that a step uses, cannot be deleted. Indexes: `IX_EmployeeShiftAssignment_RotationPatternId`,
  `IX_RotationPatternStep_ShiftId`, and `RotationPatternId` in the INCLUDE list of `IX_EmployeeShiftAssignment_Due`.

<details><summary>Tables in other modules that point here</summary>

- `att.OvertimeRecord` ← `pay.PayslipOvertime`
- `att.Shift` ← `hr.Employee`

</details>

## Leave (`lve`)

Leave types, leave policies, leave applications, and the sandwich rule with the days it made unpaid.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`lve.LeaveApplication`](../HR%20DBPJ/lve/Tables/lve.LeaveApplication.sql) | 23 | temporal |
| [`lve.LeavePolicy`](../HR%20DBPJ/lve/Tables/lve.LeavePolicy.sql) | 14 |  |
| [`lve.LeaveType`](../HR%20DBPJ/lve/Tables/lve.LeaveType.sql) | 20 |  |
| [`lve.LeaveUnpaidDay`](../HR%20DBPJ/lve/Tables/lve.LeaveUnpaidDay.sql) | 14 | temporal |
| [`lve.SandwichLeaveRule`](../HR%20DBPJ/lve/Tables/lve.SandwichLeaveRule.sql) | 11 |  |

```mermaid
erDiagram
  LeaveApplication {
    int Id PK
    nvarchar(20) ApplicationNo UK
    int EmployeeId FK
    int LeaveTypeId FK
    int ApproverEmployeeId FK "nullable"
  }
  LeavePolicy {
    int Id PK
    nvarchar(100) Name UK
    int LeaveTypeId FK
    int JobGradeId FK "nullable"
  }
  LeaveType {
    int Id PK
    nvarchar(20) Code UK
  }
  LeaveUnpaidDay {
    int Id PK
    int LeaveApplicationId FK, UK
    date Date UK
    int WaivedByEmployeeId FK "nullable"
  }
  SandwichLeaveRule {
    int Id PK
    int CompanyId FK, UK "nullable"
  }
  org_Company {
    int Id PK
  }
  hr_Employee {
    int Id PK
  }
  org_JobGrade {
    int Id PK
  }
  hr_Employee ||--o{ LeaveApplication : "EmployeeId"
  LeaveType ||--o{ LeaveApplication : "LeaveTypeId"
  hr_Employee |o--o{ LeaveApplication : "ApproverEmployeeId"
  LeaveType ||--o{ LeavePolicy : "LeaveTypeId"
  org_JobGrade |o--o{ LeavePolicy : "JobGradeId"
  LeaveApplication ||--o{ LeaveUnpaidDay : "LeaveApplicationId"
  hr_Employee |o--o{ LeaveUnpaidDay : "WaivedByEmployeeId"
  org_Company |o--o| SandwichLeaveRule : "CompanyId"
```

## Payroll and fines (`pay`)

Salary components and structures, salary assignments, payroll runs, payslips, overtime policies and fines.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`pay.Fine`](../HR%20DBPJ/pay/Tables/pay.Fine.sql) | 18 |  |
| [`pay.FineCharge`](../HR%20DBPJ/pay/Tables/pay.FineCharge.sql) | 5 |  |
| [`pay.FinePolicy`](../HR%20DBPJ/pay/Tables/pay.FinePolicy.sql) | 11 |  |
| [`pay.FinePolicyTier`](../HR%20DBPJ/pay/Tables/pay.FinePolicyTier.sql) | 4 |  |
| [`pay.FineType`](../HR%20DBPJ/pay/Tables/pay.FineType.sql) | 15 |  |
| [`pay.OvertimePolicy`](../HR%20DBPJ/pay/Tables/pay.OvertimePolicy.sql) | 36 | temporal |
| [`pay.OvertimePolicyComponent`](../HR%20DBPJ/pay/Tables/pay.OvertimePolicyComponent.sql) | 2 | temporal |
| [`pay.OvertimePolicyRate`](../HR%20DBPJ/pay/Tables/pay.OvertimePolicyRate.sql) | 7 | temporal |
| [`pay.PayrollRun`](../HR%20DBPJ/pay/Tables/pay.PayrollRun.sql) | 26 | temporal |
| [`pay.PayrollRunWarning`](../HR%20DBPJ/pay/Tables/pay.PayrollRunWarning.sql) | 4 |  |
| [`pay.Payslip`](../HR%20DBPJ/pay/Tables/pay.Payslip.sql) | 26 |  |
| [`pay.PayslipLine`](../HR%20DBPJ/pay/Tables/pay.PayslipLine.sql) | 8 |  |
| [`pay.PayslipOvertime`](../HR%20DBPJ/pay/Tables/pay.PayslipOvertime.sql) | 16 |  |
| [`pay.PayslipView`](../HR%20DBPJ/pay/Tables/pay.PayslipView.sql) | 3 |  |
| [`pay.SalaryAssignment`](../HR%20DBPJ/pay/Tables/pay.SalaryAssignment.sql) | 11 | temporal |
| [`pay.SalaryComponent`](../HR%20DBPJ/pay/Tables/pay.SalaryComponent.sql) | 13 |  |
| [`pay.SalaryStructure`](../HR%20DBPJ/pay/Tables/pay.SalaryStructure.sql) | 10 |  |
| [`pay.SalaryStructureComponent`](../HR%20DBPJ/pay/Tables/pay.SalaryStructureComponent.sql) | 3 |  |

```mermaid
erDiagram
  Fine {
    int Id PK
    int EmployeeId FK
    int FineTypeId FK
  }
  FineCharge {
    int Id PK
    int PayslipId FK, UK
    int FineId FK, UK
  }
  FinePolicy {
    int Id PK
    int CompanyId FK, UK "nullable"
  }
  FinePolicyTier {
    int FinePolicyId PK, FK
    smallint FromMinutes PK
  }
  FineType {
    int Id PK
    nvarchar(14) Code UK
  }
  OvertimePolicy {
    int Id PK
    int CompanyId FK, UK "nullable"
    int JobGradeId FK, UK "nullable"
    varchar(30) EmploymentType UK "nullable"
    date EffectiveFrom UK
  }
  OvertimePolicyComponent {
    int OvertimePolicyId PK, FK
    int SalaryComponentId PK, FK
  }
  OvertimePolicyRate {
    int Id PK
    int OvertimePolicyId FK, UK
    varchar(30) DayType UK
    smallint FromMinutes UK
  }
  PayrollRun {
    int Id PK
    smallint Year UK
    tinyint Month UK
  }
  PayrollRunWarning {
    int Id PK
    int PayrollRunId FK
  }
  Payslip {
    int Id PK
    int PayrollRunId FK, UK
    int EmployeeId FK, UK
  }
  PayslipLine {
    int Id PK
    int PayslipId FK, UK
    varchar(30) LineType UK
    smallint SortOrder UK
  }
  PayslipOvertime {
    int Id PK
    int PayslipId FK, UK
    int OvertimeRecordId FK
    int OvertimePolicyId FK
    smallint SortOrder UK
  }
  PayslipView {
    int Id PK
    int PayslipId FK, UK
  }
  SalaryAssignment {
    int Id PK
    int EmployeeId FK, UK
    int SalaryStructureId FK
    date EffectiveFrom UK
  }
  SalaryComponent {
    int Id PK
    nvarchar(20) Code UK
  }
  SalaryStructure {
    int Id PK
    nvarchar(20) Code UK
  }
  SalaryStructureComponent {
    int SalaryStructureId PK, FK
    int SalaryComponentId PK, FK
    smallint SortOrder UK
  }
  att_OvertimeRecord {
    int Id PK
  }
  hr_Employee {
    int Id PK
  }
  org_Company {
    int Id PK
  }
  org_JobGrade {
    int Id PK
  }
  hr_Employee ||--o{ Fine : "EmployeeId"
  FineType ||--o{ Fine : "FineTypeId"
  Payslip ||--o{ FineCharge : "PayslipId"
  Fine ||--o{ FineCharge : "FineId"
  org_Company |o--o| FinePolicy : "CompanyId"
  FinePolicy ||--o{ FinePolicyTier : "FinePolicyId"
  org_Company |o--o{ OvertimePolicy : "CompanyId"
  org_JobGrade |o--o{ OvertimePolicy : "JobGradeId"
  OvertimePolicy ||--o{ OvertimePolicyComponent : "OvertimePolicyId"
  SalaryComponent ||--o{ OvertimePolicyComponent : "SalaryComponentId"
  OvertimePolicy ||--o{ OvertimePolicyRate : "OvertimePolicyId"
  PayrollRun ||--o{ PayrollRunWarning : "PayrollRunId"
  PayrollRun ||--o{ Payslip : "PayrollRunId"
  hr_Employee ||--o{ Payslip : "EmployeeId"
  Payslip ||--o{ PayslipLine : "PayslipId"
  Payslip ||--o{ PayslipOvertime : "PayslipId"
  att_OvertimeRecord ||--o{ PayslipOvertime : "OvertimeRecordId"
  OvertimePolicy ||--o{ PayslipOvertime : "OvertimePolicyId"
  Payslip ||--o| PayslipView : "PayslipId"
  hr_Employee ||--o{ SalaryAssignment : "EmployeeId"
  SalaryStructure ||--o{ SalaryAssignment : "SalaryStructureId"
  SalaryStructure ||--o{ SalaryStructureComponent : "SalaryStructureId"
  SalaryComponent ||--o{ SalaryStructureComponent : "SalaryComponentId"
```

## Recruitment (`rec`)

Job openings, candidates, applications and interviews.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`rec.Application`](../HR%20DBPJ/rec/Tables/rec.Application.sql) | 14 |  |
| [`rec.Candidate`](../HR%20DBPJ/rec/Tables/rec.Candidate.sql) | 16 |  |
| [`rec.Interview`](../HR%20DBPJ/rec/Tables/rec.Interview.sql) | 18 |  |
| [`rec.JobOpening`](../HR%20DBPJ/rec/Tables/rec.JobOpening.sql) | 16 |  |

```mermaid
erDiagram
  Application {
    int Id PK
    int JobOpeningId FK, UK
    int CandidateId FK, UK
  }
  Candidate {
    int Id PK
    nvarchar(100) Email UK
  }
  Interview {
    int Id PK
    int ApplicationId FK
    int InterviewerEmployeeId FK
  }
  JobOpening {
    int Id PK
    nvarchar(20) Code UK
    int DepartmentId FK
    int HiringManagerEmployeeId FK
  }
  hr_Employee {
    int Id PK
  }
  org_Department {
    int Id PK
  }
  JobOpening ||--o{ Application : "JobOpeningId"
  Candidate ||--o{ Application : "CandidateId"
  Application ||--o{ Interview : "ApplicationId"
  hr_Employee ||--o{ Interview : "InterviewerEmployeeId"
  org_Department ||--o{ JobOpening : "DepartmentId"
  hr_Employee ||--o{ JobOpening : "HiringManagerEmployeeId"
```

## Performance (KPI) (`kpi`)

Evaluation periods, templates, scorecards and their items, rating bands, review actions and attachments.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`kpi.Attachment`](../HR%20DBPJ/kpi/Tables/kpi.Attachment.sql) | 12 |  |
| [`kpi.Category`](../HR%20DBPJ/kpi/Tables/kpi.Category.sql) | 10 |  |
| [`kpi.EvaluationPeriod`](../HR%20DBPJ/kpi/Tables/kpi.EvaluationPeriod.sql) | 14 | temporal |
| [`kpi.RatingBand`](../HR%20DBPJ/kpi/Tables/kpi.RatingBand.sql) | 10 |  |
| [`kpi.ReviewAction`](../HR%20DBPJ/kpi/Tables/kpi.ReviewAction.sql) | 12 |  |
| [`kpi.Scorecard`](../HR%20DBPJ/kpi/Tables/kpi.Scorecard.sql) | 26 | temporal |
| [`kpi.ScorecardItem`](../HR%20DBPJ/kpi/Tables/kpi.ScorecardItem.sql) | 32 | temporal |
| [`kpi.Template`](../HR%20DBPJ/kpi/Tables/kpi.Template.sql) | 23 | temporal |

```mermaid
erDiagram
  Attachment {
    int Id PK
    int ScorecardItemId FK
    char(32) StorageKey UK
  }
  Category {
    int Id PK
    nvarchar(20) Code UK
    nvarchar(100) Name UK
  }
  EvaluationPeriod {
    int Id PK
    int CompanyId FK, UK
    nvarchar(100) Name UK
  }
  RatingBand {
    int Id PK
    nvarchar(60) Label UK
    decimal MinScore UK "decimal(8,2)"
  }
  ReviewAction {
    int Id PK
    int ScorecardId FK
    int ActorEmployeeId FK "nullable"
  }
  Scorecard {
    int Id PK
    int EmployeeId FK, UK
    int PeriodId FK, UK
    int CompanyId FK
    int BranchId FK
    int DepartmentId FK
    int PositionId FK
    int ReviewerEmployeeId FK "nullable"
  }
  ScorecardItem {
    int Id PK
    int ScorecardId FK, UK
    int TemplateId FK, UK
    int CategoryId FK
  }
  Template {
    int Id PK
    nvarchar(20) Code UK
    int CategoryId FK
    int DepartmentId FK "nullable"
  }
  hr_Employee {
    int Id PK
  }
  org_Branch {
    int Id PK
  }
  org_Company {
    int Id PK
  }
  org_Department {
    int Id PK
  }
  org_Position {
    int Id PK
  }
  ScorecardItem ||--o{ Attachment : "ScorecardItemId"
  org_Company ||--o{ EvaluationPeriod : "CompanyId"
  Scorecard ||--o{ ReviewAction : "ScorecardId"
  hr_Employee |o--o{ ReviewAction : "ActorEmployeeId"
  hr_Employee ||--o{ Scorecard : "EmployeeId"
  EvaluationPeriod ||--o{ Scorecard : "PeriodId, CompanyId"
  org_Branch ||--o{ Scorecard : "BranchId, CompanyId"
  org_Department ||--o{ Scorecard : "DepartmentId, BranchId"
  org_Position ||--o{ Scorecard : "PositionId, DepartmentId"
  hr_Employee |o--o{ Scorecard : "ReviewerEmployeeId"
  Scorecard ||--o{ ScorecardItem : "ScorecardId"
  Template ||--o{ ScorecardItem : "TemplateId"
  Category ||--o{ ScorecardItem : "CategoryId"
  Category ||--o{ Template : "CategoryId"
  org_Department |o--o{ Template : "DepartmentId"
```

## Grievances (`grv`)

Grievance cases with submitters, assignments, escalations, investigation notes, resolution proposals, corrective actions and an audit log.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`grv.Assignment`](../HR%20DBPJ/grv/Tables/grv.Assignment.sql) | 9 |  |
| [`grv.Attachment`](../HR%20DBPJ/grv/Tables/grv.Attachment.sql) | 17 |  |
| [`grv.AuditLog`](../HR%20DBPJ/grv/Tables/grv.AuditLog.sql) | 7 |  |
| [`grv.Case`](../HR%20DBPJ/grv/Tables/grv.Case.sql) | 35 |  |
| [`grv.CaseSubmitter`](../HR%20DBPJ/grv/Tables/grv.CaseSubmitter.sql) | 4 |  |
| [`grv.Category`](../HR%20DBPJ/grv/Tables/grv.Category.sql) | 13 |  |
| [`grv.Communication`](../HR%20DBPJ/grv/Tables/grv.Communication.sql) | 11 |  |
| [`grv.CorrectiveAction`](../HR%20DBPJ/grv/Tables/grv.CorrectiveAction.sql) | 13 |  |
| [`grv.Escalation`](../HR%20DBPJ/grv/Tables/grv.Escalation.sql) | 8 |  |
| [`grv.InvestigationNote`](../HR%20DBPJ/grv/Tables/grv.InvestigationNote.sql) | 10 |  |
| [`grv.ResolutionProposal`](../HR%20DBPJ/grv/Tables/grv.ResolutionProposal.sql) | 10 |  |
| [`grv.StatusHistory`](../HR%20DBPJ/grv/Tables/grv.StatusHistory.sql) | 12 |  |

```mermaid
erDiagram
  Assignment {
    int Id PK
    int CaseId FK
    int InvestigatorEmployeeId FK
  }
  Attachment {
    int Id PK
    int CaseId FK
    int CommunicationId FK "nullable"
    int NoteId FK "nullable"
    char(32) StorageKey UK
  }
  AuditLog {
    bigint Id PK
  }
  Case {
    int Id PK
    int CategoryId FK
    int InvolvedDepartmentId FK "nullable"
    int SubjectEmployeeId FK "nullable"
    int CompanyId FK "nullable"
    int BranchId FK "nullable"
    int DepartmentId FK "nullable"
    int PositionId FK "nullable"
  }
  CaseSubmitter {
    int CaseId PK, FK
    int EmployeeId FK "nullable"
  }
  Category {
    int Id PK
    nvarchar(20) Code UK
    nvarchar(100) Name UK
  }
  Communication {
    int Id PK
    int CaseId FK, UK
    int AuthorEmployeeId FK "nullable"
    int InReplyToId FK "nullable"
  }
  CorrectiveAction {
    int Id PK
    int CaseId FK
  }
  Escalation {
    int Id PK
    int CaseId FK
  }
  InvestigationNote {
    int Id PK
    int CaseId FK, UK
    int AuthorEmployeeId FK "nullable"
  }
  ResolutionProposal {
    int Id PK
    int CaseId FK
    int ProposedByEmployeeId FK "nullable"
  }
  StatusHistory {
    int Id PK
    int CaseId FK
    int ActorEmployeeId FK "nullable"
  }
  hr_Employee {
    int Id PK
  }
  org_Branch {
    int Id PK
  }
  org_Department {
    int Id PK
  }
  org_Position {
    int Id PK
  }
  Case ||--o{ Assignment : "CaseId"
  hr_Employee ||--o{ Assignment : "InvestigatorEmployeeId"
  Case ||--o{ Attachment : "CaseId"
  Communication |o--o{ Attachment : "CommunicationId, CaseId"
  InvestigationNote |o--o{ Attachment : "NoteId, CaseId"
  Category ||--o{ Case : "CategoryId"
  org_Department |o--o{ Case : "InvolvedDepartmentId"
  hr_Employee |o--o{ Case : "SubjectEmployeeId"
  org_Branch |o--o{ Case : "BranchId, CompanyId"
  org_Department |o--o{ Case : "DepartmentId, BranchId"
  org_Position |o--o{ Case : "PositionId, DepartmentId"
  Case ||--o| CaseSubmitter : "CaseId"
  hr_Employee |o--o{ CaseSubmitter : "EmployeeId"
  Case ||--o{ Communication : "CaseId"
  hr_Employee |o--o{ Communication : "AuthorEmployeeId"
  Communication |o--o{ Communication : "InReplyToId, CaseId"
  Case ||--o{ CorrectiveAction : "CaseId"
  Case ||--o{ Escalation : "CaseId"
  Case ||--o{ InvestigationNote : "CaseId"
  hr_Employee |o--o{ InvestigationNote : "AuthorEmployeeId"
  Case ||--o{ ResolutionProposal : "CaseId"
  hr_Employee |o--o{ ResolutionProposal : "ProposedByEmployeeId"
  Case ||--o{ StatusHistory : "CaseId"
  hr_Employee |o--o{ StatusHistory : "ActorEmployeeId"
```

## Announcements (`ann`)

Announcements, who they are for, attachments and read receipts.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`ann.Announcement`](../HR%20DBPJ/ann/Tables/ann.Announcement.sql) | 19 |  |
| [`ann.Attachment`](../HR%20DBPJ/ann/Tables/ann.Attachment.sql) | 9 |  |
| [`ann.Audience`](../HR%20DBPJ/ann/Tables/ann.Audience.sql) | 6 |  |
| [`ann.Receipt`](../HR%20DBPJ/ann/Tables/ann.Receipt.sql) | 5 |  |

```mermaid
erDiagram
  Announcement {
    int Id PK
  }
  Attachment {
    int Id PK
    int AnnouncementId FK
    char(32) StorageKey UK
  }
  Audience {
    int Id PK
    int AnnouncementId FK, UK
    int CompanyId FK, UK "nullable"
    int BranchId FK, UK "nullable"
    int DepartmentId FK, UK "nullable"
    int EmployeeId FK, UK "nullable"
  }
  Receipt {
    int Id PK
    int AnnouncementId FK, UK
    int UserId FK, UK
  }
  hr_Employee {
    int Id PK
  }
  org_Branch {
    int Id PK
  }
  org_Company {
    int Id PK
  }
  org_Department {
    int Id PK
  }
  sec_AppUser {
    int Id PK
  }
  Announcement ||--o{ Attachment : "AnnouncementId"
  Announcement ||--o{ Audience : "AnnouncementId"
  org_Company |o--o{ Audience : "CompanyId"
  org_Branch |o--o{ Audience : "BranchId"
  org_Department |o--o{ Audience : "DepartmentId"
  hr_Employee |o--o{ Audience : "EmployeeId"
  Announcement ||--o{ Receipt : "AnnouncementId"
  sec_AppUser ||--o{ Receipt : "UserId"
```

## Activity, imports and notifications (`app`)

Activity log, Excel import batches and their issues, and in-app notifications.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`app.ActivityLog`](../HR%20DBPJ/app/Tables/app.ActivityLog.sql) | 6 |  |
| [`app.ImportBatch`](../HR%20DBPJ/app/Tables/app.ImportBatch.sql) | 19 |  |
| [`app.ImportIssue`](../HR%20DBPJ/app/Tables/app.ImportIssue.sql) | 8 |  |
| [`app.Notification`](../HR%20DBPJ/app/Tables/app.Notification.sql) | 9 |  |

```mermaid
erDiagram
  ActivityLog {
    bigint Id PK
  }
  ImportBatch {
    uniqueidentifier Id PK
  }
  ImportIssue {
    bigint Id PK
    uniqueidentifier ImportBatchId FK
  }
  Notification {
    bigint Id PK
    int RecipientUserId FK "nullable"
  }
  sec_AppUser {
    int Id PK
  }
  ImportBatch ||--o{ ImportIssue : "ImportBatchId"
  sec_AppUser |o--o{ Notification : "RecipientUserId"
```

## Roles and permissions (`sec`)

Application users, roles, permission modules and actions, and the role-permission grid.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`sec.AppUser`](../HR%20DBPJ/sec/Tables/sec.AppUser.sql) | 13 | referenced by 2 table(s) in other modules |
| [`sec.PermissionModule`](../HR%20DBPJ/sec/Tables/sec.PermissionModule.sql) | 3 |  |
| [`sec.PermissionModuleAction`](../HR%20DBPJ/sec/Tables/sec.PermissionModuleAction.sql) | 3 |  |
| [`sec.Role`](../HR%20DBPJ/sec/Tables/sec.Role.sql) | 10 |  |
| [`sec.RolePermission`](../HR%20DBPJ/sec/Tables/sec.RolePermission.sql) | 6 |  |

```mermaid
erDiagram
  AppUser {
    int Id PK
    int EmployeeId FK "nullable"
    nvarchar(120) Email UK
    int RoleId FK
    nvarchar(450) ExternalSubject FK "nullable"
  }
  PermissionModule {
    varchar(30) ModuleKey PK
    smallint SortOrder UK
  }
  PermissionModuleAction {
    varchar(30) ModuleKey PK, FK
    varchar(30) Action PK
  }
  Role {
    int Id PK
    nvarchar(60) Name UK
  }
  RolePermission {
    int RoleId PK, FK
    varchar(30) ModuleKey PK, FK
    varchar(30) Action PK, FK
    computed ViewAction FK "nullable"
  }
  auth_User {
    nvarchar(450) Id PK
  }
  hr_Employee {
    int Id PK
  }
  hr_Employee |o--o{ AppUser : "EmployeeId"
  Role ||--o{ AppUser : "RoleId"
  auth_User |o--o{ AppUser : "ExternalSubject"
  PermissionModule ||--o{ PermissionModuleAction : "ModuleKey"
  Role ||--o{ RolePermission : "RoleId"
  PermissionModuleAction ||--o{ RolePermission : "ModuleKey, Action"
  RolePermission |o--o{ RolePermission : "RoleId, ModuleKey, ViewAction"
```

<details><summary>Tables in other modules that point here</summary>

- `sec.AppUser` ← `ann.Receipt`, `app.Notification`

</details>

## Sign-in (ASP.NET Core Identity) (`auth`)

Identity users, claims, logins and tokens.

| Table | Columns | Notes |
| --- | ---: | --- |
| [`auth.User`](../HR%20DBPJ/auth/Tables/auth.User.sql) | 15 | referenced by 1 table(s) in other modules |
| [`auth.UserClaim`](../HR%20DBPJ/auth/Tables/auth.UserClaim.sql) | 4 |  |
| [`auth.UserLogin`](../HR%20DBPJ/auth/Tables/auth.UserLogin.sql) | 4 |  |
| [`auth.UserToken`](../HR%20DBPJ/auth/Tables/auth.UserToken.sql) | 4 |  |

```mermaid
erDiagram
  User {
    nvarchar(450) Id PK
  }
  UserClaim {
    int Id PK
    nvarchar(450) UserId FK
  }
  UserLogin {
    nvarchar(128) LoginProvider PK
    nvarchar(128) ProviderKey PK
    nvarchar(450) UserId FK
  }
  UserToken {
    nvarchar(450) UserId PK, FK
    nvarchar(128) LoginProvider PK
    nvarchar(128) Name PK
  }
  User ||--o{ UserClaim : "UserId"
  User ||--o{ UserLogin : "UserId"
  User ||--o{ UserToken : "UserId"
```

<details><summary>Tables in other modules that point here</summary>

- `auth.User` ← `sec.AppUser`

</details>

## Settings (`cfg`)

General system settings (a single row).

| Table | Columns | Notes |
| --- | ---: | --- |
| [`cfg.GeneralSettings`](../HR%20DBPJ/cfg/Tables/cfg.GeneralSettings.sql) | 14 |  |

```mermaid
erDiagram
  GeneralSettings {
    int Id PK
  }
```
