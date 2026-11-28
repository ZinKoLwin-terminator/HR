-- When the employee first opened a payslip in self-service (web "My payslips" or the mobile app). Kept apart from
-- pay.Payslip so that payslips stay unchanged once their run is approved (see TR_Payslip_PaidRunIsFinal).
-- Removed with the payslip when its run returns to draft.
CREATE TABLE [pay].[PayslipView]
(
    [Id]               int          IDENTITY (1, 1) NOT NULL,
    [PayslipId]        int          NOT NULL,
    [FirstViewedAtUtc] datetime2(3) NOT NULL CONSTRAINT [DF_PayslipView_FirstViewedAtUtc] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [PK_PayslipView] PRIMARY KEY CLUSTERED ([Id]),
    -- One row per payslip: only the first view is kept.
    CONSTRAINT [UQ_PayslipView_PayslipId] UNIQUE ([PayslipId]),
    CONSTRAINT [FK_PayslipView_Payslip] FOREIGN KEY ([PayslipId]) REFERENCES [pay].[Payslip] ([Id]) ON DELETE CASCADE
);
