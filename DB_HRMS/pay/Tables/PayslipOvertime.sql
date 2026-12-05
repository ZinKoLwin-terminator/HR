CREATE TABLE [pay].[PayslipOvertime] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [PayslipId]        INT             NOT NULL,
    [OvertimeRecordId] INT             NOT NULL,
    [OvertimePolicyId] INT             NOT NULL,
    [SortOrder]        SMALLINT        NOT NULL,
    [EntryRow]         SMALLINT        NOT NULL,
    [Date]             DATE            NOT NULL,
    [Kind]             VARCHAR (30)    NOT NULL,
    [DayType]          VARCHAR (30)    NOT NULL,
    [ApprovedMinutes]  SMALLINT        NOT NULL,
    [Minutes]          INT             NOT NULL,
    [RateType]         VARCHAR (30)    NULL,
    [RateValue]        DECIMAL (18, 4) NULL,
    [HourlyRate]       DECIMAL (18, 4) NULL,
    [Amount]           DECIMAL (18, 4) NOT NULL,
    [Note]             NVARCHAR (200)  NULL,
    CONSTRAINT [PK_PayslipOvertime] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_PayslipOvertime_Amounts] CHECK ([ApprovedMinutes]>(0) AND [Minutes]>=(0) AND [Amount]>=(0) AND ([RateValue] IS NULL OR [RateValue]>=(0)) AND ([HourlyRate] IS NULL OR [HourlyRate]>=(0))),
    CONSTRAINT [CK_PayslipOvertime_DayType] CHECK ([DayType]='CompanyHoliday' OR [DayType]='PublicHoliday' OR [DayType]='RestDay' OR [DayType]='Normal'),
    CONSTRAINT [CK_PayslipOvertime_EntryRow] CHECK ([EntryRow]>=(1)),
    CONSTRAINT [CK_PayslipOvertime_Kind] CHECK ([Kind]='None' OR [Kind]='NightPremium' OR [Kind]='Overtime'),
    CONSTRAINT [CK_PayslipOvertime_NightRateType] CHECK ([Kind]<>'NightPremium' OR [RateType]<>'FixedPerDay'),
    CONSTRAINT [CK_PayslipOvertime_None] CHECK ([Kind]='None' AND [Minutes]=(0) AND [Amount]=(0) AND [RateType] IS NULL AND [RateValue] IS NULL OR [Kind]<>'None' AND [Minutes]>(0) AND [RateType] IS NOT NULL AND [RateValue] IS NOT NULL),
    CONSTRAINT [CK_PayslipOvertime_RateType] CHECK ([RateType]='FixedPerDay' OR [RateType]='FixedPerHour' OR [RateType]='Multiplier'),
    CONSTRAINT [FK_PayslipOvertime_OvertimePolicy] FOREIGN KEY ([OvertimePolicyId]) REFERENCES [pay].[OvertimePolicy] ([Id]),
    CONSTRAINT [FK_PayslipOvertime_OvertimeRecord] FOREIGN KEY ([OvertimeRecordId]) REFERENCES [att].[OvertimeRecord] ([Id]),
    CONSTRAINT [FK_PayslipOvertime_Payslip] FOREIGN KEY ([PayslipId]) REFERENCES [pay].[Payslip] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_PayslipOvertime_PayslipId_SortOrder] UNIQUE NONCLUSTERED ([PayslipId] ASC, [SortOrder] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_PayslipOvertime_OvertimePolicyId_Date]
    ON [pay].[PayslipOvertime]([OvertimePolicyId] ASC, [Date] ASC)
    INCLUDE([PayslipId]);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_PayslipOvertime_OvertimeRecordId_EntryRow]
    ON [pay].[PayslipOvertime]([OvertimeRecordId] ASC, [EntryRow] ASC)
    INCLUDE([PayslipId], [Date], [Minutes], [Kind]);


GO
-- Overtime details of an approved or paid run cannot be added, changed or removed (named like the other payslip triggers).
-- Allowed: changes only while the run is Draft or Pending Approval; rows removed by the payslip delete cascade are covered by pay.TR_Payslip_PaidRunIsFinal.
CREATE TRIGGER [pay].[TR_PayslipOvertime_PaidRunIsFinal]
ON [pay].[PayslipOvertime]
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
        THROW 51005, N'Overtime details of an approved or paid payroll run are locked.', 1;
END;