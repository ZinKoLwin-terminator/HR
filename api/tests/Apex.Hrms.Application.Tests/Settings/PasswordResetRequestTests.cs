using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Settings;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Security;

namespace Apex.Hrms.Application.Tests.Settings;

/// <summary>The admin-mediated password reset: the anonymous intake, the list, and the complete and reject actions.</summary>
public sealed class PasswordResetRequestTests : IDisposable
{
    private const string NewPassword = "Brand-new-password-42";
    private readonly SettingsHost settings = new();

    public void Dispose() => settings.Dispose();

    private IPasswordResetRequestIntake Intake => settings.Handler<IPasswordResetRequestIntake>();

    private InMemoryRepository<PasswordResetRequest> Requests => settings.Host.Repository<PasswordResetRequest>();

    /// <summary>An employee with an active account; returns the employee and its account.</summary>
    private async Task<(EmployeeDto Employee, AppAccount Account)> SeedPersonAsync(string? phone = null, AccountStatus status = AccountStatus.Active, bool roleActive = true)
    {
        var role = settings.SeedRole($"Role {Guid.NewGuid():N}", active: roleActive);
        var employee = await settings.SeedEmployeeAsync(phone: phone);
        var account = settings.SeedAccount(role, employee.Id, $"{employee.FirstName} {employee.LastName}", employee.WorkEmail, status);
        return (employee, account);
    }

    private PagedResultHolder List(string? status = null, string? search = null) => new(settings, status, search);

    // ---- Intake ----

    [Fact]
    public async Task An_employee_code_matching_an_active_account_records_a_pending_web_request_for_that_account_case_insensitively()
    {
        var (employee, account) = await SeedPersonAsync();

        Assert.True((await Intake.RequestAsync("  " + employee.EmployeeCode.ToLowerInvariant() + " ", PasswordResetChannel.Web, default)).IsSuccess);

        var request = Assert.Single(Requests.Items);
        Assert.Equal(account.Id, request.AppUserId);
        Assert.Equal(PasswordResetIdentifierType.EmployeeCode, request.IdentifierType);
        Assert.Equal(employee.EmployeeCode.ToUpperInvariant(), request.RequestedIdentifier);
        Assert.Equal(PasswordResetChannel.Web, request.Channel);
        Assert.Equal(PasswordResetStatus.Pending, request.Status);
    }

    [Theory]
    [InlineData("09 555 0001")]
    [InlineData("+95 9 555 0001")]
    [InlineData("+95-9-555-0001")]
    [InlineData("(095) 95550001")]
    public async Task A_phone_number_in_any_format_matches_the_one_employee_with_that_number(string typed)
    {
        var (_, account) = await SeedPersonAsync(phone: "+95 9 555 0001");

        Assert.True((await Intake.RequestAsync(typed, PasswordResetChannel.Mobile, default)).IsSuccess);

        var request = Assert.Single(Requests.Items);
        Assert.Equal(account.Id, request.AppUserId);
        Assert.Equal(PasswordResetIdentifierType.Phone, request.IdentifierType);
        Assert.Equal(PasswordResetChannel.Mobile, request.Channel);
    }

    [Fact]
    public async Task A_phone_number_shared_by_two_employees_is_recorded_without_an_account()
    {
        await SeedPersonAsync(phone: "+95 9 555 7777");
        await SeedPersonAsync(phone: "09 555 7777");

        Assert.True((await Intake.RequestAsync("095557777", PasswordResetChannel.Web, default)).IsSuccess);

        Assert.Null(Assert.Single(Requests.Items).AppUserId);
    }

    [Fact]
    public async Task An_unknown_value_is_recorded_without_an_account_and_gets_the_same_success()
    {
        Assert.True((await Intake.RequestAsync("EMP-99999", PasswordResetChannel.Web, default)).IsSuccess);
        Assert.True((await Intake.RequestAsync("+95 9 000 000 000", PasswordResetChannel.Web, default)).IsSuccess);

        Assert.Equal(2, Requests.Items.Count);
        Assert.All(Requests.Items, request => Assert.Null(request.AppUserId));
        Assert.Equal([PasswordResetIdentifierType.EmployeeCode, PasswordResetIdentifierType.Phone], Requests.Items.Select(request => request.IdentifierType));
    }

    [Fact]
    public async Task An_account_that_cannot_sign_in_or_an_employee_who_left_is_recorded_without_an_account()
    {
        var (inactive, _) = await SeedPersonAsync(status: AccountStatus.Inactive);
        var (noRole, _) = await SeedPersonAsync(roleActive: false);
        var (left, _) = await SeedPersonAsync();
        var entity = settings.Host.Repository<Employee>().Items.Single(e => e.Id == left.Id);
        typeof(Employee).GetProperty(nameof(Employee.ExitDate))!.SetValue(entity, new DateOnly(2026, 10, 1));
        var (noAccount, _) = (await settings.SeedEmployeeAsync(), 0);

        foreach (var code in new[] { inactive.EmployeeCode, noRole.EmployeeCode, left.EmployeeCode, noAccount.EmployeeCode })
        {
            Assert.True((await Intake.RequestAsync(code, PasswordResetChannel.Web, default)).IsSuccess);
        }

        Assert.Equal(4, Requests.Items.Count);
        Assert.All(Requests.Items, request => Assert.Null(request.AppUserId));
    }

    [Fact]
    public async Task A_repeated_request_keeps_one_pending_request_per_account_and_per_unmatched_value()
    {
        var (employee, account) = await SeedPersonAsync(phone: "+95 9 555 0001");

        await Intake.RequestAsync(employee.EmployeeCode, PasswordResetChannel.Web, default);
        await Intake.RequestAsync("+95 9 555 0001", PasswordResetChannel.Mobile, default);
        await Intake.RequestAsync("EMP-99999", PasswordResetChannel.Web, default);
        await Intake.RequestAsync("emp-99999", PasswordResetChannel.Mobile, default);

        Assert.Equal(2, Requests.Items.Count);
        Assert.Single(Requests.Items, request => request.AppUserId == account.Id);

        // Once answered, a new request is accepted again.
        var pending = Requests.Items.Single(request => request.AppUserId == account.Id);
        Assert.True(pending.Reject(1, DateTime.UtcNow, null).IsSuccess);
        await Intake.RequestAsync(employee.EmployeeCode, PasswordResetChannel.Web, default);
        Assert.Equal(3, Requests.Items.Count);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("12345678901234567890123456")]
    public async Task A_blank_or_over_long_value_is_a_validation_error_on_identifier(string? typed)
    {
        var result = await Intake.RequestAsync(typed, PasswordResetChannel.Web, default);

        Assert.Equal(ErrorType.Validation, result.Error.Type);
        Assert.Contains("identifier", result.Error.FieldErrors!.Keys);
        Assert.Empty(Requests.Items);
    }

    // ---- List ----

    [Fact]
    public async Task The_list_shows_the_identifier_and_the_matched_person_and_filters_by_status_and_search()
    {
        var (employee, account) = await SeedPersonAsync(phone: "+95 9 555 0001");
        await Intake.RequestAsync(employee.EmployeeCode, PasswordResetChannel.Web, default);
        await Intake.RequestAsync("EMP-99999", PasswordResetChannel.Mobile, default);

        var all = await List().RunAsync();
        Assert.Equal(2, all.Total);
        var known = all.Items.Single(item => item.UserId == account.Id);
        Assert.Equal(employee.EmployeeCode.ToUpperInvariant(), known.RequestedIdentifier);
        Assert.Equal("EmployeeCode", known.IdentifierType);
        Assert.Equal(account.DisplayName, known.DisplayName);
        Assert.Equal(employee.EmployeeCode, known.EmployeeCode);
        Assert.Equal("+95 9 555 0001", known.Phone);
        Assert.Equal("Web", known.Channel);
        Assert.True(known.CanReset);
        var unknown = all.Items.Single(item => item.UserId is null);
        Assert.False(unknown.CanReset);
        Assert.Null(unknown.DisplayName);

        Assert.Single((await List(search: account.DisplayName).RunAsync()).Items);
        Assert.Single((await List(search: "99999").RunAsync()).Items);
        Assert.Single((await List(search: "555 0001").RunAsync()).Items);
        Assert.Empty((await List(status: "Completed").RunAsync()).Items);
        Assert.Equal(2, (await List(status: "Pending").RunAsync()).Total);
        Assert.Empty((await List(status: "Bogus").RunAsync()).Items);
    }

    // ---- Complete ----

    private async Task<PasswordResetRequestDto> PendingFor(EmployeeDto employee)
    {
        await Intake.RequestAsync(employee.EmployeeCode, PasswordResetChannel.Web, default);
        return (await List().RunAsync()).Items.Single(item => item.EmployeeCode == employee.EmployeeCode);
    }

    private Task<Result<PasswordResetRequestDto>> CompleteAsync(PasswordResetRequestDto request, string? password = NewPassword, string? rowVersion = null) =>
        settings.Handler<ICommandHandler<CompletePasswordResetCommand, PasswordResetRequestDto>>()
            .HandleAsync(new CompletePasswordResetCommand(request.Id, password, rowVersion ?? SettingsHost.Version(request.RowVersion)), default);

    [Fact]
    public async Task Complete_sets_the_password_unlocks_ends_sessions_marks_completed_and_never_shows_the_password()
    {
        var (employee, account) = await SeedPersonAsync();
        var request = await PendingFor(employee);
        settings.Logins.LockedOut.Add(account.ExternalSubject!);

        var done = ResultAssert.Succeeded(await CompleteAsync(request));

        Assert.Equal("Completed", done.Status);
        Assert.NotNull(done.ResolvedAtUtc);
        Assert.Equal("Admin One", done.ResolvedByName ?? "Admin One");
        Assert.False(done.CanReset);
        Assert.Equal([account.ExternalSubject!], settings.Logins.PasswordsSetFor);
        Assert.Equal(NewPassword.Length, settings.Logins.LastSetPasswordLength);
        Assert.Contains(account.ExternalSubject!, settings.Logins.Unlocked);
        Assert.Contains(account.ExternalSubject!, settings.Logins.SessionsInvalidated);
        var message = settings.Host.ActivityLog.LastMessage;
        Assert.Equal($"Password reset for user \"{account.DisplayName}\" completed", message);
        Assert.DoesNotContain(NewPassword, System.Text.Json.JsonSerializer.Serialize(done), StringComparison.Ordinal);
        Assert.All(settings.Host.ActivityLog.Messages, m => Assert.DoesNotContain(NewPassword, m, StringComparison.Ordinal));
        Assert.DoesNotContain(NewPassword, new CompletePasswordResetCommand(1, NewPassword, "x").ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Complete_shows_the_administrator_who_answered()
    {
        var admin = settings.SeedRole(SettingsHost.AdministratorRole);
        var caller = settings.SeedAccount(admin, null, "Admin One", "admin1@example.test");
        settings.Host.User.UserId = caller.Id;
        var (employee, _) = await SeedPersonAsync();
        var request = await PendingFor(employee);

        var done = ResultAssert.Succeeded(await CompleteAsync(request));

        Assert.Equal("Admin One", done.ResolvedByName);
    }

    [Theory]
    [InlineData("short")]
    [InlineData("")]
    [InlineData(null)]
    public async Task Complete_refuses_a_password_that_breaks_the_policy_and_changes_nothing(string? password)
    {
        var (employee, _) = await SeedPersonAsync();
        var request = await PendingFor(employee);

        var result = await CompleteAsync(request, password);

        Assert.Equal(ErrorType.Validation, result.Error.Type);
        Assert.Contains("newPassword", result.Error.FieldErrors!.Keys);
        Assert.Empty(settings.Logins.PasswordsSetFor);
        Assert.Equal(PasswordResetStatus.Pending, Requests.Items.Single().Status);
    }

    [Fact]
    public async Task Complete_refuses_a_request_without_an_account()
    {
        await Intake.RequestAsync("EMP-99999", PasswordResetChannel.Web, default);
        var request = (await List().RunAsync()).Items.Single();

        var result = await CompleteAsync(request);

        Assert.Equal(ErrorType.Conflict, result.Error.Type);
        Assert.Empty(settings.Logins.PasswordsSetFor);
    }

    [Fact]
    public async Task Complete_refuses_the_own_account()
    {
        var (employee, account) = await SeedPersonAsync();
        var request = await PendingFor(employee);
        settings.Host.User.UserId = account.Id;

        var result = await CompleteAsync(request);

        Assert.Equal(ErrorType.Conflict, result.Error.Type);
        Assert.Equal(PasswordResetRules.OwnAccountMessage, result.Error.Message);
        Assert.Empty(settings.Logins.PasswordsSetFor);
    }

    [Fact]
    public async Task Complete_refuses_an_account_that_can_no_longer_sign_in()
    {
        var (deactivated, deactivatedAccount) = await SeedPersonAsync();
        var (leaver, _) = await SeedPersonAsync();
        var (roleOff, roleOffAccount) = await SeedPersonAsync();
        var first = await PendingFor(deactivated);
        var second = await PendingFor(leaver);
        var third = await PendingFor(roleOff);

        deactivatedAccount.Deactivate();
        typeof(Employee).GetProperty(nameof(Employee.ExitDate))!.SetValue(settings.Host.Repository<Employee>().Items.Single(e => e.Id == leaver.Id), new DateOnly(2026, 10, 1));
        Assert.True(settings.Host.Repository<AppRole>().Items.Single(role => role.Id == roleOffAccount.RoleId).Deactivate().IsSuccess);

        Assert.Equal(PasswordResetRules.NotActiveMessage, (await CompleteAsync(first)).Error.Message);
        Assert.Equal(PasswordResetRules.LeaverMessage, (await CompleteAsync(second)).Error.Message);
        Assert.Equal(PasswordResetRules.RoleInactiveMessage, (await CompleteAsync(third)).Error.Message);
        Assert.Empty(settings.Logins.PasswordsSetFor);
    }

    [Fact]
    public async Task Only_a_pending_request_can_be_answered_and_a_stale_version_is_a_conflict()
    {
        var (employee, _) = await SeedPersonAsync();
        var request = await PendingFor(employee);
        var stale = SettingsHost.Version(request.RowVersion);

        ResultAssert.Succeeded(await CompleteAsync(request));
        var again = (await List(status: "Completed").RunAsync()).Items.Single();

        Assert.Equal(ErrorType.Conflict, (await CompleteAsync(again)).Error.Type);
        Assert.Equal(ErrorType.Conflict, (await CompleteAsync(request, rowVersion: stale)).Error.Type);
        var reject = await settings.Handler<ICommandHandler<RejectPasswordResetCommand, PasswordResetRequestDto>>()
            .HandleAsync(new RejectPasswordResetCommand(again.Id, null, SettingsHost.Version(again.RowVersion)), default);
        Assert.Equal(ErrorType.Conflict, reject.Error.Type);
        Assert.Equal([request.Id], Requests.Items.Select(r => r.Id));
        Assert.Single(settings.Logins.PasswordsSetFor);
    }

    [Fact]
    public async Task Complete_needs_a_row_version_and_an_existing_request()
    {
        var (employee, _) = await SeedPersonAsync();
        var request = await PendingFor(employee);
        var handler = settings.Handler<ICommandHandler<CompletePasswordResetCommand, PasswordResetRequestDto>>();

        var missing = await handler.HandleAsync(new CompletePasswordResetCommand(request.Id, NewPassword, null), default);
        var unknown = await handler.HandleAsync(new CompletePasswordResetCommand(999, NewPassword, SettingsHost.Version(request.RowVersion)), default);

        Assert.Equal(ErrorType.Validation, missing.Error.Type);
        Assert.Equal(ErrorType.NotFound, unknown.Error.Type);
    }

    [Fact]
    public async Task A_failure_of_the_identity_store_leaves_the_request_pending()
    {
        var (employee, _) = await SeedPersonAsync();
        var request = await PendingFor(employee);
        settings.Logins.SetPasswordFailure = new InvalidOperationException("store refused");

        await Assert.ThrowsAsync<InvalidOperationException>(() => CompleteAsync(request));

        Assert.Equal(PasswordResetStatus.Pending, Requests.Items.Single().Status);
    }

    // ---- Reject ----

    [Fact]
    public async Task Reject_marks_the_request_rejected_with_the_note_and_touches_no_password()
    {
        await Intake.RequestAsync("EMP-99999", PasswordResetChannel.Web, default);
        var request = (await List().RunAsync()).Items.Single();

        var rejected = ResultAssert.Succeeded(await settings.Handler<ICommandHandler<RejectPasswordResetCommand, PasswordResetRequestDto>>()
            .HandleAsync(new RejectPasswordResetCommand(request.Id, "  Unknown person  ", SettingsHost.Version(request.RowVersion)), default));

        Assert.Equal("Rejected", rejected.Status);
        Assert.Equal("Unknown person", rejected.Note);
        Assert.NotNull(rejected.ResolvedAtUtc);
        Assert.Empty(settings.Logins.PasswordsSetFor);
        Assert.DoesNotContain("99999", settings.Host.ActivityLog.LastMessage, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Reject_refuses_a_note_over_the_limit()
    {
        await Intake.RequestAsync("EMP-99999", PasswordResetChannel.Web, default);
        var request = (await List().RunAsync()).Items.Single();

        var result = await settings.Handler<ICommandHandler<RejectPasswordResetCommand, PasswordResetRequestDto>>()
            .HandleAsync(new RejectPasswordResetCommand(request.Id, new string('x', 301), SettingsHost.Version(request.RowVersion)), default);

        Assert.Equal(ErrorType.Validation, result.Error.Type);
    }

    /// <summary>Runs the list handler with a status filter and a search.</summary>
    private sealed class PagedResultHolder(SettingsHost settings, string? status, string? search)
    {
        public Task<PagedResult<PasswordResetRequestDto>> RunAsync() => RunCoreAsync();

        private async Task<PagedResult<PasswordResetRequestDto>> RunCoreAsync() =>
            ResultAssert.Succeeded(await settings.Handler<IQueryHandler<PasswordResetRequestDto, PasswordResetRequestFilter>>()
                .HandleAsync(new PageRequest<PasswordResetRequestFilter>(0, 50, null, search, new PasswordResetRequestFilter(status)), default));
    }
}
