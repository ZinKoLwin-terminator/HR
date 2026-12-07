CREATE TABLE [app].[Notification] (
    [Id]              BIGINT         IDENTITY (1, 1) NOT NULL,
    [RecipientUserId] INT            NULL,
    [Title]           NVARCHAR (120) NOT NULL,
    [Message]         NVARCHAR (500) NOT NULL,
    [Icon]            VARCHAR (40)   NOT NULL,
    [Link]            NVARCHAR (300) NULL,
    [CreatedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Notification_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [IsRead]          BIT            CONSTRAINT [DF_Notification_IsRead] DEFAULT ((0)) NOT NULL,
    [ReadAtUtc]       DATETIME2 (3)  NULL,
    CONSTRAINT [PK_Notification] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Notification_ReadAt] CHECK ([IsRead]=(0) AND [ReadAtUtc] IS NULL OR [IsRead]=(1) AND [ReadAtUtc] IS NOT NULL),
    CONSTRAINT [FK_Notification_AppUser_RecipientUserId] FOREIGN KEY ([RecipientUserId]) REFERENCES [sec].[AppUser] ([Id]) ON DELETE CASCADE
);


GO
CREATE NONCLUSTERED INDEX [IX_Notification_RecipientUserId_CreatedAtUtc]
    ON [app].[Notification]([RecipientUserId] ASC, [CreatedAtUtc] DESC)
    INCLUDE([IsRead]);

