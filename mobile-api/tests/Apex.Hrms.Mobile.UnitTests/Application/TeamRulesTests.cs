using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Approvals;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Leave.Applications;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Security;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.Mobile.Application.Team;

namespace Apex.Hrms.Mobile.UnitTests.Application;

/// <summary>Who a manager may act for on the phone: direct reports, with the live grant of the module, and nobody else.</summary>
public sealed class TeamRulesTests
{
    private const int Manager = 10;
    private const int Report = 20;
    private const int Stranger = 30;

    private readonly CallerPermissions caller = new();
    private readonly CallerTeam callerTeam = new();
    private readonly FakeReadModel read = new();
    private readonly FakeGate gate = new();
    private readonly FakeOvertimeDecisions overtime = new();

    private MobileTeam Team() => new(new MobileSelf(new FakeUser()), gate, new FakeTeams(), caller, callerTeam);

    private DecideTeamRequestHandler Decisions() => new(
        Team(),
        read,
        new Unexpected<ApproveLeaveCommand, LeaveApplicationDto>(),
        new Unexpected<RejectLeaveCommand, LeaveApplicationDto>(),
        new Unexpected<ApproveAdjustmentCommand, AdjustmentDto>(),
        new Unexpected<RejectAdjustmentCommand, AdjustmentDto>(),
        overtime,
        overtime);

    private int AddOvertime(int employeeId)
    {
        var entry = OvertimeRecord.Create(
            new OvertimeDetails(employeeId, new DateOnly(2026, 11, 9), new TimeOnly(18, 0), new TimeOnly(20, 0), "Stock count"), new DateOnly(2026, 11, 9)).Value;
        return read.Add(entry);
    }

    [Fact]
    public async Task Opening_a_team_grants_that_module_only_and_never_lists_the_manager()
    {
        gate.Held = ["leave:Approve", "attendance:Approve", "employees:Edit", "payroll:Approve"];

        var opened = await Team().OpenAsync(MobileTeam.Leave, default);

        Assert.Equal([Report], opened.Value);
        Assert.Equal([Report], callerTeam.DirectReportIds);
        Assert.True(caller.Has("leave", "Approve"));
        Assert.False(caller.Has("attendance", "Approve"));
        Assert.False(caller.Has("employees", "Edit"));
        Assert.False(caller.Has("payroll", "Approve"));
    }

    [Fact]
    public async Task Without_the_grant_nothing_is_opened()
    {
        gate.Held = ["attendance:Approve"];

        var opened = await Team().OpenAsync(MobileTeam.Leave, default);

        Assert.Equal(ErrorType.Forbidden, opened.Error.Type);
        Assert.False(caller.Has("leave", "Approve"));
        Assert.False(callerTeam.IsLoaded);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task A_request_of_a_direct_report_is_decided_with_its_row_version(bool approve)
    {
        gate.Held = ["attendance:Approve"];
        var id = AddOvertime(Report);

        var decided = await Decisions().HandleAsync(new DecideTeamRequestCommand("overtime", id, approve, "v1", "Reason"), default);

        Assert.True(decided.IsSuccess);
        Assert.Equal((id, approve, "v1", "Reason"), overtime.Decided);
    }

    [Theory]
    [InlineData(Stranger)]
    [InlineData(Manager)]
    public async Task A_request_of_anybody_else_or_ones_own_looks_missing(int employeeId)
    {
        gate.Held = ["attendance:Approve", "employees:Edit"];
        var id = AddOvertime(employeeId);

        var decided = await Decisions().HandleAsync(new DecideTeamRequestCommand("overtime", id, true, "v1", null), default);

        Assert.Equal(ErrorType.NotFound, decided.Error.Type);
        Assert.Null(overtime.Decided);
    }

    [Fact]
    public async Task Leave_approval_does_not_let_anybody_decide_overtime()
    {
        gate.Held = ["leave:Approve"];
        var id = AddOvertime(Report);

        var decided = await Decisions().HandleAsync(new DecideTeamRequestCommand("overtime", id, true, "v1", null), default);

        Assert.Equal(ErrorType.Forbidden, decided.Error.Type);
        Assert.Null(overtime.Decided);
    }

    [Fact]
    public async Task An_unknown_kind_of_request_is_missing()
    {
        gate.Held = ["attendance:Approve", "leave:Approve"];

        var decided = await Decisions().HandleAsync(new DecideTeamRequestCommand("salary", 1, true, "v1", null), default);

        Assert.Equal(ErrorType.NotFound, decided.Error.Type);
    }

    [Fact]
    public async Task Only_pending_requests_of_direct_reports_are_listed()
    {
        AddOvertime(Report);
        AddOvertime(Stranger);
        AddOvertime(Manager);

        Assert.Equal(1, await read.CountAsync(new TeamRequestReader(read).Overtime([Report]), default));
    }

    private sealed class FakeUser : ICurrentUser
    {
        public bool IsAuthenticated => true;

        public bool IsSystem => false;

        public int? UserId => 1;

        public int? EmployeeId => Manager;

        public string DisplayName => "Manager";
    }

    private sealed class FakeGate : IMobilePermissionGate
    {
        public HashSet<string> Held { get; set; } = [];

        public Task<bool> HasAsync(string moduleKey, string action, CancellationToken cancellationToken) => Task.FromResult(Held.Contains($"{moduleKey}:{action}"));
    }

    /// <summary>Lists the manager too, as a wrongly linked record would.</summary>
    private sealed class FakeTeams : ITeamDirectory
    {
        public Task<IReadOnlyList<int>> DirectReportIdsAsync(int managerEmployeeId, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<int>>(managerEmployeeId == Manager ? [Manager, Report] : []);
    }

    private sealed class FakeOvertimeDecisions : ICommandHandler<ApproveOvertimeCommand, OvertimeDto>, ICommandHandler<RejectOvertimeCommand, OvertimeDto>
    {
        public (int Id, bool Approved, string? Version, string? Remarks)? Decided { get; private set; }

        public Task<Result<OvertimeDto>> HandleAsync(ApproveOvertimeCommand command, CancellationToken cancellationToken) => Answer(command.Id, true, command.RowVersion, command.Remarks);

        public Task<Result<OvertimeDto>> HandleAsync(RejectOvertimeCommand command, CancellationToken cancellationToken) => Answer(command.Id, false, command.RowVersion, command.Remarks);

        private Task<Result<OvertimeDto>> Answer(int id, bool approved, string? version, string? remarks)
        {
            Decided = (id, approved, version, remarks);
            return Task.FromResult(Result.Success(new OvertimeDto(id, Report, default, default, default, 0, string.Empty, "Approved", default, null, null, string.Empty, [])));
        }
    }

    private sealed class Unexpected<TCommand, TDto> : ICommandHandler<TCommand, TDto>
        where TCommand : IEntityCommand
    {
        public Task<Result<TDto>> HandleAsync(TCommand command, CancellationToken cancellationToken) => throw new InvalidOperationException("Not expected.");
    }

    private sealed class FakeReadModel : IReadModel
    {
        private readonly List<Entity> rows = [];

        public int Add(Entity entity)
        {
            rows.Add(entity);
            typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(entity, rows.Count);
            return rows.Count;
        }

        public IQueryable<TEntity> Query<TEntity>()
            where TEntity : Entity => rows.OfType<TEntity>().AsQueryable();

        public Task<List<T>> ToListAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => Task.FromResult(query.ToList());

        public Task<int> CountAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => Task.FromResult(query.Count());

        public Task<T?> FirstOrDefaultAsync<T>(IQueryable<T> query, CancellationToken cancellationToken) => Task.FromResult(query.FirstOrDefault());
    }
}
