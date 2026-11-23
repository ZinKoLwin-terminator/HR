using Apex.Hrms.Application.Payroll.Assignments;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Domain.Common;
using static Apex.Hrms.Application.Tests.Fakes.PayrollFixtures;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// The form preview: band, the neighbouring assignments, the change and a sample month of pay, with every rule a save would
/// break. The seed puts the employee on STAFF at 1000 from 2020-01-01, inside the PG1 band (500 – 5000).
/// </summary>
public sealed class SalaryPreviewTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private Task<Result<SalaryPreviewDto>> Preview(SalaryPreviewRequest request) =>
        host.Get<ISalaryPreviewHandler>().HandleAsync(request, default);

    [Fact]
    public async Task A_revision_shows_the_previous_salary_the_change_and_the_pay()
    {
        var seed = await host.SeedPayrollAsync();

        var preview = ResultAssert.Succeeded(await Preview(
            new SalaryPreviewRequest(seed.Employee.Id, seed.Structure.Id, 1100m, new DateOnly(2026, 12, 1))));

        Assert.Equal(seed.Assignment.Id, preview.Previous!.Id);
        Assert.Equal(1000m, preview.Previous.BasicSalary);
        Assert.Equal(new DateOnly(2026, 11, 30), preview.PreviousEndsOn);
        Assert.Equal(10.0m, preview.ChangePercent);
        Assert.Null(preview.NextEffectiveFrom);
        Assert.Empty(preview.Issues);
        Assert.True(preview.InBand);
        Assert.Equal("PG1", preview.GradeCode);
        // Housing 10% of 1100 plus Transport 50; Tax 5% and Social 2% of gross.
        Assert.Equal(1100m, preview.Basic);
        Assert.Equal(1260m, preview.Gross);
        Assert.Equal(88.2m, preview.TotalDeductions);
        Assert.Equal(1171.8m, preview.Net);
        Assert.Equal(["HOUSING", "TRANSPORT"], preview.Earnings.Select(line => line.Code));
    }

    [Fact]
    public async Task Editing_a_row_leaves_it_out_so_it_is_a_first_salary_without_a_date_clash()
    {
        var seed = await host.SeedPayrollAsync();

        var preview = ResultAssert.Succeeded(await Preview(new SalaryPreviewRequest(
            seed.Employee.Id, seed.Structure.Id, 1200m, seed.Assignment.EffectiveFrom, seed.Assignment.Id)));

        Assert.Null(preview.Previous);
        Assert.Null(preview.PreviousEndsOn);
        Assert.Null(preview.ChangePercent);
        Assert.Empty(preview.Issues);
    }

    [Fact]
    public async Task A_row_between_two_others_names_the_next_change()
    {
        var seed = await host.SeedPayrollAsync();
        await host.CreateAssignmentAsync(NewAssignment(seed.Employee.Id, seed.Structure.Id, 1500m, new DateOnly(2027, 1, 1)));

        var preview = ResultAssert.Succeeded(await Preview(
            new SalaryPreviewRequest(seed.Employee.Id, seed.Structure.Id, 1200m, new DateOnly(2026, 6, 1))));

        Assert.Equal(seed.Assignment.Id, preview.Previous!.Id);
        Assert.Equal(new DateOnly(2027, 1, 1), preview.NextEffectiveFrom);
    }

    [Fact]
    public async Task Every_broken_rule_is_listed_with_the_message_a_save_returns()
    {
        var seed = await host.SeedPayrollAsync();

        var preview = ResultAssert.Succeeded(await Preview(
            new SalaryPreviewRequest(seed.Employee.Id, seed.Structure.Id, 9000m, seed.Assignment.EffectiveFrom)));

        Assert.False(preview.InBand);
        Assert.Equal(100, preview.BandPosition);
        Assert.Contains(new SalaryPreviewIssueDto("basicSalary", "Outside the PG1 band (500 – 5000)."), preview.Issues);
        Assert.Contains(new SalaryPreviewIssueDto("effectiveFrom", "Another assignment starts on this date."), preview.Issues);

        var saved = await host.CreateAssignment(NewAssignment(seed.Employee.Id, seed.Structure.Id, 9000m, new DateOnly(2026, 12, 1)));
        Assert.Equal(["Outside the PG1 band (500 – 5000)."], ResultAssert.Failed(saved, ErrorType.Validation).FieldErrors!["basicSalary"]);
    }

    [Fact]
    public async Task A_basic_of_zero_previews_without_failing()
    {
        var seed = await host.SeedPayrollAsync();

        var preview = ResultAssert.Succeeded(await Preview(
            new SalaryPreviewRequest(seed.Employee.Id, seed.Structure.Id, 0m, new DateOnly(2026, 12, 1))));

        Assert.Equal(0m, preview.Basic);
        Assert.Equal(-100.0m, preview.ChangePercent);
        Assert.False(preview.InBand);
    }

    [Fact]
    public async Task A_missing_structure_and_a_negative_basic_are_validation_errors()
    {
        var seed = await host.SeedPayrollAsync();

        ResultAssert.Failed(
            await Preview(new SalaryPreviewRequest(seed.Employee.Id, 9999, 1000m, new DateOnly(2026, 12, 1))),
            ErrorType.Validation);
        ResultAssert.Failed(
            await Preview(new SalaryPreviewRequest(seed.Employee.Id, seed.Structure.Id, -1m, new DateOnly(2026, 12, 1))),
            ErrorType.Validation);
    }

    [Fact]
    public async Task Without_payroll_approve_another_employees_preview_is_not_found()
    {
        var seed = await host.SeedPayrollAsync();
        var officer = await host.CreatePayrollEmployeeAsync(seed.Org, "ben.test@example.test");
        host.User.EmployeeId = officer.Id;
        host.Permissions.Only("payroll:View", "employees:View");

        var result = await Preview(new SalaryPreviewRequest(seed.Employee.Id, seed.Structure.Id, 1100m, new DateOnly(2026, 12, 1)));

        ResultAssert.Failed(result, ErrorType.NotFound);
    }
}
