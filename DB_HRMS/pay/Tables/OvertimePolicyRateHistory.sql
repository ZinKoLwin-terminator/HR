CREATE TABLE [pay].[OvertimePolicyRateHistory] (
    [Id]               INT             NOT NULL,
    [OvertimePolicyId] INT             NOT NULL,
    [DayType]          VARCHAR (30)    NOT NULL,
    [FromMinutes]      SMALLINT        NOT NULL,
    [ToMinutes]        SMALLINT        NULL,
    [RateType]         VARCHAR (30)    NOT NULL,
    [Value]            DECIMAL (18, 4) NOT NULL,
    [ValidFromUtc]     DATETIME2 (7)   NOT NULL,
    [ValidToUtc]       DATETIME2 (7)   NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_OvertimePolicyRateHistory]
    ON [pay].[OvertimePolicyRateHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

