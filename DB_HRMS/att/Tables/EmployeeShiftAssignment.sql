CREATE TABLE [att].[EmployeeShiftAssignment] (
    [Id]               INT                                                IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       INT                                                NOT NULL,
    [ShiftId]          INT                                                NULL,
    [EffectiveFrom]    DATE                                               NOT NULL,
    [AppliedOn]        DATE                                               NULL,
    [CreatedAtUtc]     DATETIME2 (3)                                      CONSTRAINT [DF_EmployeeShiftAssignment_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT                                                NULL,
    [ModifiedAtUtc]    DATETIME2 (3)                                      CONSTRAINT [DF_EmployeeShiftAssignment_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT                                                NULL,
    [RowVersion]       ROWVERSION                                         NOT NULL,
    [ValidFromUtc]     DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]       DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_EmployeeShiftAssignment] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_EmployeeShiftAssignment_AppliedOn] CHECK ([AppliedOn] IS NULL OR [AppliedOn]>=[EffectiveFrom]),
    CONSTRAINT [FK_EmployeeShiftAssignment_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_EmployeeShiftAssignment_Shift] FOREIGN KEY ([ShiftId]) REFERENCES [att].[Shift] ([Id]),
    CONSTRAINT [UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom] UNIQUE NONCLUSTERED ([EmployeeId] ASC, [EffectiveFrom] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[att].[EmployeeShiftAssignmentHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_EmployeeShiftAssignment_OnePending]
    ON [att].[EmployeeShiftAssignment]([EmployeeId] ASC) WHERE ([AppliedOn] IS NULL);


GO
CREATE NONCLUSTERED INDEX [IX_EmployeeShiftAssignment_Due]
    ON [att].[EmployeeShiftAssignment]([EffectiveFrom] ASC)
    INCLUDE([EmployeeId], [ShiftId]) WHERE ([AppliedOn] IS NULL);


GO
CREATE NONCLUSTERED INDEX [IX_EmployeeShiftAssignment_ShiftId]
    ON [att].[EmployeeShiftAssignment]([ShiftId] ASC);

