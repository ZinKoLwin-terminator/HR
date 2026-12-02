-- A file of an announcement (PDF, PNG or JPEG). Metadata only: the file lives in the API's announcement file storage
-- (Announcement:FileFolder) under StorageKey, a server-generated key (32 hex characters, never a user-supplied path or name).
CREATE TABLE [ann].[Attachment]
(
    [Id]             int            IDENTITY (1, 1) NOT NULL,
    [AnnouncementId] int            NOT NULL,
    -- The picture shown on top of the announcement (an image, at most one).
    [IsCover]        bit            NOT NULL CONSTRAINT [DF_Attachment_IsCover] DEFAULT (0),
    [FileName]       nvarchar(260)  NOT NULL,
    [ContentType]    varchar(100)   NOT NULL,
    [SizeBytes]      bigint         NOT NULL,
    [StorageKey]     char(32)       NOT NULL,
    [Sha256]         binary(32)     NOT NULL,
    [UploadedAtUtc]  datetime2(3)   NOT NULL CONSTRAINT [DF_Attachment_UploadedAtUtc] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [PK_Attachment] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [UQ_Attachment_StorageKey] UNIQUE ([StorageKey]),
    -- Removed with a deleted draft. The API deletes the files.
    CONSTRAINT [FK_Attachment_Announcement] FOREIGN KEY ([AnnouncementId]) REFERENCES [ann].[Announcement] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_Attachment_ContentType] CHECK ([ContentType] IN ('application/pdf', 'image/png', 'image/jpeg')),
    CONSTRAINT [CK_Attachment_Cover] CHECK ([IsCover] = 0 OR [ContentType] <> 'application/pdf'),
    -- At most 10 MB per file.
    CONSTRAINT [CK_Attachment_SizeBytes] CHECK ([SizeBytes] > 0 AND [SizeBytes] <= 10485760),
    CONSTRAINT [CK_Attachment_StorageKey] CHECK ([StorageKey] NOT LIKE '%[^0-9a-f]%' COLLATE Latin1_General_BIN2)
);
GO

CREATE NONCLUSTERED INDEX [IX_Attachment_AnnouncementId] ON [ann].[Attachment] ([AnnouncementId]);
GO

CREATE UNIQUE NONCLUSTERED INDEX [UQ_Attachment_AnnouncementId_Cover] ON [ann].[Attachment] ([AnnouncementId]) WHERE [IsCover] = 1;
