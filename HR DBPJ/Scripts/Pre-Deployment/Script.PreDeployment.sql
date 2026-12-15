-- Runs before the schema changes of a deployment. Never put sample HR data here. A step either notes facts about the
-- database as it was before the deployment, for the post-deployment script, or prepares data a schema change of this
-- deployment needs. Each step is idempotent and does nothing on a database that already has its change, or on a new one.
SET NOCOUNT ON;
SET XACT_ABORT ON;

-- ---- Payment method backfill marker (one-off) -----------------------------------------------------
-- hr.Employee.PaymentMethod is added with the default 'Bank', which would make every existing employee Bank, including
-- those paid in cash until now (no hr.EmployeeBankAccount row). When this deployment is the one that adds the column,
-- this leaves a marker in a session temp table; the post-deployment script sees it, sets those employees to 'Cash' and
-- drops it. DacFx runs the pre-deployment script, the schema changes and the post-deployment script on one connection,
-- so the marker lives exactly as long as this deployment. A later deployment (the column exists) or a tool that runs
-- the scripts on separate connections leaves no marker, and the post-deployment script then changes nothing: a payment
-- method a user chose is never flipped.
IF OBJECT_ID(N'tempdb..#PaymentMethodBackfill') IS NOT NULL
    DROP TABLE #PaymentMethodBackfill;

IF OBJECT_ID(N'[hr].[Employee]', N'U') IS NOT NULL AND COL_LENGTH(N'hr.Employee', N'PaymentMethod') IS NULL
BEGIN
    CREATE TABLE #PaymentMethodBackfill ([Pending] bit NOT NULL);
    INSERT INTO #PaymentMethodBackfill ([Pending]) VALUES (1);
    PRINT 'Pre-deployment: hr.Employee.PaymentMethod is new; employees without a bank account will be set to Cash.';
END;

-- ---- att.AttendanceRecord.Source -> CheckInSource ------------------------------------------------------------
-- The deployment renames the column (HR DBPJ.refactorlog) and replaces CK_AttendanceRecord_Source with a check that
-- has no 'Biometric': such rows become 'Fingerprint' first, or the new check would fail. The old check does not allow
-- 'Fingerprint', so it is switched off; the deployment drops it right after. Dynamic SQL: on a database that no longer
-- has [Source], a static reference would not compile.
IF COL_LENGTH(N'att.AttendanceRecord', N'Source') IS NOT NULL
BEGIN
    EXEC (N'
        IF EXISTS (SELECT 1 FROM [att].[AttendanceRecord] WHERE [Source] = ''Biometric'')
        BEGIN
            ALTER TABLE [att].[AttendanceRecord] NOCHECK CONSTRAINT [CK_AttendanceRecord_Source];
            UPDATE [att].[AttendanceRecord] SET [Source] = ''Fingerprint'' WHERE [Source] = ''Biometric'';
        END;');
END;
