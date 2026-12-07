CREATE TABLE [sec].[PermissionModuleAction] (
    [ModuleKey] VARCHAR (30) NOT NULL,
    [Action]    VARCHAR (30) NOT NULL,
    [SortOrder] SMALLINT     NOT NULL,
    CONSTRAINT [PK_PermissionModuleAction] PRIMARY KEY CLUSTERED ([ModuleKey] ASC, [Action] ASC),
    CONSTRAINT [CK_PermissionModuleAction_Action] CHECK ([Action]='Export' OR [Action]='Import' OR [Action]='EditBlacklist' OR [Action]='ViewBlacklist' OR [Action]='EditBank' OR [Action]='ViewBank' OR [Action]='EditSensitive' OR [Action]='ViewSensitive' OR [Action]='Approve' OR [Action]='Delete' OR [Action]='Edit' OR [Action]='Create' OR [Action]='View'),
    CONSTRAINT [FK_PermissionModuleAction_PermissionModule] FOREIGN KEY ([ModuleKey]) REFERENCES [sec].[PermissionModule] ([ModuleKey])
);

