-- Degrees, diplomas, certificates and training of an employee (personal data: employees:ViewSensitive / EditSensitive in the API).
-- "Not after the current year" depends on today's date, so the API checks it; the constraint only bounds the value.
CREATE TABLE [hr].[EmployeeQualification]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       int            NOT NULL,
    [Type]             varchar(30)    NOT NULL,
    [Name]             nvarchar(150)  NOT NULL,
    [Institution]      nvarchar(150)  NOT NULL,
    [FieldOfStudy]     nvarchar(100)  NULL,
    [YearCompleted]    smallint       NULL,
    [Grade]            nvarchar(40)   NULL,
    [CreatedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeQualification_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int            NULL,
    [ModifiedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeQualification_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int            NULL,
    [RowVersion]       rowversion     NOT NULL,
    CONSTRAINT [PK_EmployeeQualification] PRIMARY KEY CLUSTERED ([Id]),
    -- Removed with their employee.
    CONSTRAINT [FK_EmployeeQualification_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_EmployeeQualification_Type] CHECK ([Type] IN ('Degree', 'Diploma', 'Certificate', 'Training')),
    CONSTRAINT [CK_EmployeeQualification_YearCompleted] CHECK ([YearCompleted] BETWEEN 1900 AND 2100)
);
GO

CREATE NONCLUSTERED INDEX [IX_EmployeeQualification_EmployeeId] ON [hr].[EmployeeQualification] ([EmployeeId]);
