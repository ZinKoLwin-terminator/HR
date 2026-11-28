CREATE TABLE [kpi].[Scorecard] (
    [Id]                 INT                                                IDENTITY (1, 1) NOT NULL,
    [EmployeeId]         INT                                                NOT NULL,
    [PeriodId]           INT                                                NOT NULL,
    [CompanyId]          INT                                                NOT NULL,
    [BranchId]           INT                                                NOT NULL,
    [DepartmentId]       INT                                                NOT NULL,
    [PositionId]         INT                                                NOT NULL,
    [ReviewerEmployeeId] INT                                                NULL,
    [Status]             VARCHAR (30)                                       CONSTRAINT [DF_Scorecard_Status] DEFAULT ('Planning') NOT NULL,
    [EmployeeComment]    NVARCHAR (1000)                                    NULL,
    [ManagerRating]      DECIMAL (4, 2)                                     NULL,
    [ManagerComment]     NVARCHAR (1000)                                    NULL,
    [HrComment]          NVARCHAR (1000)                                    NULL,
    [OverallScore]       DECIMAL (8, 2)                                     NULL,
    [RatingLabel]        NVARCHAR (60)                                      NULL,
    [CalculationVersion] SMALLINT                                           NULL,
    [PlanFinalizedOn]    DATE                                               NULL,
    [SubmittedOn]        DATE                                               NULL,
    [ReviewedOn]         DATE                                               NULL,
    [FinalizedOn]        DATE                                               NULL,
    [FinalizedByUserId]  INT                                                NULL,
    [CreatedAtUtc]       DATETIME2 (3)                                      CONSTRAINT [DF_Scorecard_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]    INT                                                NULL,
    [ModifiedAtUtc]      DATETIME2 (3)                                      CONSTRAINT [DF_Scorecard_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]   INT                                                NULL,
    [RowVersion]         ROWVERSION                                         NOT NULL,
    [ValidFromUtc]       DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]         DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_Scorecard] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Scorecard_Finalized] CHECK ([Status]='Finalized' AND [FinalizedOn] IS NOT NULL OR [Status]<>'Finalized' AND [FinalizedOn] IS NULL),
    CONSTRAINT [CK_Scorecard_ManagerRating] CHECK ([ManagerRating] IS NULL OR [ManagerRating]>=(1) AND [ManagerRating]<=(5)),
    CONSTRAINT [CK_Scorecard_NotOwnReviewer] CHECK ([ReviewerEmployeeId]<>[EmployeeId]),
    CONSTRAINT [CK_Scorecard_OverallScore] CHECK ([OverallScore] IS NULL OR [OverallScore]>=(0)),
    CONSTRAINT [CK_Scorecard_PlanFinalized] CHECK ([Status]='Planning' OR [PlanFinalizedOn] IS NOT NULL),
    CONSTRAINT [CK_Scorecard_Scored] CHECK (NOT ([Status]='Finalized' OR [Status]='Approved') OR [OverallScore] IS NOT NULL AND [CalculationVersion] IS NOT NULL),
    CONSTRAINT [CK_Scorecard_Status] CHECK ([Status]='Finalized' OR [Status]='Rejected' OR [Status]='Approved' OR [Status]='Resubmitted' OR [Status]='Returned' OR [Status]='Under Review' OR [Status]='Submitted' OR [Status]='Draft' OR [Status]='Planning'),
    CONSTRAINT [CK_Scorecard_Submitted] CHECK ([Status]='Draft' OR [Status]='Planning' OR [SubmittedOn] IS NOT NULL),
    CONSTRAINT [FK_Scorecard_Branch] FOREIGN KEY ([BranchId], [CompanyId]) REFERENCES [org].[Branch] ([Id], [CompanyId]),
    CONSTRAINT [FK_Scorecard_Department] FOREIGN KEY ([DepartmentId], [BranchId]) REFERENCES [org].[Department] ([Id], [BranchId]),
    CONSTRAINT [FK_Scorecard_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_Scorecard_Employee_ReviewerEmployeeId] FOREIGN KEY ([ReviewerEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_Scorecard_EvaluationPeriod] FOREIGN KEY ([PeriodId], [CompanyId]) REFERENCES [kpi].[EvaluationPeriod] ([Id], [CompanyId]),
    CONSTRAINT [FK_Scorecard_Position] FOREIGN KEY ([PositionId], [DepartmentId]) REFERENCES [org].[Position] ([Id], [DepartmentId]),
    CONSTRAINT [UQ_Scorecard_EmployeeId_PeriodId] UNIQUE NONCLUSTERED ([EmployeeId] ASC, [PeriodId] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[kpi].[ScorecardHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_Scorecard_PositionId_DepartmentId]
    ON [kpi].[Scorecard]([PositionId] ASC, [DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Scorecard_DepartmentId_PeriodId]
    ON [kpi].[Scorecard]([DepartmentId] ASC, [PeriodId] ASC)
    INCLUDE([Status], [OverallScore]);


GO
CREATE NONCLUSTERED INDEX [IX_Scorecard_PeriodId_CompanyId]
    ON [kpi].[Scorecard]([PeriodId] ASC, [CompanyId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Scorecard_BranchId_CompanyId]
    ON [kpi].[Scorecard]([BranchId] ASC, [CompanyId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Scorecard_PeriodId_Status]
    ON [kpi].[Scorecard]([PeriodId] ASC, [Status] ASC)
    INCLUDE([EmployeeId], [DepartmentId], [OverallScore]);


GO
CREATE NONCLUSTERED INDEX [IX_Scorecard_ReviewerEmployeeId_Status]
    ON [kpi].[Scorecard]([ReviewerEmployeeId] ASC, [Status] ASC)
    INCLUDE([PeriodId], [EmployeeId]);

