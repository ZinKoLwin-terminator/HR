CREATE TABLE [kpi].[Category] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [Code]             NVARCHAR (20)  NOT NULL,
    [Name]             NVARCHAR (100) NOT NULL,
    [Description]      NVARCHAR (300) NULL,
    [Status]           VARCHAR (30)   CONSTRAINT [DF_Category_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Category_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Category_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Category] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Category_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Category_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [UQ_Category_Code] UNIQUE NONCLUSTERED ([Code] ASC),
    CONSTRAINT [UQ_Category_Name] UNIQUE NONCLUSTERED ([Name] ASC)
);

