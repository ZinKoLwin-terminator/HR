CREATE TABLE [att].[ShiftWorkDay] (
    [ShiftId]   INT     NOT NULL,
    [DayOfWeek] TINYINT NOT NULL,
    CONSTRAINT [PK_ShiftWorkDay] PRIMARY KEY CLUSTERED ([ShiftId] ASC, [DayOfWeek] ASC),
    CONSTRAINT [CK_ShiftWorkDay_DayOfWeek] CHECK ([DayOfWeek]>=(0) AND [DayOfWeek]<=(6)),
    CONSTRAINT [FK_ShiftWorkDay_Shift] FOREIGN KEY ([ShiftId]) REFERENCES [att].[Shift] ([Id]) ON DELETE CASCADE
);

