CREATE TABLE [org].[Branch] (
    [Id]                   INT            IDENTITY (1, 1) NOT NULL,
    [CompanyId]            INT            NOT NULL,
    [Code]                 NVARCHAR (20)  NOT NULL,
    [Name]                 NVARCHAR (100) NOT NULL,
    [Type]                 VARCHAR (30)   NOT NULL,
    [Email]                NVARCHAR (120) NULL,
    [Phone]                NVARCHAR (25)  NULL,
    [Address]              NVARCHAR (200) NULL,
    [City]                 NVARCHAR (60)  NOT NULL,
    [Country]              NVARCHAR (60)  NOT NULL,
    [ManagerEmployeeId]    INT            NULL,
    [OpenedDate]           DATE           NOT NULL,
    [Status]               VARCHAR (30)   CONSTRAINT [DF_Branch_Status] DEFAULT ('Active') NOT NULL,
    [CreatedAtUtc]         DATETIME2 (3)  CONSTRAINT [DF_Branch_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]      INT            NULL,
    [ModifiedAtUtc]        DATETIME2 (3)  CONSTRAINT [DF_Branch_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId]     INT            NULL,
    [RowVersion]           ROWVERSION     NOT NULL,
    [GeofenceMode]         VARCHAR (30)   CONSTRAINT [DF_Branch_GeofenceMode] DEFAULT ('Off') NOT NULL,
    [Latitude]             DECIMAL (9, 6) NULL,
    [Longitude]            DECIMAL (9, 6) NULL,
    [GeofenceRadiusMeters] INT            CONSTRAINT [DF_Branch_GeofenceRadiusMeters] DEFAULT ((150)) NOT NULL,
    CONSTRAINT [PK_Branch] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Branch_Code] CHECK ([Code] like (N'[A-Z0-9]%') collate Latin1_General_BIN2 AND NOT [Code] like (N'%[^A-Z0-9-]%') collate Latin1_General_BIN2),
    CONSTRAINT [CK_Branch_GeofenceLocation] CHECK ([Latitude] IS NOT NULL AND [Longitude] IS NOT NULL OR [Latitude] IS NULL AND [Longitude] IS NULL AND [GeofenceMode]='Off'),
    CONSTRAINT [CK_Branch_GeofenceMode] CHECK ([GeofenceMode]='Enforce' OR [GeofenceMode]='Monitor' OR [GeofenceMode]='Off'),
    CONSTRAINT [CK_Branch_GeofenceRadiusMeters] CHECK ([GeofenceRadiusMeters]>=(30) AND [GeofenceRadiusMeters]<=(5000)),
    CONSTRAINT [CK_Branch_Latitude] CHECK ([Latitude]>=(-90) AND [Latitude]<=(90)),
    CONSTRAINT [CK_Branch_Longitude] CHECK ([Longitude]>=(-180) AND [Longitude]<=(180)),
    CONSTRAINT [CK_Branch_Status] CHECK ([Status]='Inactive' OR [Status]='Active'),
    CONSTRAINT [CK_Branch_Type] CHECK ([Type]='Warehouse' OR [Type]='Regional Office' OR [Type]='Branch' OR [Type]='Head Office'),
    CONSTRAINT [FK_Branch_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [FK_Branch_Employee_ManagerEmployeeId] FOREIGN KEY ([ManagerEmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_Branch_Code] UNIQUE NONCLUSTERED ([Code] ASC),
    CONSTRAINT [UQ_Branch_Id_CompanyId] UNIQUE NONCLUSTERED ([Id] ASC, [CompanyId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Branch_CompanyId]
    ON [org].[Branch]([CompanyId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Branch_ManagerEmployeeId]
    ON [org].[Branch]([ManagerEmployeeId] ASC);

