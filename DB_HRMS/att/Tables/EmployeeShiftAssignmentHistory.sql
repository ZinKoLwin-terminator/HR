CREATE TABLE [att].[EmployeeShiftAssignmentHistory] (
    [Id]               INT           NOT NULL,
    [EmployeeId]       INT           NOT NULL,
    [ShiftId]          INT           NULL,
    [EffectiveFrom]    DATE          NOT NULL,
    [AppliedOn]        DATE          NULL,
    [CreatedAtUtc]     DATETIME2 (3) NOT NULL,
    [CreatedByUserId]  INT           NULL,
    [ModifiedAtUtc]    DATETIME2 (3) NOT NULL,
    [ModifiedByUserId] INT           NULL,
    [RowVersion]       ROWVERSION    NOT NULL,
    [ValidFromUtc]     DATETIME2 (7) NOT NULL,
    [ValidToUtc]       DATETIME2 (7) NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_EmployeeShiftAssignmentHistory]
    ON [att].[EmployeeShiftAssignmentHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

