using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Approvals;
using Apex.Hrms.Application.Attendance.Holidays;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Attendance.Records;
using Apex.Hrms.Application.Attendance.Rotations;
using Apex.Hrms.Application.Attendance.Shifts;
using Apex.Hrms.Application.Attendance.Views;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.References;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Apex.Hrms.Application.Attendance;

internal static class AttendanceServiceCollectionExtensions
{
    public static IServiceCollection AddAttendance(this IServiceCollection services)
    {
        services.AddScoped<AttendanceLookup>();
        services.AddScoped<ShiftScheduleLoader>();
        services.AddScoped<IAttendanceOverviewHandler, AttendanceOverviewHandler>();
        services.AddScoped<IWorkScheduleHandler, WorkScheduleHandler>();
        services.AddScoped<IShiftLookupHandler, ShiftLookupHandler>();

        return services
            .AddShifts()
            .AddRotationPatterns()
            .AddHolidays()
            .AddAttendanceRecords()
            .AddAdjustments()
            .AddOvertime()
            .AddAttendanceReferences();
    }

    private static IServiceCollection AddShifts(this IServiceCollection services) => services
        .AddCrudResource<Shift, ShiftDetails, ShiftCreateRequest, ShiftUpdateRequest, ShiftDto, ShiftFilter, ShiftMapping, ShiftSaveRules, ShiftQuerySpecification>();

    /// <summary>
    /// Rotation patterns: the CRUD resource and the status commands of a coded record, but every answer about an existing pattern
    /// says whether it is in use (a query the generic mapper cannot make), an update passes that to the domain (steps of a pattern
    /// in use are fixed), and a delete of a pattern in use has its own message.
    /// </summary>
    private static IServiceCollection AddRotationPatterns(this IServiceCollection services)
    {
        services.AddScoped<RotationPatternMapping>();
        services.AddScoped<IEntityDescriptor<RotationPattern>>(provider => provider.GetRequiredService<RotationPatternMapping>());
        services.AddScoped<IDtoMapper<RotationPattern, RotationPatternDto>>(provider => provider.GetRequiredService<RotationPatternMapping>());
        services.AddScoped<IEntityFactory<RotationPattern, RotationPatternDetails>>(provider => provider.GetRequiredService<RotationPatternMapping>());
        services.AddScoped<IQuerySpecification<RotationPattern, RotationPatternFilter>, RotationPatternQuerySpecification>();
        services.TryAddScoped<EntityLoader<RotationPattern>>();
        services.AddScoped<RotationPatternUsage>();

        services.AddScoped<GetAllHandler<RotationPattern, RotationPatternDto>>();
        services.AddScoped<GetByIdHandler<RotationPattern, RotationPatternDto>>();
        services.AddScoped<QueryHandler<RotationPattern, RotationPatternDto, RotationPatternFilter>>();
        services.AddScoped<IGetAllHandler<RotationPatternDto>, RotationPatternGetAllHandler>();
        services.AddScoped<IGetByIdHandler<RotationPatternDto>, RotationPatternGetByIdHandler>();
        services.AddScoped<IQueryHandler<RotationPatternDto, RotationPatternFilter>, RotationPatternQueryHandler>();
        services.AddScoped<IUpdateHandler<RotationPatternUpdateRequest, RotationPatternDto>, RotationPatternUpdateHandler>();
        services.AddScoped<IDeleteHandler<RotationPatternDto>, RotationPatternDeleteHandler>();

        services.AddScoped<RotationPatternStatusActivity>();
        services.AddScoped<ICommandActivity<RotationPattern, ActivateCommand>>(provider => provider.GetRequiredService<RotationPatternStatusActivity>());
        services.AddScoped<ICommandActivity<RotationPattern, DeactivateCommand>>(provider => provider.GetRequiredService<RotationPatternStatusActivity>());
        services.AddScoped<ICommandAction<RotationPattern, ActivateCommand>, ActivateAction<RotationPattern>>();
        services.AddScoped<ICommandAction<RotationPattern, DeactivateCommand>, DeactivateAction<RotationPattern>>();
        services.AddScoped<CommandHandler<RotationPattern, ActivateCommand, RotationPatternDto>>();
        services.AddScoped<CommandHandler<RotationPattern, DeactivateCommand, RotationPatternDto>>();
        services.AddScoped<ICommandHandler<ActivateCommand, RotationPatternDto>, RotationPatternStatusHandler<ActivateCommand>>();
        services.AddScoped<ICommandHandler<DeactivateCommand, RotationPatternDto>, RotationPatternStatusHandler<DeactivateCommand>>();

        return services.AddCreate<RotationPattern, RotationPatternDetails, RotationPatternCreateRequest, RotationPatternDto, RotationPatternSaveRules>();
    }

    /// <summary>Holidays have no status, so they are registered piece by piece: reads, create, update and delete.</summary>
    private static IServiceCollection AddHolidays(this IServiceCollection services) => services
        .AddResource<Holiday, HolidayDetails, HolidayDto, HolidayFilter, HolidayMapping, HolidayQuerySpecification>()
        .AddCreate<Holiday, HolidayDetails, HolidayCreateRequest, HolidayDto, HolidaySaveRules>()
        .AddUpdate<Holiday, HolidayDetails, HolidayUpdateRequest, HolidayDto, HolidaySaveRules>()
        .AddDelete<Holiday, HolidayDto>();

    /// <summary>Records are read, and written only by punches (and by approved adjustments).</summary>
    private static IServiceCollection AddAttendanceRecords(this IServiceCollection services)
    {
        services.AddScoped<AttendanceRecordMapping>();
        services.AddScoped<IEntityDescriptor<AttendanceRecord>>(provider => provider.GetRequiredService<AttendanceRecordMapping>());
        services.AddScoped<IDtoMapper<AttendanceRecord, AttendanceRecordDto>>(provider => provider.GetRequiredService<AttendanceRecordMapping>());
        services.TryAddScoped<EntityLoader<AttendanceRecord>>();
        services.AddScoped<AttendanceListItemBuilder>();
        services.AddScoped<AttendanceRecordSelection>();
        services.AddScoped<IQueryHandler<AttendanceListItemDto, AttendanceFilter>, AttendanceRecordQueryHandler>();
        services.AddScoped<IAttendanceRecordSummaryHandler, AttendanceRecordSummaryHandler>();
        services.AddScoped<IGetByIdHandler<AttendanceListItemDto>, AttendanceRecordGetHandler>();
        services.AddScoped<PunchGeofence>();
        services.AddScoped<IPunchHandler, PunchHandler>();
        services.AddScoped<IPunchLocationPolicyHandler, PunchLocationPolicyHandler>();
        services.AddScoped<IQueryHandler<PunchLocationDto, PunchLocationFilter>, PunchLocationQueryHandler>();
        services.AddScoped<IPunchLocationRetention, PunchLocationRetention>();
        return services;
    }

    private static IServiceCollection AddAdjustments(this IServiceCollection services)
    {
        services.AddScoped<AdjustmentMapping>();
        services.AddScoped<IEntityDescriptor<AttendanceAdjustment>>(provider => provider.GetRequiredService<AdjustmentMapping>());
        services.AddScoped<IDtoMapper<AttendanceAdjustment, AdjustmentDto>>(provider => provider.GetRequiredService<AdjustmentMapping>());
        services.AddScoped<IQuerySpecification<AttendanceAdjustment, AdjustmentFilter>, AdjustmentQuerySpecification>();
        services.TryAddScoped<EntityLoader<AttendanceAdjustment>>();

        services.AddScoped<IGetByIdHandler<AdjustmentDto>, GetByIdHandler<AttendanceAdjustment, AdjustmentDto>>();
        services.AddScoped<IQueryHandler<AdjustmentDto, AdjustmentFilter>, QueryHandler<AttendanceAdjustment, AdjustmentDto, AdjustmentFilter>>();
        services.AddScoped<ICreateHandler<AdjustmentCreateRequest, AdjustmentDto>, AdjustmentCreateHandler>();
        services.AddScoped<IDeleteHandler<AdjustmentDto>, ApprovalDeleteHandler<AttendanceAdjustment, AdjustmentDto>>();
        services.AddScoped<ICommandHandler<ApproveAdjustmentCommand, AdjustmentDto>, ApproveAdjustmentHandler>();
        services.AddScoped<IAdjustmentBulkHandler, AdjustmentBulkHandler>();
        return services.AddDecisionCommand<AttendanceAdjustment, RejectAdjustmentCommand, AdjustmentDto>();
    }

    private static IServiceCollection AddOvertime(this IServiceCollection services)
    {
        services.AddScoped<OvertimeMapping>();
        services.AddScoped<IEntityDescriptor<OvertimeRecord>>(provider => provider.GetRequiredService<OvertimeMapping>());
        services.AddScoped<IDtoMapper<OvertimeRecord, OvertimeDto>>(provider => provider.GetRequiredService<OvertimeMapping>());
        services.AddScoped<IQuerySpecification<OvertimeRecord, OvertimeFilter>, OvertimeQuerySpecification>();
        services.TryAddScoped<EntityLoader<OvertimeRecord>>();

        services.AddScoped<IGetByIdHandler<OvertimeDto>, GetByIdHandler<OvertimeRecord, OvertimeDto>>();
        services.AddScoped<IQueryHandler<OvertimeDto, OvertimeFilter>, QueryHandler<OvertimeRecord, OvertimeDto, OvertimeFilter>>();
        services.AddScoped<ICreateHandler<OvertimeCreateRequest, OvertimeDto>, OvertimeCreateHandler>();
        services.AddScoped<IDeleteHandler<OvertimeDto>, ApprovalDeleteHandler<OvertimeRecord, OvertimeDto>>();
        services.AddScoped<OvertimeShiftOverlap>();
        services.AddScoped<IOvertimeLimitsHandler, OvertimeLimitsHandler>();
        return services
            .AddOvertimeDecision<ApproveOvertimeCommand>()
            .AddOvertimeDecision<RejectOvertimeCommand>();
    }

    /// <summary>A decision on overtime, under the overtime lock: payroll never sees it change in the middle of a calculation.</summary>
    private static IServiceCollection AddOvertimeDecision<TCommand>(this IServiceCollection services)
        where TCommand : IDecisionCommand
    {
        services.AddScoped<ICommandActivity<OvertimeRecord, TCommand>, DecisionActivity<OvertimeRecord, TCommand>>();
        services.AddScoped<ICommandAction<OvertimeRecord, TCommand>, DecisionAction<OvertimeRecord, TCommand>>();
        services.AddScoped<CommandHandler<OvertimeRecord, TCommand, OvertimeDto>>();
        return services.AddScoped<ICommandHandler<TCommand, OvertimeDto>>(provider => new OvertimeLockedCommandHandler<TCommand, OvertimeDto>(
            provider.GetRequiredService<CommandHandler<OvertimeRecord, TCommand, OvertimeDto>>(),
            provider.GetRequiredService<IUnitOfWork>()));
    }

    /// <summary>An approve or reject command: the shared decision action and its activity wording.</summary>
    private static IServiceCollection AddDecisionCommand<TEntity, TCommand, TDto>(this IServiceCollection services)
        where TEntity : ApprovalRequest
        where TCommand : IDecisionCommand
    {
        services.AddScoped<ICommandActivity<TEntity, TCommand>, DecisionActivity<TEntity, TCommand>>();
        return services.AddEntityCommand<TEntity, TCommand, TDto, DecisionAction<TEntity, TCommand>>();
    }

    /// <summary>
    /// What attendance records block: deleting a shift (employees assigned to it, its rows in the shift timelines, rotation patterns
    /// with a step on it, attendance records that used it), deleting an employee (their records, adjustment requests and overtime entries) and deleting a
    /// company (holidays for that company).
    /// </summary>
    private static IServiceCollection AddAttendanceReferences(this IServiceCollection services) => services
        .AddReference<Shift, Employee>("assigned employee(s)", ReferenceUse.Delete, ownerId => employee => employee.ShiftId == ownerId)
        .AddReference<Shift, AttendanceRecord>("attendance record(s)", ReferenceUse.Delete, ownerId => record => record.ShiftId == ownerId)
        .AddReference<Shift, EmployeeShiftAssignment>("shift assignment(s)", ReferenceUse.Delete, ownerId => assignment => assignment.ShiftId == ownerId)
        .AddReference<Shift, RotationPattern>("rotation pattern(s)", ReferenceUse.Delete, ownerId => pattern => pattern.Steps.Any(step => step.ShiftId == ownerId))
        .AddReference<Employee, AttendanceRecord>("attendance record(s)", ReferenceUse.Delete, ownerId => record => record.EmployeeId == ownerId)
        .AddReference<Employee, AttendanceAdjustment>("attendance adjustment(s)", ReferenceUse.Delete, ownerId => adjustment => adjustment.EmployeeId == ownerId)
        .AddReference<Employee, OvertimeRecord>("overtime entry(ies)", ReferenceUse.Delete, ownerId => overtime => overtime.EmployeeId == ownerId)
        .AddReference<Company, Holiday>("holiday(s)", ReferenceUse.Delete, ownerId => holiday => holiday.CompanyId == ownerId);
}
