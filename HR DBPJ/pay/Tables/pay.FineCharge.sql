-- What a payslip took of a fine. A carried-over fine has one row per payslip. Removed with the payslip when its run returns to
-- draft, which makes the fine due again.
CREATE TABLE [pay].[FineCharge]
(
    [Id]            int            IDENTITY (1, 1) NOT NULL,
    [PayslipId]     int            NOT NULL,
    [FineId]        int            NOT NULL,
    [Amount]        decimal(18, 2) NOT NULL,
    -- Above the limit of the month and not carried over: never deducted.
    [DroppedAmount] decimal(18, 2) NOT NULL,
    CONSTRAINT [PK_FineCharge] PRIMARY KEY CLUSTERED ([Id]),
    -- Also the FK index of the payslip.
    CONSTRAINT [UQ_FineCharge_PayslipId_FineId] UNIQUE ([PayslipId], [FineId]),
    CONSTRAINT [FK_FineCharge_Payslip] FOREIGN KEY ([PayslipId]) REFERENCES [pay].[Payslip] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_FineCharge_Fine] FOREIGN KEY ([FineId]) REFERENCES [pay].[Fine] ([Id]),
    CONSTRAINT [CK_FineCharge_Amounts] CHECK ([Amount] >= 0 AND [DroppedAmount] >= 0 AND [Amount] + [DroppedAmount] > 0)
);
GO

CREATE NONCLUSTERED INDEX [IX_FineCharge_FineId] ON [pay].[FineCharge] ([FineId]);
