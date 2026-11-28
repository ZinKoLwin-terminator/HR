CREATE TABLE [grv].[Communication] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [CaseId]           INT             NOT NULL,
    [Direction]        VARCHAR (20)    NOT NULL,
    [Kind]             VARCHAR (20)    NOT NULL,
    [Body]             NVARCHAR (4000) NOT NULL,
    [AuthorRole]       VARCHAR (20)    NOT NULL,
    [AuthorUserId]     INT             NULL,
    [AuthorEmployeeId] INT             NULL,
    [AuthorName]       NVARCHAR (130)  NOT NULL,
    [InReplyToId]      INT             NULL,
    [CreatedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_Communication_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    CONSTRAINT [PK_Communication] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Communication_Author] CHECK ([Direction]='FromSubmitter' AND [AuthorRole]='Submitter' AND ([Kind]='InfoResponse' OR [Kind]='Message') OR [Direction]='ToSubmitter' AND [AuthorRole]<>'Submitter' AND ([Kind]='InfoRequest' OR [Kind]='Message')),
    CONSTRAINT [CK_Communication_AuthorRole] CHECK ([AuthorRole]='System' OR [AuthorRole]='Reviewer' OR [AuthorRole]='Investigator' OR [AuthorRole]='Management' OR [AuthorRole]='Submitter'),
    CONSTRAINT [CK_Communication_Body] CHECK (len(ltrim([Body]))>(0)),
    CONSTRAINT [CK_Communication_Direction] CHECK ([Direction]='FromSubmitter' OR [Direction]='ToSubmitter'),
    CONSTRAINT [CK_Communication_InReplyTo] CHECK ([InReplyToId] IS NULL OR [Kind]='InfoResponse' AND [InReplyToId]<>[Id]),
    CONSTRAINT [CK_Communication_Kind] CHECK ([Kind]='InfoResponse' OR [Kind]='InfoRequest' OR [Kind]='Message'),
    CONSTRAINT [CK_Communication_SubmitterAuthor] CHECK ([AuthorRole]='Submitter' AND [AuthorUserId] IS NULL AND [AuthorEmployeeId] IS NULL AND ([AuthorName]=N'Anonymous submitter' OR [AuthorName]=N'Submitter') OR [AuthorRole]<>'Submitter' AND NOT ([AuthorName]=N'Anonymous submitter' OR [AuthorName]=N'Submitter')),
    CONSTRAINT [FK_Communication_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id]),
    CONSTRAINT [FK_Communication_Communication_InReplyToId] FOREIGN KEY ([InReplyToId], [CaseId]) REFERENCES [grv].[Communication] ([Id], [CaseId]),
    CONSTRAINT [FK_Communication_Employee_AuthorEmployeeId] FOREIGN KEY ([AuthorEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_Communication_Id_CaseId] UNIQUE NONCLUSTERED ([Id] ASC, [CaseId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Communication_CaseId_CreatedAtUtc]
    ON [grv].[Communication]([CaseId] ASC, [CreatedAtUtc] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Communication_AuthorEmployeeId]
    ON [grv].[Communication]([AuthorEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Communication_InReplyToId_CaseId]
    ON [grv].[Communication]([InReplyToId] ASC, [CaseId] ASC);

