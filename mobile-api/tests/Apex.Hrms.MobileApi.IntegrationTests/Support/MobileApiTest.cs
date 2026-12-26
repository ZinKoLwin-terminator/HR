using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Organization.Branches;
using Apex.Hrms.Application.Organization.Companies;
using Apex.Hrms.Application.Organization.Departments;
using Apex.Hrms.Application.Organization.JobGrades;
using Apex.Hrms.Application.Organization.Positions;
using Apex.Hrms.IntegrationTests.Support;
using Org = (
    Apex.Hrms.Application.Organization.Companies.CompanyDto Company,
    Apex.Hrms.Application.Organization.Branches.BranchDto Branch,
    Apex.Hrms.Application.Organization.Departments.DepartmentDto Department,
    Apex.Hrms.Application.Organization.JobGrades.JobGradeDto Grade,
    Apex.Hrms.Application.Organization.Positions.PositionDto Position);

namespace Apex.Hrms.MobileApi.IntegrationTests.Support;

/// <summary>An employee with a sign-in account and a phone: requests of <see cref="Client"/> carry the access token of their session.</summary>
internal sealed record Person(EmployeeDto Employee, TestAccount Account, HttpClient Client, string DeviceId)
{
    public int Id => Employee.Id;
}

/// <summary>
/// Base of the mobile API tests: the real host on the test database. A test seeds through the HRMS handlers (as HR would, see
/// <see cref="DatabaseTest"/>), signs its people in through <c>/auth/login</c> and then acts only over HTTP. The host and the handlers
/// share <see cref="DatabaseTest.Time"/>: Monday 2026-11-09, 14:30 in Yangon, until a test moves it. Rows carry the test's tag and are
/// deleted at its end.
/// </summary>
public abstract class MobileApiTest : PayrollTestBase, IDisposable
{
    /// <summary>The seeded roles, with the grants real employees and managers have.</summary>
    protected const string EmployeeRole = "Employee";

    protected const string ManagerRole = "Department Manager";

    private const string Api = "/api/v1";

    private readonly List<HttpClient> clients = [];
    private readonly MobileApiFactory factory;

    protected MobileApiTest()
    {
        factory = new MobileApiFactory(Time);
        factory.EnsurePointsAtTestDatabase();
    }

    protected override void Cleanup()
    {
        foreach (var client in clients)
        {
            client.Dispose();
        }

        clients.Clear();
        factory.Dispose();
    }

    public void Dispose()
    {
        Cleanup();
        GC.SuppressFinalize(this);
    }

    // ---- People ----

    private protected HttpClient Anonymous()
    {
        var client = factory.CreateClient();
        clients.Add(client);
        return client;
    }

    /// <summary>An employee of the organization; <paramref name="local"/> also names the account.</summary>
    private protected async Task<EmployeeDto> HireAsync(Org org, string suffix, string local, int? managerId = null, int? shiftId = null) =>
        Succeeded(await Create(Requests.Employee(org.Company.Id, org.Branch.Id, org.Department.Id, org.Position.Id, org.Grade.Id, suffix, local) with
        {
            FirstName = char.ToUpperInvariant(local[0]) + local[1..],
            ManagerId = managerId,
            ShiftId = shiftId,
        }));

    /// <summary>Gives the employee an account with the role and signs them in with their employee code.</summary>
    private protected async Task<Person> SignInAsync(EmployeeDto employee, string role = EmployeeRole)
    {
        var account = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, $"login-{employee.Id}"), roleName: role, employeeId: employee.Id);
        var person = new Person(employee, account, Anonymous(), $"device-{employee.Id}");
        await SignInAgainAsync(person);
        return person;
    }

    /// <summary>A new session for the same phone, for example after the clock moved past the 15 minutes of the access token.</summary>
    private protected async Task<JsonElement> SignInAgainAsync(Person person)
    {
        var tokens = await OkAsync(Anonymous(), HttpMethod.Post, "/auth/login", Login(person.Employee.EmployeeCode, person.Account.Password, person.DeviceId));
        Authorize(person.Client, tokens);
        return tokens;
    }

    private protected static object Login(string userName, string password, string deviceId) => new { userName, password, deviceId, deviceName = "Test phone" };

    private protected static void Authorize(HttpClient client, JsonElement tokens) =>
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.Text("accessToken"));

    /// <summary>A role of this test with exactly these <c>module:Action</c> grants.</summary>
    private protected async Task<string> RoleAsync(string suffix, params string[] grants)
    {
        var name = $"{Tag}-{suffix}";
        var id = await Sql.ScalarAsync<int>("INSERT INTO sec.Role (Name, IsSystem, Status) OUTPUT INSERTED.Id VALUES (@name, 0, 'Active');", ("@name", name));

        // View first: the schema requires it before any other action.
        foreach (var grant in grants.OrderBy(grant => grant.EndsWith(":View", StringComparison.Ordinal) ? 0 : 1))
        {
            var parts = grant.Split(':');
            await Sql.ExecuteAsync(
                "INSERT INTO sec.RolePermission (RoleId, ModuleKey, Action) VALUES (@role, @module, @action);",
                ("@role", id),
                ("@module", parts[0]),
                ("@action", parts[1]));
        }

        return name;
    }

    /// <summary>09:00 to 18:00 with an hour's break, Monday to Friday.</summary>
    private protected async Task<ShiftDto> SeedDayShiftAsync() =>
        Succeeded(await CreateAsync<ShiftCreateRequest, ShiftDto>(new ShiftCreateRequest(
            Code("D"), Name("Day"), new TimeOnly(9, 0), new TimeOnly(18, 0), 60, 10, [1, 2, 3, 4, 5], false, "#3f6fd8", "Active")));

    /// <summary>Moves the clock to a time of the same day in Yangon (UTC+6:30).</summary>
    private protected void SetYangonTime(int hour, int minute = 0)
    {
        var now = Time.GetUtcNow().ToOffset(TimeSpan.FromMinutes(390));
        Time.Advance(new TimeSpan(hour, minute, 0) - new TimeSpan(now.Hour, now.Minute, 0));
    }

    // ---- Requests: every answer is checked for its status and its envelope. ----

    private protected static Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string path, object? body = null) =>
        client.SendAsync(new HttpRequestMessage(method, Api + path)
        {
            Content = body as HttpContent ?? (body is null ? null : JsonContent.Create(body)),
        });

    /// <summary>The <c>data</c> of a successful answer (200 unless another status is expected).</summary>
    private protected static async Task<JsonElement> OkAsync(
        HttpClient client,
        HttpMethod method,
        string path,
        object? body = null,
        HttpStatusCode expected = HttpStatusCode.OK)
    {
        using var response = await SendAsync(client, method, path, body);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{method} {path}: {(int)response.StatusCode} {text}");
        if (expected == HttpStatusCode.NoContent)
        {
            Assert.Empty(text);
            return default;
        }

        var envelope = JsonSerializer.Deserialize<JsonElement>(text);
        Assert.True(envelope.GetProperty("success").GetBoolean(), text);
        return envelope.GetProperty("data");
    }

    private protected static Task<JsonElement> GetAsync(Person person, string path) => OkAsync(person.Client, HttpMethod.Get, path);

    private protected static Task<JsonElement> PostAsync(Person person, string path, object? body = null, HttpStatusCode expected = HttpStatusCode.OK) =>
        OkAsync(person.Client, HttpMethod.Post, path, body, expected);

    /// <summary>The envelope of a refused request: the status, no data and a message for the screen.</summary>
    private protected static async Task<JsonElement> RefusedAsync(HttpClient client, HttpMethod method, string path, HttpStatusCode expected, object? body = null)
    {
        using var response = await SendAsync(client, method, path, body);
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"{method} {path}: expected {(int)expected}, got {(int)response.StatusCode} {text}");
        var envelope = JsonSerializer.Deserialize<JsonElement>(text);
        Assert.False(envelope.GetProperty("success").GetBoolean());
        Assert.Equal(JsonValueKind.Null, envelope.GetProperty("data").ValueKind);
        Assert.False(string.IsNullOrWhiteSpace(envelope.Text("message")));
        return envelope;
    }

    private protected static Task<int> CountAsync(string sql, int id) => Sql.ScalarAsync<int>($"SELECT COUNT(*) FROM {sql}", ("@id", id));
}

internal static class JsonExtensions
{
    public static string? Text(this JsonElement json, string name) => json.GetProperty(name).GetString();

    public static int Int(this JsonElement json, string name) => json.GetProperty(name).GetInt32();

    public static decimal Number(this JsonElement json, string name) => json.GetProperty(name).GetDecimal();

    public static bool Flag(this JsonElement json, string name) => json.GetProperty(name).GetBoolean();

    public static bool IsNull(this JsonElement json, string name) => json.GetProperty(name).ValueKind == JsonValueKind.Null;

    /// <summary>The rows of a page (<c>items</c>), or of a plain array.</summary>
    public static JsonElement[] Rows(this JsonElement json) =>
        [.. (json.ValueKind == JsonValueKind.Array ? json : json.GetProperty("items")).EnumerateArray()];

    /// <summary>The messages of one field of a refused request.</summary>
    public static bool HasFieldError(this JsonElement envelope, string field) =>
        envelope.GetProperty("errors") is { ValueKind: JsonValueKind.Object } errors && errors.TryGetProperty(field, out _);
}
