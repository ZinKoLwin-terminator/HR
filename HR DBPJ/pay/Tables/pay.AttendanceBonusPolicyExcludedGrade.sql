-- Job grades whose employees get no attendance bonus under a rule.
CREATE TABLE [pay].[AttendanceBonusPolicyExcludedGrade]
(
    [AttendanceBonusPolicyId] int NOT NULL,
    [JobGradeId]              int NOT NULL,
    CONSTRAINT [PK_AttendanceBonusPolicyExcludedGrade] PRIMARY KEY CLUSTERED ([AttendanceBonusPolicyId], [JobGradeId]),
    -- Owned by the rule: removed with it.
    CONSTRAINT [FK_AttendanceBonusPolicyExcludedGrade_AttendanceBonusPolicy] FOREIGN KEY ([AttendanceBonusPolicyId]) REFERENCES [pay].[AttendanceBonusPolicy] ([Id]) ON DELETE CASCADE,
    -- A job grade a rule excludes cannot be deleted.
    CONSTRAINT [FK_AttendanceBonusPolicyExcludedGrade_JobGrade] FOREIGN KEY ([JobGradeId]) REFERENCES [org].[JobGrade] ([Id])
);
GO

CREATE NONCLUSTERED INDEX [IX_AttendanceBonusPolicyExcludedGrade_JobGradeId] ON [pay].[AttendanceBonusPolicyExcludedGrade] ([JobGradeId]);
