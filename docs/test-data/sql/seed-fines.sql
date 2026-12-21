-- =================================================================================================
-- Fine sample data: ADDS fine types, one company rule and fines in every state, so the Fines screens, My Fines and
-- payroll have something to show. Nothing is deleted. What exists is kept (a type by code, the rule of a company, a fine by
-- employee and reason or by employee and day), so the script can be run again.
--
-- LOCAL DEVELOPMENT DATABASE ONLY. A human runs this (Claude Code is not allowed to), AFTER
-- seed-organization-employees.sql and seed-modules.sql (employees, attendance and salaries), with at least one active
-- user account (who decided the fines):
--   sqlcmd -S "(localdb)\MSSQLLocalDB" -d HR -E -b -i docs\test-data\sql\seed-fines.sql
--
-- All data is fictional. SAMPLE rules and approval numbers, not legal advice.
--
-- What it adds:
--   Types   UNIFORM and SAFETY (above the monthly limit: dropped), EQUIPMENT (carried over to later months), SMOKING (no
--           approval number, so payroll does not deduct it), PARKING (inactive). LATE, the attendance type, gets a sample
--           approval number when it has none: without one payroll would leave its fines out.
--   Rule    APEX Logistics (AHL): On from the 1st of last month, 1 free late day a month, staff fine limit 10% of basic.
--           The rule for every company is not touched (Off after a publish).
--   Fines   12 staff fines (Pending, Approved, Rejected, Waived) of the last 20 days, and the late fines of LAST month for
--           APEX Logistics, worked out from the attendance records as Staff Fines > Generate attendance fines does.
--
-- To try afterwards (docs/modules/fines.md):
--   * Staff Fines > Generate attendance fines, for this month: makes the late fines of this month as Pending.
--   * Process the payroll period of this month. EMP054: the equipment fine is 15% of basic and the limit 10%, so the rest is
--     due next month. EMP048: the same amounts, but the safety type drops the rest. EMP025: not deducted (no approval).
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

-- ---- Guards: the local HR database only ------------------------------------------------------------
IF DB_NAME() <> N'HR'
    THROW 50001, N'Run this script in the local HR database only.', 1;
IF ISNULL(CAST(SERVERPROPERTY('IsLocalDB') AS int), 0) <> 1
   AND ISNULL(CAST(SERVERPROPERTY('MachineName') AS nvarchar(128)), N'?') <> ISNULL(HOST_NAME(), N'')
    THROW 50002, N'This server is not on this machine. The script runs against a local development server only.', 1;

DECLARE @today date = CAST((SYSUTCDATETIME() AT TIME ZONE 'UTC') AT TIME ZONE 'Myanmar Standard Time' AS date);
DECLARE @lastMonthEnd date = EOMONTH(@today, -1);
DECLARE @lastMonthStart date = DATEADD(DAY, 1, EOMONTH(@today, -2));

DECLARE @company int = (SELECT [Id] FROM [org].[Company] WHERE [Code] = N'AHL');
IF @company IS NULL OR NOT EXISTS (SELECT 1 FROM [hr].[Employee] WHERE [EmployeeCode] = N'EMP054' AND [CompanyId] = @company)
    THROW 50003, N'The sample employees are missing. Run seed-organization-employees.sql and seed-modules.sql first.', 1;

-- Who decides: the active user of EMP009 (HR Officer) or EMP002 (Su Myat Noe), else the first active user.
DECLARE @userId int, @userName nvarchar(130), @userEmployee int;
SELECT TOP (1) @userId = u.[Id], @userName = u.[DisplayName], @userEmployee = u.[EmployeeId]
FROM [sec].[AppUser] AS u
LEFT JOIN [hr].[Employee] AS e ON e.[Id] = u.[EmployeeId]
WHERE u.[Status] = 'Active'
ORDER BY CASE e.[EmployeeCode] WHEN N'EMP009' THEN 0 WHEN N'EMP002' THEN 1 ELSE 2 END, u.[Id];
IF @userId IS NULL
    THROW 50004, N'No active user account exists. Create the first administrator (bootstrap-admin) first.', 1;

BEGIN TRANSACTION;

-- ---- 1. Fine types ----------------------------------------------------------------------------------
INSERT INTO [pay].[FineType]
    ([Code], [Name], [Kind], [DefaultAmount], [CarryOver], [ApprovalReference], [ApprovalDate], [Description], [Status], [CreatedByUserId], [ModifiedByUserId])
SELECT v.[Code], v.[Name], v.[Kind], v.[DefaultAmount], v.[CarryOver], v.[ApprovalReference],
       CASE WHEN v.[ApprovalReference] IS NOT NULL THEN DATEADD(MONTH, -2, @lastMonthStart) END,
       v.[Description], v.[Status], @userId, @userId
FROM (VALUES
    (N'LATE', N'Late fine', 'Attendance', CAST(NULL AS decimal(18, 2)), 0, N'SAMPLE-LD-001', N'Late arrivals, by the attendance rules.', 'Active'),
    (N'UNIFORM', N'Uniform and staff card', 'Manual', 5000, 0, N'SAMPLE-LD-002', N'No uniform or no staff card at work.', 'Active'),
    (N'EQUIPMENT', N'Lost or damaged equipment', 'Manual', NULL, 1, N'SAMPLE-LD-003', N'Company equipment lost or damaged by carelessness. The rest above the monthly limit is deducted in later months.', 'Active'),
    (N'SAFETY', N'Safety rule', 'Manual', 10000, 0, N'SAMPLE-LD-004', N'A safety rule was broken. The part above the monthly limit is dropped.', 'Active'),
    (N'SMOKING', N'Smoking in a no-smoking area', 'Manual', 10000, 0, NULL, N'No approval number yet, so payroll does not deduct it.', 'Active'),
    (N'PARKING', N'Parking', 'Manual', 3000, 0, NULL, N'Not used any more.', 'Inactive')
) AS v ([Code], [Name], [Kind], [DefaultAmount], [CarryOver], [ApprovalReference], [Description], [Status])
WHERE NOT EXISTS (SELECT 1 FROM [pay].[FineType] AS t WHERE t.[Code] = v.[Code] OR (v.[Kind] = 'Attendance' AND t.[Kind] = 'Attendance'));

UPDATE [pay].[FineType]
SET [ApprovalReference] = N'SAMPLE-LD-001', [ApprovalDate] = DATEADD(MONTH, -2, @lastMonthStart),
    [ModifiedAtUtc] = SYSUTCDATETIME(), [ModifiedByUserId] = @userId
WHERE [Kind] = 'Attendance' AND [ApprovalReference] IS NULL;
IF @@ROWCOUNT > 0 PRINT N'The attendance fine type got the sample approval number SAMPLE-LD-001.';

-- ---- 2. The rule of APEX Logistics (fixed amounts, so its fines never depend on the working days) -----------
IF NOT EXISTS (SELECT 1 FROM [pay].[FinePolicy] WHERE [CompanyId] = @company)
BEGIN
    INSERT INTO [pay].[FinePolicy] ([CompanyId], [Mode], [EffectiveFrom], [FreeOccurrences], [CapPercent], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@company, 'On', @lastMonthStart, 1, 10, @userId, @userId);

    INSERT INTO [pay].[FinePolicyTier] ([FinePolicyId], [FromMinutes], [Method], [Value])
    SELECT p.[Id], t.[FromMinutes], 'Fixed', t.[Value]
    FROM [pay].[FinePolicy] AS p
    CROSS JOIN (VALUES (1, 1000), (16, 2000), (31, 5000), (61, 10000)) AS t ([FromMinutes], [Value])
    WHERE p.[CompanyId] = @company;
END;

-- ---- 3. Staff fines ---------------------------------------------------------------------------------
-- An amount is fixed, or a percentage of the employee's current basic salary (rounded to 1,000).
INSERT INTO [pay].[Fine]
    ([EmployeeId], [FineTypeId], [Date], [Amount], [Reason], [Status], [DecidedByUserId], [DecidedByName], [DecidedOn], [DecisionReason], [CreatedByUserId], [ModifiedByUserId])
SELECT e.[Id], t.[Id], DATEADD(DAY, -v.[DaysAgo], @today), a.[Amount], v.[Reason], v.[Status],
       CASE WHEN v.[Status] <> 'Pending' THEN @userId END,
       CASE WHEN v.[Status] <> 'Pending' THEN @userName END,
       CASE WHEN v.[Status] <> 'Pending' THEN DATEADD(DAY, -v.[DaysAgo] + 1, @today) END,
       v.[DecisionReason], @userId, @userId
FROM (VALUES
    -- Waiting for a decision.
    (N'EMP015', N'UNIFORM',   3, 5000,  NULL, N'No staff card at the entrance, second time this month.', 'Pending', CAST(NULL AS nvarchar(200))),
    (N'EMP043', N'EQUIPMENT', 5, 30000, NULL, N'Access card lost.', 'Pending', NULL),
    (N'EMP046', N'SAFETY',    2, 10000, NULL, N'Fire exit blocked with boxes.', 'Pending', NULL),
    -- Approved: deducted by the next payroll period that is processed.
    (N'EMP022', N'UNIFORM',   8, 5000,  NULL, N'No uniform at the client meeting.', 'Approved', NULL),
    (N'EMP038', N'UNIFORM',   9, 5000,  NULL, N'No safety shoes and no staff card on duty.', 'Approved', NULL),
    (N'EMP040', N'SAFETY',    6, 20000, NULL, N'No safety helmet in the loading bay.', 'Approved', NULL),
    -- Above the limit of 10%: carried over (EQUIPMENT) or dropped (SAFETY).
    (N'EMP054', N'EQUIPMENT', 12, NULL, 15,   N'Barcode scanner dropped and broken.', 'Approved', NULL),
    (N'EMP048', N'SAFETY',    7, NULL,  15,   N'Drove the forklift without a licence.', 'Approved', NULL),
    -- Approved, but the type has no approval number: not deducted.
    (N'EMP025', N'SMOKING',   10, 10000, NULL, N'Smoked in the stairwell.', 'Approved', NULL),
    -- Never deducted.
    (N'EMP018', N'UNIFORM',   15, 5000,  NULL, N'No uniform on Monday.', 'Rejected', N'Worked at a client site that day.'),
    (N'EMP045', N'EQUIPMENT', 20, 40000, NULL, N'Company phone lost.', 'Waived', N'The phone was found the next day.'),
    (N'EMP031', N'SAFETY',    18, 10000, NULL, N'No visitor badge for a guest.', 'Waived', N'First time; a warning was given.')
) AS v ([EmployeeCode], [TypeCode], [DaysAgo], [FixedAmount], [PercentOfBasic], [Reason], [Status], [DecisionReason])
JOIN [hr].[Employee] AS e ON e.[EmployeeCode] = v.[EmployeeCode]
JOIN [pay].[FineType] AS t ON t.[Code] = v.[TypeCode] AND t.[Kind] = 'Manual'
OUTER APPLY (SELECT TOP (1) s.[BasicSalary] FROM [pay].[SalaryAssignment] AS s
             WHERE s.[EmployeeId] = e.[Id] AND s.[EffectiveFrom] <= @today ORDER BY s.[EffectiveFrom] DESC) AS b
CROSS APPLY (SELECT CAST(COALESCE(v.[FixedAmount], ROUND(b.[BasicSalary] * v.[PercentOfBasic] / 100, -3)) AS decimal(18, 2)) AS [Amount]) AS a
WHERE a.[Amount] > 0
  AND e.[JoiningDate] <= DATEADD(DAY, -v.[DaysAgo], @today)
  -- Nobody decides a fine of their own.
  AND (@userEmployee IS NULL OR e.[Id] <> @userEmployee)
  AND NOT EXISTS (SELECT 1 FROM [pay].[Fine] AS f WHERE f.[EmployeeId] = e.[Id] AND f.[Reason] = v.[Reason]);

-- ---- 4. Late fines of last month (the days and texts of FineGenerator in the API) --------------------------
-- Only for a rule that is On and has fixed amounts (the rule above, unless the company already had another).
WITH [Late] AS (
    SELECT r.[EmployeeId], r.[Date], r.[LateMinutes], p.[Id] AS [PolicyId], p.[FreeOccurrences],
           ROW_NUMBER() OVER (PARTITION BY r.[EmployeeId] ORDER BY r.[Date]) AS [Nr],
           ROW_NUMBER() OVER (PARTITION BY r.[EmployeeId] ORDER BY r.[Date] DESC) AS [NrFromLast]
    FROM [att].[AttendanceRecord] AS r
    JOIN [hr].[Employee] AS e ON e.[Id] = r.[EmployeeId]
    JOIN [pay].[FinePolicy] AS p ON p.[CompanyId] = e.[CompanyId]
    WHERE e.[CompanyId] = @company
      AND p.[Mode] = 'On' AND r.[Date] >= p.[EffectiveFrom]
      AND NOT EXISTS (SELECT 1 FROM [pay].[FinePolicyTier] AS x WHERE x.[FinePolicyId] = p.[Id] AND x.[Method] <> 'Fixed')
      AND r.[Date] BETWEEN @lastMonthStart AND @lastMonthEnd
      AND r.[LateMinutes] > 0 AND r.[Status] IN ('Late', 'Half Day')
      AND r.[Date] >= e.[JoiningDate] AND (e.[ExitDate] IS NULL OR r.[Date] <= e.[ExitDate])
      AND (@userEmployee IS NULL OR e.[Id] <> @userEmployee)
      -- Not on a holiday of the company, on a day the shift does not work, or on approved leave.
      AND NOT EXISTS (SELECT 1 FROM [att].[Holiday] AS h WHERE h.[Date] = r.[Date] AND (h.[CompanyId] IS NULL OR h.[CompanyId] = e.[CompanyId]))
      AND EXISTS (SELECT 1 FROM [att].[ShiftWorkDay] AS w
                  WHERE w.[ShiftId] = r.[ShiftId] AND w.[DayOfWeek] = DATEDIFF(DAY, '19000107', r.[Date]) % 7)
      AND NOT EXISTS (SELECT 1 FROM [lve].[LeaveApplication] AS l
                      WHERE l.[EmployeeId] = r.[EmployeeId] AND l.[Status] = 'Approved' AND r.[Date] BETWEEN l.[StartDate] AND l.[EndDate])
      -- An employee whose late fines of the month were already made is left alone.
      AND NOT EXISTS (SELECT 1 FROM [pay].[Fine] AS f
                      WHERE f.[EmployeeId] = r.[EmployeeId] AND f.[LateMinutes] IS NOT NULL AND f.[Date] BETWEEN @lastMonthStart AND @lastMonthEnd)
), [Tier] AS (
    SELECT [FinePolicyId], [FromMinutes], [Value],
           LEAD([FromMinutes]) OVER (PARTITION BY [FinePolicyId] ORDER BY [FromMinutes]) AS [NextFrom]
    FROM [pay].[FinePolicyTier]
), [Due] AS (
    SELECT l.[EmployeeId], l.[Date], l.[LateMinutes], t.[Value],
           CONCAT(t.[FromMinutes], CASE WHEN t.[NextFrom] IS NULL THEN N'+' ELSE CONCAT(NCHAR(8211), t.[NextFrom] - 1) END, N' min: ',
                  FORMAT(t.[Value], CASE WHEN t.[Value] = FLOOR(t.[Value]) THEN N'#,0' ELSE N'#,0.##' END, N'en-US')) AS [RuleText],
           -- The last late day of EMP040 is waived; the days after the 20th, and disputed ones, still wait for a decision.
           CASE WHEN e.[EmployeeCode] = N'EMP040' AND l.[NrFromLast] = 1 THEN 'Waived'
                WHEN DAY(l.[Date]) > 20
                  OR EXISTS (SELECT 1 FROM [att].[AttendanceAdjustment] AS a WHERE a.[EmployeeId] = l.[EmployeeId] AND a.[Date] = l.[Date] AND a.[Status] = 'Pending')
                THEN 'Pending' ELSE 'Approved' END AS [Status]
    FROM [Late] AS l
    JOIN [hr].[Employee] AS e ON e.[Id] = l.[EmployeeId]
    JOIN [Tier] AS t ON t.[FinePolicyId] = l.[PolicyId] AND l.[LateMinutes] >= t.[FromMinutes] AND (t.[NextFrom] IS NULL OR l.[LateMinutes] < t.[NextFrom])
    WHERE l.[Nr] > l.[FreeOccurrences] AND t.[Value] > 0
)
INSERT INTO [pay].[Fine]
    ([EmployeeId], [FineTypeId], [Date], [Amount], [LateMinutes], [RuleText], [Status], [DecidedByUserId], [DecidedByName], [DecidedOn], [DecisionReason], [CreatedByUserId], [ModifiedByUserId])
SELECT d.[EmployeeId], t.[Id], d.[Date], d.[Value], d.[LateMinutes], d.[RuleText], d.[Status],
       CASE WHEN d.[Status] <> 'Pending' THEN @userId END,
       CASE WHEN d.[Status] <> 'Pending' THEN @userName END,
       CASE WHEN d.[Status] <> 'Pending' THEN @lastMonthEnd END,
       CASE WHEN d.[Status] = 'Waived' THEN N'The staff bus broke down that day.' END,
       @userId, @userId
FROM [Due] AS d
CROSS JOIN (SELECT [Id] FROM [pay].[FineType] WHERE [Kind] = 'Attendance') AS t;

COMMIT TRANSACTION;

-- ---- Summary --------------------------------------------------------------------------------------
SELECT t.[Code], t.[Name], t.[Status], t.[ApprovalReference],
       COUNT(f.[Id]) AS [Fines],
       SUM(CASE WHEN f.[Status] = 'Pending' THEN 1 ELSE 0 END) AS [Pending],
       SUM(CASE WHEN f.[Status] = 'Approved' THEN 1 ELSE 0 END) AS [Approved],
       SUM(CASE WHEN f.[Status] = 'Rejected' THEN 1 ELSE 0 END) AS [Rejected],
       SUM(CASE WHEN f.[Status] = 'Waived' THEN 1 ELSE 0 END) AS [Waived]
FROM [pay].[FineType] AS t
LEFT JOIN [pay].[Fine] AS f ON f.[FineTypeId] = t.[Id]
GROUP BY t.[Code], t.[Name], t.[Status], t.[ApprovalReference]
ORDER BY t.[Code];
