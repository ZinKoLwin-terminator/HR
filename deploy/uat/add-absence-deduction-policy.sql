-- UAT / local: creates (or brings up to date) pay.AbsenceDeductionPolicy (absence deduction rules, feature/absence-deduction) by hand, the same table as
-- "HR DBPJ/pay/Tables/pay.AbsenceDeductionPolicy.sql". It creates the table when missing, or replaces an old version of one CHECK constraint; nothing else is touched.
-- Safe to run more than once (skips when the table exists). Run in SSMS on the UAT RDS server, database HR.
USE [HR];
GO
SET XACT_ABORT ON;
GO
IF OBJECT_ID(N'pay.AbsenceDeductionPolicy', N'U') IS NULL
BEGIN
    CREATE TABLE [pay].[AbsenceDeductionPolicy]
    (
        [Id]               int           IDENTITY (1, 1) NOT NULL,
        [CompanyId]        int           NULL,
        [IsActive]         bit           NOT NULL CONSTRAINT [DF_AbsenceDeductionPolicy_IsActive] DEFAULT (1),
        [EffectiveFrom]    date          NOT NULL,
        [DivisorMethod]    varchar(20)   NOT NULL,
        [DivisorDays]      tinyint       NULL,
        [CreatedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_AbsenceDeductionPolicy_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
        [CreatedByUserId]  int           NULL,
        [ModifiedAtUtc]    datetime2(3)  NOT NULL CONSTRAINT [DF_AbsenceDeductionPolicy_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
        [ModifiedByUserId] int           NULL,
        [RowVersion]       rowversion    NOT NULL,
        CONSTRAINT [PK_AbsenceDeductionPolicy] PRIMARY KEY CLUSTERED ([Id]),
        CONSTRAINT [UQ_AbsenceDeductionPolicy_CompanyId] UNIQUE ([CompanyId]),
        CONSTRAINT [FK_AbsenceDeductionPolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
        CONSTRAINT [CK_AbsenceDeductionPolicy_EffectiveFrom] CHECK (DAY([EffectiveFrom]) = 1),
        CONSTRAINT [CK_AbsenceDeductionPolicy_DivisorMethod] CHECK ([DivisorMethod] IN ('FixedDays', 'WorkingDays', 'CalendarDays')),
        CONSTRAINT [CK_AbsenceDeductionPolicy_DivisorDays] CHECK (
            ([DivisorMethod] = 'FixedDays' AND [DivisorDays] IS NOT NULL AND [DivisorDays] BETWEEN 1 AND 31)
            OR ([DivisorMethod] <> 'FixedDays' AND [DivisorDays] IS NULL))
    );
    PRINT 'pay.AbsenceDeductionPolicy created.';
END
ELSE
    PRINT 'pay.AbsenceDeductionPolicy already exists: nothing changed.';
GO

-- ALTER: a table created before 2026-12-06 11:00 has the first version of CK_AbsenceDeductionPolicy_DivisorDays, which let
-- 'FixedDays' with no DivisorDays through (a CHECK passes when it is UNKNOWN). Replace it with the current one; it refuses to
-- run while such a row exists.
IF EXISTS (SELECT 1 FROM sys.check_constraints
           WHERE name = N'CK_AbsenceDeductionPolicy_DivisorDays' AND parent_object_id = OBJECT_ID(N'pay.AbsenceDeductionPolicy')
             AND definition NOT LIKE N'%IS NOT NULL%')
BEGIN
    IF EXISTS (SELECT 1 FROM [pay].[AbsenceDeductionPolicy] WHERE [DivisorMethod] = 'FixedDays' AND [DivisorDays] IS NULL)
        THROW 50020, N'A FixedDays rule has no DivisorDays: give it a number of days first. Nothing was changed.', 1;
    BEGIN TRANSACTION;
    ALTER TABLE [pay].[AbsenceDeductionPolicy] DROP CONSTRAINT [CK_AbsenceDeductionPolicy_DivisorDays];
    ALTER TABLE [pay].[AbsenceDeductionPolicy] WITH CHECK ADD CONSTRAINT [CK_AbsenceDeductionPolicy_DivisorDays] CHECK (
        ([DivisorMethod] = 'FixedDays' AND [DivisorDays] IS NOT NULL AND [DivisorDays] BETWEEN 1 AND 31)
        OR ([DivisorMethod] <> 'FixedDays' AND [DivisorDays] IS NULL));
    COMMIT;
    PRINT 'CK_AbsenceDeductionPolicy_DivisorDays replaced with the current version.';
END
GO

-- Check: one row with 11 columns, and the constraint contains IS NOT NULL.
SELECT t.name AS [table], COUNT(c.column_id) AS [columns]
FROM sys.tables AS t JOIN sys.columns AS c ON c.object_id = t.object_id
WHERE t.object_id = OBJECT_ID(N'pay.AbsenceDeductionPolicy')
GROUP BY t.name;
SELECT definition FROM sys.check_constraints WHERE name = N'CK_AbsenceDeductionPolicy_DivisorDays';
