CREATE TABLE [att].[AttendanceAdjustment] (
    [Id]                INT            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]        INT            NOT NULL,
    [Date]              DATE           NOT NULL,
    [CurrentCheckIn]    TIME (0)       NULL,
    [CurrentCheckOut]   TIME (0)       NULL,
    [RequestedCheckIn]  TIME (0)       NULL,
    [RequestedCheckOut] TIME (0)       NULL,
    [RequestedStatus]   VARCHAR (30)   NULL,
    [Reason]            NVARCHAR (250) NOT NULL,
    [Status]            VARCHAR (30)   CONSTRAINT [DF_AttendanceAdjustment_Status] DEFAULT ('Pending') NOT NULL,
    [RequestedOn]       DATE           NOT NULL,
    [DecidedByUserId]   INT            NULL,
    [DecidedByName]     NVARCHAR (130) NULL,
    [DecidedOn]         DATE           NULL,
    [Remarks]           NVARCHAR (250) NULL,
    [CreatedAtUtc]      DATETIME2 (3)  CONSTRAINT [DF_AttendanceAdjustment_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT            NULL,
    [ModifiedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_AttendanceAdjustment_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT            NULL,
    [RowVersion]        ROWVERSION     NOT NULL,
    CONSTRAINT [PK_AttendanceAdjustment] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_AttendanceAdjustment_Decision] CHECK ([Status]='Pending' AND [DecidedOn] IS NULL AND [DecidedByName] IS NULL OR [Status]<>'Pending' AND [DecidedOn] IS NOT NULL AND [DecidedByName] IS NOT NULL),
    CONSTRAINT [CK_AttendanceAdjustment_RequestedStatus] CHECK ([RequestedStatus]='Weekend' OR [RequestedStatus]='Holiday' OR [RequestedStatus]='On Leave' OR [RequestedStatus]='Half Day' OR [RequestedStatus]='Late' OR [RequestedStatus]='Absent' OR [RequestedStatus]='Present'),
    CONSTRAINT [CK_AttendanceAdjustment_SomethingRequested] CHECK ([RequestedCheckIn] IS NOT NULL OR [RequestedCheckOut] IS NOT NULL OR [RequestedStatus] IS NOT NULL),
    CONSTRAINT [CK_AttendanceAdjustment_Status] CHECK ([Status]='Rejected' OR [Status]='Approved' OR [Status]='Pending'),
    CONSTRAINT [FK_AttendanceAdjustment_AttendanceRecord] FOREIGN KEY ([EmployeeId], [Date]) REFERENCES [att].[AttendanceRecord] ([EmployeeId], [Date])
);


GO
CREATE NONCLUSTERED INDEX [IX_AttendanceAdjustment_EmployeeId_Date]
    ON [att].[AttendanceAdjustment]([EmployeeId] ASC, [Date] ASC);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_AttendanceAdjustment_EmployeeId_Date_Pending]
    ON [att].[AttendanceAdjustment]([EmployeeId] ASC, [Date] ASC) WHERE ([Status]='Pending');


GO
CREATE NONCLUSTERED INDEX [IX_AttendanceAdjustment_Status]
    ON [att].[AttendanceAdjustment]([Status] ASC)
    INCLUDE([EmployeeId], [Date]);

