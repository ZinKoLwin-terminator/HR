CREATE TABLE [pay].[OvertimePolicyComponent] (
    [OvertimePolicyId]  INT                                                NOT NULL,
    [SalaryComponentId] INT                                                NOT NULL,
    [ValidFromUtc]      DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_OvertimePolicyComponent] PRIMARY KEY CLUSTERED ([OvertimePolicyId] ASC, [SalaryComponentId] ASC),
    CONSTRAINT [FK_OvertimePolicyComponent_OvertimePolicy] FOREIGN KEY ([OvertimePolicyId]) REFERENCES [pay].[OvertimePolicy] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_OvertimePolicyComponent_SalaryComponent] FOREIGN KEY ([SalaryComponentId]) REFERENCES [pay].[SalaryComponent] ([Id]),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[pay].[OvertimePolicyComponentHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_OvertimePolicyComponent_SalaryComponentId]
    ON [pay].[OvertimePolicyComponent]([SalaryComponentId] ASC);

