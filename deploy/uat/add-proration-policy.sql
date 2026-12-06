-- UAT / local: creates pay.ProrationPolicy (salary proration rules, feature/proration-basis) by hand, the same table as
-- "HR DBPJ/pay/Tables/pay.ProrationPolicy.sql". It only creates the table when it is missing; nothing else is touched.
-- Safe to run more than once (skips when the table exists). Run in SSMS on the UAT RDS server, database HR.
USE [HR];
GO
SET XACT_ABORT ON;
GO
IF OBJECT_ID(N'pay.ProrationPolicy', N'U') IS NULL
BEGIN
    CREATE TABLE [pay].[ProrationPolicy]
    (
        [Id]               int           IDENTITY (1, 1) NOT NULL,
        [CompanyId]        int           NULL,
        [IsActive]         bit           NOT NULL CONSTRAINT [DF_ProrationPolicy_IsActive] DEFAULT (1),
        [EffectiveFrom]    date          NOT NULL,
        [Method]           varchar(20)   NOT NULL,
        [FixedDays]        tinyint       NULL,
        [CreatedAtUtc]     datetime2(3)  NOT NULL CONSTRAINT [DF_ProrationPolicy_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
        [CreatedByUserId]  int           NULL,
        [ModifiedAtUtc]    datetime2(3)  NOT NULL CONSTRAINT [DF_ProrationPolicy_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
        [ModifiedByUserId] int           NULL,
        [RowVersion]       rowversion    NOT NULL,
        CONSTRAINT [PK_ProrationPolicy] PRIMARY KEY CLUSTERED ([Id]),
        CONSTRAINT [UQ_ProrationPolicy_CompanyId] UNIQUE ([CompanyId]),
        CONSTRAINT [FK_ProrationPolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
        CONSTRAINT [CK_ProrationPolicy_EffectiveFrom] CHECK (DAY([EffectiveFrom]) = 1),
        CONSTRAINT [CK_ProrationPolicy_Method] CHECK ([Method] IN ('CalendarDays', 'FixedDays')),
        CONSTRAINT [CK_ProrationPolicy_FixedDays] CHECK (
            ([Method] = 'FixedDays' AND [FixedDays] IS NOT NULL AND [FixedDays] BETWEEN 28 AND 31)
            OR ([Method] <> 'FixedDays' AND [FixedDays] IS NULL))
    );
    PRINT 'pay.ProrationPolicy created.';
END
ELSE
    PRINT 'pay.ProrationPolicy already exists: nothing changed.';
GO

-- Check: one row with 11 columns.
SELECT t.name AS [table], COUNT(c.column_id) AS [columns]
FROM sys.tables AS t JOIN sys.columns AS c ON c.object_id = t.object_id
WHERE t.object_id = OBJECT_ID(N'pay.ProrationPolicy')
GROUP BY t.name;
