CREATE TABLE [kpi].[EvaluationPeriodHistory] (
    [Id]                INT            NOT NULL,
    [CompanyId]         INT            NOT NULL,
    [Name]              NVARCHAR (100) NOT NULL,
    [PeriodType]        VARCHAR (30)   NOT NULL,
    [StartDate]         DATE           NOT NULL,
    [EndDate]           DATE           NOT NULL,
    [SubmissionDueDate] DATE           NULL,
    [RequiresHrReview]  BIT            NOT NULL,
    [Status]            VARCHAR (30)   NOT NULL,
    [CreatedAtUtc]      DATETIME2 (3)  NOT NULL,
    [CreatedByUserId]   INT            NULL,
    [ModifiedAtUtc]     DATETIME2 (3)  NOT NULL,
    [ModifiedByUserId]  INT            NULL,
    [RowVersion]        ROWVERSION     NOT NULL,
    [ValidFromUtc]      DATETIME2 (7)  NOT NULL,
    [ValidToUtc]        DATETIME2 (7)  NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_EvaluationPeriodHistory]
    ON [kpi].[EvaluationPeriodHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

