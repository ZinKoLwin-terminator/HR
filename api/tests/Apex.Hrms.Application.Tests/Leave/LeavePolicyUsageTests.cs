using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Leave.LeavePolicies;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;

namespace Apex.Hrms.Application.Tests.Leave;

/// <summary>
/// <c>GET /api/leave-policies/usage</c>: how many current employees each policy decides leave for today (the fake clock's
/// 2026-11-09). The employees joined on 2024-03-01 unless a test says otherwise.
/// </summary>
public sealed class LeavePolicyUsageTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<Dictionary<int, int>> UsageAsync() =>
        ResultAssert.Succeeded(await host.Get<ILeavePolicyUsageHandler>().HandleAsync(default))
            .ToDictionary(line => line.LeavePolicyId, line => line.Employees);

    [Fact]
    public async Task The_most_specific_policy_counts_each_employee_once()
    {
        var org = await host.SeedOrgAsync();
        var senior = await host.CreateJobGradeAsync("G7");
        var type = await host.CreateTypeAsync(LeaveFixtures.NewType(days: 15m));
        var all = await host.CreatePolicyAsync(LeaveFixtures.NewPolicy(type.Id, "Annual leave — all staff"));
        var seniors = await host.CreatePolicyAsync(LeaveFixtures.NewPolicy(type.Id, "Annual leave — senior", jobGradeId: senior.Id, days: 20m));
        var interns = await host.CreatePolicyAsync(LeaveFixtures.NewPolicy(type.Id, "Annual leave — interns", employmentType: "Intern", days: 6m));
        var unused = await host.CreatePolicyAsync(LeaveFixtures.NewPolicy(type.Id, "Annual leave — part-time", employmentType: "Part-time", days: 8m, status: "Inactive"));

        await host.CreateLeaveEmployeeAsync(org, "a@example.test");
        await host.CreateLeaveEmployeeAsync(org, "b@example.test");
        await host.CreateLeaveEmployeeAsync(org, "c@example.test", jobGradeId: senior.Id);
        // A senior intern: the grade outranks the employment type.
        await host.CreateLeaveEmployeeAsync(org, "d@example.test", jobGradeId: senior.Id, employmentType: "Intern");
        await host.CreateLeaveEmployeeAsync(org, "e@example.test", employmentType: "Intern");
        await host.CreateLeaveEmployeeAsync(org, "f@example.test", employmentType: "Part-time");

        var usage = await UsageAsync();

        Assert.Equal(3, usage[all.Id]);
        Assert.Equal(2, usage[seniors.Id]);
        Assert.Equal(1, usage[interns.Id]);
        Assert.Equal(0, usage[unused.Id]);
    }

    [Fact]
    public async Task Employees_short_of_the_minimum_service_and_former_employees_are_not_counted()
    {
        var org = await host.SeedOrgAsync();
        var type = await host.CreateTypeAsync(LeaveFixtures.NewType());
        var policy = await host.CreatePolicyAsync(LeaveFixtures.NewPolicy(type.Id, minServiceMonths: 3));

        await host.CreateLeaveEmployeeAsync(org, "long@example.test");
        await host.CreateLeaveEmployeeAsync(org, "new@example.test", joined: new DateOnly(2026, 10, 1));
        var leaver = await host.CreateLeaveEmployeeAsync(org, "gone@example.test");
        ResultAssert.Succeeded(await host.Command<ExitEmployeeCommand, EmployeeDto>(
            new ExitEmployeeCommand(leaver.Id, Requests.Version(leaver.RowVersion), new DateOnly(2026, 11, 2), "Resigned")));

        Assert.Equal(1, (await UsageAsync())[policy.Id]);
    }

    [Fact]
    public async Task A_type_for_one_gender_only_counts_employees_of_that_gender()
    {
        var org = await host.SeedOrgAsync();
        var maternity = await host.CreateTypeAsync(LeaveFixtures.NewType("MAT", "Maternity Leave", days: 98m) with { EligibleGender = "Female" });
        var policy = await host.CreatePolicyAsync(LeaveFixtures.NewPolicy(maternity.Id, "Maternity leave — all staff", days: 98m));

        await host.CreateLeaveEmployeeAsync(org, "her@example.test", gender: "Female");
        await host.CreateLeaveEmployeeAsync(org, "him@example.test", gender: "Male");

        Assert.Equal(1, (await UsageAsync())[policy.Id]);
    }

    [Fact]
    public async Task Without_policies_the_usage_is_empty()
    {
        Assert.Empty(await UsageAsync());
    }
}
