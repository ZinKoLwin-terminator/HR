-- =================================================================================================
-- Announcement sample data: ADDS 10 fictional announcements (every status, category, priority and audience kind)
-- with audiences and a few read / acknowledged receipts. Nothing is deleted or changed: an announcement whose title
-- already exists is skipped, so the script can be run again.
--
-- LOCAL DEVELOPMENT DATABASE ONLY. A human runs this (Claude Code is not allowed to), AFTER
-- seed-organization-employees.sql (companies, branches, departments, employees by code) and with at least one
-- sec.AppUser (the publisher):
--   sqlcmd -S "(localdb)\MSSQLLocalDB" -d HR -E -b -i docs\test-data\sql\seed-announcements.sql
--
-- Publisher: the active user of EMP009 (HR Officer) or EMP002 (Su Myat Noe), else the first active user.
-- Receipts: only for users that exist (the publisher and the user of EMP005); none when there is no such user.
-- Times are relative to the moment the script runs. All data is fictional. Files (ann.Attachment) are not loaded.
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

DECLARE @now datetime2(3) = SYSUTCDATETIME();

-- ---- Lookups ------------------------------------------------------------------------------------------
-- The sample organization (AHT) is used when it exists; otherwise the YN Group organization (YN-HO, YN-ADM) stands in.
-- A target that exists in neither (Mandalay branch, Engineering) is NULL, and its announcement is skipped.
DECLARE @company int = (SELECT TOP (1) [Id] FROM [org].[Company] WHERE [Code] IN (N'AHT', N'YN') ORDER BY CASE WHEN [Code] = N'AHT' THEN 0 ELSE 1 END);
DECLARE @branchYgn int = (SELECT TOP (1) [Id] FROM [org].[Branch] WHERE [Code] IN (N'YGN-HQ', N'YN-HO') AND [CompanyId] = @company ORDER BY CASE WHEN [Code] = N'YGN-HQ' THEN 0 ELSE 1 END);
DECLARE @branchMdy int = (SELECT [Id] FROM [org].[Branch] WHERE [Code] = N'MDY-BR' AND [CompanyId] = @company);
DECLARE @deptHr int = (SELECT TOP (1) [Id] FROM [org].[Department] WHERE [Code] IN (N'HR', N'YN-ADM') AND [CompanyId] = @company ORDER BY CASE WHEN [Code] = N'HR' THEN 0 ELSE 1 END);
DECLARE @deptFin int = (SELECT TOP (1) [Id] FROM [org].[Department] WHERE [Code] IN (N'FIN', N'YN-ADM') AND [CompanyId] = @company ORDER BY CASE WHEN [Code] = N'FIN' THEN 0 ELSE 1 END);
DECLARE @deptEng int = (SELECT TOP (1) [Id] FROM [org].[Department] WHERE [Code] = N'ENG' AND [CompanyId] = @company);
DECLARE @empDaniel int = (SELECT TOP (1) [Id] FROM [hr].[Employee] WHERE [EmployeeCode] IN (N'EMP005', N'YN00006') ORDER BY CASE WHEN [EmployeeCode] = N'EMP005' THEN 0 ELSE 1 END);

IF @company IS NULL OR @branchYgn IS NULL OR @deptHr IS NULL OR @deptFin IS NULL OR @empDaniel IS NULL
    THROW 50003, N'No organization or employees found. Load the sample (seed-organization-employees.sql) or the YN Group data first.', 1;

DECLARE @pubUser int, @pubName nvarchar(130);
SELECT TOP (1) @pubUser = u.[Id], @pubName = u.[DisplayName]
FROM [sec].[AppUser] u
LEFT JOIN [hr].[Employee] e ON e.[Id] = u.[EmployeeId]
WHERE u.[Status] = 'Active'
ORDER BY CASE WHEN e.[EmployeeCode] IN (N'EMP009', N'APEX-006') THEN 0 WHEN e.[EmployeeCode] = N'EMP002' THEN 1 ELSE 2 END, u.[Id];
IF @pubUser IS NULL
    THROW 50004, N'No active user account exists. Create the first administrator (bootstrap-admin) first.', 1;

DECLARE @danielUser int = (SELECT TOP (1) [Id] FROM [sec].[AppUser] WHERE [EmployeeId] = @empDaniel AND [Status] = 'Active');

-- ---- The announcements ------------------------------------------------------------------------------------
-- Audience: 'ALL' = AppliesToAll; otherwise Kind:Id list of C(ompany), B(ranch), D(epartment), E(mployee).
DECLARE @items TABLE (
    [Seq] int, [Title] nvarchar(120), [Summary] nvarchar(300), [Body] nvarchar(max), [Category] varchar(30),
    [Priority] varchar(30), [IsPinned] bit, [RequiresAck] bit, [AppliesToAll] bit, [Status] varchar(30),
    [PublishAtUtc] datetime2(3), [ExpiresAtUtc] datetime2(3), [AudKind] char(1), [AudId] int);

INSERT INTO @items VALUES
(1, N'Attendance and Leave Policy 2027',
    N'The updated attendance and leave policy starts on 1 January 2027. Please read it and confirm.',
    N'Dear colleagues,' + CHAR(10) + CHAR(10)
    + N'The updated Attendance and Leave Policy takes effect on 1 January 2027. The main changes are:' + CHAR(10)
    + N'1. The grace period for late arrival is 10 minutes, after which a late fine rule applies.' + CHAR(10)
    + N'2. Annual leave requests of 3 days or more must be submitted at least 7 days in advance.' + CHAR(10)
    + N'3. Casual leave cannot be combined with annual leave.' + CHAR(10) + CHAR(10)
    + N'Please read the full policy on the HR portal and press Acknowledge once you have understood it.' + CHAR(10) + CHAR(10)
    + N'Human Resources',
    'Policy', 'Important', 1, 1, 1, 'Published', DATEADD(DAY, -6, @now), DATEADD(DAY, 60, @now), NULL, NULL),

(2, N'Thingyan Water Festival holiday schedule',
    N'The office is closed from 13 to 16 April 2027 and reopens on Monday, 19 April.',
    N'The Thingyan Water Festival holiday runs from Tuesday 13 April to Friday 16 April 2027. The office reopens on Monday 19 April 2027.' + CHAR(10) + CHAR(10)
    + N'Teams that must keep a service running (Operations, IT support) will receive their duty roster from their manager by 5 April. '
    + N'Duty on a public holiday is paid as overtime on a holiday.' + CHAR(10) + CHAR(10) + N'Happy Thingyan!',
    'Holiday', 'Normal', 0, 0, 1, 'Published', DATEADD(DAY, -3, @now), DATEADD(DAY, 120, @now), NULL, NULL),

(3, N'Fire evacuation drill, Yangon Head Office',
    N'A fire evacuation drill takes place this Friday at 10:00. Everyone in the building must take part.',
    N'A fire evacuation drill will be held at Yangon Head Office this Friday at 10:00.' + CHAR(10) + CHAR(10)
    + N'- Leave your desk immediately when the alarm sounds. Do not use the lifts.' + CHAR(10)
    + N'- Gather at the car park, floor wardens will count each team.' + CHAR(10)
    + N'- Return to your desk only when the warden gives the all-clear.' + CHAR(10) + CHAR(10)
    + N'Please press Acknowledge to confirm that you know the assembly point.',
    'Safety', 'Urgent', 1, 1, 0, 'Published', DATEADD(HOUR, -5, @now), DATEADD(DAY, 4, @now), 'B', @branchYgn),

(4, N'Monthly payroll cut-off reminder',
    N'Overtime, leave and fine entries for the month must be final by the 25th, 17:00.',
    N'Payroll is processed on the 26th. Please make sure that all attendance adjustments, overtime entries and leave approvals '
    + N'of the month are approved by the 25th, 17:00. Entries after the cut-off are paid in the next month.',
    'General', 'Normal', 0, 0, 0, 'Published', DATEADD(DAY, -10, @now), NULL, 'D', @deptFin),

(5, N'Performance review conversations start next week',
    N'Managers of the Engineering department: please book a 30-minute conversation with each team member.',
    N'The mid-year KPI review period opens next Monday. Managers: open each scorecard, finish the self-assessment review and '
    + N'book a 30-minute conversation with every team member before the end of the period. Guidance notes are on the HR portal.',
    'General', 'Important', 0, 0, 0, 'Published', DATEADD(DAY, -2, @now), DATEADD(DAY, 21, @now), 'D', @deptEng),

(6, N'Mandalay Branch: new parking rules',
    N'From next month, staff parking at the Mandalay Branch needs a parking tag.',
    N'To keep the entrance free, vehicles at the Mandalay Branch need a parking tag from next month. '
    + N'Collect your tag from the front desk with your staff card.',
    'General', 'Normal', 0, 0, 0, 'Published', DATEADD(DAY, -20, @now), DATEADD(DAY, -1, @now), 'B', @branchMdy),

(7, N'Year-end staff dinner',
    N'Save the date: the annual staff dinner is on Saturday, 26 December at 18:00.',
    N'We invite all colleagues and their partners to the annual staff dinner, Saturday 26 December, 18:00. '
    + N'Registration opens on the HR portal soon. Dress code: smart casual.',
    'Event', 'Normal', 0, 0, 1, 'Scheduled', DATEADD(DAY, 3, @now), DATEADD(DAY, 10, @now), NULL, NULL),

(8, N'Office relocation of the HR team (draft)',
    N'The HR team moves to the 3rd floor in January. Details are still being confirmed.',
    N'The HR team will move to the 3rd floor of the Yangon Head Office in January. The exact date, the new seating plan and '
    + N'the temporary front-desk arrangement are still being confirmed. This draft is not visible to employees.',
    'General', 'Normal', 0, 0, 0, 'Draft', NULL, NULL, 'D', @deptHr),

(9, N'Old dress code notice (withdrawn)',
    N'This notice was replaced by the Attendance and Leave Policy 2027 and has been withdrawn.',
    N'The earlier notice about the dress code on Fridays was published by mistake and replaced. Please ignore it.',
    'Policy', 'Normal', 0, 0, 1, 'Withdrawn', DATEADD(DAY, -15, @now), NULL, NULL, NULL),

(10, N'Probation review meeting',
    N'Please meet your manager and HR on Thursday at 14:00 for your probation review.',
    N'Your probation review meeting is on Thursday at 14:00 in the HR meeting room. Please bring your self-assessment notes. '
    + N'This message is only for you.',
    'General', 'Important', 0, 1, 0, 'Published', DATEADD(HOUR, -20, @now), DATEADD(DAY, 7, @now), 'E', @empDaniel);

-- ---- Insert, in one transaction ---------------------------------------------------------------------------
BEGIN TRANSACTION;

DECLARE @ids TABLE ([Seq] int, [Id] int);

MERGE [ann].[Announcement] AS target
USING (
    SELECT i.* FROM @items i
    WHERE NOT EXISTS (SELECT 1 FROM [ann].[Announcement] a WHERE a.[Title] = i.[Title])
      AND (i.[AppliesToAll] = 1 OR i.[AudId] IS NOT NULL)
) AS src ON 1 = 0
WHEN NOT MATCHED THEN
    INSERT ([Title], [Summary], [Body], [Category], [Priority], [IsPinned], [RequiresAck], [AppliesToAll], [Status],
            [PublishAtUtc], [ExpiresAtUtc], [PublishedByUserId], [PublishedByName],
            [CreatedAtUtc], [CreatedByUserId], [ModifiedAtUtc], [ModifiedByUserId])
    VALUES (src.[Title], src.[Summary], src.[Body], src.[Category], src.[Priority], src.[IsPinned], src.[RequiresAck],
            src.[AppliesToAll], src.[Status], src.[PublishAtUtc], src.[ExpiresAtUtc],
            CASE WHEN src.[Status] = 'Draft' THEN NULL ELSE @pubUser END,
            CASE WHEN src.[Status] = 'Draft' THEN NULL ELSE @pubName END,
            ISNULL(DATEADD(DAY, -1, src.[PublishAtUtc]), @now), @pubUser, @now, @pubUser)
OUTPUT src.[Seq], inserted.[Id] INTO @ids;

INSERT INTO [ann].[Audience] ([AnnouncementId], [CompanyId], [BranchId], [DepartmentId], [EmployeeId])
SELECT x.[Id],
       CASE WHEN i.[AudKind] = 'C' THEN i.[AudId] END,
       CASE WHEN i.[AudKind] = 'B' THEN i.[AudId] END,
       CASE WHEN i.[AudKind] = 'D' THEN i.[AudId] END,
       CASE WHEN i.[AudKind] = 'E' THEN i.[AudId] END
FROM @ids x JOIN @items i ON i.[Seq] = x.[Seq]
WHERE i.[AppliesToAll] = 0 AND i.[AudKind] IS NOT NULL;

-- Receipts: the publisher read #1 and #2 and acknowledged #1; the user of EMP005 read #3 and #10 and acknowledged #10.
INSERT INTO [ann].[Receipt] ([AnnouncementId], [UserId], [ReadAtUtc], [AcknowledgedAtUtc])
SELECT x.[Id], r.[UserId], DATEADD(HOUR, -r.[HoursAgo], @now),
       CASE WHEN r.[Ack] = 1 THEN DATEADD(HOUR, -r.[HoursAgo] + 1, @now) END
FROM @ids x
JOIN (VALUES (1, @pubUser, 100, 1), (2, @pubUser, 60, 0), (3, @danielUser, 3, 0), (10, @danielUser, 10, 1)) AS r([Seq], [UserId], [HoursAgo], [Ack])
    ON r.[Seq] = x.[Seq]
WHERE r.[UserId] IS NOT NULL;

COMMIT TRANSACTION;

SELECT [Id], [Title], [Category], [Priority], [Status], [AppliesToAll], [PublishAtUtc], [ExpiresAtUtc]
FROM [ann].[Announcement] ORDER BY [Id];
