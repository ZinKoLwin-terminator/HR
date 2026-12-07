CREATE TABLE [rec].[Application] (
    [Id]                        INT            IDENTITY (1, 1) NOT NULL,
    [JobOpeningId]              INT            NOT NULL,
    [CandidateId]               INT            NOT NULL,
    [Stage]                     VARCHAR (30)   CONSTRAINT [DF_Application_Stage] DEFAULT ('Applied') NOT NULL,
    [AppliedOn]                 DATE           NOT NULL,
    [RejectionReason]           NVARCHAR (200) NULL,
    [Notes]                     NVARCHAR (300) NULL,
    [BlacklistOverrideReason]   NVARCHAR (300) NULL,
    [BlacklistOverrideByUserId] INT            NULL,
    [CreatedAtUtc]              DATETIME2 (3)  CONSTRAINT [DF_Application_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]           INT            NULL,
    [ModifiedAtUtc]             DATETIME2 (3)  CONSTRAINT [DF_Application_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]          INT            NULL,
    [RowVersion]                ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Application] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Application_BlacklistOverride] CHECK ([BlacklistOverrideReason] IS NULL AND [BlacklistOverrideByUserId] IS NULL OR [BlacklistOverrideReason] IS NOT NULL AND [BlacklistOverrideByUserId] IS NOT NULL AND len(ltrim(rtrim([BlacklistOverrideReason])))>(0)),
    CONSTRAINT [CK_Application_RejectionReason] CHECK ([Stage]='Rejected' AND len(ltrim([RejectionReason]))>(0) OR [Stage]<>'Rejected' AND [RejectionReason] IS NULL),
    CONSTRAINT [CK_Application_Stage] CHECK ([Stage]='Rejected' OR [Stage]='Selected' OR [Stage]='Interview' OR [Stage]='Screening' OR [Stage]='Applied'),
    CONSTRAINT [FK_Application_Candidate] FOREIGN KEY ([CandidateId]) REFERENCES [rec].[Candidate] ([Id]),
    CONSTRAINT [FK_Application_JobOpening] FOREIGN KEY ([JobOpeningId]) REFERENCES [rec].[JobOpening] ([Id]),
    CONSTRAINT [UQ_Application_JobOpeningId_CandidateId] UNIQUE NONCLUSTERED ([JobOpeningId] ASC, [CandidateId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Application_JobOpeningId_Stage]
    ON [rec].[Application]([JobOpeningId] ASC, [Stage] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Application_CandidateId]
    ON [rec].[Application]([CandidateId] ASC);

