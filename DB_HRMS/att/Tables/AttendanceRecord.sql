CREATE TABLE [att].[AttendanceRecord] (
    [Id]                BIGINT         IDENTITY (1, 1) NOT NULL,
    [EmployeeId]        INT            NOT NULL,
    [Date]              DATE           NOT NULL,
    [ShiftId]           INT            NULL,
    [CheckIn]           TIME (0)       NULL,
    [CheckOut]          TIME (0)       NULL,
    [WorkedMinutes]     SMALLINT       CONSTRAINT [DF_AttendanceRecord_WorkedMinutes] DEFAULT ((0)) NOT NULL,
    [LateMinutes]       SMALLINT       CONSTRAINT [DF_AttendanceRecord_LateMinutes] DEFAULT ((0)) NOT NULL,
    [EarlyLeaveMinutes] SMALLINT       CONSTRAINT [DF_AttendanceRecord_EarlyLeaveMinutes] DEFAULT ((0)) NOT NULL,
    [OvertimeMinutes]   SMALLINT       CONSTRAINT [DF_AttendanceRecord_OvertimeMinutes] DEFAULT ((0)) NOT NULL,
    [Status]            VARCHAR (30)   NOT NULL,
    [Source]            VARCHAR (30)   NOT NULL,
    [Remarks]           NVARCHAR (250) NULL,
    [CreatedAtUtc]      DATETIME2 (3)  CONSTRAINT [DF_AttendanceRecord_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT            NULL,
    [ModifiedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_AttendanceRecord_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT            NULL,
    [RowVersion]        ROWVERSION     NOT NULL,
    CONSTRAINT [PK_AttendanceRecord] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_AttendanceRecord_Minutes] CHECK ([WorkedMinutes]>=(0) AND [LateMinutes]>=(0) AND [EarlyLeaveMinutes]>=(0) AND [OvertimeMinutes]>=(0)),
    CONSTRAINT [CK_AttendanceRecord_Source] CHECK ([Source]='Manual' OR [Source]='Mobile' OR [Source]='Web' OR [Source]='Biometric'),
    CONSTRAINT [CK_AttendanceRecord_Status] CHECK ([Status]='Weekend' OR [Status]='Holiday' OR [Status]='On Leave' OR [Status]='Half Day' OR [Status]='Late' OR [Status]='Absent' OR [Status]='Present'),
    CONSTRAINT [FK_AttendanceRecord_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_AttendanceRecord_Shift] FOREIGN KEY ([ShiftId]) REFERENCES [att].[Shift] ([Id]),
    CONSTRAINT [UQ_AttendanceRecord_EmployeeId_Date] UNIQUE NONCLUSTERED ([EmployeeId] ASC, [Date] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_AttendanceRecord_Date]
    ON [att].[AttendanceRecord]([Date] ASC)
    INCLUDE([EmployeeId], [Status]);


GO
CREATE NONCLUSTERED INDEX [IX_AttendanceRecord_ShiftId]
    ON [att].[AttendanceRecord]([ShiftId] ASC);

