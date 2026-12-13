-- A tier of an attendance bonus rule: a count of FromDays or more (up to the next tier; the last has no end) earns Amount. Counts
-- move in half days. The first tier starts at 0 (checked by the API).
CREATE TABLE [pay].[AttendanceBonusPolicyTier]
(
    [AttendanceBonusPolicyId] int            NOT NULL,
    [FromDays]                decimal(4, 1)  NOT NULL,
    -- 0: no bonus from this count on.
    [Amount]                  decimal(18, 2) NOT NULL,
    CONSTRAINT [PK_AttendanceBonusPolicyTier] PRIMARY KEY CLUSTERED ([AttendanceBonusPolicyId], [FromDays]),
    -- Owned by the rule: removed with it.
    CONSTRAINT [FK_AttendanceBonusPolicyTier_AttendanceBonusPolicy] FOREIGN KEY ([AttendanceBonusPolicyId]) REFERENCES [pay].[AttendanceBonusPolicy] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_AttendanceBonusPolicyTier_FromDays] CHECK ([FromDays] BETWEEN 0 AND 31 AND [FromDays] * 2 = FLOOR([FromDays] * 2)),
    CONSTRAINT [CK_AttendanceBonusPolicyTier_Amount] CHECK ([Amount] >= 0)
);
