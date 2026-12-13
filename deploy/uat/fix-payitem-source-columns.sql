-- One-off repair for UAT: adds pay.PayItem.Source and pay.PayItem.CountedDays (attendance bonus) when the schema publish
-- did not. Additive only, safe to run more than once. Run in SSMS against the [HR] database on the UAT RDS instance.
-- SQL Server applies the new columns to the history table (pay.PayItemHistory) itself; existing rows get 'Manual'.
USE [HR];
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('pay.PayItem', 'Source') IS NULL
    ALTER TABLE [pay].[PayItem]
        ADD [Source] varchar(30) NOT NULL CONSTRAINT [DF_PayItem_Source] DEFAULT ('Manual');

IF COL_LENGTH('pay.PayItem', 'CountedDays') IS NULL
    ALTER TABLE [pay].[PayItem] ADD [CountedDays] decimal(4, 1) NULL;
COMMIT;
GO

IF OBJECT_ID('pay.CK_PayItem_Source', 'C') IS NULL
    ALTER TABLE [pay].[PayItem] ADD CONSTRAINT [CK_PayItem_Source] CHECK ([Source] IN ('Manual', 'AttendanceBonus'));
IF OBJECT_ID('pay.CK_PayItem_CountedDays', 'C') IS NULL
    ALTER TABLE [pay].[PayItem] ADD CONSTRAINT [CK_PayItem_CountedDays]
        CHECK (([Source] = 'Manual' AND [CountedDays] IS NULL) OR [Source] <> 'Manual');
GO

-- Check: four rows expected (Source and CountedDays in both tables) and SYSTEM_VERSIONED_TEMPORAL_TABLE.
SELECT OBJECT_SCHEMA_NAME(c.object_id) + '.' + OBJECT_NAME(c.object_id) AS [table], c.name AS [column]
FROM sys.columns AS c
WHERE c.object_id IN (OBJECT_ID('pay.PayItem'), OBJECT_ID('pay.PayItemHistory')) AND c.name IN ('Source', 'CountedDays');
SELECT temporal_type_desc FROM sys.tables WHERE object_id = OBJECT_ID('pay.PayItem');
