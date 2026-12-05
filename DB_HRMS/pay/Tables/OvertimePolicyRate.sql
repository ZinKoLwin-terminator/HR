CREATE TABLE [pay].[OvertimePolicyRate] (
    [Id]               INT                                                IDENTITY (1, 1) NOT NULL,
    [OvertimePolicyId] INT                                                NOT NULL,
    [DayType]          VARCHAR (30)                                       NOT NULL,
    [FromMinutes]      SMALLINT                                           NOT NULL,
    [ToMinutes]        SMALLINT                                           NULL,
    [RateType]         VARCHAR (30)                                       NOT NULL,
    [Value]            DECIMAL (18, 4)                                    NOT NULL,
    [ValidFromUtc]     DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]       DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_OvertimePolicyRate] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_OvertimePolicyRate_DayType] CHECK ([DayType]='CompanyHoliday' OR [DayType]='PublicHoliday' OR [DayType]='RestDay' OR [DayType]='Normal'),
    CONSTRAINT [CK_OvertimePolicyRate_Range] CHECK ([FromMinutes]>=(0) AND ([ToMinutes] IS NULL OR [ToMinutes]>[FromMinutes])),
    CONSTRAINT [CK_OvertimePolicyRate_RateType] CHECK ([RateType]='FixedPerDay' OR [RateType]='FixedPerHour' OR [RateType]='Multiplier'),
    CONSTRAINT [CK_OvertimePolicyRate_Value] CHECK ([Value]>=(0)),
    CONSTRAINT [FK_OvertimePolicyRate_OvertimePolicy] FOREIGN KEY ([OvertimePolicyId]) REFERENCES [pay].[OvertimePolicy] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_OvertimePolicyRate_Tier] UNIQUE NONCLUSTERED ([OvertimePolicyId] ASC, [DayType] ASC, [FromMinutes] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[pay].[OvertimePolicyRateHistory], DATA_CONSISTENCY_CHECK=ON));

