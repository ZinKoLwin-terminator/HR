using System.Net;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Announcements;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>Announcements and the notification each one sends: reading, acknowledging, the unread counts, and who is told.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileAnnouncementTests : MobileApiTest
{
    public MobileAnnouncementTests() =>
        Customize(services => services.AddSingleton<IAnnouncementFileStorage, NoFiles>());

    private async Task<int> PublishAsync(string title, int employeeId, bool acknowledge)
    {
        var draft = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IAnnouncementHandler>().CreateAsync(
            new AnnouncementRequest(Name(title), "In short.", "Line one\nLine two", "Holiday", "Urgent", false, acknowledge, false, [new AudienceTargetDto("Employee", employeeId)], null),
            default)));
        return Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IAnnouncementHandler>().PublishAsync(draft.Id, Requests.Version(draft.RowVersion), null, default))).Id;
    }

    private static async Task<int> UnreadAsync(Person person, string list) => (await GetAsync(person, $"/{list}/unread-count")).Int("count");

    [IntegrationFact]
    public async Task An_announcement_is_read_and_acknowledged_by_the_people_it_is_for()
    {
        var org = await SeedOrganizationAsync();
        var mia = await SignInAsync(await HireAsync(org, "1", "mia"));
        var ben = await SignInAsync(await HireAsync(org, "2", "ben"));
        var before = await UnreadAsync(mia, "announcements");
        var id = await PublishAsync("Office closed", mia.Id, acknowledge: true);

        Assert.Equal((before + 1, 1), (await UnreadAsync(mia, "announcements"), await UnreadAsync(mia, "notifications")));
        Assert.Contains((await GetAsync(mia, "/announcements?onlyUnread=true")).Rows(), row => row.Int("id") == id);
        var opened = await GetAsync(mia, $"/announcements/{id}");
        Assert.Equal((Name("Office closed"), "Line one\nLine two", true), (opened.Text("title"), opened.Text("body"), opened.Flag("requiresAck")));
        Assert.True(opened.IsNull("readAt") && opened.IsNull("acknowledgedAt"));

        await PostAsync(mia, $"/announcements/{id}/read", expected: HttpStatusCode.NoContent);
        Assert.Equal(before, await UnreadAsync(mia, "announcements"));
        await PostAsync(mia, $"/announcements/{id}/acknowledge", expected: HttpStatusCode.NoContent);
        await PostAsync(mia, $"/announcements/{id}/read", expected: HttpStatusCode.NoContent);
        opened = await GetAsync(mia, $"/announcements/{id}");
        Assert.False(opened.IsNull("readAt") || opened.IsNull("acknowledgedAt"));
        Assert.Equal(1, await CountAsync("ann.Receipt WHERE AnnouncementId = @id AND AcknowledgedAtUtc IS NOT NULL", id));

        // Ben is not in the audience: it does not exist for him, and he leaves no receipt.
        Assert.DoesNotContain((await GetAsync(ben, "/announcements")).Rows(), row => row.Int("id") == id);
        await RefusedAsync(ben.Client, HttpMethod.Get, $"/announcements/{id}", HttpStatusCode.NotFound);
        await RefusedAsync(ben.Client, HttpMethod.Post, $"/announcements/{id}/read", HttpStatusCode.NotFound);
        await RefusedAsync(ben.Client, HttpMethod.Post, $"/announcements/{id}/acknowledge", HttpStatusCode.NotFound);
        Assert.Equal(1, await CountAsync("ann.Receipt WHERE AnnouncementId = @id", id));
    }

    [IntegrationFact]
    public async Task Notifications_are_marked_read_one_by_one_or_all_at_once_by_their_owner()
    {
        var org = await SeedOrganizationAsync();
        var mia = await SignInAsync(await HireAsync(org, "1", "mia"));
        var ben = await SignInAsync(await HireAsync(org, "2", "ben"));
        foreach (var title in new[] { "One", "Two", "Three" })
        {
            await PublishAsync(title, mia.Id, acknowledge: false);
        }

        var first = (await GetAsync(mia, "/notifications?onlyUnread=true")).Rows();
        Assert.Equal(3, first.Length);
        await RefusedAsync(ben.Client, HttpMethod.Post, $"/notifications/{first[0].Text("id")}/read", HttpStatusCode.NotFound);
        Assert.Equal((3, 0), (await UnreadAsync(mia, "notifications"), await UnreadAsync(ben, "notifications")));

        await PostAsync(mia, $"/notifications/{first[0].Text("id")}/read", expected: HttpStatusCode.NoContent);
        Assert.Equal(2, await UnreadAsync(mia, "notifications"));
        Assert.True((await GetAsync(mia, "/notifications")).Rows().Single(row => row.Text("id") == first[0].Text("id")).Flag("isRead"));

        await PostAsync(ben, "/notifications/read-all", expected: HttpStatusCode.NoContent);
        Assert.Equal(2, await UnreadAsync(mia, "notifications"));
        await PostAsync(mia, "/notifications/read-all", expected: HttpStatusCode.NoContent);
        Assert.Equal(0, await UnreadAsync(mia, "notifications"));
    }

    /// <summary>The announcements of these tests carry no files.</summary>
    private sealed class NoFiles : IAnnouncementFileStorage
    {
        public Task SaveAsync(string key, byte[] content, CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken) => Task.FromResult<Stream?>(null);

        public Task DeleteAsync(string key, CancellationToken cancellationToken) => Task.CompletedTask;
    }
}
