CREATE TABLE [grv].[Attachment] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [CaseId]           INT            NOT NULL,
    [CommunicationId]  INT            NULL,
    [NoteId]           INT            NULL,
    [Visibility]       VARCHAR (20)   NOT NULL,
    [UploadedByRole]   VARCHAR (20)   NOT NULL,
    [UploadedByUserId] INT            NULL,
    [FileName]         NVARCHAR (260) NOT NULL,
    [ContentType]      VARCHAR (100)  NOT NULL,
    [SizeBytes]        BIGINT         NOT NULL,
    [StorageKey]       CHAR (32)      NOT NULL,
    [Sha256]           BINARY (32)    NOT NULL,
    [UploadedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Attachment_UploadedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [RemovedAtUtc]     DATETIME2 (3)  NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Attachment_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Attachment_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Attachment] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Attachment_NoteNotShared] CHECK ([NoteId] IS NULL OR [Visibility]<>'Shared'),
    CONSTRAINT [CK_Attachment_OneParent] CHECK ([CommunicationId] IS NULL OR [NoteId] IS NULL),
    CONSTRAINT [CK_Attachment_RemovedAtUtc] CHECK ([RemovedAtUtc] IS NULL OR [RemovedAtUtc]>=[UploadedAtUtc]),
    CONSTRAINT [CK_Attachment_SizeBytes] CHECK ([SizeBytes]>(0) AND [SizeBytes]<=(10485760)),
    CONSTRAINT [CK_Attachment_StorageKey] CHECK (NOT [StorageKey] like ('%[^0-9a-f]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Attachment_SubmitterShared] CHECK ([UploadedByRole]<>'Submitter' OR [Visibility]='Shared'),
    CONSTRAINT [CK_Attachment_SubmitterUnnamed] CHECK ([UploadedByRole]<>'Submitter' OR [UploadedByUserId] IS NULL),
    CONSTRAINT [CK_Attachment_UploadedByRole] CHECK ([UploadedByRole]='System' OR [UploadedByRole]='Reviewer' OR [UploadedByRole]='Investigator' OR [UploadedByRole]='Management' OR [UploadedByRole]='Submitter'),
    CONSTRAINT [CK_Attachment_Visibility] CHECK ([Visibility]='Restricted' OR [Visibility]='CaseTeam' OR [Visibility]='Shared'),
    CONSTRAINT [FK_Attachment_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_Attachment_Communication] FOREIGN KEY ([CommunicationId], [CaseId]) REFERENCES [grv].[Communication] ([Id], [CaseId]),
    CONSTRAINT [FK_Attachment_InvestigationNote] FOREIGN KEY ([NoteId], [CaseId]) REFERENCES [grv].[InvestigationNote] ([Id], [CaseId]),
    CONSTRAINT [UQ_Attachment_StorageKey] UNIQUE NONCLUSTERED ([StorageKey] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Attachment_CaseId]
    ON [grv].[Attachment]([CaseId] ASC)
    INCLUDE([Visibility], [RemovedAtUtc]);


GO
CREATE NONCLUSTERED INDEX [IX_Attachment_NoteId_CaseId]
    ON [grv].[Attachment]([NoteId] ASC, [CaseId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Attachment_CommunicationId_CaseId]
    ON [grv].[Attachment]([CommunicationId] ASC, [CaseId] ASC);


GO
-- A grievance file's row is fixed once written: who uploaded it, its visibility, its name, type, size, hash, storage key and case never
-- change (the API never moves a file to another case or another audience; RemovedAtUtc is not used by the API either, so it is fixed
-- too). Only the modification stamp may move. A file is deleted only with its draft: either explicitly while the case is still a Draft,
-- or by the ON DELETE CASCADE of a draft that is being deleted (the case row is then already gone when this trigger runs, and
-- TR_Case_SubmittedIsFixed has made sure only a draft is deleted). THROW 51102.
CREATE TRIGGER [grv].[TR_Attachment_Fixed]
ON [grv].[Attachment]
AFTER UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM deleted AS d
        LEFT JOIN inserted AS i ON i.[Id] = d.[Id]
        JOIN [grv].[Case] AS c ON c.[Id] = d.[CaseId]
        WHERE i.[Id] IS NULL AND c.[Status] <> 'Draft')
        THROW 51102, N'A file of a submitted grievance case cannot be deleted.', 1;

    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE NOT EXISTS (
            SELECT i.[CaseId], i.[CommunicationId], i.[NoteId], i.[Visibility], i.[UploadedByRole], i.[UploadedByUserId],
                   i.[FileName], i.[ContentType], i.[SizeBytes], i.[StorageKey], i.[Sha256], i.[UploadedAtUtc], i.[RemovedAtUtc],
                   i.[CreatedAtUtc]
            INTERSECT
            SELECT d.[CaseId], d.[CommunicationId], d.[NoteId], d.[Visibility], d.[UploadedByRole], d.[UploadedByUserId],
                   d.[FileName], d.[ContentType], d.[SizeBytes], d.[StorageKey], d.[Sha256], d.[UploadedAtUtc], d.[RemovedAtUtc],
                   d.[CreatedAtUtc]))
        THROW 51102, N'A grievance file cannot be changed once it is stored.', 1;
END;