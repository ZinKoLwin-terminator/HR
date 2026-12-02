-- The location check of each punch attempt, accepted or refused. Written only where the employee's branch has the check
-- on (org.Branch.GeofenceMode). Personal data: the API removes rows after the retention period (90 days by default).
CREATE TABLE [att].[PunchLocation]
(
    [Id]             int           IDENTITY (1, 1) NOT NULL,
    [EmployeeId]     int           NOT NULL,
    [Kind]           varchar(30)   NOT NULL,
    [Channel]        varchar(30)   NOT NULL,
    [AttemptedAtUtc] datetime2(3)  NOT NULL,
    [Latitude]       decimal(9, 6) NULL,
    [Longitude]      decimal(9, 6) NULL,
    [AccuracyMeters] int           NULL,
    -- The closest site, when there was a position.
    [BranchId]       int           NULL,
    [DistanceMeters] int           NULL,
    [Verdict]        varchar(30)   NOT NULL,
    [Accepted]       bit           NOT NULL,
    CONSTRAINT [PK_PunchLocation] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [FK_PunchLocation_Employee] FOREIGN KEY ([EmployeeId]) REFERENCES [hr].[Employee] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_PunchLocation_Branch] FOREIGN KEY ([BranchId]) REFERENCES [org].[Branch] ([Id]) ON DELETE SET NULL,
    CONSTRAINT [CK_PunchLocation_Kind] CHECK ([Kind] IN ('CheckIn', 'CheckOut')),
    CONSTRAINT [CK_PunchLocation_Channel] CHECK ([Channel] IN ('Web', 'Mobile')),
    CONSTRAINT [CK_PunchLocation_Verdict] CHECK ([Verdict] IN ('Inside', 'Outside', 'No location', 'Low accuracy', 'Mock location', 'Web not allowed'))
);
GO

CREATE NONCLUSTERED INDEX [IX_PunchLocation_AttemptedAtUtc] ON [att].[PunchLocation] ([AttemptedAtUtc]);
GO

CREATE NONCLUSTERED INDEX [IX_PunchLocation_EmployeeId] ON [att].[PunchLocation] ([EmployeeId]);
GO

CREATE NONCLUSTERED INDEX [IX_PunchLocation_BranchId] ON [att].[PunchLocation] ([BranchId]);
