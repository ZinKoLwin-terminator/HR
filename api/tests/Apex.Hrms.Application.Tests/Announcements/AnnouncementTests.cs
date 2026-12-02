using Apex.Hrms.Application.Announcements;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Security;
using Apex.Hrms.TestSupport;

namespace Apex.Hrms.Application.Tests.Announcements;

/// <summary>Announcements through the real handlers. Now is 2026-11-09 09:00 UTC. All people are fictional.</summary>
public sealed class AnnouncementTests : IDisposable
{
    private readonly World world = new();

    private TestHost Host => world.Host;

    private IAnnouncementHandler Handler => Host.Get<IAnnouncementHandler>();

    private IMyAnnouncements Mine => Host.Get<IMyAnnouncements>();

    private FakeNotificationWriter Writer => Host.Get<FakeNotificationWriter>();

    public void Dispose() => world.Dispose();

    private static AnnouncementRequest Request(bool all = true, params AudienceTargetDto[] audience) => new(
        "  Office closed  ", "The office is closed on Friday.", "Line one\nLine two", "Holiday", "Important", false, true, all, audience, null);

    private static string Version(AnnouncementDto dto) => Requests.Version(dto.RowVersion);

    private async Task<AnnouncementDto> Create(AnnouncementRequest? request = null) =>
        ResultAssert.Succeeded(await Handler.CreateAsync(request ?? Request(), default));

    private async Task<AnnouncementDto> Publish(AnnouncementDto draft, DateTimeOffset? at = null) =>
        ResultAssert.Succeeded(await Handler.PublishAsync(draft.Id, Version(draft), at, default));

    private void SignInAs(int userId, int? employeeId)
    {
        Host.User.UserId = userId;
        Host.User.EmployeeId = employeeId;
    }

    [Fact]
    public async Task A_draft_is_trimmed_and_tells_nobody()
    {
        var draft = await Create();

        Assert.Equal(("Office closed", "Draft", true), (draft.Title, draft.State, draft.AppliesToAll));
        Assert.Empty(Writer.Sent);
        Assert.Empty(ResultAssert.Succeeded(await Mine.QueryAsync(0, 10, false, default)).Items);
    }

    [Fact]
    public async Task Wrong_fields_are_reported_together()
    {
        var error = (await Handler.CreateAsync(
            Request(all: false, new AudienceTargetDto("Planet", 1)) with { Category = "Gossip", Priority = null }, default)).Error;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal(["audience", "category", "priority"], error.FieldErrors!.Keys.Order());
        Assert.Contains("audience", (await Handler.CreateAsync(Request(all: false), default)).Error.FieldErrors!.Keys);
        Assert.Contains("audience", (await Handler.CreateAsync(Request(all: false, new AudienceTargetDto("Branch", 999)), default)).Error.FieldErrors!.Keys);
    }

    [Fact]
    public async Task Publishing_tells_the_audience_once_and_only_those_who_can_sign_in()
    {
        var (inside, outside) = await world.SeedTwoDepartmentsAsync();
        var draft = await Create(Request(all: false, new AudienceTargetDto("Department", inside.Employee.DepartmentId), new AudienceTargetDto("Employee", inside.Employee.Id)));

        var published = await Publish(draft);

        Assert.Equal(("Published", 1), (published.State, published.RecipientCount));
        var sent = Assert.Single(Writer.Sent);
        Assert.Equal((inside.UserId, "Office closed", $"/my/announcements/{draft.Id}"), (sent.UserId, sent.Content.Title, sent.Content.Link));
        Assert.Equal(ErrorType.Conflict, (await Handler.PublishAsync(draft.Id, Version(published), null, default)).Error.Type);

        SignInAs(inside.UserId, inside.Employee.Id);
        Assert.Single(ResultAssert.Succeeded(await Mine.QueryAsync(0, 10, false, default)).Items);
        SignInAs(outside.UserId, outside.Employee.Id);
        Assert.Empty(ResultAssert.Succeeded(await Mine.QueryAsync(0, 10, false, default)).Items);
        Assert.Equal(ErrorType.NotFound, (await Mine.GetAsync(draft.Id, default)).Error.Type);
        Assert.Equal(ErrorType.NotFound, (await Mine.MarkReadAsync(draft.Id, default)).Error.Type);
        Assert.Equal(ErrorType.NotFound, (await Mine.AcknowledgeAsync(draft.Id, default)).Error.Type);
    }

    [Fact]
    public async Task A_future_time_schedules_and_can_be_taken_back()
    {
        var draft = await Create();

        var scheduled = await Publish(draft, Host.Clock.UtcNow.AddHours(1));

        Assert.Equal("Scheduled", scheduled.State);
        Assert.Empty(Writer.Sent);
        Assert.Empty(ResultAssert.Succeeded(await Mine.QueryAsync(0, 10, false, default)).Items);
        Assert.Equal(ErrorType.Conflict, (await Handler.UpdateAsync(draft.Id, Request() with { RowVersion = Version(scheduled) }, default)).Error.Type);
        var back = ResultAssert.Succeeded(await Handler.UnscheduleAsync(draft.Id, Version(scheduled), default));
        Assert.Equal(("Draft", (DateTimeOffset?)null), (back.State, back.PublishAt));
    }

    [Fact]
    public async Task Reading_is_recorded_once_and_acknowledging_needs_to_be_asked_for()
    {
        var (person, _) = await world.SeedTwoDepartmentsAsync();
        var asks = await Publish(await Create());
        var plain = await Publish(await Create(Request() with { RequiresAck = false }));
        SignInAs(person.UserId, person.Employee.Id);

        Assert.Equal(2, ResultAssert.Succeeded(await Mine.UnreadCountAsync(default)));
        Assert.True((await Mine.MarkReadAsync(asks.Id, default)).IsSuccess);
        Host.Clock.TimeNow = new TimeOnly(10, 0);
        Assert.True((await Mine.MarkReadAsync(asks.Id, default)).IsSuccess);
        Assert.True((await Mine.AcknowledgeAsync(asks.Id, default)).IsSuccess);
        Assert.True((await Mine.AcknowledgeAsync(asks.Id, default)).IsSuccess);

        var receipt = Assert.Single(Host.Repository<AnnouncementReceipt>().Items);
        Assert.Equal((9, 10), (receipt.ReadAtUtc.Hour, receipt.AcknowledgedAtUtc!.Value.Hour));
        Assert.Equal(1, ResultAssert.Succeeded(await Mine.UnreadCountAsync(default)));
        Assert.Equal(ErrorType.Conflict, (await Mine.AcknowledgeAsync(plain.Id, default)).Error.Type);
        var detail = ResultAssert.Succeeded(await Mine.GetAsync(asks.Id, default));
        Assert.Equal("Line one\nLine two", detail.Body);
        Assert.NotNull(detail.AcknowledgedAt);

        var readers = ResultAssert.Succeeded(await Host.Get<IAnnouncementReader>().ReadersAsync(
            asks.Id, new PageRequest<AnnouncementReaderFilter>(0, 10, null, null, new AnnouncementReaderFilter("Acknowledged")), default));
        Assert.Equal(person.UserId, Assert.Single(readers.Items).UserId);
        var stats = ResultAssert.Succeeded(await Host.Get<IAnnouncementReader>().GetAsync(asks.Id, default));
        Assert.Equal((2, 1, 1), (stats.RecipientCount, stats.ReadCount, stats.AcknowledgedCount));
    }

    [Fact]
    public async Task Expired_and_withdrawn_ones_are_gone_for_the_employee()
    {
        var expiring = await Publish(await Create(Request() with { ExpiresAt = Host.Clock.UtcNow.AddMinutes(30) }));
        var withdrawn = await Publish(await Create());
        ResultAssert.Succeeded(await Handler.WithdrawAsync(withdrawn.Id, Version(withdrawn), default));
        Assert.Single(ResultAssert.Succeeded(await Mine.QueryAsync(0, 10, false, default)).Items);

        Host.Clock.TimeNow = new TimeOnly(10, 0);

        Assert.Empty(ResultAssert.Succeeded(await Mine.QueryAsync(0, 10, false, default)).Items);
        Assert.Equal("Expired", ResultAssert.Succeeded(await Host.Get<IAnnouncementReader>().GetAsync(expiring.Id, default)).State);
        var late = await Create(Request() with { ExpiresAt = Host.Clock.UtcNow.AddMinutes(-1) });
        Assert.Contains("expiresAt", (await Handler.PublishAsync(late.Id, Version(late), null, default)).Error.FieldErrors!.Keys);
    }

    [Fact]
    public async Task Pinned_ones_come_first()
    {
        var pinned = await Publish(await Create());
        Host.Clock.TimeNow = new TimeOnly(10, 0);
        var newer = await Publish(await Create());
        ResultAssert.Succeeded(await Handler.PinAsync(pinned.Id, Version(pinned), true, default));

        Assert.Equal([pinned.Id, newer.Id], ResultAssert.Succeeded(await Mine.QueryAsync(0, 10, false, default)).Items.Select(item => item.Id));
    }

    [Fact]
    public async Task Files_belong_to_a_draft_are_checked_by_content_and_seen_only_by_the_audience()
    {
        var (inside, outside) = await world.SeedTwoDepartmentsAsync();
        var draft = await Create(Request(all: false, new AudienceTargetDto("Employee", inside.Employee.Id)));

        async Task<Result<AnnouncementDto>> Add(string name, byte[] content, bool cover = false) =>
            await Handler.AddFileAsync(draft.Id, cover, new EvidenceUploadRequest(Version(draft), name, content), default);

        Assert.Equal("Allowed files are PDF, PNG and JPEG, up to 10 MB.", (await Add("notes.docx", EvidenceSamples.Docx())).Error.Message);
        Assert.Equal("A cover must be a PNG or JPEG picture.", (await Add("a.pdf", EvidenceSamples.Pdf(), cover: true)).Error.Message);
        draft = ResultAssert.Succeeded(await Add("cover.png", EvidenceSamples.Png(), cover: true));
        Assert.Equal(ErrorType.Conflict, (await Add("second.png", EvidenceSamples.Png(), cover: true)).Error.Type);
        draft = ResultAssert.Succeeded(await Add("a.pdf", EvidenceSamples.Pdf()));
        Assert.Equal(2, Host.Get<FakeAnnouncementFileStorage>().Files.Count);

        var file = draft.Files[1];
        SignInAs(inside.UserId, inside.Employee.Id);
        Assert.Equal(ErrorType.NotFound, (await Mine.DownloadAsync(file.Id, default)).Error.Type); // still a draft
        var published = await Publish(draft);
        Assert.Equal("a.pdf", ResultAssert.Succeeded(await Mine.DownloadAsync(file.Id, default)).FileName);
        Assert.Equal(ErrorType.Conflict, (await Handler.RemoveFileAsync(file.Id, Version(published), default)).Error.Type);
        SignInAs(outside.UserId, outside.Employee.Id);
        Assert.Equal(ErrorType.NotFound, (await Mine.DownloadAsync(file.Id, default)).Error.Type);
    }

    [Fact]
    public async Task A_file_whose_record_fails_to_save_is_removed_again()
    {
        var draft = await Create();
        Host.UnitOfWork.FailNextSaveWith = AppError.Conflict("Changed meanwhile.");

        Assert.True((await Handler.AddFileAsync(draft.Id, false, new EvidenceUploadRequest(Version(draft), "a.pdf", EvidenceSamples.Pdf()), default)).IsFailure);

        Assert.Empty(Host.Get<FakeAnnouncementFileStorage>().Files);
    }

    [Fact]
    public async Task Only_a_draft_is_deleted_with_its_files_and_a_stale_version_is_refused()
    {
        var draft = await Create();
        var withFile = ResultAssert.Succeeded(await Handler.AddFileAsync(draft.Id, false, new EvidenceUploadRequest(Version(draft), "a.pdf", EvidenceSamples.Pdf()), default));
        var published = await Publish(await Create());

        Assert.Equal(ErrorType.Conflict, (await Handler.DeleteAsync(draft.Id, Version(draft), default)).Error.Type);
        Assert.Equal(ErrorType.Conflict, (await Handler.DeleteAsync(published.Id, Version(published), default)).Error.Type);
        Assert.True((await Handler.DeleteAsync(draft.Id, Version(withFile), default)).IsSuccess);
        Assert.Empty(Host.Get<FakeAnnouncementFileStorage>().Files);
    }

    private sealed record Person(int UserId, EmployeeDto Employee);

    /// <summary>Two people with accounts in two departments, and a third who cannot sign in.</summary>
    private sealed class World : IDisposable
    {
        public TestHost Host { get; } = new();

        public void Dispose() => Host.Dispose();

        public async Task<(Person Inside, Person Outside)> SeedTwoDepartmentsAsync()
        {
            var org = await Host.SeedOrgAsync();
            var other = await Host.CreateDepartmentAsync(org.Company.Id, org.Branch.Id, "FIN");
            var position = await Host.CreatePositionAsync(other.Id, org.Grade.Id, "ACC");
            var inside = await Host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, email: "inside@example.test"));
            var outside = await Host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, email: "outside@example.test") with { DepartmentId = other.Id, PositionId = position.Id });
            var gone = await Host.CreateEmployeeAsync(EmployeeFixtures.NewEmployee(org, email: "gone@example.test"));
            var role = AppRole.Create(new RoleDetails("Staff", "Fictional role"), RecordStatus.Active).Value;
            Host.Repository<AppRole>().Add(role);

            int Account(EmployeeDto employee, AccountStatus status)
            {
                var account = AppAccount.Create(employee.Id, employee.WorkEmail, employee.WorkEmail, role.Id, $"seed-{employee.Id}", status);
                Host.Repository<AppAccount>().Add(account);
                return account.Id;
            }

            var insideId = Account(inside, AccountStatus.Active);
            var outsideId = Account(outside, AccountStatus.Active);
            Account(gone, AccountStatus.Inactive); // same department, cannot sign in
            return (new Person(insideId, inside), new Person(outsideId, outside));
        }
    }
}
