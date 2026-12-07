CREATE TABLE [grv].[Case] (
    [Id]                           INT             IDENTITY (1, 1) NOT NULL,
    [CaseNo]                       VARCHAR (20)    NULL,
    [CategoryId]                   INT             NOT NULL,
    [Subject]                      NVARCHAR (200)  NOT NULL,
    [Description]                  NVARCHAR (4000) NOT NULL,
    [IncidentDate]                 DATE            NULL,
    [Location]                     NVARCHAR (200)  NULL,
    [InvolvedPersonText]           NVARCHAR (200)  NULL,
    [InvolvedDepartmentId]         INT             NULL,
    [SubjectEmployeeId]            INT             NULL,
    [IsAnonymous]                  BIT             CONSTRAINT [DF_Case_IsAnonymous] DEFAULT ((0)) NOT NULL,
    [Status]                       VARCHAR (30)    CONSTRAINT [DF_Case_Status] DEFAULT ('Draft') NOT NULL,
    [Priority]                     VARCHAR (10)    NULL,
    [TargetResolutionDate]         DATE            NULL,
    [ReturnStatus]                 VARCHAR (30)    NULL,
    [IsEscalated]                  BIT             CONSTRAINT [DF_Case_IsEscalated] DEFAULT ((0)) NOT NULL,
    [CompanyId]                    INT             NULL,
    [BranchId]                     INT             NULL,
    [DepartmentId]                 INT             NULL,
    [PositionId]                   INT             NULL,
    [DeclarationAcceptedAtUtc]     DATETIME2 (3)   NULL,
    [SubmittedAtUtc]               DATETIME2 (3)   NULL,
    [AcknowledgedAtUtc]            DATETIME2 (3)   NULL,
    [ResolvedAtUtc]                DATETIME2 (3)   NULL,
    [ClosedAtUtc]                  DATETIME2 (3)   NULL,
    [ResolutionSummary]            NVARCHAR (4000) NULL,
    [ResolutionVisibleToSubmitter] BIT             CONSTRAINT [DF_Case_ResolutionVisibleToSubmitter] DEFAULT ((0)) NOT NULL,
    [RejectionReason]              NVARCHAR (1000) NULL,
    [ArchivedAtUtc]                DATETIME2 (3)   NULL,
    [RetentionUntil]               DATE            NULL,
    [LegalHold]                    BIT             CONSTRAINT [DF_Case_LegalHold] DEFAULT ((0)) NOT NULL,
    [LastSubmitterUpdateAtUtc]     DATETIME2 (3)   NULL,
    [CreatedAtUtc]                 DATETIME2 (3)   CONSTRAINT [DF_Case_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedAtUtc]                DATETIME2 (3)   CONSTRAINT [DF_Case_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [RowVersion]                   ROWVERSION      NOT NULL,
    CONSTRAINT [PK_Case] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Case_Acknowledged] CHECK ([Status]<>'Acknowledged' OR [AcknowledgedAtUtc] IS NOT NULL),
    CONSTRAINT [CK_Case_AcknowledgedTriage] CHECK ([AcknowledgedAtUtc] IS NULL OR [Priority] IS NOT NULL AND [TargetResolutionDate] IS NOT NULL),
    CONSTRAINT [CK_Case_AnonymousPlacement] CHECK ([IsAnonymous]=(0) OR [CompanyId] IS NULL),
    CONSTRAINT [CK_Case_Archived] CHECK ([ArchivedAtUtc] IS NULL OR ([Status]='Rejected' OR [Status]='Closed')),
    CONSTRAINT [CK_Case_CaseNo] CHECK ([CaseNo] like ('GRV-[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9]%') collate Latin1_General_BIN2 AND NOT [CaseNo] like ('GRV-____-%[^0-9]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Case_Closed] CHECK ([Status]<>'Closed' OR [ClosedAtUtc] IS NOT NULL),
    CONSTRAINT [CK_Case_Description] CHECK ([Status]='Draft' OR len(ltrim([Description]))>=(20)),
    CONSTRAINT [CK_Case_DraftPlacement] CHECK ([Status]<>'Draft' OR [CompanyId] IS NULL),
    CONSTRAINT [CK_Case_DraftUntriaged] CHECK ([Status]<>'Draft' OR [Priority] IS NULL AND [IsEscalated]=(0)),
    CONSTRAINT [CK_Case_Placement] CHECK ([CompanyId] IS NULL AND [BranchId] IS NULL AND [DepartmentId] IS NULL AND [PositionId] IS NULL OR [CompanyId] IS NOT NULL AND [BranchId] IS NOT NULL AND [DepartmentId] IS NOT NULL AND [PositionId] IS NOT NULL),
    CONSTRAINT [CK_Case_Priority] CHECK ([Priority] IS NULL OR ([Priority]='Critical' OR [Priority]='High' OR [Priority]='Medium' OR [Priority]='Low')),
    CONSTRAINT [CK_Case_RejectionReason] CHECK ([Status]<>'Rejected' OR [RejectionReason] IS NOT NULL AND len(ltrim([RejectionReason]))>(0)),
    CONSTRAINT [CK_Case_ResolutionSummary] CHECK (NOT ([Status]='Closed' OR [Status]='Resolved') OR [ResolutionSummary] IS NOT NULL AND len(ltrim([ResolutionSummary]))>(0)),
    CONSTRAINT [CK_Case_Resolved] CHECK (NOT ([Status]='Closed' OR [Status]='Resolved') OR [ResolvedAtUtc] IS NOT NULL),
    CONSTRAINT [CK_Case_ReturnStatus] CHECK ([Status]='AwaitingEmployeeResponse' AND ([ReturnStatus]='UnderInvestigation' OR [ReturnStatus]='Assigned' OR [ReturnStatus]='UnderReview') OR [Status]<>'AwaitingEmployeeResponse' AND [ReturnStatus] IS NULL),
    CONSTRAINT [CK_Case_Status] CHECK ([Status]='Reopened' OR [Status]='Rejected' OR [Status]='Closed' OR [Status]='Resolved' OR [Status]='ResolutionProposed' OR [Status]='AwaitingEmployeeResponse' OR [Status]='UnderInvestigation' OR [Status]='Assigned' OR [Status]='UnderReview' OR [Status]='Acknowledged' OR [Status]='Submitted' OR [Status]='Draft'),
    CONSTRAINT [CK_Case_Subject] CHECK (len(ltrim([Subject]))>(0) AND ([Status]='Draft' OR len(ltrim([Subject]))>=(5))),
    CONSTRAINT [CK_Case_Submitted] CHECK ([Status]='Draft' AND [CaseNo] IS NULL AND [SubmittedAtUtc] IS NULL OR [Status]<>'Draft' AND [CaseNo] IS NOT NULL AND [SubmittedAtUtc] IS NOT NULL AND [DeclarationAcceptedAtUtc] IS NOT NULL),
    CONSTRAINT [FK_Case_Branch] FOREIGN KEY ([BranchId], [CompanyId]) REFERENCES [org].[Branch] ([Id], [CompanyId]),
    CONSTRAINT [FK_Case_Category] FOREIGN KEY ([CategoryId]) REFERENCES [grv].[Category] ([Id]),
    CONSTRAINT [FK_Case_Department] FOREIGN KEY ([DepartmentId], [BranchId]) REFERENCES [org].[Department] ([Id], [BranchId]),
    CONSTRAINT [FK_Case_Department_InvolvedDepartmentId] FOREIGN KEY ([InvolvedDepartmentId]) REFERENCES [org].[Department] ([Id]),
    CONSTRAINT [FK_Case_Employee_SubjectEmployeeId] FOREIGN KEY ([SubjectEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_Case_Position] FOREIGN KEY ([PositionId], [DepartmentId]) REFERENCES [org].[Position] ([Id], [DepartmentId])
);


GO
CREATE NONCLUSTERED INDEX [IX_Case_BranchId_CompanyId]
    ON [grv].[Case]([BranchId] ASC, [CompanyId] ASC);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_Case_CaseNo]
    ON [grv].[Case]([CaseNo] ASC) WHERE ([CaseNo] IS NOT NULL);


GO
CREATE NONCLUSTERED INDEX [IX_Case_PositionId_DepartmentId]
    ON [grv].[Case]([PositionId] ASC, [DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Case_Status_Priority]
    ON [grv].[Case]([Status] ASC, [Priority] ASC)
    INCLUDE([CategoryId], [DepartmentId], [SubmittedAtUtc], [TargetResolutionDate]);


GO
CREATE NONCLUSTERED INDEX [IX_Case_InvolvedDepartmentId]
    ON [grv].[Case]([InvolvedDepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Case_SubjectEmployeeId]
    ON [grv].[Case]([SubjectEmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Case_DepartmentId_SubmittedAtUtc]
    ON [grv].[Case]([DepartmentId] ASC, [SubmittedAtUtc] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Case_CategoryId_SubmittedAtUtc]
    ON [grv].[Case]([CategoryId] ASC, [SubmittedAtUtc] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Case_TargetResolutionDate_Open]
    ON [grv].[Case]([TargetResolutionDate] ASC)
    INCLUDE([Status], [Priority]) WHERE ([Status] IN ('Submitted', 'Acknowledged', 'UnderReview', 'Assigned', 'UnderInvestigation', 'AwaitingEmployeeResponse', 'ResolutionProposed', 'Reopened'));


GO
-- What submission fixes, and what archiving freezes (TR_Case_ClosedIsFinal guards the Closed status itself).
--  * Only a draft is ever deleted (the API removes a submitter's draft); a submitted case is archived instead.
--  * Once submitted, a case keeps its number, its submission and declaration times, whether it is anonymous and the
--    named submitter's placement copied at submission.
--  * A case on legal hold is not archived; an archived case is never un-archived and, apart from its legal hold and
--    retention date (and the modification stamp), never changes.
-- The comparisons use INTERSECT so that NULLs compare as equal.
CREATE TRIGGER [grv].[TR_Case_SubmittedIsFixed]
ON [grv].[Case]
AFTER UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM deleted AS d
        LEFT JOIN inserted AS i ON i.[Id] = d.[Id]
        WHERE d.[Status] <> 'Draft' AND i.[Id] IS NULL)
        THROW 51101, N'Only a draft grievance can be deleted. Archive a closed or rejected case instead.', 1;

    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE d.[Status] <> 'Draft'
          AND NOT EXISTS (
              SELECT i.[CaseNo], i.[SubmittedAtUtc], i.[DeclarationAcceptedAtUtc], i.[IsAnonymous],
                     i.[CompanyId], i.[BranchId], i.[DepartmentId], i.[PositionId]
              INTERSECT
              SELECT d.[CaseNo], d.[SubmittedAtUtc], d.[DeclarationAcceptedAtUtc], d.[IsAnonymous],
                     d.[CompanyId], d.[BranchId], d.[DepartmentId], d.[PositionId]))
        THROW 51101, N'A submitted grievance keeps its number, submission, anonymity and placement.', 1;

    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE d.[ArchivedAtUtc] IS NULL AND i.[ArchivedAtUtc] IS NOT NULL AND i.[LegalHold] = 1)
        THROW 51101, N'A grievance case on legal hold cannot be archived.', 1;

    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE d.[ArchivedAtUtc] IS NOT NULL
          AND NOT EXISTS (
              SELECT i.[CaseNo], i.[CategoryId], i.[Subject], i.[Description], i.[IncidentDate], i.[Location],
                     i.[InvolvedPersonText], i.[InvolvedDepartmentId], i.[SubjectEmployeeId], i.[IsAnonymous],
                     i.[Status], i.[Priority], i.[TargetResolutionDate], i.[ReturnStatus], i.[IsEscalated],
                     i.[CompanyId], i.[BranchId], i.[DepartmentId], i.[PositionId],
                     i.[DeclarationAcceptedAtUtc], i.[SubmittedAtUtc], i.[AcknowledgedAtUtc], i.[ResolvedAtUtc], i.[ClosedAtUtc],
                     i.[ResolutionSummary], i.[ResolutionVisibleToSubmitter], i.[RejectionReason], i.[ArchivedAtUtc],
                     i.[LastSubmitterUpdateAtUtc], i.[CreatedAtUtc]
              INTERSECT
              SELECT d.[CaseNo], d.[CategoryId], d.[Subject], d.[Description], d.[IncidentDate], d.[Location],
                     d.[InvolvedPersonText], d.[InvolvedDepartmentId], d.[SubjectEmployeeId], d.[IsAnonymous],
                     d.[Status], d.[Priority], d.[TargetResolutionDate], d.[ReturnStatus], d.[IsEscalated],
                     d.[CompanyId], d.[BranchId], d.[DepartmentId], d.[PositionId],
                     d.[DeclarationAcceptedAtUtc], d.[SubmittedAtUtc], d.[AcknowledgedAtUtc], d.[ResolvedAtUtc], d.[ClosedAtUtc],
                     d.[ResolutionSummary], d.[ResolutionVisibleToSubmitter], d.[RejectionReason], d.[ArchivedAtUtc],
                     d.[LastSubmitterUpdateAtUtc], d.[CreatedAtUtc]))
        THROW 51101, N'An archived grievance case cannot be changed; only its legal hold and retention date can.', 1;
END;
GO
-- A Closed grievance case is final. Allowed: reopening it (Closed -> Reopened; the case content stays as it was),
-- and, while it stays Closed, only the archive and retention columns (ArchivedAtUtc, RetentionUntil, LegalHold) and
-- the modification stamp. (The submitter's read receipt lives in grv.CaseSubmitter.) A Closed case is never deleted
-- (archive it instead), never inserted directly, and is reached only from Resolved.
CREATE TRIGGER [grv].[TR_Case_ClosedIsFinal]
ON [grv].[Case]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    -- No delete of a Closed case.
    IF EXISTS (
        SELECT 1
        FROM deleted AS d
        LEFT JOIN inserted AS i ON i.[Id] = d.[Id]
        WHERE d.[Status] = 'Closed' AND i.[Id] IS NULL)
        THROW 51101, N'A closed grievance case is final and cannot be deleted. Archive it instead.', 1;

    -- Closed is reached only from Resolved (never inserted directly).
    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        LEFT JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE i.[Status] = 'Closed'
          AND (d.[Id] IS NULL OR d.[Status] NOT IN ('Resolved', 'Closed')))
        THROW 51101, N'A grievance case is closed only from Resolved.', 1;

    -- A Closed case only leaves Closed by being reopened.
    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE d.[Status] = 'Closed'
          AND i.[Status] NOT IN ('Closed', 'Reopened'))
        THROW 51101, N'A closed grievance case is final. It can only be reopened.', 1;

    -- Reopening or archiving never changes what the case says or how it was handled.
    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE d.[Status] = 'Closed'
          AND NOT EXISTS (
              SELECT i.[CaseNo], i.[CategoryId], i.[Subject], i.[Description], i.[IncidentDate], i.[Location],
                     i.[InvolvedPersonText], i.[InvolvedDepartmentId], i.[SubjectEmployeeId], i.[IsAnonymous],
                     i.[Priority], i.[TargetResolutionDate], i.[ReturnStatus], i.[IsEscalated],
                     i.[CompanyId], i.[BranchId], i.[DepartmentId], i.[PositionId],
                     i.[DeclarationAcceptedAtUtc], i.[SubmittedAtUtc], i.[AcknowledgedAtUtc],
                     i.[ResolutionSummary], i.[ResolutionVisibleToSubmitter], i.[RejectionReason], i.[CreatedAtUtc]
              INTERSECT
              SELECT d.[CaseNo], d.[CategoryId], d.[Subject], d.[Description], d.[IncidentDate], d.[Location],
                     d.[InvolvedPersonText], d.[InvolvedDepartmentId], d.[SubjectEmployeeId], d.[IsAnonymous],
                     d.[Priority], d.[TargetResolutionDate], d.[ReturnStatus], d.[IsEscalated],
                     d.[CompanyId], d.[BranchId], d.[DepartmentId], d.[PositionId],
                     d.[DeclarationAcceptedAtUtc], d.[SubmittedAtUtc], d.[AcknowledgedAtUtc],
                     d.[ResolutionSummary], d.[ResolutionVisibleToSubmitter], d.[RejectionReason], d.[CreatedAtUtc]))
        THROW 51101, N'A closed grievance case is final. Reopen it to change it.', 1;

    -- While it stays Closed, its resolution and closing times and the submitter update stamp stay too.
    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        JOIN deleted AS d ON d.[Id] = i.[Id]
        WHERE d.[Status] = 'Closed'
          AND i.[Status] = 'Closed'
          AND NOT EXISTS (
              SELECT i.[ResolvedAtUtc], i.[ClosedAtUtc], i.[LastSubmitterUpdateAtUtc]
              INTERSECT
              SELECT d.[ResolvedAtUtc], d.[ClosedAtUtc], d.[LastSubmitterUpdateAtUtc]))
        THROW 51101, N'A closed grievance case is final. Reopen it to change it.', 1;
END;