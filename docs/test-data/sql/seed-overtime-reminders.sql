-- =================================================================================================
-- Overtime reminder sample data: ADDS one demo company with six employees, one for each answer of "Request reminders"
-- (docs/modules/overtime-policy.md, section 11). Nothing that exists is changed: the employees, the shift and the policies
-- belong to the demo company only. It can be run again: what is there is kept, and a later workday gets new examples.
--
-- LOCAL DEVELOPMENT DATABASE ONLY. A human runs this (Claude Code is not allowed to), AFTER the schema with
-- pay.OvertimePolicy.PromptAfterCheckOut is published, with at least one job grade and one active user account:
--   sqlcmd -S "(localdb)\MSSQLLocalDB" -d HR -E -b -i docs\test-data\sql\seed-overtime-reminders.sql
--
-- TO REMOVE IT: set @remove to 1 below and run the script again. That deletes the demo company and the overtime, attendance
-- and salaries of its employees. It stops, and deletes nothing, when something else points to them (a user account, a
-- payslip, leave): remove that first.
--
-- All data is fictional. SAMPLE rules, not legal advice.
--
-- What it adds (shift 09:00 to 17:00, Monday to Friday; the day is the last workday before today):
--   Policy "OT demo"            reminders on, from 60 minutes; overtime shows after 30 minutes past the shift end
--   Policy "OT demo contract"   contract staff of the demo company: overtime is not paid
--
--   Employee            Check-out  Overtime  Request    "Request overtime" is offered
--   OTX-001 Aung Aung   21:00      240 min   none       yes
--   OTX-002 Mya Mya     21:00      240 min   Pending    no: requested already
--   OTX-003 Ko Ko       21:00      240 min   Rejected   no: one request a day, whatever its status
--   OTX-004 Hla Hla     17:45       45 min   none       no: less than 60 minutes
--   OTX-005 Zaw Zaw     17:20        0 min   none       no: not past the 30 minutes
--   OTX-006 Su Su       21:00      240 min   none       no: the policy pays no overtime
--
-- On a workday OTX-001 also gets an open check-in of 09:00 today, to try the question after a check-out.
-- =================================================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @remove bit = 0; -- 1: remove the sample data again

-- ---- Guards: the local HR database only ------------------------------------------------------------
IF DB_NAME() <> N'HR'
    THROW 50001, N'Run this script in the local HR database only.', 1;
IF ISNULL(CAST(SERVERPROPERTY('IsLocalDB') AS int), 0) <> 1
   AND ISNULL(CAST(SERVERPROPERTY('MachineName') AS nvarchar(128)), N'?') <> ISNULL(HOST_NAME(), N'')
    THROW 50002, N'This server is not on this machine. The script runs against a local development server only.', 1;

DECLARE @company int = (SELECT [Id] FROM [org].[Company] WHERE [Code] = N'OTDEMO');

-- ---- Remove ---------------------------------------------------------------------------------------
IF @remove = 1
BEGIN
    BEGIN TRANSACTION;
    DELETE o FROM [att].[OvertimeRecord] AS o JOIN [hr].[Employee] AS e ON e.[Id] = o.[EmployeeId] WHERE e.[CompanyId] = @company;
    DELETE a FROM [att].[AttendanceAdjustment] AS a JOIN [hr].[Employee] AS e ON e.[Id] = a.[EmployeeId] WHERE e.[CompanyId] = @company;
    DELETE r FROM [att].[AttendanceRecord] AS r JOIN [hr].[Employee] AS e ON e.[Id] = r.[EmployeeId] WHERE e.[CompanyId] = @company;
    DELETE s FROM [pay].[SalaryAssignment] AS s JOIN [hr].[Employee] AS e ON e.[Id] = s.[EmployeeId] WHERE e.[CompanyId] = @company;
    DELETE FROM [hr].[Employee] WHERE [CompanyId] = @company; -- its shift assignments and employment history go with it
    DELETE FROM [pay].[OvertimePolicy] WHERE [CompanyId] = @company; -- its rates go with it
    DELETE p FROM [org].[Position] AS p JOIN [org].[Department] AS d ON d.[Id] = p.[DepartmentId] WHERE d.[CompanyId] = @company;
    DELETE FROM [org].[Department] WHERE [CompanyId] = @company;
    DELETE FROM [org].[Branch] WHERE [CompanyId] = @company;
    DELETE FROM [org].[Company] WHERE [Id] = @company;
    DELETE FROM [att].[Shift] WHERE [Code] = N'OT-DEMO';
    COMMIT TRANSACTION;
    PRINT N'The overtime reminder sample data is removed.';
    RETURN;
END;

DECLARE @today date = CAST((SYSUTCDATETIME() AT TIME ZONE 'UTC') AT TIME ZONE 'Myanmar Standard Time' AS date);

-- 0 = Sunday ... 6 = Saturday, whatever DATEFIRST is (1900-01-07 was a Sunday).
DECLARE @day date = (
    SELECT TOP (1) c.[Date]
    FROM (VALUES (0), (10), (20)) AS t ([N])
    CROSS JOIN (VALUES (1), (2), (3), (4), (5), (6), (7), (8), (9), (10)) AS o ([N])
    CROSS APPLY (SELECT DATEADD(DAY, -(t.[N] + o.[N]), @today) AS [Date]) AS c
    WHERE DATEDIFF(DAY, '19000107', c.[Date]) % 7 BETWEEN 1 AND 5
      AND NOT EXISTS (SELECT 1 FROM [att].[Holiday] AS h WHERE h.[Date] = c.[Date] AND (h.[CompanyId] IS NULL OR h.[CompanyId] = @company))
    ORDER BY c.[Date] DESC);
IF @day IS NULL
    THROW 50003, N'No workday was found in the last 30 days.', 1;

DECLARE @grade int = (SELECT TOP (1) [Id] FROM [org].[JobGrade] WHERE [Status] = 'Active' ORDER BY [Level], [Id]);
IF @grade IS NULL
    THROW 50004, N'No active job grade exists. Run seed-organization-employees.sql or add one first.', 1;

DECLARE @userId int, @userName nvarchar(130);
SELECT TOP (1) @userId = [Id], @userName = [DisplayName] FROM [sec].[AppUser] WHERE [Status] = 'Active' ORDER BY [Id];
IF @userId IS NULL
    THROW 50005, N'No active user account exists. Create the first administrator (bootstrap-admin) first.', 1;

BEGIN TRANSACTION;

-- ---- 1. The demo company --------------------------------------------------------------------------
IF @company IS NULL
BEGIN
    INSERT INTO [org].[Company] ([Code], [Name], [LegalName], [Industry], [Email], [Phone], [City], [Country], [FoundedDate], [CreatedByUserId], [ModifiedByUserId])
    VALUES (N'OTDEMO', N'OT Demo Company', N'OT Demo Company (sample data)', N'Sample data', N'info@otdemo.example', N'+95 1 555 0900', N'Yangon', N'Myanmar', '2026-01-01', @userId, @userId);
    SET @company = CAST(SCOPE_IDENTITY() AS int);
END;

IF NOT EXISTS (SELECT 1 FROM [org].[Branch] WHERE [Code] = N'OTDEMO-HQ')
    INSERT INTO [org].[Branch] ([CompanyId], [Code], [Name], [Type], [City], [Country], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@company, N'OTDEMO-HQ', N'OT Demo Office', 'Head Office', N'Yangon', N'Myanmar', @userId, @userId);
DECLARE @branch int = (SELECT [Id] FROM [org].[Branch] WHERE [Code] = N'OTDEMO-HQ');

IF NOT EXISTS (SELECT 1 FROM [org].[Department] WHERE [Code] = N'OTDEMO-OPS')
    INSERT INTO [org].[Department] ([CompanyId], [BranchId], [Code], [Name], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@company, @branch, N'OTDEMO-OPS', N'OT Demo Operations', @userId, @userId);
DECLARE @department int = (SELECT [Id] FROM [org].[Department] WHERE [Code] = N'OTDEMO-OPS');

IF NOT EXISTS (SELECT 1 FROM [org].[Position] WHERE [Code] = N'OTDEMO-POS')
    INSERT INTO [org].[Position] ([DepartmentId], [JobGradeId], [Code], [Title], [Headcount], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@department, @grade, N'OTDEMO-POS', N'OT Demo Officer', 6, @userId, @userId);
DECLARE @position int = (SELECT [Id] FROM [org].[Position] WHERE [Code] = N'OTDEMO-POS');

-- ---- 2. The shift: 09:00 to 17:00, Monday to Friday ------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM [att].[Shift] WHERE [Code] = N'OT-DEMO')
BEGIN
    INSERT INTO [att].[Shift] ([Code], [Name], [StartTime], [EndTime], [BreakMinutes], [GraceMinutes], [Color], [CreatedByUserId], [ModifiedByUserId])
    VALUES (N'OT-DEMO', N'OT Demo Shift', '09:00', '17:00', 60, 15, '#8a5cf6', @userId, @userId);
    INSERT INTO [att].[ShiftWorkDay] ([ShiftId], [DayOfWeek])
    SELECT CAST(SCOPE_IDENTITY() AS int), d.[DayOfWeek] FROM (VALUES (1), (2), (3), (4), (5)) AS d ([DayOfWeek]);
END;
DECLARE @shift int = (SELECT [Id] FROM [att].[Shift] WHERE [Code] = N'OT-DEMO');

-- ---- 3. The overtime policies (the other columns keep the defaults of the table) ---------------------
INSERT INTO [pay].[OvertimePolicy]
    ([Name], [CompanyId], [EmploymentType], [EffectiveFrom], [IsEligible], [DivisorMethod], [PunchThresholdMinutes],
     [PromptAfterCheckOut], [ShowMissingRequest], [PromptMinMinutes], [CreatedByUserId], [ModifiedByUserId])
SELECT v.[Name], @company, v.[EmploymentType], '2026-01-01', v.[IsEligible], 'ActualWorkingDays', 30, 1, 1, 60, @userId, @userId
FROM (VALUES
    (N'OT demo', CAST(NULL AS varchar(30)), 1),
    (N'OT demo contract', 'Contract', 0)
) AS v ([Name], [EmploymentType], [IsEligible])
WHERE NOT EXISTS (SELECT 1 FROM [pay].[OvertimePolicy] AS p
                  WHERE p.[CompanyId] = @company AND p.[JobGradeId] IS NULL AND ISNULL(p.[EmploymentType], '') = ISNULL(v.[EmploymentType], ''));

INSERT INTO [pay].[OvertimePolicyRate] ([OvertimePolicyId], [DayType], [FromMinutes], [ToMinutes], [RateType], [Value])
SELECT p.[Id], d.[DayType], 0, NULL, 'Multiplier', 1.5
FROM [pay].[OvertimePolicy] AS p
CROSS JOIN (VALUES ('Normal'), ('RestDay'), ('PublicHoliday'), ('CompanyHoliday')) AS d ([DayType])
WHERE p.[CompanyId] = @company
  AND NOT EXISTS (SELECT 1 FROM [pay].[OvertimePolicyRate] AS r WHERE r.[OvertimePolicyId] = p.[Id]);

-- ---- 4. The employees -----------------------------------------------------------------------------
DECLARE @example TABLE
(
    [Code] nvarchar(12) PRIMARY KEY, [FirstName] nvarchar(60), [LastName] nvarchar(60), [Gender] varchar(30),
    [EmploymentType] varchar(30), [CheckOut] time(0), [OvertimeMinutes] smallint, [Request] varchar(30) NULL
);
INSERT INTO @example VALUES
    (N'OTX-001', N'Aung', N'Aung', 'Male',   'Full-time', '21:00', 240, NULL),
    (N'OTX-002', N'Mya',  N'Mya',  'Female', 'Full-time', '21:00', 240, 'Pending'),
    (N'OTX-003', N'Ko',   N'Ko',   'Male',   'Full-time', '21:00', 240, 'Rejected'),
    (N'OTX-004', N'Hla',  N'Hla',  'Female', 'Full-time', '17:45', 45,  NULL),
    (N'OTX-005', N'Zaw',  N'Zaw',  'Male',   'Full-time', '17:20', 0,   NULL),
    (N'OTX-006', N'Su',   N'Su',   'Female', 'Contract',  '21:00', 240, NULL);

INSERT INTO [hr].[Employee]
    ([EmployeeCode], [FirstName], [LastName], [Gender], [DateOfBirth], [MaritalStatus], [Nationality], [NationalId], [WorkEmail], [Phone],
     [AddressLine1], [AddressCity], [AddressCountry], [EmergencyContactName], [EmergencyContactRelationship], [EmergencyContactPhone],
     [CompanyId], [BranchId], [DepartmentId], [PositionId], [JobGradeId], [ShiftId], [EmploymentType], [EmploymentStatus], [JoiningDate],
     [PaymentMethod], [CreatedByUserId], [ModifiedByUserId])
SELECT x.[Code], x.[FirstName], x.[LastName], x.[Gender], '1995-01-01', 'Single', N'Myanmar', CONCAT(N'DEMO-', x.[Code]),
       CONCAT(LOWER(x.[Code]), N'@otdemo.example'), N'+95 9 000 000 000', N'Sample address', N'Yangon', N'Myanmar',
       N'Sample contact', 'Friend', N'+95 9 000 000 000',
       @company, @branch, @department, @position, @grade, @shift, x.[EmploymentType], 'Active', '2026-01-05', 'Cash', @userId, @userId
FROM @example AS x
WHERE NOT EXISTS (SELECT 1 FROM [hr].[Employee] AS e WHERE e.[EmployeeCode] = x.[Code]);

INSERT INTO [att].[EmployeeShiftAssignment] ([EmployeeId], [ShiftId], [EffectiveFrom], [AppliedOn], [CreatedByUserId], [ModifiedByUserId])
SELECT e.[Id], @shift, e.[JoiningDate], e.[JoiningDate], @userId, @userId
FROM [hr].[Employee] AS e
WHERE e.[CompanyId] = @company
  AND NOT EXISTS (SELECT 1 FROM [att].[EmployeeShiftAssignment] AS a WHERE a.[EmployeeId] = e.[Id]);

INSERT INTO [hr].[EmploymentHistory] ([EmployeeId], [Date], [Type], [Title], [Details], [RecordedBy], [CreatedByUserId], [ModifiedByUserId])
SELECT e.[Id], e.[JoiningDate], 'Joined', N'Joined as OT Demo Officer', N'Sample data for the overtime reminders.', @userName, @userId, @userId
FROM [hr].[Employee] AS e
WHERE e.[CompanyId] = @company
  AND NOT EXISTS (SELECT 1 FROM [hr].[EmploymentHistory] AS h WHERE h.[EmployeeId] = e.[Id]);

-- A basic salary, so approved overtime can be paid. Left out when the sample structure STAFF does not exist.
INSERT INTO [pay].[SalaryAssignment] ([EmployeeId], [SalaryStructureId], [BasicSalary], [EffectiveFrom], [Remarks], [CreatedByUserId], [ModifiedByUserId])
SELECT e.[Id], s.[Id], 440000, e.[JoiningDate], N'Sample salary', @userId, @userId
FROM [hr].[Employee] AS e
JOIN [pay].[SalaryStructure] AS s ON s.[Code] = N'STAFF'
WHERE e.[CompanyId] = @company
  AND NOT EXISTS (SELECT 1 FROM [pay].[SalaryAssignment] AS a WHERE a.[EmployeeId] = e.[Id]);

-- ---- 5. Attendance: checked in at 09:00, the check-out of the example --------------------------------
INSERT INTO [att].[AttendanceRecord]
    ([EmployeeId], [Date], [ShiftId], [CheckIn], [CheckOut], [WorkedMinutes], [OvertimeMinutes], [Status], [CheckInSource], [CheckOutSource], [CreatedByUserId], [ModifiedByUserId])
SELECT e.[Id], @day, @shift, '09:00', x.[CheckOut], DATEDIFF(MINUTE, '09:00', x.[CheckOut]) - 60, x.[OvertimeMinutes], 'Present', 'Web', 'Web', @userId, @userId
FROM @example AS x
JOIN [hr].[Employee] AS e ON e.[EmployeeCode] = x.[Code] AND e.[CompanyId] = @company
WHERE NOT EXISTS (SELECT 1 FROM [att].[AttendanceRecord] AS r WHERE r.[EmployeeId] = e.[Id] AND r.[Date] = @day);

-- Today, on a workday after 09:00: an open check-in to check out from.
INSERT INTO [att].[AttendanceRecord] ([EmployeeId], [Date], [ShiftId], [CheckIn], [Status], [CheckInSource], [CreatedByUserId], [ModifiedByUserId])
SELECT e.[Id], @today, @shift, '09:00', 'Present', 'Web', @userId, @userId
FROM [hr].[Employee] AS e
WHERE e.[EmployeeCode] = N'OTX-001' AND e.[CompanyId] = @company
  AND CAST((SYSUTCDATETIME() AT TIME ZONE 'UTC') AT TIME ZONE 'Myanmar Standard Time' AS time(0)) > '09:00'
  AND DATEDIFF(DAY, '19000107', @today) % 7 BETWEEN 1 AND 5
  AND NOT EXISTS (SELECT 1 FROM [att].[Holiday] AS h WHERE h.[Date] = @today AND (h.[CompanyId] IS NULL OR h.[CompanyId] = @company))
  AND NOT EXISTS (SELECT 1 FROM [att].[AttendanceRecord] AS r WHERE r.[EmployeeId] = e.[Id] AND r.[Date] = @today);

-- ---- 6. The two requests ---------------------------------------------------------------------------
INSERT INTO [att].[OvertimeRecord]
    ([EmployeeId], [Date], [StartTime], [EndTime], [Minutes], [Reason], [Status], [RequestedOn], [DecidedByUserId], [DecidedByName], [DecidedOn], [Remarks], [CreatedByUserId], [ModifiedByUserId])
SELECT e.[Id], @day, '17:00', x.[CheckOut], x.[OvertimeMinutes], N'Month-end processing', x.[Request], @day,
       CASE WHEN x.[Request] = 'Rejected' THEN @userId END,
       CASE WHEN x.[Request] = 'Rejected' THEN @userName END,
       CASE WHEN x.[Request] = 'Rejected' THEN @today END,
       CASE WHEN x.[Request] = 'Rejected' THEN N'Not agreed beforehand.' END,
       @userId, @userId
FROM @example AS x
JOIN [hr].[Employee] AS e ON e.[EmployeeCode] = x.[Code] AND e.[CompanyId] = @company
WHERE x.[Request] IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM [att].[OvertimeRecord] AS o WHERE o.[EmployeeId] = e.[Id] AND o.[Date] = @day);

COMMIT TRANSACTION;

-- ---- Summary: what the screens should offer ----------------------------------------------------------
-- The same rule as the API and the clients, from the policy of each employee as it is now.
SELECT e.[EmployeeCode], CONCAT(e.[FirstName], N' ', e.[LastName]) AS [Employee], r.[Date], r.[CheckIn], r.[CheckOut],
       r.[OvertimeMinutes], ISNULL(o.[Status], '-') AS [Request], p.[Name] AS [Policy],
       CASE WHEN r.[CheckOut] IS NULL THEN 'Not checked out yet'
            WHEN r.[OvertimeMinutes] = 0 THEN 'No: no overtime recorded'
            WHEN o.[Id] IS NOT NULL THEN 'No: requested already'
            WHEN p.[IsEligible] = 0 THEN 'No: the policy pays no overtime'
            WHEN p.[ShowMissingRequest] = 0 THEN 'No: switched off in the policy'
            WHEN r.[OvertimeMinutes] < CASE WHEN p.[MinMinutes] > p.[PromptMinMinutes] THEN p.[MinMinutes] ELSE p.[PromptMinMinutes] END THEN 'No: too short'
            ELSE 'Yes' END AS [Request overtime button]
FROM [hr].[Employee] AS e
JOIN [att].[AttendanceRecord] AS r ON r.[EmployeeId] = e.[Id]
LEFT JOIN [att].[OvertimeRecord] AS o ON o.[EmployeeId] = e.[Id] AND o.[Date] = r.[Date]
OUTER APPLY (SELECT TOP (1) q.* FROM [pay].[OvertimePolicy] AS q
             WHERE q.[CompanyId] = @company AND (q.[EmploymentType] IS NULL OR q.[EmploymentType] = e.[EmploymentType])
               AND q.[JobGradeId] IS NULL AND q.[EffectiveFrom] <= r.[Date] AND (q.[EffectiveTo] IS NULL OR q.[EffectiveTo] >= r.[Date])
             ORDER BY CASE WHEN q.[EmploymentType] IS NULL THEN 1 ELSE 0 END, q.[EffectiveFrom] DESC) AS p
WHERE e.[CompanyId] = @company
ORDER BY r.[Date] DESC, e.[EmployeeCode];
GO
