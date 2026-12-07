CREATE TABLE [grv].[CaseSubmitter] (
    [CaseId]             INT           NOT NULL,
    [EmployeeId]         INT           NULL,
    [SubmitterPseudonym] BINARY (32)   NULL,
    [SubmitterSeenAtUtc] DATETIME2 (3) NULL,
    CONSTRAINT [PK_CaseSubmitter] PRIMARY KEY CLUSTERED ([CaseId] ASC),
    CONSTRAINT [CK_CaseSubmitter_OneIdentity] CHECK ([EmployeeId] IS NOT NULL AND [SubmitterPseudonym] IS NULL OR [EmployeeId] IS NULL AND [SubmitterPseudonym] IS NOT NULL),
    CONSTRAINT [FK_CaseSubmitter_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_CaseSubmitter_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_CaseSubmitter_SubmitterPseudonym]
    ON [grv].[CaseSubmitter]([SubmitterPseudonym] ASC) WHERE ([SubmitterPseudonym] IS NOT NULL);


GO
CREATE NONCLUSTERED INDEX [IX_CaseSubmitter_EmployeeId]
    ON [grv].[CaseSubmitter]([EmployeeId] ASC) WHERE ([EmployeeId] IS NOT NULL);

