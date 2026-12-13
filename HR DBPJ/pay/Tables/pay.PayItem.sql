-- A one-off amount of one employee for one month (a bonus, a difference, an advance recovery), in a salary component: the
-- component's type (Earning or Deduction) gives the sign; its own fixed or percent value is not used. One item per employee,
-- month and component (entering twice means entering the sum). Items of a month whose payroll run is approved or paid are
-- locked (pay.TR_PayItem_PaidRunIsFinal); the API also refuses changes while the run is pending approval. SAMPLE figures only.
CREATE TABLE [pay].[PayItem]
(
    [Id]                int            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]        int            NOT NULL,
    [Year]              smallint       NOT NULL,
    [Month]             tinyint        NOT NULL,
    [SalaryComponentId] int            NOT NULL,
    [Amount]            decimal(18, 2) NOT NULL,
    -- HR's note; never printed on the payslip.
    [Note]              nvarchar(200)  NULL,
    [CreatedAtUtc]      datetime2(3)   NOT NULL CONSTRAINT [DF_PayItem_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]   int            NULL,
    [ModifiedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_PayItem_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId]  int            NULL,
    [RowVersion]        rowversion     NOT NULL,
    [ValidFromUtc]      datetime2(7)   GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        datetime2(7)   GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    -- Added after the table was first published, so they come last (an ALTER TABLE ADD, no rebuild).
    -- Who made it: 'Manual' (HR, Excel) or 'AttendanceBonus' (the attendance bonus generator). An HR edit makes a generated item
    -- Manual, and the generator never touches a Manual item again.
    [Source]            varchar(30)    NOT NULL CONSTRAINT [DF_PayItem_Source] DEFAULT ('Manual'),
    -- The attendance bonus count (leave, absent and not-employed days) a generated item was worked out from; NULL for Manual.
    [CountedDays]       decimal(4, 1)  NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_PayItem] PRIMARY KEY CLUSTERED ([Id]),
    -- One item per employee, month and component; also serves the FK to the employee.
    CONSTRAINT [UQ_PayItem_EmployeeId_Year_Month_SalaryComponentId] UNIQUE ([EmployeeId], [Year], [Month], [SalaryComponentId]),
    CONSTRAINT [FK_PayItem_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_PayItem_SalaryComponent] FOREIGN KEY ([SalaryComponentId]) REFERENCES [pay].[SalaryComponent] ([Id]),
    CONSTRAINT [CK_PayItem_Amount] CHECK ([Amount] > 0),
    CONSTRAINT [CK_PayItem_Month] CHECK ([Month] BETWEEN 1 AND 12),
    CONSTRAINT [CK_PayItem_Source] CHECK ([Source] IN ('Manual', 'AttendanceBonus')),
    CONSTRAINT [CK_PayItem_CountedDays] CHECK (([Source] = 'Manual' AND [CountedDays] IS NULL) OR [Source] <> 'Manual'),
    -- From the first year a payroll run accepts (the integration tests use the reserved year 1999).
    CONSTRAINT [CK_PayItem_Year] CHECK ([Year] BETWEEN 1900 AND 2100)
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [pay].[PayItemHistory], DATA_CONSISTENCY_CHECK = ON));
GO

-- What processing a run reads: the items of its month.
CREATE NONCLUSTERED INDEX [IX_PayItem_Year_Month] ON [pay].[PayItem] ([Year], [Month]) INCLUDE ([EmployeeId], [SalaryComponentId], [Amount]);
GO

CREATE NONCLUSTERED INDEX [IX_PayItem_SalaryComponentId] ON [pay].[PayItem] ([SalaryComponentId]);
