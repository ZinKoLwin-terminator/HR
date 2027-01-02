-- A "forgot password" request that an administrator answers by setting a new password. It holds no password and no token.
-- The requester types an employee code or a phone number (RequestedIdentifier; IdentifierType says which). AppUserId is filled
-- only when that matched exactly one employee with an account, so an unknown or ambiguous value (a phone number shared by two
-- employees) is still recorded, the requester is told nothing either way, and the request can only be rejected.
CREATE TABLE [sec].[PasswordResetRequest]
(
    [Id]                int            IDENTITY (1, 1) NOT NULL,
    [AppUserId]         int            NULL,
    [RequestedIdentifier] nvarchar(25) NOT NULL,
    -- EmployeeCode or Phone.
    [IdentifierType]    varchar(15)    NOT NULL,
    -- Web or Mobile.
    [Channel]           varchar(10)    NOT NULL,
    [Status]            varchar(20)    NOT NULL CONSTRAINT [DF_PasswordResetRequest_Status] DEFAULT ('Pending'),
    [RequestedAtUtc]    datetime2(3)   NOT NULL CONSTRAINT [DF_PasswordResetRequest_RequestedAtUtc] DEFAULT (SYSUTCDATETIME()),
    [ResolvedAtUtc]     datetime2(3)   NULL,
    [ResolvedByUserId]  int            NULL,
    [Note]              nvarchar(300)  NULL,
    [RowVersion]        rowversion     NOT NULL,
    CONSTRAINT [PK_PasswordResetRequest] PRIMARY KEY CLUSTERED ([Id]),
    CONSTRAINT [FK_PasswordResetRequest_AppUser] FOREIGN KEY ([AppUserId]) REFERENCES [sec].[AppUser] ([Id]),
    CONSTRAINT [FK_PasswordResetRequest_ResolvedBy] FOREIGN KEY ([ResolvedByUserId]) REFERENCES [sec].[AppUser] ([Id]),
    CONSTRAINT [CK_PasswordResetRequest_IdentifierType] CHECK ([IdentifierType] IN ('EmployeeCode', 'Phone')),
    CONSTRAINT [CK_PasswordResetRequest_Channel] CHECK ([Channel] IN ('Web', 'Mobile')),
    CONSTRAINT [CK_PasswordResetRequest_Status] CHECK ([Status] IN ('Pending', 'Completed', 'Rejected')),
    CONSTRAINT [CK_PasswordResetRequest_Resolved] CHECK (([Status] = 'Pending' AND [ResolvedAtUtc] IS NULL) OR ([Status] <> 'Pending' AND [ResolvedAtUtc] IS NOT NULL))
);
GO

CREATE NONCLUSTERED INDEX [IX_PasswordResetRequest_Status] ON [sec].[PasswordResetRequest] ([Status], [RequestedAtUtc] DESC);
GO

CREATE NONCLUSTERED INDEX [IX_PasswordResetRequest_AppUserId] ON [sec].[PasswordResetRequest] ([AppUserId]) WHERE [AppUserId] IS NOT NULL;
