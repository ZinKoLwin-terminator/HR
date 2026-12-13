-- How absent days are deducted from pay: one rule for every company (CompanyId NULL) and one for each company that has its own.
-- Without an active rule nothing is deducted. Payroll counts the absent days of the month (scheduled days without approved leave
-- and without a check-in; half an absent day for a half-day leave without a check-in) and adds the payslip line ABS
-- "Absence" = days x basic salary / divisor. SAMPLE rules, not legal advice.
CREATE TABLE [pay].[AbsenceDeductionPolicy]
(
    [Id]               int           IDENTITY (1, 1) NOT NULL,
    [CompanyId]        int           NULL,
    [IsActive]         bit           NOT NULL CONSTRAINT [DF_AbsenceDeductionPolicy_IsActive] DEFAULT (1),
    -- The first month the rule deducts absences in (always the first day of a month).
    [EffectiveFrom]    date          NOT NULL,
    -- What the basic salary is divided by to get the daily rate: a fixed number of days (DivisorDays), the working days of the
    -- month (as unpaid leave) or the calendar days of the month.
    [DivisorMethod]    varchar(20)   NOT NULL,
    [DivisorDays]      tinyint       NULL,
    [CreatedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_AbsenceDeductionPolicy_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int           NULL,
    [ModifiedAtUtc]    datetime2(3)  NOT NULL CONSTRAINT [DF_AbsenceDeductionPolicy_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int           NULL,
    [RowVersion]       rowversion    NOT NULL,
    CONSTRAINT [PK_AbsenceDeductionPolicy] PRIMARY KEY CLUSTERED ([Id]),
    -- One rule per company and one for every company (a unique constraint allows a single NULL).
    CONSTRAINT [UQ_AbsenceDeductionPolicy_CompanyId] UNIQUE ([CompanyId]),
    CONSTRAINT [FK_AbsenceDeductionPolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [CK_AbsenceDeductionPolicy_EffectiveFrom] CHECK (DAY([EffectiveFrom]) = 1),
    CONSTRAINT [CK_AbsenceDeductionPolicy_DivisorMethod] CHECK ([DivisorMethod] IN ('FixedDays', 'WorkingDays', 'CalendarDays')),
    -- Only a fixed divisor has a number of days.
    CONSTRAINT [CK_AbsenceDeductionPolicy_DivisorDays] CHECK (
        ([DivisorMethod] = 'FixedDays' AND [DivisorDays] IS NOT NULL AND [DivisorDays] BETWEEN 1 AND 31)
        OR ([DivisorMethod] <> 'FixedDays' AND [DivisorDays] IS NULL))
);
