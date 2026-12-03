using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Performance;

namespace Apex.Hrms.Application.Tests.Fakes;

internal sealed class FakeAnnouncementFileStorage : IAnnouncementFileStorage
{
    public Dictionary<string, byte[]> Files { get; } = [];

    public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken)
    {
        Assert.True(KpiAttachment.IsValidStorageKey(key));
        Assert.True(Files.TryAdd(key, content), "A file was stored twice under one key.");
        return Task.CompletedTask;
    }

    public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken) =>
        Task.FromResult<Stream?>(Files.TryGetValue(key, out var content) ? new MemoryStream(content, writable: false) : null);

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        Files.Remove(key);
        return Task.CompletedTask;
    }
}
