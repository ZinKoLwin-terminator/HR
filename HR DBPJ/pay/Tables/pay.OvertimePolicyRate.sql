-- What an hour of overtime is worth under a policy, by kind of day and by how much overtime the entry already has (tiers).
-- The API checks that every kind of day starts at 0, has no gap or overlap and ends with an open tier.
-- Temporal: earlier rates stay in pay.OvertimePolicyRateHistory.
CREATE TABLE [pay].[OvertimePolicyRate]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [OvertimePolicyId] int            NOT NULL,
    [DayType]          varchar(30)    NOT NULL,
    [FromMinutes]      smallint       NOT NULL,
    -- End of the tier (not included); NULL: no end.
    [ToMinutes]        smallint       NULL,
    [RateType]         varchar(30)    NOT NULL,
    -- A multiple of the hourly rate, an amount per hour, or an amount per entry. 0: not paid.
    [Value]            decimal(18, 4) NOT NULL,
    [ValidFromUtc]     datetime2(7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]       datetime2(7) GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_OvertimePolicyRate] PRIMARY KEY CLUSTERED ([Id]),
    -- Also the FK index.
    CONSTRAINT [UQ_OvertimePolicyRate_Tier] UNIQUE ([OvertimePolicyId], [DayType], [FromMinutes]),
    -- Owned by the policy: removed with it.
    CONSTRAINT [FK_OvertimePolicyRate_OvertimePolicy] FOREIGN KEY ([OvertimePolicyId]) REFERENCES [pay].[OvertimePolicy] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_OvertimePolicyRate_DayType] CHECK ([DayType] IN ('Normal', 'RestDay', 'PublicHoliday', 'CompanyHoliday')),
    CONSTRAINT [CK_OvertimePolicyRate_Range] CHECK ([FromMinutes] >= 0 AND ([ToMinutes] IS NULL OR [ToMinutes] > [FromMinutes])),
    CONSTRAINT [CK_OvertimePolicyRate_RateType] CHECK ([RateType] IN ('Multiplier', 'FixedPerHour', 'FixedPerDay')),
    CONSTRAINT [CK_OvertimePolicyRate_Value] CHECK ([Value] >= 0)
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [pay].[OvertimePolicyRateHistory], DATA_CONSISTENCY_CHECK = ON));
