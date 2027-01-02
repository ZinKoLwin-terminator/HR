-- A phone that receives push notifications. One row per app install; registering again moves it to the caller.
CREATE TABLE [app].[PushDevice]
(
    [Id]           int           IDENTITY (1, 1) NOT NULL,
    [UserId]       int           NOT NULL,
    -- The app's install id: the same value that names its mobile session.
    [DeviceId]     nvarchar(100) NOT NULL,
    [Platform]     varchar(10)   NOT NULL,
    -- The Firebase Cloud Messaging registration token.
    [Token]        nvarchar(512) NOT NULL,
    [UpdatedAtUtc] datetime2(3)  NOT NULL CONSTRAINT [DF_PushDevice_UpdatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [PK_PushDevice] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [FK_PushDevice_AppUser_UserId] FOREIGN KEY ([UserId]) REFERENCES [sec].[AppUser] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_PushDevice_DeviceId] UNIQUE ([DeviceId]),
    CONSTRAINT [UQ_PushDevice_Token] UNIQUE ([Token]),
    CONSTRAINT [CK_PushDevice_Platform] CHECK ([Platform] IN ('android', 'ios'))
);
GO

CREATE NONCLUSTERED INDEX [IX_PushDevice_UserId]
    ON [app].[PushDevice] ([UserId]);
