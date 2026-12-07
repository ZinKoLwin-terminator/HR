CREATE TABLE [hr].[EmployeeDocument] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]       INT            NOT NULL,
    [Type]             VARCHAR (30)   NOT NULL,
    [Title]            NVARCHAR (80)  NOT NULL,
    [FileName]         NVARCHAR (260) NOT NULL,
    [UploadedOn]       DATE           NOT NULL,
    [ExpiryDate]       DATE           NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_EmployeeDocument_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_EmployeeDocument_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_EmployeeDocument] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_EmployeeDocument_Type] CHECK ([Type]='Other' OR [Type]='Medical Report' OR [Type]='Work Permit' OR [Type]='Certificate' OR [Type]='Employment Contract' OR [Type]='Offer Letter' OR [Type]='Resume' OR [Type]='Passport' OR [Type]='National ID'),
    CONSTRAINT [FK_EmployeeDocument_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE
);


GO
CREATE NONCLUSTERED INDEX [IX_EmployeeDocument_EmployeeId]
    ON [hr].[EmployeeDocument]([EmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_EmployeeDocument_ExpiryDate]
    ON [hr].[EmployeeDocument]([ExpiryDate] ASC)
    INCLUDE([EmployeeId], [Type]) WHERE ([ExpiryDate] IS NOT NULL);

