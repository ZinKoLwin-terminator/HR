-- How overtime is paid for a group of employees from a date onwards. NULL CompanyId / JobGradeId / EmploymentType means
-- "applies to all"; the most specific policy in force on the overtime date wins (company 4, grade 2, employment type 1 points).
-- The policy for everyone (all three NULL) is always in force. A policy used by a payslip is never edited, only revised.
-- SAMPLE rules only, not statutory calculations.
CREATE TABLE [pay].[OvertimePolicy]
(
    [Id]                    int             IDENTITY (1, 1) NOT NULL,
    [Name]                  nvarchar(100)   NOT NULL,
    [CompanyId]             int             NULL,
    [JobGradeId]            int             NULL,
    [EmploymentType]        varchar(30)     NULL,
    [EffectiveFrom]         date            NOT NULL,
    -- Last day in force; NULL: open ended.
    [EffectiveTo]           date            NULL,
    [IsEligible]            bit             NOT NULL CONSTRAINT [DF_OvertimePolicy_IsEligible] DEFAULT (1),
    -- A basic salary above this earns no overtime pay; NULL: no limit.
    [MaxBasicSalary]        decimal(18, 2)  NULL,
    [BaseType]              varchar(30)     NOT NULL CONSTRAINT [DF_OvertimePolicy_BaseType] DEFAULT ('Basic'),
    -- How the hourly rate is worked out. NULL only when every rate is a fixed amount (the API checks it).
    [DivisorMethod]         varchar(30)     NULL,
    -- Days (FixedDays), hours a month (FixedMonthlyHours) or hours a week (AnnualWeekly); NULL for ActualWorkingDays.
    [DivisorValue]          decimal(9, 4)   NULL,
    [HoursMethod]           varchar(30)     NOT NULL CONSTRAINT [DF_OvertimePolicy_HoursMethod] DEFAULT ('Fixed'),
    -- Hours of a working day; with FromShift, used when the employee has no shift on the date.
    [HoursPerDay]           decimal(5, 2)   NOT NULL CONSTRAINT [DF_OvertimePolicy_HoursPerDay] DEFAULT (8),
    [MinutesSource]         varchar(30)     NOT NULL CONSTRAINT [DF_OvertimePolicy_MinutesSource] DEFAULT ('Approved'),
    -- Limits of one request. att.OvertimeRecord allows 15 to 720; a policy can only be stricter.
    [MinMinutes]            smallint        NOT NULL CONSTRAINT [DF_OvertimePolicy_MinMinutes] DEFAULT (15),
    [MaxMinutes]            smallint        NOT NULL CONSTRAINT [DF_OvertimePolicy_MaxMinutes] DEFAULT (720),
    [ThresholdMinutes]      smallint        NOT NULL CONSTRAINT [DF_OvertimePolicy_ThresholdMinutes] DEFAULT (0),
    [ThresholdMode]         varchar(30)     NOT NULL CONSTRAINT [DF_OvertimePolicy_ThresholdMode] DEFAULT ('CountAll'),
    [RoundingMode]          varchar(30)     NOT NULL CONSTRAINT [DF_OvertimePolicy_RoundingMode] DEFAULT ('None'),
    [RoundingMinutes]       smallint        NOT NULL CONSTRAINT [DF_OvertimePolicy_RoundingMinutes] DEFAULT (1),
    -- Paid minutes at most, per entry, per week (Monday to Sunday) and per calendar month; NULL: no cap.
    [DailyCapMinutes]       int             NULL,
    [WeeklyCapMinutes]      int             NULL,
    [MonthlyCapMinutes]     int             NULL,
    [SplitAtMidnight]       bit             NOT NULL CONSTRAINT [DF_OvertimePolicy_SplitAtMidnight] DEFAULT (0),
    -- Extra pay for overtime inside a night window; all four NULL: none. The window may cross midnight.
    [NightStart]            time(0)         NULL,
    [NightEnd]              time(0)         NULL,
    [NightRateType]         varchar(30)     NULL,
    [NightRateValue]        decimal(18, 4)  NULL,
    -- What happens to overtime approved after its month was processed.
    [LateApproval]          varchar(30)     NOT NULL CONSTRAINT [DF_OvertimePolicy_LateApproval] DEFAULT ('Exclude'),
    -- Minutes after the shift end before a punch shows overtime (attendance records; never paid by itself).
    [PunchThresholdMinutes] smallint        NOT NULL CONSTRAINT [DF_OvertimePolicy_PunchThresholdMinutes] DEFAULT (30),
    [CreatedAtUtc]          datetime2(3)    NOT NULL CONSTRAINT [DF_OvertimePolicy_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]       int             NULL,
    [ModifiedAtUtc]         datetime2(3)    NOT NULL CONSTRAINT [DF_OvertimePolicy_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId]      int             NULL,
    [RowVersion]            rowversion      NOT NULL,
    [ValidFromUtc]          datetime2(7)    GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]            datetime2(7)    GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    -- When the web and the employee app offer to request overtime the punches show. Appended after the period columns so
    -- publishing uses ALTER TABLE, not a rebuild (publish with GenerateSmartDefaults, docs/DEPLOYMENT.md).
    -- 1: the request form opens right after a check-out past the shift end.
    [PromptAfterCheckOut]   bit             NOT NULL CONSTRAINT [DF_OvertimePolicy_PromptAfterCheckOut] DEFAULT (1),
    -- 1: a day with overtime nobody requested keeps a "Request overtime" action.
    [ShowMissingRequest]    bit             NOT NULL CONSTRAINT [DF_OvertimePolicy_ShowMissingRequest] DEFAULT (1),
    -- Overtime on the punches below this is not offered (nor below MinMinutes: that request would be refused).
    [PromptMinMinutes]      smallint        NOT NULL CONSTRAINT [DF_OvertimePolicy_PromptMinMinutes] DEFAULT (15),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_OvertimePolicy] PRIMARY KEY CLUSTERED ([Id]),
    -- One version per group and start date (a unique constraint treats NULLs as equal). The API checks that versions of a group do not overlap.
    CONSTRAINT [UQ_OvertimePolicy_Group_EffectiveFrom] UNIQUE ([CompanyId], [JobGradeId], [EmploymentType], [EffectiveFrom]),
    CONSTRAINT [FK_OvertimePolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [FK_OvertimePolicy_JobGrade] FOREIGN KEY ([JobGradeId]) REFERENCES [org].[JobGrade] ([Id]),
    CONSTRAINT [CK_OvertimePolicy_Name] CHECK (LEN(LTRIM([Name])) > 0),
    CONSTRAINT [CK_OvertimePolicy_EmploymentType] CHECK ([EmploymentType] IN ('Full-time', 'Part-time', 'Contract', 'Intern')),
    CONSTRAINT [CK_OvertimePolicy_Effective] CHECK ([EffectiveTo] IS NULL OR [EffectiveTo] >= [EffectiveFrom]),
    CONSTRAINT [CK_OvertimePolicy_MaxBasicSalary] CHECK ([MaxBasicSalary] > 0),
    CONSTRAINT [CK_OvertimePolicy_BaseType] CHECK ([BaseType] IN ('Basic', 'BasicPlusComponents')),
    CONSTRAINT [CK_OvertimePolicy_Divisor] CHECK (
        ([DivisorMethod] IS NULL AND [DivisorValue] IS NULL)
     -- IS NOT NULL first: an unknown method must be FALSE, because a CHECK accepts UNKNOWN.
     OR ([DivisorMethod] IS NOT NULL AND (
            ([DivisorMethod] = 'ActualWorkingDays' AND [DivisorValue] IS NULL)
         OR ([DivisorValue] IS NOT NULL AND [DivisorValue] >= 1 AND (
                ([DivisorMethod] = 'FixedDays' AND [DivisorValue] <= 31)
             OR ([DivisorMethod] = 'FixedMonthlyHours' AND [DivisorValue] <= 744)
             OR ([DivisorMethod] = 'AnnualWeekly' AND [DivisorValue] <= 168)))))),
    CONSTRAINT [CK_OvertimePolicy_HoursMethod] CHECK ([HoursMethod] IN ('Fixed', 'FromShift')),
    CONSTRAINT [CK_OvertimePolicy_HoursPerDay] CHECK ([HoursPerDay] > 0 AND [HoursPerDay] <= 24),
    CONSTRAINT [CK_OvertimePolicy_MinutesSource] CHECK ([MinutesSource] IN ('Approved', 'LowerOfApprovedAndActual')),
    CONSTRAINT [CK_OvertimePolicy_RequestMinutes] CHECK ([MinMinutes] >= 15 AND [MaxMinutes] <= 720 AND [MinMinutes] <= [MaxMinutes]),
    CONSTRAINT [CK_OvertimePolicy_ThresholdMinutes] CHECK ([ThresholdMinutes] BETWEEN 0 AND 720),
    CONSTRAINT [CK_OvertimePolicy_ThresholdMode] CHECK ([ThresholdMode] IN ('CountAll', 'ExcessOnly')),
    CONSTRAINT [CK_OvertimePolicy_RoundingMode] CHECK ([RoundingMode] IN ('None', 'Down', 'Nearest', 'Up')),
    CONSTRAINT [CK_OvertimePolicy_RoundingMinutes] CHECK ([RoundingMinutes] BETWEEN 1 AND 60),
    CONSTRAINT [CK_OvertimePolicy_DailyCapMinutes] CHECK ([DailyCapMinutes] > 0),
    CONSTRAINT [CK_OvertimePolicy_WeeklyCapMinutes] CHECK ([WeeklyCapMinutes] > 0),
    CONSTRAINT [CK_OvertimePolicy_MonthlyCapMinutes] CHECK ([MonthlyCapMinutes] > 0),
    CONSTRAINT [CK_OvertimePolicy_Night] CHECK (
        ([NightStart] IS NULL AND [NightEnd] IS NULL AND [NightRateType] IS NULL AND [NightRateValue] IS NULL)
     OR ([NightStart] IS NOT NULL AND [NightEnd] IS NOT NULL AND [NightStart] <> [NightEnd]
         AND [NightRateType] IS NOT NULL AND [NightRateType] IN ('Multiplier', 'FixedPerHour')
         AND [NightRateValue] IS NOT NULL AND [NightRateValue] > 0)),
    CONSTRAINT [CK_OvertimePolicy_LateApproval] CHECK ([LateApproval] IN ('Exclude', 'NextPeriod')),
    CONSTRAINT [CK_OvertimePolicy_PunchThresholdMinutes] CHECK ([PunchThresholdMinutes] BETWEEN 0 AND 720),
    CONSTRAINT [CK_OvertimePolicy_PromptMinMinutes] CHECK ([PromptMinMinutes] BETWEEN 15 AND 720)
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [pay].[OvertimePolicyHistory], DATA_CONSISTENCY_CHECK = ON));
GO

CREATE NONCLUSTERED INDEX [IX_OvertimePolicy_JobGradeId] ON [pay].[OvertimePolicy] ([JobGradeId]);
