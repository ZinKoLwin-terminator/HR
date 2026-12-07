CREATE TABLE [org].[Position] (
    [Id]                  INT            IDENTITY (1, 1) NOT NULL,
    [DepartmentId]        INT            NOT NULL,
    [SectionId]           INT            NULL,
    [JobGradeId]          INT            NOT NULL,
    [Code]                NVARCHAR (20)  NOT NULL,
    [Title]               NVARCHAR (100) NOT NULL,
    [Description]         NVARCHAR (300) NULL,
    [Headcount]           SMALLINT       NOT NULL,
    [ReportsToPositionId] INT            NULL,
    [Status]              VARCHAR (30)   CONSTRAINT [DF_Position_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]        DATETIME2 (3)  CONSTRAINT [DF_Position_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]     INT            NULL,
    [ModifiedAtUtc]       DATETIME2 (3)  CONSTRAINT [DF_Position_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]    INT            NULL,
    [RowVersion]          ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Position] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Position_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Position_Headcount] CHECK ([Headcount]>=(1)),
    CONSTRAINT [CK_Position_ReportsToNotSelf] CHECK ([ReportsToPositionId]<>[Id]),
    CONSTRAINT [CK_Position_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [FK_Position_Department] FOREIGN KEY ([DepartmentId]) REFERENCES [org].[Department] ([Id]),
    CONSTRAINT [FK_Position_JobGrade] FOREIGN KEY ([JobGradeId]) REFERENCES [org].[JobGrade] ([Id]),
    CONSTRAINT [FK_Position_Position_ReportsToPositionId] FOREIGN KEY ([ReportsToPositionId]) REFERENCES [org].[Position] ([Id]),
    CONSTRAINT [FK_Position_Section] FOREIGN KEY ([SectionId], [DepartmentId]) REFERENCES [org].[Section] ([Id], [DepartmentId]),
    CONSTRAINT [UQ_Position_Code] UNIQUE NONCLUSTERED ([Code] ASC),
    CONSTRAINT [UQ_Position_Id_DepartmentId] UNIQUE NONCLUSTERED ([Id] ASC, [DepartmentId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Position_JobGradeId]
    ON [org].[Position]([JobGradeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Position_SectionId_DepartmentId]
    ON [org].[Position]([SectionId] ASC, [DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Position_DepartmentId]
    ON [org].[Position]([DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Position_ReportsToPositionId]
    ON [org].[Position]([ReportsToPositionId] ASC);

