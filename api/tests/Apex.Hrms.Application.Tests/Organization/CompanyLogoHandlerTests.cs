using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Organization.Companies;
using Apex.Hrms.Application.Organization.Companies.Logos;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.TestSupport;

namespace Apex.Hrms.Application.Tests.Organization;

/// <summary>
/// The company logo: uploaded under a new key and referenced by its address, the previous managed file removed only after the commit,
/// the row version enforced, served only under the company's current key, and removed
/// with the company.
/// </summary>
public sealed class CompanyLogoHandlerTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private ICompanyLogoHandler Logos => host.Get<ICompanyLogoHandler>();

    private async Task<CompanyDto> NewCompanyAsync() =>
        ResultAssert.Succeeded(await host.Get<ICreateHandler<CompanyCreateRequest, CompanyDto>>().HandleAsync(Requests.Company(), default));

    private Task<Result<CompanyDto>> Upload(CompanyDto company, byte[] content, string? rowVersion = null) =>
        Logos.UploadAsync(company.Id, new EvidenceUploadRequest(rowVersion ?? Requests.Version(company.RowVersion), "logo.png", content), default);

    private static string KeyOf(CompanyDto company) => CompanyLogoUrl.KeyOf(company.Id, company.LogoUrl)!;

    [Fact]
    public async Task An_upload_stores_the_file_under_a_new_key_and_points_the_logo_at_its_address()
    {
        var company = await NewCompanyAsync();
        var png = EvidenceSamples.PngImage(length: 256);

        var uploaded = ResultAssert.Succeeded(await Upload(company, png));

        var key = Assert.Single(host.Logos.Files.Keys);
        Assert.Equal($"/api/companies/{company.Id}/logo/{key}", uploaded.LogoUrl);
        Assert.Equal(png, host.Logos.Files[key]);
        Assert.False(uploaded.RowVersion.AsSpan().SequenceEqual(company.RowVersion));
        Assert.Contains(host.ActivityLog.Entries, entry => entry.Message == "Company \"Apex Holdings\" logo changed");
    }

    [Fact]
    public async Task A_new_upload_removes_the_previous_file_only_after_the_commit()
    {
        var first = ResultAssert.Succeeded(await Upload(await NewCompanyAsync(), EvidenceSamples.PngImage()));

        var second = ResultAssert.Succeeded(await Upload(first, EvidenceSamples.JpegImage()));

        Assert.NotEqual(KeyOf(first), KeyOf(second));
        Assert.Equal([KeyOf(first)], host.Logos.Deleted);
        Assert.Equal([KeyOf(second)], host.Logos.Files.Keys);
    }

    [Fact]
    public async Task A_stale_row_version_or_a_file_that_is_not_a_picture_stores_nothing()
    {
        var company = await NewCompanyAsync();
        var uploaded = ResultAssert.Succeeded(await Upload(company, EvidenceSamples.PngImage()));

        ResultAssert.Failed(await Upload(company, EvidenceSamples.JpegImage()), ErrorType.Conflict);
        ResultAssert.Failed(await Upload(uploaded, [1, 2, 3, 4]), ErrorType.Validation);

        Assert.Equal([KeyOf(uploaded)], host.Logos.Files.Keys);
    }

    [Fact]
    public async Task A_new_company_has_no_logo_and_an_upload_for_a_missing_company_is_not_found()
    {
        var company = await NewCompanyAsync();

        Assert.Null(company.LogoUrl);
        var missing = await Logos.UploadAsync(company.Id + 99, new EvidenceUploadRequest(Requests.Version(company.RowVersion), null, EvidenceSamples.PngImage()), default);
        ResultAssert.Failed(missing, ErrorType.NotFound);
    }

    [Fact]
    public async Task Remove_clears_the_logo_and_deletes_the_file_and_a_repeated_remove_is_not_a_conflict()
    {
        var uploaded = ResultAssert.Succeeded(await Upload(await NewCompanyAsync(), EvidenceSamples.PngImage()));

        var removed = ResultAssert.Succeeded(await Logos.RemoveAsync(uploaded.Id, Requests.Version(uploaded.RowVersion), default));
        var again = ResultAssert.Succeeded(await Logos.RemoveAsync(uploaded.Id, "AAAAAAAAAAA=", default));

        Assert.Null(removed.LogoUrl);
        Assert.Null(again.LogoUrl);
        Assert.Equal([KeyOf(uploaded)], host.Logos.Deleted);
        Assert.Empty(host.Logos.Files);
    }

    [Fact]
    public async Task Open_serves_only_the_current_key_with_the_type_its_bytes_show()
    {
        var company = ResultAssert.Succeeded(await Upload(await NewCompanyAsync(), EvidenceSamples.JpegImage()));

        var file = ResultAssert.Succeeded(await Logos.OpenAsync(company.Id, KeyOf(company), default));

        Assert.Equal("image/jpeg", file.ContentType);
        ResultAssert.Failed(await Logos.OpenAsync(company.Id, IEvidenceStorage.NewKey(), default), ErrorType.NotFound);
        ResultAssert.Failed(await Logos.OpenAsync(company.Id, "../secret", default), ErrorType.NotFound);
    }

    [Fact]
    public async Task Deleting_the_company_removes_its_logo_file_after_the_commit()
    {
        var company = ResultAssert.Succeeded(await Upload(await NewCompanyAsync(), EvidenceSamples.PngImage()));

        var deleted = await host.Get<IDeleteHandler<CompanyDto>>().HandleAsync(company.Id, Requests.Version(company.RowVersion), default);

        Assert.True(deleted.IsSuccess);

        Assert.Equal([KeyOf(company)], host.Logos.Deleted);
        Assert.Empty(host.Logos.Files);
    }
}
