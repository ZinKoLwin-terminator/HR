CREATE TABLE [grv].[Escalation] (
    [Id]                INT             IDENTITY (1, 1) NOT NULL,
    [CaseId]            INT             NOT NULL,
    [Reason]            NVARCHAR (1000) NOT NULL,
    [IsImmediate]       BIT             CONSTRAINT [DF_Escalation_IsImmediate] DEFAULT ((0)) NOT NULL,
    [EscalatedByUserId] INT             NULL,
    [EscalatedAtUtc]    DATETIME2 (3)   CONSTRAINT [DF_Escalation_EscalatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ClearedAtUtc]      DATETIME2 (3)   NULL,
    [Outcome]           NVARCHAR (1000) NULL,
    CONSTRAINT [PK_Escalation] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Escalation_ClearedAtUtc] CHECK ([ClearedAtUtc] IS NULL OR [ClearedAtUtc]>=[EscalatedAtUtc]),
    CONSTRAINT [CK_Escalation_Reason] CHECK (len(ltrim([Reason]))>(0)),
    CONSTRAINT [FK_Escalation_Case] FOREIGN KEY ([CaseId]) REFERENCES [grv].[Case] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_Escalation_CaseId]
    ON [grv].[Escalation]([CaseId] ASC);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_Escalation_CaseId_Open]
    ON [grv].[Escalation]([CaseId] ASC) WHERE ([ClearedAtUtc] IS NULL);

