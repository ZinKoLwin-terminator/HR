using Apex.Hrms.Application.Payroll.Structures;
using Apex.Hrms.Application.Tests.Fakes;
using static Apex.Hrms.Application.Tests.Fakes.PayrollFixtures;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// The structure cards' summary: per structure, the employees whose current assignment (latest effective today or earlier) is
/// on it and who have not left, a few of their ids, and the modified time on the structure DTO. The fake clock says 2026-11-09.
/// </summary>
public sealed class SalaryStructureSummaryTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<IReadOnlyList<SalaryStructureSummaryDto>> SummaryAsync() =>
        ResultAssert.Succeeded(await host.Get<ISalaryStructureSummaryHandler>().HandleAsync(default));

    [Fact]
    public async Task No_structures_give_an_empty_list()
    {
        Assert.Empty(await SummaryAsync());
    }

    [Fact]
    public async Task Employees_count_on_their_current_structure_only()
    {
        var seed = await host.SeedPayrollAsync();
        var mgmt = await host.CreateStructureAsync(NewStructure("MGMT", "Management", seed.Housing.Id));
        var empty = await host.CreateStructureAsync(NewStructure("EXEC", "Executive", seed.Housing.Id));

        // Moved from STAFF to MGMT in 2025: counts on MGMT only.
        var moved = await host.CreatePayrollEmployeeAsync(seed.Org, "moved.test@example.test");
        await host.CreateAssignmentAsync(NewAssignment(moved.Id, seed.Structure.Id, from: new DateOnly(2021, 1, 1)));
        await host.CreateAssignmentAsync(NewAssignment(moved.Id, mgmt.Id, from: new DateOnly(2025, 1, 1)));

        // A move that starts next month does not count yet: still on STAFF.
        var future = await host.CreatePayrollEmployeeAsync(seed.Org, "future.test@example.test");
        await host.CreateAssignmentAsync(NewAssignment(future.Id, seed.Structure.Id, from: new DateOnly(2021, 1, 1)));
        await host.CreateAssignmentAsync(NewAssignment(future.Id, mgmt.Id, from: new DateOnly(2026, 12, 1)));

        // Only a future assignment: not on any structure today.
        var notYet = await host.CreatePayrollEmployeeAsync(seed.Org, "notyet.test@example.test");
        await host.CreateAssignmentAsync(NewAssignment(notYet.Id, empty.Id, from: new DateOnly(2026, 12, 1)));

        var rows = await SummaryAsync();

        Assert.Equal([seed.Structure.Id, mgmt.Id, empty.Id], rows.Select(row => row.StructureId));
        var staff = rows.Single(row => row.StructureId == seed.Structure.Id);
        Assert.Equal(2, staff.EmployeeCount);
        Assert.Equal([seed.Employee.Id, future.Id], staff.EmployeeIds);
        Assert.Equal([moved.Id], rows.Single(row => row.StructureId == mgmt.Id).EmployeeIds);
        Assert.Equal(0, rows.Single(row => row.StructureId == empty.Id).EmployeeCount);
    }

    [Fact]
    public async Task At_most_five_employee_ids_are_returned_while_the_count_is_complete()
    {
        var seed = await host.SeedPayrollAsync();
        for (var i = 0; i < 6; i++)
        {
            var employee = await host.CreatePayrollEmployeeAsync(seed.Org, $"many{i}.test@example.test");
            await host.CreateAssignmentAsync(NewAssignment(employee.Id, seed.Structure.Id));
        }

        var staff = Assert.Single(await SummaryAsync());

        Assert.Equal(7, staff.EmployeeCount);
        Assert.Equal(5, staff.EmployeeIds.Count);
        Assert.Equal(staff.EmployeeIds.Order(), staff.EmployeeIds);
    }

    [Fact]
    public async Task The_structure_dto_carries_the_utc_time_of_the_last_save()
    {
        var seed = await host.SeedPayrollAsync();

        Assert.Equal(DateTimeKind.Utc, seed.Structure.ModifiedAt.Kind);
    }
}
