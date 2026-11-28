CREATE TABLE [pay].[Payslip] (
    [Id]                  INT             IDENTITY (1, 1) NOT NULL,
    [PayrollRunId]        INT             NOT NULL,
    [EmployeeId]          INT             NOT NULL,
    [PeriodName]          NVARCHAR (30)   NOT NULL,
    [EmployeeCode]        NVARCHAR (12)   NOT NULL,
    [EmployeeName]        NVARCHAR (130)  NOT NULL,
    [DepartmentId]        INT             NOT NULL,
    [DepartmentName]      NVARCHAR (100)  NOT NULL,
    [PositionTitle]       NVARCHAR (100)  NOT NULL,
    [CompanyName]         NVARCHAR (100)  NOT NULL,
    [CompanyAddress]      NVARCHAR (330)  NULL,
    [BankName]            NVARCHAR (60)   NOT NULL,
    [AccountMasked]       NVARCHAR (9)    NOT NULL,
    [SalaryStructureName] NVARCHAR (60)   NULL,
    [BasicSalary]         DECIMAL (18, 2) NOT NULL,
    [GrossSalary]         DECIMAL (18, 2) NOT NULL,
    [TotalDeductions]     DECIMAL (18, 2) NOT NULL,
    [NetSalary]           DECIMAL (18, 2) NOT NULL,
    [PeriodDays]          TINYINT         NOT NULL,
    [DaysEmployed]        TINYINT         NOT NULL,
    [WorkingDays]         TINYINT         NOT NULL,
    [UnpaidLeaveDays]     DECIMAL (4, 1)  NOT NULL,
    [OvertimeMinutes]     INT             NOT NULL,
    [GeneratedOn]         DATE            NOT NULL,
    [CreatedAtUtc]        DATETIME2 (3)   CONSTRAINT [DF_Payslip_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]     INT             NULL,
    CONSTRAINT [PK_Payslip] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Payslip_AccountMasked] CHECK (len([AccountMasked])=(9) AND left([AccountMasked],(5))=(replicate(nchar((8226)),(4))+N' ') AND NOT right([AccountMasked],(4)) like (N'%[^0-9]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Payslip_Amounts] CHECK ([BasicSalary]>=(0) AND [GrossSalary]>=[BasicSalary] AND [TotalDeductions]>=(0) AND [NetSalary]=([GrossSalary]-[TotalDeductions])),
    CONSTRAINT [CK_Payslip_Days] CHECK ([PeriodDays]>=(28) AND [PeriodDays]<=(31) AND ([DaysEmployed]>=(1) AND [DaysEmployed]<=[PeriodDays]) AND [WorkingDays]<=[PeriodDays] AND [UnpaidLeaveDays]>=(0) AND [OvertimeMinutes]>=(0)),
    CONSTRAINT [FK_Payslip_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_Payslip_PayrollRun] FOREIGN KEY ([PayrollRunId]) REFERENCES [pay].[PayrollRun] ([Id]),
    CONSTRAINT [UQ_Payslip_PayrollRunId_EmployeeId] UNIQUE NONCLUSTERED ([PayrollRunId] ASC, [EmployeeId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Payslip_DepartmentId]
    ON [pay].[Payslip]([DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Payslip_EmployeeId]
    ON [pay].[Payslip]([EmployeeId] ASC)
    INCLUDE([PayrollRunId]);


GO
-- Payslips of an approved or paid run cannot be added, changed or removed (name kept from when only Paid was locked).
-- Allowed: changes only while the run is Draft or Pending Approval; to return an approved run to draft, set the run to Draft first, then delete its payslips (same transaction).
CREATE TRIGGER [pay].[TR_Payslip_PaidRunIsFinal]
ON [pay].[Payslip]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    -- Reads the run's status after any earlier statement in the transaction, so a run already set to
    -- Draft allows its payslips to be deleted.
    IF EXISTS (
        SELECT 1
        FROM (SELECT [PayrollRunId] FROM inserted
              UNION
              SELECT [PayrollRunId] FROM deleted) AS c
        JOIN [pay].[PayrollRun] AS r ON r.[Id] = c.[PayrollRunId]
        WHERE r.[Status] IN ('Approved', 'Paid'))
        THROW 51002, N'Payslips of an approved or paid payroll run are locked.', 1;
END;