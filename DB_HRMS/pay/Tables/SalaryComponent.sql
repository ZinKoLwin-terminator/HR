CREATE TABLE [pay].[SalaryComponent] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [Code]             NVARCHAR (20)   NOT NULL,
    [Name]             NVARCHAR (60)   NOT NULL,
    [Type]             VARCHAR (30)    NOT NULL,
    [Calculation]      VARCHAR (30)    NOT NULL,
    [Value]            DECIMAL (18, 2) NOT NULL,
    [Description]      NVARCHAR (250)  NULL,
    [Status]           VARCHAR (30)    CONSTRAINT [DF_SalaryComponent_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_SalaryComponent_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT             NULL,
    [ModifiedAtUtc]    DATETIME2 (3)   CONSTRAINT [DF_SalaryComponent_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT             NULL,
    [RowVersion]       ROWVERSION      NOT NULL,
    CONSTRAINT [PK_SalaryComponent] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_SalaryComponent_Calculation] CHECK ([Calculation]='PercentOfGross' OR [Calculation]='PercentOfBasic' OR [Calculation]='Fixed'),
    CONSTRAINT [CK_SalaryComponent_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_SalaryComponent_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [CK_SalaryComponent_Type] CHECK ([Type]='Deduction' OR [Type]='Earning'),
    CONSTRAINT [CK_SalaryComponent_Value] CHECK ([Value]>(0) AND ([Calculation]='Fixed' OR [Value]<=(100))),
    CONSTRAINT [UQ_SalaryComponent_Code] UNIQUE NONCLUSTERED ([Code] ASC)
);

