using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Performance;

namespace Apex.Hrms.Application.Tests.Fakes;

/// <summary>Employee photo storage in memory. Refuses a key that is not 32 lower-case hex characters, like the real one.</summary>
internal sealed class FakeEmployeePhotoStorage : IEmployeePhotoStorage
{
    public Dictionary<string, byte[]> Files { get; } = [];

    public List<string> Deleted { get; } = [];

    public Exception? FailDeleteWith { get; set; }

    public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken)
    {
        Checked(key);
        Assert.True(Files.TryAdd(key, content), "A file was stored twice under one key.");
        return Task.CompletedTask;
    }

    public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken)
    {
        Checked(key);
        return Task.FromResult<Stream?>(Files.TryGetValue(key, out var content) ? new MemoryStream(content, writable: false) : null);
    }

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        Checked(key);
        Deleted.Add(key);
        if (FailDeleteWith is { } failure)
        {
            throw failure;
        }

        Files.Remove(key);
        return Task.CompletedTask;
    }

    private static void Checked(string key) =>
        Assert.True(KpiAttachment.IsValidStorageKey(key), "The application passed a key that is not 32 lower-case hex characters.");
}
