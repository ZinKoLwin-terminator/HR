CREATE TABLE [org].[JobGrade] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [Code]             NVARCHAR (20)   NOT NULL,
    [Name]             NVARCHAR (60)   NOT NULL,
    [Level]            SMALLINT        NOT NULL,
    [MinSalary]        DECIMAL (18, 2) NOT NULL,
    [MaxSalary]        DECIMAL (18, 2) NOT NULL,
    [Description]      NVARCHAR (300)  NULL,
    [Status]           VARCHAR (30)    CONSTRAINT [DF_JobGrade_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_JobGrade_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT             NULL,
    [ModifiedAtUtc]    DATETIME2 (3)   CONSTRAINT [DF_JobGrade_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT             NULL,
    [RowVersion]       ROWVERSION      NOT NULL,
    CONSTRAINT [PK_JobGrade] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_JobGrade_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_JobGrade_Level] CHECK ([Level]>=(1)),
    CONSTRAINT [CK_JobGrade_MinSalary] CHECK ([MinSalary]>=(0)),
    CONSTRAINT [CK_JobGrade_SalaryBand] CHECK ([MaxSalary]>=[MinSalary]),
    CONSTRAINT [CK_JobGrade_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [UQ_JobGrade_Code] UNIQUE NONCLUSTERED ([Code] ASC)
);

