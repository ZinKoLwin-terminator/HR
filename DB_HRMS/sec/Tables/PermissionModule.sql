CREATE TABLE [sec].[PermissionModule] (
    [ModuleKey] VARCHAR (30)  NOT NULL,
    [Label]     NVARCHAR (60) NOT NULL,
    [SortOrder] SMALLINT      NOT NULL,
    CONSTRAINT [PK_PermissionModule] PRIMARY KEY CLUSTERED ([ModuleKey] ASC),
    CONSTRAINT [UQ_PermissionModule_SortOrder] UNIQUE NONCLUSTERED ([SortOrder] ASC)
);

