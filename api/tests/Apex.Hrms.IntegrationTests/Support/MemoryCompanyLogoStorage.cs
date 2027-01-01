using Apex.Hrms.Application.Abstractions;

namespace Apex.Hrms.IntegrationTests.Support;

/// <summary>
/// The company logo storage of the handler tests: the API host registers a folder, the handlers here get this in-memory stand-in, so deleting a
/// company (which removes the logo file after its commit) works without touching the disk. A test that checks the files replaces it.
/// </summary>
internal sealed class MemoryCompanyLogoStorage : ICompanyLogoStorage
{
    private readonly Dictionary<string, byte[]> files = [];

    public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken)
    {
        lock (files)
        {
            files.Add(key, content);
        }

        return Task.CompletedTask;
    }

    public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken)
    {
        lock (files)
        {
            return Task.FromResult<Stream?>(files.TryGetValue(key, out var bytes) ? new MemoryStream(bytes) : null);
        }
    }

    public Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        lock (files)
        {
            files.Remove(key);
        }

        return Task.CompletedTask;
    }
}
