CREATE TABLE [kpi].[ScorecardItemHistory] (
    [Id]                INT             NOT NULL,
    [ScorecardId]       INT             NOT NULL,
    [TemplateId]        INT             NOT NULL,
    [CategoryId]        INT             NOT NULL,
    [KpiCode]           NVARCHAR (20)   NOT NULL,
    [KpiName]           NVARCHAR (150)  NOT NULL,
    [MeasurementType]   VARCHAR (30)    NOT NULL,
    [Unit]              NVARCHAR (20)   NULL,
    [Direction]         VARCHAR (30)    NOT NULL,
    [ScoringMethod]     VARCHAR (30)    NOT NULL,
    [Target]            DECIMAL (18, 4) NOT NULL,
    [RangeMin]          DECIMAL (18, 4) NULL,
    [RangeMax]          DECIMAL (18, 4) NULL,
    [MaxRating]         DECIMAL (18, 4) NULL,
    [Weight]            DECIMAL (5, 2)  NOT NULL,
    [MaxAchievementPct] DECIMAL (8, 2)  NULL,
    [StartDate]         DATE            NOT NULL,
    [EndDate]           DATE            NOT NULL,
    [SortOrder]         SMALLINT        NOT NULL,
    [AssignedByUserId]  INT             NULL,
    [AssignedOn]        DATE            NOT NULL,
    [ActualValue]       DECIMAL (18, 4) NULL,
    [EmployeeComment]   NVARCHAR (1000) NULL,
    [AchievementPct]    DECIMAL (8, 2)  NULL,
    [WeightedScore]     DECIMAL (8, 2)  NULL,
    [ManagerRating]     DECIMAL (4, 2)  NULL,
    [ManagerComment]    NVARCHAR (1000) NULL,
    [CreatedAtUtc]      DATETIME2 (3)   NOT NULL,
    [CreatedByUserId]   INT             NULL,
    [ModifiedAtUtc]     DATETIME2 (3)   NOT NULL,
    [ModifiedByUserId]  INT             NULL,
    [RowVersion]        ROWVERSION      NOT NULL,
    [ValidFromUtc]      DATETIME2 (7)   NOT NULL,
    [ValidToUtc]        DATETIME2 (7)   NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_ScorecardItemHistory]
    ON [kpi].[ScorecardItemHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

