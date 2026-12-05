-- How each approved overtime entry of a payslip was worked out, as a snapshot: one row per tier and kind of day, one per
-- night premium, and a 'None' row for an entry that pays nothing (so it counts as handled). SAMPLE figures only.
CREATE TABLE [pay].[PayslipOvertime]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [PayslipId]        int            NOT NULL,
    [OvertimeRecordId] int            NOT NULL,
    [OvertimePolicyId] int            NOT NULL,
    [SortOrder]        smallint       NOT NULL,
    -- 1..n within the entry; with the unique index below it keeps one entry from being paid on two payslips.
    [EntryRow]         smallint       NOT NULL,
    [Date]             date           NOT NULL,
    [Kind]             varchar(30)    NOT NULL,
    [DayType]          varchar(30)    NOT NULL,
    -- Minutes of the request, repeated on every row of the entry.
    [ApprovedMinutes]  smallint       NOT NULL,
    -- Paid minutes of this row. Night premium rows repeat minutes already counted by an Overtime row.
    [Minutes]          int            NOT NULL,
    [RateType]         varchar(30)    NULL,
    [RateValue]        decimal(18, 4) NULL,
    [HourlyRate]       decimal(18, 4) NULL,
    -- Before rounding: the payslip line rounds the sum of its rows.
    [Amount]           decimal(18, 4) NOT NULL,
    -- Why fewer minutes were paid than approved.
    [Note]             nvarchar(200)  NULL,
    CONSTRAINT [PK_PayslipOvertime] PRIMARY KEY CLUSTERED ([Id]),
    -- Also the FK index.
    CONSTRAINT [UQ_PayslipOvertime_PayslipId_SortOrder] UNIQUE ([PayslipId], [SortOrder]),
    -- Owned by the payslip: removed with it.
    CONSTRAINT [FK_PayslipOvertime_Payslip] FOREIGN KEY ([PayslipId]) REFERENCES [pay].[Payslip] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_PayslipOvertime_OvertimeRecord] FOREIGN KEY ([OvertimeRecordId]) REFERENCES [att].[OvertimeRecord] ([Id]),
    -- A policy used by a payslip cannot be deleted.
    CONSTRAINT [FK_PayslipOvertime_OvertimePolicy] FOREIGN KEY ([OvertimePolicyId]) REFERENCES [pay].[OvertimePolicy] ([Id]),
    CONSTRAINT [CK_PayslipOvertime_Kind] CHECK ([Kind] IN ('Overtime', 'NightPremium', 'None')),
    CONSTRAINT [CK_PayslipOvertime_DayType] CHECK ([DayType] IN ('Normal', 'RestDay', 'PublicHoliday', 'CompanyHoliday')),
    CONSTRAINT [CK_PayslipOvertime_RateType] CHECK ([RateType] IN ('Multiplier', 'FixedPerHour', 'FixedPerDay')),
    CONSTRAINT [CK_PayslipOvertime_Amounts] CHECK ([ApprovedMinutes] > 0 AND [Minutes] >= 0 AND [Amount] >= 0 AND ([RateValue] IS NULL OR [RateValue] >= 0) AND ([HourlyRate] IS NULL OR [HourlyRate] >= 0)),
    CONSTRAINT [CK_PayslipOvertime_EntryRow] CHECK ([EntryRow] >= 1),
    CONSTRAINT [CK_PayslipOvertime_NightRateType] CHECK ([Kind] <> 'NightPremium' OR [RateType] <> 'FixedPerDay'),
    CONSTRAINT [CK_PayslipOvertime_None] CHECK (
        ([Kind] = 'None' AND [Minutes] = 0 AND [Amount] = 0 AND [RateType] IS NULL AND [RateValue] IS NULL)
     OR ([Kind] <> 'None' AND [Minutes] > 0 AND [RateType] IS NOT NULL AND [RateValue] IS NOT NULL))
);
GO

-- "Was this entry already handled by a payslip?" Unique: every entry starts at row 1, so a second payslip cannot hold it.
CREATE UNIQUE NONCLUSTERED INDEX [UQ_PayslipOvertime_OvertimeRecordId_EntryRow] ON [pay].[PayslipOvertime] ([OvertimeRecordId], [EntryRow]) INCLUDE ([PayslipId], [Date], [Minutes], [Kind]);
GO

-- The last overtime date a policy paid.
CREATE NONCLUSTERED INDEX [IX_PayslipOvertime_OvertimePolicyId_Date] ON [pay].[PayslipOvertime] ([OvertimePolicyId], [Date]) INCLUDE ([PayslipId]);
