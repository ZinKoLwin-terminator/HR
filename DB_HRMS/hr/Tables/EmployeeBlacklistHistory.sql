CREATE TABLE [hr].[EmployeeBlacklistHistory] (
    [Id]                  INT            NOT NULL,
    [EmployeeId]          INT            NOT NULL,
    [Reason]              NVARCHAR (500) NOT NULL,
    [BlacklistedOn]       DATE           NOT NULL,
    [BlacklistedByUserId] INT            NOT NULL,
    [BlacklistedByName]   NVARCHAR (130) NOT NULL,
    [LiftedOn]            DATE           NULL,
    [LiftedByUserId]      INT            NULL,
    [LiftedByName]        NVARCHAR (130) NULL,
    [LiftReason]          NVARCHAR (500) NULL,
    [CreatedAtUtc]        DATETIME2 (3)  NOT NULL,
    [CreatedByUserId]     INT            NULL,
    [ModifiedAtUtc]       DATETIME2 (3)  NOT NULL,
    [ModifiedByUserId]    INT            NULL,
    [RowVersion]          ROWVERSION     NOT NULL,
    [ValidFromUtc]        DATETIME2 (7)  NOT NULL,
    [ValidToUtc]          DATETIME2 (7)  NOT NULL
);


GO
CREATE CLUSTERED INDEX [ix_EmployeeBlacklistHistory]
    ON [hr].[EmployeeBlacklistHistory]([ValidToUtc] ASC, [ValidFromUtc] ASC);

