CREATE TABLE [kpi].[Attachment] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [ScorecardItemId]  INT            NOT NULL,
    [FileName]         NVARCHAR (260) NOT NULL,
    [ContentType]      VARCHAR (100)  NOT NULL,
    [SizeBytes]        BIGINT         NOT NULL,
    [StorageKey]       CHAR (32)      NOT NULL,
    [UploadedOn]       DATE           NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Attachment_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Attachment_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Attachment] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Attachment_SizeBytes] CHECK ([SizeBytes]>(0) AND [SizeBytes]<=(10485760)),
    CONSTRAINT [CK_Attachment_StorageKey] CHECK (NOT [StorageKey] like ('%[^0-9a-f]%') collate Latin1_General_BIN2),
    CONSTRAINT [FK_Attachment_ScorecardItem] FOREIGN KEY ([ScorecardItemId]) REFERENCES [kpi].[ScorecardItem] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_Attachment_StorageKey] UNIQUE NONCLUSTERED ([StorageKey] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Attachment_ScorecardItemId]
    ON [kpi].[Attachment]([ScorecardItemId] ASC);

