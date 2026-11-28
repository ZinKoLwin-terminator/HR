CREATE TABLE [sec].[Role] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [Name]             NVARCHAR (60)  NOT NULL,
    [Description]      NVARCHAR (300) NULL,
    [IsSystem]         BIT            CONSTRAINT [DF_Role_IsSystem] DEFAULT ((0)) NOT NULL,
    [Status]           VARCHAR (30)   CONSTRAINT [DF_Role_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Role_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Role_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Role] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Role_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [CK_Role_SystemRoleActive] CHECK ([IsSystem]=(0) OR [Status]='Active'),
    CONSTRAINT [UQ_Role_Name] UNIQUE NONCLUSTERED ([Name] ASC)
);

