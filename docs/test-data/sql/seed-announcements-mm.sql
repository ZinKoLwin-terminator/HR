-- =================================================================================================
-- Announcement sample data in MYANMAR (Unicode): ADDS 6 fictional announcements with audiences. Nothing is deleted
-- or changed: an announcement whose title already exists is skipped, so the script can be run again. It works on its
-- own and together with seed-announcements.sql (English); different titles.
--
-- LOCAL DEVELOPMENT DATABASE ONLY. A human runs this (Claude Code is not allowed to), AFTER
-- seed-organization-employees.sql, with at least one active sec.AppUser (the publisher).
-- This file is UTF-8 with a byte order mark: run it with the code page switch, or the Myanmar text turns into "?":
--   sqlcmd -S "(localdb)\MSSQLLocalDB" -d HR -E -b -f 65001 -i docs\test-data\sql\seed-announcements-mm.sql
--
-- Publisher: the active user of EMP009 (HR Officer) or EMP002 (Su Myat Noe), else the first active user.
-- Times are relative to the moment the script runs. All data is fictional. Files are not loaded.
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
DECLARE @company int = (SELECT TOP (1) [Id] FROM [org].[Company] WHERE [Code] IN (N'AHT', N'YN') ORDER BY CASE WHEN [Code] = N'AHT' THEN 0 ELSE 1 END);
DECLARE @branchYgn int = (SELECT TOP (1) [Id] FROM [org].[Branch] WHERE [Code] IN (N'YGN-HQ', N'YN-HO') AND [CompanyId] = @company ORDER BY CASE WHEN [Code] = N'YGN-HQ' THEN 0 ELSE 1 END);
DECLARE @deptHr int = (SELECT TOP (1) [Id] FROM [org].[Department] WHERE [Code] IN (N'HR', N'YN-ADM') AND [CompanyId] = @company ORDER BY CASE WHEN [Code] = N'HR' THEN 0 ELSE 1 END);
DECLARE @deptFin int = (SELECT TOP (1) [Id] FROM [org].[Department] WHERE [Code] IN (N'FIN', N'YN-ADM') AND [CompanyId] = @company ORDER BY CASE WHEN [Code] = N'FIN' THEN 0 ELSE 1 END);

IF @company IS NULL OR @branchYgn IS NULL OR @deptHr IS NULL OR @deptFin IS NULL
    THROW 50003, N'No organization found. Load the sample (seed-organization-employees.sql) or the YN Group data first.', 1;

DECLARE @pubUser int, @pubName nvarchar(130);
SELECT TOP (1) @pubUser = u.[Id], @pubName = u.[DisplayName]
FROM [sec].[AppUser] u
LEFT JOIN [hr].[Employee] e ON e.[Id] = u.[EmployeeId]
WHERE u.[Status] = 'Active'
ORDER BY CASE WHEN e.[EmployeeCode] IN (N'EMP009', N'APEX-006') THEN 0 WHEN e.[EmployeeCode] = N'EMP002' THEN 1 ELSE 2 END, u.[Id];
IF @pubUser IS NULL
    THROW 50004, N'No active user account exists. Create the first administrator (bootstrap-admin) first.', 1;

-- ---- The announcements ------------------------------------------------------------------------------------
-- Audience: AppliesToAll = 1 for everybody; otherwise one target: B(ranch) or D(epartment).
DECLARE @items TABLE (
    [Seq] int, [Title] nvarchar(120), [Summary] nvarchar(300), [Body] nvarchar(max), [Category] varchar(30),
    [Priority] varchar(30), [IsPinned] bit, [RequiresAck] bit, [AppliesToAll] bit, [Status] varchar(30),
    [PublishAtUtc] datetime2(3), [ExpiresAtUtc] datetime2(3), [AudKind] char(1), [AudId] int);

INSERT INTO @items VALUES
(1, N'တက်ရောက်မှုနှင့် ခွင့်မူဝါဒ ၂၀၂၇ ခုနှစ်',
    N'ပြင်ဆင်ထားသော တက်ရောက်မှုနှင့် ခွင့်မူဝါဒကို ၂၀၂၇ ခုနှစ် ဇန်နဝါရီ ၁ ရက်မှ စတင်အသုံးပြုမည်။ ဖတ်ရှုပြီး အတည်ပြုပေးပါ။',
    N'ဝန်ထမ်းမိတ်ဆွေများ ခင်ဗျာ၊' + CHAR(10) + CHAR(10)
    + N'ပြင်ဆင်ထားသော တက်ရောက်မှုနှင့် ခွင့်မူဝါဒကို ၂၀၂၇ ခုနှစ် ဇန်နဝါရီ ၁ ရက်မှ စတင်အသုံးပြုပါမည်။ အဓိကပြောင်းလဲချက်များမှာ -' + CHAR(10)
    + N'၁။ နောက်ကျခွင့်ပေးချိန်သည် ၁၀ မိနစ်ဖြစ်ပြီး ထို့နောက်တွင် နောက်ကျဒဏ်ကြေးစည်းမျဉ်း သက်ရောက်မည်။' + CHAR(10)
    + N'၂။ ရက် ၃ ရက်နှင့်အထက် နှစ်ပတ်လည်ခွင့်ကို အနည်းဆုံး ၇ ရက်ကြိုတင်၍ တင်ရမည်။' + CHAR(10)
    + N'၃။ ပုံမှန်ခွင့် (Casual leave) ကို နှစ်ပတ်လည်ခွင့်နှင့် ပေါင်း၍ မယူရပါ။' + CHAR(10) + CHAR(10)
    + N'မူဝါဒအပြည့်အစုံကို HR portal တွင် ဖတ်ရှုပြီး နားလည်ပါက "အတည်ပြုသည်" ကို နှိပ်ပေးပါ။' + CHAR(10) + CHAR(10)
    + N'လူ့စွမ်းအားအရင်းအမြစ်ဌာန',
    'Policy', 'Important', 1, 1, 1, 'Published', DATEADD(DAY, -5, @now), DATEADD(DAY, 60, @now), NULL, NULL),

(2, N'သင်္ကြန်အားလပ်ရက် အစီအစဉ်',
    N'ရုံးကို ၂၀၂၇ ခုနှစ် ဧပြီ ၁၃ ရက်မှ ၁၆ ရက်အထိ ပိတ်ပြီး ဧပြီ ၁၉ ရက် (တနင်္လာနေ့) တွင် ပြန်ဖွင့်မည်။',
    N'မြန်မာ့သင်္ကြန်အားလပ်ရက်ကို ၂၀၂၇ ခုနှစ် ဧပြီ ၁၃ ရက် (အင်္ဂါ) မှ ဧပြီ ၁၆ ရက် (သောကြာ) အထိ ပိတ်ပါမည်။ ရုံးကို ဧပြီ ၁၉ ရက် (တနင်္လာ) တွင် ပြန်ဖွင့်ပါမည်။' + CHAR(10) + CHAR(10)
    + N'ဝန်ဆောင်မှုများ ဆက်လက်လည်ပတ်ရမည့် အဖွဲ့များ (လုပ်ငန်းလည်ပတ်ရေး၊ IT support) သည် တာဝန်ကျဇယားကို ဧပြီ ၅ ရက်ထိ မန်နေဂျာထံမှ ရရှိပါမည်။ '
    + N'အားလပ်ရက်တွင် တာဝန်ထမ်းဆောင်ပါက အားလပ်ရက် အချိန်ပိုနှုန်းဖြင့် ပေးချေပါမည်။' + CHAR(10) + CHAR(10)
    + N'ပျော်ရွှင်စရာ သင်္ကြန်ဖြစ်ပါစေ။',
    'Holiday', 'Normal', 0, 0, 1, 'Published', DATEADD(DAY, -2, @now), DATEADD(DAY, 120, @now), NULL, NULL),

(3, N'မီးဘေးလွတ်မြောက်ရေး လေ့ကျင့်ခန်း (ရန်ကုန်ရုံးချုပ်)',
    N'ဤသောကြာနေ့ နံနက် ၁၀ နာရီတွင် မီးဘေးလွတ်မြောက်ရေး လေ့ကျင့်ခန်း ကျင်းပမည်။ အဆောက်အအုံအတွင်းရှိသူအားလုံး ပါဝင်ရမည်။',
    N'ရန်ကုန်ရုံးချုပ်တွင် ဤသောကြာနေ့ နံနက် ၁၀ နာရီ၌ မီးဘေးလွတ်မြောက်ရေး လေ့ကျင့်ခန်း ကျင်းပပါမည်။' + CHAR(10) + CHAR(10)
    + N'- အချက်ပေးသံမြည်လျှင် ထိုင်ခုံမှ ချက်ချင်းထွက်ပါ။ ဓာတ်လှေကား မသုံးပါနှင့်။' + CHAR(10)
    + N'- ကားပါကင်နေရာတွင် စုဝေးပါ။ အလွှာတာဝန်ခံများက အဖွဲ့အလိုက် ရေတွက်ပါမည်။' + CHAR(10)
    + N'- လုံခြုံကြောင်း တာဝန်ခံက ကြေညာမှသာ ရုံးခန်းသို့ ပြန်ဝင်ပါ။' + CHAR(10) + CHAR(10)
    + N'စုဝေးရာနေရာကို သိရှိကြောင်း "အတည်ပြုသည်" ကို နှိပ်၍ အတည်ပြုပေးပါ။',
    'Safety', 'Urgent', 1, 1, 0, 'Published', DATEADD(HOUR, -4, @now), DATEADD(DAY, 4, @now), 'B', @branchYgn),

(4, N'လစာတွက်ချက်ရေး နောက်ဆုံးရက် သတိပေးချက်',
    N'လအတွက် အချိန်ပို၊ ခွင့်နှင့် ဒဏ်ကြေးမှတ်တမ်းများကို ၂၅ ရက်၊ ညနေ ၅ နာရီထိ အပြီးသတ်ရမည်။',
    N'လစာကို ၂၆ ရက်နေ့တွင် တွက်ချက်ပါမည်။ လအတွင်း တက်ရောက်မှုပြင်ဆင်ချက်များ၊ အချိန်ပိုမှတ်တမ်းများနှင့် ခွင့်အတည်ပြုချက်အားလုံးကို '
    + N'၂၅ ရက်၊ ညနေ ၅ နာရီမတိုင်မီ အတည်ပြုပေးပါ။ ထိုအချိန်ကျော်လွန်သော မှတ်တမ်းများကို နောက်လတွင် ပေးချေပါမည်။',
    'General', 'Normal', 0, 0, 0, 'Published', DATEADD(DAY, -9, @now), NULL, 'D', @deptFin),

(5, N'နှစ်ကုန် ဝန်ထမ်းညစာစားပွဲ',
    N'နှစ်စဉ်ကျင်းပသော ဝန်ထမ်းညစာစားပွဲကို ဒီဇင်ဘာ ၂၆ ရက် (စနေ) ညနေ ၆ နာရီတွင် ကျင်းပမည်။',
    N'ဝန်ထမ်းအားလုံးနှင့် မိသားစုဝင်များကို နှစ်စဉ်ကျင်းပသော ဝန်ထမ်းညစာစားပွဲသို့ ဖိတ်ကြားအပ်ပါသည်။ ဒီဇင်ဘာ ၂၆ ရက် (စနေ) ညနေ ၆ နာရီ။ '
    + N'စာရင်းသွင်းခြင်းကို မကြာမီ HR portal တွင် ဖွင့်ပါမည်။ ဝတ်စုံ - သပ်ရပ်သော ပေါ့ပါးသည့်ဝတ်စုံ။',
    'Event', 'Normal', 0, 0, 1, 'Scheduled', DATEADD(DAY, 3, @now), DATEADD(DAY, 10, @now), NULL, NULL),

(6, N'HR အဖွဲ့ ရုံးခန်းပြောင်းရွှေ့ခြင်း (မူကြမ်း)',
    N'HR အဖွဲ့သည် ဇန်နဝါရီလတွင် အလွှာ ၃ သို့ ပြောင်းရွှေ့မည်။ အသေးစိတ်ကို အတည်ပြုနေဆဲဖြစ်သည်။',
    N'HR အဖွဲ့သည် ဇန်နဝါရီလတွင် ရန်ကုန်ရုံးချုပ်၏ အလွှာ ၃ သို့ ပြောင်းရွှေ့ပါမည်။ ပြောင်းမည့်ရက်၊ ထိုင်ခုံအစီအစဉ်နှင့် '
    + N'ယာယီ ကောင်တာဝန်ဆောင်မှုကို အတည်ပြုနေဆဲဖြစ်သည်။ ဤမူကြမ်းကို ဝန်ထမ်းများ မမြင်ရပါ။',
    'General', 'Normal', 0, 0, 0, 'Draft', NULL, NULL, 'D', @deptHr);

-- ---- Insert, in one transaction ---------------------------------------------------------------------------
BEGIN TRANSACTION;

DECLARE @ids TABLE ([Seq] int, [Id] int);

MERGE [ann].[Announcement] AS target
USING (
    SELECT i.* FROM @items i
    WHERE NOT EXISTS (SELECT 1 FROM [ann].[Announcement] a WHERE a.[Title] = i.[Title])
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
       NULL,
       CASE WHEN i.[AudKind] = 'B' THEN i.[AudId] END,
       CASE WHEN i.[AudKind] = 'D' THEN i.[AudId] END,
       NULL
FROM @ids x JOIN @items i ON i.[Seq] = x.[Seq]
WHERE i.[AppliesToAll] = 0 AND i.[AudKind] IS NOT NULL;

COMMIT TRANSACTION;

SELECT [Id], [Title], [Category], [Priority], [Status], [AppliesToAll], [PublishAtUtc], [ExpiresAtUtc]
FROM [ann].[Announcement] ORDER BY [Id];
