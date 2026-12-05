CREATE TABLE [pay].[FineType] (
    [Id]                INT             IDENTITY (1, 1) NOT NULL,
    [Code]              NVARCHAR (14)   NOT NULL,
    [Name]              NVARCHAR (60)   NOT NULL,
    [Kind]              VARCHAR (30)    NOT NULL,
    [DefaultAmount]     DECIMAL (18, 2) NULL,
    [CarryOver]         BIT             CONSTRAINT [DF_FineType_CarryOver] DEFAULT ((0)) NOT NULL,
    [ApprovalReference] NVARCHAR (60)   NULL,
    [ApprovalDate]      DATE            NULL,
    [Description]       NVARCHAR (250)  NULL,
    [Status]            VARCHAR (30)    CONSTRAINT [DF_FineType_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]      DATETIME2 (3)   CONSTRAINT [DF_FineType_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]   INT             NULL,
    [ModifiedAtUtc]     DATETIME2 (3)   CONSTRAINT [DF_FineType_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]  INT             NULL,
    [RowVersion]        ROWVERSION      NOT NULL,
    CONSTRAINT [PK_FineType] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_FineType_Approval] CHECK ([ApprovalReference] IS NULL AND [ApprovalDate] IS NULL OR [ApprovalReference] IS NOT NULL AND len(ltrim([ApprovalReference]))>(0) AND [ApprovalDate] IS NOT NULL),
    CONSTRAINT [CK_FineType_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_FineType_DefaultAmount] CHECK ([DefaultAmount]>(0)),
    CONSTRAINT [CK_FineType_Kind] CHECK ([Kind]='Manual' OR [Kind]='Attendance'),
    CONSTRAINT [CK_FineType_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [UQ_FineType_Code] UNIQUE NONCLUSTERED ([Code] ASC)
);


GO
CREATE UNIQUE NONCLUSTERED INDEX [UQ_FineType_Attendance]
    ON [pay].[FineType]([Kind] ASC) WHERE ([Kind]='Attendance');

