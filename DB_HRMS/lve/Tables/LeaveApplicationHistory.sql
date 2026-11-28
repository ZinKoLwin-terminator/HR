CREATE TABLE [lve].[LeaveApplicationHistory] (
    [Id]                 INT            NOT NULL,
    [ApplicationNo]      NVARCHAR (20)  NOT NULL,
    [EmployeeId]         INT            NOT NULL,
    [LeaveTypeId]        INT            NOT NULL,
    [StartDate]          DATE           NULL,
    [EndDate]            DATE           NULL,
    [Days]               DECIMAL (4, 1) NOT NULL,
    [HalfDay]            BIT            NOT NULL,
    [HalfDayPeriod]      VARCHAR (10)   NULL,
    [Reason]             NVARCHAR (500) NULL,
    [DocumentName]       NVARCHAR (260) NULL,
    [Status]             VARCHAR (30)   NOT NULL,
    [AppliedOn]          DATE           NOT NULL,
    [ApproverEmployeeId] INT            NULL,
    [ActionedByUserId]   INT            NULL,
    [ActionedByName]     NVARCHAR (130) NULL,
    [ActionedOn]         DATE           NULL,
    [ApproverRemarks]    NVARCHAR (250) NULL,
    [CreatedAtUtc]       DATETIME2 (3)  NOT NULL,
    [CreatedByUserId]    INT            NULL,
    [ModifiedAtUtc]      DATETIME2 (3)  NOT NULL,
    [ModifiedByUserId]   INT            NULL,
    [RowVersion]         ROWVERSION     NOT NULL,
    [ValidFromUtc]       DATETIME2 (7)  NOT NULL,
    [ValidToUtc]         DATETIME2 (7)  NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_LeaveApplicationHistory]
    ON [lve].[LeaveApplicationHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

