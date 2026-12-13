using System.Buffers;
using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Performance;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Application.Employees.Photos;

/// <summary>
/// The profile photo of an employee: uploaded as a file, kept in <see cref="IEmployeePhotoStorage"/> under a server key, and referenced
/// from <c>hr.Employee.PhotoUrl</c> by the address that serves it (<see cref="EmployeePhotoUrl"/>). Only these use cases change
/// <c>PhotoUrl</c> (create, PUT and the Excel import ignore it). Every operation loads the employee inside the caller's access scope,
/// exactly as <c>GET</c>/<c>PUT /api/employees/{id}</c> do: outside it the employee does not exist.
/// </summary>
public interface IEmployeePhotoHandler
{
    /// <summary>The employee exists in the caller's scope (404 otherwise). Called before a byte of the upload is read.</summary>
    Task<Result> PrecheckUploadAsync(int employeeId, CancellationToken cancellationToken);

    /// <summary>Stores the picture and points the employee's photo at it (row version required, 409 when stale).</summary>
    Task<Result<EmployeeDto>> UploadAsync(int employeeId, EvidenceUploadRequest upload, CancellationToken cancellationToken);

    /// <summary>Removes the photo (row version required). An employee without a photo is returned unchanged.</summary>
    Task<Result<EmployeeDto>> RemoveAsync(int employeeId, string? rowVersion, CancellationToken cancellationToken);

    /// <summary>The current photo under <paramref name="key"/>; 404 when the key is not the employee's current photo.</summary>
    Task<Result<EmployeePhotoFile>> OpenAsync(int employeeId, string key, CancellationToken cancellationToken);
}

/// <summary>A stored photo: its content type (detected from the bytes, <c>image/png</c> or <c>image/jpeg</c>) and its content.</summary>
public sealed record EmployeePhotoFile(string ContentType, byte[] Content);

/// <summary>
/// The address an uploaded photo is stored as in <c>PhotoUrl</c>: <c>/api/employees/{id}/photo/{key}</c>, where the key is the storage
/// key (32 lower-case hex characters). Only the photo use cases write <c>PhotoUrl</c>, so such a value names a file this employee
/// uploaded. Any other value (for example one left from before the upload existed) is not managed here: it is never opened or deleted.
/// </summary>
public static class EmployeePhotoUrl
{
    public static string For(int employeeId, string key) =>
        string.Create(CultureInfo.InvariantCulture, $"/api/employees/{employeeId}/photo/{key}");

    /// <summary>The storage key when <paramref name="photoUrl"/> is exactly a managed photo address of this employee, otherwise null.</summary>
    public static string? KeyOf(int employeeId, string? photoUrl)
    {
        var prefix = string.Create(CultureInfo.InvariantCulture, $"/api/employees/{employeeId}/photo/");
        if (photoUrl is null || !photoUrl.StartsWith(prefix, StringComparison.Ordinal))
        {
            return null;
        }

        var key = photoUrl[prefix.Length..];
        return KpiAttachment.IsValidStorageKey(key) ? key : null;
    }
}

/// <summary>
/// The photo use cases. The file is saved before the row changes and discarded when the change is not committed; the previous managed
/// file is removed only after the commit (best effort, see <see cref="EmployeePhotoFiles"/>). Content and client file names are never logged.
/// </summary>
internal sealed class EmployeePhotoHandler(
    EntityLoader<Employee> loader,
    IRepository<Employee> repository,
    IEmployeePhotoStorage storage,
    EmployeePhotoFiles files,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork,
    EmployeeMapping mapper) : IEmployeePhotoHandler
{
    private const string PhotoNotFound = "The photo was not found.";

    public async Task<Result> PrecheckUploadAsync(int employeeId, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(employeeId, cancellationToken);
        return loaded.IsFailure ? Result.Failure(loaded.Error) : Result.Success();
    }

    public async Task<Result<EmployeeDto>> UploadAsync(int employeeId, EvidenceUploadRequest upload, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(upload);
        var inspected = EmployeePhoto.Inspect(upload.Content);
        if (inspected.IsFailure)
        {
            return Result.Failure<EmployeeDto>(inspected.Error);
        }

        var loaded = await loader.LoadForChangeAsync(employeeId, upload.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<EmployeeDto>(loaded.Error);
        }

        var employee = loaded.Value;
        var previousKey = EmployeePhotoUrl.KeyOf(employeeId, employee.PhotoUrl);
        var key = IEvidenceStorage.NewKey();
        var committed = false;
        try
        {
            await storage.SaveAsync(key, upload.Content, cancellationToken);
            var changed = employee.ChangePhoto(EmployeePhotoUrl.For(employeeId, key));
            if (changed.IsFailure)
            {
                return Result.Failure<EmployeeDto>(changed.Error);
            }

            activity.Record(mapper.ActivityCategory, ActivityMessages.PhotoChanged(mapper.Label, mapper.ActivitySubject(employee)));
            var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<EmployeeDto>(saved.Error);
            }

            committed = true;
        }
        finally
        {
            if (!committed)
            {
                await files.DiscardAsync(key, employeeId);
            }
        }

        if (previousKey is not null)
        {
            await files.DiscardAsync(previousKey, employeeId);
        }

        return Result.Success(mapper.ToDto(employee));
    }

    public async Task<Result<EmployeeDto>> RemoveAsync(int employeeId, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<EmployeeDto>(expected.Error);
        }

        var loaded = await loader.LoadAsync(employeeId, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<EmployeeDto>(loaded.Error);
        }

        // Nothing to remove: the same answer whatever row version came (a repeated remove is not a conflict).
        var employee = loaded.Value;
        if (employee.PhotoUrl is null)
        {
            return Result.Success(mapper.ToDto(employee));
        }

        if (!employee.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<EmployeeDto>(RowVersionToken.Stale);
        }

        repository.ExpectRowVersion(employee, expected.Value);
        var previousKey = EmployeePhotoUrl.KeyOf(employeeId, employee.PhotoUrl);
        var changed = employee.ChangePhoto(null);
        if (changed.IsFailure)
        {
            return Result.Failure<EmployeeDto>(changed.Error);
        }

        activity.Record(mapper.ActivityCategory, ActivityMessages.PhotoRemoved(mapper.Label, mapper.ActivitySubject(employee)));
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<EmployeeDto>(saved.Error);
        }

        if (previousKey is not null)
        {
            await files.DiscardAsync(previousKey, employeeId);
        }

        return Result.Success(mapper.ToDto(employee));
    }

    public async Task<Result<EmployeePhotoFile>> OpenAsync(int employeeId, string key, CancellationToken cancellationToken)
    {
        if (!KpiAttachment.IsValidStorageKey(key))
        {
            return Result.Failure<EmployeePhotoFile>(AppError.NotFound(PhotoNotFound));
        }

        var loaded = await loader.LoadAsync(employeeId, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<EmployeePhotoFile>(loaded.Error);
        }

        if (EmployeePhotoUrl.KeyOf(employeeId, loaded.Value.PhotoUrl) != key)
        {
            return Result.Failure<EmployeePhotoFile>(AppError.NotFound(PhotoNotFound));
        }

        var content = await files.ReadAsync(key, cancellationToken);
        var contentType = content is null ? null : EmployeePhoto.ContentTypeOf(content);
        if (content is null || contentType is null)
        {
            files.ReportUnavailable(employeeId);
            return Result.Failure<EmployeePhotoFile>(AppError.NotFound("The photo of this employee is not available."));
        }

        return Result.Success(new EmployeePhotoFile(contentType, content));
    }
}

/// <summary>
/// The stored photo files, shared by the photo use cases and the employee delete: reading a photo (bounded) and removing a file that is
/// no longer referenced (best effort: a failure is logged with the employee id only and leaves an orphan file, never a broken photo).
/// </summary>
internal sealed partial class EmployeePhotoFiles(IEmployeePhotoStorage storage, ILogger<EmployeePhotoFiles> logger)
{
    /// <summary>
    /// The stored bytes, or null when the file is missing or larger than a photo can be. A file whose length is known is refused without
    /// reading; otherwise it is read into a pooled working buffer of the limit plus one byte (cleared before it goes back to the pool,
    /// because it held a person's photo) and copied once into an array of the exact size.
    /// </summary>
    public async Task<byte[]?> ReadAsync(string key, CancellationToken cancellationToken)
    {
        var stream = await storage.OpenReadAsync(key, cancellationToken);
        if (stream is null)
        {
            return null;
        }

        await using (stream)
        {
            if (stream.CanSeek && stream.Length > EmployeePhoto.MaxBytes)
            {
                return null;
            }

            const int limit = (int)EmployeePhoto.MaxBytes + 1;
            var buffer = ArrayPool<byte>.Shared.Rent(limit);
            var filled = 0;
            try
            {
                int read;
                while (filled < limit && (read = await stream.ReadAsync(buffer.AsMemory(filled, limit - filled), cancellationToken)) > 0)
                {
                    filled += read;
                }

                return filled > EmployeePhoto.MaxBytes ? null : buffer.AsSpan(0, filled).ToArray();
            }
            finally
            {
                buffer.AsSpan(0, filled).Clear();
                ArrayPool<byte>.Shared.Return(buffer);
            }
        }
    }

    /// <summary>Removes a stored photo that is no longer (or was never) referenced. Never throws for a storage failure.</summary>
    public async Task DiscardAsync(string key, int employeeId)
    {
        try
        {
            await storage.DeleteAsync(key, CancellationToken.None);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            LogDiscardFailed(employeeId);
        }
    }

    public void ReportUnavailable(int employeeId) => LogPhotoUnavailable(employeeId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "A photo file of employee {EmployeeId} could not be removed from storage.")]
    private partial void LogDiscardFailed(int employeeId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "The stored photo of employee {EmployeeId} is missing or is not a PNG or JPEG picture.")]
    private partial void LogPhotoUnavailable(int employeeId);
}

/// <summary>
/// <c>DELETE /api/employees/{id}</c>: the generic delete (scope, row version, references, activity), then, after the commit, the
/// employee's managed photo file is removed (best effort). The photo address is read from the same tracked row the delete checks.
/// </summary>
internal sealed class EmployeeDeleteHandler(
    EntityLoader<Employee> loader,
    DeleteHandler<Employee, EmployeeDto> delete,
    EmployeePhotoFiles files) : IDeleteHandler<EmployeeDto>
{
    public async Task<Result> HandleAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var loaded = await loader.LoadAsync(id, cancellationToken);
        var photoKey = loaded.IsSuccess ? EmployeePhotoUrl.KeyOf(id, loaded.Value.PhotoUrl) : null;

        var deleted = await delete.HandleAsync(id, rowVersion, cancellationToken);
        if (deleted.IsSuccess && photoKey is not null)
        {
            await files.DiscardAsync(photoKey, id);
        }

        return deleted;
    }
}
