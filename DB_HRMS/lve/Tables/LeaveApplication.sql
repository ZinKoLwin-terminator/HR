CREATE TABLE [lve].[LeaveApplication] (
    [Id]                 INT                                                IDENTITY (1, 1) NOT NULL,
    [ApplicationNo]      NVARCHAR (20)                                      NOT NULL,
    [EmployeeId]         INT                                                NOT NULL,
    [LeaveTypeId]        INT                                                NOT NULL,
    [StartDate]          DATE                                               NULL,
    [EndDate]            DATE                                               NULL,
    [Days]               DECIMAL (4, 1)                                     NOT NULL,
    [HalfDay]            BIT                                                CONSTRAINT [DF_LeaveApplication_HalfDay] DEFAULT ((0)) NOT NULL,
    [HalfDayPeriod]      VARCHAR (10)                                       NULL,
    [Reason]             NVARCHAR (500)                                     NULL,
    [DocumentName]       NVARCHAR (260)                                     NULL,
    [Status]             VARCHAR (30)                                       CONSTRAINT [DF_LeaveApplication_Status] DEFAULT ('Draft') NOT NULL,
    [AppliedOn]          DATE                                               NOT NULL,
    [ApproverEmployeeId] INT                                                NULL,
    [ActionedByUserId]   INT                                                NULL,
    [ActionedByName]     NVARCHAR (130)                                     NULL,
    [ActionedOn]         DATE                                               NULL,
    [ApproverRemarks]    NVARCHAR (250)                                     NULL,
    [CreatedAtUtc]       DATETIME2 (3)                                      CONSTRAINT [DF_LeaveApplication_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]    INT                                                NULL,
    [ModifiedAtUtc]      DATETIME2 (3)                                      CONSTRAINT [DF_LeaveApplication_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]   INT                                                NULL,
    [RowVersion]         ROWVERSION                                         NOT NULL,
    [ValidFromUtc]       DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]         DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_LeaveApplication] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_LeaveApplication_Actioned] CHECK (([Status]='Submitted' OR [Status]='Draft') AND [ActionedOn] IS NULL OR ([Status]='Cancelled' OR [Status]='Rejected' OR [Status]='Approved') AND [ActionedOn] IS NOT NULL),
    CONSTRAINT [CK_LeaveApplication_ApplicationNo] CHECK ([ApplicationNo] like (N'LV-[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]%') collate Latin1_General_BIN2 AND NOT [ApplicationNo] like (N'LV-____-%[^0-9]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_LeaveApplication_Complete] CHECK ([Status]='Draft' OR [StartDate] IS NOT NULL AND [Reason] IS NOT NULL AND len(ltrim([Reason]))>(0)),
    CONSTRAINT [CK_LeaveApplication_DateOrder] CHECK ([EndDate]>=[StartDate]),
    CONSTRAINT [CK_LeaveApplication_DatesTogether] CHECK ([StartDate] IS NULL AND [EndDate] IS NULL OR [StartDate] IS NOT NULL AND [EndDate] IS NOT NULL),
    CONSTRAINT [CK_LeaveApplication_Days] CHECK ([Days]>(0) OR [Days]=(0) AND [Status]='Draft' AND [StartDate] IS NULL),
    CONSTRAINT [CK_LeaveApplication_HalfDay] CHECK ([HalfDay]=(0) OR [StartDate] IS NOT NULL AND [StartDate]=[EndDate] AND [Days]=(0.5)),
    CONSTRAINT [CK_LeaveApplication_HalfDayPeriod] CHECK ([HalfDayPeriod] IS NULL OR [HalfDay]=(1) AND ([HalfDayPeriod]='Afternoon' OR [HalfDayPeriod]='Morning')),
    CONSTRAINT [CK_LeaveApplication_NotOwnApprover] CHECK ([ApproverEmployeeId]<>[EmployeeId]),
    CONSTRAINT [CK_LeaveApplication_RejectionReason] CHECK ([Status]<>'Rejected' OR len(ltrim([ApproverRemarks]))>(0)),
    CONSTRAINT [CK_LeaveApplication_Status] CHECK ([Status]='Cancelled' OR [Status]='Rejected' OR [Status]='Approved' OR [Status]='Submitted' OR [Status]='Draft'),
    CONSTRAINT [FK_LeaveApplication_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_LeaveApplication_Employee_ApproverEmployeeId] FOREIGN KEY ([ApproverEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_LeaveApplication_LeaveType] FOREIGN KEY ([LeaveTypeId]) REFERENCES [lve].[LeaveType] ([Id]),
    CONSTRAINT [UQ_LeaveApplication_ApplicationNo] UNIQUE NONCLUSTERED ([ApplicationNo] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[lve].[LeaveApplicationHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_LeaveApplication_ApproverEmployeeId]
    ON [lve].[LeaveApplication]([ApproverEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_LeaveApplication_EmployeeId_StartDate]
    ON [lve].[LeaveApplication]([EmployeeId] ASC, [StartDate] ASC)
    INCLUDE([EndDate], [LeaveTypeId], [Status], [Days], [HalfDay]);


GO
CREATE NONCLUSTERED INDEX [IX_LeaveApplication_LeaveTypeId]
    ON [lve].[LeaveApplication]([LeaveTypeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_LeaveApplication_Status_StartDate]
    ON [lve].[LeaveApplication]([Status] ASC, [StartDate] ASC)
    INCLUDE([EndDate], [EmployeeId], [LeaveTypeId], [HalfDay]);

