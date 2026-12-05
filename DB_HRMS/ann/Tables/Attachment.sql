CREATE TABLE [ann].[Attachment] (
    [Id]             INT            IDENTITY (1, 1) NOT NULL,
    [AnnouncementId] INT            NOT NULL,
    [IsCover]        BIT            CONSTRAINT [DF_Attachment_IsCover] DEFAULT ((0)) NOT NULL,
    [FileName]       NVARCHAR (260) NOT NULL,
    [ContentType]    VARCHAR (100)  NOT NULL,
    [SizeBytes]      BIGINT         NOT NULL,
    [StorageKey]     CHAR (32)      NOT NULL,
    [Sha256]         BINARY (32)    NOT NULL,
    [UploadedAtUtc]  DATETIME2 (3)  CONSTRAINT [DF_Attachment_UploadedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    CONSTRAINT [PK_Attachment] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Attachment_ContentType] CHECK ([ContentType]='image/jpeg' OR [ContentType]='image/png' OR [ContentType]='application/pdf'),
    CONSTRAINT [CK_Attachment_Cover] CHECK ([IsCover]=(0) OR [ContentType]<>'application/pdf'),
    CONSTRAINT [CK_Attachment_SizeBytes] CHECK ([SizeBytes]>(0) AND [SizeBytes]<=(10485760)),
    CONSTRAINT [CK_Attachment_StorageKey] CHECK (NOT [StorageKey] like ('%[^0-9a-f]%') collate Latin1_General_BIN2),
    CONSTRAINT [FK_Attachment_Announcement] FOREIGN KEY ([AnnouncementId]) REFERENCES [ann].[Announcement] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_Attachment_StorageKey] UNIQUE NONCLUSTERED ([StorageKey] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Attachment_AnnouncementId]
    ON [ann].[Attachment]([AnnouncementId] ASC);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_Attachment_AnnouncementId_Cover]
    ON [ann].[Attachment]([AnnouncementId] ASC) WHERE ([IsCover]=(1));

