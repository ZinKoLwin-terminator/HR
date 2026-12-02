-- Who an announcement is for: one target per row, rows are alternatives. Nothing here when AppliesToAll = 1.
CREATE TABLE [ann].[Audience]
(
    [Id]             int IDENTITY (1, 1) NOT NULL,
    [AnnouncementId] int NOT NULL,
    [CompanyId]      int NULL,
    [BranchId]       int NULL,
    [DepartmentId]   int NULL,
    [EmployeeId]     int NULL,
    CONSTRAINT [PK_Audience] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [UQ_Audience_Target] UNIQUE ([AnnouncementId], [CompanyId], [BranchId], [DepartmentId], [EmployeeId]),
    CONSTRAINT [FK_Audience_Announcement] FOREIGN KEY ([AnnouncementId]) REFERENCES [ann].[Announcement] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_Audience_Company] FOREIGN KEY ([CompanyId]) REFERENCES [org].[Company] ([Id]),
    CONSTRAINT [FK_Audience_Branch] FOREIGN KEY ([BranchId]) REFERENCES [org].[Branch] ([Id]),
    CONSTRAINT [FK_Audience_Department] FOREIGN KEY ([DepartmentId]) REFERENCES [org].[Department] ([Id]),
    CONSTRAINT [FK_Audience_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]),
    CONSTRAINT [CK_Audience_OneTarget] CHECK (
        (CASE WHEN [CompanyId] IS NULL THEN 0 ELSE 1 END) + (CASE WHEN [BranchId] IS NULL THEN 0 ELSE 1 END)
        + (CASE WHEN [DepartmentId] IS NULL THEN 0 ELSE 1 END) + (CASE WHEN [EmployeeId] IS NULL THEN 0 ELSE 1 END) = 1)
);
GO

CREATE NONCLUSTERED INDEX [IX_Audience_CompanyId] ON [ann].[Audience] ([CompanyId]);
GO

CREATE NONCLUSTERED INDEX [IX_Audience_BranchId] ON [ann].[Audience] ([BranchId]);
GO

CREATE NONCLUSTERED INDEX [IX_Audience_DepartmentId] ON [ann].[Audience] ([DepartmentId]);
GO

CREATE NONCLUSTERED INDEX [IX_Audience_EmployeeId] ON [ann].[Audience] ([EmployeeId]);
