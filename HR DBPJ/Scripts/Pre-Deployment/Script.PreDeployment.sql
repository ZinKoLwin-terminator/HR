-- Runs before the schema changes of a deployment. Never put sample HR data here, and change nothing: this script only
-- notes facts about the database as it was before the deployment, for the post-deployment script.
SET NOCOUNT ON;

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
