-- Employment before joining (personal data: employees:ViewSensitive / EditSensitive in the API).
-- "Not in the future" depends on today's date, so the API checks it, not a constraint.
CREATE TABLE [hr].[EmployeeWorkExperience]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       int            NOT NULL,
    [CompanyName]      nvarchar(120)  NOT NULL,
    [JobTitle]         nvarchar(100)  NOT NULL,
    [StartDate]        date           NOT NULL,
    [EndDate]          date           NULL,
    [Responsibilities] nvarchar(1000) NULL,
    [ReasonForLeaving] nvarchar(300)  NULL,
    [CreatedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeWorkExperience_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int            NULL,
    [ModifiedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeWorkExperience_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int            NULL,
    [RowVersion]       rowversion     NOT NULL,
    CONSTRAINT [PK_EmployeeWorkExperience] PRIMARY KEY CLUSTERED ([Id]),
    -- Removed with their employee.
    CONSTRAINT [FK_EmployeeWorkExperience_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_EmployeeWorkExperience_EndDate] CHECK ([EndDate] >= [StartDate])
);
GO

-- Finds an employee's rows (the API reads them by EmployeeId and sorts newest first in memory). StartDate is a trailing key
-- for queries that filter or order one employee's experience by date; nothing relies on it today.
CREATE NONCLUSTERED INDEX [IX_EmployeeWorkExperience_EmployeeId_StartDate] ON [hr].[EmployeeWorkExperience] ([EmployeeId], [StartDate]);
