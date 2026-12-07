CREATE TABLE [grv].[StatusHistory] (
    [Id]                 INT             IDENTITY (1, 1) NOT NULL,
    [CaseId]             INT             NOT NULL,
    [FromStatus]         VARCHAR (30)    NOT NULL,
    [ToStatus]           VARCHAR (30)    NOT NULL,
    [Action]             VARCHAR (30)    NOT NULL,
    [ActorUserId]        INT             NULL,
    [ActorEmployeeId]    INT             NULL,
    [ActorName]          NVARCHAR (130)  NOT NULL,
    [ActorRole]          VARCHAR (20)    NOT NULL,
    [Reason]             NVARCHAR (1000) NULL,
    [VisibleToSubmitter] BIT             CONSTRAINT [DF_StatusHistory_VisibleToSubmitter] DEFAULT ((0)) NOT NULL,
    [OccurredAtUtc]      DATETIME2 (3)   CONSTRAINT [DF_StatusHistory_OccurredAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    CONSTRAINT [PK_StatusHistory] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_StatusHistory_Action] CHECK ([Action]='Archive' OR [Action]='Escalate' OR [Action]='Reopen' OR [Action]='Close' OR [Action]='RejectResolution' OR [Action]='ApproveResolution' OR [Action]='ProposeResolution' OR [Action]='Respond' OR [Action]='RequestInfo' OR [Action]='StartInvestigation' OR [Action]='Unassign' OR [Action]='Assign' OR [Action]='StartReview' OR [Action]='Reject' OR [Action]='Acknowledge' OR [Action]='Submit'),
    CONSTRAINT [CK_StatusHistory_ActorRole] CHECK ([ActorRole]='System' OR [ActorRole]='Reviewer' OR [ActorRole]='Investigator' OR [ActorRole]='Management' OR [ActorRole]='Submitter'),
    CONSTRAINT [CK_StatusHistory_FromStatus] CHECK ([FromStatus]='Reopened' OR [FromStatus]='Rejected' OR [FromStatus]='Closed' OR [FromStatus]='Resolved' OR [FromStatus]='ResolutionProposed' OR [FromStatus]='AwaitingEmployeeResponse' OR [FromStatus]='UnderInvestigation' OR [FromStatus]='Assigned' OR [FromStatus]='UnderReview' OR [FromStatus]='Acknowledged' OR [FromStatus]='Submitted' OR [FromStatus]='Draft'),
    CONSTRAINT [CK_StatusHistory_Reason] CHECK (NOT ([Action]='RequestInfo' OR [Action]='RejectResolution' OR [Action]='Escalate' OR [Action]='Reopen' OR [Action]='Reject') OR [Reason] IS NOT NULL AND len(ltrim([Reason]))>(0)),
    CONSTRAINT [CK_StatusHistory_StatusKept] CHECK (NOT ([Action]='Archive' OR [Action]='Unassign' OR [Action]='Escalate') OR [FromStatus]=[ToStatus]),
    CONSTRAINT [CK_StatusHistory_Submit] CHECK ([Action]<>'Submit' OR [FromStatus]='Draft' AND [ToStatus]='Submitted'),
    CONSTRAINT [CK_StatusHistory_SubmitterActor] CHECK ([ActorRole]='Submitter' AND [ActorUserId] IS NULL AND [ActorEmployeeId] IS NULL AND ([ActorName]=N'Anonymous submitter' OR [ActorName]=N'Submitter') OR [ActorRole]<>'Submitter' AND NOT ([ActorName]=N'Anonymous submitter' OR [ActorName]=N'Submitter')),
    CONSTRAINT [CK_StatusHistory_ToStatus] CHECK ([ToStatus]='Reopened' OR [ToStatus]='Rejected' OR [ToStatus]='Closed' OR [ToStatus]='Resolved' OR [ToStatus]='ResolutionProposed' OR [ToStatus]='AwaitingEmployeeResponse' OR [ToStatus]='UnderInvestigation' OR [ToStatus]='Assigned' OR [ToStatus]='UnderReview' OR [ToStatus]='Acknowledged' OR [ToStatus]='Submitted'),
    CONSTRAINT [FK_StatusHistory_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id]),
    CONSTRAINT [FK_StatusHistory_Employee_ActorEmployeeId] FOREIGN KEY ([ActorEmployeeId]) REFERENCES [hr].[Employee] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_StatusHistory_ActorEmployeeId]
    ON [grv].[StatusHistory]([ActorEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_StatusHistory_CaseId_OccurredAtUtc]
    ON [grv].[StatusHistory]([CaseId] ASC, [OccurredAtUtc] ASC);

