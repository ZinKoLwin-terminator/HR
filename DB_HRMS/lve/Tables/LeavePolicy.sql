CREATE TABLE [lve].[LeavePolicy] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [Name]             NVARCHAR (100) NOT NULL,
    [LeaveTypeId]      INT            NOT NULL,
    [JobGradeId]       INT            NULL,
    [EmploymentType]   VARCHAR (30)   NULL,
    [DaysPerYear]      DECIMAL (5, 1) NOT NULL,
    [Accrual]          VARCHAR (30)   NOT NULL,
    [MinServiceMonths] SMALLINT       CONSTRAINT [DF_LeavePolicy_MinServiceMonths] DEFAULT ((0)) NOT NULL,
    [Status]           VARCHAR (30)   CONSTRAINT [DF_LeavePolicy_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_LeavePolicy_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_LeavePolicy_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_LeavePolicy] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_LeavePolicy_Accrual] CHECK ([Accrual]='Monthly' OR [Accrual]='Upfront'),
    CONSTRAINT [CK_LeavePolicy_DaysPerYear] CHECK ([DaysPerYear]>=(0)),
    CONSTRAINT [CK_LeavePolicy_EmploymentType] CHECK ([EmploymentType]='Intern' OR [EmploymentType]='Contract' OR [EmploymentType]='Part-time' OR [EmploymentType]='Full-time'),
    CONSTRAINT [CK_LeavePolicy_MinServiceMonths] CHECK ([MinServiceMonths]>=(0)),
    CONSTRAINT [CK_LeavePolicy_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [FK_LeavePolicy_JobGrade] FOREIGN KEY ([JobGradeId]) REFERENCES [org].[JobGrade] ([Id]),
    CONSTRAINT [FK_LeavePolicy_LeaveType] FOREIGN KEY ([LeaveTypeId]) REFERENCES [lve].[LeaveType] ([Id]),
    CONSTRAINT [UQ_LeavePolicy_Name] UNIQUE NONCLUSTERED ([Name] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_LeavePolicy_JobGradeId]
    ON [lve].[LeavePolicy]([JobGradeId] ASC);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_LeavePolicy_ActiveGroup]
    ON [lve].[LeavePolicy]([LeaveTypeId] ASC, [JobGradeId] ASC, [EmploymentType] ASC) WHERE ([Status]='Active');


GO
CREATE NONCLUSTERED INDEX [IX_LeavePolicy_LeaveTypeId]
    ON [lve].[LeavePolicy]([LeaveTypeId] ASC);

