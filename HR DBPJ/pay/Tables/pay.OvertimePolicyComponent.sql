-- Earnings that count in the pay overtime is worked out from, when the policy's base is BasicPlusComponents.
-- Temporal: earlier choices stay in pay.OvertimePolicyComponentHistory.
CREATE TABLE [pay].[OvertimePolicyComponent]
(
    [OvertimePolicyId]  int NOT NULL,
    [SalaryComponentId] int NOT NULL,
    [ValidFromUtc]      datetime2(7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        datetime2(7) GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_OvertimePolicyComponent] PRIMARY KEY CLUSTERED ([OvertimePolicyId], [SalaryComponentId]),
    -- Owned by the policy: removed with it.
    CONSTRAINT [FK_OvertimePolicyComponent_OvertimePolicy] FOREIGN KEY ([OvertimePolicyId]) REFERENCES [pay].[OvertimePolicy] ([Id]) ON DELETE CASCADE,
    -- A component used by a policy cannot be deleted.
    CONSTRAINT [FK_OvertimePolicyComponent_SalaryComponent] FOREIGN KEY ([SalaryComponentId]) REFERENCES [pay].[SalaryComponent] ([Id])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [pay].[OvertimePolicyComponentHistory], DATA_CONSISTENCY_CHECK = ON));
GO

CREATE NONCLUSTERED INDEX [IX_OvertimePolicyComponent_SalaryComponentId] ON [pay].[OvertimePolicyComponent] ([SalaryComponentId]);
