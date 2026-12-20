-- Snapshot of one employee's pay for one run. Name, organization and bank columns are copied at
-- processing time so later changes do not alter the payslip. SAMPLE figures only.
-- PaymentMethod: 'Bank' (paid by transfer: bank name and masked account copied) or 'Cash' (the employee
-- has no usable bank account: both bank columns are NULL). Cash payslips are left out of bank transfer files.
CREATE TABLE [pay].[Payslip]
(
    [Id]              int            IDENTITY (1, 1) NOT NULL,
    [PayrollRunId]    int            NOT NULL,
    [EmployeeId]      int            NOT NULL,
    [PeriodName]      nvarchar(30)   NOT NULL,
    [EmployeeCode]    nvarchar(12)   NOT NULL,
    [EmployeeName]    nvarchar(130)  NOT NULL,
    -- Snapshot of the department at processing time (no FK, so the payslip survives reorganisations).
    [DepartmentId]    int            NOT NULL,
    [DepartmentName]  nvarchar(100)  NOT NULL,
    [PositionTitle]   nvarchar(100)  NOT NULL,
    [CompanyName]     nvarchar(100)  NOT NULL,
    -- Address of the employing company (org.Company: address, city, country), copied at processing. NULL on payslips made before it was copied.
    [CompanyAddress]  nvarchar(330)  NULL,
    -- NULL on a Cash payslip.
    [BankName]        nvarchar(60)   NULL,
    -- Masked account only: four bullets, a space and the last 4 digits. The full number stays in hr.EmployeeBankAccount. NULL on a Cash payslip.
    [AccountMasked]   nvarchar(9)    NULL,
    -- Salary structure of the assignment used, copied at processing. NULL on payslips made before it was copied.
    [SalaryStructureName] nvarchar(60) NULL,
    [BasicSalary]     decimal(18, 2) NOT NULL,
    [GrossSalary]     decimal(18, 2) NOT NULL,
    [TotalDeductions] decimal(18, 2) NOT NULL,
    [NetSalary]       decimal(18, 2) NOT NULL,
    [PeriodDays]      tinyint        NOT NULL,
    [DaysEmployed]    tinyint        NOT NULL,
    [WorkingDays]     tinyint        NOT NULL,
    [UnpaidLeaveDays] decimal(4, 1)  NOT NULL,
    [OvertimeMinutes] int            NOT NULL,
    [GeneratedOn]     date           NOT NULL,
    [CreatedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_Payslip_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId] int            NULL,
    -- Added after the table had rows (last, with a default): payslips made before it are Bank.
    [PaymentMethod]   varchar(10)    NOT NULL CONSTRAINT [DF_Payslip_PaymentMethod] DEFAULT ('Bank'),
    -- The days the basic and the Fixed components were paid for, of PaidDaysOf: the days employed of PeriodDays by calendar
    -- days, or the paid days of the proration rule's fixed month (joined on 27 December, 26 of 30 days not employed: 4 of 30).
    -- Added after the table had rows (last, NULL): payslips made before it read as DaysEmployed of PeriodDays.
    [PaidDays]        tinyint        NULL,
    [PaidDaysOf]      tinyint        NULL,
    CONSTRAINT [PK_Payslip] PRIMARY KEY CLUSTERED ([Id]),
    -- One payslip per employee per run; also the FK index for the run.
    CONSTRAINT [UQ_Payslip_PayrollRunId_EmployeeId] UNIQUE ([PayrollRunId], [EmployeeId]),
    CONSTRAINT [FK_Payslip_PayrollRun] FOREIGN KEY ([PayrollRunId]) REFERENCES [pay].[PayrollRun] ([Id]),
    CONSTRAINT [FK_Payslip_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    -- Exactly four bullets (U+2022), a space and the last four digits (NULL on a Cash payslip).
    CONSTRAINT [CK_Payslip_AccountMasked] CHECK ([AccountMasked] IS NULL OR (LEN([AccountMasked]) = 9 AND LEFT([AccountMasked], 5) = REPLICATE(NCHAR(8226), 4) + N' ' AND RIGHT([AccountMasked], 4) NOT LIKE N'%[^0-9]%' COLLATE Latin1_General_BIN2)),
    CONSTRAINT [CK_Payslip_PaymentMethod] CHECK ([PaymentMethod] IN ('Bank', 'Cash')),
    -- A Bank payslip has both bank columns; a Cash payslip has neither.
    CONSTRAINT [CK_Payslip_PaymentMethodBank] CHECK (([PaymentMethod] = 'Bank' AND [BankName] IS NOT NULL AND [AccountMasked] IS NOT NULL) OR ([PaymentMethod] = 'Cash' AND [BankName] IS NULL AND [AccountMasked] IS NULL)),
    CONSTRAINT [CK_Payslip_Amounts] CHECK ([BasicSalary] >= 0 AND [GrossSalary] >= [BasicSalary] AND [TotalDeductions] >= 0 AND [NetSalary] = [GrossSalary] - [TotalDeductions]),
    CONSTRAINT [CK_Payslip_Days] CHECK ([PeriodDays] BETWEEN 28 AND 31 AND [DaysEmployed] BETWEEN 1 AND [PeriodDays] AND [WorkingDays] <= [PeriodDays] AND [UnpaidLeaveDays] >= 0 AND [OvertimeMinutes] >= 0),
    -- Both or neither; out of a month (or a fixed month) of 28 to 31 days. 0 days paid is possible on a fixed month (employed
    -- only on the 31st of a 30-day fixed month).
    CONSTRAINT [CK_Payslip_PaidDays] CHECK (([PaidDays] IS NULL AND [PaidDaysOf] IS NULL)
        OR ([PaidDaysOf] BETWEEN 28 AND 31 AND [PaidDays] BETWEEN 0 AND [PaidDaysOf]))
);
GO

CREATE NONCLUSTERED INDEX [IX_Payslip_EmployeeId] ON [pay].[Payslip] ([EmployeeId]) INCLUDE ([PayrollRunId]);
GO

-- Payslip list filter by department.
CREATE NONCLUSTERED INDEX [IX_Payslip_DepartmentId] ON [pay].[Payslip] ([DepartmentId]);
