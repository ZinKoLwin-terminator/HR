using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Performance;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Apex.Hrms.Infrastructure.Persistence.Configurations;

/// <summary>Maps ann.Announcement. Its audience is always loaded with it.</summary>
internal sealed class AnnouncementConfiguration : IEntityTypeConfiguration<Announcement>
{
    public void Configure(EntityTypeBuilder<Announcement> builder)
    {
        builder.ToTable("Announcement", "ann");
        builder.HasKey(announcement => announcement.Id).HasName("PK_Announcement");
        builder.Property(announcement => announcement.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(announcement => announcement.Title).HasMaxLength(Announcement.TitleMaxLength);
        builder.Property(announcement => announcement.Summary).HasMaxLength(Announcement.SummaryMaxLength);
        builder.Property(announcement => announcement.Body);
        builder.Property(announcement => announcement.Category).HasTextConversion(AnnouncementCategoryText.Map);
        builder.Property(announcement => announcement.Priority).HasTextConversion(AnnouncementPriorityText.Map);
        builder.Property(announcement => announcement.Status).HasTextConversion(AnnouncementStatusText.Map);
        builder.Property(announcement => announcement.PublishAtUtc).HasColumnType("datetime2(3)");
        builder.Property(announcement => announcement.ExpiresAtUtc).HasColumnType("datetime2(3)");
        builder.Property(announcement => announcement.PublishedByName).HasMaxLength(Announcement.PublisherNameMaxLength);
        builder.HasIndex(announcement => new { announcement.Status, announcement.PublishAtUtc })
            .IsDescending(false, true)
            .HasDatabaseName("IX_Announcement_Status_PublishAtUtc");
        builder.HasMany(announcement => announcement.Audience).WithOne()
            .HasForeignKey(target => target.AnnouncementId)
            .HasConstraintName("FK_Audience_Announcement")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(announcement => announcement.Audience).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

internal sealed class AnnouncementAudienceConfiguration : IEntityTypeConfiguration<AnnouncementAudience>
{
    public void Configure(EntityTypeBuilder<AnnouncementAudience> builder)
    {
        builder.ToTable("Audience", "ann");
        builder.HasKey(target => target.Id).HasName("PK_Audience");
        builder.Property(target => target.Id).UseIdentityColumn();
        builder.Ignore(target => target.Target);
        builder.HasIndex(target => target.CompanyId).HasDatabaseName("IX_Audience_CompanyId");
        builder.HasIndex(target => target.BranchId).HasDatabaseName("IX_Audience_BranchId");
        builder.HasIndex(target => target.DepartmentId).HasDatabaseName("IX_Audience_DepartmentId");
        builder.HasIndex(target => target.EmployeeId).HasDatabaseName("IX_Audience_EmployeeId");
        builder.HasOne<Company>().WithMany().HasForeignKey(target => target.CompanyId)
            .HasConstraintName("FK_Audience_Company").OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<Branch>().WithMany().HasForeignKey(target => target.BranchId)
            .HasConstraintName("FK_Audience_Branch").OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<Department>().WithMany().HasForeignKey(target => target.DepartmentId)
            .HasConstraintName("FK_Audience_Department").OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<Employee>().WithMany().HasForeignKey(target => target.EmployeeId)
            .HasConstraintName("FK_Audience_Employee").OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>Maps ann.Receipt. The foreign key to sec.AppUser stays in the SSDT project (a user's receipts go with the user).</summary>
internal sealed class AnnouncementReceiptConfiguration : IEntityTypeConfiguration<AnnouncementReceipt>
{
    public void Configure(EntityTypeBuilder<AnnouncementReceipt> builder)
    {
        builder.ToTable("Receipt", "ann");
        builder.HasKey(receipt => receipt.Id).HasName("PK_Receipt");
        builder.Property(receipt => receipt.Id).UseIdentityColumn();
        builder.Property(receipt => receipt.ReadAtUtc).HasColumnType("datetime2(3)");
        builder.Property(receipt => receipt.AcknowledgedAtUtc).HasColumnType("datetime2(3)");
        builder.HasIndex(receipt => new { receipt.AnnouncementId, receipt.UserId })
            .IsUnique()
            .HasDatabaseName("UQ_Receipt_AnnouncementId_UserId");
        builder.HasIndex(receipt => receipt.UserId).HasDatabaseName("IX_Receipt_UserId");
        builder.HasOne<Announcement>().WithMany()
            .HasForeignKey(receipt => receipt.AnnouncementId)
            .HasConstraintName("FK_Receipt_Announcement")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

internal sealed class AnnouncementAttachmentConfiguration : IEntityTypeConfiguration<AnnouncementAttachment>
{
    public void Configure(EntityTypeBuilder<AnnouncementAttachment> builder)
    {
        builder.ToTable("Attachment", "ann");
        builder.HasKey(file => file.Id).HasName("PK_Attachment");
        builder.Property(file => file.Id).UseIdentityColumn();
        builder.Property(file => file.FileName).HasMaxLength(KpiAttachment.FileNameMaxLength);
        builder.Property(file => file.ContentType).HasMaxLength(KpiAttachment.ContentTypeMaxLength).IsUnicode(false);
        builder.Property(file => file.StorageKey).HasColumnType("char(32)");
        builder.Property(file => file.Sha256).HasColumnType("binary(32)");
        builder.Property(file => file.UploadedAtUtc).HasColumnType("datetime2(3)");
        builder.HasIndex(file => file.StorageKey).IsUnique().HasDatabaseName("UQ_Attachment_StorageKey");
        builder.HasIndex(file => file.AnnouncementId).HasDatabaseName("IX_Attachment_AnnouncementId");
        builder.HasOne<Announcement>().WithMany()
            .HasForeignKey(file => file.AnnouncementId)
            .HasConstraintName("FK_Attachment_Announcement")
            .OnDelete(DeleteBehavior.Cascade);
    }
}
