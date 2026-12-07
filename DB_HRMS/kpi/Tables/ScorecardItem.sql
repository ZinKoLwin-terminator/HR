CREATE TABLE [kpi].[ScorecardItem] (
    [Id]                INT                                                IDENTITY (1, 1) NOT NULL,
    [ScorecardId]       INT                                                NOT NULL,
    [TemplateId]        INT                                                NOT NULL,
    [CategoryId]        INT                                                NOT NULL,
    [KpiCode]           NVARCHAR (20)                                      NOT NULL,
    [KpiName]           NVARCHAR (150)                                     NOT NULL,
    [MeasurementType]   VARCHAR (30)                                       NOT NULL,
    [Unit]              NVARCHAR (20)                                      NULL,
    [Direction]         VARCHAR (30)                                       NOT NULL,
    [ScoringMethod]     VARCHAR (30)                                       NOT NULL,
    [Target]            DECIMAL (18, 4)                                    NOT NULL,
    [RangeMin]          DECIMAL (18, 4)                                    NULL,
    [RangeMax]          DECIMAL (18, 4)                                    NULL,
    [MaxRating]         DECIMAL (18, 4)                                    NULL,
    [Weight]            DECIMAL (5, 2)                                     NOT NULL,
    [MaxAchievementPct] DECIMAL (8, 2)                                     NULL,
    [StartDate]         DATE                                               NOT NULL,
    [EndDate]           DATE                                               NOT NULL,
    [SortOrder]         SMALLINT                                           CONSTRAINT [DF_ScorecardItem_SortOrder] DEFAULT ((0)) NOT NULL,
    [AssignedByUserId]  INT                                                NULL,
    [AssignedOn]        DATE                                               NOT NULL,
    [ActualValue]       DECIMAL (18, 4)                                    NULL,
    [EmployeeComment]   NVARCHAR (1000)                                    NULL,
    [AchievementPct]    DECIMAL (8, 2)                                     NULL,
    [WeightedScore]     DECIMAL (8, 2)                                     NULL,
    [ManagerRating]     DECIMAL (4, 2)                                     NULL,
    [ManagerComment]    NVARCHAR (1000)                                    NULL,
    [CreatedAtUtc]      DATETIME2 (3)                                      CONSTRAINT [DF_ScorecardItem_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT                                                NULL,
    [ModifiedAtUtc]     DATETIME2 (3)                                      CONSTRAINT [DF_ScorecardItem_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT                                                NULL,
    [RowVersion]        ROWVERSION                                         NOT NULL,
    [ValidFromUtc]      DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_ScorecardItem] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_ScorecardItem_Boolean] CHECK ([ScoringMethod]='Boolean' AND [MeasurementType]='Boolean' OR [ScoringMethod]<>'Boolean' AND [MeasurementType]<>'Boolean'),
    CONSTRAINT [CK_ScorecardItem_BooleanActual] CHECK ([MeasurementType]<>'Boolean' OR [ActualValue] IS NULL OR ([ActualValue]=(1) OR [ActualValue]=(0))),
    CONSTRAINT [CK_ScorecardItem_Capped] CHECK ([ScoringMethod]<>'Capped Percentage' OR [MaxAchievementPct] IS NOT NULL),
    CONSTRAINT [CK_ScorecardItem_DateOrder] CHECK ([EndDate]>=[StartDate]),
    CONSTRAINT [CK_ScorecardItem_Direction] CHECK ([Direction]='Range Based' OR [Direction]='Exact Target' OR [Direction]='Lower Is Better' OR [Direction]='Higher Is Better'),
    CONSTRAINT [CK_ScorecardItem_LowerCapped] CHECK ([Direction]<>'Lower Is Better' OR [MaxAchievementPct] IS NOT NULL),
    CONSTRAINT [CK_ScorecardItem_ManagerRating] CHECK ([ManagerRating] IS NULL OR [ManagerRating]>=(1) AND [ManagerRating]<=(5)),
    CONSTRAINT [CK_ScorecardItem_MaxAchievementPct] CHECK ([MaxAchievementPct] IS NULL OR [MaxAchievementPct]>=(1) AND [MaxAchievementPct]<=(500)),
    CONSTRAINT [CK_ScorecardItem_MeasurementType] CHECK ([MeasurementType]='Boolean' OR [MeasurementType]='Rating' OR [MeasurementType]='Hours' OR [MeasurementType]='Currency' OR [MeasurementType]='Percentage' OR [MeasurementType]='Number'),
    CONSTRAINT [CK_ScorecardItem_Range] CHECK ([ScoringMethod]='Range Based' AND [Direction]='Range Based' AND [RangeMin] IS NOT NULL AND [RangeMax] IS NOT NULL AND [RangeMin]>(0) AND [RangeMax]>[RangeMin] OR [ScoringMethod]<>'Range Based' AND [Direction]<>'Range Based' AND [RangeMin] IS NULL AND [RangeMax] IS NULL),
    CONSTRAINT [CK_ScorecardItem_Rating] CHECK ([ScoringMethod]='Rating Based' AND [MeasurementType]='Rating' AND [MaxRating] IS NOT NULL AND [MaxRating]>(0) OR [ScoringMethod]<>'Rating Based' AND [MaxRating] IS NULL),
    CONSTRAINT [CK_ScorecardItem_RatingActual] CHECK ([ScoringMethod]<>'Rating Based' OR [ActualValue] IS NULL OR [ActualValue]>=(0) AND [ActualValue]<=[MaxRating]),
    CONSTRAINT [CK_ScorecardItem_Score] CHECK ([AchievementPct] IS NULL AND [WeightedScore] IS NULL OR [ActualValue] IS NOT NULL AND [AchievementPct]>=(0) AND [WeightedScore]>=(0)),
    CONSTRAINT [CK_ScorecardItem_ScoringMethod] CHECK ([ScoringMethod]='Range Based' OR [ScoringMethod]='Boolean' OR [ScoringMethod]='Rating Based' OR [ScoringMethod]='Capped Percentage' OR [ScoringMethod]='Direct Percentage'),
    CONSTRAINT [CK_ScorecardItem_Target] CHECK ([Target]>=(0) AND (NOT ([Direction]='Exact Target' OR [Direction]='Higher Is Better') OR [Target]>(0))),
    CONSTRAINT [CK_ScorecardItem_Uncapped] CHECK ([ScoringMethod]<>'Direct Percentage' OR [MaxAchievementPct] IS NULL),
    CONSTRAINT [CK_ScorecardItem_Weight] CHECK ([Weight]>(0) AND [Weight]<=(100)),
    CONSTRAINT [FK_ScorecardItem_Category] FOREIGN KEY ([CategoryId]) REFERENCES [kpi].[Category] ([Id]),
    CONSTRAINT [FK_ScorecardItem_Scorecard] FOREIGN KEY ([ScorecardId]) REFERENCES [kpi].[Scorecard] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_ScorecardItem_Template] FOREIGN KEY ([TemplateId]) REFERENCES [kpi].[Template] ([Id]),
    CONSTRAINT [UQ_ScorecardItem_ScorecardId_TemplateId] UNIQUE NONCLUSTERED ([ScorecardId] ASC, [TemplateId] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[kpi].[ScorecardItemHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_ScorecardItem_CategoryId]
    ON [kpi].[ScorecardItem]([CategoryId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_ScorecardItem_TemplateId]
    ON [kpi].[ScorecardItem]([TemplateId] ASC)
    INCLUDE([ScorecardId], [AchievementPct]);

