CREATE TABLE [pay].[OvertimePolicyHistory] (
    [Id]                    INT             NOT NULL,
    [Name]                  NVARCHAR (100)  NOT NULL,
    [CompanyId]             INT             NULL,
    [JobGradeId]            INT             NULL,
    [EmploymentType]        VARCHAR (30)    NULL,
    [EffectiveFrom]         DATE            NOT NULL,
    [EffectiveTo]           DATE            NULL,
    [IsEligible]            BIT             NOT NULL,
    [MaxBasicSalary]        DECIMAL (18, 2) NULL,
    [BaseType]              VARCHAR (30)    NOT NULL,
    [DivisorMethod]         VARCHAR (30)    NULL,
    [DivisorValue]          DECIMAL (9, 4)  NULL,
    [HoursMethod]           VARCHAR (30)    NOT NULL,
    [HoursPerDay]           DECIMAL (5, 2)  NOT NULL,
    [MinutesSource]         VARCHAR (30)    NOT NULL,
    [MinMinutes]            SMALLINT        NOT NULL,
    [MaxMinutes]            SMALLINT        NOT NULL,
    [ThresholdMinutes]      SMALLINT        NOT NULL,
    [ThresholdMode]         VARCHAR (30)    NOT NULL,
    [RoundingMode]          VARCHAR (30)    NOT NULL,
    [RoundingMinutes]       SMALLINT        NOT NULL,
    [DailyCapMinutes]       INT             NULL,
    [WeeklyCapMinutes]      INT             NULL,
    [MonthlyCapMinutes]     INT             NULL,
    [SplitAtMidnight]       BIT             NOT NULL,
    [NightStart]            TIME (0)        NULL,
    [NightEnd]              TIME (0)        NULL,
    [NightRateType]         VARCHAR (30)    NULL,
    [NightRateValue]        DECIMAL (18, 4) NULL,
    [LateApproval]          VARCHAR (30)    NOT NULL,
    [PunchThresholdMinutes] SMALLINT        NOT NULL,
    [CreatedAtUtc]          DATETIME2 (3)   NOT NULL,
    [CreatedByUserId]       INT             NULL,
    [ModifiedAtUtc]         DATETIME2 (3)   NOT NULL,
    [ModifiedByUserId]      INT             NULL,
    [RowVersion]            ROWVERSION      NOT NULL,
    [ValidFromUtc]          DATETIME2 (7)   NOT NULL,
    [ValidToUtc]            DATETIME2 (7)   NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_OvertimePolicyHistory]
    ON [pay].[OvertimePolicyHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

