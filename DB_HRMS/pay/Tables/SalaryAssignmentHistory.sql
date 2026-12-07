CREATE TABLE [pay].[SalaryAssignmentHistory] (
    [Id]                INT             NOT NULL,
    [EmployeeId]        INT             NOT NULL,
    [SalaryStructureId] INT             NOT NULL,
    [BasicSalary]       DECIMAL (18, 2) NOT NULL,
    [EffectiveFrom]     DATE            NOT NULL,
    [Remarks]           NVARCHAR (120)  NULL,
    [CreatedAtUtc]      DATETIME2 (3)   NOT NULL,
    [CreatedByUserId]   INT             NULL,
    [ModifiedAtUtc]     DATETIME2 (3)   NOT NULL,
    [ModifiedByUserId]  INT             NULL,
    [RowVersion]        ROWVERSION      NOT NULL,
    [ValidFromUtc]      DATETIME2 (7)   NOT NULL,
    [ValidToUtc]        DATETIME2 (7)   NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_SalaryAssignmentHistory]
    ON [pay].[SalaryAssignmentHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

