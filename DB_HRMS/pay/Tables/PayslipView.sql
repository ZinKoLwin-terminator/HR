CREATE TABLE [pay].[PayslipView] (
    [Id]               INT           IDENTITY (1, 1) NOT NULL,
    [PayslipId]        INT           NOT NULL,
    [FirstViewedAtUtc] DATETIME2 (3) CONSTRAINT [DF_PayslipView_FirstViewedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    CONSTRAINT [PK_PayslipView] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [FK_PayslipView_Payslip] FOREIGN KEY ([PayslipId]) REFERENCES [pay].[Payslip] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_PayslipView_PayslipId] UNIQUE NONCLUSTERED ([PayslipId] ASC)
);

