-- How the monthly attendance bonus is worked out: one rule for every company (CompanyId NULL) and one for each company that has
-- its own. The bonus of a month is the amount of the tier its count falls in (pay.AttendanceBonusPolicyTier); the count is the
-- approved leave days, the absent days and the scheduled days before joining or after exit. The generator saves it as a pay
-- item (pay.PayItem, Source 'AttendanceBonus') in SalaryComponentId. SAMPLE rules, not legal advice.
CREATE TABLE [pay].[AttendanceBonusPolicy]
(
    [Id]                int           IDENTITY (1, 1) NOT NULL,
    [CompanyId]         int           NULL,
    [IsActive]          bit           NOT NULL CONSTRAINT [DF_AttendanceBonusPolicy_IsActive] DEFAULT (1),
    -- The first month the rule makes a bonus for (always the first day of a month).
    [EffectiveFrom]     date          NOT NULL,
    -- The earning component the bonus is paid in.
    [SalaryComponentId] int           NOT NULL,
    [CreatedAtUtc]      datetime2(3)  NOT NULL CONSTRAINT [DF_AttendanceBonusPolicy_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]   int           NULL,
    [ModifiedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_AttendanceBonusPolicy_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId]  int           NULL,
    [RowVersion]        rowversion    NOT NULL,
    CONSTRAINT [PK_AttendanceBonusPolicy] PRIMARY KEY CLUSTERED ([Id]),
    -- One rule per company and one for every company (a unique constraint allows a single NULL).
    CONSTRAINT [UQ_AttendanceBonusPolicy_CompanyId] UNIQUE ([CompanyId]),
    CONSTRAINT [FK_AttendanceBonusPolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    -- A component used by a rule cannot be deleted.
    CONSTRAINT [FK_AttendanceBonusPolicy_SalaryComponent] FOREIGN KEY ([SalaryComponentId]) REFERENCES [pay].[SalaryComponent] ([Id]),
    CONSTRAINT [CK_AttendanceBonusPolicy_EffectiveFrom] CHECK (DAY([EffectiveFrom]) = 1)
);
GO

CREATE NONCLUSTERED INDEX [IX_AttendanceBonusPolicy_SalaryComponentId] ON [pay].[AttendanceBonusPolicy] ([SalaryComponentId]);
