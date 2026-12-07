CREATE TABLE [pay].[FinePolicyTier] (
    [FinePolicyId] INT             NOT NULL,
    [FromMinutes]  SMALLINT        NOT NULL,
    [Method]       VARCHAR (30)    NOT NULL,
    [Value]        DECIMAL (18, 2) NOT NULL,
    CONSTRAINT [PK_FinePolicyTier] PRIMARY KEY CLUSTERED ([FinePolicyId] ASC, [FromMinutes] ASC),
    CONSTRAINT [CK_FinePolicyTier_FromMinutes] CHECK ([FromMinutes]>=(1) AND [FromMinutes]<=(1440)),
    CONSTRAINT [CK_FinePolicyTier_Method] CHECK ([Method]='ProRata' OR [Method]='PercentOfDailyRate' OR [Method]='PerMinute' OR [Method]='Fixed'),
    CONSTRAINT [CK_FinePolicyTier_Value] CHECK ([Value]>=(0) AND ([Method]<>'PercentOfDailyRate' OR [Value]<=(100)) AND ([Method]<>'ProRata' OR [Value]=(0))),
    CONSTRAINT [FK_FinePolicyTier_FinePolicy] FOREIGN KEY ([FinePolicyId]) REFERENCES [pay].[FinePolicy] ([Id]) ON DELETE CASCADE
);

