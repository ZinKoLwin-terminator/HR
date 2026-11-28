CREATE TABLE [grv].[CorrectiveAction] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [CaseId]           INT             NOT NULL,
    [ActionType]       NVARCHAR (100)  NOT NULL,
    [Description]      NVARCHAR (1000) NOT NULL,
    [ResponsibleText]  NVARCHAR (200)  NULL,
    [DueDate]          DATE            NULL,
    [CompletedOn]      DATE            NULL,
    [Status]           VARCHAR (20)    CONSTRAINT [DF_CorrectiveAction_Status] DEFAULT ('Proposed') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_CorrectiveAction_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT             NULL,
    [ModifiedAtUtc]    DATETIME2 (3)   CONSTRAINT [DF_CorrectiveAction_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT             NULL,
    [RowVersion]       ROWVERSION      NOT NULL,
    CONSTRAINT [PK_CorrectiveAction] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_CorrectiveAction_ActionType] CHECK (len(ltrim([ActionType]))>(0)),
    CONSTRAINT [CK_CorrectiveAction_CompletedOn] CHECK ([Status]='Implemented' AND [CompletedOn] IS NOT NULL OR [Status]<>'Implemented' AND [CompletedOn] IS NULL),
    CONSTRAINT [CK_CorrectiveAction_Description] CHECK (len(ltrim([Description]))>(0)),
    CONSTRAINT [CK_CorrectiveAction_Status] CHECK ([Status]='Implemented' OR [Status]='Rejected' OR [Status]='Approved' OR [Status]='Proposed'),
    CONSTRAINT [FK_CorrectiveAction_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_CorrectiveAction_CaseId]
    ON [grv].[CorrectiveAction]([CaseId] ASC);

