-- Runs before the schema changes of a deployment. Each step is idempotent and does nothing on a database that
-- already has the change, or on a new one.
SET NOCOUNT ON;
SET XACT_ABORT ON;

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
