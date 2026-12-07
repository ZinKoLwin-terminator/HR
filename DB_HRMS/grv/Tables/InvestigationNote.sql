CREATE TABLE [grv].[InvestigationNote] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [CaseId]           INT             NOT NULL,
    [Kind]             VARCHAR (20)    NOT NULL,
    [Body]             NVARCHAR (4000) NOT NULL,
    [InterviewDate]    DATE            NULL,
    [IntervieweeText]  NVARCHAR (200)  NULL,
    [AuthorUserId]     INT             NOT NULL,
    [AuthorEmployeeId] INT             NULL,
    [AuthorName]       NVARCHAR (130)  NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_InvestigationNote_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    CONSTRAINT [PK_InvestigationNote] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_InvestigationNote_Body] CHECK (len(ltrim([Body]))>(0)),
    CONSTRAINT [CK_InvestigationNote_Interview] CHECK ([Kind]='Interview' AND [InterviewDate] IS NOT NULL OR [Kind]<>'Interview' AND [InterviewDate] IS NULL AND [IntervieweeText] IS NULL),
    CONSTRAINT [CK_InvestigationNote_Kind] CHECK ([Kind]='Recommendation' OR [Kind]='Finding' OR [Kind]='FollowUp' OR [Kind]='Interview' OR [Kind]='Note'),
    CONSTRAINT [FK_InvestigationNote_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id]),
    CONSTRAINT [FK_InvestigationNote_Employee_AuthorEmployeeId] FOREIGN KEY ([AuthorEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_InvestigationNote_Id_CaseId] UNIQUE NONCLUSTERED ([Id] ASC, [CaseId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_InvestigationNote_CaseId_CreatedAtUtc]
    ON [grv].[InvestigationNote]([CaseId] ASC, [CreatedAtUtc] ASC)
    INCLUDE([Kind]);


GO
CREATE NONCLUSTERED INDEX [IX_InvestigationNote_AuthorEmployeeId]
    ON [grv].[InvestigationNote]([AuthorEmployeeId] ASC);

