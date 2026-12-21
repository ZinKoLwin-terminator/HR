using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Employees.ShiftAssignments;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.IntegrationTests;

/// <summary>
/// The effective-dated shift timeline (att.EmployeeShiftAssignment) against SQL Server: the bulk assignment today and for a later
/// date, the first row written when an employee is created, the employee PUT, the activator's batch (applied row, copied shift,
/// attribution to the scheduling user), the shift delete guard, the cascade with the employee, and two schedules racing for the
/// same date. The clock is 08:00 UTC on Monday 2026-11-09 (14:30 in Asia/Yangon), so today is 2026-11-09.
/// </summary>
[Collection(SqlServerFixtureDefinition.Name)]
[Trait("Category", "Integration")]
public sealed class ShiftAssignmentTests : DatabaseTest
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

    private async Task<(ShiftDto Morning, ShiftDto Evening, EmployeeDto Mia, EmployeeDto Ben)> SeedAsync(bool miaOnMorning = false)
    {
        var org = await SeedOrganizationAsync();
        var morning = await SeedShiftAsync("MOR", "Morning");
        var evening = await SeedShiftAsync("EVE", "Evening");
        var mia = Succeeded(await Create(Requests.Employee(org.Company.Id, org.Branch.Id, org.Department.Id, org.Position.Id, org.Grade.Id, "1", "mia") with { ShiftId = miaOnMorning ? morning.Id : null }));
        var ben = await SeedEmployeeAsync(org, "2", "ben");
        return (morning, evening, mia, ben);
    }

    private Task<Result<ShiftAssignmentResultDto>> Assign(IReadOnlyList<int> ids, int shiftId, DateOnly from) =>
        InScopeAsync(sp => sp.GetRequiredService<IShiftAssignmentHandler>().HandleAsync(new ShiftAssignmentRequest(ids, shiftId, from), default));

    private static Task<int> RowsAsync(int employeeId, string where = "1 = 1") =>
        Sql.ScalarAsync<int>($"SELECT COUNT(*) FROM att.EmployeeShiftAssignment WHERE EmployeeId = @id AND {where}", ("@id", employeeId));

    private static Task<int> ShiftOfAsync(int employeeId) =>
        Sql.ScalarAsync<int>("SELECT ISNULL(ShiftId, 0) FROM hr.Employee WHERE Id = @id", ("@id", employeeId));

    [IntegrationFact]
    public async Task Creating_an_employee_with_a_shift_writes_the_first_row_from_the_joining_date_applied_today()
    {
        var (morning, _, mia, ben) = await SeedAsync(miaOnMorning: true);

        Assert.Equal(1, await RowsAsync(mia.Id));
        Assert.Equal(morning.Id, await Sql.ScalarAsync<int>("SELECT ShiftId FROM att.EmployeeShiftAssignment WHERE EmployeeId = @id", ("@id", mia.Id)));
        Assert.Equal(new DateTime(2024, 3, 1), await Sql.ScalarAsync<DateTime>("SELECT EffectiveFrom FROM att.EmployeeShiftAssignment WHERE EmployeeId = @id", ("@id", mia.Id)));
        Assert.Equal(Monday.ToDateTime(TimeOnly.MinValue), await Sql.ScalarAsync<DateTime>("SELECT AppliedOn FROM att.EmployeeShiftAssignment WHERE EmployeeId = @id", ("@id", mia.Id)));
        Assert.Equal(0, await RowsAsync(ben.Id));
    }

    [IntegrationFact]
    public async Task Today_applies_at_once_and_a_later_date_is_stored_as_the_one_scheduled_row()
    {
        var (morning, evening, mia, ben) = await SeedAsync();

        var now = Succeeded(await Assign([mia.Id], morning.Id, Monday));
        var later = Succeeded(await Assign([mia.Id, ben.Id], evening.Id, new DateOnly(2026, 12, 1)));
        var again = Succeeded(await Assign([ben.Id], evening.Id, new DateOnly(2026, 12, 1)));

        Assert.Equal(1, now.Assigned);
        Assert.Equal(2, later.Scheduled);
        Assert.Equal(1, again.Skipped);
        Assert.Equal(morning.Id, await ShiftOfAsync(mia.Id));
        Assert.Equal(0, await ShiftOfAsync(ben.Id));
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn = '2026-11-09' AND EffectiveFrom = '2026-11-09'"));
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn IS NULL AND EffectiveFrom = '2026-12-01'"));
        Assert.Equal(1, await RowsAsync(ben.Id, "AppliedOn IS NULL"));

        var list = Succeeded(await Query<EmployeeListItemDto, EmployeeFilter>(new PageRequest<EmployeeFilter>(0, 50, null, Tag, new EmployeeFilter())));
        var item = list.Items.Single(row => row.Id == mia.Id);
        Assert.Equal(Monday, item.ShiftSince);
        Assert.Equal(evening.Id, item.NextShiftId);
        Assert.Equal(new DateOnly(2026, 12, 1), item.NextShiftFrom);
    }

    [IntegrationFact]
    public async Task The_employee_form_applies_a_new_shift_today_and_keeps_the_scheduled_move()
    {
        var (morning, evening, mia, _) = await SeedAsync();
        Succeeded(await Assign([mia.Id], evening.Id, new DateOnly(2026, 12, 1)));
        var current = Succeeded(await Get<EmployeeDto>(mia.Id));
        var update = new EmployeeUpdateRequest(
            current.EmployeeCode, current.FirstName, current.LastName, current.Gender, current.WorkEmail, current.PhotoUrl,
            current.CompanyId, current.BranchId, current.DepartmentId, current.SectionId, current.PositionId, current.JobGradeId,
            current.ManagerId, morning.Id, current.EmploymentType, current.JoiningDate, current.ProbationEndDate, Requests.Version(current.RowVersion));

        Succeeded(await Update(mia.Id, update));

        Assert.Equal(morning.Id, await ShiftOfAsync(mia.Id));
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn IS NULL AND EffectiveFrom = '2026-12-01'"));
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn = '2026-11-09'"));
    }

    [IntegrationFact]
    public async Task Several_moves_wait_at_once_and_each_is_cancelled_on_its_own()
    {
        var (morning, evening, mia, _) = await SeedAsync(miaOnMorning: true);
        Succeeded(await Assign([mia.Id], evening.Id, new DateOnly(2026, 12, 1)));
        Succeeded(await Assign([mia.Id], morning.Id, new DateOnly(2026, 12, 15)));

        var cancelled = await CancelAsync(mia.Id, new DateOnly(2026, 12, 1));
        var again = await CancelAsync(mia.Id, new DateOnly(2026, 12, 1));

        Assert.True(cancelled.IsSuccess);
        Assert.Equal(ErrorType.NotFound, again.Error.Type);
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn IS NULL"));
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn IS NULL AND EffectiveFrom = '2026-12-15'"));
        Assert.Equal(morning.Id, await ShiftOfAsync(mia.Id));
    }

    private Task<Result> CancelAsync(int employeeId, DateOnly from) =>
        InScopeAsync(sp => sp.GetRequiredService<ICancelScheduledShiftHandler>().HandleAsync(employeeId, from, default));

    [IntegrationFact]
    public async Task The_activator_batch_applies_due_rows_once_and_attributes_the_change_to_the_scheduling_user()
    {
        var (morning, _, mia, _) = await SeedAsync();
        Succeeded(await Assign([mia.Id], morning.Id, Monday.AddDays(1)));
        Time.Advance(TimeSpan.FromDays(1));

        var applied = await RunActivatorAsync();
        var again = await RunActivatorAsync();

        Assert.True(applied >= 1);
        Assert.Equal(0, again);
        Assert.Equal(morning.Id, await ShiftOfAsync(mia.Id));
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn = '2026-11-10' AND EffectiveFrom = '2026-11-10'"));
        Assert.Equal(TestAdministrator.AccountId, await Sql.ScalarAsync<int>("SELECT ModifiedByUserId FROM hr.Employee WHERE Id = @id", ("@id", mia.Id)));
        Assert.Equal(
            Time.GetUtcNow().UtcDateTime,
            await Sql.ScalarAsync<DateTime>("SELECT ModifiedAtUtc FROM hr.Employee WHERE Id = @id", ("@id", mia.Id)));
    }

    private Task<int> RunActivatorAsync() => InScopeAsync(async sp =>
    {
        var clock = sp.GetRequiredService<IClock>();
        return await sp.GetRequiredService<IDueShiftAssignments>().ApplyAsync(clock.Today, clock.UtcNow, default);
    });

    /// <summary>
    /// Matches an activator entry that names this test's employees. The entry names employees by code only, and an employee
    /// code carries the tag's hex part without the <c>TST-</c> prefix (see <c>Requests.EmployeeCode</c>), so filtering on
    /// <c>Tag</c> itself would never match.
    /// </summary>
    private string CodesPattern => $"%{Requests.EmployeeCode(string.Empty)}%";

    private Task<int> ActivatorEntriesAsync() =>
        Sql.ScalarAsync<int>(
            "SELECT COUNT(*) FROM app.ActivityLog WHERE Message LIKE '%scheduled shift move(s) applied:%' AND Message LIKE @codes",
            ("@codes", CodesPattern));

    [IntegrationFact]
    public async Task The_activator_writes_one_system_activity_entry_naming_the_moved_employees_by_code()
    {
        var (morning, _, mia, ben) = await SeedAsync();
        Succeeded(await Assign([mia.Id, ben.Id], morning.Id, Monday.AddDays(1)));
        Time.Advance(TimeSpan.FromDays(1));

        Assert.True(await RunActivatorAsync() >= 2);
        await RunActivatorAsync();

        Assert.Equal(1, await ActivatorEntriesAsync());
        Assert.Equal(
            $"2 scheduled shift move(s) applied: {mia.EmployeeCode}, {ben.EmployeeCode}",
            await Sql.ScalarAsync<string>("SELECT Message FROM app.ActivityLog WHERE Message LIKE '%scheduled shift move(s) applied:%' AND Message LIKE @codes", ("@codes", CodesPattern)));
        Assert.Equal("System", await Sql.ScalarAsync<string>("SELECT ActorName FROM app.ActivityLog WHERE Message LIKE '%scheduled shift move(s) applied:%' AND Message LIKE @codes", ("@codes", CodesPattern)));
        Assert.Equal(1, await Sql.ScalarAsync<int>("SELECT COUNT(*) FROM app.ActivityLog WHERE ActorUserId IS NULL AND Category = 'attendance' AND Message LIKE @codes", ("@codes", CodesPattern)));
        Assert.DoesNotContain("Mia", await Sql.ScalarAsync<string>("SELECT Message FROM app.ActivityLog WHERE Message LIKE '%scheduled shift move(s) applied:%' AND Message LIKE @codes", ("@codes", CodesPattern)), StringComparison.Ordinal);
    }

    [IntegrationFact]
    public async Task The_activator_writes_no_activity_entry_when_nothing_is_due()
    {
        var (morning, _, mia, _) = await SeedAsync();
        Succeeded(await Assign([mia.Id], morning.Id, new DateOnly(2026, 12, 1)));

        await RunActivatorAsync();

        Assert.Equal(0, await ActivatorEntriesAsync());
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn IS NULL"));
        Assert.Equal(0, await ShiftOfAsync(mia.Id));
    }

    [IntegrationFact]
    public async Task A_due_move_of_an_employee_who_has_left_is_deleted_not_applied()
    {
        var (morning, _, mia, ben) = await SeedAsync();
        Succeeded(await Assign([mia.Id, ben.Id], morning.Id, Monday.AddDays(1)));

        // Left by a path that does not go through the exit command (which cancels the move itself), e.g. an older client.
        await Sql.ExecuteAsync("UPDATE hr.Employee SET EmploymentStatus = 'Resigned', ExitDate = '2026-11-09' WHERE Id = @id", ("@id", mia.Id));
        Time.Advance(TimeSpan.FromDays(1));

        await RunActivatorAsync();

        Assert.Equal(0, await RowsAsync(mia.Id));
        Assert.Equal(0, await ShiftOfAsync(mia.Id));
        Assert.Equal(morning.Id, await ShiftOfAsync(ben.Id));
        Assert.Equal(1, await RowsAsync(ben.Id, "AppliedOn = '2026-11-10'"));
        Assert.Equal(
            $"1 scheduled shift move(s) applied: {ben.EmployeeCode}",
            await Sql.ScalarAsync<string>("SELECT Message FROM app.ActivityLog WHERE Message LIKE '%scheduled shift move(s) applied:%' AND Message LIKE @codes", ("@codes", CodesPattern)));
    }

    [IntegrationFact]
    public async Task Recording_an_exit_deletes_the_scheduled_move()
    {
        var (_, evening, mia, _) = await SeedAsync();
        Succeeded(await Assign([mia.Id], evening.Id, new DateOnly(2026, 12, 1)));
        var current = Succeeded(await Get<EmployeeDto>(mia.Id));

        Succeeded(await RunCommand<ExitEmployeeCommand, EmployeeDto>(new ExitEmployeeCommand(mia.Id, Requests.Version(current.RowVersion), Monday, "Resigned")));

        Assert.Equal(0, await RowsAsync(mia.Id, "AppliedOn IS NULL"));
    }

    [IntegrationFact]
    public async Task Going_back_to_the_earlier_shift_on_the_same_day_deletes_todays_row()
    {
        var (morning, evening, mia, _) = await SeedAsync(miaOnMorning: true);

        Succeeded(await Assign([mia.Id], evening.Id, Monday));
        Succeeded(await Assign([mia.Id], morning.Id, Monday));

        Assert.Equal(morning.Id, await ShiftOfAsync(mia.Id));
        Assert.Equal(1, await RowsAsync(mia.Id));
        Assert.Equal(1, await RowsAsync(mia.Id, "EffectiveFrom = '2024-03-01'"));
    }

    [IntegrationFact]
    public async Task A_shift_used_only_by_a_scheduled_move_cannot_be_deleted()
    {
        var (_, evening, mia, _) = await SeedAsync();
        Succeeded(await Assign([mia.Id], evening.Id, new DateOnly(2026, 12, 1)));

        var result = await Delete<ShiftDto>(evening.Id, Requests.Version(evening.RowVersion));

        Assert.Contains("1 shift assignment(s)", Failed(result, ErrorType.Conflict).Message, StringComparison.Ordinal);
    }

    [IntegrationFact]
    public async Task Deleting_an_employee_removes_the_timeline_with_it()
    {
        var (morning, evening, mia, _) = await SeedAsync();
        Succeeded(await Assign([mia.Id], morning.Id, Monday));
        Succeeded(await Assign([mia.Id], evening.Id, new DateOnly(2026, 12, 1)));
        var current = Succeeded(await Get<EmployeeDto>(mia.Id));

        Assert.True((await Delete<EmployeeDto>(mia.Id, Requests.Version(current.RowVersion))).IsSuccess);

        Assert.Equal(0, await RowsAsync(mia.Id));
    }

    [IntegrationFact]
    public async Task Two_schedules_racing_for_the_same_date_end_in_one_success_and_one_conflict()
    {
        var (morning, evening, mia, _) = await SeedAsync();
        Result<ShiftAssignmentResultDto>? other = null;
        BeforeNextSave = async () => other = await Assign([mia.Id], evening.Id, new DateOnly(2026, 12, 1));

        var first = await Assign([mia.Id], morning.Id, new DateOnly(2026, 12, 1));

        Assert.NotNull(other);
        Assert.True(other.IsSuccess, other.IsFailure ? other.Error.Message : null);
        Failed(first, ErrorType.Conflict);
        Assert.Equal(1, await RowsAsync(mia.Id, "AppliedOn IS NULL"));
        Assert.Equal(evening.Id, await Sql.ScalarAsync<int>("SELECT ShiftId FROM att.EmployeeShiftAssignment WHERE EmployeeId = @id", ("@id", mia.Id)));
    }
}
