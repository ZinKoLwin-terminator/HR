-- How late arrivals are fined: one rule for every company (CompanyId NULL) and one for each company that has its own.
-- SAMPLE rules, not legal advice. On makes pending fines (pay.Fine) and needs a monthly limit; Preview only shows them.
CREATE TABLE [pay].[FinePolicy]
(
    [Id]                int           IDENTITY (1, 1) NOT NULL,
    [CompanyId]         int           NULL,
    [Mode]              varchar(30)   NOT NULL CONSTRAINT [DF_FinePolicy_Mode] DEFAULT ('Off'),
    -- Days before it are never fined.
    [EffectiveFrom]     date          NOT NULL,
    -- Late days a month that are not fined.
    [FreeOccurrences]   tinyint       NOT NULL CONSTRAINT [DF_FinePolicy_FreeOccurrences] DEFAULT (0),
    -- The most that is deducted in a month for fines of every type together, as a percentage of the basic pay of the period.
    [CapPercent]        decimal(5, 2) NULL,
    [CreatedAtUtc]      datetime2(3)  NOT NULL CONSTRAINT [DF_FinePolicy_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]   int           NULL,
    [ModifiedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_FinePolicy_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId]  int           NULL,
    [RowVersion]        rowversion    NOT NULL,
    CONSTRAINT [PK_FinePolicy] PRIMARY KEY CLUSTERED ([Id]),
    -- One rule per company and one for every company (a unique constraint allows a single NULL).
    CONSTRAINT [UQ_FinePolicy_CompanyId] UNIQUE ([CompanyId]),
    CONSTRAINT [FK_FinePolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [CK_FinePolicy_Mode] CHECK ([Mode] IN ('Off', 'Preview', 'On')),
    CONSTRAINT [CK_FinePolicy_FreeOccurrences] CHECK ([FreeOccurrences] <= 31),
    CONSTRAINT [CK_FinePolicy_CapPercent] CHECK ([CapPercent] > 0 AND [CapPercent] <= 100),
    CONSTRAINT [CK_FinePolicy_OnNeedsCap] CHECK ([Mode] <> 'On' OR [CapPercent] IS NOT NULL)
);
