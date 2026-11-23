-- An employee's shift from a date onwards; a later row moves the employee to another shift.
-- hr.Employee.ShiftId stays the current shift. AppliedOn is the business date the row was copied to it;
-- NULL means scheduled, not yet applied (the API's shift-assignment activator applies it when due).
CREATE TABLE [att].[EmployeeShiftAssignment]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       int            NOT NULL,
    -- NULL: the shift was removed from this date on (the employee form can clear it).
    [ShiftId]          int            NULL,
    [EffectiveFrom]    date           NOT NULL,
    [AppliedOn]        date           NULL,
    [CreatedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeShiftAssignment_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int            NULL,
    [ModifiedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_EmployeeShiftAssignment_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int            NULL,
    [RowVersion]       rowversion     NOT NULL,
    [ValidFromUtc]     datetime2(7)   GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]       datetime2(7)   GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_EmployeeShiftAssignment] PRIMARY KEY CLUSTERED ([Id]),
    -- One assignment per employee per start date; also serves "shift since" lookups and the FK.
    CONSTRAINT [UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom] UNIQUE ([EmployeeId], [EffectiveFrom]),
    -- Owned by the employee: removed with it (the history table keeps the earlier versions).
    CONSTRAINT [FK_EmployeeShiftAssignment_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    -- No cascade: a shift that is or was assigned cannot be deleted (the API reports it as in use).
    CONSTRAINT [FK_EmployeeShiftAssignment_Shift] FOREIGN KEY ([ShiftId]) REFERENCES [att].[Shift] ([Id]),
    -- A row is applied on or after its start date, never before (the activator applies due rows only).
    CONSTRAINT [CK_EmployeeShiftAssignment_AppliedOn] CHECK ([AppliedOn] IS NULL OR [AppliedOn] >= [EffectiveFrom])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [att].[EmployeeShiftAssignmentHistory], DATA_CONSISTENCY_CHECK = ON));
GO

-- At most one scheduled (not yet applied) move per employee; a new assignment replaces it.
CREATE UNIQUE NONCLUSTERED INDEX [UQ_EmployeeShiftAssignment_OnePending]
    ON [att].[EmployeeShiftAssignment] ([EmployeeId])
    WHERE [AppliedOn] IS NULL;
GO

-- The activator's "scheduled rows due by today" scan.
CREATE NONCLUSTERED INDEX [IX_EmployeeShiftAssignment_Due]
    ON [att].[EmployeeShiftAssignment] ([EffectiveFrom])
    INCLUDE ([EmployeeId], [ShiftId])
    WHERE [AppliedOn] IS NULL;
GO

CREATE NONCLUSTERED INDEX [IX_EmployeeShiftAssignment_ShiftId] ON [att].[EmployeeShiftAssignment] ([ShiftId]);
