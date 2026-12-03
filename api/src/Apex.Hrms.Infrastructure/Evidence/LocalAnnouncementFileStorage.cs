using Apex.Hrms.Application.Abstractions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Apex.Hrms.Infrastructure.Evidence;

/// <summary>Keeps announcement files in their own local folder, with exactly the rules of <see cref="LocalEvidenceStorage"/>.</summary>
internal sealed class LocalAnnouncementFileStorage(string folder) : IAnnouncementFileStorage
{
    private readonly LocalEvidenceStorage files = new(folder);

    public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken) => files.SaveAsync(key, content, cancellationToken);

    public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken) => files.OpenReadAsync(key, cancellationToken);

    public Task DeleteAsync(string key, CancellationToken cancellationToken) => files.DeleteAsync(key, cancellationToken);
}

/// <summary>
/// Registers the announcement folder: <c>Announcement:FileFolder</c> (a relative path starts at the content root), or
/// <c>App_Data/announcement-files</c> under it. It must not be the KPI evidence or grievance folder.
/// </summary>
public static class AnnouncementFileStorageExtensions
{
    public const string FolderKey = "Announcement:FileFolder";

    public const string DefaultFolder = "App_Data/announcement-files";

    public static string ResolveFolder(IConfiguration configuration, string contentRootPath) =>
        EvidenceStorageExtensions.ResolveFolder(configuration, FolderKey, DefaultFolder, contentRootPath);

    /// <exception cref="InvalidOperationException">The folder is the KPI evidence or grievance folder.</exception>
    public static IServiceCollection AddAnnouncementFileStorage(this IServiceCollection services, IConfiguration configuration, string contentRootPath)
    {
        var folder = ResolveFolder(configuration, contentRootPath);
        string[] others =
        [
            EvidenceStorageExtensions.ResolveFolder(configuration, contentRootPath),
            GrievanceFileStorageExtensions.ResolveFolder(configuration, contentRootPath),
        ];
        if (others.Any(other => string.Equals(
                Path.TrimEndingDirectorySeparator(folder),
                Path.TrimEndingDirectorySeparator(other),
                StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException($"{FolderKey} must be a folder of its own, not the KPI evidence or grievance folder.");
        }

        services.Replace(ServiceDescriptor.Singleton<IAnnouncementFileStorage>(_ => new LocalAnnouncementFileStorage(folder)));
        return services;
    }
}
