using System.Collections.Concurrent;
using System.Linq.Expressions;
using System.Net;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.MobileApi.Endpoints;
using Apex.Hrms.MobileApi.Tests.Support;
using Apex.Hrms.TestSupport;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Apex.Hrms.MobileApi.Tests;

/// <summary>
/// <c>GET /api/v1/employees/me/photo/{key}</c> through the real pipeline and the shared photo use case, with the employee row and the
/// photo folder in memory (no database, no disk): only the caller's current key is served, inline with the type its bytes show,
/// <c>nosniff</c> and a private 30-minute cache; every error is a 404 envelope that is not cached. And the <c>profilePhotoUrl</c> the
/// app is given points at that route.
/// </summary>
public sealed class MobilePhotoTests : IDisposable
{
    private const string Key = "0123456789abcdef0123456789abcdef";
    private const string OtherKey = "fedcba9876543210fedcba9876543210";
    private const string MyPhotoPath = "/api/v1/employees/me/photo/";

    private readonly InMemoryPhotoStorage storage = new();
    private readonly EmployeeRows employees = new();
    private readonly CapturingLoggerProvider logs = new();
    private readonly MobileHost host;

    public MobilePhotoTests()
    {
        host = new MobileHost(configure: services =>
        {
            services.AddSingleton<IEmployeePhotoStorage>(storage);
            services.AddSingleton<IRepository<Employee>>(employees);
            services.AddSingleton<ILoggerProvider>(logs);
        });
    }

    public void Dispose()
    {
        host.Dispose();
        logs.Dispose();
    }

    private static string ManagedUrl(int employeeId, string key) => $"/api/employees/{employeeId}/photo/{key}";

    [Theory]
    [InlineData("png", "image/png")]
    [InlineData("jpeg", "image/jpeg")]
    public async Task The_callers_current_photo_is_served_inline_with_its_type_nosniff_and_a_private_cache(string kind, string contentType)
    {
        var picture = kind == "png" ? EvidenceSamples.PngImage(length: 300) : EvidenceSamples.JpegImage(length: 300);
        storage.Files[Key] = picture;
        employees.Add(TestPeople.EmployeeId, ManagedUrl(TestPeople.EmployeeId, Key));
        using var client = await SignedInClientAsync();

        using var response = await client.GetAsync(MyPhotoPath + Key);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(contentType, response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(picture, await response.Content.ReadAsByteArrayAsync());
        Assert.Null(response.Content.Headers.ContentDisposition);
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal("private, max-age=1800", response.Headers.NonValidated["Cache-Control"].ToString());
    }

    [Fact]
    public async Task An_old_or_other_key_is_a_404_envelope_that_is_not_cached()
    {
        storage.Files[Key] = EvidenceSamples.PngImage();
        storage.Files[OtherKey] = EvidenceSamples.PngImage();
        employees.Add(TestPeople.EmployeeId, ManagedUrl(TestPeople.EmployeeId, Key));
        using var client = await SignedInClientAsync();

        using var response = await client.GetAsync(MyPhotoPath + OtherKey);

        await AssertNotFoundAsync(response);
    }

    [Fact]
    public async Task Another_employees_photo_is_never_served_even_with_its_current_key()
    {
        // Employee 43's photo is stored and current; the caller (42) has none of their own.
        storage.Files[OtherKey] = EvidenceSamples.PngImage();
        employees.Add(43, ManagedUrl(43, OtherKey));
        employees.Add(TestPeople.EmployeeId, null);
        using var client = await SignedInClientAsync();

        using var response = await client.GetAsync(MyPhotoPath + OtherKey);

        await AssertNotFoundAsync(response);
    }

    [Fact]
    public async Task An_external_photo_address_has_no_file_to_serve()
    {
        employees.Add(TestPeople.EmployeeId, "https://cdn.example.test/photos/" + Key);
        using var client = await SignedInClientAsync();

        using var response = await client.GetAsync(MyPhotoPath + Key);

        await AssertNotFoundAsync(response);
    }

    [Fact]
    public async Task A_missing_file_is_a_404_logged_with_the_employee_id_only()
    {
        employees.Add(TestPeople.EmployeeId, ManagedUrl(TestPeople.EmployeeId, Key));
        using var client = await SignedInClientAsync();

        using var response = await client.GetAsync(MyPhotoPath + Key);

        await AssertNotFoundAsync(response);
        var warning = Assert.Single(logs.Entries, entry => entry.Level == LogLevel.Warning && entry.Message.Contains("photo", StringComparison.Ordinal));
        Assert.Contains(TestPeople.EmployeeId.ToString(System.Globalization.CultureInfo.InvariantCulture), warning.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(logs.Entries, entry => entry.Message.Contains(Key, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("html")]
    [InlineData("pdf")]
    [InlineData("bare-png-signature")]
    [InlineData("too-large")]
    public async Task A_stored_file_that_is_not_a_valid_picture_is_a_404(string kind)
    {
        storage.Files[Key] = kind switch
        {
            "html" => EvidenceSamples.Html(),
            "pdf" => EvidenceSamples.Pdf(),
            "bare-png-signature" => EvidenceSamples.Png(),
            _ => EvidenceSamples.PngImage(length: (int)EmployeePhoto.MaxBytes + 1),
        };
        employees.Add(TestPeople.EmployeeId, ManagedUrl(TestPeople.EmployeeId, Key));
        using var client = await SignedInClientAsync();

        using var response = await client.GetAsync(MyPhotoPath + Key);

        await AssertNotFoundAsync(response);
        Assert.DoesNotContain(logs.Entries, entry => entry.Message.Contains(Key, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("0123456789ABCDEF0123456789ABCDEF")]
    [InlineData("0123456789abcdef0123456789abcdeF")]
    [InlineData("0123456789abcdef")]
    [InlineData("0123456789abcdef0123456789abcdef0")]
    [InlineData("0123456789abcdef0123456789abcdeg")]
    public async Task A_key_that_is_not_32_lower_case_hex_characters_is_not_a_route(string key)
    {
        // The upper-case form of the caller's real key is stored and current: the route still refuses it.
        storage.Files[Key] = EvidenceSamples.PngImage();
        employees.Add(TestPeople.EmployeeId, ManagedUrl(TestPeople.EmployeeId, Key));
        using var client = await SignedInClientAsync();

        using var response = await client.GetAsync(MyPhotoPath + key);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
        Assert.Equal(0, employees.Reads);
    }

    [Fact]
    public async Task The_photo_needs_a_signed_in_employee()
    {
        storage.Files[Key] = EvidenceSamples.PngImage();
        employees.Add(TestPeople.EmployeeId, ManagedUrl(TestPeople.EmployeeId, Key));
        using var client = host.CreateClient();

        using var response = await client.GetAsync(MyPhotoPath + Key);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.False((await MobileHost.Json(response)).GetProperty("success").GetBoolean());
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
        Assert.Equal(0, employees.Reads);
    }

    [Fact]
    public async Task Changing_the_photo_is_still_refused()
    {
        using var client = await SignedInClientAsync();

        using var form = new MultipartFormDataContent { { new ByteArrayContent(EvidenceSamples.PngImage()), "file", "me.png" } };
        using var response = await client.PostAsync("/api/v1/employees/me/photo", form);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal(MobileSelfServiceEndpoints.PhotoManagedByHr, (await MobileHost.Json(response)).GetProperty("message").GetString());
        Assert.Empty(storage.Files);
    }

    [Fact]
    public async Task The_signed_in_user_gets_the_mobile_address_of_the_managed_photo_and_it_serves_the_picture()
    {
        var picture = EvidenceSamples.JpegImage(length: 200);
        storage.Files[Key] = picture;
        employees.Add(TestPeople.EmployeeId, ManagedUrl(TestPeople.EmployeeId, Key));
        host.Lookup.Add(TestPeople.EmployeeId, host.Employee.Id, TestPeople.Profile with { PhotoUrl = ManagedUrl(TestPeople.EmployeeId, Key) });

        var login = await host.LoginAsync();
        var address = login.GetProperty("user").GetProperty("profilePhotoUrl").GetString();
        Assert.Equal(MyPhotoPath + Key, address);

        using var client = host.CreateClient(login.GetProperty("accessToken").GetString());
        using var me = await client.GetAsync("/api/v1/auth/me");
        Assert.Equal(address, (await MobileHost.Json(me)).GetProperty("data").GetProperty("user").GetProperty("profilePhotoUrl").GetString());

        using var photo = await client.GetAsync(address);
        Assert.Equal(HttpStatusCode.OK, photo.StatusCode);
        Assert.Equal(picture, await photo.Content.ReadAsByteArrayAsync());
    }

    [Theory]
    [InlineData("https://cdn.example.test/photos/aye-chan.jpg", "https://cdn.example.test/photos/aye-chan.jpg")]
    [InlineData("/api/employees/43/photo/" + Key, null)]
    [InlineData("/photos/aye-chan.jpg", null)]
    [InlineData(null, null)]
    public async Task The_signed_in_user_keeps_an_external_address_and_gets_no_other_photo(string? stored, string? expected)
    {
        host.Lookup.Add(TestPeople.EmployeeId, host.Employee.Id, TestPeople.Profile with { PhotoUrl = stored });

        var login = await host.LoginAsync();

        var address = login.GetProperty("user").GetProperty("profilePhotoUrl");
        Assert.Equal(expected, address.ValueKind == System.Text.Json.JsonValueKind.Null ? null : address.GetString());
    }

    private static async Task AssertNotFoundAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        var body = await MobileHost.Json(response);
        Assert.False(body.GetProperty("success").GetBoolean());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("message").GetString()));
    }

    private async Task<HttpClient> SignedInClientAsync()
    {
        var login = await host.LoginAsync();
        return host.CreateClient(login.GetProperty("accessToken").GetString());
    }

    /// <summary>The photo folder in memory.</summary>
    private sealed class InMemoryPhotoStorage : IEmployeePhotoStorage
    {
        public ConcurrentDictionary<string, byte[]> Files { get; } = new(StringComparer.Ordinal);

        public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken)
        {
            Files[key] = content;
            return Task.CompletedTask;
        }

        public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken) =>
            Task.FromResult<Stream?>(Files.TryGetValue(key, out var content) ? new MemoryStream(content, writable: false) : null);

        public Task DeleteAsync(string key, CancellationToken cancellationToken)
        {
            Files.TryRemove(key, out _);
            return Task.CompletedTask;
        }
    }

    /// <summary>
    /// Fictional employee rows with only an id and a photo address, read by id inside the access scope the shared use case passes (the
    /// scope is applied, so a row outside it is not found). Nothing else is supported.
    /// </summary>
    private sealed class EmployeeRows : IRepository<Employee>
    {
        private readonly ConcurrentDictionary<int, Employee> rows = new();

        public int Reads { get; private set; }

        public void Add(int id, string? photoUrl)
        {
            var employee = (Employee)Activator.CreateInstance(typeof(Employee), nonPublic: true)!;
            typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(employee, id);
            Assert.True(employee.ChangePhoto(photoUrl).IsSuccess);
            rows[id] = employee;
        }

        public Task<Employee?> FindAsync(int id, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<Employee?> FindAsync(int id, Expression<Func<Employee, bool>> scope, CancellationToken cancellationToken)
        {
            Reads++;
            return Task.FromResult(rows.TryGetValue(id, out var employee) && scope.Compile()(employee) ? employee : null);
        }

        public Task<IReadOnlyList<Employee>> ListAsync(Expression<Func<Employee, bool>> scope, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<IReadOnlyList<Employee>> ListForChangeAsync(Expression<Func<Employee, bool>> scope, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<PagedResult<Employee>> QueryAsync(EntityQuery<Employee> query, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<bool> AnyAsync(Expression<Func<Employee, bool>> predicate, CancellationToken cancellationToken) => throw new NotSupportedException();

        public void Add(Employee entity) => throw new NotSupportedException();

        public void Remove(Employee entity) => throw new NotSupportedException();

        public void ExpectRowVersion(Employee entity, byte[] rowVersion) => throw new NotSupportedException();

        public void MarkModified(Employee entity) => throw new NotSupportedException();
    }

    /// <summary>Keeps every formatted log message, to check what the photo route writes to the log.</summary>
    private sealed class CapturingLoggerProvider : ILoggerProvider
    {
        public ConcurrentQueue<(LogLevel Level, string Message)> Queue { get; } = new();

        public IReadOnlyList<(LogLevel Level, string Message)> Entries => [.. Queue];

        public ILogger CreateLogger(string categoryName) => new Logger(this);

        public void Dispose()
        {
        }

        private sealed class Logger(CapturingLoggerProvider provider) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

            public bool IsEnabled(LogLevel logLevel) => true;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
                provider.Queue.Enqueue((logLevel, formatter(state, exception)));
        }
    }
}
