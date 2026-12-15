-- The steps of a rotation pattern that any shift timeline row references (past, current or scheduled) are fixed: inserting,
-- changing or deleting one would silently change the days already worked out from them. Copy the pattern instead. Name,
-- colour and status of the pattern itself may still change. THROW 51201 (the API answers 409).
CREATE TRIGGER [att].[TR_RotationPatternStep_InUseIsFixed]
ON [att].[RotationPatternStep]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (SELECT 1 FROM (SELECT [RotationPatternId] FROM inserted UNION SELECT [RotationPatternId] FROM deleted) AS p
               JOIN [att].[EmployeeShiftAssignment] AS a ON a.[RotationPatternId] = p.[RotationPatternId])
        THROW 51201, N'The steps of a rotation pattern in use cannot change. Copy the pattern instead.', 1;
END;
