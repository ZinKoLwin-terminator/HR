CREATE TABLE [rec].[Candidate] (
    [Id]               INT            IDENTITY (1, 1) NOT NULL,
    [FirstName]        NVARCHAR (40)  NOT NULL,
    [LastName]         NVARCHAR (40)  NOT NULL,
    [Email]            NVARCHAR (100) NOT NULL,
    [Phone]            NVARCHAR (25)  NOT NULL,
    [Source]           VARCHAR (30)   NOT NULL,
    [CurrentEmployer]  NVARCHAR (80)  NULL,
    [ExperienceYears]  DECIMAL (4, 1) CONSTRAINT [DF_Candidate_ExperienceYears] DEFAULT ((0)) NOT NULL,
    [ResumeName]       NVARCHAR (260) NULL,
    [Notes]            NVARCHAR (300) NULL,
    [NationalId]       NVARCHAR (40)  NULL,
    [CreatedAtUtc]     DATETIME2 (3)  CONSTRAINT [DF_Candidate_CreatedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [CreatedByUserId]  INT            NULL,
    [ModifiedAtUtc]    DATETIME2 (3)  CONSTRAINT [DF_Candidate_ModifiedAtUtc] DEFAULT (sysutcdatetime()) NOT NULL,
    [ModifiedByUserId] INT            NULL,
    [RowVersion]       ROWVERSION     NOT NULL,
    CONSTRAINT [PK_Candidate] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [CK_Candidate_ExperienceYears] CHECK ([ExperienceYears]>=(0) AND [ExperienceYears]<=(50)),
    CONSTRAINT [CK_Candidate_Source] CHECK ([Source]='Agency' OR [Source]='LinkedIn' OR [Source]='Job board' OR [Source]='Referral' OR [Source]='Career site'),
    CONSTRAINT [UQ_Candidate_Email] UNIQUE NONCLUSTERED ([Email] ASC)
);

