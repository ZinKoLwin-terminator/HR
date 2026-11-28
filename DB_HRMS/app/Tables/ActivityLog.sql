CREATE TABLE [app].[ActivityLog] (
    [Id]            BIGINT         IDENTITY (1, 1) NOT NULL,
    [Category]      VARCHAR (30)   NOT NULL,
    [Message]       NVARCHAR (500) NOT NULL,
    [ActorUserId]   INT            NULL,
    [ActorName]     NVARCHAR (130) NOT NULL,
    [OccurredAtUtc] DATETIME2 (3)  CONSTRAINT [DF_ActivityLog_OccurredAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    CONSTRAINT [PK_ActivityLog] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_ActivityLog_Category] CHECK ([Category]='system' OR [Category]='performance' OR [Category]='recruitment' OR [Category]='payroll' OR [Category]='leave' OR [Category]='attendance' OR [Category]='organization' OR [Category]='employee')
);


GO
CREATE NONCLUSTERED INDEX [IX_ActivityLog_OccurredAtUtc]
    ON [app].[ActivityLog]([OccurredAtUtc] DESC);

