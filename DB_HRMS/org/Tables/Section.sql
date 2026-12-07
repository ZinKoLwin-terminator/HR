CREATE TABLE [org].[Section] (
    [Id]                   INT            IDENTITY (1, 1) NOT NULL,
    [DepartmentId]         INT            NOT NULL,
    [Code]                 NVARCHAR (20)  NOT NULL,
    [Name]                 NVARCHAR (100) NOT NULL,
    [Description]          NVARCHAR (300) NULL,
    [SupervisorEmployeeId] INT            NULL,
    [Status]               VARCHAR (30)   CONSTRAINT [DF_Section_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]         DATETIME2 (3)  CONSTRAINT [DF_Section_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]      INT            NULL,
    [ModifiedAtUtc]        DATETIME2 (3)  CONSTRAINT [DF_Section_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]     INT            NULL,
    [RowVersion]           ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Section] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Section_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Section_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [FK_Section_Department] FOREIGN KEY ([DepartmentId]) REFERENCES [org].[Department] ([Id]),
    CONSTRAINT [FK_Section_Employee_SupervisorEmployeeId] FOREIGN KEY ([SupervisorEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_Section_Code] UNIQUE NONCLUSTERED ([Code] ASC),
    CONSTRAINT [UQ_Section_Id_DepartmentId] UNIQUE NONCLUSTERED ([Id] ASC, [DepartmentId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Section_DepartmentId]
    ON [org].[Section]([DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Section_SupervisorEmployeeId]
    ON [org].[Section]([SupervisorEmployeeId] ASC);

