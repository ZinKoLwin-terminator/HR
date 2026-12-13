using Apex.Hrms.Application.Abstractions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Apex.Hrms.Infrastructure.Evidence;

/// <summary>
/// Keeps employee profile photos in their own local folder, with exactly the rules of <see cref="LocalEvidenceStorage"/> (which it
/// delegates to): <c>&lt;key&gt;.bin</c>, keys checked before any path is built, never overwritten, content never logged. The photos are
/// personal data: keep the folder outside the published folder and any web root, restrict it to the API's account and back it up with
/// the database.
/// </summary>
internal sealed class LocalEmployeePhotoStorage(string folder) : IEmployeePhotoStorage
{
    private readonly LocalEvidenceStorage files = new(folder);

    public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken) => files.SaveAsync(key, content, cancellationToken);

    public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken) => files.OpenReadAsync(key, cancellationToken);

    public Task DeleteAsync(string key, CancellationToken cancellationToken) => files.DeleteAsync(key, cancellationToken);
}

/// <summary>
/// Registers the employee photo folder: <c>Employee:PhotoFolder</c> (a relative path starts at the content root), or
/// <c>App_Data/employee-photos</c> under it. It must not be the KPI evidence, grievance or announcement folder.
/// </summary>
public static class EmployeePhotoStorageExtensions
{
    public const string FolderKey = "Employee:PhotoFolder";

    public const string DefaultFolder = "App_Data/employee-photos";

    public static string ResolveFolder(IConfiguration configuration, string contentRootPath) =>
        EvidenceStorageExtensions.ResolveFolder(configuration, FolderKey, DefaultFolder, contentRootPath);

    /// <exception cref="InvalidOperationException">The folder is the KPI evidence, grievance or announcement folder.</exception>
    public static IServiceCollection AddEmployeePhotoStorage(this IServiceCollection services, IConfiguration configuration, string contentRootPath)
    {
        var folder = ResolveFolder(configuration, contentRootPath);
        string[] others =
        [
            EvidenceStorageExtensions.ResolveFolder(configuration, contentRootPath),
            GrievanceFileStorageExtensions.ResolveFolder(configuration, contentRootPath),
            AnnouncementFileStorageExtensions.ResolveFolder(configuration, contentRootPath),
        ];
        if (others.Any(other => string.Equals(
                Path.TrimEndingDirectorySeparator(folder),
                Path.TrimEndingDirectorySeparator(other),
                StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException(
                $"{FolderKey} must be a folder of its own, not the KPI evidence, grievance or announcement folder.");
        }

        services.Replace(ServiceDescriptor.Singleton<IEmployeePhotoStorage>(_ => new LocalEmployeePhotoStorage(folder)));
        return services;
    }
}
