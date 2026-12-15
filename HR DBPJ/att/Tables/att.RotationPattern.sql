-- A shift rotation: a repeating cycle of steps (att.RotationPatternStep), each a shift or days off for a number of days.
-- An employee follows it through a timeline row (att.EmployeeShiftAssignment.RotationPatternId) from a cycle start date
-- (RotationAnchorDate). The shift on a date is worked out by the API from the steps; no per-day rows are stored.
CREATE TABLE [att].[RotationPattern]
(
    [Id]               int            IDENTITY (1, 1) NOT NULL,
    [Code]             nvarchar(20)   NOT NULL,
    [Name]             nvarchar(60)   NOT NULL,
    [Color]            varchar(7)     NOT NULL,
    [Status]           varchar(30)    NOT NULL CONSTRAINT [DF_RotationPattern_Status] DEFAULT ('Active'),
    [CreatedAtUtc]     datetime2(3)   NOT NULL CONSTRAINT [DF_RotationPattern_CreatedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [CreatedByUserId]  int            NULL,
    [ModifiedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_RotationPattern_ModifiedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ModifiedByUserId] int            NULL,
    [RowVersion]       rowversion     NOT NULL,
    [ValidFromUtc]     datetime2(7)   GENERATED ALWAYS AS ROW START HIDDEN NOT NULL,
    [ValidToUtc]       datetime2(7)   GENERATED ALWAYS AS ROW END HIDDEN NOT NULL,
    PERIOD FOR SYSTEM_TIME ([ValidFromUtc], [ValidToUtc]),
    CONSTRAINT [PK_RotationPattern] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [UQ_RotationPattern_Code] UNIQUE ([Code]),
    CONSTRAINT [CK_RotationPattern_Code] CHECK ([Code] LIKE N'[A-Z0-9]%' COLLATE Latin1_General_BIN2 AND [Code] NOT LIKE N'%[^A-Z0-9-]%' COLLATE Latin1_General_BIN2),
    -- #rrggbb, as produced by the colour picker.
    CONSTRAINT [CK_RotationPattern_Color] CHECK ([Color] LIKE '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]' COLLATE Latin1_General_BIN2),
    CONSTRAINT [CK_RotationPattern_Status] CHECK ([Status] IN ('Active', 'Inactive'))
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = [att].[RotationPatternHistory], DATA_CONSISTENCY_CHECK = ON));
