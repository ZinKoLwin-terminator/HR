CREATE TABLE [hr].[EmployeeBankAccount] (
    [Id]               INT                                                IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       INT                                                NOT NULL,
    [BankName]         NVARCHAR (60)                                      NOT NULL,
    [BranchName]       NVARCHAR (60)                                      NULL,
    [AccountName]      NVARCHAR (80)                                      NOT NULL,
    [AccountNumber]    VARCHAR (20)                                       NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)                                      CONSTRAINT [DF_EmployeeBankAccount_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT                                                NULL,
    [ModifiedAtUtc]    DATETIME2 (3)                                      CONSTRAINT [DF_EmployeeBankAccount_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT                                                NULL,
    [RowVersion]       ROWVERSION                                         NOT NULL,
    [ValidFromUtc]     DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]       DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_EmployeeBankAccount] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_EmployeeBankAccount_AccountNumber] CHECK (len([AccountNumber])>=(8) AND NOT [AccountNumber] like ('%[^0-9]%') collate Latin1_General_BIN2),
    CONSTRAINT [FK_EmployeeBankAccount_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_EmployeeBankAccount_EmployeeId] UNIQUE NONCLUSTERED ([EmployeeId] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[hr].[EmployeeBankAccountHistory], DATA_CONSISTENCY_CHECK=ON));

