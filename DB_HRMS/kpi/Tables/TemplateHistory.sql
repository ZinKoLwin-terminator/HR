CREATE TABLE [kpi].[TemplateHistory] (
    [Id]                INT             NOT NULL,
    [Code]              NVARCHAR (20)   NOT NULL,
    [Name]              NVARCHAR (150)  NOT NULL,
    [Description]       NVARCHAR (500)  NULL,
    [CategoryId]        INT             NOT NULL,
    [DepartmentId]      INT             NULL,
    [MeasurementType]   VARCHAR (30)    NOT NULL,
    [Unit]              NVARCHAR (20)   NULL,
    [Direction]         VARCHAR (30)    NOT NULL,
    [ScoringMethod]     VARCHAR (30)    NOT NULL,
    [DefaultTarget]     DECIMAL (18, 4) NOT NULL,
    [RangeMin]          DECIMAL (18, 4) NULL,
    [RangeMax]          DECIMAL (18, 4) NULL,
    [MaxRating]         DECIMAL (18, 4) NULL,
    [DefaultWeight]     DECIMAL (5, 2)  NOT NULL,
    [MaxAchievementPct] DECIMAL (8, 2)  NULL,
    [Frequency]         VARCHAR (30)    NOT NULL,
    [Status]            VARCHAR (30)    NOT NULL,
    [CreatedAtUtc]      DATETIME2 (3)   NOT NULL,
    [CreatedByUserId]   INT             NULL,
    [ModifiedAtUtc]     DATETIME2 (3)   NOT NULL,
    [ModifiedByUserId]  INT             NULL,
    [RowVersion]        ROWVERSION      NOT NULL,
    [ValidFromUtc]      DATETIME2 (7)   NOT NULL,
    [ValidToUtc]        DATETIME2 (7)   NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_TemplateHistory]
    ON [kpi].[TemplateHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

