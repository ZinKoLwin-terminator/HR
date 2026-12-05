CREATE TABLE [ann].[Announcement] (
    [Id]                INT            IDENTITY (1, 1) NOT NULL,
    [Title]             NVARCHAR (120) NOT NULL,
    [Summary]           NVARCHAR (300) NOT NULL,
    [Body]              NVARCHAR (MAX) NOT NULL,
    [Category]          VARCHAR (30)   CONSTRAINT [DF_Announcement_Category] DEFAULT ('General') NOT NULL,
    [Priority]          VARCHAR (30)   CONSTRAINT [DF_Announcement_Priority] DEFAULT ('Normal') NOT NULL,
    [IsPinned]          BIT            CONSTRAINT [DF_Announcement_IsPinned] DEFAULT ((0)) NOT NULL,
    [RequiresAck]       BIT            CONSTRAINT [DF_Announcement_RequiresAck] DEFAULT ((0)) NOT NULL,
    [AppliesToAll]      BIT            CONSTRAINT [DF_Announcement_AppliesToAll] DEFAULT ((0)) NOT NULL,
    [Status]            VARCHAR (30)   CONSTRAINT [DF_Announcement_Status] DEFAULT ('Draft') NOT NULL,
    [PublishAtUtc]      DATETIME2 (3)  NULL,
    [ExpiresAtUtc]      DATETIME2 (3)  NULL,
    [PublishedByUserId] INT            NULL,
    [PublishedByName]   NVARCHAR (130) NULL,
    [CreatedAtUtc]      DATETIME2 (3)  CONSTRAINT [DF_Announcement_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT            NULL,
    [ModifiedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Announcement_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT            NULL,
    [RowVersion]        ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Announcement] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Announcement_Category] CHECK ([Category]='Safety' OR [Category]='Holiday' OR [Category]='Event' OR [Category]='Policy' OR [Category]='General'),
    CONSTRAINT [CK_Announcement_ExpiresAt] CHECK ([ExpiresAtUtc] IS NULL OR [PublishAtUtc] IS NULL OR [ExpiresAtUtc]>[PublishAtUtc]),
    CONSTRAINT [CK_Announcement_Priority] CHECK ([Priority]='Urgent' OR [Priority]='Important' OR [Priority]='Normal'),
    CONSTRAINT [CK_Announcement_Published] CHECK ([Status]='Draft' AND [PublishAtUtc] IS NULL AND [PublishedByUserId] IS NULL AND [PublishedByName] IS NULL OR [Status]<>'Draft' AND [PublishAtUtc] IS NOT NULL AND [PublishedByUserId] IS NOT NULL AND [PublishedByName] IS NOT NULL),
    CONSTRAINT [CK_Announcement_Status] CHECK ([Status]='Withdrawn' OR [Status]='Published' OR [Status]='Scheduled' OR [Status]='Draft')
);


GO
CREATE NONCLUSTERED INDEX [IX_Announcement_Status_PublishAtUtc]
    ON [ann].[Announcement]([Status] ASC, [PublishAtUtc] DESC);

