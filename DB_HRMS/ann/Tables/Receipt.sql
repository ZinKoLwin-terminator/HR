CREATE TABLE [ann].[Receipt] (
    [Id]                INT           IDENTITY (1, 1) NOT NULL,
    [AnnouncementId]    INT           NOT NULL,
    [UserId]            INT           NOT NULL,
    [ReadAtUtc]         DATETIME2 (3) NOT NULL,
    [AcknowledgedAtUtc] DATETIME2 (3) NULL,
    CONSTRAINT [PK_Receipt] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Receipt_AcknowledgedAtUtc] CHECK ([AcknowledgedAtUtc] IS NULL OR [AcknowledgedAtUtc]>=[ReadAtUtc]),
    CONSTRAINT [FK_Receipt_Announcement] FOREIGN KEY ([AnnouncementId]) REFERENCES [ann].[Announcement] ([Id]),
    CONSTRAINT [FK_Receipt_AppUser_UserId] FOREIGN KEY ([UserId]) REFERENCES [sec].[AppUser] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_Receipt_AnnouncementId_UserId] UNIQUE NONCLUSTERED ([AnnouncementId] ASC, [UserId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Receipt_UserId]
    ON [ann].[Receipt]([UserId] ASC);

