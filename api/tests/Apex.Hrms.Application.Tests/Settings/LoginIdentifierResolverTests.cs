using Apex.Hrms.Application.Settings;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Security;

namespace Apex.Hrms.Application.Tests.Settings;

/// <summary>Sign-in by employee code or phone number: which identity user a name leads to.</summary>
public sealed class LoginIdentifierResolverTests : IDisposable
{
    private readonly SettingsHost settings = new();

    public void Dispose() => settings.Dispose();

    private ILoginIdentifierResolver Resolver => settings.Handler<ILoginIdentifierResolver>();

    private async Task<(string Code, AppAccount Account)> SeedAsync(string? phone = null)
    {
        var role = settings.SeedRole($"Role {Guid.NewGuid():N}", active: true);
        var employee = await settings.SeedEmployeeAsync(phone: phone);
        var account = settings.SeedAccount(role, employee.Id, employee.FirstName, employee.WorkEmail, AccountStatus.Active);
        return (employee.EmployeeCode, account);
    }

    [Fact]
    public async Task An_employee_code_finds_the_identity_user_whatever_its_case_or_spaces()
    {
        var (code, account) = await SeedAsync();

        Assert.Equal(account.ExternalSubject, await Resolver.FindIdentitySubjectAsync($"  {code.ToLowerInvariant()} ", default));
    }

    [Theory]
    [InlineData("09 555 0001")]
    [InlineData("+95 9 555 0001")]
    public async Task A_phone_number_in_any_format_finds_the_identity_user(string typed)
    {
        var (_, account) = await SeedAsync(phone: "+95 9 555 0001");

        Assert.Equal(account.ExternalSubject, await Resolver.FindIdentitySubjectAsync(typed, default));
    }

    [Fact]
    public async Task A_phone_number_shared_by_two_employees_finds_nobody()
    {
        await SeedAsync(phone: "+95 9 555 7777");
        await SeedAsync(phone: "09 555 7777");

        Assert.Null(await Resolver.FindIdentitySubjectAsync("095557777", default));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("NOPE-404")]
    [InlineData("0000000")]
    public async Task Blank_or_unknown_names_find_nobody(string typed)
    {
        await SeedAsync();

        Assert.Null(await Resolver.FindIdentitySubjectAsync(typed, default));
    }
}
