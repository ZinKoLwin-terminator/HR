CREATE TABLE [grv].[Assignment] (
    [Id]                     INT             IDENTITY (1, 1) NOT NULL,
    [CaseId]                 INT             NOT NULL,
    [InvestigatorEmployeeId] INT             NOT NULL,
    [Role]                   VARCHAR (10)    NOT NULL,
    [AssignedAtUtc]          DATETIME2 (3)   CONSTRAINT [DF_Assignment_AssignedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [AssignedByUserId]       INT             NOT NULL,
    [UnassignedAtUtc]        DATETIME2 (3)   NULL,
    [UnassignedByUserId]     INT             NULL,
    [Reason]                 NVARCHAR (1000) NULL,
    CONSTRAINT [PK_Assignment] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Assignment_Role] CHECK ([Role]='Member' OR [Role]='Lead'),
    CONSTRAINT [CK_Assignment_Unassigned] CHECK ([UnassignedAtUtc] IS NULL AND [UnassignedByUserId] IS NULL OR [UnassignedAtUtc] IS NOT NULL AND [UnassignedByUserId] IS NOT NULL AND [UnassignedAtUtc]>=[AssignedAtUtc]),
    CONSTRAINT [FK_Assignment_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id]),
    CONSTRAINT [FK_Assignment_Employee_InvestigatorEmployeeId] FOREIGN KEY ([InvestigatorEmployeeId]) REFERENCES [hr].[Employee] ([Id])
);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_Assignment_CaseId_InvestigatorEmployeeId_Active]
    ON [grv].[Assignment]([CaseId] ASC, [InvestigatorEmployeeId] ASC) WHERE ([UnassignedAtUtc] IS NULL);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_Assignment_CaseId_ActiveLead]
    ON [grv].[Assignment]([CaseId] ASC) WHERE ([Role]='Lead' AND [UnassignedAtUtc] IS NULL);


GO
CREATE NONCLUSTERED INDEX [IX_Assignment_CaseId]
    ON [grv].[Assignment]([CaseId] ASC)
    INCLUDE([InvestigatorEmployeeId], [Role], [UnassignedAtUtc]);


GO
CREATE NONCLUSTERED INDEX [IX_Assignment_InvestigatorEmployeeId_CaseId]
    ON [grv].[Assignment]([InvestigatorEmployeeId] ASC, [CaseId] ASC)
    INCLUDE([Role], [UnassignedAtUtc]);

