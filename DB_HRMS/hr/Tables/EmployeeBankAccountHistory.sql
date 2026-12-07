CREATE TABLE [hr].[EmployeeBankAccountHistory] (
    [Id]               INT           NOT NULL,
    [EmployeeId]       INT           NOT NULL,
    [BankName]         NVARCHAR (60) NOT NULL,
    [BranchName]       NVARCHAR (60) NULL,
    [AccountName]      NVARCHAR (80) NOT NULL,
    [AccountNumber]    VARCHAR (20)  NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3) NOT NULL,
    [CreatedByUserId]  INT           NULL,
    [ModifiedAtUtc]    DATETIME2 (3) NOT NULL,
    [ModifiedByUserId] INT           NULL,
    [RowVersion]       ROWVERSION    NOT NULL,
    [ValidFromUtc]     DATETIME2 (7) NOT NULL,
    [ValidToUtc]       DATETIME2 (7) NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_EmployeeBankAccountHistory]
    ON [hr].[EmployeeBankAccountHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

