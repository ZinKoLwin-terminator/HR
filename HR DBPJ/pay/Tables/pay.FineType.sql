-- Kinds of fines. The single Attendance type is fed by the attendance rules (pay.FinePolicy); fines of the other types are
-- entered by HR. SAMPLE rules, not legal advice: payroll deducts a type only once it carries the labour department's approval.
CREATE TABLE [pay].[FineType]
(
    [Id]                int            IDENTITY (1, 1) NOT NULL,
    [Code]              nvarchar(14)   NOT NULL,
    [Name]              nvarchar(60)   NOT NULL,
    [Kind]              varchar(30)    NOT NULL,
    -- What a new fine of the type starts with; NULL: none.
    [DefaultAmount]     decimal(18, 2) NULL,
    -- 1: what the monthly limit leaves over is deducted in later months. 0: it is dropped.
    [CarryOver]         bit            NOT NULL CONSTRAINT [DF_FineType_CarryOver] DEFAULT (0),
    [ApprovalReference] nvarchar(60)   NULL,
    [ApprovalDate]      date           NULL,
    [Description]       nvarchar(250)  NULL,
    [Status]            varchar(30)    NOT NULL CONSTRAINT [DF_FineType_Status] DEFAULT ('Active'),
    [CreatedAtUtc]      datetime2(3)   NOT NULL CONSTRAINT [DF_FineType_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]   int            NULL,
    [ModifiedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_FineType_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId]  int            NULL,
    [RowVersion]        rowversion     NOT NULL,
    CONSTRAINT [PK_FineType] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [UQ_FineType_Code] UNIQUE ([Code]),
    CONSTRAINT [CK_FineType_Code] CHECK ([Code] LIKE N'[A-Z0-9]%' COLLATE Latin1_General_BIN2 AND [Code] NOT LIKE N'%[^A-Z0-9-]%' COLLATE Latin1_General_BIN2),
    CONSTRAINT [CK_FineType_Kind] CHECK ([Kind] IN ('Attendance', 'Manual')),
    CONSTRAINT [CK_FineType_DefaultAmount] CHECK ([DefaultAmount] > 0),
    CONSTRAINT [CK_FineType_Approval] CHECK (([ApprovalReference] IS NULL AND [ApprovalDate] IS NULL) OR ([ApprovalReference] IS NOT NULL AND LEN(LTRIM([ApprovalReference])) > 0 AND [ApprovalDate] IS NOT NULL)),
    CONSTRAINT [CK_FineType_Status] CHECK ([Status] IN ('Active', 'Inactive'))
);
GO

-- One attendance type.
CREATE UNIQUE NONCLUSTERED INDEX [UQ_FineType_Attendance] ON [pay].[FineType] ([Kind]) WHERE [Kind] = 'Attendance';
