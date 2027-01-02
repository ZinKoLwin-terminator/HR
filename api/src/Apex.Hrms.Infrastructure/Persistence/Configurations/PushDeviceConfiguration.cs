using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Apex.Hrms.Infrastructure.Persistence.Configurations;

/// <summary>app.PushDevice: a phone that receives push notifications. Plain storage, with no rules of its own.</summary>
internal sealed class PushDeviceRow
{
    public int Id { get; set; }

    public int UserId { get; set; }

    public string DeviceId { get; set; } = string.Empty;

    public string Platform { get; set; } = string.Empty;

    public string Token { get; set; } = string.Empty;

    public DateTime UpdatedAtUtc { get; set; }
}

internal sealed class PushDeviceConfiguration : IEntityTypeConfiguration<PushDeviceRow>
{
    public void Configure(EntityTypeBuilder<PushDeviceRow> builder)
    {
        builder.ToTable("PushDevice", "app");
        builder.HasKey(device => device.Id).HasName("PK_PushDevice");
        builder.Property(device => device.DeviceId).HasMaxLength(100);
        builder.Property(device => device.Platform).HasMaxLength(10).IsUnicode(false);
        builder.Property(device => device.Token).HasMaxLength(512);
        builder.Property(device => device.UpdatedAtUtc).HasColumnType("datetime2(3)");
        builder.HasIndex(device => device.DeviceId).IsUnique().HasDatabaseName("UQ_PushDevice_DeviceId");
        builder.HasIndex(device => device.Token).IsUnique().HasDatabaseName("UQ_PushDevice_Token");
        builder.HasIndex(device => device.UserId).HasDatabaseName("IX_PushDevice_UserId");
    }
}
