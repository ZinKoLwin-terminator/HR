CREATE TABLE [kpi].[RatingBand] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [Label]            NVARCHAR (60)  NOT NULL,
    [MinScore]         DECIMAL (8, 2) NOT NULL,
    [Description]      NVARCHAR (300) NULL,
    [Status]           VARCHAR (30)   CONSTRAINT [DF_RatingBand_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_RatingBand_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_RatingBand_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_RatingBand] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_RatingBand_MinScore] CHECK ([MinScore]>=(0) AND [MinScore]<=(500)),
    CONSTRAINT [CK_RatingBand_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [UQ_RatingBand_Label] UNIQUE NONCLUSTERED ([Label] ASC),
    CONSTRAINT [UQ_RatingBand_MinScore] UNIQUE NONCLUSTERED ([MinScore] ASC)
);

