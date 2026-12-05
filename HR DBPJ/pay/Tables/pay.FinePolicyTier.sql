-- A tier of a late-fine rule: from FromMinutes late up to the next tier (the last has no end), so tiers never overlap or
-- leave a gap. The first tier starts at 1 (checked by the API).
CREATE TABLE [pay].[FinePolicyTier]
(
    [FinePolicyId] int            NOT NULL,
    [FromMinutes]      smallint       NOT NULL,
    [Method]           varchar(30)    NOT NULL,
    -- Amount (Fixed, PerMinute) or percentage (PercentOfDailyRate); 0 for ProRata and for a tier without a fine.
    [Value]            decimal(18, 2) NOT NULL,
    CONSTRAINT [PK_FinePolicyTier] PRIMARY KEY CLUSTERED ([FinePolicyId], [FromMinutes]),
    -- Owned by the rule: removed with it.
    CONSTRAINT [FK_FinePolicyTier_FinePolicy] FOREIGN KEY ([FinePolicyId]) REFERENCES [pay].[FinePolicy] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_FinePolicyTier_FromMinutes] CHECK ([FromMinutes] BETWEEN 1 AND 1440),
    CONSTRAINT [CK_FinePolicyTier_Method] CHECK ([Method] IN ('Fixed', 'PerMinute', 'PercentOfDailyRate', 'ProRata')),
    CONSTRAINT [CK_FinePolicyTier_Value] CHECK ([Value] >= 0 AND ([Method] <> 'PercentOfDailyRate' OR [Value] <= 100) AND ([Method] <> 'ProRata' OR [Value] = 0))
);
