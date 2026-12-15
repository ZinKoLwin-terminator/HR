using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.IntegrationTests.Support;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The employee routes over HTTP: which response holds which field (security review H1/H2), the sub-resources, the
/// commands with their bodies, and the absence of an unpaged list.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class EmployeeHttpTests : DatabaseTest, IDisposable
{
    private const string NationalId = "NRC-TEST-000001";
    private const string PersonalEmail = "mia.personal@example.test";

    private readonly ApiFactory factory = new();
    private readonly HttpClient client;
    private readonly List<HttpClient> roleClients = [];

    public EmployeeHttpTests()
    {
        factory.EnsurePointsAtTestDatabase();
        client = factory.CreateBrowserClient(out _);
    }

    public override Task InitializeAsync() => client.SignInAsync(TestAdministrator.Account);

    protected override void Cleanup()
    {
        client.Dispose();
        foreach (var roleClient in roleClients)
        {
            roleClient.Dispose();
        }

        roleClients.Clear();
        factory.Dispose();
    }

    public void Dispose() => Cleanup();

    private async Task<EmployeeDto> CreateOverHttpAsync(string? codeSuffix = "1")
    {
        var org = await SeedOrganizationAsync();
        var response = await client.PostAsJsonAsync(
            "/api/employees",
            Requests.Employee(org.Company.Id, org.Branch.Id, org.Department.Id, org.Position.Id, org.Grade.Id, codeSuffix));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var created = (await response.Content.ReadFromJsonAsync<EmployeeDto>())!;
        Assert.Equal($"/api/employees/{created.Id}", response.Headers.Location?.OriginalString);
        return created;
    }

    private static async Task<string> BodyAsync(HttpResponseMessage response) => await response.Content.ReadAsStringAsync();

    private static void AssertNoPersonalData(string json)
    {
        var lower = json.ToLowerInvariant();
        foreach (var name in new[] { "nationalid", "dateofbirth", "personalemail", "alternatephone", "\"phone\"", "address", "emergencycontact", "maritalstatus", "nationality", "accountnumber\":\"1" })
        {
            Assert.DoesNotContain(name, lower, StringComparison.Ordinal);
        }

        Assert.DoesNotContain(NationalId.ToLowerInvariant(), lower, StringComparison.Ordinal);
        Assert.DoesNotContain(PersonalEmail, lower, StringComparison.Ordinal);
        Assert.DoesNotContain("555 0101", lower, StringComparison.Ordinal);
        Assert.DoesNotContain("12 test street", lower, StringComparison.Ordinal);
    }

    [IntegrationFact]
    public async Task Create_list_and_detail_responses_carry_no_personal_data()
    {
        var created = await CreateOverHttpAsync();

        var detail = await BodyAsync(await client.GetAsync($"/api/employees/{created.Id}"));
        var list = await BodyAsync(await client.GetAsync($"/api/employees/query?pageSize=200&search={Tag}"));
        var createdJson = JsonSerializer.Serialize(created);

        Assert.Contains("\"employeeCode\"", detail, StringComparison.Ordinal);
        Assert.Contains("\"workEmail\"", list, StringComparison.Ordinal);
        AssertNoPersonalData(detail);
        AssertNoPersonalData(list);
        AssertNoPersonalData(createdJson);
    }

    [IntegrationFact]
    public async Task Personal_data_is_only_on_the_personal_endpoint()
    {
        var created = await CreateOverHttpAsync();

        var response = await client.GetAsync($"/api/employees/{created.Id}/personal");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var personal = (await response.Content.ReadFromJsonAsync<EmployeePersonalDto>())!;
        Assert.Equal(NationalId, personal.NationalId);
        Assert.Equal(PersonalEmail, personal.PersonalEmail);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/employees/2000000/personal")).StatusCode);
    }

    [IntegrationFact]
    public async Task There_is_no_unpaged_employee_list()
    {
        await CreateOverHttpAsync();

        var response = await client.GetAsync("/api/employees");

        Assert.Equal(HttpStatusCode.MethodNotAllowed, response.StatusCode);
    }

    [IntegrationFact]
    public async Task The_query_limits_the_page_size_to_200()
    {
        var response = await client.GetAsync("/api/employees/query?pageSize=100000");

        var page = (await response.Content.ReadFromJsonAsync<PagedResult<EmployeeListItemDto>>())!;
        Assert.Equal(200, page.PageSize);
    }

    [IntegrationFact]
    public async Task The_bank_account_is_a_sub_resource_that_shows_the_full_number_only_there()
    {
        var created = await CreateOverHttpAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/employees/{created.Id}/bank-account")).StatusCode);

        var put = await client.PutAsJsonAsync(
            $"/api/employees/{created.Id}/bank-account",
            new BankAccountUpdateRequest("Sample Bank", null, "Mia Testwell", "1234567890", null));
        var bank = (await put.Content.ReadFromJsonAsync<BankAccountDto>())!;
        var detail = await BodyAsync(await client.GetAsync($"/api/employees/{created.Id}"));
        var read = (await client.GetFromJsonAsync<BankAccountDto>($"/api/employees/{created.Id}/bank-account"))!;

        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Equal("1234567890", bank.AccountNumber);
        Assert.Equal("1234567890", read.AccountNumber);
        Assert.Contains("\"bankAccountMasked\":\"******7890\"", detail, StringComparison.Ordinal);
        Assert.DoesNotContain("1234567890", detail, StringComparison.Ordinal);

        var missingVersion = await client.PutAsJsonAsync(
            $"/api/employees/{created.Id}/bank-account",
            new BankAccountUpdateRequest("Sample Bank", null, "Mia Testwell", "9876543210", null));
        Assert.Equal(HttpStatusCode.BadRequest, missingVersion.StatusCode);
        Assert.Contains("rowVersion", await BodyAsync(missingVersion), StringComparison.Ordinal);
    }

    [IntegrationFact]
    public async Task Exit_is_a_command_with_its_own_body_and_status_never_changes_through_put()
    {
        var created = await CreateOverHttpAsync();
        var version = Convert.ToBase64String(created.RowVersion);

        var noBody = await client.PostAsync($"/api/employees/{created.Id}/exit", null);
        var wrongStatus = await client.PostAsJsonAsync($"/api/employees/{created.Id}/exit", new { rowVersion = version, exitDate = "2026-10-31", status = "Active" });
        var exit = await client.PostAsJsonAsync($"/api/employees/{created.Id}/exit", new { rowVersion = version, exitDate = "2026-10-31", status = "Resigned" });

        Assert.Equal(HttpStatusCode.BadRequest, noBody.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, wrongStatus.StatusCode);
        Assert.Contains("status", await BodyAsync(wrongStatus), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, exit.StatusCode);
        var exited = (await exit.Content.ReadFromJsonAsync<EmployeeDto>())!;
        Assert.Equal("Resigned", exited.EmploymentStatus);
        Assert.Equal(new DateOnly(2026, 10, 31), exited.ExitDate);

        // A status in a PUT body is ignored.
        var putBody = new Dictionary<string, object?>
        {
            ["employeeCode"] = exited.EmployeeCode,
            ["firstName"] = exited.FirstName,
            ["lastName"] = exited.LastName,
            ["gender"] = exited.Gender,
            ["workEmail"] = exited.WorkEmail,
            ["companyId"] = exited.CompanyId,
            ["branchId"] = exited.BranchId,
            ["departmentId"] = exited.DepartmentId,
            ["positionId"] = exited.PositionId,
            ["jobGradeId"] = exited.JobGradeId,
            ["employmentType"] = exited.EmploymentType,
            ["joiningDate"] = exited.JoiningDate,
            ["employmentStatus"] = "Active",
            ["rowVersion"] = Convert.ToBase64String(exited.RowVersion),
        };
        var put = await client.PutAsJsonAsync($"/api/employees/{exited.Id}", putBody);
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var afterPut = (await put.Content.ReadFromJsonAsync<EmployeeDto>())!;
        Assert.Equal("Resigned", afterPut.EmploymentStatus);

        var reinstate = await client.PostAsJsonAsync(
            $"/api/employees/{exited.Id}/reinstate",
            new { rowVersion = Convert.ToBase64String(afterPut.RowVersion) });
        Assert.Equal(HttpStatusCode.OK, reinstate.StatusCode);
        Assert.Equal("Active", (await reinstate.Content.ReadFromJsonAsync<EmployeeDto>())!.EmploymentStatus);
    }

    [IntegrationFact]
    public async Task A_duplicate_work_email_is_a_400_on_workEmail_and_delete_takes_the_row_version_in_the_body()
    {
        var created = await CreateOverHttpAsync();
        var duplicate = await client.PostAsJsonAsync(
            "/api/employees",
            Requests.Employee(created.CompanyId, created.BranchId, created.DepartmentId, created.PositionId, created.JobGradeId, "2", "mia"));
        var problem = JsonElement.Parse(await BodyAsync(duplicate));

        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
        Assert.Equal("Work email must be unique.", problem.GetProperty("errors").GetProperty("workEmail")[0].GetString());

        var request = new HttpRequestMessage(HttpMethod.Delete, $"/api/employees/{created.Id}")
        {
            Content = JsonContent.Create(new { rowVersion = Convert.ToBase64String(created.RowVersion) }),
        };
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(request)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/employees/{created.Id}")).StatusCode);
    }

    // ---- Who may redirect pay (security review M1, L1, L2) ----

    private async Task<HttpClient> SignedInAsRoleAsync(string suffix, int? employeeId, params string[] grants)
    {
        var role = $"{Tag}-{suffix}";
        var roleId = await Sql.ScalarAsync<int>("INSERT INTO sec.Role (Name, IsSystem, Status) OUTPUT INSERTED.Id VALUES (@name, 0, 'Active');", ("@name", role));
        foreach (var grant in grants.OrderBy(grant => grant.EndsWith(":View", StringComparison.Ordinal) ? 0 : 1))
        {
            var parts = grant.Split(':');
            await Sql.ExecuteAsync(
                "INSERT INTO sec.RolePermission (RoleId, ModuleKey, Action) VALUES (@role, @module, @action);",
                ("@role", roleId),
                ("@module", parts[0]),
                ("@action", parts[1]));
        }

        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, $"{suffix}-login"), roleName: role, employeeId: employeeId);
        var roleClient = factory.CreateBrowserClient(out _);
        roleClients.Add(roleClient);
        await roleClient.SignInAsync(account);
        return roleClient;
    }

    private static async Task<(HttpStatusCode Status, string? Code, string? Detail)> ProblemAsync(HttpResponseMessage response)
    {
        var body = JsonElement.Parse(await BodyAsync(response));
        return (response.StatusCode, body.GetProperty("code").GetString(), body.GetProperty("detail").GetString());
    }

    private static Task<int> ActivityCountAsync(string message) =>
        Sql.ScalarAsync<int>("SELECT COUNT(*) FROM app.ActivityLog WHERE Message = @message", ("@message", message));

    private static BankAccountUpdateRequest BankBody(string number, string? rowVersion = null) =>
        new BankAccountUpdateRequest("Sample Bank", null, "Mia Testwell", number, rowVersion);

    [IntegrationFact]
    public async Task A_payment_method_change_needs_EditBank_and_nobody_redirects_their_own_pay()
    {
        var org = await SeedOrganizationAsync();
        var maya = await SeedEmployeeAsync(org, "1", "maya");
        var ria = await SeedEmployeeAsync(org, "2", "ria");

        // employees:Edit sees every employee, so the refusals below are the bank rule, not the scope.
        var officer = await SignedInAsRoleAsync("Officer", null, "employees:View", "employees:Edit");
        var bankHolder = await SignedInAsRoleAsync("Payroll", maya.Id, "employees:View", "employees:Edit", "employees:ViewBank", "employees:EditBank");

        var refused = await officer.PutAsJsonAsync($"/api/employees/{ria.Id}", Requests.EmployeeUpdate(ria) with { FirstName = "Changed", PaymentMethod = "Cash" });
        Assert.Equal(
            (HttpStatusCode.Forbidden, "Forbidden", "Changing the payment method needs the bank account permission (employees:EditBank)."),
            await ProblemAsync(refused));
        var afterRefusal = Succeeded(await Get<EmployeeDto>(ria.Id));
        Assert.Equal(("Bank", ria.FirstName), (afterRefusal.PaymentMethod, afterRefusal.FirstName));

        // The current method, sent with every save, is never refused.
        var unchanged = await officer.PutAsJsonAsync($"/api/employees/{ria.Id}", Requests.EmployeeUpdate(ria) with { FirstName = "Riana", PaymentMethod = "Bank" });
        Assert.Equal(HttpStatusCode.OK, unchanged.StatusCode);
        var riana = (await unchanged.Content.ReadFromJsonAsync<EmployeeDto>())!;

        var own = await bankHolder.PutAsJsonAsync($"/api/employees/{maya.Id}", Requests.EmployeeUpdate(maya) with { PaymentMethod = "Cash" });
        Assert.Equal((HttpStatusCode.Forbidden, "Forbidden", "You cannot change your own payment method."), await ProblemAsync(own));
        Assert.Equal("Bank", Succeeded(await Get<EmployeeDto>(maya.Id)).PaymentMethod);

        var allowed = await bankHolder.PutAsJsonAsync($"/api/employees/{ria.Id}", Requests.EmployeeUpdate(riana) with { PaymentMethod = "Cash" });
        Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
        Assert.Equal("Cash", (await allowed.Content.ReadFromJsonAsync<EmployeeDto>())!.PaymentMethod);
        Assert.Equal(1, await ActivityCountAsync($"Payment method of \"{ria.EmployeeCode}\" changed to Cash"));
        Assert.Equal(0, await ActivityCountAsync($"Payment method of \"{maya.EmployeeCode}\" changed to Cash"));
    }

    [IntegrationFact]
    public async Task Nobody_changes_their_own_bank_account_and_only_ViewBank_holders_see_the_masked_number()
    {
        var org = await SeedOrganizationAsync();
        var maya = await SeedEmployeeAsync(org, "1", "maya");
        var ria = await SeedEmployeeAsync(org, "2", "ria");
        var bankHolder = await SignedInAsRoleAsync("Payroll", maya.Id, "employees:View", "employees:Edit", "employees:ViewBank", "employees:EditBank");
        var officer = await SignedInAsRoleAsync("Officer", null, "employees:View", "employees:Edit");

        var own = await bankHolder.PutAsJsonAsync($"/api/employees/{maya.Id}/bank-account", BankBody("1234567890"));
        var ownInvalid = await bankHolder.PutAsJsonAsync($"/api/employees/{maya.Id}/bank-account", new { });
        Assert.Equal((HttpStatusCode.Forbidden, "Forbidden", "You cannot change your own bank account."), await ProblemAsync(own));
        Assert.Equal(HttpStatusCode.Forbidden, ownInvalid.StatusCode);
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM hr.EmployeeBankAccount WHERE EmployeeId = @id", ("@id", maya.Id)));

        var other = await bankHolder.PutAsJsonAsync($"/api/employees/{ria.Id}/bank-account", BankBody("1234567890"));
        Assert.Equal(HttpStatusCode.OK, other.StatusCode);
        Assert.Equal(1, await ActivityCountAsync($"Bank account of \"{ria.EmployeeCode}\" updated"));
        Assert.Equal(0, await Sql.ScalarAsync<int>(
            "SELECT COUNT(*) FROM app.ActivityLog WHERE Message LIKE @code AND (Message LIKE N'%7890%' OR Message LIKE N'%Sample Bank%')",
            ("@code", $"%{ria.EmployeeCode}%")));

        var withViewBank = await BodyAsync(await bankHolder.GetAsync($"/api/employees/{ria.Id}"));
        var withoutViewBank = await BodyAsync(await officer.GetAsync($"/api/employees/{ria.Id}"));
        Assert.Contains("\"bankAccountMasked\":\"******7890\"", withViewBank, StringComparison.Ordinal);
        Assert.Contains("\"bankAccountMasked\":null", withoutViewBank, StringComparison.Ordinal);
        Assert.DoesNotContain("7890", withoutViewBank, StringComparison.Ordinal);
    }
}
