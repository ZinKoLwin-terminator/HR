using Apex.Hrms.Application;
using Apex.Hrms.Application.Announcements;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// Announcements against the real schema: every query translates, the audience is changed in place, the scheduled publisher tells each
/// person once, and the receipts are unique. Fictional data only; titles and accounts carry the tag of the test.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class AnnouncementTests : DatabaseTest
{
    private readonly MemoryFiles files = new();

    public AnnouncementTests() =>
        Customize(services => services.Replace(ServiceDescriptor.Singleton<IAnnouncementFileStorage>(files)));

    private Task<T> With<TService, T>(Func<TService, Task<T>> call)
        where TService : notnull =>
        InScopeAsync(sp => call(sp.GetRequiredService<TService>()));

    private Task<Result<AnnouncementDto>> Do(Func<IAnnouncementHandler, Task<Result<AnnouncementDto>>> call) => With(call);

    private static string Version(AnnouncementDto dto) => Requests.Version(dto.RowVersion);

    private AnnouncementRequest Request(params AudienceTargetDto[] audience) => new(
        Name("Office closed"), "Closed on Friday.", "Line one\nLine two", "Holiday", "Urgent", false, true, false, audience, null);

    [IntegrationFact]
    public async Task The_life_of_an_announcement()
    {
        var org = await SeedOrganizationAsync();
        var mia = await SeedEmployeeAsync(org, "1", "mia");
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "mia"), roleName: "Employee", employeeId: mia.Id);
        var draft = Succeeded(await Do(handler => handler.CreateAsync(
            Request(new AudienceTargetDto("Employee", mia.Id), new AudienceTargetDto("Company", mia.CompanyId)), default)));
        var updated = Succeeded(await Do(handler => handler.UpdateAsync(
            draft.Id,
            Request(
                new AudienceTargetDto("Company", mia.CompanyId),
                new AudienceTargetDto("Branch", mia.BranchId),
                new AudienceTargetDto("Department", mia.DepartmentId),
                new AudienceTargetDto("Employee", mia.Id)) with { RowVersion = Version(draft) },
            default)));
        Assert.Equal(["Company", "Branch", "Department", "Employee"], updated.Audience.Select(target => target.Kind));
        Assert.All(updated.Audience, target => Assert.False(string.IsNullOrEmpty(target.Name)));
        Assert.True((await Do(handler => handler.PublishAsync(draft.Id, Version(draft), null, default))).IsFailure); // stale

        var withFile = Succeeded(await Do(handler => handler.AddFileAsync(
            draft.Id, true, new EvidenceUploadRequest(Version(updated), "cover.png", [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2]), default)));
        var published = Succeeded(await Do(handler => handler.PublishAsync(draft.Id, Version(withFile), null, default)));
        Assert.Equal(("Published", 1, 0), (published.State, published.RecipientCount, published.ReadCount));
        Assert.Equal(1, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM app.Notification WHERE RecipientUserId = @id AND IsRead = 0", ("@id", account.AccountId)));

        CurrentUserId = account.AccountId;
        CurrentEmployeeId = mia.Id;
        var mine = Succeeded(await With<IMyAnnouncements, Result<PagedResult<MyAnnouncementDto>>>(my => my.QueryAsync(0, 50, true, default)));
        Assert.Contains(mine.Items, item => item.Id == draft.Id && item.Files.Count == 1);
        Assert.Equal("Line one\nLine two", Succeeded(await With<IMyAnnouncements, Result<MyAnnouncementDto>>(my => my.GetAsync(draft.Id, default))).Body);
        Assert.True(Succeeded(await With<IMyAnnouncements, Result<int>>(my => my.UnreadCountAsync(default))) >= 1);
        Assert.True((await With<IMyAnnouncements, Result>(my => my.MarkReadAsync(draft.Id, default))).IsSuccess);
        Assert.True((await With<IMyAnnouncements, Result>(my => my.AcknowledgeAsync(draft.Id, default))).IsSuccess);
        Assert.True((await With<IMyAnnouncements, Result>(my => my.MarkReadAsync(draft.Id, default))).IsSuccess);
        Assert.Equal("cover.png", Succeeded(await With<IMyAnnouncements, Result<EvidenceDownload>>(my => my.DownloadAsync(withFile.Files[0].Id, default))).FileName);
        Assert.Equal(1, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM ann.Receipt WHERE AnnouncementId = @id", ("@id", draft.Id)));
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM app.Notification WHERE RecipientUserId = @id AND IsRead = 0", ("@id", account.AccountId)));

        CurrentUserId = null;
        CurrentEmployeeId = null;
        foreach (var state in new[] { null, "Read", "Unread", "Acknowledged", "NotAcknowledged" })
        {
            var readers = Succeeded(await With<IAnnouncementReader, Result<PagedResult<AnnouncementReaderDto>>>(reader => reader.ReadersAsync(
                draft.Id, new PageRequest<AnnouncementReaderFilter>(0, 10, null, null, new AnnouncementReaderFilter(state)), default)));
            Assert.Equal(state is "Unread" or "NotAcknowledged" ? 0 : 1, readers.Total);
        }

        foreach (var state in new[] { "Draft", "Scheduled", "Published", "Expired", "Withdrawn" })
        {
            var list = Succeeded(await With<IAnnouncementReader, Result<PagedResult<AnnouncementListItemDto>>>(reader => reader.QueryAsync(
                new PageRequest<AnnouncementFilter>(0, 10, new SortState("publishAt", "desc"), Tag, new AnnouncementFilter(state, "Holiday")), default)));
            Assert.Equal(state == "Published" ? 1 : 0, list.Total);
            Assert.All(list.Items, item => Assert.Equal((4, 1, 1), (item.TargetCount, item.ReadCount, item.AcknowledgedCount)));
        }

        var pinned = Succeeded(await Do(handler => handler.PinAsync(draft.Id, Version(published), true, default)));
        Assert.Equal("Withdrawn", Succeeded(await Do(handler => handler.WithdrawAsync(draft.Id, Version(pinned), default))).State);
    }

    [IntegrationFact]
    public async Task The_publisher_publishes_what_is_due_and_tells_each_person_once()
    {
        var org = await SeedOrganizationAsync();
        var mia = await SeedEmployeeAsync(org, "1", "mia");
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "mia"), roleName: "Employee", employeeId: mia.Id);
        var draft = Succeeded(await Do(handler => handler.CreateAsync(Request(new AudienceTargetDto("Department", mia.DepartmentId)), default)));
        var at = Time.GetUtcNow().AddHours(1);
        Assert.Equal("Scheduled", Succeeded(await Do(handler => handler.PublishAsync(draft.Id, Version(draft), at, default))).State);

        Assert.Equal(0, await With<IDueAnnouncements, int>(due => due.PublishAsync(at.AddMinutes(-1), default)));
        Assert.Equal(1, await With<IDueAnnouncements, int>(due => due.PublishAsync(at, default)));
        Assert.Equal(0, await With<IDueAnnouncements, int>(due => due.PublishAsync(at.AddMinutes(1), default)));

        Assert.Equal(1, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM app.Notification WHERE RecipientUserId = @id", ("@id", account.AccountId)));
        Assert.Equal("Published", Succeeded(await With<IAnnouncementReader, Result<AnnouncementDto>>(reader => reader.GetAsync(draft.Id, default))).State);
    }

    [IntegrationFact]
    public async Task A_deleted_draft_takes_its_audience_and_files_with_it()
    {
        var org = await SeedOrganizationAsync();
        var mia = await SeedEmployeeAsync(org, "1", "mia");
        var draft = Succeeded(await Do(handler => handler.CreateAsync(Request(new AudienceTargetDto("Employee", mia.Id)), default)));
        var withFile = Succeeded(await Do(handler => handler.AddFileAsync(
            draft.Id, false, new EvidenceUploadRequest(Version(draft), "a.pdf", "%PDF-1.4 fictional"u8.ToArray()), default)));
        Assert.Single(files.Content);

        Assert.True((await With<IAnnouncementHandler, Result>(handler => handler.DeleteAsync(draft.Id, Version(withFile), default))).IsSuccess);

        Assert.Empty(files.Content);
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM ann.Audience WHERE AnnouncementId = @id", ("@id", draft.Id)));
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM ann.Attachment WHERE AnnouncementId = @id", ("@id", draft.Id)));
        Assert.Equal(5, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM sec.PermissionModuleAction WHERE ModuleKey = 'announcements'"));
    }

    private sealed class MemoryFiles : IAnnouncementFileStorage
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
