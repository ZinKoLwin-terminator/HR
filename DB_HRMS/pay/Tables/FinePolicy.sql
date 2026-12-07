CREATE TABLE [pay].[FinePolicy] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [CompanyId]        INT            NULL,
    [Mode]             VARCHAR (30)   CONSTRAINT [DF_FinePolicy_Mode] DEFAULT ('Off') NOT NULL,
    [EffectiveFrom]    DATE           NOT NULL,
    [FreeOccurrences]  TINYINT        CONSTRAINT [DF_FinePolicy_FreeOccurrences] DEFAULT ((0)) NOT NULL,
    [CapPercent]       DECIMAL (5, 2) NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_FinePolicy_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_FinePolicy_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_FinePolicy] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_FinePolicy_CapPercent] CHECK ([CapPercent]>(0) AND [CapPercent]<=(50)),
    CONSTRAINT [CK_FinePolicy_FreeOccurrences] CHECK ([FreeOccurrences]<=(31)),
    CONSTRAINT [CK_FinePolicy_Mode] CHECK ([Mode]='On' OR [Mode]='Preview' OR [Mode]='Off'),
    CONSTRAINT [CK_FinePolicy_OnNeedsCap] CHECK ([Mode]<>'On' OR [CapPercent] IS NOT NULL),
    CONSTRAINT [FK_FinePolicy_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [UQ_FinePolicy_CompanyId] UNIQUE NONCLUSTERED ([CompanyId] ASC)
);

