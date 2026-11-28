CREATE TABLE [grv].[AuditLog] (
    [Id]            BIGINT         IDENTITY (1, 1) NOT NULL,
    [CaseId]        INT            NULL,
    [Action]        VARCHAR (40)   NOT NULL,
    [ActorUserId]   INT            NULL,
    [ActorRole]     VARCHAR (20)   NOT NULL,
    [OccurredAtUtc] DATETIME2 (3)  CONSTRAINT [DF_AuditLog_OccurredAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [Detail]        NVARCHAR (500) NULL,
    CONSTRAINT [PK_AuditLog] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_AuditLog_Action] CHECK ([Action]='AccessRefused' OR [Action]='CorrectiveAction' OR [Action]='SendMessage' OR [Action]='AddNote' OR [Action]='Triage' OR [Action]='StatusChange' OR [Action]='Unassign' OR [Action]='Assign' OR [Action]='Export' OR [Action]='UploadAttachment' OR [Action]='DownloadAttachment' OR [Action]='ViewHistory' OR [Action]='ViewCase'),
    CONSTRAINT [CK_AuditLog_ActorRole] CHECK ([ActorRole]='System' OR [ActorRole]='Reviewer' OR [ActorRole]='Investigator' OR [ActorRole]='Management' OR [ActorRole]='Submitter'),
    CONSTRAINT [CK_AuditLog_SubmitterUnnamed] CHECK ([ActorRole]<>'Submitter' OR [ActorUserId] IS NULL)
);


GO
CREATE NONCLUSTERED INDEX [IX_AuditLog_ActorUserId_OccurredAtUtc]
    ON [grv].[AuditLog]([ActorUserId] ASC, [OccurredAtUtc] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_AuditLog_CaseId_OccurredAtUtc]
    ON [grv].[AuditLog]([CaseId] ASC, [OccurredAtUtc] ASC);

