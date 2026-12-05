-- A fine of one employee: Pending -> Approved or Rejected; Pending or Approved -> Waived. Payroll deducts only Approved fines, and
-- what it deducted (or dropped) is in pay.FineCharge.
CREATE TABLE [pay].[Fine]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       int            NOT NULL,
    [FineTypeId]       int            NOT NULL,
    [Date]             date           NOT NULL,
    [Amount]           decimal(18, 2) NOT NULL,
    [Reason]           nvarchar(200)  NULL,
    -- Only on fines worked out from attendance: how late, and how the amount was worked out.
    [LateMinutes]      smallint       NULL,
    [RuleText]         nvarchar(120)  NULL,
    [Status]           varchar(30)    NOT NULL CONSTRAINT [DF_Fine_Status] DEFAULT ('Pending'),
    -- Who approved, rejected or waived it last, with a display-name snapshot.
    [DecidedByUserId]  int            NULL,
    [DecidedByName]    nvarchar(130)  NULL,
    [DecidedOn]        date           NULL,
    [DecisionReason]   nvarchar(200)  NULL,
    [CreatedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_Fine_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int            NULL,
    [ModifiedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_Fine_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int            NULL,
    [RowVersion]       rowversion     NOT NULL,
    CONSTRAINT [PK_Fine] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [FK_Fine_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_Fine_FineType] FOREIGN KEY ([FineTypeId]) REFERENCES [pay].[FineType] ([Id]),
    CONSTRAINT [CK_Fine_Amount] CHECK ([Amount] > 0),
    CONSTRAINT [CK_Fine_Attendance] CHECK (([LateMinutes] IS NULL AND [RuleText] IS NULL AND LEN(LTRIM([Reason])) > 0 AND [Reason] IS NOT NULL) OR ([LateMinutes] > 0 AND [LateMinutes] IS NOT NULL AND [RuleText] IS NOT NULL)),
    CONSTRAINT [CK_Fine_Status] CHECK ([Status] IN ('Pending', 'Approved', 'Rejected', 'Waived')),
    CONSTRAINT [CK_Fine_Decision] CHECK (([Status] = 'Pending' AND [DecidedByUserId] IS NULL AND [DecidedByName] IS NULL AND [DecidedOn] IS NULL AND [DecisionReason] IS NULL)
        OR ([Status] <> 'Pending' AND [DecidedByUserId] IS NOT NULL AND [DecidedByName] IS NOT NULL AND [DecidedOn] IS NOT NULL AND ([Status] = 'Approved' OR [DecisionReason] IS NOT NULL)))
);
GO

-- One attendance fine per employee and day, so generating again never doubles it.
CREATE UNIQUE NONCLUSTERED INDEX [UQ_Fine_EmployeeId_Date_Attendance] ON [pay].[Fine] ([EmployeeId], [Date]) WHERE [LateMinutes] IS NOT NULL;
GO

CREATE NONCLUSTERED INDEX [IX_Fine_EmployeeId] ON [pay].[Fine] ([EmployeeId]);
GO

CREATE NONCLUSTERED INDEX [IX_Fine_FineTypeId] ON [pay].[Fine] ([FineTypeId]);
GO

CREATE NONCLUSTERED INDEX [IX_Fine_Date] ON [pay].[Fine] ([Date]) INCLUDE ([EmployeeId], [Status]);
