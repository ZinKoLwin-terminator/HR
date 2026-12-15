CREATE TABLE [hr].[Employee] (
    [Id]                           INT                                                IDENTITY (1, 1) NOT NULL,
    [EmployeeCode]                 NVARCHAR (12)                                      NOT NULL,
    [FirstName]                    NVARCHAR (60)                                      NOT NULL,
    [LastName]                     NVARCHAR (60)                                      NOT NULL,
    [Gender]                       VARCHAR (30)                                       NOT NULL,
    [DateOfBirth]                  DATE                                               NOT NULL,
    [MaritalStatus]                VARCHAR (30)                                       NOT NULL,
    [Nationality]                  NVARCHAR (60)                                      NOT NULL,
    [NationalId]                   NVARCHAR (40)                                      NOT NULL,
    [WorkEmail]                    NVARCHAR (120)                                     NOT NULL,
    [PersonalEmail]                NVARCHAR (120)                                     NULL,
    [Phone]                        NVARCHAR (25)                                      NOT NULL,
    [AlternatePhone]               NVARCHAR (25)                                      NULL,
    [AddressLine1]                 NVARCHAR (120)                                     NOT NULL,
    [AddressLine2]                 NVARCHAR (120)                                     NULL,
    [AddressCity]                  NVARCHAR (60)                                      NOT NULL,
    [AddressState]                 NVARCHAR (60)                                      NULL,
    [AddressPostalCode]            NVARCHAR (12)                                      NULL,
    [AddressCountry]               NVARCHAR (60)                                      NOT NULL,
    [EmergencyContactName]         NVARCHAR (80)                                      NOT NULL,
    [EmergencyContactRelationship] VARCHAR (30)                                       NOT NULL,
    [EmergencyContactPhone]        NVARCHAR (25)                                      NOT NULL,
    [CompanyId]                    INT                                                NOT NULL,
    [BranchId]                     INT                                                NOT NULL,
    [DepartmentId]                 INT                                                NOT NULL,
    [SectionId]                    INT                                                NULL,
    [PositionId]                   INT                                                NOT NULL,
    [JobGradeId]                   INT                                                NOT NULL,
    [ManagerEmployeeId]            INT                                                NULL,
    [ShiftId]                      INT                                                NULL,
    [EmploymentType]               VARCHAR (30)                                       NOT NULL,
    [EmploymentStatus]             VARCHAR (30)                                       NOT NULL,
    [JoiningDate]                  DATE                                               NOT NULL,
    [ProbationEndDate]             DATE                                               NULL,
    [ExitDate]                     DATE                                               NULL,
    [PhotoUrl]                     NVARCHAR (400)                                     NULL,
    [CreatedAtUtc]                 DATETIME2 (3)                                      CONSTRAINT [DF_Employee_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]              INT                                                NULL,
    [ModifiedAtUtc]                DATETIME2 (3)                                      CONSTRAINT [DF_Employee_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]             INT                                                NULL,
    [RowVersion]                   ROWVERSION                                         NOT NULL,
    [ValidFromUtc]                 DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]                   DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    [PaymentMethod]                VARCHAR (10)                                       CONSTRAINT [DF_Employee_PaymentMethod] DEFAULT ('Bank') NOT NULL,
    CONSTRAINT [PK_Employee] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Employee_EmergencyContactRelationship] CHECK ([EmergencyContactRelationship]='Other' OR [EmergencyContactRelationship]='Friend' OR [EmergencyContactRelationship]='Child' OR [EmergencyContactRelationship]='Sibling' OR [EmergencyContactRelationship]='Mother' OR [EmergencyContactRelationship]='Father' OR [EmergencyContactRelationship]='Spouse'),
    CONSTRAINT [CK_Employee_EmployeeCode] CHECK ([EmployeeCode] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [EmployeeCode] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Employee_EmploymentStatus] CHECK ([EmploymentStatus]='Terminated' OR [EmploymentStatus]='Resigned' OR [EmploymentStatus]='Suspended' OR [EmploymentStatus]='On Leave' OR [EmploymentStatus]='Probation' OR [EmploymentStatus]='Active'),
    CONSTRAINT [CK_Employee_EmploymentType] CHECK ([EmploymentType]='Intern' OR [EmploymentType]='Contract' OR [EmploymentType]='Part-time' OR [EmploymentType]='Full-time'),
    CONSTRAINT [CK_Employee_ExitDate] CHECK ([ExitDate]>=[JoiningDate]),
    CONSTRAINT [CK_Employee_ExitDateRequired] CHECK (NOT ([EmploymentStatus]='Terminated' OR [EmploymentStatus]='Resigned') OR [ExitDate] IS NOT NULL),
    CONSTRAINT [CK_Employee_Gender] CHECK ([Gender]='Other' OR [Gender]='Female' OR [Gender]='Male'),
    CONSTRAINT [CK_Employee_ManagerNotSelf] CHECK ([ManagerEmployeeId]<>[Id]),
    CONSTRAINT [CK_Employee_MaritalStatus] CHECK ([MaritalStatus]='Widowed' OR [MaritalStatus]='Divorced' OR [MaritalStatus]='Married' OR [MaritalStatus]='Single'),
    CONSTRAINT [CK_Employee_PaymentMethod] CHECK ([PaymentMethod]='Cash' OR [PaymentMethod]='Bank'),
    CONSTRAINT [CK_Employee_ProbationEndDate] CHECK ([ProbationEndDate]>=[JoiningDate]),
    CONSTRAINT [FK_Employee_Branch] FOREIGN KEY ([BranchId], [CompanyId]) REFERENCES [org].[Branch] ([Id], [CompanyId]),
    CONSTRAINT [FK_Employee_Department] FOREIGN KEY ([DepartmentId], [BranchId]) REFERENCES [org].[Department] ([Id], [BranchId]),
    CONSTRAINT [FK_Employee_Employee_ManagerEmployeeId] FOREIGN KEY ([ManagerEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_Employee_JobGrade] FOREIGN KEY ([JobGradeId]) REFERENCES [org].[JobGrade] ([Id]),
    CONSTRAINT [FK_Employee_Position] FOREIGN KEY ([PositionId], [DepartmentId]) REFERENCES [org].[Position] ([Id], [DepartmentId]),
    CONSTRAINT [FK_Employee_Section] FOREIGN KEY ([SectionId], [DepartmentId]) REFERENCES [org].[Section] ([Id], [DepartmentId]),
    CONSTRAINT [FK_Employee_Shift] FOREIGN KEY ([ShiftId]) REFERENCES [att].[Shift] ([Id]),
    CONSTRAINT [UQ_Employee_EmployeeCode] UNIQUE NONCLUSTERED ([EmployeeCode] ASC),
    CONSTRAINT [UQ_Employee_WorkEmail] UNIQUE NONCLUSTERED ([WorkEmail] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[hr].[EmployeeHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_Employee_PositionId_DepartmentId]
    ON [hr].[Employee]([PositionId] ASC, [DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_BranchId_CompanyId]
    ON [hr].[Employee]([BranchId] ASC, [CompanyId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_JobGradeId]
    ON [hr].[Employee]([JobGradeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_SectionId_DepartmentId]
    ON [hr].[Employee]([SectionId] ASC, [DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_JoiningDate]
    ON [hr].[Employee]([JoiningDate] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_ShiftId]
    ON [hr].[Employee]([ShiftId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_ManagerEmployeeId]
    ON [hr].[Employee]([ManagerEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_DepartmentId_BranchId]
    ON [hr].[Employee]([DepartmentId] ASC, [BranchId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Employee_EmploymentStatus]
    ON [hr].[Employee]([EmploymentStatus] ASC);

