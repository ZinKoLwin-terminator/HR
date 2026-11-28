CREATE TABLE [hr].[EmploymentHistory] (
    [Id]               INT             IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       INT             NOT NULL,
    [Date]             DATE            NOT NULL,
    [Type]             VARCHAR (30)    NOT NULL,
    [Title]            NVARCHAR (200)  NOT NULL,
    [Details]          NVARCHAR (1000) NOT NULL,
    [RecordedBy]       NVARCHAR (130)  NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_EmploymentHistory_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT             NULL,
    [ModifiedAtUtc]    DATETIME2 (3)   CONSTRAINT [DF_EmploymentHistory_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT             NULL,
    [RowVersion]       ROWVERSION      NOT NULL,
    CONSTRAINT [PK_EmploymentHistory] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_EmploymentHistory_Type] CHECK ([Type]='Exit' OR [Type]='Status Change' OR [Type]='Contract Change' OR [Type]='Salary Revision' OR [Type]='Transfer' OR [Type]='Promotion' OR [Type]='Confirmation' OR [Type]='Joined'),
    CONSTRAINT [FK_EmploymentHistory_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE
);


GO
CREATE NONCLUSTERED INDEX [IX_EmploymentHistory_EmployeeId_Date]
    ON [hr].[EmploymentHistory]([EmployeeId] ASC, [Date] ASC);

