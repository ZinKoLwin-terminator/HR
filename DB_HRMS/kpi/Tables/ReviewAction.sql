CREATE TABLE [kpi].[ReviewAction] (
    [Id]              INT             IDENTITY (1, 1) NOT NULL,
    [ScorecardId]     INT             NOT NULL,
    [Step]            VARCHAR (30)    NOT NULL,
    [Action]          VARCHAR (30)    NOT NULL,
    [FromStatus]      VARCHAR (30)    NOT NULL,
    [ToStatus]        VARCHAR (30)    NOT NULL,
    [ActorUserId]     INT             NULL,
    [ActorEmployeeId] INT             NULL,
    [ActorName]       NVARCHAR (130)  NOT NULL,
    [Comment]         NVARCHAR (1000) NULL,
    [OverallScore]    DECIMAL (8, 2)  NULL,
    [OccurredAtUtc]   DATETIME2 (3)   CONSTRAINT [DF_ReviewAction_OccurredAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    CONSTRAINT [PK_ReviewAction] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_ReviewAction_Action] CHECK ([Action]='Finalize' OR [Action]='Return' OR [Action]='Reject' OR [Action]='Approve' OR [Action]='Start Review' OR [Action]='Resubmit' OR [Action]='Submit' OR [Action]='Finalize Plan'),
    CONSTRAINT [CK_ReviewAction_FromStatus] CHECK ([FromStatus]='Finalized' OR [FromStatus]='Rejected' OR [FromStatus]='Approved' OR [FromStatus]='Resubmitted' OR [FromStatus]='Returned' OR [FromStatus]='Under Review' OR [FromStatus]='Submitted' OR [FromStatus]='Draft' OR [FromStatus]='Planning'),
    CONSTRAINT [CK_ReviewAction_Reason] CHECK (NOT ([Action]='Return' OR [Action]='Reject') OR [Comment] IS NOT NULL AND len(ltrim([Comment]))>(0)),
    CONSTRAINT [CK_ReviewAction_Step] CHECK ([Step]='HR' OR [Step]='Manager' OR [Step]='Employee'),
    CONSTRAINT [CK_ReviewAction_ToStatus] CHECK ([ToStatus]='Finalized' OR [ToStatus]='Rejected' OR [ToStatus]='Approved' OR [ToStatus]='Resubmitted' OR [ToStatus]='Returned' OR [ToStatus]='Under Review' OR [ToStatus]='Submitted' OR [ToStatus]='Draft' OR [ToStatus]='Planning'),
    CONSTRAINT [FK_ReviewAction_Employee_ActorEmployeeId] FOREIGN KEY ([ActorEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_ReviewAction_Scorecard] FOREIGN KEY ([ScorecardId]) REFERENCES [kpi].[Scorecard] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_ReviewAction_ActorEmployeeId]
    ON [kpi].[ReviewAction]([ActorEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_ReviewAction_ScorecardId_OccurredAtUtc]
    ON [kpi].[ReviewAction]([ScorecardId] ASC, [OccurredAtUtc] ASC);

