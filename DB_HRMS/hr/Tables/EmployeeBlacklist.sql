CREATE TABLE [hr].[EmployeeBlacklist] (
    [Id]                  INT                                                IDENTITY (1, 1) NOT NULL,
    [EmployeeId]          INT                                                NOT NULL,
    [Reason]              NVARCHAR (500)                                     NOT NULL,
    [BlacklistedOn]       DATE                                               NOT NULL,
    [BlacklistedByUserId] INT                                                NOT NULL,
    [BlacklistedByName]   NVARCHAR (130)                                     NOT NULL,
    [LiftedOn]            DATE                                               NULL,
    [LiftedByUserId]      INT                                                NULL,
    [LiftedByName]        NVARCHAR (130)                                     NULL,
    [LiftReason]          NVARCHAR (500)                                     NULL,
    [CreatedAtUtc]        DATETIME2 (3)                                      CONSTRAINT [DF_EmployeeBlacklist_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]     INT                                                NULL,
    [ModifiedAtUtc]       DATETIME2 (3)                                      CONSTRAINT [DF_EmployeeBlacklist_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]    INT                                                NULL,
    [RowVersion]          ROWVERSION                                         NOT NULL,
    [ValidFromUtc]        DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]          DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_EmployeeBlacklist] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_EmployeeBlacklist_Lift] CHECK ([LiftedOn] IS NULL AND [LiftedByUserId] IS NULL AND [LiftedByName] IS NULL AND [LiftReason] IS NULL OR [LiftedOn] IS NOT NULL AND [LiftedByUserId] IS NOT NULL AND [LiftedByName] IS NOT NULL AND [LiftReason] IS NOT NULL AND len(ltrim(rtrim([LiftReason])))>(0)),
    CONSTRAINT [CK_EmployeeBlacklist_LiftedOn] CHECK ([LiftedOn] IS NULL OR [LiftedOn]>=[BlacklistedOn]),
    CONSTRAINT [CK_EmployeeBlacklist_Reason] CHECK (len(ltrim(rtrim([Reason])))>(0)),
    CONSTRAINT [FK_EmployeeBlacklist_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[hr].[EmployeeBlacklistHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_EmployeeBlacklist_EmployeeId]
    ON [hr].[EmployeeBlacklist]([EmployeeId] ASC);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_EmployeeBlacklist_ActiveEmployee]
    ON [hr].[EmployeeBlacklist]([EmployeeId] ASC) WHERE ([LiftedOn] IS NULL);

