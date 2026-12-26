using System.Net;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.IntegrationTests.Support;
using Apex.Hrms.MobileApi.IntegrationTests.Support;

namespace Apex.Hrms.MobileApi.IntegrationTests;

/// <summary>The caller's own profile: what they may change, that nothing else moves, and that nobody else is touched.</summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class MobileProfileTests : MobileApiTest
{
    [IntegrationFact]
    public async Task The_contact_and_the_emergency_contact_are_changed_and_the_rest_stays()
    {
        var org = await SeedOrganizationAsync();
        var anna = await HireAsync(org, "1", "anna");
        var mia = await SignInAsync(await HireAsync(org, "2", "mia", anna.Id));
        var before = await GetAsync(mia, "/employees/me");
        Assert.Equal(
            (mia.Employee.EmployeeCode, org.Department.Name, org.Branch.Name, "Anna Testwell"),
            (before.Text("employeeId"), before.Text("department"), before.Text("workLocation"), before.Text("reportingManagerName")));

        await OkAsync(mia.Client, HttpMethod.Put, "/employees/me/contact", new { mobileNumber = " +95 9 555 0199 ", address = "7 New Street" });
        var after = await OkAsync(
            mia.Client,
            HttpMethod.Put,
            "/employees/me/emergency-contact",
            new { name = "Test Parent", relationship = "Father", mobileNumber = "+95 9 555 0188", alternateNumber = (string?)null, address = (string?)null });

        Assert.Equal(("+95 9 555 0199", "7 New Street, Yangon, Myanmar"), (after.Text("mobileNumber"), after.Text("address")));
        var contact = after.GetProperty("emergencyContact");
        Assert.Equal(("Test Parent", "Father", "+95 9 555 0188"), (contact.Text("name"), contact.Text("relationship"), contact.Text("mobileNumber")));

        var stored = Succeeded(await Get<EmployeeDto>(mia.Id));
        Assert.Equal(
            (mia.Employee.FirstName, mia.Employee.WorkEmail, mia.Employee.PositionId, mia.Employee.JobGradeId, mia.Employee.ManagerId, mia.Employee.EmploymentType),
            (stored.FirstName, stored.WorkEmail, stored.PositionId, stored.JobGradeId, stored.ManagerId, stored.EmploymentType));
        Assert.Equal(anna.RowVersion, Succeeded(await Get<EmployeeDto>(anna.Id)).RowVersion);
        foreach (var name in new[] { "nationalId", "dateOfBirth", "maritalStatus", "email", "dateOfJoining" })
        {
            Assert.Equal(before.Text(name), after.Text(name));
        }
    }

    [IntegrationFact]
    public async Task What_the_HRMS_does_not_keep_of_the_emergency_contact_comes_back_empty()
    {
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));

        var contact = (await OkAsync(
            mia.Client,
            HttpMethod.Put,
            "/employees/me/emergency-contact",
            new { name = "Test Aunt", relationship = "Aunt", mobileNumber = "+95 9 555 0188", alternateNumber = "+95 9 555 0177", address = "7 New Street" })).GetProperty("emergencyContact");

        // The contract (api_contracts.md §7): an unknown relationship is Other; the other number and the address are not stored.
        Assert.Equal("Other", contact.Text("relationship"));
        Assert.True(contact.IsNull("alternateNumber") && contact.IsNull("address"));
    }

    [IntegrationFact]
    public async Task Details_that_are_missing_or_managed_by_HR_are_refused()
    {
        var mia = await SignInAsync(await SeedEmployeeAsync(await SeedOrganizationAsync()));

        var contact = await RefusedAsync(mia.Client, HttpMethod.Put, "/employees/me/contact", HttpStatusCode.BadRequest, new { mobileNumber = " ", address = " " });
        Assert.True(contact.HasFieldError("mobileNumber") && contact.HasFieldError("address"));
        var emergency = await RefusedAsync(mia.Client, HttpMethod.Put, "/employees/me/emergency-contact", HttpStatusCode.BadRequest, new { relationship = "Parent" });
        Assert.True(emergency.HasFieldError("name") && emergency.HasFieldError("mobileNumber"));
        await RefusedAsync(mia.Client, HttpMethod.Post, "/employees/me/photo", HttpStatusCode.UnprocessableEntity);

        Assert.Equal(mia.Employee.RowVersion, Succeeded(await Get<EmployeeDto>(mia.Id)).RowVersion);
    }

    [IntegrationFact]
    public async Task The_dashboard_and_the_documents_are_those_of_the_caller()
    {
        var org = await SeedOrganizationAsync();
        var mia = await SignInAsync(await HireAsync(org, "1", "mia"));
        var ben = await SignInAsync(await HireAsync(org, "2", "ben"));
        await Sql.ExecuteAsync(
            "INSERT INTO hr.EmployeeDocument (EmployeeId, Type, Title, FileName, UploadedOn) VALUES (@id, 'Employment Contract', 'Contract of employment', 'contract.pdf', '2026-11-01')",
            ("@id", mia.Id));

        Assert.Equal(mia.Employee.EmployeeCode, (await GetAsync(mia, "/dashboard/summary")).GetProperty("profile").Text("employeeId"));
        Assert.Equal(ben.Employee.EmployeeCode, (await GetAsync(ben, "/dashboard/summary")).GetProperty("profile").Text("employeeId"));
        Assert.Equal("contract.pdf", Assert.Single((await GetAsync(mia, "/employees/me/documents")).Rows()).Text("fileName"));
        Assert.Empty((await GetAsync(ben, "/employees/me/documents")).Rows());
    }
}
