-- A holiday is for every company (CompanyId NULL; always so for a public holiday) or for one company. A date holds
-- either one holiday for every company or any number of company holidays, each for a different company, so an
-- employee has at most one holiday on a date. The API checks that rule; IX_Holiday_Date stays non-unique.
CREATE TABLE [att].[Holiday]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [Date]             date           NOT NULL,
    [Name]             nvarchar(100)  NOT NULL,
    [Type]             varchar(30)    NOT NULL,
    [CompanyId]        int            NULL,
    [CreatedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_Holiday_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int            NULL,
    [ModifiedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_Holiday_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int            NULL,
    [RowVersion]       rowversion     NOT NULL,
    CONSTRAINT [PK_Holiday] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [FK_Holiday_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [CK_Holiday_Type] CHECK ([Type] IN ('Public', 'Company')),
    CONSTRAINT [CK_Holiday_CompanyScope] CHECK ([Type] = 'Company' OR [CompanyId] IS NULL)
);
GO

-- Working-day calculations look holidays up by date range, then keep those that apply to the employee's company.
CREATE NONCLUSTERED INDEX [IX_Holiday_Date] ON [att].[Holiday] ([Date]) INCLUDE ([Name], [Type], [CompanyId]);
