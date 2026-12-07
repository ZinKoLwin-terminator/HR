CREATE TABLE [grv].[ResolutionProposal] (
    [Id]                   INT             IDENTITY (1, 1) NOT NULL,
    [CaseId]               INT             NOT NULL,
    [Summary]              NVARCHAR (4000) NOT NULL,
    [ProposedByUserId]     INT             NOT NULL,
    [ProposedByEmployeeId] INT             NULL,
    [ProposedAtUtc]        DATETIME2 (3)   CONSTRAINT [DF_ResolutionProposal_ProposedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [Decision]             VARCHAR (20)    CONSTRAINT [DF_ResolutionProposal_Decision] DEFAULT ('Pending') NOT NULL,
    [DecidedByUserId]      INT             NULL,
    [DecidedAtUtc]         DATETIME2 (3)   NULL,
    [DecisionComment]      NVARCHAR (1000) NULL,
    CONSTRAINT [PK_ResolutionProposal] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_ResolutionProposal_Decided] CHECK ([Decision]='Pending' AND [DecidedByUserId] IS NULL AND [DecidedAtUtc] IS NULL OR [Decision]<>'Pending' AND [DecidedByUserId] IS NOT NULL AND [DecidedAtUtc] IS NOT NULL),
    CONSTRAINT [CK_ResolutionProposal_Decision] CHECK ([Decision]='Rejected' OR [Decision]='Approved' OR [Decision]='Pending'),
    CONSTRAINT [CK_ResolutionProposal_NotOwnDecision] CHECK ([DecidedByUserId]<>[ProposedByUserId]),
    CONSTRAINT [CK_ResolutionProposal_RejectionReason] CHECK ([Decision]<>'Rejected' OR [DecisionComment] IS NOT NULL AND len(ltrim([DecisionComment]))>(0)),
    CONSTRAINT [CK_ResolutionProposal_Summary] CHECK (len(ltrim([Summary]))>(0)),
    CONSTRAINT [FK_ResolutionProposal_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id]),
    CONSTRAINT [FK_ResolutionProposal_Employee_ProposedByEmployeeId] FOREIGN KEY ([ProposedByEmployeeId]) REFERENCES [hr].[Employee] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_ResolutionProposal_DecidedByUserId]
    ON [grv].[ResolutionProposal]([DecidedByUserId] ASC)
    INCLUDE([CaseId]);


GO
CREATE NONCLUSTERED INDEX [IX_ResolutionProposal_CaseId]
    ON [grv].[ResolutionProposal]([CaseId] ASC)
    INCLUDE([Decision], [DecidedByUserId]);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_ResolutionProposal_CaseId_Pending]
    ON [grv].[ResolutionProposal]([CaseId] ASC) WHERE ([Decision]='Pending');


GO
CREATE NONCLUSTERED INDEX [IX_ResolutionProposal_ProposedByEmployeeId]
    ON [grv].[ResolutionProposal]([ProposedByEmployeeId] ASC);

