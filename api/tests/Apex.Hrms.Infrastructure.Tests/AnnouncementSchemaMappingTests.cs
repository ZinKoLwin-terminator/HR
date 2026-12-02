using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Infrastructure.Evidence;
using Apex.Hrms.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>The announcement part of the EF model against the ann tables, and the folder rule of its files. No connection is opened.</summary>
public sealed class AnnouncementSchemaMappingTests : IDisposable
{
    private readonly HrmsDbContext context = new(
        new DbContextOptionsBuilder<HrmsDbContext>()
            .UseSqlServer("Server=.;Database=HR;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
            .Options);

    public void Dispose() => context.Dispose();

    [Theory]
    [InlineData(typeof(Announcement), "Announcement")]
    [InlineData(typeof(AnnouncementAudience), "Audience")]
    [InlineData(typeof(AnnouncementReceipt), "Receipt")]
    [InlineData(typeof(AnnouncementAttachment), "Attachment")]
    public void Tables_map_to_the_ann_schema(Type entity, string table)
    {
        var type = context.Model.FindEntityType(entity)!;

        Assert.Equal("ann", type.GetSchema());
        Assert.Equal(table, type.GetTableName());
        foreach (var property in type.GetProperties().Where(property => property.ClrType == typeof(DateTime) || property.ClrType == typeof(DateTime?)))
        {
            Assert.Equal("datetime2(3)", property.GetColumnType());
        }
    }

    [Fact]
    public void Texts_have_the_lengths_of_the_table()
    {
        var type = context.Model.FindEntityType(typeof(Announcement))!;

        Assert.Equal(120, type.FindProperty("Title")!.GetMaxLength());
        Assert.Equal(300, type.FindProperty("Summary")!.GetMaxLength());
        Assert.Equal("nvarchar(max)", type.FindProperty("Body")!.GetColumnType());
        Assert.Equal("varchar(30)", type.FindProperty("Status")!.GetColumnType());
        Assert.True(type.FindProperty("RowVersion")!.IsConcurrencyToken);
    }

    [Theory]
    [InlineData("Kpi:EvidenceFolder")]
    [InlineData("Grievance:FileFolder")]
    public void The_folder_is_never_shared_with_confidential_files(string other)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { [other] = "shared", ["Announcement:FileFolder"] = "shared" })
            .Build();

        Assert.Throws<InvalidOperationException>(() => new ServiceCollection().AddAnnouncementFileStorage(configuration, Path.GetTempPath()));
    }
}
