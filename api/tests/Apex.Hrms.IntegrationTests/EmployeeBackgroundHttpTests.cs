using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Organization.Branches;
using Apex.Hrms.Application.Organization.Companies;
using Apex.Hrms.Application.Organization.Departments;
using Apex.Hrms.Application.Organization.JobGrades;
using Apex.Hrms.Application.Organization.Positions;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Data.SqlClient;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The employee background (family members, earlier jobs, qualifications) over HTTP against the real database: the round trip of
/// <c>PUT</c> and <c>GET /api/employees/{id}/background</c> with its one version token over the three lists, the conflicts (stale
/// token, an id that is not a row of this employee and list), the field-error keys of a 400, the sensitive permissions, team
/// scoping, the per-employee lock and the cascade with the employee. Every name, company and school is fictional.
/// Rows hang on tagged employees and are removed with them (the three tables are in <see cref="TestRows"/>' employee child tables).
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class EmployeeBackgroundHttpTests : DatabaseTest, IDisposable
{
    private const string FamilyName = "Aye Testwell";

    private readonly ApiFactory factory = new();
    private readonly List<HttpClient> clients = [];
    private readonly HttpClient admin;

    public EmployeeBackgroundHttpTests()
    {
        factory.EnsurePointsAtTestDatabase();
        admin = factory.CreateBrowserClient(out _);
        clients.Add(admin);
    }

    public override Task InitializeAsync() => admin.SignInAsync(TestAdministrator.Account);

    protected override void Cleanup()
    {
        foreach (var client in clients)
        {
            client.Dispose();
        }

        clients.Clear();
        factory.Dispose();
    }

    public void Dispose() => Cleanup();

    private static string Url(int employeeId) => $"/api/employees/{employeeId}/background";

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>())!;

    private static async Task<string[]> ErrorKeysAsync(HttpResponseMessage response) =>
        [.. (await ReadAsync(response)).GetProperty("errors").EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)];

    private static object Member(string name = FamilyName, string relationship = "Spouse", int? id = null, string? phone = "+95 9 555 0101") =>
        new { id, name, relationship, dateOfBirth = "1990-05-01", occupation = "Teacher", phone, isDependent = true };

    private static object Job(string companyName = "Fictional Trading Co.", string startDate = "2015-02-01", string? endDate = "2019-12-31", int? id = null) =>
        new { id, companyName, jobTitle = "Sales Assistant", startDate, endDate, responsibilities = "Front desk sales.", reasonForLeaving = "Relocation" };

    private static object Qualification(string name = "BSc Mathematics", int? yearCompleted = 2012, string type = "Degree", int? id = null) =>
        new { id, type, name, institution = "Example State University", fieldOfStudy = "Mathematics", yearCompleted, grade = "Second Class" };

    private static object Body(object[]? family = null, object[]? workExperience = null, object[]? qualifications = null, string? version = null) =>
        new { family = family ?? [], workExperience = workExperience ?? [], qualifications = qualifications ?? [], version };

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, int employeeId, object body) => client.PutAsJsonAsync(Url(employeeId), body);

    /// <summary>Saves one row in each list for an employee that has none yet and returns the response body.</summary>
    private async Task<JsonElement> SaveOneOfEachAsync(int employeeId)
    {
        var response = await PutAsync(admin, employeeId, Body([Member()], [Job()], [Qualification()]));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await ReadAsync(response);
    }

    private static Task<int> RowCountAsync(int employeeId) => Sql.ScalarAsync<int>(
        """
        SELECT (SELECT COUNT(*) FROM hr.EmployeeFamilyMember WHERE EmployeeId = @id)
             + (SELECT COUNT(*) FROM hr.EmployeeWorkExperience WHERE EmployeeId = @id)
             + (SELECT COUNT(*) FROM hr.EmployeeQualification WHERE EmployeeId = @id)
        """,
        ("@id", employeeId));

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
        var client = factory.CreateBrowserClient(out _);
        clients.Add(client);
        await client.SignInAsync(account);
        return client;
    }

    private async Task<EmployeeDto> SeedReportAsync(
        (CompanyDto Company, BranchDto Branch, DepartmentDto Department, JobGradeDto Grade, PositionDto Position) org,
        int managerId,
        string suffix,
        string local) =>
        Succeeded(await Create(Requests.Employee(org.Company.Id, org.Branch.Id, org.Department.Id, org.Position.Id, org.Grade.Id, suffix, local) with { ManagerId = managerId }));

    [IntegrationFact]
    public async Task A_background_round_trips_through_put_and_get_with_one_version_over_the_three_lists()
    {
        var employee = await SeedEmployeeAsync(await SeedOrganizationAsync());

        var empty = await ReadAsync(await admin.GetAsync(Url(employee.Id)));
        Assert.Equal(employee.Id, empty.GetProperty("employeeId").GetInt32());
        Assert.Equal(0, empty.GetProperty("family").GetArrayLength());
        Assert.Equal(0, empty.GetProperty("workExperience").GetArrayLength());
        Assert.Equal(0, empty.GetProperty("qualifications").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, empty.GetProperty("version").ValueKind);

        var saved = await SaveOneOfEachAsync(employee.Id);
        var read = await ReadAsync(await admin.GetAsync(Url(employee.Id)));

        var version = saved.GetProperty("version").GetString();
        Assert.False(string.IsNullOrEmpty(version));
        Assert.Equal(version, read.GetProperty("version").GetString());
        var member = Assert.Single(read.GetProperty("family").EnumerateArray());
        Assert.Equal(saved.GetProperty("family")[0].GetProperty("id").GetInt32(), member.GetProperty("id").GetInt32());
        Assert.Equal(FamilyName, member.GetProperty("name").GetString());
        Assert.Equal("Spouse", member.GetProperty("relationship").GetString());
        Assert.Equal("1990-05-01", member.GetProperty("dateOfBirth").GetString());
        Assert.True(member.GetProperty("isDependent").GetBoolean());
        var job = Assert.Single(read.GetProperty("workExperience").EnumerateArray());
        Assert.Equal("Fictional Trading Co.", job.GetProperty("companyName").GetString());
        Assert.Equal("2015-02-01", job.GetProperty("startDate").GetString());
        Assert.Equal("2019-12-31", job.GetProperty("endDate").GetString());
        var qualification = Assert.Single(read.GetProperty("qualifications").EnumerateArray());
        Assert.Equal("Degree", qualification.GetProperty("type").GetString());
        Assert.Equal(2012, qualification.GetProperty("yearCompleted").GetInt32());
        Assert.Equal(3, await RowCountAsync(employee.Id));

        // Keep the family member (changed in place), drop the job, keep the qualification and add a newer one.
        var memberId = member.GetProperty("id").GetInt32();
        var qualificationId = qualification.GetProperty("id").GetInt32();
        var second = await PutAsync(admin, employee.Id, Body(
            [Member("Aye Testwell-Renamed", "Mother", memberId, phone: null)],
            [],
            [Qualification(id: qualificationId), Qualification("Payroll Basics", 2020, "Certificate")],
            version));
        var after = await ReadAsync(second);

        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        Assert.NotEqual(version, after.GetProperty("version").GetString());
        var renamed = Assert.Single(after.GetProperty("family").EnumerateArray());
        Assert.Equal(memberId, renamed.GetProperty("id").GetInt32());
        Assert.Equal("Aye Testwell-Renamed", renamed.GetProperty("name").GetString());
        Assert.Equal("Mother", renamed.GetProperty("relationship").GetString());
        Assert.Equal(JsonValueKind.Null, renamed.GetProperty("phone").ValueKind);
        Assert.Equal(0, after.GetProperty("workExperience").GetArrayLength());
        // Newest year first.
        Assert.Equal(["Payroll Basics", "BSc Mathematics"], after.GetProperty("qualifications").EnumerateArray().Select(row => row.GetProperty("name").GetString()));
        Assert.Equal(qualificationId, after.GetProperty("qualifications")[1].GetProperty("id").GetInt32());
        Assert.Equal(after.GetProperty("version").GetString(), (await ReadAsync(await admin.GetAsync(Url(employee.Id)))).GetProperty("version").GetString());
        Assert.Equal(3, await RowCountAsync(employee.Id));

        // The activity names the employee by code only; the employee detail carries no background.
        Assert.Equal(2, await Sql.ScalarAsync<int>(
            "SELECT COUNT(*) FROM app.ActivityLog WHERE Message = @message",
            ("@message", $"Employee background \"{employee.EmployeeCode}\" updated")));
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM app.ActivityLog WHERE Message LIKE N'%Aye Testwell%'"));
        var detail = await (await admin.GetAsync($"/api/employees/{employee.Id}")).Content.ReadAsStringAsync();
        Assert.DoesNotContain("Aye Testwell", detail, StringComparison.Ordinal);
        Assert.DoesNotContain("Example State University", detail, StringComparison.Ordinal);
    }

    [IntegrationFact]
    public async Task A_stale_version_or_an_id_that_is_not_a_row_of_this_employee_and_list_is_a_409_that_changes_nothing()
    {
        var org = await SeedOrganizationAsync();
        var employee = await SeedEmployeeAsync(org, "1", "mia");
        var other = await SeedEmployeeAsync(org, "2", "noah");
        var first = await SaveOneOfEachAsync(employee.Id);
        var theirs = await SaveOneOfEachAsync(other.Id);
        var v1 = first.GetProperty("version").GetString();
        var memberId = first.GetProperty("family")[0].GetProperty("id").GetInt32();

        // Null is only current while there are no rows.
        var nullVersion = await PutAsync(admin, employee.Id, Body([Member()]));
        var changed = await PutAsync(admin, employee.Id, Body([Member("Aye Testwell-Two", id: memberId)], version: v1));
        var v2 = (await ReadAsync(changed)).GetProperty("version").GetString();
        var stale = await PutAsync(admin, employee.Id, Body([Member("Lost update", id: memberId)], version: v1));
        var ghost = await PutAsync(admin, employee.Id, Body([Member("Ghost", id: 2_000_000_000)], version: v2));
        var someoneElses = await PutAsync(admin, employee.Id, Body([Member("Taken", id: theirs.GetProperty("family")[0].GetProperty("id").GetInt32())], version: v2));
        var wrongList = await PutAsync(admin, employee.Id, Body(workExperience: [Job(id: memberId)], version: v2));
        var twice = await PutAsync(admin, employee.Id, Body([Member(id: memberId), Member("Twice", id: memberId)], version: v2));

        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        foreach (var refused in new[] { nullVersion, stale, ghost, someoneElses, wrongList, twice })
        {
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.Equal("Conflict", (await ReadAsync(refused)).GetProperty("code").GetString());
        }

        var now = await ReadAsync(await admin.GetAsync(Url(employee.Id)));
        Assert.Equal(v2, now.GetProperty("version").GetString());
        Assert.Equal("Aye Testwell-Two", Assert.Single(now.GetProperty("family").EnumerateArray()).GetProperty("name").GetString());
        // Each list replaces the stored one, so the accepted save (only a family member) dropped the job and the qualification.
        Assert.Equal(0, now.GetProperty("workExperience").GetArrayLength());
        Assert.Equal(1, await RowCountAsync(employee.Id));
        Assert.Equal(theirs.GetProperty("version").GetString(), (await ReadAsync(await admin.GetAsync(Url(other.Id)))).GetProperty("version").GetString());
        Assert.Equal(3, await RowCountAsync(other.Id));
    }

    [IntegrationFact]
    public async Task Row_errors_are_a_400_keyed_by_list_index_and_field_and_nothing_is_stored()
    {
        var employee = await SeedEmployeeAsync(await SeedOrganizationAsync());

        // Rules of the domain: required, dates, years.
        var rules = await PutAsync(admin, employee.Id, Body(
            [Member(), Member(name: " ")],
            [Job(startDate: "2018-01-01", endDate: "2017-01-01"), new { companyName = "Fictional Mills", jobTitle = "Clerk", startDate = (string?)null }],
            [Qualification(yearCompleted: 1800)]));
        // The request shape: known relationship and type texts, the phone format.
        var shape = await PutAsync(admin, employee.Id, Body(
            [Member(relationship: "Cousin"), Member(phone: "call me")],
            qualifications: [Qualification(type: "PhD")]));
        var tooMany = await PutAsync(admin, employee.Id, Body([.. Enumerable.Range(1, 21).Select(_ => Member())]));
        var badVersion = await PutAsync(admin, employee.Id, Body([Member()], version: "not-a-token"));

        Assert.Equal(HttpStatusCode.BadRequest, rules.StatusCode);
        Assert.Equal(
            ["family.1.name", "qualifications.0.yearCompleted", "workExperience.0.endDate", "workExperience.1.startDate"],
            await ErrorKeysAsync(rules));
        Assert.Equal(HttpStatusCode.BadRequest, shape.StatusCode);
        var shapeProblem = await ReadAsync(shape);
        Assert.Equal("Validation", shapeProblem.GetProperty("code").GetString());
        Assert.Equal(
            ["family.0.relationship", "family.1.phone", "qualifications.0.type"],
            shapeProblem.GetProperty("errors").EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal));
        Assert.Equal("Enter a valid phone number.", shapeProblem.GetProperty("errors").GetProperty("family.1.phone")[0].GetString());
        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
        Assert.Equal(["family"], await ErrorKeysAsync(tooMany));
        Assert.Equal(HttpStatusCode.BadRequest, badVersion.StatusCode);
        Assert.Equal(["version"], await ErrorKeysAsync(badVersion));
        Assert.Equal(0, await RowCountAsync(employee.Id));
    }

    [IntegrationFact]
    public async Task Get_needs_ViewSensitive_and_put_needs_EditSensitive()
    {
        var employee = await SeedEmployeeAsync(await SeedOrganizationAsync());
        await SaveOneOfEachAsync(employee.Id);
        var version = (await ReadAsync(await admin.GetAsync(Url(employee.Id)))).GetProperty("version").GetString();
        // employees:Edit sees every employee, so a refusal here is the permission, not the scope.
        var viewer = await SignedInAsRoleAsync("Viewer", null, "employees:View", "employees:Edit", "employees:ViewSensitive");
        var plain = await SignedInAsRoleAsync("Plain", null, "employees:View", "employees:Edit");

        var viewerGet = await viewer.GetAsync(Url(employee.Id));
        var viewerPut = await PutAsync(viewer, employee.Id, Body([Member("Overwritten")], version: version));
        var plainGet = await plain.GetAsync(Url(employee.Id));
        var plainPut = await PutAsync(plain, employee.Id, Body([Member("Overwritten")], version: version));

        Assert.Equal(HttpStatusCode.OK, viewerGet.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, viewerPut.StatusCode);
        Assert.Equal("Forbidden", (await ReadAsync(viewerPut)).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.Forbidden, plainGet.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, plainPut.StatusCode);
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM hr.EmployeeFamilyMember WHERE EmployeeId = @id AND Name = N'Overwritten'", ("@id", employee.Id)));
        Assert.Equal(version, (await ReadAsync(await admin.GetAsync(Url(employee.Id)))).GetProperty("version").GetString());
    }

    [IntegrationFact]
    public async Task A_team_scoped_caller_finds_no_background_of_an_employee_who_is_not_a_report()
    {
        var org = await SeedOrganizationAsync();
        var maya = await SeedEmployeeAsync(org, "1", "maya");
        var ria = await SeedReportAsync(org, maya.Id, "2", "ria");
        var nora = await SeedEmployeeAsync(org, "3", "nora");
        var noraBefore = await SaveOneOfEachAsync(nora.Id);
        await SaveOneOfEachAsync(ria.Id);
        // No employees:Edit and no payroll:View: the caller sees only themselves and their direct reports.
        var manager = await SignedInAsRoleAsync("Manager", maya.Id, "employees:View", "employees:ViewSensitive", "employees:EditSensitive");

        var report = await manager.GetAsync(Url(ria.Id));
        var strangerGet = await manager.GetAsync(Url(nora.Id));
        var strangerPut = await PutAsync(manager, nora.Id, Body([Member("Overwritten")], version: noraBefore.GetProperty("version").GetString()));

        Assert.Equal(HttpStatusCode.OK, report.StatusCode);
        Assert.Equal(1, (await ReadAsync(report)).GetProperty("family").GetArrayLength());
        Assert.Equal(HttpStatusCode.NotFound, strangerGet.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, strangerPut.StatusCode);
        var noraAfter = await ReadAsync(await admin.GetAsync(Url(nora.Id)));
        Assert.Equal(noraBefore.GetProperty("version").GetString(), noraAfter.GetProperty("version").GetString());
        Assert.Equal(FamilyName, noraAfter.GetProperty("family")[0].GetProperty("name").GetString());
    }

    [IntegrationFact]
    public async Task A_missing_employee_has_no_background()
    {
        var get = await admin.GetAsync(Url(2_000_000_000));
        var put = await PutAsync(admin, 2_000_000_000, Body([Member()]));

        Assert.Equal(HttpStatusCode.NotFound, get.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, put.StatusCode);
    }

    [IntegrationFact]
    public async Task Deleting_the_employee_removes_its_background_rows()
    {
        var employee = await SeedEmployeeAsync(await SeedOrganizationAsync());
        await SaveOneOfEachAsync(employee.Id);
        Assert.Equal(3, await RowCountAsync(employee.Id));

        var delete = await admin.SendAsync(new HttpRequestMessage(HttpMethod.Delete, $"/api/employees/{employee.Id}")
        {
            Content = JsonContent.Create(new { rowVersion = Convert.ToBase64String(employee.RowVersion) }),
        });

        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        Assert.Equal(0, await RowCountAsync(employee.Id));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(Url(employee.Id))).StatusCode);
    }

    [IntegrationFact]
    public async Task While_another_save_holds_the_lock_of_the_employee_get_and_put_answer_409_and_another_employee_is_not_held_up()
    {
        var org = await SeedOrganizationAsync();
        var employee = await SeedEmployeeAsync(org, "1", "mia");
        var other = await SeedEmployeeAsync(org, "2", "noah");
        await using var held = await HeldLock.TakeAsync($"employee-background-{employee.Id}");

        var elsewhere = await admin.GetAsync(Url(other.Id));
        // Both wait the full lock wait (15 seconds), side by side.
        var get = admin.GetAsync(Url(employee.Id));
        var put = PutAsync(admin, employee.Id, Body([Member()]));
        await Task.WhenAll(get, put);

        Assert.Equal(HttpStatusCode.OK, elsewhere.StatusCode);
        foreach (var refused in new[] { await get, await put })
        {
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.Equal("Another change to this employee's background is in progress. Try again.", (await ReadAsync(refused)).GetProperty("detail").GetString());
        }

        await held.DisposeAsync();
        Assert.Equal(0, await RowCountAsync(employee.Id));
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync(Url(employee.Id))).StatusCode);
    }

    /// <summary>An exclusive application lock taken by another session (a second connection) until disposed, as a concurrent save would.</summary>
    private sealed class HeldLock : IAsyncDisposable
    {
        private readonly SqlConnection connection;
        private readonly SqlTransaction transaction;
        private bool released;

        private HeldLock(SqlConnection connection, SqlTransaction transaction)
        {
            this.connection = connection;
            this.transaction = transaction;
        }

        public static async Task<HeldLock> TakeAsync(string resource)
        {
            var connection = new SqlConnection(SqlServerEnvironment.ConnectionString);
            await connection.OpenAsync();
            var transaction = (SqlTransaction)await connection.BeginTransactionAsync();
            await using var command = new SqlCommand(
                "DECLARE @r int; EXEC @r = sys.sp_getapplock @Resource = @resource, @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 0; SELECT @r;",
                connection,
                transaction);
            command.Parameters.AddWithValue("@resource", resource);
            Assert.True((int)(await command.ExecuteScalarAsync())! >= 0, $"The test could not take the lock {resource}.");
            return new HeldLock(connection, transaction);
        }

        public async ValueTask DisposeAsync()
        {
            if (released)
            {
                return;
            }

            released = true;
            await transaction.RollbackAsync();
            await transaction.DisposeAsync();
            await connection.DisposeAsync();
        }
    }
}
