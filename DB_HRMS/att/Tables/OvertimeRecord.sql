CREATE TABLE [att].[OvertimeRecord] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       INT            NOT NULL,
    [Date]             DATE           NOT NULL,
    [StartTime]        TIME (0)       NOT NULL,
    [EndTime]          TIME (0)       NOT NULL,
    [Minutes]          SMALLINT       NOT NULL,
    [Reason]           NVARCHAR (120) NOT NULL,
    [Status]           VARCHAR (30)   CONSTRAINT [DF_OvertimeRecord_Status] DEFAULT ('Pending') NOT NULL,
    [RequestedOn]      DATE           NOT NULL,
    [DecidedByUserId]  INT            NULL,
    [DecidedByName]    NVARCHAR (130) NULL,
    [DecidedOn]        DATE           NULL,
    [Remarks]          NVARCHAR (250) NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_OvertimeRecord_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_OvertimeRecord_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_OvertimeRecord] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_OvertimeRecord_Decision] CHECK ([Status]='Pending' AND [DecidedOn] IS NULL AND [DecidedByName] IS NULL OR [Status]<>'Pending' AND [DecidedOn] IS NOT NULL AND [DecidedByName] IS NOT NULL),
    CONSTRAINT [CK_OvertimeRecord_Minutes] CHECK ([Minutes]=(datediff(minute,[StartTime],[EndTime])+(1440))%(1440) AND ([Minutes]>=(15) AND [Minutes]<=(720))),
    CONSTRAINT [CK_OvertimeRecord_Status] CHECK ([Status]='Rejected' OR [Status]='Approved' OR [Status]='Pending'),
    CONSTRAINT [FK_OvertimeRecord_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_OvertimeRecord_EmployeeId_Date] UNIQUE NONCLUSTERED ([EmployeeId] ASC, [Date] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_OvertimeRecord_Status_Date]
    ON [att].[OvertimeRecord]([Status] ASC, [Date] ASC)
    INCLUDE([EmployeeId], [Minutes]);

