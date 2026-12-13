using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.Photos;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.TestSupport;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.Application.Tests.Employees;

/// <summary>
/// The profile photo: uploaded under a new key and referenced by its address, the previous managed file removed only after the commit,
/// a new file discarded when the change is not committed, the row version and the access scope enforced, and served only under the
/// employee's current key with the type its bytes show.
/// </summary>
public sealed class EmployeePhotoHandlerTests : IDisposable
{
    private readonly List<IDisposable> hosts = [];

    public void Dispose() => hosts.ForEach(host => host.Dispose());

    private async Task<(TestHost Host, EmployeeDto Employee)> NewEmployeeAsync(Action<IServiceCollection>? configure = null)
    {
        var host = new TestHost(configure);
        hosts.Add(host);
        var org = await host.SeedOrgAsync();
        return (host, await host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org)));
    }

    private static IEmployeePhotoHandler Photos(TestHost host) => host.Get<IEmployeePhotoHandler>();

    private static Task<Result<EmployeeDto>> Upload(TestHost host, EmployeeDto employee, byte[] content, string? rowVersion = null) =>
        Photos(host).UploadAsync(employee.Id, new EvidenceUploadRequest(rowVersion ?? Requests.Version(employee.RowVersion), "my photo.png", content), default);

    private static string KeyOf(EmployeeDto employee) => EmployeePhotoUrl.KeyOf(employee.Id, employee.PhotoUrl)!;

    [Fact]
    public async Task An_upload_stores_the_file_under_a_new_key_and_points_the_photo_at_its_address()
    {
        var (host, employee) = await NewEmployeeAsync();
        var png = EvidenceSamples.PngImage(length: 256);

        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, png));

        var key = Assert.Single(host.Photos.Files.Keys);
        Assert.Equal($"/api/employees/{employee.Id}/photo/{key}", uploaded.PhotoUrl);
        Assert.True(Apex.Hrms.Domain.Performance.KpiAttachment.IsValidStorageKey(key));
        Assert.Equal(png, host.Photos.Files[key]);
        Assert.False(uploaded.RowVersion.AsSpan().SequenceEqual(employee.RowVersion));
        Assert.Equal(uploaded.PhotoUrl, ResultAssert.Succeeded(await host.GetEmployee(employee.Id)).PhotoUrl);
        Assert.Contains(host.ActivityLog.Entries, entry => entry.Message == $"Employee \"{employee.EmployeeCode}\" photo changed");
    }

    [Fact]
    public async Task A_new_upload_removes_the_previous_managed_file_after_the_commit()
    {
        var (host, employee) = await NewEmployeeAsync();
        var first = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        var savesBefore = host.UnitOfWork.SaveCount;

        var second = ResultAssert.Succeeded(await Upload(host, first, EvidenceSamples.JpegImage()));

        Assert.NotEqual(KeyOf(first), KeyOf(second));
        Assert.Equal([KeyOf(first)], host.Photos.Deleted);
        Assert.Equal([KeyOf(second)], host.Photos.Files.Keys);
        Assert.Equal(savesBefore + 1, host.UnitOfWork.SaveCount);
    }

    [Fact]
    public async Task A_put_cannot_point_the_photo_at_another_key_so_the_other_file_is_never_served_or_deleted()
    {
        // Security review: an editor must not be able to aim employee A's photo at another employee's (leaked) key.
        var (host, employee) = await NewEmployeeAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        var othersKey = IEvidenceStorage.NewKey();
        host.Photos.Files[othersKey] = EvidenceSamples.JpegImage();

        var put = ResultAssert.Succeeded(await host.UpdateEmployee(
            employee.Id,
            EmployeeFixtures.UpdateOf(uploaded) with { PhotoUrl = EmployeePhotoUrl.For(employee.Id, othersKey) }));
        var cleared = ResultAssert.Succeeded(await host.UpdateEmployee(employee.Id, EmployeeFixtures.UpdateOf(put) with { PhotoUrl = null }));

        Assert.Equal(uploaded.PhotoUrl, put.PhotoUrl);
        Assert.Equal(uploaded.PhotoUrl, cleared.PhotoUrl);
        ResultAssert.Failed(await Photos(host).OpenAsync(employee.Id, othersKey, default), ErrorType.NotFound);
        ResultAssert.Succeeded(await Photos(host).RemoveAsync(employee.Id, Requests.Version(cleared.RowVersion), default));
        Assert.Equal([KeyOf(uploaded)], host.Photos.Deleted);
        Assert.True(host.Photos.Files.ContainsKey(othersKey));
    }

    [Fact]
    public async Task A_new_employee_starts_without_a_photo_whatever_the_create_request_says()
    {
        var host = new TestHost();
        hosts.Add(host);
        var org = await host.SeedOrgAsync();

        var created = await host.CreateEmployeeAsync(
            EmployeeFixtures.NewEmployee(org) with { PhotoUrl = EmployeePhotoUrl.For(1, IEvidenceStorage.NewKey()) });

        Assert.Null(created.PhotoUrl);
        Assert.Null(ResultAssert.Succeeded(await host.GetEmployee(created.Id)).PhotoUrl);
    }

    [Fact]
    public async Task Deleting_an_employee_removes_the_photo_file_after_the_commit_and_a_refused_delete_keeps_it()
    {
        var (host, employee) = await NewEmployeeAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        var delete = host.Get<IDeleteHandler<EmployeeDto>>();

        ResultAssert.Failed(await delete.HandleAsync(employee.Id, Requests.Version(employee.RowVersion), default), ErrorType.Conflict);
        Assert.Empty(host.Photos.Deleted);

        Assert.True((await delete.HandleAsync(employee.Id, Requests.Version(uploaded.RowVersion), default)).IsSuccess);

        Assert.Equal([KeyOf(uploaded)], host.Photos.Deleted);
        Assert.Empty(host.Photos.Files);
        ResultAssert.Failed(await host.GetEmployee(employee.Id), ErrorType.NotFound);
    }

    [Fact]
    public async Task A_delete_that_is_not_committed_keeps_the_photo_file()
    {
        var (host, employee) = await NewEmployeeAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        host.UnitOfWork.FailNextSaveWith = RowVersionToken.Stale;

        var deleted = await host.Get<IDeleteHandler<EmployeeDto>>().HandleAsync(employee.Id, Requests.Version(uploaded.RowVersion), default);

        ResultAssert.Failed(deleted, ErrorType.Conflict);
        Assert.Empty(host.Photos.Deleted);
        Assert.Equal([KeyOf(uploaded)], host.Photos.Files.Keys);
    }

    [Fact]
    public async Task Deleting_an_employee_without_a_photo_deletes_no_file()
    {
        var (host, employee) = await NewEmployeeAsync();

        Assert.True((await host.Get<IDeleteHandler<EmployeeDto>>().HandleAsync(employee.Id, Requests.Version(employee.RowVersion), default)).IsSuccess);

        Assert.Empty(host.Photos.Deleted);
    }

    [Fact]
    public async Task Changing_and_removing_the_photo_leave_their_own_activity_entries_without_file_details()
    {
        var (host, employee) = await NewEmployeeAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        ResultAssert.Succeeded(await Photos(host).RemoveAsync(employee.Id, Requests.Version(uploaded.RowVersion), default));

        var messages = host.ActivityLog.Entries.Select(entry => entry.Message).ToList();
        Assert.Contains($"Employee \"{employee.EmployeeCode}\" photo changed", messages);
        Assert.Contains($"Employee \"{employee.EmployeeCode}\" photo removed", messages);
        Assert.DoesNotContain(messages, message => message.Contains(KeyOf(uploaded), StringComparison.Ordinal) || message.Contains("my photo", StringComparison.Ordinal));
    }

    [Fact]
    public async Task When_the_change_is_not_committed_the_new_file_is_discarded_and_the_old_one_kept()
    {
        var (host, employee) = await NewEmployeeAsync();
        var first = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        host.UnitOfWork.FailNextSaveWith = RowVersionToken.Stale;

        var failed = await Upload(host, first, EvidenceSamples.JpegImage());

        ResultAssert.Failed(failed, ErrorType.Conflict);
        var discarded = Assert.Single(host.Photos.Deleted);
        Assert.NotEqual(KeyOf(first), discarded);
        Assert.Equal([KeyOf(first)], host.Photos.Files.Keys);
    }

    [Fact]
    public async Task A_stale_or_missing_row_version_is_refused_before_anything_is_stored()
    {
        var (host, employee) = await NewEmployeeAsync();
        var current = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));

        var stale = await Upload(host, current, EvidenceSamples.PngImage(), Requests.Version(employee.RowVersion));
        var missing = await Photos(host).UploadAsync(employee.Id, new EvidenceUploadRequest(null, "a.png", EvidenceSamples.PngImage()), default);

        ResultAssert.Failed(stale, ErrorType.Conflict);
        ResultAssert.FailedOnField(missing, "rowVersion");
        Assert.Single(host.Photos.Files);
        Assert.Empty(host.Photos.Deleted);
    }

    [Fact]
    public async Task A_file_that_is_not_a_png_or_jpeg_or_is_too_large_is_a_400_on_file_and_nothing_is_stored()
    {
        var (host, employee) = await NewEmployeeAsync();

        var pdf = await Upload(host, employee, EvidenceSamples.Pdf());
        var large = await Upload(host, employee, EvidenceSamples.PngImage(length: (int)EmployeePhoto.MaxBytes + 1));
        var exact = await Upload(host, employee, EvidenceSamples.PngImage(length: (int)EmployeePhoto.MaxBytes));

        Assert.Equal(["Choose a PNG or JPG image."], ResultAssert.FailedOnField(pdf, "file").FieldErrors!["file"]);
        Assert.Equal(["The image is larger than 1 MB."], ResultAssert.FailedOnField(large, "file").FieldErrors!["file"]);
        ResultAssert.Succeeded(exact);
        Assert.Single(host.Photos.Files);
    }

    [Fact]
    public async Task A_failure_to_remove_the_previous_file_is_logged_without_personal_data_and_the_upload_still_succeeds()
    {
        var (host, employee) = await NewEmployeeAsync();
        var first = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        host.Photos.FailDeleteWith = new IOException("disk busy");

        var second = ResultAssert.Succeeded(await Upload(host, first, EvidenceSamples.JpegImage()));

        Assert.Equal(KeyOf(second), EmployeePhotoUrl.KeyOf(employee.Id, ResultAssert.Succeeded(await host.GetEmployee(employee.Id)).PhotoUrl));
        var (level, message) = Assert.Single(host.Logs.Entries, entry => entry.Level == LogLevel.Warning);
        Assert.Equal($"A photo file of employee {employee.Id} could not be removed from storage.", message);
        Assert.Equal(LogLevel.Warning, level);
        Assert.DoesNotContain("my photo", message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Removing_clears_the_photo_after_the_commit_and_deletes_the_managed_file()
    {
        var (host, employee) = await NewEmployeeAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));

        var removed = ResultAssert.Succeeded(await Photos(host).RemoveAsync(employee.Id, Requests.Version(uploaded.RowVersion), default));

        Assert.Null(removed.PhotoUrl);
        Assert.Equal([KeyOf(uploaded)], host.Photos.Deleted);
        Assert.Empty(host.Photos.Files);
        Assert.False(removed.RowVersion.AsSpan().SequenceEqual(uploaded.RowVersion));
    }

    [Fact]
    public async Task Removing_with_a_stale_row_version_is_a_conflict_and_keeps_the_file()
    {
        var (host, employee) = await NewEmployeeAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));

        var stale = await Photos(host).RemoveAsync(employee.Id, Requests.Version(employee.RowVersion), default);
        var missing = await Photos(host).RemoveAsync(employee.Id, null, default);

        ResultAssert.Failed(stale, ErrorType.Conflict);
        ResultAssert.FailedOnField(missing, "rowVersion");
        Assert.Equal([KeyOf(uploaded)], host.Photos.Files.Keys);
        Assert.Empty(host.Photos.Deleted);
    }

    [Fact]
    public async Task Removing_when_there_is_no_photo_returns_the_employee_unchanged_without_saving()
    {
        var (host, employee) = await NewEmployeeAsync();
        var savesBefore = host.UnitOfWork.SaveCount;

        var removed = ResultAssert.Succeeded(await Photos(host).RemoveAsync(employee.Id, Requests.Version(employee.RowVersion), default));
        var again = ResultAssert.Succeeded(await Photos(host).RemoveAsync(employee.Id, Requests.Version([9, 9, 9, 9, 9, 9, 9, 9]), default));

        Assert.Null(removed.PhotoUrl);
        Assert.Equal(employee.RowVersion, removed.RowVersion);
        Assert.Equal(employee.RowVersion, again.RowVersion);
        Assert.Equal(savesBefore, host.UnitOfWork.SaveCount);
        Assert.Empty(host.Photos.Deleted);
    }

    [Fact]
    public async Task The_current_photo_is_served_with_the_type_its_bytes_show()
    {
        var (host, employee) = await NewEmployeeAsync();
        var jpeg = EvidenceSamples.JpegImage(length: 128);
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, jpeg));

        var photo = ResultAssert.Succeeded(await Photos(host).OpenAsync(employee.Id, KeyOf(uploaded), default));

        Assert.Equal("image/jpeg", photo.ContentType);
        Assert.Equal(jpeg, photo.Content);
    }

    [Fact]
    public async Task A_key_that_is_not_the_current_photo_is_not_found()
    {
        var (host, employee) = await NewEmployeeAsync();
        var first = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        var second = ResultAssert.Succeeded(await Upload(host, first, EvidenceSamples.PngImage()));
        var stranger = IEvidenceStorage.NewKey();
        host.Photos.Files[stranger] = EvidenceSamples.PngImage();

        ResultAssert.Failed(await Photos(host).OpenAsync(employee.Id, KeyOf(first), default), ErrorType.NotFound);
        ResultAssert.Failed(await Photos(host).OpenAsync(employee.Id, stranger, default), ErrorType.NotFound);
        ResultAssert.Failed(await Photos(host).OpenAsync(employee.Id, "not-a-key", default), ErrorType.NotFound);
        ResultAssert.Failed(await Photos(host).OpenAsync(999, KeyOf(second), default), ErrorType.NotFound);
        ResultAssert.Succeeded(await Photos(host).OpenAsync(employee.Id, KeyOf(second), default));
    }

    [Fact]
    public async Task A_stored_file_that_is_missing_or_not_a_picture_is_not_served()
    {
        var (host, employee) = await NewEmployeeAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        host.Photos.Files[KeyOf(uploaded)] = EvidenceSamples.Html();

        var notPicture = await Photos(host).OpenAsync(employee.Id, KeyOf(uploaded), default);
        host.Photos.Files.Clear();
        var missing = await Photos(host).OpenAsync(employee.Id, KeyOf(uploaded), default);

        ResultAssert.Failed(notPicture, ErrorType.NotFound);
        ResultAssert.Failed(missing, ErrorType.NotFound);
        Assert.All(host.Logs.Entries, entry => Assert.Equal(
            $"The stored photo of employee {employee.Id} is missing or is not a PNG or JPEG picture.",
            entry.Message));
    }

    private sealed class ToggleScope : IAccessScope<Employee>
    {
        public bool Hidden { get; set; }

        public Expression<Func<Employee, bool>> PredicateFor(ICurrentUser user) => _ => !Hidden;
    }

    [Fact]
    public async Task An_employee_outside_the_access_scope_behaves_like_a_missing_one()
    {
        var scope = new ToggleScope();
        var (host, employee) = await NewEmployeeAsync(services => services.AddSingleton<IAccessScope<Employee>>(scope));
        var uploaded = ResultAssert.Succeeded(await Upload(host, employee, EvidenceSamples.PngImage()));
        scope.Hidden = true;

        ResultAssert.Failed(await Photos(host).PrecheckUploadAsync(employee.Id, default), ErrorType.NotFound);
        ResultAssert.Failed(await Upload(host, uploaded, EvidenceSamples.PngImage()), ErrorType.NotFound);
        ResultAssert.Failed(await Photos(host).RemoveAsync(employee.Id, Requests.Version(uploaded.RowVersion), default), ErrorType.NotFound);
        ResultAssert.Failed(await Photos(host).OpenAsync(employee.Id, KeyOf(uploaded), default), ErrorType.NotFound);
        Assert.Equal([KeyOf(uploaded)], host.Photos.Files.Keys);
        Assert.Empty(host.Photos.Deleted);

        scope.Hidden = false;
        Assert.True((await Photos(host).PrecheckUploadAsync(employee.Id, default)).IsSuccess);
    }
}
