-- UAT / local: cash payslips (feature/cash-payslips). Brings pay.Payslip up to "HR DBPJ/pay/Tables/pay.Payslip.sql" by hand:
--   1. adds [PaymentMethod] varchar(10) NOT NULL DEFAULT ('Bank') as the last column (existing payslips become 'Bank');
--   2. makes [BankName] and [AccountMasked] NULL-able (a Cash payslip has neither);
--   3. replaces CK_Payslip_AccountMasked with the version that allows NULL;
--   4. adds CK_Payslip_PaymentMethod ('Bank' or 'Cash') and CK_Payslip_PaymentMethodBank (Bank has both bank columns, Cash neither).
-- Additive: no row is changed or removed. Nothing else is touched. pay.Payslip is not system-versioned (no history table); the
-- script stops without changing anything if it ever is. All steps run in one transaction: on any error nothing is changed.
-- Safe to run more than once (each step checks first). Run in SSMS on the UAT RDS server, database HR.
USE [HR];
GO
SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'pay.Payslip', N'U') IS NULL
    THROW 50030, N'pay.Payslip does not exist in this database: wrong database? Nothing was changed.', 1;
IF EXISTS (SELECT 1 FROM sys.tables WHERE object_id = OBJECT_ID(N'pay.Payslip') AND temporal_type <> 0)
    THROW 50031, N'pay.Payslip is system-versioned here, which this script does not expect. Nothing was changed.', 1;

BEGIN TRY
    BEGIN TRANSACTION;

    -- 1. The new column, last, with a default so the existing rows get 'Bank'.
    IF COL_LENGTH(N'pay.Payslip', N'PaymentMethod') IS NULL
    BEGIN
        ALTER TABLE [pay].[Payslip] ADD [PaymentMethod] varchar(10) NOT NULL CONSTRAINT [DF_Payslip_PaymentMethod] DEFAULT ('Bank');
        PRINT 'pay.Payslip.PaymentMethod added (existing payslips: Bank).';
    END
    ELSE
        PRINT 'pay.Payslip.PaymentMethod already exists.';

    -- 2 and 3. The old CK_Payslip_AccountMasked depends on AccountMasked, so it is dropped before the column changes and
    -- added back in the version that allows NULL. A CHECK that already allows NULL is left alone.
    DECLARE @accountCheckIsOld bit = CASE WHEN EXISTS (
        SELECT 1 FROM sys.check_constraints
        WHERE name = N'CK_Payslip_AccountMasked' AND parent_object_id = OBJECT_ID(N'pay.Payslip')
          AND definition NOT LIKE N'%IS NULL%') THEN 1 ELSE 0 END;
    IF @accountCheckIsOld = 1
        ALTER TABLE [pay].[Payslip] DROP CONSTRAINT [CK_Payslip_AccountMasked];

    IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'pay.Payslip') AND name = N'BankName' AND is_nullable = 0)
    BEGIN
        ALTER TABLE [pay].[Payslip] ALTER COLUMN [BankName] nvarchar(60) NULL;
        PRINT 'pay.Payslip.BankName is now NULL-able.';
    END

    IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'pay.Payslip') AND name = N'AccountMasked' AND is_nullable = 0)
    BEGIN
        ALTER TABLE [pay].[Payslip] ALTER COLUMN [AccountMasked] nvarchar(9) NULL;
        PRINT 'pay.Payslip.AccountMasked is now NULL-able.';
    END

    IF OBJECT_ID(N'pay.CK_Payslip_AccountMasked', N'C') IS NULL
    BEGIN
        ALTER TABLE [pay].[Payslip] WITH CHECK ADD CONSTRAINT [CK_Payslip_AccountMasked] CHECK ([AccountMasked] IS NULL OR (LEN([AccountMasked]) = 9 AND LEFT([AccountMasked], 5) = REPLICATE(NCHAR(8226), 4) + N' ' AND RIGHT([AccountMasked], 4) NOT LIKE N'%[^0-9]%' COLLATE Latin1_General_BIN2));
        PRINT 'CK_Payslip_AccountMasked replaced (allows NULL).';
    END

    -- 4. The new checks. Dynamic SQL: the batch is compiled before step 1 adds the column.
    IF OBJECT_ID(N'pay.CK_Payslip_PaymentMethod', N'C') IS NULL
    BEGIN
        EXEC (N'ALTER TABLE [pay].[Payslip] WITH CHECK ADD CONSTRAINT [CK_Payslip_PaymentMethod] CHECK ([PaymentMethod] IN (''Bank'', ''Cash''));');
        PRINT 'CK_Payslip_PaymentMethod added.';
    END

    IF OBJECT_ID(N'pay.CK_Payslip_PaymentMethodBank', N'C') IS NULL
    BEGIN
        EXEC (N'ALTER TABLE [pay].[Payslip] WITH CHECK ADD CONSTRAINT [CK_Payslip_PaymentMethodBank] CHECK (([PaymentMethod] = ''Bank'' AND [BankName] IS NOT NULL AND [AccountMasked] IS NOT NULL) OR ([PaymentMethod] = ''Cash'' AND [BankName] IS NULL AND [AccountMasked] IS NULL));');
        PRINT 'CK_Payslip_PaymentMethodBank added.';
    END

    COMMIT TRANSACTION;
    PRINT 'Done.';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO

-- Check: PaymentMethod is the last column and NOT NULL, BankName and AccountMasked are NULL-able, and the three checks are trusted.
SELECT c.column_id, c.name, TYPE_NAME(c.user_type_id) AS [type], c.max_length, c.is_nullable
FROM sys.columns AS c
WHERE c.object_id = OBJECT_ID(N'pay.Payslip') AND c.name IN (N'BankName', N'AccountMasked', N'PaymentMethod')
   OR c.object_id = OBJECT_ID(N'pay.Payslip') AND c.column_id = (SELECT MAX(column_id) FROM sys.columns WHERE object_id = OBJECT_ID(N'pay.Payslip'))
ORDER BY c.column_id;

SELECT name, is_disabled, is_not_trusted
FROM sys.check_constraints
WHERE parent_object_id = OBJECT_ID(N'pay.Payslip') AND name IN (N'CK_Payslip_AccountMasked', N'CK_Payslip_PaymentMethod', N'CK_Payslip_PaymentMethodBank');

SELECT [PaymentMethod], COUNT(*) AS [payslips] FROM [pay].[Payslip] GROUP BY [PaymentMethod];
GO
