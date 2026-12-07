CREATE TABLE [rec].[JobOpening] (
    [Id]                      INT            IDENTITY (1, 1) NOT NULL,
    [Code]                    NVARCHAR (20)  NOT NULL,
    [Title]                   NVARCHAR (80)  NOT NULL,
    [DepartmentId]            INT            NOT NULL,
    [HiringManagerEmployeeId] INT            NOT NULL,
    [EmploymentType]          VARCHAR (30)   NOT NULL,
    [Vacancies]               SMALLINT       NOT NULL,
    [PostedOn]                DATE           NOT NULL,
    [ClosingDate]             DATE           NOT NULL,
    [Description]             NVARCHAR (500) NULL,
    [Status]                  VARCHAR (30)   CONSTRAINT [DF_JobOpening_Status] DEFAULT ('Draft') NOT NULL,
    [CreatedAtUtc]            DATETIME2 (3)  CONSTRAINT [DF_JobOpening_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]         INT            NULL,
    [ModifiedAtUtc]           DATETIME2 (3)  CONSTRAINT [DF_JobOpening_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]        INT            NULL,
    [RowVersion]              ROWVERSION     NOT NULL,
    CONSTRAINT [PK_JobOpening] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_JobOpening_ClosingDate] CHECK ([ClosingDate]>=[PostedOn]),
    CONSTRAINT [CK_JobOpening_Code] CHECK ([Code] like (N'JOB-[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'JOB-____-%[^0-9]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_JobOpening_EmploymentType] CHECK ([EmploymentType]='Internship' OR [EmploymentType]='Contract' OR [EmploymentType]='Part-time' OR [EmploymentType]='Full-time'),
    CONSTRAINT [CK_JobOpening_Status] CHECK ([Status]='Filled' OR [Status]='Closed' OR [Status]='On Hold' OR [Status]='Open' OR [Status]='Draft'),
    CONSTRAINT [CK_JobOpening_Vacancies] CHECK ([Vacancies]>=(1) AND [Vacancies]<=(50)),
    CONSTRAINT [FK_JobOpening_Department] FOREIGN KEY ([DepartmentId]) REFERENCES [org].[Department] ([Id]),
    CONSTRAINT [FK_JobOpening_Employee_HiringManagerEmployeeId] FOREIGN KEY ([HiringManagerEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_JobOpening_Code] UNIQUE NONCLUSTERED ([Code] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_JobOpening_Status]
    ON [rec].[JobOpening]([Status] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_JobOpening_HiringManagerEmployeeId]
    ON [rec].[JobOpening]([HiringManagerEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_JobOpening_DepartmentId]
    ON [rec].[JobOpening]([DepartmentId] ASC);

