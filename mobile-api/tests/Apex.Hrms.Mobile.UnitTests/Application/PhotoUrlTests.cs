using Apex.Hrms.Mobile.Application.SelfService;

namespace Apex.Hrms.Mobile.UnitTests.Application;

/// <summary>
/// The <c>profilePhotoUrl</c> of the caller's own employee (login/me user, profile, dashboard headline): the web API's managed photo
/// address becomes the mobile route, an external http(s) address stays, anything else is null.
/// </summary>
public sealed class PhotoUrlTests
{
    private const int Own = 42;
    private const string Key = "0123456789abcdef0123456789abcdef";

    [Fact]
    public void The_own_managed_photo_becomes_the_mobile_route_with_its_key() =>
        Assert.Equal("/api/v1/employees/me/photo/" + Key, MobilePhotoUrl.ForSelf(Own, $"/api/employees/{Own}/photo/{Key}"));

    [Theory]
    [InlineData("https://cdn.example.test/photos/aye-chan.jpg")]
    [InlineData("http://intranet.example.test/photos/42.png")]
    [InlineData("HTTPS://cdn.example.test/p.jpg")]
    public void An_external_http_address_is_passed_on_unchanged(string url) =>
        Assert.Equal(url, MobilePhotoUrl.ForSelf(Own, url));

    [Fact]
    public void An_external_address_is_trimmed() =>
        Assert.Equal("https://cdn.example.test/p.jpg", MobilePhotoUrl.ForSelf(Own, "  https://cdn.example.test/p.jpg "));

    [Theory]
    [InlineData("/api/employees/43/photo/" + Key)] // another employee's managed photo
    [InlineData("/api/employees/4/photo/" + Key)]
    [InlineData("/api/employees/42/photo/0123456789ABCDEF0123456789ABCDEF")] // not a storage key
    [InlineData("/api/employees/42/photo/0123456789abcdef")]
    [InlineData("/api/v1/employees/me/photo/" + Key)]
    [InlineData("/photos/42.jpg")]
    [InlineData("photos/42.jpg")]
    [InlineData("//cdn.example.test/p.jpg")]
    [InlineData("ftp://files.example.test/p.jpg")]
    [InlineData("javascript:alert(1)")]
    [InlineData("file:///C:/photos/p.jpg")]
    [InlineData("https://")]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    public void Anything_else_is_no_photo(string? url) =>
        Assert.Null(MobilePhotoUrl.ForSelf(Own, url));

    [Fact]
    public void A_managed_address_needs_the_callers_employee() =>
        Assert.Null(MobilePhotoUrl.ForSelf(null, $"/api/employees/{Own}/photo/{Key}"));
}
