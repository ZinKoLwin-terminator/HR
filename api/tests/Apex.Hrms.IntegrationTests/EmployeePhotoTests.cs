using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.Photos;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.TestSupport;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The employee photo against the real schema: the address fits hr.Employee.PhotoUrl (nvarchar(400)), the row version moves with it
/// and guards it, a replaced or removed photo's file is deleted only after the commit, and the picture is served under its current key
/// only. Fictional data only; the files are kept in memory.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class EmployeePhotoTests : DatabaseTest
{
    private static readonly byte[] Png = EvidenceSamples.PngImage(120, 160);
    private static readonly byte[] Jpeg = EvidenceSamples.JpegImage(120, 160);

    private readonly MemoryFiles files = new();

    public EmployeePhotoTests() =>
        Customize(services => services.Replace(ServiceDescriptor.Singleton<IEmployeePhotoStorage>(files)));

    private Task<T> Photos<T>(Func<IEmployeePhotoHandler, Task<T>> call) =>
        InScopeAsync(sp => call(sp.GetRequiredService<IEmployeePhotoHandler>()));

    private static string Version(EmployeeDto dto) => Requests.Version(dto.RowVersion);

    [IntegrationFact]
    public async Task Upload_replace_serve_and_remove_a_photo()
    {
        var org = await SeedOrganizationAsync();
        var employee = await SeedEmployeeAsync(org);

        var first = Succeeded(await Photos(handler => handler.UploadAsync(employee.Id, new EvidenceUploadRequest(Version(employee), "a.png", Png), default)));
        var firstKey = EmployeePhotoUrl.KeyOf(employee.Id, first.PhotoUrl)!;
        Assert.Equal(first.PhotoUrl, await Sql.ScalarAsync<string>("SELECT PhotoUrl FROM hr.Employee WHERE Id = @id", ("@id", employee.Id)));
        Assert.Equal(first.PhotoUrl, Succeeded(await Get<EmployeeDto>(employee.Id)).PhotoUrl);
        Assert.False(first.RowVersion.AsSpan().SequenceEqual(employee.RowVersion));

        // PUT never changes the photo address (it is server-managed), whatever it sends.
        first = Succeeded(await Update(employee.Id, Requests.EmployeeUpdate(first) with { PhotoUrl = EmployeePhotoUrl.For(employee.Id, new string('a', 32)) }));
        Assert.Equal(firstKey, EmployeePhotoUrl.KeyOf(employee.Id, first.PhotoUrl));
        Assert.Equal(first.PhotoUrl, await Sql.ScalarAsync<string>("SELECT PhotoUrl FROM hr.Employee WHERE Id = @id", ("@id", employee.Id)));

        // The old row version no longer changes anything, and nothing is stored for it.
        var stale = await Photos(handler => handler.UploadAsync(employee.Id, new EvidenceUploadRequest(Version(employee), "b.png", Png), default));
        Assert.Equal(ErrorType.Conflict, stale.Error.Type);
        Assert.Equal([firstKey], files.Content.Keys);

        var second = Succeeded(await Photos(handler => handler.UploadAsync(employee.Id, new EvidenceUploadRequest(Version(first), "c.jpg", Jpeg), default)));
        var secondKey = EmployeePhotoUrl.KeyOf(employee.Id, second.PhotoUrl)!;
        Assert.Equal([secondKey], files.Content.Keys);
        Assert.Equal(ErrorType.NotFound, (await Photos(handler => handler.OpenAsync(employee.Id, firstKey, default))).Error.Type);
        var served = Succeeded(await Photos(handler => handler.OpenAsync(employee.Id, secondKey, default)));
        // Separately: a tuple compares the byte arrays by reference, and the served content is a copy.
        Assert.Equal("image/jpeg", served.ContentType);
        Assert.Equal(Jpeg, served.Content);

        var removed = Succeeded(await Photos(handler => handler.RemoveAsync(employee.Id, Version(second), default)));
        Assert.Null(removed.PhotoUrl);
        Assert.Empty(files.Content);
        Assert.Equal(1, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM hr.Employee WHERE Id = @id AND PhotoUrl IS NULL", ("@id", employee.Id)));
    }

    private sealed class MemoryFiles : IEmployeePhotoStorage
    {
        public Dictionary<string, byte[]> Content { get; } = [];

        public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken)
        {
            Content.Add(key, content);
            return Task.CompletedTask;
        }

        public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken) =>
            Task.FromResult<Stream?>(Content.TryGetValue(key, out var content) ? new MemoryStream(content) : null);

        public Task DeleteAsync(string key, CancellationToken cancellationToken)
        {
            Content.Remove(key);
            return Task.CompletedTask;
        }
    }
}
