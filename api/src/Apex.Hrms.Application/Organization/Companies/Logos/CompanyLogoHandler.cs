using System.Buffers;
using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Performance;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Application.Organization.Companies.Logos;

/// <summary>
/// The logo of a company: uploaded as a file, kept in <see cref="ICompanyLogoStorage"/> under a server key, and referenced from
/// <c>org.Company.LogoUrl</c> by the address that serves it (<see cref="CompanyLogoUrl"/>). Only these use cases change
/// <c>LogoUrl</c> (create and PUT ignore it). Every operation loads the company exactly as <c>GET</c>/<c>PUT /api/companies/{id}</c> do.
/// </summary>
public interface ICompanyLogoHandler
{
    /// <summary>The company exists (404 otherwise). Called before a byte of the upload is read.</summary>
    Task<Result> PrecheckUploadAsync(int companyId, CancellationToken cancellationToken);

    /// <summary>Stores the picture and points the company's logo at it (row version required, 409 when stale).</summary>
    Task<Result<CompanyDto>> UploadAsync(int companyId, EvidenceUploadRequest upload, CancellationToken cancellationToken);

    /// <summary>Removes the logo (row version required). A company without a logo is returned unchanged.</summary>
    Task<Result<CompanyDto>> RemoveAsync(int companyId, string? rowVersion, CancellationToken cancellationToken);

    /// <summary>The current logo under <paramref name="key"/>; 404 when the key is not the company's current logo.</summary>
    Task<Result<CompanyLogoFile>> OpenAsync(int companyId, string key, CancellationToken cancellationToken);
}

/// <summary>A stored logo: its content type (detected from the bytes, <c>image/png</c> or <c>image/jpeg</c>) and its content.</summary>
public sealed record CompanyLogoFile(string ContentType, byte[] Content);

/// <summary>
/// The address an uploaded logo is stored as in <c>LogoUrl</c>: <c>/api/companies/{id}/logo/{key}</c>, where the key is the storage key
/// (32 lower-case hex characters). Any other value is not managed here: it is never opened or deleted.
/// </summary>
public static class CompanyLogoUrl
{
    public static string For(int companyId, string key) =>
        string.Create(CultureInfo.InvariantCulture, $"/api/companies/{companyId}/logo/{key}");

    /// <summary>The storage key when <paramref name="logoUrl"/> is exactly a managed logo address of this company, otherwise null.</summary>
    public static string? KeyOf(int companyId, string? logoUrl)
    {
        var prefix = string.Create(CultureInfo.InvariantCulture, $"/api/companies/{companyId}/logo/");
        if (logoUrl is null || !logoUrl.StartsWith(prefix, StringComparison.Ordinal))
        {
            return null;
        }

        var key = logoUrl[prefix.Length..];
        return KpiAttachment.IsValidStorageKey(key) ? key : null;
    }
}

/// <summary>
/// The logo use cases. The file is saved before the row changes and discarded when the change is not committed; the previous managed
/// file is removed only after the commit (best effort). Content and client file names are never logged.
/// </summary>
internal sealed class CompanyLogoHandler(
    EntityLoader<Company> loader,
    IRepository<Company> repository,
    ICompanyLogoStorage storage,
    CompanyLogoFiles files,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    CompanyMapping mapper) : ICompanyLogoHandler
{
    private const string LogoNotFound = "The logo was not found.";

    public async Task<Result> PrecheckUploadAsync(int companyId, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(companyId, cancellationToken);
        return loaded.IsFailure ? Result.Failure(loaded.Error) : Result.Success();
    }

    public async Task<Result<CompanyDto>> UploadAsync(int companyId, EvidenceUploadRequest upload, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(upload);
        var inspected = CompanyLogo.Inspect(upload.Content);
        if (inspected.IsFailure)
        {
            return Result.Failure<CompanyDto>(inspected.Error);
        }

        var loaded = await loader.LoadForChangeAsync(companyId, upload.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<CompanyDto>(loaded.Error);
        }

        var company = loaded.Value;
        var previousKey = CompanyLogoUrl.KeyOf(companyId, company.LogoUrl);
        var key = IEvidenceStorage.NewKey();
        var committed = false;
        try
        {
            await storage.SaveAsync(key, upload.Content, cancellationToken);
            var changed = company.ChangeLogo(CompanyLogoUrl.For(companyId, key));
            if (changed.IsFailure)
            {
                return Result.Failure<CompanyDto>(changed.Error);
            }

            activity.Record(mapper.ActivityCategory, ActivityMessages.LogoChanged(mapper.Label, mapper.Describe(company)));
            var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<CompanyDto>(saved.Error);
            }

            committed = true;
        }
        finally
        {
            if (!committed)
            {
                await files.DiscardAsync(key, companyId);
            }
        }

        if (previousKey is not null)
        {
            await files.DiscardAsync(previousKey, companyId);
        }

        return Result.Success(mapper.ToDto(company));
    }

    public async Task<Result<CompanyDto>> RemoveAsync(int companyId, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<CompanyDto>(expected.Error);
        }

        var loaded = await loader.LoadAsync(companyId, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<CompanyDto>(loaded.Error);
        }

        // Nothing to remove: the same answer whatever row version came (a repeated remove is not a conflict).
        var company = loaded.Value;
        if (company.LogoUrl is null)
        {
            return Result.Success(mapper.ToDto(company));
        }

        if (!company.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<CompanyDto>(RowVersionToken.Stale);
        }

        repository.ExpectRowVersion(company, expected.Value);
        var previousKey = CompanyLogoUrl.KeyOf(companyId, company.LogoUrl);
        var changed = company.ChangeLogo(null);
        if (changed.IsFailure)
        {
            return Result.Failure<CompanyDto>(changed.Error);
        }

        activity.Record(mapper.ActivityCategory, ActivityMessages.LogoRemoved(mapper.Label, mapper.Describe(company)));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<CompanyDto>(saved.Error);
        }

        if (previousKey is not null)
        {
            await files.DiscardAsync(previousKey, companyId);
        }

        return Result.Success(mapper.ToDto(company));
    }

    public async Task<Result<CompanyLogoFile>> OpenAsync(int companyId, string key, CancellationToken cancellationToken)
    {
        if (!KpiAttachment.IsValidStorageKey(key))
        {
            return Result.Failure<CompanyLogoFile>(AppError.NotFound(LogoNotFound));
        }

        var loaded = await loader.LoadAsync(companyId, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<CompanyLogoFile>(loaded.Error);
        }

        if (CompanyLogoUrl.KeyOf(companyId, loaded.Value.LogoUrl) != key)
        {
            return Result.Failure<CompanyLogoFile>(AppError.NotFound(LogoNotFound));
        }

        var content = await files.ReadAsync(key, cancellationToken);
        var contentType = content is null ? null : CompanyLogo.ContentTypeOf(content);
        if (content is null || contentType is null)
        {
            files.ReportUnavailable(companyId);
            return Result.Failure<CompanyLogoFile>(AppError.NotFound("The logo of this company is not available."));
        }

        return Result.Success(new CompanyLogoFile(contentType, content));
    }
}

/// <summary>
/// The stored logo files, shared by the logo use cases and the company delete: reading a logo (bounded) and removing a file that is no
/// longer referenced (best effort: a failure is logged with the company id only and leaves an orphan file, never a broken logo).
/// </summary>
internal sealed partial class CompanyLogoFiles(ICompanyLogoStorage storage, ILogger<CompanyLogoFiles> logger)
{
    /// <summary>The stored bytes, or null when the file is missing or larger than a logo can be.</summary>
    public async Task<byte[]?> ReadAsync(string key, CancellationToken cancellationToken)
    {
        var stream = await storage.OpenReadAsync(key, cancellationToken);
        if (stream is null)
        {
            return null;
        }

        await using (stream)
        {
            if (stream.CanSeek && stream.Length > CompanyLogo.MaxBytes)
            {
                return null;
            }

            const int limit = (int)CompanyLogo.MaxBytes + 1;
            var buffer = ArrayPool<byte>.Shared.Rent(limit);
            var filled = 0;
            try
            {
                int read;
                while (filled < limit && (read = await stream.ReadAsync(buffer.AsMemory(filled, limit - filled), cancellationToken)) > 0)
                {
                    filled += read;
                }

                return filled > CompanyLogo.MaxBytes ? null : buffer.AsSpan(0, filled).ToArray();
            }
            finally
            {
                ArrayPool<byte>.Shared.Return(buffer);
            }
        }
    }

    /// <summary>Removes a stored logo that is no longer (or was never) referenced. Never throws for a storage failure.</summary>
    public async Task DiscardAsync(string key, int companyId)
    {
        try
        {
            await storage.DeleteAsync(key, CancellationToken.None);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            LogDiscardFailed(companyId);
        }
    }

    public void ReportUnavailable(int companyId) => LogLogoUnavailable(companyId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "A logo file of company {CompanyId} could not be removed from storage.")]
    private partial void LogDiscardFailed(int companyId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "The stored logo of company {CompanyId} is missing or is not a PNG or JPEG picture.")]
    private partial void LogLogoUnavailable(int companyId);
}

/// <summary>
/// <c>DELETE /api/companies/{id}</c>: the generic delete (row version, references, activity), then, after the commit, the company's
/// managed logo file is removed (best effort).
/// </summary>
internal sealed class CompanyDeleteHandler(
    EntityLoader<Company> loader,
    DeleteHandler<Company, CompanyDto> delete,
    CompanyLogoFiles files) : IDeleteHandler<CompanyDto>
{
    public async Task<Result> HandleAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        var logoKey = loaded.IsSuccess ? CompanyLogoUrl.KeyOf(id, loaded.Value.LogoUrl) : null;

        var deleted = await delete.HandleAsync(id, rowVersion, cancellationToken);
        if (deleted.IsSuccess && logoKey is not null)
        {
            await files.DiscardAsync(logoKey, id);
        }

        return deleted;
    }
}
