-- =================================================================================================
-- Sandwich leave sample data: ADDS one demo company with six employees, one for each answer of the sandwich rule
-- (docs/modules/sandwich-leave.md). Nothing that exists is changed: the rule, the holiday, the employees and their leave belong
-- to the demo company only. The two leave types are new; leave types have no company, so every employee can choose them until
-- the sample data is removed. Running it again changes nothing; to get new dates, remove the data and run it again.
--
-- LOCAL DEVELOPMENT DATABASE ONLY. A human runs this (Claude Code is not allowed to), AFTER the schema with
-- lve.SandwichLeaveRule is published, with at least one job grade and one active user account:
--   sqlcmd -S "(localdb)\MSSQLLocalDB" -d HR -E -b -i docs\test-data\sql\seed-sandwich-leave.sql
--
-- TO REMOVE IT: set @remove to 1 below and run the script again. That deletes the demo company, its rule and holiday, the leave
-- and salaries of its employees and the two leave types. It stops, and deletes nothing, when something else points to them (a
-- user account, attendance, a payslip, leave of another company): remove that first.
--
-- All data is fictional. SAMPLE rule, not legal advice: statutory paid leave may not allow it.
--
-- What it adds (weekend Saturday and Sunday; "Friday" is the first one at least a week from today without a holiday nearby, and
-- the holiday of the demo company is on the Wednesday 12 days after it):
--   Rule of SWDEMO              holidays on, weekends on, leave of 5 working days or more stays paid
--   SW-AL Sandwich demo annual  follows the rule
--   SW-ML Sandwich demo medical does not
--
--   Employee            Leave                                         Result
--   SWX-001 Aung Aung   Friday and Monday, approved                   both unpaid
--   SWX-002 Mya Mya     Friday approved, Monday still to approve      approve it: both become unpaid
--   SWX-003 Ko Ko       the days before and after the holiday         Tuesday unpaid; Thursday kept paid, with a reason
--   SWX-004 Hla Hla     Wednesday to the next Tuesday, 5 days         paid: long leave
--   SWX-005 Zaw Zaw     Friday, and Monday morning only               paid: a half day is no side
--   SWX-006 Su Su       Friday SW-AL, Monday SW-ML                    paid: SW-ML does not follow the rule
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

DECLARE @company int = (SELECT [Id] FROM [org].[Company] WHERE [Code] = N'SWDEMO');

-- ---- Remove ---------------------------------------------------------------------------------------
IF @remove = 1
BEGIN
    BEGIN TRANSACTION;
    DELETE d FROM [lve].[LeaveUnpaidDay] AS d JOIN [lve].[LeaveApplication] AS a ON a.[Id] = d.[LeaveApplicationId]
        JOIN [hr].[Employee] AS e ON e.[Id] = a.[EmployeeId] WHERE e.[CompanyId] = @company;
    DELETE a FROM [lve].[LeaveApplication] AS a JOIN [hr].[Employee] AS e ON e.[Id] = a.[EmployeeId] WHERE e.[CompanyId] = @company;
    DELETE s FROM [pay].[SalaryAssignment] AS s JOIN [hr].[Employee] AS e ON e.[Id] = s.[EmployeeId] WHERE e.[CompanyId] = @company;
    DELETE FROM [hr].[Employee] WHERE [CompanyId] = @company; -- its employment history goes with it
    DELETE FROM [lve].[SandwichLeaveRule] WHERE [CompanyId] = @company;
    DELETE FROM [lve].[LeaveType] WHERE [Code] IN (N'SW-AL', N'SW-ML');
    DELETE FROM [att].[Holiday] WHERE [CompanyId] = @company;
    DELETE p FROM [org].[Position] AS p JOIN [org].[Department] AS d ON d.[Id] = p.[DepartmentId] WHERE d.[CompanyId] = @company;
    DELETE FROM [org].[Department] WHERE [CompanyId] = @company;
    DELETE FROM [org].[Branch] WHERE [CompanyId] = @company;
    DELETE FROM [org].[Company] WHERE [Id] = @company;
    COMMIT TRANSACTION;
    PRINT N'The sandwich leave sample data is removed.';
    RETURN;
END;

-- ---- Add (once: everything is added in one transaction) ----------------------------------------------
IF @company IS NULL
BEGIN
    DECLARE @today date = CAST((SYSUTCDATETIME() AT TIME ZONE 'UTC') AT TIME ZONE 'Myanmar Standard Time' AS date);

    -- 0 = Sunday ... 5 = Friday, whatever DATEFIRST is (1900-01-07 was a Sunday).
    DECLARE @friday date = (
        SELECT TOP (1) c.[Date]
        FROM (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9), (10), (11), (12), (13), (14), (15), (16), (17), (18), (19), (20), (21), (22), (23), (24), (25)) AS w ([N])
        CROSS APPLY (SELECT DATEADD(DAY, 7 + (5 - DATEDIFF(DAY, '19000107', @today) % 7 + 7) % 7 + 7 * w.[N], @today) AS [Date]) AS c
        WHERE NOT EXISTS (SELECT 1 FROM [att].[Holiday] AS h
                          WHERE h.[CompanyId] IS NULL AND h.[Date] BETWEEN DATEADD(DAY, -2, c.[Date]) AND DATEADD(DAY, 16, c.[Date]))
        ORDER BY c.[Date]);
    IF @friday IS NULL
        THROW 50003, N'No Friday without a holiday nearby was found in the next 26 weeks.', 1;
    DECLARE @holiday date = DATEADD(DAY, 12, @friday); -- a Wednesday

    DECLARE @grade int = (SELECT TOP (1) [Id] FROM [org].[JobGrade] WHERE [Status] = 'Active' ORDER BY [Level], [Id]);
    IF @grade IS NULL
        THROW 50004, N'No active job grade exists. Run seed-organization-employees.sql or add one first.', 1;

    DECLARE @userId int, @userName nvarchar(130);
    SELECT TOP (1) @userId = [Id], @userName = [DisplayName] FROM [sec].[AppUser] WHERE [Status] = 'Active' ORDER BY [Id];
    IF @userId IS NULL
        THROW 50005, N'No active user account exists. Create the first administrator (bootstrap-admin) first.', 1;

    BEGIN TRANSACTION;

    -- ---- 1. The demo company, its rule and its holiday ------------------------------------------------
    INSERT INTO [org].[Company] ([Code], [Name], [LegalName], [Industry], [Email], [Phone], [City], [Country], [FoundedDate], [CreatedByUserId], [ModifiedByUserId])
    VALUES (N'SWDEMO', N'Sandwich Demo Company', N'Sandwich Demo Company (sample data)', N'Sample data', N'info@swdemo.example', N'+95 1 555 0901', N'Yangon', N'Myanmar', '2026-01-01', @userId, @userId);
    SET @company = CAST(SCOPE_IDENTITY() AS int);

    INSERT INTO [org].[Branch] ([CompanyId], [Code], [Name], [Type], [City], [Country], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@company, N'SWDEMO-HQ', N'Sandwich Demo Office', 'Head Office', N'Yangon', N'Myanmar', @userId, @userId);
    DECLARE @branch int = CAST(SCOPE_IDENTITY() AS int);

    INSERT INTO [org].[Department] ([CompanyId], [BranchId], [Code], [Name], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@company, @branch, N'SWDEMO-OPS', N'Sandwich Demo Operations', @userId, @userId);
    DECLARE @department int = CAST(SCOPE_IDENTITY() AS int);

    INSERT INTO [org].[Position] ([DepartmentId], [JobGradeId], [Code], [Title], [Headcount], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@department, @grade, N'SWDEMO-POS', N'Sandwich Demo Officer', 6, @userId, @userId);
    DECLARE @position int = CAST(SCOPE_IDENTITY() AS int);

    INSERT INTO [lve].[SandwichLeaveRule] ([CompanyId], [HolidayEnabled], [WeekendEnabled], [ExemptFromDays], [EffectiveFrom], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@company, 1, 1, 5, '2026-01-01', @userId, @userId);

    INSERT INTO [att].[Holiday] ([Date], [Name], [Type], [CompanyId], [CreatedByUserId], [ModifiedByUserId])
    VALUES (@holiday, N'Sandwich demo holiday', 'Company', @company, @userId, @userId);

    -- ---- 2. The leave types: 15 days a year, without a policy ------------------------------------------
    INSERT INTO [lve].[LeaveType] ([Code], [Name], [Description], [DefaultDaysPerYear], [IsPaid], [MaxConsecutiveDays], [Color], [SandwichRule], [CreatedByUserId], [ModifiedByUserId])
    VALUES (N'SW-AL', N'Sandwich demo annual',  N'Sample data. Follows the sandwich rule.',         15, 1, 15, '#0ea5e9', 1, @userId, @userId),
           (N'SW-ML', N'Sandwich demo medical', N'Sample data. Does not follow the sandwich rule.', 15, 1, 15, '#f97316', 0, @userId, @userId);

    -- ---- 3. The employees -----------------------------------------------------------------------------
    INSERT INTO [hr].[Employee]
        ([EmployeeCode], [FirstName], [LastName], [Gender], [DateOfBirth], [MaritalStatus], [Nationality], [NationalId], [WorkEmail], [Phone],
         [AddressLine1], [AddressCity], [AddressCountry], [EmergencyContactName], [EmergencyContactRelationship], [EmergencyContactPhone],
         [CompanyId], [BranchId], [DepartmentId], [PositionId], [JobGradeId], [EmploymentType], [EmploymentStatus], [JoiningDate],
         [PaymentMethod], [CreatedByUserId], [ModifiedByUserId])
    SELECT x.[Code], x.[FirstName], x.[LastName], x.[Gender], '1995-01-01', 'Single', N'Myanmar', CONCAT(N'DEMO-', x.[Code]),
           CONCAT(LOWER(x.[Code]), N'@swdemo.example'), N'+95 9 000 000 000', N'Sample address', N'Yangon', N'Myanmar',
           N'Sample contact', 'Friend', N'+95 9 000 000 000',
           @company, @branch, @department, @position, @grade, 'Full-time', 'Active', '2026-01-05', 'Cash', @userId, @userId
    FROM (VALUES
        (N'SWX-001', N'Aung', N'Aung', 'Male'),
        (N'SWX-002', N'Mya',  N'Mya',  'Female'),
        (N'SWX-003', N'Ko',   N'Ko',   'Male'),
        (N'SWX-004', N'Hla',  N'Hla',  'Female'),
        (N'SWX-005', N'Zaw',  N'Zaw',  'Male'),
        (N'SWX-006', N'Su',   N'Su',   'Female')
    ) AS x ([Code], [FirstName], [LastName], [Gender]);

    INSERT INTO [hr].[EmploymentHistory] ([EmployeeId], [Date], [Type], [Title], [Details], [RecordedBy], [CreatedByUserId], [ModifiedByUserId])
    SELECT e.[Id], e.[JoiningDate], 'Joined', N'Joined as Sandwich Demo Officer', N'Sample data for the sandwich rule.', @userName, @userId, @userId
    FROM [hr].[Employee] AS e
    WHERE e.[CompanyId] = @company;

    -- A basic salary, so a payroll run shows the deduction. Left out when the sample structure STAFF does not exist.
    INSERT INTO [pay].[SalaryAssignment] ([EmployeeId], [SalaryStructureId], [BasicSalary], [EffectiveFrom], [Remarks], [CreatedByUserId], [ModifiedByUserId])
    SELECT e.[Id], s.[Id], 440000, e.[JoiningDate], N'Sample salary', @userId, @userId
    FROM [hr].[Employee] AS e
    JOIN [pay].[SalaryStructure] AS s ON s.[Code] = N'STAFF'
    WHERE e.[CompanyId] = @company;

    -- ---- 4. The leave. The days after the Friday: -2 Wednesday, 3 Monday, 4 Tuesday, 11 Tuesday, 13 Thursday ----
    DECLARE @leave TABLE
    (
        [Code] nvarchar(12), [Type] nvarchar(20), [FromDay] int, [ToDay] int, [Days] decimal(4, 1), [HalfDay] bit,
        [Status] varchar(30), [Outcome] varchar(30) NULL, [No] int IDENTITY (1, 1)
    );
    INSERT INTO @leave ([Code], [Type], [FromDay], [ToDay], [Days], [HalfDay], [Status], [Outcome]) VALUES
        (N'SWX-001', N'SW-AL',  0,  0, 1,   0, 'Approved',  'Unpaid'),
        (N'SWX-001', N'SW-AL',  3,  3, 1,   0, 'Approved',  'Unpaid'),
        (N'SWX-002', N'SW-AL',  0,  0, 1,   0, 'Approved',  NULL),
        (N'SWX-002', N'SW-AL',  3,  3, 1,   0, 'Submitted', NULL),
        (N'SWX-003', N'SW-AL', 11, 11, 1,   0, 'Approved',  'Unpaid'),
        (N'SWX-003', N'SW-AL', 13, 13, 1,   0, 'Approved',  'Waived'),
        (N'SWX-004', N'SW-AL', -2,  4, 5,   0, 'Approved',  NULL),
        (N'SWX-005', N'SW-AL',  0,  0, 1,   0, 'Approved',  NULL),
        (N'SWX-005', N'SW-AL',  3,  3, 0.5, 1, 'Approved',  NULL),
        (N'SWX-006', N'SW-AL',  0,  0, 1,   0, 'Approved',  NULL),
        (N'SWX-006', N'SW-ML',  3,  3, 1,   0, 'Approved',  NULL);

    -- Application numbers from the sequence of the API, above every number in use.
    DECLARE @used int = ISNULL((SELECT MAX(TRY_CAST(SUBSTRING([ApplicationNo], 9, 12) AS int)) FROM [lve].[LeaveApplication]), 0);
    DECLARE @no int, @row int = 1;
    DECLARE @number TABLE ([No] int PRIMARY KEY, [ApplicationNo] nvarchar(20));
    WHILE @row <= (SELECT COUNT(*) FROM @leave)
    BEGIN
        SET @no = NEXT VALUE FOR [lve].[LeaveApplicationNoSeq];
        IF @no <= @used
            CONTINUE;
        INSERT INTO @number VALUES (@row, CONCAT(N'LV-', YEAR(@today), N'-', CASE WHEN @no < 10000 THEN RIGHT(CONCAT(N'000', @no), 4) ELSE CAST(@no AS nvarchar(10)) END));
        SET @row += 1;
    END;

    INSERT INTO [lve].[LeaveApplication]
        ([ApplicationNo], [EmployeeId], [LeaveTypeId], [StartDate], [EndDate], [Days], [HalfDay], [HalfDayPeriod], [Reason], [Status], [AppliedOn],
         [ActionedByUserId], [ActionedByName], [ActionedOn], [ApproverRemarks], [CreatedByUserId], [ModifiedByUserId])
    SELECT n.[ApplicationNo], e.[Id], t.[Id], DATEADD(DAY, x.[FromDay], @friday), DATEADD(DAY, x.[ToDay], @friday), x.[Days], x.[HalfDay],
           CASE WHEN x.[HalfDay] = 1 THEN 'Morning' END, N'Family visit', x.[Status], @today,
           CASE WHEN x.[Status] = 'Approved' THEN @userId END,
           CASE WHEN x.[Status] = 'Approved' THEN @userName END,
           CASE WHEN x.[Status] = 'Approved' THEN @today END,
           CASE WHEN x.[Status] = 'Approved' THEN N'Approved.' END,
           @userId, @userId
    FROM @leave AS x
    JOIN @number AS n ON n.[No] = x.[No]
    JOIN [hr].[Employee] AS e ON e.[EmployeeCode] = x.[Code] AND e.[CompanyId] = @company
    JOIN [lve].[LeaveType] AS t ON t.[Code] = x.[Type];

    -- The days the rule found, as the API stores them on approval.
    INSERT INTO [lve].[LeaveUnpaidDay]
        ([LeaveApplicationId], [Date], [Outcome], [Reason], [WaivedByUserId], [WaivedByName], [WaivedOn], [CreatedByUserId], [ModifiedByUserId])
    SELECT a.[Id], a.[StartDate], x.[Outcome],
           CASE WHEN x.[Outcome] = 'Waived' THEN N'Family emergency' END,
           CASE WHEN x.[Outcome] = 'Waived' THEN @userId END,
           CASE WHEN x.[Outcome] = 'Waived' THEN @userName END,
           CASE WHEN x.[Outcome] = 'Waived' THEN @today END,
           @userId, @userId
    FROM @leave AS x
    JOIN @number AS n ON n.[No] = x.[No]
    JOIN [lve].[LeaveApplication] AS a ON a.[ApplicationNo] = n.[ApplicationNo]
    WHERE x.[Outcome] IS NOT NULL;

    COMMIT TRANSACTION;
END
ELSE
    PRINT N'The sandwich leave sample data is there already; nothing was added.';

-- ---- Summary: what the screens should show -----------------------------------------------------------
SELECT e.[EmployeeCode], CONCAT(e.[FirstName], N' ', e.[LastName]) AS [Employee], a.[ApplicationNo], t.[Code] AS [Type],
       a.[StartDate], a.[EndDate], a.[Days], a.[Status], ISNULL(d.[Outcome], '-') AS [Sandwich rule],
       CASE WHEN a.[Status] = 'Submitted' THEN N'Approve it: this day and the Friday before become unpaid'
            WHEN d.[Outcome] = 'Unpaid' THEN N'Deducted by the payroll of the month'
            WHEN d.[Outcome] = 'Waived' THEN CONCAT(N'Kept paid: ', d.[Reason])
            ELSE N'Paid' END AS [Result]
FROM [hr].[Employee] AS e
JOIN [lve].[LeaveApplication] AS a ON a.[EmployeeId] = e.[Id]
JOIN [lve].[LeaveType] AS t ON t.[Id] = a.[LeaveTypeId]
LEFT JOIN [lve].[LeaveUnpaidDay] AS d ON d.[LeaveApplicationId] = a.[Id]
WHERE e.[CompanyId] = @company
ORDER BY e.[EmployeeCode], a.[StartDate];
GO
