using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Rotations;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// Rotation patterns (att.RotationPattern, att.RotationPatternStep) and rotation rows of the shift timeline against SQL Server:
/// the steps saved and read back, changed in place, the step trigger (51201) and its 409, the check constraint of a rotation row,
/// the representative shift written today and by the activator, and the delete guards. The clock is 08:00 UTC on Monday
/// 2026-11-09, so today is 2026-11-09.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class RotationPatternTests : DatabaseTest
{
    private static readonly DateOnly Monday = new(2026, 11, 9);

    private ShiftCreateRequest NewShift(string suffix, string name) => new(
        Code(suffix),
        Name(name),
        new TimeOnly(9, 0),
        new TimeOnly(18, 0),
        60,
        15,
        [1, 2, 3, 4, 5],
        false,
        "#3f6fd8",
        "Active");

    private async Task<ShiftDto> SeedShiftAsync(string suffix, string name) =>
        Succeeded(await InScopeAsync(sp => sp.GetRequiredService<ICreateHandler<ShiftCreateRequest, ShiftDto>>().HandleAsync(NewShift(suffix, name), default)));

    private Task<Result<RotationPatternDto>> CreatePattern(string suffix, params RotationPatternStepRequest?[] steps) =>
        InScopeAsync(sp => sp.GetRequiredService<ICreateHandler<RotationPatternCreateRequest, RotationPatternDto>>()
            .HandleAsync(new RotationPatternCreateRequest(Code(suffix), Name("Rotation"), "#3f6fd8", "Active", steps), default));

    private Task<Result<RotationPatternDto>> UpdatePattern(RotationPatternDto current, params RotationPatternStepRequest?[] steps) =>
        InScopeAsync(sp => sp.GetRequiredService<IUpdateHandler<RotationPatternUpdateRequest, RotationPatternDto>>().HandleAsync(
            current.Id,
            new RotationPatternUpdateRequest(current.Code, current.Name, current.Color, steps, Requests.Version(current.RowVersion)),
            default));

    private Task<Result<ShiftAssignmentResultDto>> AssignRotation(int employeeId, int patternId, DateOnly from, DateOnly? anchor = null) =>
        InScopeAsync(sp => sp.GetRequiredService<IShiftAssignmentHandler>()
            .HandleAsync(new ShiftAssignmentRequest([employeeId], null, from, patternId, anchor), default));

    private static RotationPatternStepRequest Step(int? shiftId, int days) => new(shiftId, days);

    private async Task<(ShiftDto Day, ShiftDto Evening, EmployeeDto Mia, RotationPatternDto Pattern)> SeedAsync()
    {
        var org = await SeedOrganizationAsync();
        var day = await SeedShiftAsync("DAY", "Day");
        var evening = await SeedShiftAsync("EVE", "Evening");
        var mia = Succeeded(await Create(Requests.Employee(org.Company.Id, org.Branch.Id, org.Department.Id, org.Position.Id, org.Grade.Id, "1", "mia") with { ShiftId = day.Id }));
        var pattern = Succeeded(await CreatePattern("R1", Step(null, 2), Step(evening.Id, 3), Step(day.Id, 2)));
        return (day, evening, mia, pattern);
    }

    private static Task<int> ShiftOfAsync(int employeeId) =>
        Sql.ScalarAsync<int>("SELECT ISNULL(ShiftId, 0) FROM hr.Employee WHERE Id = @id", ("@id", employeeId));

    private static Task<int> RowsAsync(int employeeId, string where) =>
        Sql.ScalarAsync<int>($"SELECT COUNT(*) FROM att.EmployeeShiftAssignment WHERE EmployeeId = @id AND {where}", ("@id", employeeId));

    private Task<int> RunActivatorAsync() => InScopeAsync(async sp =>
    {
        var clock = sp.GetRequiredService<IClock>();
        return await sp.GetRequiredService<IDueShiftAssignments>().ApplyAsync(clock.Today, clock.UtcNow, default);
    });

    [IntegrationFact]
    public async Task A_pattern_is_saved_with_its_steps_and_read_back_with_them()
    {
        var (day, evening, _, pattern) = await SeedAsync();

        var read = Succeeded(await Get<RotationPatternDto>(pattern.Id));

        Assert.Equal([new RotationPatternStepDto(1, null, 2), new RotationPatternStepDto(2, evening.Id, 3), new RotationPatternStepDto(3, day.Id, 2)], read.Steps);
        Assert.Equal((7, false), (read.CycleDays, read.InUse));
        Assert.Equal(3, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM att.RotationPatternStep WHERE RotationPatternId = @id", ("@id", pattern.Id)));
    }

    [IntegrationFact]
    public async Task The_steps_of_a_pattern_not_in_use_change_in_place_and_shrink()
    {
        var (day, evening, _, pattern) = await SeedAsync();

        var changed = Succeeded(await UpdatePattern(pattern, Step(day.Id, 4), Step(evening.Id, 1)));

        Assert.Equal([new RotationPatternStepDto(1, day.Id, 4), new RotationPatternStepDto(2, evening.Id, 1)], changed.Steps);
        Assert.Equal(2, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM att.RotationPatternStep WHERE RotationPatternId = @id", ("@id", pattern.Id)));
    }

    [IntegrationFact]
    public async Task A_rotation_today_stores_the_row_and_the_first_working_shift()
    {
        var (_, evening, mia, pattern) = await SeedAsync();

        var result = Succeeded(await AssignRotation(mia.Id, pattern.Id, Monday, Monday.AddDays(-3)));

        Assert.Equal(1, result.Assigned);
        Assert.Equal(evening.Id, await ShiftOfAsync(mia.Id));
        Assert.Equal(1, await RowsAsync(mia.Id, $"ShiftId IS NULL AND RotationPatternId = {pattern.Id} AND RotationAnchorDate = '2026-11-06' AND EffectiveFrom = '2026-11-09' AND AppliedOn = '2026-11-09'"));
        Assert.True(Succeeded(await Get<RotationPatternDto>(pattern.Id)).InUse);
    }

    [IntegrationFact]
    public async Task The_steps_of_a_pattern_in_use_are_fixed_by_the_api_and_by_the_trigger()
    {
        var (day, _, mia, pattern) = await SeedAsync();
        Succeeded(await AssignRotation(mia.Id, pattern.Id, Monday));
        var current = Succeeded(await Get<RotationPatternDto>(pattern.Id));

        var update = await UpdatePattern(current, Step(day.Id, 7));

        Assert.Equal(RotationPattern.InUseStepsMessage, Failed(update, ErrorType.Conflict).Message);
        Assert.Equal(51201, await Sql.ErrorNumberOfAsync("UPDATE att.RotationPatternStep SET Days = 5 WHERE RotationPatternId = @id AND Sequence = 1", ("@id", pattern.Id)));
        Assert.Equal(51201, await Sql.ErrorNumberOfAsync("INSERT INTO att.RotationPatternStep (RotationPatternId, Sequence, ShiftId, Days) VALUES (@id, 9, NULL, 1)", ("@id", pattern.Id)));
        Assert.Equal((short)2, await Sql.ScalarAsync<short>("SELECT Days FROM att.RotationPatternStep WHERE RotationPatternId = @id AND Sequence = 1", ("@id", pattern.Id)));
        Assert.Equal("This rotation pattern is in use and cannot be deleted. Deactivate it instead.", Failed(await Delete<RotationPatternDto>(pattern.Id, Requests.Version(current.RowVersion)), ErrorType.Conflict).Message);
    }

    [IntegrationFact]
    public async Task A_rotation_row_with_a_shift_or_a_cycle_start_after_its_start_is_refused_by_the_check()
    {
        var (day, _, mia, pattern) = await SeedAsync();

        var withShift = await Sql.ErrorNumberOfAsync(
            "INSERT INTO att.EmployeeShiftAssignment (EmployeeId, ShiftId, EffectiveFrom, AppliedOn, RotationPatternId, RotationAnchorDate) VALUES (@e, @s, '2026-12-01', NULL, @p, '2026-12-01')",
            ("@e", mia.Id), ("@s", day.Id), ("@p", pattern.Id));
        var lateAnchor = await Sql.ErrorNumberOfAsync(
            "INSERT INTO att.EmployeeShiftAssignment (EmployeeId, ShiftId, EffectiveFrom, AppliedOn, RotationPatternId, RotationAnchorDate) VALUES (@e, NULL, '2026-12-01', NULL, @p, '2026-12-02')",
            ("@e", mia.Id), ("@p", pattern.Id));

        Assert.Equal(547, withShift);
        Assert.Equal(547, lateAnchor);
    }

    [IntegrationFact]
    public async Task The_activator_applies_a_scheduled_rotation_with_the_first_working_shift()
    {
        var (_, evening, mia, pattern) = await SeedAsync();
        Assert.Equal(1, Succeeded(await AssignRotation(mia.Id, pattern.Id, Monday.AddDays(1))).Scheduled);
        Time.Advance(TimeSpan.FromDays(1));

        Assert.True(await RunActivatorAsync() >= 1);

        Assert.Equal(evening.Id, await ShiftOfAsync(mia.Id));
        Assert.Equal(1, await RowsAsync(mia.Id, $"RotationPatternId = {pattern.Id} AND AppliedOn = '2026-11-10'"));
    }

    [IntegrationFact]
    public async Task A_shift_a_step_uses_cannot_be_deleted_and_an_unused_pattern_takes_its_steps_with_it()
    {
        var (_, evening, _, pattern) = await SeedAsync();

        var shiftDelete = await Delete<ShiftDto>(evening.Id, Requests.Version(evening.RowVersion));
        var patternDelete = await Delete<RotationPatternDto>(pattern.Id, Requests.Version(pattern.RowVersion));

        Assert.Contains("1 rotation pattern(s)", Failed(shiftDelete, ErrorType.Conflict).Message, StringComparison.Ordinal);
        Assert.True(patternDelete.IsSuccess);
        Assert.Equal(0, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM att.RotationPatternStep WHERE RotationPatternId = @id", ("@id", pattern.Id)));
    }

    [IntegrationFact]
    public async Task The_employee_list_returns_the_rotation_in_force_and_the_scheduled_one()
    {
        var (_, _, mia, pattern) = await SeedAsync();
        Succeeded(await AssignRotation(mia.Id, pattern.Id, Monday));
        var other = Succeeded(await CreatePattern("R2", Step(mia.ShiftId, 1)));
        Succeeded(await AssignRotation(mia.Id, other.Id, new DateOnly(2026, 12, 1), new DateOnly(2026, 11, 30)));

        var list = Succeeded(await Query<EmployeeListItemDto, EmployeeFilter>(new PageRequest<EmployeeFilter>(0, 50, null, Tag, new EmployeeFilter())));
        var item = list.Items.Single(row => row.Id == mia.Id);

        Assert.Equal((pattern.Id, Monday), (item.RotationPatternId, item.RotationAnchorDate));
        Assert.Equal((other.Id, new DateOnly(2026, 11, 30), new DateOnly(2026, 12, 1)), (item.NextRotationPatternId, item.NextRotationAnchorDate, item.NextShiftFrom));
    }
}
