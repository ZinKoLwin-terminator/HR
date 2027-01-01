-- When leave on both sides of days off becomes unpaid: one rule for every company (CompanyId NULL) and one for each company that
-- has its own. Without a rule, or with both switches off, nothing changes. Only leave types with LeaveType.SandwichRule count.
-- SAMPLE rule, not legal advice: statutory paid leave may not allow this, so both switches are off by default.
CREATE TABLE [lve].[SandwichLeaveRule]
(
    [Id]               int           IDENTITY (1, 1) NOT NULL,
    [CompanyId]        int           NULL,
    -- 1: days off with at least one holiday count (a weekend that touches the holiday belongs to them).
    [HolidayEnabled]   bit           NOT NULL CONSTRAINT [DF_SandwichLeaveRule_HolidayEnabled] DEFAULT (0),
    -- 1: a weekend without a holiday counts.
    [WeekendEnabled]   bit           NOT NULL CONSTRAINT [DF_SandwichLeaveRule_WeekendEnabled] DEFAULT (0),
    -- Leave of this many working days in a row, or more, stays paid; NULL: no leave is exempt.
    [ExemptFromDays]   tinyint       NULL CONSTRAINT [DF_SandwichLeaveRule_ExemptFromDays] DEFAULT (5),
    -- Days off that start before this date do not count.
    [EffectiveFrom]    date          NOT NULL,
    [CreatedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_SandwichLeaveRule_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int           NULL,
    [ModifiedAtUtc]    datetime2(3)  NOT NULL CONSTRAINT [DF_SandwichLeaveRule_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int           NULL,
    [RowVersion]       rowversion    NOT NULL,
    CONSTRAINT [PK_SandwichLeaveRule] PRIMARY KEY CLUSTERED ([Id]),
    -- One rule per company and one for every company (a unique constraint allows a single NULL).
    CONSTRAINT [UQ_SandwichLeaveRule_CompanyId] UNIQUE ([CompanyId]),
    CONSTRAINT [FK_SandwichLeaveRule_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    -- Leave on both sides is at least 2 days, so an exemption from 2 would switch the rule off.
    CONSTRAINT [CK_SandwichLeaveRule_ExemptFromDays] CHECK ([ExemptFromDays] BETWEEN 3 AND 60)
);
