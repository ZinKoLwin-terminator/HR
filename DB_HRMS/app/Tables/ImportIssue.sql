CREATE TABLE [app].[ImportIssue] (
    [Id]            BIGINT           IDENTITY (1, 1) NOT NULL,
    [ImportBatchId] UNIQUEIDENTIFIER NOT NULL,
    [RowNumber]     INT              NOT NULL,
    [Field]         NVARCHAR (100)   NOT NULL,
    [Value]         NVARCHAR (100)   NOT NULL,
    [Message]       NVARCHAR (500)   NOT NULL,
    [Suggestion]    NVARCHAR (300)   NULL,
    [Severity]      VARCHAR (30)     NOT NULL,
    CONSTRAINT [PK_ImportIssue] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_ImportIssue_RowNumber] CHECK ([RowNumber]>=(1)),
    CONSTRAINT [CK_ImportIssue_Severity] CHECK ([Severity]='Warning' OR [Severity]='Error'),
    CONSTRAINT [FK_ImportIssue_ImportBatch] FOREIGN KEY ([ImportBatchId]) REFERENCES [app].[ImportBatch] ([Id]) ON DELETE CASCADE
);


GO
CREATE NONCLUSTERED INDEX [IX_ImportIssue_ImportBatchId_RowNumber]
    ON [app].[ImportIssue]([ImportBatchId] ASC, [RowNumber] ASC);

