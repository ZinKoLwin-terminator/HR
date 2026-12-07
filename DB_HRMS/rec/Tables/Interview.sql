CREATE TABLE [rec].[Interview] (
    [Id]                    INT            IDENTITY (1, 1) NOT NULL,
    [ApplicationId]         INT            NOT NULL,
    [Round]                 VARCHAR (30)   NOT NULL,
    [Date]                  DATE           NOT NULL,
    [StartTime]             TIME (0)       NOT NULL,
    [DurationMinutes]       SMALLINT       NOT NULL,
    [Mode]                  VARCHAR (30)   NOT NULL,
    [InterviewerEmployeeId] INT            NOT NULL,
    [Location]              NVARCHAR (120) NULL,
    [Status]                VARCHAR (30)   CONSTRAINT [DF_Interview_Status] DEFAULT ('Scheduled') NOT NULL,
    [Score]                 TINYINT        NULL,
    [Recommendation]        VARCHAR (30)   NULL,
    [Feedback]              NVARCHAR (500) NULL,
    [CreatedAtUtc]          DATETIME2 (3)  CONSTRAINT [DF_Interview_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]       INT            NULL,
    [ModifiedAtUtc]         DATETIME2 (3)  CONSTRAINT [DF_Interview_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]      INT            NULL,
    [RowVersion]            ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Interview] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Interview_CompletedOutcome] CHECK ([Status]='Completed' AND [Score] IS NOT NULL AND [Recommendation] IS NOT NULL OR [Status]<>'Completed' AND [Score] IS NULL AND [Recommendation] IS NULL),
    CONSTRAINT [CK_Interview_DurationMinutes] CHECK ([DurationMinutes]>=(15) AND [DurationMinutes]<=(240)),
    CONSTRAINT [CK_Interview_Mode] CHECK ([Mode]='Phone' OR [Mode]='Video' OR [Mode]='Onsite'),
    CONSTRAINT [CK_Interview_Recommendation] CHECK ([Recommendation]='No hire' OR [Recommendation]='Hire' OR [Recommendation]='Strong hire'),
    CONSTRAINT [CK_Interview_Round] CHECK ([Round]='Final' OR [Round]='HR' OR [Round]='Technical' OR [Round]='Phone screen'),
    CONSTRAINT [CK_Interview_Score] CHECK ([Score]>=(1) AND [Score]<=(5)),
    CONSTRAINT [CK_Interview_Status] CHECK ([Status]='Cancelled' OR [Status]='Completed' OR [Status]='Scheduled'),
    CONSTRAINT [FK_Interview_Application] FOREIGN KEY ([ApplicationId]) REFERENCES [rec].[Application] ([Id]),
    CONSTRAINT [FK_Interview_Employee_InterviewerEmployeeId] FOREIGN KEY ([InterviewerEmployeeId]) REFERENCES [hr].[Employee] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_Interview_InterviewerEmployeeId_Date]
    ON [rec].[Interview]([InterviewerEmployeeId] ASC, [Date] ASC)
    INCLUDE([StartTime], [DurationMinutes], [Status]);


GO
CREATE NONCLUSTERED INDEX [IX_Interview_ApplicationId]
    ON [rec].[Interview]([ApplicationId] ASC)
    INCLUDE([Status], [Recommendation]);

