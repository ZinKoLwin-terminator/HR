CREATE TABLE [att].[Holiday] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [Date]             DATE           NOT NULL,
    [Name]             NVARCHAR (100) NOT NULL,
    [Type]             VARCHAR (30)   NOT NULL,
    [CompanyId]        INT            NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Holiday_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Holiday_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Holiday] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Holiday_CompanyScope] CHECK ([Type]='Company' OR [CompanyId] IS NULL),
    CONSTRAINT [CK_Holiday_Type] CHECK ([Type]='Company' OR [Type]='Public'),
    CONSTRAINT [FK_Holiday_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id])
);


GO
CREATE NONCLUSTERED INDEX [IX_Holiday_Date]
    ON [att].[Holiday]([Date] ASC)
    INCLUDE([Name], [Type], [CompanyId]);

