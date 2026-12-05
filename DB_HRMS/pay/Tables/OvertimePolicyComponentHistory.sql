CREATE TABLE [pay].[OvertimePolicyComponentHistory] (
    [OvertimePolicyId]  INT           NOT NULL,
    [SalaryComponentId] INT           NOT NULL,
    [ValidFromUtc]      DATETIME2 (7) NOT NULL,
    [ValidToUtc]        DATETIME2 (7) NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_OvertimePolicyComponentHistory]
    ON [pay].[OvertimePolicyComponentHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

