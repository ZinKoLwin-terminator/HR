-- An announcement: Draft -> Scheduled or Published; Scheduled -> Published (the API's publisher) or back to Draft;
-- Published -> Withdrawn. Expiry is not a status: a published row past ExpiresAtUtc is simply no longer shown.
CREATE TABLE [ann].[Announcement]
(
    [Id]                int            IDENTITY (1, 1) NOT NULL,
    -- As long as app.Notification.Title: the notification carries it.
    [Title]             nvarchar(120)  NOT NULL,
    [Summary]           nvarchar(300)  NOT NULL,
    -- Plain text, never HTML. The API limits it to 10000 characters.
    [Body]              nvarchar(max)  NOT NULL,
    [Category]          varchar(30)    NOT NULL CONSTRAINT [DF_Announcement_Category] DEFAULT ('General'),
    [Priority]          varchar(30)    NOT NULL CONSTRAINT [DF_Announcement_Priority] DEFAULT ('Normal'),
    [IsPinned]          bit            NOT NULL CONSTRAINT [DF_Announcement_IsPinned] DEFAULT (0),
    [RequiresAck]       bit            NOT NULL CONSTRAINT [DF_Announcement_RequiresAck] DEFAULT (0),
    -- 1: everybody, and ann.Audience has no rows for it.
    [AppliesToAll]      bit            NOT NULL CONSTRAINT [DF_Announcement_AppliesToAll] DEFAULT (0),
    [Status]            varchar(30)    NOT NULL CONSTRAINT [DF_Announcement_Status] DEFAULT ('Draft'),
    [PublishAtUtc]      datetime2(3)   NULL,
    [ExpiresAtUtc]      datetime2(3)   NULL,
    -- Who published or scheduled it, with a display-name snapshot.
    [PublishedByUserId] int            NULL,
    [PublishedByName]   nvarchar(130)  NULL,
    [CreatedAtUtc]      datetime2(3)   NOT NULL CONSTRAINT [DF_Announcement_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]   int            NULL,
    [ModifiedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_Announcement_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId]  int            NULL,
    [RowVersion]        rowversion     NOT NULL,
    CONSTRAINT [PK_Announcement] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [CK_Announcement_Category] CHECK ([Category] IN ('General', 'Policy', 'Event', 'Holiday', 'Safety')),
    CONSTRAINT [CK_Announcement_Priority] CHECK ([Priority] IN ('Normal', 'Important', 'Urgent')),
    CONSTRAINT [CK_Announcement_Status] CHECK ([Status] IN ('Draft', 'Scheduled', 'Published', 'Withdrawn')),
    CONSTRAINT [CK_Announcement_Published] CHECK (([Status] = 'Draft' AND [PublishAtUtc] IS NULL AND [PublishedByUserId] IS NULL AND [PublishedByName] IS NULL)
        OR ([Status] <> 'Draft' AND [PublishAtUtc] IS NOT NULL AND [PublishedByUserId] IS NOT NULL AND [PublishedByName] IS NOT NULL)),
    CONSTRAINT [CK_Announcement_ExpiresAt] CHECK ([ExpiresAtUtc] IS NULL OR [PublishAtUtc] IS NULL OR [ExpiresAtUtc] > [PublishAtUtc])
);
GO

CREATE NONCLUSTERED INDEX [IX_Announcement_Status_PublishAtUtc]
    ON [ann].[Announcement] ([Status], [PublishAtUtc] DESC);
