-- One step of a rotation cycle, in Sequence order: a shift (or days off) for Days days. The cycle length is the sum of Days.
-- Owned by the pattern (removed with it). Once any timeline row references the pattern its steps are fixed
-- (att.TR_RotationPatternStep_InUseIsFixed): copy the pattern to change them.
CREATE TABLE [att].[RotationPatternStep]
(
    [Id]                int          IDENTITY (1, 1) NOT NULL,
    [RotationPatternId] int          NOT NULL,
    [Sequence]          smallint     NOT NULL,
    -- NULL: off days (attendance shows Weekend).
    [ShiftId]           int          NULL,
    [Days]              smallint     NOT NULL,
    [ValidFromUtc]      datetime2(7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        datetime2(7) GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_RotationPatternStep] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [UQ_RotationPatternStep_Sequence] UNIQUE ([RotationPatternId], [Sequence]),
    CONSTRAINT [FK_RotationPatternStep_RotationPattern] FOREIGN KEY ([RotationPatternId]) REFERENCES [att].[RotationPattern] ([Id]) ON DELETE CASCADE,
    -- No cascade: a shift that a step uses cannot be deleted (the API reports it as in use).
    CONSTRAINT [FK_RotationPatternStep_Shift] FOREIGN KEY ([ShiftId]) REFERENCES [att].[Shift] ([Id]),
    CONSTRAINT [CK_RotationPatternStep_Sequence] CHECK ([Sequence] BETWEEN 1 AND 366),
    CONSTRAINT [CK_RotationPatternStep_Days] CHECK ([Days] BETWEEN 1 AND 90)
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [att].[RotationPatternStepHistory], DATA_CONSISTENCY_CHECK = ON));
GO

-- The shift delete "in use" check.
CREATE NONCLUSTERED INDEX [IX_RotationPatternStep_ShiftId] ON [att].[RotationPatternStep] ([ShiftId]);
