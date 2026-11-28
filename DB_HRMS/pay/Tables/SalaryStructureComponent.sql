CREATE TABLE [pay].[SalaryStructureComponent] (
    [SalaryStructureId] INT      NOT NULL,
    [SalaryComponentId] INT      NOT NULL,
    [SortOrder]         SMALLINT NOT NULL,
    CONSTRAINT [PK_SalaryStructureComponent] PRIMARY KEY CLUSTERED ([SalaryStructureId] ASC, [SalaryComponentId] ASC),
    CONSTRAINT [FK_SalaryStructureComponent_SalaryComponent] FOREIGN KEY ([SalaryComponentId]) REFERENCES [pay].[SalaryComponent] ([Id]),
    CONSTRAINT [FK_SalaryStructureComponent_SalaryStructure] FOREIGN KEY ([SalaryStructureId]) REFERENCES [pay].[SalaryStructure] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [UQ_SalaryStructureComponent_SortOrder] UNIQUE NONCLUSTERED ([SalaryStructureId] ASC, [SortOrder] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_SalaryStructureComponent_SalaryComponentId]
    ON [pay].[SalaryStructureComponent]([SalaryComponentId] ASC);

