CREATE TABLE [app].[ImportBatch] (
    [Id]               UNIQUEIDENTIFIER CONSTRAINT [DF_ImportBatch_Id] DEFAULT (newsequentialid()) NOT NULL,
    [ModuleCode]       VARCHAR (30)     NOT NULL,
    [ModuleLabel]      NVARCHAR (60)    NOT NULL,
    [FileName]         NVARCHAR (260)   NOT NULL,
    [Strategy]         VARCHAR (30)     NOT NULL,
    [Mode]             VARCHAR (30)     NULL,
    [Status]           VARCHAR (30)     CONSTRAINT [DF_ImportBatch_Status] DEFAULT ('Validated') NOT NULL,
    [UploadedByUserId] INT              NULL,
    [UploadedByName]   NVARCHAR (130)   NOT NULL,
    [UploadedAtUtc]    DATETIME2 (3)    CONSTRAINT [DF_ImportBatch_UploadedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [StartedAtUtc]     DATETIME2 (3)    NULL,
    [CompletedAtUtc]   DATETIME2 (3)    NULL,
    [TotalRows]        INT              NOT NULL,
    [ValidRows]        INT              NOT NULL,
    [InvalidRows]      INT              NOT NULL,
    [SuccessRows]      INT              CONSTRAINT [DF_ImportBatch_SuccessRows] DEFAULT ((0)) NOT NULL,
    [FailedRows]       INT              CONSTRAINT [DF_ImportBatch_FailedRows] DEFAULT ((0)) NOT NULL,
    [SkippedRows]      INT              CONSTRAINT [DF_ImportBatch_SkippedRows] DEFAULT ((0)) NOT NULL,
    [ErrorSummary]     NVARCHAR (500)   NULL,
    CONSTRAINT [PK_ImportBatch] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_ImportBatch_CompletedAfterStart] CHECK ([CompletedAtUtc]>=[StartedAtUtc]),
    CONSTRAINT [CK_ImportBatch_Counts] CHECK ([TotalRows]>=(0) AND [ValidRows]>=(0) AND [InvalidRows]>=(0) AND [SuccessRows]>=(0) AND [FailedRows]>=(0) AND [SkippedRows]>=(0)),
    CONSTRAINT [CK_ImportBatch_Execution] CHECK ([Status]='Validated' AND [Mode] IS NULL AND [CompletedAtUtc] IS NULL OR [Status]<>'Validated' AND [Mode] IS NOT NULL AND [StartedAtUtc] IS NOT NULL),
    CONSTRAINT [CK_ImportBatch_Mode] CHECK ([Mode]='Partial' OR [Mode]='AllOrNothing'),
    CONSTRAINT [CK_ImportBatch_Status] CHECK ([Status]='Failed' OR [Status]='CompletedWithErrors' OR [Status]='Completed' OR [Status]='Validated'),
    CONSTRAINT [CK_ImportBatch_Strategy] CHECK ([Strategy]='InsertOrUpdate' OR [Strategy]='UpdateOnly' OR [Strategy]='InsertOnly')
);


GO
CREATE NONCLUSTERED INDEX [IX_ImportBatch_UploadedAtUtc]
    ON [app].[ImportBatch]([UploadedAtUtc] DESC)
    INCLUDE([ModuleCode], [Status]);

