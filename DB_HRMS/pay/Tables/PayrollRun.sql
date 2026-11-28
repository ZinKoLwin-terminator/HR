CREATE TABLE [pay].[PayrollRun] (
    [Id]                INT                                                IDENTITY (1, 1) NOT NULL,
    [PeriodName]        NVARCHAR (30)                                      NOT NULL,
    [Year]              SMALLINT                                           NOT NULL,
    [Month]             TINYINT                                            NOT NULL,
    [StartDate]         DATE                                               NOT NULL,
    [EndDate]           DATE                                               NOT NULL,
    [PayDate]           DATE                                               NOT NULL,
    [Status]            VARCHAR (30)                                       CONSTRAINT [DF_PayrollRun_Status] DEFAULT ('Draft') NOT NULL,
    [EmployeeCount]     INT                                                CONSTRAINT [DF_PayrollRun_EmployeeCount] DEFAULT ((0)) NOT NULL,
    [TotalBasic]        DECIMAL (18, 2)                                    CONSTRAINT [DF_PayrollRun_TotalBasic] DEFAULT ((0)) NOT NULL,
    [TotalAllowances]   DECIMAL (18, 2)                                    CONSTRAINT [DF_PayrollRun_TotalAllowances] DEFAULT ((0)) NOT NULL,
    [TotalGross]        DECIMAL (18, 2)                                    CONSTRAINT [DF_PayrollRun_TotalGross] DEFAULT ((0)) NOT NULL,
    [TotalDeductions]   DECIMAL (18, 2)                                    CONSTRAINT [DF_PayrollRun_TotalDeductions] DEFAULT ((0)) NOT NULL,
    [TotalNet]          DECIMAL (18, 2)                                    CONSTRAINT [DF_PayrollRun_TotalNet] DEFAULT ((0)) NOT NULL,
    [ProcessedOn]       DATE                                               NULL,
    [ApprovedByUserId]  INT                                                NULL,
    [ApprovedByName]    NVARCHAR (130)                                     NULL,
    [ApprovedOn]        DATE                                               NULL,
    [PaidOn]            DATE                                               NULL,
    [CreatedAtUtc]      DATETIME2 (3)                                      CONSTRAINT [DF_PayrollRun_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT                                                NULL,
    [ModifiedAtUtc]     DATETIME2 (3)                                      CONSTRAINT [DF_PayrollRun_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT                                                NULL,
    [RowVersion]        ROWVERSION                                         NOT NULL,
    [ValidFromUtc]      DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    [ProcessedByUserId] INT                                                NULL,
    [ProcessedByName]   NVARCHAR (130)                                     NULL,
    CONSTRAINT [PK_PayrollRun] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_PayrollRun_ApproverNotProcessor] CHECK ([ApprovedByUserId]<>[ProcessedByUserId]),
    CONSTRAINT [CK_PayrollRun_Lifecycle] CHECK ([Status]='Draft' AND [ProcessedOn] IS NULL AND [ProcessedByUserId] IS NULL AND [ProcessedByName] IS NULL AND [ApprovedOn] IS NULL AND [ApprovedByUserId] IS NULL AND [ApprovedByName] IS NULL AND [PaidOn] IS NULL AND [EmployeeCount]=(0) OR [Status]='Pending Approval' AND [ProcessedOn] IS NOT NULL AND [ProcessedByUserId] IS NOT NULL AND [ProcessedByName] IS NOT NULL AND [ApprovedOn] IS NULL AND [ApprovedByUserId] IS NULL AND [ApprovedByName] IS NULL AND [PaidOn] IS NULL OR [Status]='Approved' AND [ProcessedOn] IS NOT NULL AND [ProcessedByUserId] IS NOT NULL AND [ProcessedByName] IS NOT NULL AND [ApprovedOn] IS NOT NULL AND [ApprovedByUserId] IS NOT NULL AND [ApprovedByName] IS NOT NULL AND [PaidOn] IS NULL OR [Status]='Paid' AND [ProcessedOn] IS NOT NULL AND [ProcessedByUserId] IS NOT NULL AND [ProcessedByName] IS NOT NULL AND [ApprovedOn] IS NOT NULL AND [ApprovedByUserId] IS NOT NULL AND [ApprovedByName] IS NOT NULL AND [PaidOn] IS NOT NULL),
    CONSTRAINT [CK_PayrollRun_Month] CHECK ([Month]>=(1) AND [Month]<=(12)),
    CONSTRAINT [CK_PayrollRun_PayDate] CHECK ([PayDate]>=[StartDate]),
    CONSTRAINT [CK_PayrollRun_PeriodDates] CHECK ([StartDate]=datefromparts([Year],[Month],(1)) AND [EndDate]=eomonth([StartDate])),
    CONSTRAINT [CK_PayrollRun_Status] CHECK ([Status]='Paid' OR [Status]='Approved' OR [Status]='Pending Approval' OR [Status]='Draft'),
    CONSTRAINT [CK_PayrollRun_Totals] CHECK ([EmployeeCount]>=(0) AND [TotalBasic]>=(0) AND [TotalDeductions]>=(0) AND [TotalGross]=([TotalBasic]+[TotalAllowances]) AND [TotalNet]=([TotalGross]-[TotalDeductions])),
    CONSTRAINT [UQ_PayrollRun_Year_Month] UNIQUE NONCLUSTERED ([Year] ASC, [Month] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[pay].[PayrollRunHistory], DATA_CONSISTENCY_CHECK=ON));


GO
-- Approved runs are locked and paid runs are final (name kept from when only Paid was locked).
-- Allowed transitions: Pending Approval -> Approved; Approved -> Paid (only Status, PaidOn, Modified* change); Approved -> Draft; nothing from Paid; no INSERT/DELETE as Approved or Paid.
CREATE TRIGGER [pay].[TR_PayrollRun_PaidIsFinal]
ON [pay].[PayrollRun]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    -- Paid is final: no change and no delete.
    IF EXISTS (SELECT 1 FROM deleted WHERE [Status] = 'Paid')
        THROW 51001, N'A paid payroll run is final and cannot be changed or deleted.', 1;

    -- Approved: never deleted, and only left by marking it paid or returning it to draft.
    IF EXISTS (
        SELECT 1
        FROM deleted AS d
        LEFT JOIN inserted AS i ON i.[Id] = d.[Id]
        WHERE d.[Status] = 'Approved'
          AND (i.[Id] IS NULL OR i.[Status] NOT IN ('Paid', 'Draft')))
        THROW 51001, N'An approved payroll run is locked. Mark it as paid or return it to draft.', 1;

    -- Marking paid changes nothing but the status, the paid date and the modification stamp.
    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE d.[Status] = 'Approved'
          AND i.[Status] = 'Paid'
          AND NOT EXISTS (
              SELECT i.[PeriodName], i.[Year], i.[Month], i.[StartDate], i.[EndDate], i.[PayDate],
                     i.[EmployeeCount], i.[TotalBasic], i.[TotalAllowances], i.[TotalGross], i.[TotalDeductions], i.[TotalNet],
                     i.[ProcessedOn], i.[ProcessedByUserId], i.[ProcessedByName],
                     i.[ApprovedOn], i.[ApprovedByUserId], i.[ApprovedByName],
                     i.[CreatedAtUtc], i.[CreatedByUserId]
              INTERSECT
              SELECT d.[PeriodName], d.[Year], d.[Month], d.[StartDate], d.[EndDate], d.[PayDate],
                     d.[EmployeeCount], d.[TotalBasic], d.[TotalAllowances], d.[TotalGross], d.[TotalDeductions], d.[TotalNet],
                     d.[ProcessedOn], d.[ProcessedByUserId], d.[ProcessedByName],
                     d.[ApprovedOn], d.[ApprovedByUserId], d.[ApprovedByName],
                     d.[CreatedAtUtc], d.[CreatedByUserId]))
        THROW 51001, N'Marking a payroll run as paid cannot change its figures or approval details.', 1;

    -- Approved and Paid are reached only through the workflow, never inserted directly.
    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        LEFT JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE (i.[Status] = 'Approved' AND (d.[Id] IS NULL OR d.[Status] <> 'Pending Approval'))
           OR (i.[Status] = 'Paid'     AND (d.[Id] IS NULL OR d.[Status] <> 'Approved')))
        THROW 51001, N'A payroll run is approved only from pending approval and paid only from approved.', 1;
END;