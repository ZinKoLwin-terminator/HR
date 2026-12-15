-- An employee's shift from a date onwards; a later row moves the employee to another shift or rotation.
-- Three kinds of row: Fixed (ShiftId set, RotationPatternId NULL), Rotation (ShiftId NULL, RotationPatternId and
-- RotationAnchorDate set) and Removed (all three NULL: no shift from this date on). Never read ShiftId alone to tell them apart.
-- hr.Employee.ShiftId stays the current shift; for a rotation it is the shift of the pattern's first working step.
-- AppliedOn is the business date the row was copied to it; NULL means scheduled, not yet applied (the API's
-- shift-assignment activator applies it when due). A rotation ends only with the next row.
CREATE TABLE [att].[EmployeeShiftAssignment]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       int            NOT NULL,
    -- NULL: the shift was removed from this date on (the employee form can clear it), or the row is a rotation.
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
    -- Rotation from EffectiveFrom on (ShiftId NULL). Appended after the period columns so publishing uses ALTER TABLE, not a rebuild.
    -- RotationAnchorDate is the day the cycle's first step falls on (on or before EffectiveFrom); the cycle repeats from it.
    [RotationPatternId]  int          NULL,
    [RotationAnchorDate] date         NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_EmployeeShiftAssignment] PRIMARY KEY CLUSTERED ([Id]),
    -- One assignment per employee per start date; also serves "shift since" lookups and the FK.
    CONSTRAINT [UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom] UNIQUE ([EmployeeId], [EffectiveFrom]),
    -- Owned by the employee: removed with it (the history table keeps the earlier versions).
    CONSTRAINT [FK_EmployeeShiftAssignment_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    -- No cascade: a shift that is or was assigned cannot be deleted (the API reports it as in use).
    CONSTRAINT [FK_EmployeeShiftAssignment_Shift] FOREIGN KEY ([ShiftId]) REFERENCES [att].[Shift] ([Id]),
    -- No cascade: a rotation pattern that is or was assigned cannot be deleted (the API reports it as in use).
    CONSTRAINT [FK_EmployeeShiftAssignment_RotationPattern] FOREIGN KEY ([RotationPatternId]) REFERENCES [att].[RotationPattern] ([Id]),
    -- A row is applied on or after its start date, never before (the activator applies due rows only).
    CONSTRAINT [CK_EmployeeShiftAssignment_AppliedOn] CHECK ([AppliedOn] IS NULL OR [AppliedOn] >= [EffectiveFrom]),
    -- A rotation row has a pattern and a cycle start on or before its start date, and no shift; other rows have neither.
    CONSTRAINT [CK_EmployeeShiftAssignment_Rotation] CHECK (
        ([RotationPatternId] IS NULL AND [RotationAnchorDate] IS NULL)
        OR ([RotationPatternId] IS NOT NULL AND [ShiftId] IS NULL AND [RotationAnchorDate] IS NOT NULL AND [RotationAnchorDate] <= [EffectiveFrom]))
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
    INCLUDE ([EmployeeId], [ShiftId], [RotationPatternId])
    WHERE [AppliedOn] IS NULL;
GO

CREATE NONCLUSTERED INDEX [IX_EmployeeShiftAssignment_ShiftId] ON [att].[EmployeeShiftAssignment] ([ShiftId]);
GO

-- The rotation pattern "in use" checks (pattern delete and update, the step trigger).
CREATE NONCLUSTERED INDEX [IX_EmployeeShiftAssignment_RotationPatternId] ON [att].[EmployeeShiftAssignment] ([RotationPatternId]);
