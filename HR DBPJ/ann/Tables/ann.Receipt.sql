-- The first time a user opened an announcement, and when they confirmed it (RequiresAck). One row per user.
CREATE TABLE [ann].[Receipt]
(
    [Id]                int          IDENTITY (1, 1) NOT NULL,
    [AnnouncementId]    int          NOT NULL,
    [UserId]            int          NOT NULL,
    [ReadAtUtc]         datetime2(3) NOT NULL,
    [AcknowledgedAtUtc] datetime2(3) NULL,
    CONSTRAINT [PK_Receipt] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [UQ_Receipt_AnnouncementId_UserId] UNIQUE ([AnnouncementId], [UserId]),
    -- No cascade: an announcement people have read is withdrawn, never deleted.
    CONSTRAINT [FK_Receipt_Announcement] FOREIGN KEY ([AnnouncementId]) REFERENCES [ann].[Announcement] ([Id]),
    CONSTRAINT [FK_Receipt_AppUser_UserId] FOREIGN KEY ([UserId]) REFERENCES [sec].[AppUser] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_Receipt_AcknowledgedAtUtc] CHECK ([AcknowledgedAtUtc] IS NULL OR [AcknowledgedAtUtc] >= [ReadAtUtc])
);
GO

CREATE NONCLUSTERED INDEX [IX_Receipt_UserId] ON [ann].[Receipt] ([UserId]);
