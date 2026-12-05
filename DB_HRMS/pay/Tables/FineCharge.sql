CREATE TABLE [pay].[FineCharge] (
    [Id]            INT             IDENTITY (1, 1) NOT NULL,
    [PayslipId]     INT             NOT NULL,
    [FineId]        INT             NOT NULL,
    [Amount]        DECIMAL (18, 2) NOT NULL,
    [DroppedAmount] DECIMAL (18, 2) NOT NULL,
    CONSTRAINT [PK_FineCharge] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_FineCharge_Amounts] CHECK ([Amount]>=(0) AND [DroppedAmount]>=(0) AND ([Amount]+[DroppedAmount])>(0)),
    CONSTRAINT [FK_FineCharge_Fine] FOREIGN KEY ([FineId]) REFERENCES [pay].[Fine] ([Id]),
    CONSTRAINT [FK_FineCharge_Payslip] FOREIGN KEY ([PayslipId]) REFERENCES [pay].[Payslip] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_FineCharge_PayslipId_FineId] UNIQUE NONCLUSTERED ([PayslipId] ASC, [FineId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_FineCharge_FineId]
    ON [pay].[FineCharge]([FineId] ASC);


GO
-- Fines charged on an approved or paid run cannot be added, changed or removed.
-- Allowed: changes only while the run is Draft or Pending Approval; rows removed by the payslip delete cascade are covered by pay.TR_Payslip_PaidRunIsFinal.
CREATE TRIGGER [pay].[TR_FineCharge_PaidRunIsFinal]
ON [pay].[FineCharge]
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
        THROW 51006, N'Fines of an approved or paid payroll run are locked.', 1;
END;