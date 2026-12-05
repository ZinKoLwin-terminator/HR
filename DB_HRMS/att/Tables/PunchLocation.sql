CREATE TABLE [att].[PunchLocation] (
    [Id]             INT            IDENTITY (1, 1) NOT NULL,
    [EmployeeId]     INT            NOT NULL,
    [Kind]           VARCHAR (30)   NOT NULL,
    [Channel]        VARCHAR (30)   NOT NULL,
    [AttemptedAtUtc] DATETIME2 (3)  NOT NULL,
    [Latitude]       DECIMAL (9, 6) NULL,
    [Longitude]      DECIMAL (9, 6) NULL,
    [AccuracyMeters] INT            NULL,
    [BranchId]       INT            NULL,
    [DistanceMeters] INT            NULL,
    [Verdict]        VARCHAR (30)   NOT NULL,
    [Accepted]       BIT            NOT NULL,
    CONSTRAINT [PK_PunchLocation] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_PunchLocation_Channel] CHECK ([Channel]='Mobile' OR [Channel]='Web'),
    CONSTRAINT [CK_PunchLocation_Kind] CHECK ([Kind]='CheckOut' OR [Kind]='CheckIn'),
    CONSTRAINT [CK_PunchLocation_Verdict] CHECK ([Verdict]='Web not allowed' OR [Verdict]='Mock location' OR [Verdict]='Low accuracy' OR [Verdict]='No location' OR [Verdict]='Outside' OR [Verdict]='Inside'),
    CONSTRAINT [FK_PunchLocation_Branch] FOREIGN KEY ([BranchId]) REFERENCES [org].[Branch] ([Id]) ON DELETE SET NULL,
    CONSTRAINT [FK_PunchLocation_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE
);


GO
CREATE NONCLUSTERED INDEX [IX_PunchLocation_AttemptedAtUtc]
    ON [att].[PunchLocation]([AttemptedAtUtc] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_PunchLocation_EmployeeId]
    ON [att].[PunchLocation]([EmployeeId] ASC);


GO
CREATE NONCLUSTERED INDEX [IX_PunchLocation_BranchId]
    ON [att].[PunchLocation]([BranchId] ASC);

