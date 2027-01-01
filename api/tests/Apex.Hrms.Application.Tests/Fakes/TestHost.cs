using Apex.Hrms.Application;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Dashboard;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Application.Employees;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.Organization.Branches;
using Apex.Hrms.Application.Organization.Companies;
using Apex.Hrms.Application.Organization.Departments;
using Apex.Hrms.Application.Organization.JobGrades;
using Apex.Hrms.Application.Organization.Positions;
using Apex.Hrms.Application.Organization.Sections;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using Apex.Hrms.Domain.Performance;
using Apex.Hrms.Domain.Recruitment;
using Apex.Hrms.Domain.Security;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Apex.Hrms.Application.Tests.Fakes;

/// <summary>
/// The real Application layer wired to in-memory fakes, so tests exercise handlers, validators and rules
/// exactly as the API does without a database.
/// </summary>
internal sealed class TestHost : IDisposable
{
    private readonly ServiceProvider provider;

    public TestHost(Action<IServiceCollection>? configure = null)
    {
        ActivityLog = new FakeActivityLog(Clock, User);
        UnitOfWork = new FakeUnitOfWork(Database, ActivityLog);
        var services = new ServiceCollection();
        services.AddSingleton(Database);
        services.AddSingleton<IClock>(Clock);
        services.AddSingleton<ICurrentUser>(User);
        services.AddSingleton<IUnitOfWork>(UnitOfWork);
        services.AddSingleton<Apex.Hrms.Application.Security.ICallerPermissions>(Permissions);
        services.AddSingleton<Apex.Hrms.Application.Security.ICallerTeam>(Team);
        services.AddSingleton<IActivityRecorder>(ActivityLog);
        services.AddSingleton<IActivityLogStore>(ActivityLog);
        services.AddSingleton<INotificationStore>(Notifications);
        services.AddSingleton<IDashboardSource>(DashboardSource);
        services.AddSingleton(typeof(IRepository<>), typeof(InMemoryRepository<>));
        services.AddSingleton<IReadModel>(sp => new FakeReadModel(sp));
        services.AddSingleton<IRecordCounter<EmployeeOrgLink>>(Employees);
        AddCounter<Company>(services);
        AddCounter<Branch>(services);
        AddCounter<Department>(services);
        AddCounter<Section>(services);
        AddCounter<JobGrade>(services);
        AddCounter<Position>(services);
        AddCounter<Employee>(services);
        AddCounter<EmployeeBlacklistEntry>(services);
        AddCounter<LeaveType>(services);
        AddCounter<LeavePolicy>(services);
        AddCounter<LeaveApplication>(services);
        AddCounter<SandwichLeaveRule>(services);
        AddCounter<LeaveUnpaidDay>(services);
        AddCounter<Shift>(services);
        AddCounter<RotationPattern>(services);
        AddCounter<EmployeeShiftAssignment>(services);
        AddCounter<AttendanceRecord>(services);
        AddCounter<AttendanceAdjustment>(services);
        AddCounter<OvertimeRecord>(services);
        AddCounter<Holiday>(services);
        AddCounter<JobOpening>(services);
        AddCounter<Candidate>(services);
        AddCounter<JobApplication>(services);
        AddCounter<Interview>(services);
        AddCounter<AppAccount>(services);
        AddCounter<SalaryAssignment>(services);
        AddCounter<PayItem>(services);
        AddCounter<Payslip>(services);
        AddCounter<OvertimePolicy>(services);
        services.AddSingleton<IRecordCounter<OvertimePolicyComponent>>(sp => new PolicyComponentCounter((InMemoryRepository<OvertimePolicy>)sp.GetRequiredService<IRepository<OvertimePolicy>>()));
        AddCounter<Fine>(services);
        AddCounter<FinePolicy>(services);
        AddCounter<AttendanceBonusPolicy>(services);
        AddCounter<AbsenceDeductionPolicy>(services);
        AddCounter<ProrationPolicy>(services);
        services.AddSingleton<IRecordCounter<AttendanceBonusPolicyExcludedGrade>>(sp => new BonusGradeCounter((InMemoryRepository<AttendanceBonusPolicy>)sp.GetRequiredService<IRepository<AttendanceBonusPolicy>>()));
        AddCounter<Apex.Hrms.Domain.Announcements.AnnouncementAudience>(services);
        AddCounter<KpiTemplate>(services);
        AddCounter<EvaluationPeriod>(services);
        AddCounter<Scorecard>(services);
        AddCounter<ScorecardItem>(services);
        AddCounter<ReviewAction>(services);
        services.AddSingleton<IRecordCounter<SalaryStructureComponent>>(sp => new StructureComponentCounter((InMemoryRepository<SalaryStructure>)sp.GetRequiredService<IRepository<SalaryStructure>>()));
        services.AddSingleton<IPayrollRunOutput>(sp => new FakePayrollRunOutput(
            sp.GetRequiredService<IUnitOfWork>(),
            (InMemoryRepository<Payslip>)sp.GetRequiredService<IRepository<Payslip>>(),
            (InMemoryRepository<PayrollRun>)sp.GetRequiredService<IRepository<PayrollRun>>(),
            (InMemoryRepository<Fine>)sp.GetRequiredService<IRepository<Fine>>()));
        services.AddSingleton<Apex.Hrms.Application.Payroll.Payslips.IPayslipDocumentRenderer>(PayslipRenderer);
        services.AddSingleton<IEmployeeCodeSequence>(CodeSequence);
        services.AddSingleton<ILeaveApplicationNumberSequence>(LeaveNumbers);
        services.AddSingleton<IJobOpeningCodeSequence>(JobCodes);
        services.AddSingleton<IBusinessWeek>(Week);
        services.AddSingleton<IEvidenceStorage>(EvidenceStorage);
        services.AddSingleton(Logs);
        services.AddSingleton(typeof(Microsoft.Extensions.Logging.ILogger<>), typeof(CapturingLogger<>));
        services.TryAddSingleton<Apex.Hrms.Application.Settings.IAccountLogins>(new FakeAccountLogins());

        // The grievance ports (the grievance tests replace them with their own instances; the other tests only need them to resolve,
        // for example for the grievance Excel module in the Excel catalog).
        services.AddSingleton<IGrievancePseudonyms, FakeGrievancePseudonyms>();
        services.AddSingleton<FakeGrievanceSubmitterDirectory>();
        services.AddSingleton<IGrievanceSubmitterDirectory>(sp => sp.GetRequiredService<FakeGrievanceSubmitterDirectory>());
        services.AddSingleton<FakeGrievanceAuditLog>();
        services.AddSingleton<IGrievanceAuditLog>(sp => sp.GetRequiredService<FakeGrievanceAuditLog>());
        services.AddSingleton<IGrievanceCaseNumberSequence, FakeGrievanceCaseNumbers>();
        services.AddSingleton<IGrievanceFileStorage, FakeGrievanceFileStorage>();
        services.AddSingleton<IPermissionHolders, FakePermissionHolders>();
        services.AddSingleton<FakeAnnouncementFileStorage>();
        services.AddSingleton<IAnnouncementFileStorage>(sp => sp.GetRequiredService<FakeAnnouncementFileStorage>());
        services.AddSingleton<IEmployeePhotoStorage>(Photos);
        services.AddSingleton<ICompanyLogoStorage>(Logos);
        services.AddSingleton<INotificationRecipients, FakeNotificationRecipients>();
        services.AddSingleton<FakeNotificationWriter>();
        services.AddSingleton<INotificationWriter>(sp => sp.GetRequiredService<FakeNotificationWriter>());
        services.AddSingleton<IRecordCounter<Apex.Hrms.Domain.Grievances.GrievanceCase>>(sp => (InMemoryRepository<Apex.Hrms.Domain.Grievances.GrievanceCase>)sp.GetRequiredService<IRepository<Apex.Hrms.Domain.Grievances.GrievanceCase>>());
        services.AddApplication();
        configure?.Invoke(services);
        provider = services.BuildServiceProvider();

        // The database project seeds it, so every host has the policy for everyone (a test of its absence removes it).
        Repository<OvertimePolicy>().Add(OvertimeFixtures.DefaultPolicy());
    }

    public FakeClock Clock { get; } = new(new DateOnly(2026, 11, 9));

    public FakeDatabase Database { get; } = new();

    public FakeUnitOfWork UnitOfWork { get; }

    /// <summary>The activity log: what the handlers recorded (after a successful save) and what the read handlers return.</summary>
    public FakeActivityLog ActivityLog { get; }

    public FakeNotificationStore Notifications { get; } = new();

    /// <summary>Where employee photos are kept (in memory).</summary>
    public FakeEmployeePhotoStorage Photos { get; } = new();

    /// <summary>Where company logos are kept (in memory).</summary>
    public FakeCompanyLogoStorage Logos { get; } = new();

    /// <summary>Where evidence files are kept (in memory).</summary>
    public FakeEvidenceStorage EvidenceStorage { get; } = new();

    /// <summary>What the handlers logged.</summary>
    public LogCapture Logs { get; } = new();

    public FakeDashboardSource DashboardSource { get; } = new();

    public FakeCurrentUser User { get; } = new();

    /// <summary>What the caller's role grants. Holds every permission (an approver) unless a test narrows it.</summary>
    public FakeCallerPermissions Permissions { get; } = new();
    public FakePayslipRenderer PayslipRenderer { get; } = new();

    /// <summary>Who reports directly to the caller. Nobody until a test calls <c>Team.Set</c>.</summary>
    public Apex.Hrms.Application.Security.CallerTeam Team { get; } = new();

    /// <summary>The openings a hiring manager manages (what the host fills for a caller with recruitment:View only). Empty until a test calls <c>Set</c>.</summary>
    public Apex.Hrms.Application.Security.CallerRecruitment Recruitment => Get<Apex.Hrms.Application.Security.CallerRecruitment>();

    public FakeEmployees Employees { get; } = new();

    public FakeEmployeeCodeSequence CodeSequence { get; } = new();

    public FakeLeaveNumberSequence LeaveNumbers { get; } = new();

    public FakeJobCodeSequence JobCodes { get; } = new();

    /// <summary>Saturday and Sunday are the weekend unless a test changes it.</summary>
    public FakeBusinessWeek Week { get; } = new();

    public InMemoryRepository<TEntity> Repository<TEntity>()
        where TEntity : Entity =>
        (InMemoryRepository<TEntity>)provider.GetRequiredService<IRepository<TEntity>>();

    public T Get<T>()
        where T : notnull =>
        provider.GetRequiredService<T>();

    public T? GetOrDefault<T>()
        where T : class =>
        provider.GetService<T>();

    public void Dispose() => provider.Dispose();

    // ---- Seeding through the real create handlers: every helper returns the created DTO. ----

    public async Task<CompanyDto> CreateCompanyAsync(string code = "AHT", string name = "Apex Holdings", string status = "Active") =>
        await Succeeded(Get<ICreateHandler<CompanyCreateRequest, CompanyDto>>().HandleAsync(Requests.Company(code, name, status), default));

    public async Task<BranchDto> CreateBranchAsync(int companyId, string code = "YGN", string status = "Active") =>
        await Succeeded(Get<ICreateHandler<BranchCreateRequest, BranchDto>>().HandleAsync(Requests.Branch(companyId, code, status), default));

    public async Task<DepartmentDto> CreateDepartmentAsync(int companyId, int branchId, string code = "ENG", string status = "Active") =>
        await Succeeded(Get<ICreateHandler<DepartmentCreateRequest, DepartmentDto>>().HandleAsync(Requests.Department(companyId, branchId, code, status), default));

    public async Task<SectionDto> CreateSectionAsync(int departmentId, string code = "BE", string status = "Active") =>
        await Succeeded(Get<ICreateHandler<SectionCreateRequest, SectionDto>>().HandleAsync(Requests.Section(departmentId, code, status), default));

    public async Task<JobGradeDto> CreateJobGradeAsync(string code = "G1", string status = "Active") =>
        await Succeeded(Get<ICreateHandler<JobGradeCreateRequest, JobGradeDto>>().HandleAsync(Requests.JobGrade(code, status), default));

    public async Task<PositionDto> CreatePositionAsync(int departmentId, int jobGradeId, string code = "DEV", int? sectionId = null, int? reportsTo = null) =>
        await Succeeded(Get<ICreateHandler<PositionCreateRequest, PositionDto>>().HandleAsync(Requests.Position(departmentId, jobGradeId, code, sectionId, reportsTo), default));

    private static void AddCounter<TEntity>(IServiceCollection services)
        where TEntity : Entity =>
        services.AddSingleton<IRecordCounter<TEntity>>(sp => (InMemoryRepository<TEntity>)sp.GetRequiredService<IRepository<TEntity>>());

    private static async Task<T> Succeeded<T>(Task<Result<T>> pending)
    {
        var result = await pending;
        Assert.True(result.IsSuccess, result.IsFailure ? result.Error.Message : null);
        return result.Value;
    }
}
