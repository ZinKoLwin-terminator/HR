CREATE TABLE [kpi].[EvaluationPeriod] (
    [Id]                INT                                                IDENTITY (1, 1) NOT NULL,
    [CompanyId]         INT                                                NOT NULL,
    [Name]              NVARCHAR (100)                                     NOT NULL,
    [PeriodType]        VARCHAR (30)                                       NOT NULL,
    [StartDate]         DATE                                               NOT NULL,
    [EndDate]           DATE                                               NOT NULL,
    [SubmissionDueDate] DATE                                               NULL,
    [RequiresHrReview]  BIT                                                CONSTRAINT [DF_EvaluationPeriod_RequiresHrReview] DEFAULT ((0)) NOT NULL,
    [Status]            VARCHAR (30)                                       CONSTRAINT [DF_EvaluationPeriod_Status] DEFAULT ('Draft') NOT NULL,
    [CreatedAtUtc]      DATETIME2 (3)                                      CONSTRAINT [DF_EvaluationPeriod_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT                                                NULL,
    [ModifiedAtUtc]     DATETIME2 (3)                                      CONSTRAINT [DF_EvaluationPeriod_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT                                                NULL,
    [RowVersion]        ROWVERSION                                         NOT NULL,
    [ValidFromUtc]      DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_EvaluationPeriod] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_EvaluationPeriod_DateOrder] CHECK ([EndDate]>[StartDate]),
    CONSTRAINT [CK_EvaluationPeriod_PeriodType] CHECK ([PeriodType]='Custom' OR [PeriodType]='Yearly' OR [PeriodType]='Half-Yearly' OR [PeriodType]='Quarterly' OR [PeriodType]='Monthly'),
    CONSTRAINT [CK_EvaluationPeriod_Status] CHECK ([Status]='Closed' OR [Status]='Completed' OR [Status]='Active' OR [Status]='Draft'),
    CONSTRAINT [CK_EvaluationPeriod_SubmissionDueDate] CHECK ([SubmissionDueDate]>=[StartDate]),
    CONSTRAINT [FK_EvaluationPeriod_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [UQ_EvaluationPeriod_CompanyId_Name] UNIQUE NONCLUSTERED ([CompanyId] ASC, [Name] ASC),
    CONSTRAINT [UQ_EvaluationPeriod_Id_CompanyId] UNIQUE NONCLUSTERED ([Id] ASC, [CompanyId] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[kpi].[EvaluationPeriodHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_EvaluationPeriod_CompanyId_PeriodType_StartDate]
    ON [kpi].[EvaluationPeriod]([CompanyId] ASC, [PeriodType] ASC, [StartDate] ASC)
    INCLUDE([EndDate], [Status]);

