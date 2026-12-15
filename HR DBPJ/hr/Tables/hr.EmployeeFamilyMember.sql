-- Family members of an employee (personal data: employees:ViewSensitive / EditSensitive in the API, never in reporting).
-- "IsDependent" is informational only; payroll does not read it.
CREATE TABLE [hr].[EmployeeFamilyMember]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       int            NOT NULL,
    [Name]             nvarchar(80)   NOT NULL,
    [Relationship]     varchar(30)    NOT NULL,
    [DateOfBirth]      date           NULL,
    [Occupation]       nvarchar(80)   NULL,
    [Phone]            nvarchar(25)   NULL,
    [IsDependent]      bit            NOT NULL CONSTRAINT [DF_EmployeeFamilyMember_IsDependent] DEFAULT (0),
    [CreatedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeFamilyMember_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int            NULL,
    [ModifiedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeFamilyMember_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int            NULL,
    [RowVersion]       rowversion     NOT NULL,
    CONSTRAINT [PK_EmployeeFamilyMember] PRIMARY KEY CLUSTERED ([Id]),
    -- Removed with their employee.
    CONSTRAINT [FK_EmployeeFamilyMember_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_EmployeeFamilyMember_Relationship] CHECK ([Relationship] IN ('Spouse', 'Child', 'Father', 'Mother', 'Sibling', 'Other'))
);
GO

CREATE NONCLUSTERED INDEX [IX_EmployeeFamilyMember_EmployeeId] ON [hr].[EmployeeFamilyMember] ([EmployeeId]);
