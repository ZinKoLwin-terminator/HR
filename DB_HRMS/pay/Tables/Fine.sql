CREATE TABLE [pay].[Fine] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       INT             NOT NULL,
    [FineTypeId]       INT             NOT NULL,
    [Date]             DATE            NOT NULL,
    [Amount]           DECIMAL (18, 2) NOT NULL,
    [Reason]           NVARCHAR (200)  NULL,
    [LateMinutes]      SMALLINT        NULL,
    [RuleText]         NVARCHAR (120)  NULL,
    [Status]           VARCHAR (30)    CONSTRAINT [DF_Fine_Status] DEFAULT ('Pending') NOT NULL,
    [DecidedByUserId]  INT             NULL,
    [DecidedByName]    NVARCHAR (130)  NULL,
    [DecidedOn]        DATE            NULL,
    [DecisionReason]   NVARCHAR (200)  NULL,
    [CreatedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_Fine_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT             NULL,
    [ModifiedAtUtc]    DATETIME2 (3)   CONSTRAINT [DF_Fine_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT             NULL,
    [RowVersion]       ROWVERSION      NOT NULL,
    CONSTRAINT [PK_Fine] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Fine_Amount] CHECK ([Amount]>(0)),
    CONSTRAINT [CK_Fine_Attendance] CHECK ([LateMinutes] IS NULL AND [RuleText] IS NULL AND len(ltrim([Reason]))>(0) AND [Reason] IS NOT NULL OR [LateMinutes]>(0) AND [LateMinutes] IS NOT NULL AND [RuleText] IS NOT NULL),
    CONSTRAINT [CK_Fine_Decision] CHECK ([Status]='Pending' AND [DecidedByUserId] IS NULL AND [DecidedByName] IS NULL AND [DecidedOn] IS NULL AND [DecisionReason] IS NULL OR [Status]<>'Pending' AND [DecidedByUserId] IS NOT NULL AND [DecidedByName] IS NOT NULL AND [DecidedOn] IS NOT NULL AND ([Status]='Approved' OR [DecisionReason] IS NOT NULL)),
    CONSTRAINT [CK_Fine_Status] CHECK ([Status]='Waived' OR [Status]='Rejected' OR [Status]='Approved' OR [Status]='Pending'),
    CONSTRAINT [FK_Fine_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_Fine_FineType] FOREIGN KEY ([FineTypeId]) REFERENCES [pay].[FineType] ([Id])
);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_Fine_EmployeeId_Date_Attendance]
    ON [pay].[Fine]([EmployeeId] ASC, [Date] ASC) WHERE ([LateMinutes] IS NOT NULL);


GO
CREATE NONCLUSTERED INDEX [IX_Fine_Date]
    ON [pay].[Fine]([Date] ASC)
    INCLUDE([EmployeeId], [Status]);


GO
CREATE NONCLUSTERED INDEX [IX_Fine_EmployeeId]
    ON [pay].[Fine]([EmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Fine_FineTypeId]
    ON [pay].[Fine]([FineTypeId] ASC);

