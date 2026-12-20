-- A permission to check in away from the rule of the employee's branch: from DateFrom to DateTo (both days included) at
-- BranchId, or from any place when BranchId is NULL. Read by the location check of punches (att.PunchLocation); it never
-- changes the branch of the employee. Managed in the API with the employee background (employees:ViewSensitive / EditSensitive).
CREATE TABLE [hr].[EmployeeCheckInAllowance]
(
    [Id]               int           IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       int           NOT NULL,
    -- NULL = any place.
    [BranchId]         int           NULL,
    [DateFrom]         date          NOT NULL,
    [DateTo]           date          NOT NULL,
    [Reason]           nvarchar(200) NULL,
    [CreatedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_EmployeeCheckInAllowance_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int           NULL,
    [ModifiedAtUtc]    datetime2(3)  NOT NULL CONSTRAINT [DF_EmployeeCheckInAllowance_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int           NULL,
    [RowVersion]       rowversion    NOT NULL,
    CONSTRAINT [PK_EmployeeCheckInAllowance] PRIMARY KEY CLUSTERED ([Id]),
    -- Removed with their employee.
    CONSTRAINT [FK_EmployeeCheckInAllowance_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    -- A branch that has permissions cannot be deleted (NO ACTION): turning them into "any place" would widen them.
    CONSTRAINT [FK_EmployeeCheckInAllowance_Branch] FOREIGN KEY ([BranchId]) REFERENCES [org].[Branch] ([Id]),
    CONSTRAINT [CK_EmployeeCheckInAllowance_DateTo] CHECK ([DateTo] >= [DateFrom])
);
GO

-- The punch reads an employee's permissions of one day; the date keys serve that and the API's read by employee.
CREATE NONCLUSTERED INDEX [IX_EmployeeCheckInAllowance_EmployeeId_DateFrom] ON [hr].[EmployeeCheckInAllowance] ([EmployeeId], [DateFrom], [DateTo]);
GO

CREATE NONCLUSTERED INDEX [IX_EmployeeCheckInAllowance_BranchId] ON [hr].[EmployeeCheckInAllowance] ([BranchId]);
