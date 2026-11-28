CREATE TABLE [kpi].[Template] (
    [Id]                INT                                                IDENTITY (1, 1) NOT NULL,
    [Code]              NVARCHAR (20)                                      NOT NULL,
    [Name]              NVARCHAR (150)                                     NOT NULL,
    [Description]       NVARCHAR (500)                                     NULL,
    [CategoryId]        INT                                                NOT NULL,
    [DepartmentId]      INT                                                NULL,
    [MeasurementType]   VARCHAR (30)                                       NOT NULL,
    [Unit]              NVARCHAR (20)                                      NULL,
    [Direction]         VARCHAR (30)                                       NOT NULL,
    [ScoringMethod]     VARCHAR (30)                                       NOT NULL,
    [DefaultTarget]     DECIMAL (18, 4)                                    NOT NULL,
    [RangeMin]          DECIMAL (18, 4)                                    NULL,
    [RangeMax]          DECIMAL (18, 4)                                    NULL,
    [MaxRating]         DECIMAL (18, 4)                                    NULL,
    [DefaultWeight]     DECIMAL (5, 2)                                     NOT NULL,
    [MaxAchievementPct] DECIMAL (8, 2)                                     NULL,
    [Frequency]         VARCHAR (30)                                       NOT NULL,
    [Status]            VARCHAR (30)                                       CONSTRAINT [DF_Template_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]      DATETIME2 (3)                                      CONSTRAINT [DF_Template_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT                                                NULL,
    [ModifiedAtUtc]     DATETIME2 (3)                                      CONSTRAINT [DF_Template_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT                                                NULL,
    [RowVersion]        ROWVERSION                                         NOT NULL,
    [ValidFromUtc]      DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_Template] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Template_Boolean] CHECK ([ScoringMethod]='Boolean' AND [MeasurementType]='Boolean' OR [ScoringMethod]<>'Boolean' AND [MeasurementType]<>'Boolean'),
    CONSTRAINT [CK_Template_Capped] CHECK ([ScoringMethod]<>'Capped Percentage' OR [MaxAchievementPct] IS NOT NULL),
    CONSTRAINT [CK_Template_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Template_DefaultTarget] CHECK ([DefaultTarget]>=(0) AND (NOT ([Direction]='Exact Target' OR [Direction]='Higher Is Better') OR [DefaultTarget]>(0))),
    CONSTRAINT [CK_Template_DefaultWeight] CHECK ([DefaultWeight]>(0) AND [DefaultWeight]<=(100)),
    CONSTRAINT [CK_Template_Direction] CHECK ([Direction]='Range Based' OR [Direction]='Exact Target' OR [Direction]='Lower Is Better' OR [Direction]='Higher Is Better'),
    CONSTRAINT [CK_Template_Frequency] CHECK ([Frequency]='Custom' OR [Frequency]='Yearly' OR [Frequency]='Half-Yearly' OR [Frequency]='Quarterly' OR [Frequency]='Monthly'),
    CONSTRAINT [CK_Template_LowerCapped] CHECK ([Direction]<>'Lower Is Better' OR [MaxAchievementPct] IS NOT NULL),
    CONSTRAINT [CK_Template_MaxAchievementPct] CHECK ([MaxAchievementPct] IS NULL OR [MaxAchievementPct]>=(1) AND [MaxAchievementPct]<=(500)),
    CONSTRAINT [CK_Template_MeasurementType] CHECK ([MeasurementType]='Boolean' OR [MeasurementType]='Rating' OR [MeasurementType]='Hours' OR [MeasurementType]='Currency' OR [MeasurementType]='Percentage' OR [MeasurementType]='Number'),
    CONSTRAINT [CK_Template_Range] CHECK ([ScoringMethod]='Range Based' AND [Direction]='Range Based' AND [RangeMin] IS NOT NULL AND [RangeMax] IS NOT NULL AND [RangeMin]>(0) AND [RangeMax]>[RangeMin] OR [ScoringMethod]<>'Range Based' AND [Direction]<>'Range Based' AND [RangeMin] IS NULL AND [RangeMax] IS NULL),
    CONSTRAINT [CK_Template_Rating] CHECK ([ScoringMethod]='Rating Based' AND [MeasurementType]='Rating' AND [MaxRating] IS NOT NULL AND [MaxRating]>(0) OR [ScoringMethod]<>'Rating Based' AND [MaxRating] IS NULL),
    CONSTRAINT [CK_Template_ScoringMethod] CHECK ([ScoringMethod]='Range Based' OR [ScoringMethod]='Boolean' OR [ScoringMethod]='Rating Based' OR [ScoringMethod]='Capped Percentage' OR [ScoringMethod]='Direct Percentage'),
    CONSTRAINT [CK_Template_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [CK_Template_Uncapped] CHECK ([ScoringMethod]<>'Direct Percentage' OR [MaxAchievementPct] IS NULL),
    CONSTRAINT [FK_Template_Category] FOREIGN KEY ([CategoryId]) REFERENCES [kpi].[Category] ([Id]),
    CONSTRAINT [FK_Template_Department] FOREIGN KEY ([DepartmentId]) REFERENCES [org].[Department] ([Id]),
    CONSTRAINT [UQ_Template_Code] UNIQUE NONCLUSTERED ([Code] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[kpi].[TemplateHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_Template_CategoryId]
    ON [kpi].[Template]([CategoryId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Template_DepartmentId]
    ON [kpi].[Template]([DepartmentId] ASC);

