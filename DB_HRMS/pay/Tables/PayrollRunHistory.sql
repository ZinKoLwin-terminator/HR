CREATE TABLE [pay].[PayrollRunHistory] (
    [Id]                INT             NOT NULL,
    [PeriodName]        NVARCHAR (30)   NOT NULL,
    [Year]              SMALLINT        NOT NULL,
    [Month]             TINYINT         NOT NULL,
    [StartDate]         DATE            NOT NULL,
    [EndDate]           DATE            NOT NULL,
    [PayDate]           DATE            NOT NULL,
    [Status]            VARCHAR (30)    NOT NULL,
    [EmployeeCount]     INT             NOT NULL,
    [TotalBasic]        DECIMAL (18, 2) NOT NULL,
    [TotalAllowances]   DECIMAL (18, 2) NOT NULL,
    [TotalGross]        DECIMAL (18, 2) NOT NULL,
    [TotalDeductions]   DECIMAL (18, 2) NOT NULL,
    [TotalNet]          DECIMAL (18, 2) NOT NULL,
    [ProcessedOn]       DATE            NULL,
    [ApprovedByUserId]  INT             NULL,
    [ApprovedByName]    NVARCHAR (130)  NULL,
    [ApprovedOn]        DATE            NULL,
    [PaidOn]            DATE            NULL,
    [CreatedAtUtc]      DATETIME2 (3)   NOT NULL,
    [CreatedByUserId]   INT             NULL,
    [ModifiedAtUtc]     DATETIME2 (3)   NOT NULL,
    [ModifiedByUserId]  INT             NULL,
    [RowVersion]        ROWVERSION      NOT NULL,
    [ValidFromUtc]      DATETIME2 (7)   NOT NULL,
    [ValidToUtc]        DATETIME2 (7)   NOT NULL,
    [ProcessedByUserId] INT             NULL,
    [ProcessedByName]   NVARCHAR (130)  NULL
);


GO
CREATE CLUSTERED INDEX [ix_PayrollRunHistory]
    ON [pay].[PayrollRunHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

