using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// Overtime policies and the overtime details of payslips against the real SQL Server schema: its checks, keys, the trigger of
/// pay.PayslipOvertime and the application lock. Runs live in the reserved test year 1999, before the seeded Default policy, so every
/// policy here belongs to the test's own company. Fictional figures.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class OvertimePolicyTests : PayrollTestBase
{
    private static readonly DateOnly From = new(1998, 1, 1);

    private static OvertimeRateDto[] Rates(string type = "Multiplier", decimal value = 1.5m) =>
        [new("Normal", 0, null, type, value), new("RestDay", 0, null, type, value), new("PublicHoliday", 0, null, type, value), new("CompanyHoliday", 0, null, type, value)];

    private OvertimePolicyCreateRequest NewPolicy(int companyId) => new()
    {
        Name = Name("Overtime"),
        CompanyId = companyId,
        EffectiveFrom = From,
        DivisorMethod = "ActualWorkingDays",
        Rates = Rates(),
    };

    private static OvertimePolicyUpdateRequest UpdateOf(OvertimePolicyDto policy) => new()
    {
        Name = policy.Name,
        CompanyId = policy.CompanyId,
        EffectiveFrom = policy.EffectiveFrom,
        DivisorMethod = policy.DivisorMethod,
        Rates = policy.Rates,
        RowVersion = Requests.Version(policy.RowVersion),
    };

    private Task<Result<OvertimePolicyDto>> CreatePolicy(OvertimePolicyCreateRequest request) =>
        CreateAsync<OvertimePolicyCreateRequest, OvertimePolicyDto>(request);

    private Task<Result<OvertimePolicyDto>> UpdatePolicy(int id, OvertimePolicyUpdateRequest request) =>
        InScopeAsync(sp => sp.GetRequiredService<IUpdateHandler<OvertimePolicyUpdateRequest, OvertimePolicyDto>>().HandleAsync(id, request, default));

    private static Task<int> AddOvertimeAsync(int employeeId, string date, string modifiedAt = "1999-01-01T00:00:00") => Sql.ExecuteAsync(
        """
        INSERT INTO att.OvertimeRecord (EmployeeId, [Date], StartTime, EndTime, Minutes, Reason, Status, RequestedOn, DecidedOn, DecidedByName, ModifiedAtUtc)
        VALUES (@employee, @date, '18:00', '20:00', 120, N'Month end close', 'Approved', @date, @date, N'Test Approver', @modifiedAt);
        """,
        ("@employee", employeeId),
        ("@date", date),
        ("@modifiedAt", modifiedAt));

    private Task<Result<IReadOnlyList<PayslipOvertimeDto>>> RowsAsync(int payslipId) =>
        InScopeAsync(sp => sp.GetRequiredService<IPayslipOvertimeHandler>().HandleAsync(payslipId, default));

    // ---- Policies ----

    [IntegrationFact]
    public async Task The_seeded_policy_for_everyone_is_there_and_pays_what_payroll_paid_before()
    {
        var all = Succeeded(await InScopeAsync(sp => sp.GetRequiredService<IGetAllHandler<OvertimePolicyDto>>().HandleAsync(default)));

        var seeded = all.Single(policy => policy.IsDefault && policy.EffectiveFrom == new DateOnly(2000, 1, 1));
        Assert.Equal(("ActualWorkingDays", 8m, 15, 720, 30), (seeded.DivisorMethod, seeded.HoursPerDay, seeded.MinMinutes, seeded.MaxMinutes, seeded.PunchThresholdMinutes));
        Assert.Equal(4, seeded.Rates.Count);
        Assert.All(seeded.Rates, rate => Assert.Equal(("Multiplier", 1.5m), (rate.RateType, rate.Value)));
    }

    [IntegrationFact]
    public async Task Every_value_is_stored_and_read_back()
    {
        var company = await SeedCompanyAsync();
        var grade = Succeeded(await Create(Requests.JobGrade("PG", "Pay Grade", 500m, 5000m)));
        var housing = await CreateComponentAsync("HOUS", "Housing", "Earning", "PercentOfBasic", 10m);

        var created = Succeeded(await CreatePolicy(NewPolicy(company.Id) with
        {
            JobGradeId = grade.Id,
            EmploymentType = "Part-time",
            EffectiveTo = new DateOnly(1999, 12, 31),
            MaxBasicSalary = 2500.5m,
            BaseType = "BasicPlusComponents",
            ComponentIds = [housing.Id],
            DivisorMethod = "FixedMonthlyHours",
            DivisorValue = 173.3333m,
            HoursMethod = "FromShift",
            HoursPerDay = 7.5m,
            MinutesSource = "LowerOfApprovedAndActual",
            MinMinutes = 30,
            MaxMinutes = 240,
            ThresholdMinutes = 15,
            ThresholdMode = "ExcessOnly",
            RoundingMode = "Nearest",
            RoundingMinutes = 15,
            DailyCapMinutes = 180,
            WeeklyCapMinutes = 600,
            MonthlyCapMinutes = 2000,
            SplitAtMidnight = true,
            NightStart = new TimeOnly(22, 0),
            NightEnd = new TimeOnly(5, 30),
            NightRateType = "FixedPerHour",
            NightRateValue = 500.1234m,
            LateApproval = "NextPeriod",
            PunchThresholdMinutes = 0,
            PromptAfterCheckOut = false,
            ShowMissingRequest = false,
            PromptMinMinutes = 45,
            Rates = [.. Rates("FixedPerDay", 5000m).Where(rate => rate.DayType != "Normal"), new("Normal", 0, 120, "Multiplier", 1.2345m), new("Normal", 120, null, "FixedPerHour", 1700m)],
        }));
        var read = Succeeded(await Get<OvertimePolicyDto>(created.Id));

        // Numbers by value: the database returns 2500.50 for 2500.5.
        Assert.True(JsonElement.DeepEquals(
            JsonSerializer.SerializeToElement(created with { RowVersion = [] }),
            JsonSerializer.SerializeToElement(read with { RowVersion = [] })));
        Assert.Equal(173.3333m, read.DivisorValue);
        Assert.Equal((false, false, 45), (read.PromptAfterCheckOut, read.ShowMissingRequest, read.PromptMinMinutes));
        Assert.Equal(new TimeOnly(5, 30), read.NightEnd);
        Assert.Equal([housing.Id], read.ComponentIds);
        Assert.Equal((0, (int?)120, "Multiplier", 1.2345m), (read.Rates[0].FromMinutes, read.Rates[0].ToMinutes, read.Rates[0].RateType, read.Rates[0].Value));
    }

    [IntegrationFact]
    public async Task A_change_of_the_rates_alone_replaces_them_and_moves_the_row_version_and_the_audit()
    {
        var company = await SeedCompanyAsync();
        var created = Succeeded(await CreatePolicy(NewPolicy(company.Id)));
        Time.Advance(TimeSpan.FromMinutes(5));

        var tiered = Succeeded(await UpdatePolicy(created.Id, UpdateOf(created) with
        {
            Rates = [.. Rates().Where(rate => rate.DayType != "Normal"), new("Normal", 0, 60, "Multiplier", 1.5m), new("Normal", 60, null, "Multiplier", 2m)],
        }));
        var moved = Succeeded(await UpdatePolicy(created.Id, UpdateOf(tiered) with
        {
            Rates = [.. Rates().Where(rate => rate.DayType != "Normal"), new("Normal", 0, 120, "Multiplier", 1.5m), new("Normal", 120, null, "Multiplier", 2m)],
        }));

        Assert.NotEqual(created.RowVersion, tiered.RowVersion);
        Assert.NotEqual(tiered.RowVersion, moved.RowVersion);
        Assert.Equal([0, 120], Succeeded(await Get<OvertimePolicyDto>(created.Id)).Rates.Where(rate => rate.DayType == "Normal").Select(rate => rate.FromMinutes));
        Assert.True(await ScalarAsync<bool>("SELECT CAST(CASE WHEN ModifiedAtUtc > CreatedAtUtc THEN 1 ELSE 0 END AS bit) FROM pay.OvertimePolicy WHERE Id = @id", ("@id", created.Id)));
        Failed(await UpdatePolicy(created.Id, UpdateOf(created)), ErrorType.Conflict); // the first row version is stale
    }

    [IntegrationFact]
    public async Task Revise_end_and_delete_keep_the_versions_of_a_group_in_order()
    {
        var company = await SeedCompanyAsync();
        var first = Succeeded(await CreatePolicy(NewPolicy(company.Id)));
        var second = Succeeded(await RunCommand<ReviseOvertimePolicyCommand, OvertimePolicyDto>(new ReviseOvertimePolicyCommand(first.Id, new OvertimePolicyReviseRequest
        {
            Name = Name("Second"),
            EffectiveFrom = new DateOnly(1999, 7, 1),
            DivisorMethod = "FixedDays",
            DivisorValue = 26m,
            Rates = Rates(value: 2m),
            RowVersion = Requests.Version(first.RowVersion),
        })));
        Assert.Equal(new DateOnly(1999, 6, 30), Succeeded(await Get<OvertimePolicyDto>(first.Id)).EffectiveTo);

        FailedOnField(await CreatePolicy(NewPolicy(company.Id) with { EffectiveFrom = new DateOnly(2000, 1, 1) }), "effectiveFrom");
        var ended = Succeeded(await RunCommand<EndOvertimePolicyCommand, OvertimePolicyDto>(
            new EndOvertimePolicyCommand(second.Id, Requests.Version(second.RowVersion), new DateOnly(1999, 12, 31))));
        Assert.True((await Delete<OvertimePolicyDto>(second.Id, Requests.Version(ended.RowVersion))).IsSuccess);

        Assert.Equal(new DateOnly(1999, 12, 31), Succeeded(await Get<OvertimePolicyDto>(first.Id)).EffectiveTo);
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.OvertimePolicyRate WHERE OvertimePolicyId = @id", ("@id", second.Id)));
        Assert.Equal(2627, await Sql.ErrorNumberOfAsync(
            "INSERT INTO pay.OvertimePolicy (Name, CompanyId, EffectiveFrom, DivisorMethod) SELECT Name, CompanyId, EffectiveFrom, DivisorMethod FROM pay.OvertimePolicy WHERE Id = @id",
            ("@id", first.Id)));
    }

    // ---- Payslips ----

    [IntegrationFact]
    public async Task Processing_stores_the_details_and_a_used_policy_is_not_changed()
    {
        var world = await SeedPayrollAsync();
        var policy = Succeeded(await CreatePolicy(NewPolicy(world.Employee.CompanyId) with
        {
            NightStart = new TimeOnly(19, 0),
            NightEnd = new TimeOnly(5, 0),
            NightRateType = "Multiplier",
            NightRateValue = 0.5m,
        }));
        await AddOvertimeAsync(world.Employee.Id, "1999-01-12");
        var run = await CreateRunAsync();

        await ProcessedAsync(run);

        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items);
        var rows = Succeeded(await RowsAsync(payslip.Id));
        Assert.Equal([("Overtime", 120), ("NightPremium", 60)], rows.Select(row => (row.Kind, row.Minutes)));
        Assert.All(rows, row => Assert.Equal((policy.Name, 5.9524m), (row.PolicyName, row.HourlyRate)));
        Assert.Equal([17.8571m, 2.9762m], rows.Select(row => row.Amount));
        Assert.Equal([17.86m, 2.98m], payslip.Earnings.Where(line => line.Code == "OT").Select(line => line.Amount));
        Assert.Equal(2, await ScalarAsync<int>("SELECT CAST(MAX(EntryRow) AS int) FROM pay.PayslipOvertime WHERE PayslipId = @id", ("@id", payslip.Id)));

        var used = Succeeded(await Get<OvertimePolicyDto>(policy.Id));
        Assert.Equal((true, new DateOnly(1999, 1, 12)), (used.IsUsed, used.LastUsedOn!.Value));
        Failed(await UpdatePolicy(policy.Id, UpdateOf(used)), ErrorType.Conflict);
        Assert.True((await Delete<OvertimePolicyDto>(policy.Id, Requests.Version(used.RowVersion))).IsFailure);

        // One payslip per entry, whatever writes it; and a used policy cannot go.
        Assert.Equal(2601, await Sql.ErrorNumberOfAsync(
            """
            INSERT INTO pay.PayslipOvertime (PayslipId, OvertimeRecordId, OvertimePolicyId, SortOrder, EntryRow, [Date], Kind, DayType, ApprovedMinutes, Minutes, Amount)
            SELECT PayslipId, OvertimeRecordId, OvertimePolicyId, 99, EntryRow, [Date], 'None', DayType, ApprovedMinutes, 0, 0 FROM pay.PayslipOvertime WHERE PayslipId = @id AND EntryRow = 1
            """,
            ("@id", payslip.Id)));
        Assert.Equal(547, await Sql.ErrorNumberOfAsync("DELETE FROM pay.OvertimePolicy WHERE Id = @id", ("@id", policy.Id)));
    }

    [IntegrationFact]
    public async Task The_details_of_an_approved_run_are_locked_and_go_with_the_payslips_when_it_returns_to_draft()
    {
        var world = await SeedPayrollAsync();
        Succeeded(await CreatePolicy(NewPolicy(world.Employee.CompanyId)));
        await AddOvertimeAsync(world.Employee.Id, "1999-01-12");
        var run = await CreateRunAsync();
        var processed = await ProcessedAsync(run);
        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items);
        await ActAsSecondUserAsync();
        var approved = Succeeded(await ApproveAsync(processed));

        Assert.Equal(51005, await Sql.ErrorNumberOfAsync("UPDATE pay.PayslipOvertime SET Note = N'x' WHERE PayslipId = @id", ("@id", payslip.Id)));
        Assert.Equal(51005, await Sql.ErrorNumberOfAsync("DELETE FROM pay.PayslipOvertime WHERE PayslipId = @id", ("@id", payslip.Id)));

        var draft = Succeeded(await ReturnToDraftAsync(approved));
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.PayslipOvertime WHERE PayslipId = @id", ("@id", payslip.Id)));
        await ProcessedAsync(draft);
        Assert.Equal(120, Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items).OvertimeMinutes);
    }

    [IntegrationFact]
    public async Task A_late_approval_is_paid_in_the_next_run_once_and_keeps_the_earlier_run_from_returning()
    {
        var world = await SeedPayrollAsync();
        Succeeded(await CreatePolicy(NewPolicy(world.Employee.CompanyId) with { LateApproval = "NextPeriod", WeeklyCapMinutes = 100 }));
        var january = await CreateRunAsync(1);
        var processed = await ProcessedAsync(january);
        await ActAsSecondUserAsync();
        Succeeded(await ApproveAsync(processed));
        await AddOvertimeAsync(world.Employee.Id, "1999-01-12", "2027-01-01T00:00:00");
        var february = await CreateRunAsync(2);

        var later = await ProcessedAsync(february);

        Assert.Equal(
            [
                $"{world.Employee.EmployeeCode}: 20 approved overtime minutes over a cap were not paid.",
                $"{world.Employee.EmployeeCode}: 1 overtime entries of earlier periods are paid in this run.",
            ],
            later.Warnings);
        Assert.Equal(100, Assert.Single(Succeeded(await PayslipsOfAsync(february.Id)).Items).OvertimeMinutes);
        var refused = Failed(await ReturnToDraftAsync(Succeeded(await Get<PayrollRunDto>(january.Id))), ErrorType.Conflict);
        Assert.Equal("February 1999 holds overtime of January 1999. Return February 1999 to draft first.", refused.Message);

        var again = await ProcessedAsync(Succeeded(await ReturnToDraftAsync(later)));
        Assert.Equal(later.Warnings, again.Warnings);
    }

    [IntegrationFact]
    public async Task Whoever_set_a_policy_the_run_used_does_not_approve_it()
    {
        var world = await SeedPayrollAsync();
        var policy = Succeeded(await CreatePolicy(NewPolicy(world.Employee.CompanyId) with { IsEligible = false })); // a None row counts too
        await AddOvertimeAsync(world.Employee.Id, "1999-01-12");
        Assert.Equal(TestAdministrator.AccountId, await ScalarAsync<int>("SELECT CreatedByUserId FROM pay.OvertimePolicy WHERE Id = @id", ("@id", policy.Id)));
        await ActAsSecondUserAsync(); // somebody else processes the run
        var processed = await ProcessedAsync(await CreateRunAsync());

        CurrentUserId = null; // the test administrator, who created the policy
        CurrentUserName = null;
        var refused = Failed(await ApproveAsync(processed), ErrorType.Conflict);
        Assert.Equal("You set an overtime policy this payroll uses, so someone else must approve it.", refused.Message);
        Assert.Equal("Pending Approval", Succeeded(await Get<PayrollRunDto>(processed.Id)).Status);

        var third = await TestAccounts.CreateAsync(TestAccounts.EmailFor(Tag, "third"));
        CurrentUserId = third.AccountId;
        CurrentUserName = $"{Tag} Third";
        Assert.Equal("Approved", Succeeded(await ApproveAsync(Succeeded(await Get<PayrollRunDto>(processed.Id)))).Status);
    }

    [IntegrationFact]
    public async Task Earlier_rates_and_components_stay_in_the_history_tables()
    {
        var company = await SeedCompanyAsync();
        var housing = await CreateComponentAsync("HOUS", "Housing", "Earning", "PercentOfBasic", 10m);
        var created = Succeeded(await CreatePolicy(NewPolicy(company.Id) with { BaseType = "BasicPlusComponents", ComponentIds = [housing.Id] }));

        Succeeded(await UpdatePolicy(created.Id, UpdateOf(created) with { Rates = Rates(value: 2m) })); // the base is Basic again, without components

        Assert.Equal(4, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.OvertimePolicyRateHistory WHERE OvertimePolicyId = @id AND [Value] = 1.5", ("@id", created.Id)));
        Assert.Equal(1, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.OvertimePolicyComponentHistory WHERE OvertimePolicyId = @id", ("@id", created.Id)));
        Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM pay.OvertimePolicyComponent WHERE OvertimePolicyId = @id", ("@id", created.Id)));
    }

    [IntegrationFact]
    public async Task Processing_holds_the_overtime_lock_until_it_has_saved()
    {
        await SeedPayrollAsync();
        var run = await CreateRunAsync();
        const string probe =
            """
            DECLARE @outcome int;
            BEGIN TRANSACTION;
            EXEC @outcome = sys.sp_getapplock @Resource = N'overtime-pay', @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 0;
            ROLLBACK;
            SELECT @outcome;
            """;
        int? during = null;
        BeforeNextSave = async () => during = await ScalarAsync<int>(probe);

        await ProcessedAsync(run);

        Assert.Equal(-1, during); // refused at once: somebody holds it
        Assert.Equal(0, await ScalarAsync<int>(probe));
    }

    // ---- Over HTTP ----

    [IntegrationFact]
    public async Task The_routes_answer_with_the_documented_json()
    {
        var world = await SeedPayrollAsync();
        using var factory = new ApiFactory();
        factory.EnsurePointsAtTestDatabase();
        using var client = factory.CreateBrowserClient(out _);
        await client.SignInAsync(TestAdministrator.Account);

        var created = await client.PostAsJsonAsync("/api/overtime-policies", new
        {
            name = Name("Overtime"),
            companyId = world.Employee.CompanyId,
            effectiveFrom = "1998-01-01",
            divisorMethod = "ActualWorkingDays",
            nightStart = "22:00",
            nightEnd = "06:00",
            nightRateType = "Multiplier",
            nightRateValue = 0.25,
            minMinutes = 30,
            maxMinutes = 240,
            rates = Rates(),
        });
        var policy = await created.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(
            [
                "id", "name", "companyId", "jobGradeId", "employmentType", "effectiveFrom", "effectiveTo", "isEligible", "maxBasicSalary", "baseType", "componentIds",
                "divisorMethod", "divisorValue", "hoursMethod", "hoursPerDay", "minutesSource", "minMinutes", "maxMinutes", "thresholdMinutes", "thresholdMode",
                "roundingMode", "roundingMinutes", "dailyCapMinutes", "weeklyCapMinutes", "monthlyCapMinutes", "splitAtMidnight", "nightStart", "nightEnd",
                "nightRateType", "nightRateValue", "lateApproval", "punchThresholdMinutes", "promptAfterCheckOut", "showMissingRequest", "promptMinMinutes", "rates", "isDefault", "isUsed", "lastUsedOn", "status", "rowVersion",
            ],
            policy.EnumerateObject().Select(property => property.Name));
        Assert.Equal(("22:00", "1998-01-01", "Current"), (policy.GetProperty("nightStart").GetString(), policy.GetProperty("effectiveFrom").GetString(), policy.GetProperty("status").GetString()));

        var limits = await client.GetFromJsonAsync<JsonElement>($"/api/overtime-records/limits?employeeId={world.Employee.Id}&date=1999-01-12");
        Assert.Equal("""{"minMinutes":30,"maxMinutes":240,"isEligible":true,"promptAfterCheckOut":true,"showMissingRequest":true,"promptMinMinutes":30}""", limits.GetRawText());

        var preview = await client.PostAsJsonAsync("/api/overtime-policies/preview", new
        {
            policy = new { name = "Preview", divisorMethod = "ActualWorkingDays", effectiveFrom = "1998-01-01", rates = Rates() },
            basicSalary = 900000,
            workingDays = 20,
            dayType = "Normal",
            startTime = "18:00",
            endTime = "20:00",
        });
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        Assert.Equal(16875m, (await preview.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("total").GetDecimal());

        await AddOvertimeAsync(world.Employee.Id, "1999-01-12");
        var run = await CreateRunAsync();
        await ProcessedAsync(run);
        var payslip = Assert.Single(Succeeded(await PayslipsOfAsync(run.Id)).Items);
        var rows = await client.GetFromJsonAsync<JsonElement>($"/api/payslips/{payslip.Id}/overtime");
        Assert.Equal(
            ["overtimeRecordId", "policyName", "date", "kind", "dayType", "approvedMinutes", "minutes", "rateType", "rateValue", "hourlyRate", "amount", "note"],
            Assert.Single(rows.EnumerateArray().ToList()).EnumerateObject().Select(property => property.Name));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/me/payslips/{payslip.Id}/overtime")).StatusCode); // not the administrator's

        var refused = await client.PostAsJsonAsync($"/api/overtime-policies/{policy.GetProperty("id").GetInt32()}/end", new { rowVersion = policy.GetProperty("rowVersion").GetString(), effectiveTo = "1999-01-11" });
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
    }
}
