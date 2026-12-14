using Apex.Hrms.Domain.Employees;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Apex.Hrms.Infrastructure.Persistence.Configurations;

// The employee background tables (not temporal). Employee has no navigation to them and nothing includes them automatically:
// only the background endpoints read them. CHECK constraints and defaults stay in the SSDT project.

/// <summary>Maps hr.EmployeeFamilyMember.</summary>
internal sealed class EmployeeFamilyMemberConfiguration : IEntityTypeConfiguration<EmployeeFamilyMember>
{
    public void Configure(EntityTypeBuilder<EmployeeFamilyMember> builder)
    {
        builder.ToTable("EmployeeFamilyMember", "hr");
        builder.HasKey(member => member.Id).HasName("PK_EmployeeFamilyMember");
        builder.Property(member => member.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(member => member.Name).HasMaxLength(EmployeeFamilyMember.NameMaxLength);
        builder.Property(member => member.Relationship).HasTextConversion(FamilyRelationshipText.Map);
        builder.Property(member => member.DateOfBirth).HasColumnType("date");
        builder.Property(member => member.Occupation).HasMaxLength(EmployeeFamilyMember.OccupationMaxLength);
        builder.Property(member => member.Phone).HasMaxLength(EmployeeFamilyMember.PhoneMaxLength);
        builder.HasIndex(member => member.EmployeeId).HasDatabaseName("IX_EmployeeFamilyMember_EmployeeId");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(member => member.EmployeeId)
            .HasConstraintName("FK_EmployeeFamilyMember_Employee")
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps hr.EmployeeWorkExperience.</summary>
internal sealed class EmployeeWorkExperienceConfiguration : IEntityTypeConfiguration<EmployeeWorkExperience>
{
    public void Configure(EntityTypeBuilder<EmployeeWorkExperience> builder)
    {
        builder.ToTable("EmployeeWorkExperience", "hr");
        builder.HasKey(job => job.Id).HasName("PK_EmployeeWorkExperience");
        builder.Property(job => job.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(job => job.CompanyName).HasMaxLength(EmployeeWorkExperience.CompanyNameMaxLength);
        builder.Property(job => job.JobTitle).HasMaxLength(EmployeeWorkExperience.JobTitleMaxLength);
        builder.Property(job => job.StartDate).HasColumnType("date");
        builder.Property(job => job.EndDate).HasColumnType("date");
        builder.Property(job => job.Responsibilities).HasMaxLength(EmployeeWorkExperience.ResponsibilitiesMaxLength);
        builder.Property(job => job.ReasonForLeaving).HasMaxLength(EmployeeWorkExperience.ReasonForLeavingMaxLength);
        builder.HasIndex(job => new { job.EmployeeId, job.StartDate }).HasDatabaseName("IX_EmployeeWorkExperience_EmployeeId_StartDate");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(job => job.EmployeeId)
            .HasConstraintName("FK_EmployeeWorkExperience_Employee")
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>Maps hr.EmployeeQualification.</summary>
internal sealed class EmployeeQualificationConfiguration : IEntityTypeConfiguration<EmployeeQualification>
{
    public void Configure(EntityTypeBuilder<EmployeeQualification> builder)
    {
        builder.ToTable("EmployeeQualification", "hr");
        builder.HasKey(qualification => qualification.Id).HasName("PK_EmployeeQualification");
        builder.Property(qualification => qualification.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(qualification => qualification.Type).HasTextConversion(QualificationTypeText.Map);
        builder.Property(qualification => qualification.Name).HasMaxLength(EmployeeQualification.NameMaxLength);
        builder.Property(qualification => qualification.Institution).HasMaxLength(EmployeeQualification.InstitutionMaxLength);
        builder.Property(qualification => qualification.FieldOfStudy).HasMaxLength(EmployeeQualification.FieldOfStudyMaxLength);
        builder.Property(qualification => qualification.YearCompleted).HasColumnType("smallint");
        builder.Property(qualification => qualification.Grade).HasMaxLength(EmployeeQualification.GradeMaxLength);
        builder.HasIndex(qualification => qualification.EmployeeId).HasDatabaseName("IX_EmployeeQualification_EmployeeId");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(qualification => qualification.EmployeeId)
            .HasConstraintName("FK_EmployeeQualification_Employee")
            .OnDelete(DeleteBehavior.Cascade);
    }
}
