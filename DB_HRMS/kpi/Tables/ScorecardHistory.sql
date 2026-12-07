CREATE TABLE [kpi].[ScorecardHistory] (
    [Id]                 INT             NOT NULL,
    [EmployeeId]         INT             NOT NULL,
    [PeriodId]           INT             NOT NULL,
    [CompanyId]          INT             NOT NULL,
    [BranchId]           INT             NOT NULL,
    [DepartmentId]       INT             NOT NULL,
    [PositionId]         INT             NOT NULL,
    [ReviewerEmployeeId] INT             NULL,
    [Status]             VARCHAR (30)    NOT NULL,
    [EmployeeComment]    NVARCHAR (1000) NULL,
    [ManagerRating]      DECIMAL (4, 2)  NULL,
    [ManagerComment]     NVARCHAR (1000) NULL,
    [HrComment]          NVARCHAR (1000) NULL,
    [OverallScore]       DECIMAL (8, 2)  NULL,
    [RatingLabel]        NVARCHAR (60)   NULL,
    [CalculationVersion] SMALLINT        NULL,
    [PlanFinalizedOn]    DATE            NULL,
    [SubmittedOn]        DATE            NULL,
    [ReviewedOn]         DATE            NULL,
    [FinalizedOn]        DATE            NULL,
    [FinalizedByUserId]  INT             NULL,
    [CreatedAtUtc]       DATETIME2 (3)   NOT NULL,
    [CreatedByUserId]    INT             NULL,
    [ModifiedAtUtc]      DATETIME2 (3)   NOT NULL,
    [ModifiedByUserId]   INT             NULL,
    [RowVersion]         ROWVERSION      NOT NULL,
    [ValidFromUtc]       DATETIME2 (7)   NOT NULL,
    [ValidToUtc]         DATETIME2 (7)   NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_ScorecardHistory]
    ON [kpi].[ScorecardHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

