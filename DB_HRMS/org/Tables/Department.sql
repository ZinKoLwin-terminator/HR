CREATE TABLE [org].[Department] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [CompanyId]        INT            NOT NULL,
    [BranchId]         INT            NOT NULL,
    [Code]             NVARCHAR (20)  NOT NULL,
    [Name]             NVARCHAR (100) NOT NULL,
    [Description]      NVARCHAR (300) NULL,
    [HeadEmployeeId]   INT            NULL,
    [CostCenter]       NVARCHAR (20)  NULL,
    [Status]           VARCHAR (30)   CONSTRAINT [DF_Department_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Department_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Department_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Department] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Department_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Department_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [FK_Department_Branch] FOREIGN KEY ([BranchId], [CompanyId]) REFERENCES [org].[Branch] ([Id], [CompanyId]),
    CONSTRAINT [FK_Department_Employee_HeadEmployeeId] FOREIGN KEY ([HeadEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_Department_Code] UNIQUE NONCLUSTERED ([Code] ASC),
    CONSTRAINT [UQ_Department_Id_BranchId] UNIQUE NONCLUSTERED ([Id] ASC, [BranchId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Department_HeadEmployeeId]
    ON [org].[Department]([HeadEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Department_BranchId_CompanyId]
    ON [org].[Department]([BranchId] ASC, [CompanyId] ASC);

