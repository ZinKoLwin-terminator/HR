using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Infrastructure.Evidence;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>The employee photo folder: its default, its own folder apart from the other file stores, and the storage rules it inherits.</summary>
public sealed class EmployeePhotoStorageTests : IDisposable
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "hrms-photo-tests-" + Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        if (Directory.Exists(root))
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static IConfiguration Configuration(Dictionary<string, string?> values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values).Build();

    [Theory]
    [InlineData("Kpi:EvidenceFolder")]
    [InlineData("Grievance:FileFolder")]
    [InlineData("Announcement:FileFolder")]
    public void The_folder_is_never_shared_with_another_file_store(string other)
    {
        var configuration = Configuration(new() { [other] = "shared", ["Employee:PhotoFolder"] = "shared" });

        Assert.Throws<InvalidOperationException>(() => new ServiceCollection().AddEmployeePhotoStorage(configuration, Path.GetTempPath()));
    }

    [Fact]
    public void The_folder_defaults_to_app_data_under_the_content_root()
    {
        var folder = EmployeePhotoStorageExtensions.ResolveFolder(Configuration([]), root);

        Assert.Equal(Path.GetFullPath(Path.Combine(root, "App_Data", "employee-photos")), folder);
    }

    [Fact]
    public async Task A_photo_is_saved_read_back_and_deleted_in_the_configured_folder_and_a_bad_key_is_refused()
    {
        var folder = Path.Combine(root, "photos");
        using var provider = new ServiceCollection()
            .AddEmployeePhotoStorage(Configuration(new() { ["Employee:PhotoFolder"] = folder }), root)
            .BuildServiceProvider();
        var storage = provider.GetRequiredService<IEmployeePhotoStorage>();
        var key = IEvidenceStorage.NewKey();
        byte[] content = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];

        await storage.SaveAsync(key, content, default);
        await using (var stream = await storage.OpenReadAsync(key, default))
        {
            using var copy = new MemoryStream();
            await stream!.CopyToAsync(copy);
            Assert.Equal(content, copy.ToArray());
        }

        Assert.Single(Directory.GetFiles(folder));
        await storage.DeleteAsync(key, default);
        Assert.Null(await storage.OpenReadAsync(key, default));
        await Assert.ThrowsAsync<ArgumentException>(() => storage.SaveAsync("../escape", content, default));
    }

    [Fact]
    public async Task A_file_being_read_can_still_be_deleted_and_the_reader_gets_all_of_it()
    {
        // LocalEvidenceStorage (shared by every file store) opens for reading with FileShare.Delete.
        var storage = new LocalEvidenceStorage(Path.Combine(root, "shared"));
        var key = IEvidenceStorage.NewKey();
        var content = new byte[64 * 1024];
        new Random(7).NextBytes(content);
        await storage.SaveAsync(key, content, default);

        using var copy = new MemoryStream();
        await using (var reading = await storage.OpenReadAsync(key, default))
        {
            var head = new byte[1024];
            await reading!.ReadExactlyAsync(head);
            await storage.DeleteAsync(key, default);
            copy.Write(head);
            await reading.CopyToAsync(copy);
        }

        Assert.Equal(content, copy.ToArray());
        Assert.Null(await storage.OpenReadAsync(key, default));
    }
}
