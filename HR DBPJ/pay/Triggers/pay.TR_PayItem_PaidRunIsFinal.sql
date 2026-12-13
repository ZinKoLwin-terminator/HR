-- Pay items of a month whose payroll run is approved or paid cannot be added, changed or removed.
-- The API also refuses changes while the run is pending approval; this is the hard backstop.
CREATE TRIGGER [pay].[TR_PayItem_PaidRunIsFinal]
ON [pay].[PayItem]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM (SELECT [Year], [Month] FROM inserted
              UNION
              SELECT [Year], [Month] FROM deleted) AS i
        JOIN [pay].[PayrollRun] AS r ON r.[Year] = i.[Year] AND r.[Month] = i.[Month]
        WHERE r.[Status] IN ('Approved', 'Paid'))
        THROW 51007, N'Pay items of an approved or paid payroll run are locked.', 1;
END;
