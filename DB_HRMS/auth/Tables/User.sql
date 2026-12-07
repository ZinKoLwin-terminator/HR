CREATE TABLE [auth].[User] (
    [Id]                   NVARCHAR (450)     NOT NULL,
    [UserName]             NVARCHAR (256)     NULL,
    [NormalizedUserName]   NVARCHAR (256)     NULL,
    [Email]                NVARCHAR (256)     NULL,
    [NormalizedEmail]      NVARCHAR (256)     NULL,
    [EmailConfirmed]       BIT                CONSTRAINT [DF_User_EmailConfirmed] DEFAULT ((0)) NOT NULL,
    [PasswordHash]         NVARCHAR (MAX)     NULL,
    [SecurityStamp]        NVARCHAR (MAX)     NULL,
    [ConcurrencyStamp]     NVARCHAR (MAX)     NULL,
    [PhoneNumber]          NVARCHAR (50)      NULL,
    [PhoneNumberConfirmed] BIT                CONSTRAINT [DF_User_PhoneNumberConfirmed] DEFAULT ((0)) NOT NULL,
    [TwoFactorEnabled]     BIT                CONSTRAINT [DF_User_TwoFactorEnabled] DEFAULT ((0)) NOT NULL,
    [LockoutEnd]           DATETIMEOFFSET (7) NULL,
    [LockoutEnabled]       BIT                CONSTRAINT [DF_User_LockoutEnabled] DEFAULT ((1)) NOT NULL,
    [AccessFailedCount]    INT                CONSTRAINT [DF_User_AccessFailedCount] DEFAULT ((0)) NOT NULL,
    CONSTRAINT [PK_User] PRIMARY KEY CLUSTERED ([Id] ASC)
);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_User_NormalizedUserName]
    ON [auth].[User]([NormalizedUserName] ASC) WHERE ([NormalizedUserName] IS NOT NULL);


GO
CREATE NONCLUSTERED INDEX [IX_User_NormalizedEmail]
    ON [auth].[User]([NormalizedEmail] ASC);

