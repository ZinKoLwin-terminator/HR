CREATE TABLE [sec].[RolePermission] (
    [RoleId]          INT           NOT NULL,
    [ModuleKey]       VARCHAR (30)  NOT NULL,
    [Action]          VARCHAR (30)  NOT NULL,
    [ViewAction]      AS            (CONVERT([varchar](30),'View')) PERSISTED NOT NULL,
    [CreatedAtUtc]    DATETIME2 (3) CONSTRAINT [DF_RolePermission_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId] INT           NULL,
    CONSTRAINT [PK_RolePermission] PRIMARY KEY CLUSTERED ([RoleId] ASC, [ModuleKey] ASC, [Action] ASC),
    CONSTRAINT [FK_RolePermission_PermissionModuleAction] FOREIGN KEY ([ModuleKey], [Action]) REFERENCES [sec].[PermissionModuleAction] ([ModuleKey], [Action]),
    CONSTRAINT [FK_RolePermission_Role] FOREIGN KEY ([RoleId]) REFERENCES [sec].[Role] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_RolePermission_ViewGrant] FOREIGN KEY ([RoleId], [ModuleKey], [ViewAction]) REFERENCES [sec].[RolePermission] ([RoleId], [ModuleKey], [Action])
);


GO
CREATE NONCLUSTERED INDEX [IX_RolePermission_ModuleKey_Action]
    ON [sec].[RolePermission]([ModuleKey] ASC, [Action] ASC);

