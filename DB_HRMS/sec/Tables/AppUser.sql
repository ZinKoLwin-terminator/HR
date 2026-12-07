CREATE TABLE [sec].[AppUser] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       INT            NULL,
    [DisplayName]      NVARCHAR (130) NOT NULL,
    [Email]            NVARCHAR (120) NOT NULL,
    [RoleId]           INT            NOT NULL,
    [Status]           VARCHAR (30)   CONSTRAINT [DF_AppUser_Status] DEFAULT ('Active') NOT NULL,
    [LastLoginAtUtc]   DATETIME2 (3)  NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_AppUser_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_AppUser_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    [ExternalSubject]  NVARCHAR (450) NULL,
    CONSTRAINT [PK_AppUser] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_AppUser_Status] CHECK ([Status]='Locked' OR [Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [FK_AppUser_AuthUser_ExternalSubject] FOREIGN KEY ([ExternalSubject]) REFERENCES [auth].[User] ([Id]),
    CONSTRAINT [FK_AppUser_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_AppUser_Role] FOREIGN KEY ([RoleId]) REFERENCES [sec].[Role] ([Id]),
    CONSTRAINT [UQ_AppUser_Email] UNIQUE NONCLUSTERED ([Email] ASC)
);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_AppUser_ExternalSubject]
    ON [sec].[AppUser]([ExternalSubject] ASC) WHERE ([ExternalSubject] IS NOT NULL);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_AppUser_EmployeeId]
    ON [sec].[AppUser]([EmployeeId] ASC) WHERE ([EmployeeId] IS NOT NULL);


GO
CREATE NONCLUSTERED INDEX [IX_AppUser_RoleId]
    ON [sec].[AppUser]([RoleId] ASC)
    INCLUDE([Status]);

