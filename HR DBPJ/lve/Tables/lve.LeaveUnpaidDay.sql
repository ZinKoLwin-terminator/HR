-- The days of approved leave the sandwich rule (lve.SandwichLeaveRule) made unpaid. Payroll deducts the 'Unpaid' days of its month.
CREATE TABLE [lve].[LeaveUnpaidDay]
(
    [Id]                  int           IDENTITY (1, 1) NOT NULL,
    [LeaveApplicationId]  int           NOT NULL,
    [Date]                date          NOT NULL,
    -- 'Unpaid': deducted. 'Waived': an approver kept it paid. 'MonthClosed': paid, because the payroll of its month was finished.
    [Outcome]             varchar(30)   NOT NULL,
    -- Why it was waived, and who did it (the employee is NULL for the built-in administrator).
    [Reason]              nvarchar(250) NULL,
    [WaivedByEmployeeId]  int           NULL,
    [WaivedByUserId]      int           NULL,
    [WaivedByName]        nvarchar(130) NULL,
    [WaivedOn]            date          NULL,
    [CreatedAtUtc]        datetime2(3)  NOT NULL CONSTRAINT [DF_LeaveUnpaidDay_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]     int           NULL,
    [ModifiedAtUtc]       datetime2(3)  NOT NULL CONSTRAINT [DF_LeaveUnpaidDay_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId]    int           NULL,
    [RowVersion]          rowversion    NOT NULL,
    -- System-versioned: it decides pay, so days that were removed or waived stay traceable.
    [ValidFromUtc]        datetime2(7)  GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]          datetime2(7)  GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_LeaveUnpaidDay] PRIMARY KEY CLUSTERED ([Id]),
    -- A day between two blocks of days off is deducted once.
    CONSTRAINT [UQ_LeaveUnpaidDay_LeaveApplicationId_Date] UNIQUE ([LeaveApplicationId], [Date]),
    CONSTRAINT [FK_LeaveUnpaidDay_LeaveApplication] FOREIGN KEY ([LeaveApplicationId]) REFERENCES [lve].[LeaveApplication] ([Id]),
    CONSTRAINT [FK_LeaveUnpaidDay_Employee_WaivedByEmployeeId] FOREIGN KEY ([WaivedByEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [CK_LeaveUnpaidDay_Outcome] CHECK ([Outcome] IN ('Unpaid', 'Waived', 'MonthClosed')),
    -- Exactly the waived days have a reason, a name and a date.
    CONSTRAINT [CK_LeaveUnpaidDay_Waived] CHECK (
        ([Outcome] = 'Waived' AND [Reason] IS NOT NULL AND LEN(LTRIM([Reason])) > 0 AND [WaivedByName] IS NOT NULL AND [WaivedOn] IS NOT NULL)
     OR ([Outcome] <> 'Waived' AND [Reason] IS NULL AND [WaivedByEmployeeId] IS NULL AND [WaivedByUserId] IS NULL AND [WaivedByName] IS NULL AND [WaivedOn] IS NULL))
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [lve].[LeaveUnpaidDayHistory], DATA_CONSISTENCY_CHECK = ON));
GO

-- Payroll reads the days of a month.
CREATE NONCLUSTERED INDEX [IX_LeaveUnpaidDay_Date] ON [lve].[LeaveUnpaidDay] ([Date]) INCLUDE ([LeaveApplicationId], [Outcome]);
GO

CREATE NONCLUSTERED INDEX [IX_LeaveUnpaidDay_WaivedByEmployeeId] ON [lve].[LeaveUnpaidDay] ([WaivedByEmployeeId]);
