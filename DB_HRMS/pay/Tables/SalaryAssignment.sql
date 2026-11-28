CREATE TABLE [pay].[SalaryAssignment] (
    [Id]                INT                                                IDENTITY (1, 1) NOT NULL,
    [EmployeeId]        INT                                                NOT NULL,
    [SalaryStructureId] INT                                                NOT NULL,
    [BasicSalary]       DECIMAL (18, 2)                                    NOT NULL,
    [EffectiveFrom]     DATE                                               NOT NULL,
    [Remarks]           NVARCHAR (120)                                     NULL,
    [CreatedAtUtc]      DATETIME2 (3)                                      CONSTRAINT [DF_SalaryAssignment_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT                                                NULL,
    [ModifiedAtUtc]     DATETIME2 (3)                                      CONSTRAINT [DF_SalaryAssignment_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT                                                NULL,
    [RowVersion]        ROWVERSION                                         NOT NULL,
    [ValidFromUtc]      DATETIME2 (7) GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]        DATETIME2 (7) GENERATED ALWAYS AS ROW END HIDDEN   NOT NULL,
    CONSTRAINT [PK_SalaryAssignment] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_SalaryAssignment_BasicSalary] CHECK ([BasicSalary]>(0)),
    CONSTRAINT [FK_SalaryAssignment_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [FK_SalaryAssignment_SalaryStructure] FOREIGN KEY ([SalaryStructureId]) REFERENCES [pay].[SalaryStructure] ([Id]),
    CONSTRAINT [UQ_SalaryAssignment_EmployeeId_EffectiveFrom] UNIQUE NONCLUSTERED ([EmployeeId] ASC, [EffectiveFrom] ASC),
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc])
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE=[pay].[SalaryAssignmentHistory], DATA_CONSISTENCY_CHECK=ON));


GO
CREATE NONCLUSTERED INDEX [IX_SalaryAssignment_SalaryStructureId]
    ON [pay].[SalaryAssignment]([SalaryStructureId] ASC);

