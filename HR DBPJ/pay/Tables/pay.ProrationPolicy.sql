-- How the basic salary and the Fixed pay items of a part month (joining or leaving in the month) are prorated: one rule for
-- every company (CompanyId NULL) and one for each company that has its own. Without an active rule payroll prorates by
-- calendar days (amount x days employed / days in the month). FixedDays prorates on a fixed month instead:
-- amount x (FixedDays - calendar days not employed) / FixedDays, never below 0 and never above the full amount.
-- DaysEmployed counts the calendar days employed instead: amount x min(days employed, FixedDays) / FixedDays.
-- SAMPLE rules, not legal advice.
CREATE TABLE [pay].[ProrationPolicy]
(
    [Id]               int           IDENTITY (1, 1) NOT NULL,
    [CompanyId]        int           NULL,
    [IsActive]         bit           NOT NULL CONSTRAINT [DF_ProrationPolicy_IsActive] DEFAULT (1),
    -- The first month the rule prorates (always the first day of a month).
    [EffectiveFrom]    date          NOT NULL,
    -- CalendarDays (days employed / days in the month), FixedDays (a fixed month of FixedDays days) or DaysEmployed.
    [Method]           varchar(20)   NOT NULL,
    [FixedDays]        tinyint       NULL,
    [CreatedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_ProrationPolicy_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int           NULL,
    [ModifiedAtUtc]    datetime2(3)  NOT NULL CONSTRAINT [DF_ProrationPolicy_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int           NULL,
    [RowVersion]       rowversion    NOT NULL,
    CONSTRAINT [PK_ProrationPolicy] PRIMARY KEY CLUSTERED ([Id]),
    -- One rule per company and one for every company (a unique constraint allows a single NULL).
    CONSTRAINT [UQ_ProrationPolicy_CompanyId] UNIQUE ([CompanyId]),
    CONSTRAINT [FK_ProrationPolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [CK_ProrationPolicy_EffectiveFrom] CHECK (DAY([EffectiveFrom]) = 1),
    CONSTRAINT [CK_ProrationPolicy_Method] CHECK ([Method] IN ('CalendarDays', 'FixedDays', 'DaysEmployed')),
    -- Only a method on days (FixedDays, DaysEmployed) has a number of days (IS NOT NULL: a CHECK passes when it is UNKNOWN).
    CONSTRAINT [CK_ProrationPolicy_FixedDays] CHECK (
        ([Method] IN ('FixedDays', 'DaysEmployed') AND [FixedDays] IS NOT NULL AND [FixedDays] BETWEEN 28 AND 31)
        OR ([Method] = 'CalendarDays' AND [FixedDays] IS NULL))
);
