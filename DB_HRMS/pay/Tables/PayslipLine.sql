CREATE TABLE [pay].[PayslipLine] (
    [Id]        INT             IDENTITY (1, 1) NOT NULL,
    [PayslipId] INT             NOT NULL,
    [LineType]  VARCHAR (30)    NOT NULL,
    [SortOrder] SMALLINT        NOT NULL,
    [Code]      NVARCHAR (20)   NOT NULL,
    [Name]      NVARCHAR (60)   NOT NULL,
    [Amount]    DECIMAL (18, 2) NOT NULL,
    [Basis]     NVARCHAR (100)  NOT NULL,
    CONSTRAINT [PK_PayslipLine] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_PayslipLine_Amount] CHECK ([Amount]>=(0)),
    CONSTRAINT [CK_PayslipLine_LineType] CHECK ([LineType]='Deduction' OR [LineType]='Earning'),
    CONSTRAINT [FK_PayslipLine_Payslip] FOREIGN KEY ([PayslipId]) REFERENCES [pay].[Payslip] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_PayslipLine_PayslipId_LineType_SortOrder] UNIQUE NONCLUSTERED ([PayslipId] ASC, [LineType] ASC, [SortOrder] ASC)
);


GO
-- Payslip lines of an approved or paid run cannot be added, changed or removed (name kept from when only Paid was locked).
-- Allowed: changes only while the run is Draft or Pending Approval; lines removed by the payslip delete cascade are covered by pay.TR_Payslip_PaidRunIsFinal.
CREATE TRIGGER [pay].[TR_PayslipLine_PaidRunIsFinal]
ON [pay].[PayslipLine]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM (SELECT [PayslipId] FROM inserted
              UNION
              SELECT [PayslipId] FROM deleted) AS c
        JOIN [pay].[Payslip] AS p ON p.[Id] = c.[PayslipId]
        JOIN [pay].[PayrollRun] AS r ON r.[Id] = p.[PayrollRunId]
        WHERE r.[Status] IN ('Approved', 'Paid'))
        THROW 51003, N'Payslip lines of an approved or paid payroll run are locked.', 1;
END;