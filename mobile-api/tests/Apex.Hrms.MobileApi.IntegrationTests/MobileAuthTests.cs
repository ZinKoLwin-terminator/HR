using System.Net;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>Sign-in and the session in <c>auth.UserToken</c>: refresh, sign-out, password change and every refusal.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileAuthTests : MobileApiTest
{
    private const string Sessions = "auth.UserToken t JOIN sec.AppUser u ON u.ExternalSubject = t.UserId WHERE t.LoginProvider = 'hrms-mobile' AND u.Id = @id";

    [IntegrationFact]
    public async Task An_employee_signs_in_by_code_or_email_and_sees_who_they_are()
    {
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));

        var byEmail = await OkAsync(Anonymous(), HttpMethod.Post, "/auth/login", Login(mia.Account.Email, mia.Account.Password, "tablet"));
        Assert.Equal(mia.Employee.EmployeeCode, byEmail.GetProperty("user").Text("employeeId"));
        Assert.Equal(2, await CountAsync(Sessions, mia.Account.AccountId));

        var me = await GetAsync(mia, "/auth/me");
        Assert.Equal(mia.Employee.EmployeeCode, me.GetProperty("user").Text("employeeId"));
        Assert.Equal(EmployeeRole, me.Text("roleName"));
        Assert.Contains("attendance:Create", me.GetProperty("permissions").EnumerateArray().Select(item => item.GetString()));
        Assert.DoesNotContain("leave:Approve", me.GetProperty("permissions").EnumerateArray().Select(item => item.GetString()));
    }

    [IntegrationFact]
    public async Task A_wrong_password_an_unknown_code_and_an_account_without_an_employee_get_the_same_refusal()
    {
        var employee = await SeedEmployeeAsync(await SeedOrganizationAsync());
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "mia"), roleName: EmployeeRole, employeeId: employee.Id);
        var office = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "office"));
        var phone = Anonymous();

        var wrong = await RefusedAsync(phone, HttpMethod.Post, "/auth/login", HttpStatusCode.Unauthorized, Login(employee.EmployeeCode, "not-the-password", "p"));
        var unknown = await RefusedAsync(phone, HttpMethod.Post, "/auth/login", HttpStatusCode.Unauthorized, Login("NOBODY-1", "not-the-password", "p"));
        var noEmployee = await RefusedAsync(phone, HttpMethod.Post, "/auth/login", HttpStatusCode.Unauthorized, Login(office.Email, office.Password, "p"));
        var empty = await RefusedAsync(phone, HttpMethod.Post, "/auth/login", HttpStatusCode.BadRequest, Login("", "", "p"));

        Assert.Equal(wrong.Text("message"), unknown.Text("message"));
        Assert.Equal(wrong.Text("message"), noEmployee.Text("message"));
        Assert.True(empty.HasFieldError("userName") && empty.HasFieldError("password"));
        Assert.Equal(0, await CountAsync(Sessions, account.AccountId));
        Assert.Equal(0, await CountAsync(Sessions, office.AccountId));
        Assert.Equal(1, await CountAsync("auth.[User] a JOIN sec.AppUser u ON u.ExternalSubject = a.Id WHERE a.AccessFailedCount = 1 AND u.Id = @id", account.AccountId));
    }

    [IntegrationFact]
    public async Task An_expired_access_token_is_renewed_with_the_refresh_token_and_a_used_one_ends_the_session()
    {
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));
        var first = await SignInAgainAsync(mia);
        Time.Advance(TimeSpan.FromMinutes(30));
        await RefusedAsync(mia.Client, HttpMethod.Get, "/auth/me", HttpStatusCode.Unauthorized);

        var phone = Anonymous();
        var second = await OkAsync(phone, HttpMethod.Post, "/auth/refresh", new { refreshToken = first.Text("refreshToken"), deviceId = mia.DeviceId });
        Assert.NotEqual(first.Text("refreshToken"), second.Text("refreshToken"));
        Authorize(mia.Client, second);
        await GetAsync(mia, "/auth/me");

        await RefusedAsync(phone, HttpMethod.Post, "/auth/refresh", HttpStatusCode.Unauthorized, new { refreshToken = second.Text("refreshToken"), deviceId = "another-phone" });
        await GetAsync(mia, "/auth/me");

        // The first token was replaced: using it again means somebody copied it, so the whole session ends.
        await RefusedAsync(phone, HttpMethod.Post, "/auth/refresh", HttpStatusCode.Unauthorized, new { refreshToken = first.Text("refreshToken"), deviceId = mia.DeviceId });
        await RefusedAsync(mia.Client, HttpMethod.Get, "/auth/me", HttpStatusCode.Unauthorized);
        await RefusedAsync(phone, HttpMethod.Post, "/auth/refresh", HttpStatusCode.Unauthorized, new { refreshToken = second.Text("refreshToken"), deviceId = mia.DeviceId });
        Assert.Equal(0, await CountAsync(Sessions, mia.Account.AccountId));
    }

    [IntegrationFact]
    public async Task Signing_out_ends_this_phone_at_once_and_leaves_the_other_one()
    {
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));
        var tokens = await SignInAgainAsync(mia);
        var tablet = mia with { Client = Anonymous(), DeviceId = "tablet" };
        await SignInAgainAsync(tablet);

        await PostAsync(mia, "/auth/logout", new { refreshToken = tokens.Text("refreshToken") }, HttpStatusCode.NoContent);

        await RefusedAsync(mia.Client, HttpMethod.Get, "/dashboard/summary", HttpStatusCode.Unauthorized);
        await RefusedAsync(Anonymous(), HttpMethod.Post, "/auth/refresh", HttpStatusCode.Unauthorized, new { refreshToken = tokens.Text("refreshToken"), deviceId = mia.DeviceId });
        await GetAsync(tablet, "/dashboard/summary");
        Assert.Equal(1, await CountAsync(Sessions, mia.Account.AccountId));
    }

    [IntegrationFact]
    public async Task Changing_the_password_keeps_this_phone_and_ends_the_others()
    {
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));
        var tablet = mia with { Client = Anonymous(), DeviceId = "tablet" };
        await SignInAgainAsync(tablet);
        var newPassword = TestAccounts.NewPassword();

        var refused = await RefusedAsync(mia.Client, HttpMethod.Post, "/auth/change-password", HttpStatusCode.BadRequest, new { currentPassword = "not-the-password", newPassword });
        Assert.True(refused.HasFieldError("currentPassword"));
        await GetAsync(tablet, "/auth/me");

        await PostAsync(mia, "/auth/change-password", new { currentPassword = mia.Account.Password, newPassword }, HttpStatusCode.NoContent);

        await GetAsync(mia, "/auth/me");
        await RefusedAsync(tablet.Client, HttpMethod.Get, "/auth/me", HttpStatusCode.Unauthorized);
        await RefusedAsync(Anonymous(), HttpMethod.Post, "/auth/login", HttpStatusCode.Unauthorized, Login(mia.Employee.EmployeeCode, mia.Account.Password, "p"));
        await OkAsync(Anonymous(), HttpMethod.Post, "/auth/login", Login(mia.Employee.EmployeeCode, newPassword, "p"));
    }

    [IntegrationFact]
    public async Task An_account_that_is_switched_off_loses_access_at_once()
    {
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));
        await GetAsync(mia, "/auth/me");

        await Sql.ExecuteAsync("UPDATE sec.AppUser SET Status = 'Inactive' WHERE Id = @id", ("@id", mia.Account.AccountId));

        await RefusedAsync(mia.Client, HttpMethod.Get, "/auth/me", HttpStatusCode.Unauthorized);
        await RefusedAsync(Anonymous(), HttpMethod.Post, "/auth/login", HttpStatusCode.Unauthorized, Login(mia.Employee.EmployeeCode, mia.Account.Password, "p"));
    }

    /// <summary>HR records the exit with the real command (as the web API does), while the leaver has the app open on two devices.</summary>
    [IntegrationTheory]
    [InlineData("Resigned")]
    [InlineData("Terminated")]
    public async Task Recording_an_exit_signs_the_leaver_out_of_every_phone_at_once(string status)
    {
        var org = await SeedOrganizationAsync();
        var mia = await SignInAsync(await SeedEmployeeAsync(org));
        var tokens = await SignInAgainAsync(mia);
        var tablet = mia with { Client = Anonymous(), DeviceId = "tablet" };
        await SignInAgainAsync(tablet);
        var colleague = await SignInAsync(await HireAsync(org, "2", "noah"));
        await GetAsync(mia, "/dashboard/summary");
        await GetAsync(tablet, "/dashboard/summary");

        var today = DateOnly.FromDateTime(Time.GetUtcNow().UtcDateTime);
        var exited = Succeeded(await RunCommand<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(mia.Id, Requests.Version(mia.Employee.RowVersion), today, status)));
        Assert.Equal(status, exited.EmploymentStatus);

        // The access tokens have not expired (the clock did not move): the exit alone ends them, for reading and for punching.
        await RefusedAsync(mia.Client, HttpMethod.Get, "/dashboard/summary", HttpStatusCode.Unauthorized);
        await RefusedAsync(mia.Client, HttpMethod.Post, "/attendance/check-in", HttpStatusCode.Unauthorized, new { });
        await RefusedAsync(tablet.Client, HttpMethod.Get, "/dashboard/summary", HttpStatusCode.Unauthorized);

        // Neither the refresh token nor the password opens a new session.
        await RefusedAsync(Anonymous(), HttpMethod.Post, "/auth/refresh", HttpStatusCode.Unauthorized, new { refreshToken = tokens.Text("refreshToken"), deviceId = mia.DeviceId });
        await RefusedAsync(Anonymous(), HttpMethod.Post, "/auth/login", HttpStatusCode.Unauthorized, Login(mia.Employee.EmployeeCode, mia.Account.Password, "p"));
        Assert.Equal(1, await CountAsync("sec.AppUser WHERE Status = 'Inactive' AND Id = @id", mia.Account.AccountId));

        await GetAsync(colleague, "/dashboard/summary");
    }

    [IntegrationFact]
    public async Task Without_a_token_no_module_answers()
    {
        var phone = Anonymous();
        foreach (var path in new[]
        {
            "/auth/me", "/dashboard/summary", "/attendance/today", "/attendance/history", "/leave/requests", "/leave/balances", "/payslips", "/fines",
            "/employees/me", "/employees/me/documents", "/notifications", "/announcements", "/attendance-adjustments", "/overtime", "/holidays", "/schedule",
            "/team/summary", "/team/requests/leave", "/performance/scorecards", "/grievances/my",
        })
        {
            await RefusedAsync(phone, HttpMethod.Get, path, HttpStatusCode.Unauthorized);
        }
    }
}
