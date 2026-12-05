CREATE TABLE [ann].[Audience] (
    [Id]             INT IDENTITY (1, 1) NOT NULL,
    [AnnouncementId] INT NOT NULL,
    [CompanyId]      INT NULL,
    [BranchId]       INT NULL,
    [DepartmentId]   INT NULL,
    [EmployeeId]     INT NULL,
    CONSTRAINT [PK_Audience] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Audience_OneTarget] CHECK ((((case when [CompanyId] IS NULL then (0) else (1) end+case when [BranchId] IS NULL then (0) else (1) end)+case when [DepartmentId] IS NULL then (0) else (1) end)+case when [EmployeeId] IS NULL then (0) else (1) end)=(1)),
    CONSTRAINT [FK_Audience_Announcement] FOREIGN KEY ([AnnouncementId]) REFERENCES [ann].[Announcement] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_Audience_Branch] FOREIGN KEY ([BranchId]) REFERENCES [org].[Branch] ([Id]),
    CONSTRAINT [FK_Audience_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [FK_Audience_Department] FOREIGN KEY ([DepartmentId]) REFERENCES [org].[Department] ([Id]),
    CONSTRAINT [FK_Audience_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [UQ_Audience_Target] UNIQUE NONCLUSTERED ([AnnouncementId] ASC, [CompanyId] ASC, [BranchId] ASC, [DepartmentId] ASC, [EmployeeId] ASC)
);


GO
CREATE NONCLUSTERED INDEX [IX_Audience_DepartmentId]
    ON [ann].[Audience]([DepartmentId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Audience_EmployeeId]
    ON [ann].[Audience]([EmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Audience_BranchId]
    ON [ann].[Audience]([BranchId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_Audience_CompanyId]
    ON [ann].[Audience]([CompanyId] ASC);

